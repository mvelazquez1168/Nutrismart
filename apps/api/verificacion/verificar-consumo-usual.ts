/**
 * La precarga del «Ejemplo de menú» se dispara cuando tiene que hacerlo — R59.
 *
 * ## Qué pasaba
 *
 * La precarga llevaba tiempo escrita (`lib/precargaMenu.ts`, enganchada en
 * `PlanEditor.tsx`) y en un caso real no rellenaba nada. No era una causa,
 * eran **dos**, y las dos en la misma consulta SQL de
 * `routes/registroDietetico.ts`:
 *
 * 1. **Acotaba por `con.profesional_id`** —quién atendió la consulta— en vez
 *    de por `p.nutricionista_id` —de quién es el paciente—, que es lo que usa
 *    `cargarConsulta` EN ESE MISMO ARCHIVO, y `pacienteVisible`, y el resto
 *    del sistema. Una nutricionista que sí puede abrir al paciente no veía su
 *    consumo usual si la consulta la había atendido una compañera.
 * 2. **La consulta más reciente puede tener el consumo usual vacío.** Esa
 *    fila se crea en cuanto alguien abre y guarda la pestaña dietética, y
 *    ganaba el `limit 1` tapando a la consulta anterior, que era la buena. El
 *    filtro de «franja con texto» venía DESPUÉS de elegir la consulta.
 *
 * ## Cómo se comprueba
 *
 * Construyendo el escenario exacto en una transacción que **se deshace**: dos
 * consultas del mismo paciente, la más reciente con el consumo usual vacío y
 * la anterior con texto, atendidas por un profesional **distinto** de la
 * nutricionista asignada. Y se corren LAS DOS consultas, la vieja y la nueva,
 * para que quede medido qué hacía cada una.
 *
 * `npm run verificar:consumo-usual -w @nutrismart/api`
 */
import { pool } from '../src/db.js'

const fallos: string[] = []
function ok(cond: boolean, msg: string): void {
  console.log(`  ${cond ? '✓' : '✗'} ${msg}`)
  if (!cond) fallos.push(msg)
}

/** La consulta como estaba ANTES, para medir qué hacía. */
const SQL_ANTES = `
  select rd.filas, con.numero_consulta
    from registro_dietetico rd
    join consulta con on con.id = rd.consulta_id
   where rd.clinica_id = $1 and con.paciente_id = $2 and rd.tipo = 'consumo_usual'
     and ($3::uuid is null or con.profesional_id = $3)
   order by con.numero_consulta desc
   limit 1`

/** La consulta como queda AHORA. Copiada de `routes/registroDietetico.ts`. */
const SQL_AHORA = `
  select rd.filas, con.numero_consulta
    from registro_dietetico rd
    join consulta con on con.id = rd.consulta_id
    join paciente p   on p.id = con.paciente_id
   where rd.clinica_id = $1 and con.paciente_id = $2 and rd.tipo = 'consumo_usual'
     and ($3::uuid is null or p.nutricionista_id = $3)
     and exists (
           select 1 from jsonb_array_elements(coalesce(rd.filas, '[]'::jsonb)) f
            where btrim(coalesce(f->>'alimentos_consumidos', '')) <> ''
         )
   order by con.numero_consulta desc
   limit 1`

/** Cuántas franjas con texto devolvería la precarga. */
function conTexto(filas: unknown): number {
  return ((filas ?? []) as Record<string, unknown>[]).filter(
    (f) => typeof f['alimentos_consumidos'] === 'string' && f['alimentos_consumidos'].trim() !== '',
  ).length
}

/** Las seis franjas del registro, con texto solo en las que se pidan. */
function filas(conTextoEn: Record<string, string>) {
  return [
    'desayuno',
    'merienda_manana',
    'almuerzo',
    'merienda_tarde',
    'cena',
    'colacion_nocturna',
  ].map((t) => ({ tiempo_comida: t, alimentos_consumidos: conTextoEn[t] ?? null }))
}

const cliente = await pool.connect()
try {
  await cliente.query('begin')

  /*
   * Se prefiere un paciente de una clínica con DOS profesionales.
   *
   * No es un capricho del `order by`: la primera causa —acotar por quién
   * atendió en vez de por de quién es el paciente— solo se puede reproducir
   * si esas dos personas pueden ser distintas. Cogiendo el primer paciente
   * que apareciera, el bloque se omitía y la prueba quedaba a medias sin
   * que se notara.
   */
  const { rows: pacs } = await cliente.query<{
    id: string
    clinica_id: string
    nutricionista_id: string | null
  }>(
    `select p.id, p.clinica_id, p.nutricionista_id,
            (select count(*) from profesional pr
              where pr.clinica_id = p.clinica_id and pr.estado = 'activo') as colegas
       from paciente p
      where p.estado = 'activo' and p.nutricionista_id is not null
      order by colegas desc
      limit 1`,
  )
  const pac = pacs[0]
  if (!pac) {
    console.log('  · sin pacientes con nutricionista asignada: se omite')
    await cliente.query('rollback')
    /*
     * `release()` antes de `end()`, y no es cosmético: sin soltar el cliente,
     * `pool.end()` se queda esperando a que vuelva uno que nunca vuelve y el
     * proceso no termina JAMÁS. El `finally` de abajo sí lo suelta; esta
     * salida temprana se lo saltaba.
     *
     * Pasó de verdad: en la verificación de `main` integrado, con una base
     * recién migrada y sin pacientes, este arnés colgó la tanda entera y dejó
     * un proceso huérfano reteniendo la base de datos.
     */
    cliente.release()
    await pool.end()
    process.exit(0)
  }

  /*
   * Un profesional DISTINTO de la nutricionista del paciente.
   *
   * Es la pieza que hace falta para reproducir la primera causa: sin dos
   * personas distintas, «acotar por quién atendió» y «acotar por de quién es
   * el paciente» dan lo mismo y el defecto no se ve. Si la clínica tiene una
   * sola profesional, se dice y se omite ese bloque en vez de dar por
   * comprobado algo que no se comprobó.
   */
  const { rows: otros } = await cliente.query<{ id: string }>(
    `select id from profesional where clinica_id = $1 and id <> $2 and estado = 'activo' limit 1`,
    [pac.clinica_id, pac.nutricionista_id],
  )
  const ajeno = otros[0]?.id ?? pac.nutricionista_id!
  const hayDosPersonas = ajeno !== pac.nutricionista_id

  /*
   * Fuera el consumo usual que el paciente YA tenga.
   *
   * Sin esto la prueba mide los datos de la semilla y no el escenario: una
   * consulta real con texto, atendida por la propia nutricionista, hacía que
   * «la consulta vieja no devolvía nada» saliera en rojo por un motivo que no
   * tiene que ver con el defecto. Se borra DENTRO de la transacción, que se
   * deshace al terminar: la base queda como estaba.
   */
  await cliente.query(
    `delete from registro_dietetico rd
      using consulta con
      where con.id = rd.consulta_id and con.paciente_id = $1 and rd.tipo = 'consumo_usual'`,
    [pac.id],
  )

  /* Las dos consultas, con números muy altos para no chocar con las reales. */
  const { rows: cAnt } = await cliente.query<{ id: string }>(
    `insert into consulta (clinica_id, paciente_id, profesional_id, numero_consulta)
     values ($1,$2,$3,9001) returning id`,
    [pac.clinica_id, pac.id, ajeno],
  )
  const { rows: cRec } = await cliente.query<{ id: string }>(
    `insert into consulta (clinica_id, paciente_id, profesional_id, numero_consulta)
     values ($1,$2,$3,9002) returning id`,
    [pac.clinica_id, pac.id, ajeno],
  )

  const TEXTO_DESAYUNO = 'Entra a las 6, casi siempre (café con leche) y (2 panes)'
  const TEXTO_MERIENDA = 'Una fruta de temporada a media mañana'

  /* La ANTERIOR tiene texto. */
  await cliente.query(
    `insert into registro_dietetico (clinica_id, consulta_id, tipo, filas)
     values ($1,$2,'consumo_usual',$3::jsonb)`,
    [
      pac.clinica_id,
      cAnt[0]!.id,
      JSON.stringify(
        filas({ desayuno: TEXTO_DESAYUNO, merienda_manana: TEXTO_MERIENDA }),
      ),
    ],
  )
  /* La MÁS RECIENTE está vacía: es la que tapaba a la buena. */
  await cliente.query(
    `insert into registro_dietetico (clinica_id, consulta_id, tipo, filas)
     values ($1,$2,'consumo_usual',$3::jsonb)`,
    [pac.clinica_id, cRec[0]!.id, JSON.stringify(filas({}))],
  )

  /* ================================================================== */
  console.log('\n── 1. Lo que hacía ANTES ──')
  /* ================================================================== */
  {
    const admin = await cliente.query(SQL_ANTES, [pac.clinica_id, pac.id, null])
    ok(
      admin.rows[0] !== undefined && conTexto(admin.rows[0]['filas']) === 0,
      `sin acotar, elegía la consulta #${admin.rows[0]?.['numero_consulta']} y traía ` +
        `${conTexto(admin.rows[0]?.['filas'])} franjas con texto: la precarga no rellenaba nada`,
    )

    if (!hayDosPersonas) {
      console.log(
        '  · la clínica tiene una sola profesional: no se puede reproducir el fallo de alcance',
      )
    } else {
      const suya = await cliente.query(SQL_ANTES, [pac.clinica_id, pac.id, pac.nutricionista_id])
      ok(
        suya.rows.length === 0,
        'y para la nutricionista ASIGNADA no devolvía ni una fila: acotaba por quién atendió',
      )
    }
  }

  /* ================================================================== */
  console.log('\n── 2. Lo que hace AHORA ──')
  /* ================================================================== */
  {
    const admin = await cliente.query(SQL_AHORA, [pac.clinica_id, pac.id, null])
    ok(admin.rows.length === 1, 'sin acotar, encuentra una consulta')
    ok(
      Number(admin.rows[0]?.['numero_consulta']) === 9001,
      `salta la vacía (#9002) y elige la que tiene texto (#${admin.rows[0]?.['numero_consulta']})`,
    )
    ok(
      conTexto(admin.rows[0]?.['filas']) === 2,
      `y trae las dos franjas escritas (${conTexto(admin.rows[0]?.['filas'])})`,
    )

    const suya = await cliente.query(SQL_AHORA, [pac.clinica_id, pac.id, pac.nutricionista_id])
    ok(
      suya.rows.length === 1,
      'la nutricionista asignada SÍ lo ve, aunque la consulta la atendiera otra persona',
    )
    ok(
      Number(suya.rows[0]?.['numero_consulta']) === 9001,
      'y ve exactamente la misma consulta que el administrador',
    )
  }

  /* ================================================================== */
  console.log('\n── 3. El alcance sigue cerrado donde tiene que estarlo ──')
  /* ================================================================== */
  {
    const ajena = await cliente.query(SQL_AHORA, [
      pac.clinica_id,
      pac.id,
      '00000000-0000-0000-0000-0000000000aa',
    ])
    ok(
      ajena.rows.length === 0,
      'una profesional que no es la nutricionista del paciente no ve su consumo usual',
    )

    const otraClinica = await cliente.query(SQL_AHORA, [
      '00000000-0000-0000-0000-0000000000ff',
      pac.id,
      null,
    ])
    ok(otraClinica.rows.length === 0, 'y otra clínica tampoco')
  }

  /* ================================================================== */
  console.log('\n── 4. Sin nada escrito, no se inventa una consulta ──')
  /* ================================================================== */
  {
    // Se vacía también la anterior: ahora ninguna tiene texto.
    await cliente.query(
      `update registro_dietetico set filas = $1::jsonb
        where consulta_id = $2 and tipo = 'consumo_usual'`,
      [JSON.stringify(filas({})), cAnt[0]!.id],
    )
    const r = await cliente.query(SQL_AHORA, [pac.clinica_id, pac.id, null])
    ok(
      r.rows.length === 0,
      'sin una sola franja escrita no devuelve consulta: el editor deja el plan en blanco',
    )
  }
} finally {
  // Siempre se deshace: la base de desarrollo queda como estaba.
  await cliente.query('rollback')
  cliente.release()
  await pool.end()
}

console.log(
  fallos.length === 0 ? '\nTODO BIEN\n' : `\nFALLOS: ${fallos.length}\n${fallos.join('\n')}\n`,
)
process.exit(fallos.length === 0 ? 0 : 1)
