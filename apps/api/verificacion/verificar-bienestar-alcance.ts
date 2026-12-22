/**
 * La nota de bienestar no se escapa de su clínica ni de su profesional — R59.
 *
 * ## Qué se comprueba, y qué NO
 *
 * Se comprueban **las dos consultas nuevas**: la que añade el bienestar al
 * detalle de Monitoreo (`routes/rpm.ts`) y la que lo añade a los registros de
 * la ficha (`routes/paciente-registros.ts`). Las dos llevan `paciente_id` y
 * `clinica_id` en su WHERE, y lo que se mide es que un `clinica_id` ajeno
 * devuelva **cero filas**, no filas filtradas después.
 *
 * NO se comprueba aquí el 403/404 del HTTP: eso ya lo resuelven
 * `resolverAlcance` y la comprobación de visibilidad del paciente, que
 * estaban antes de esta rebanada y no se tocaron. Lo nuevo es lo que se lee
 * DENTRO de ese handler, y es lo que se prueba.
 *
 * ## Por qué con una fila propia y en una transacción que se deshace
 *
 * Una comprobación de aislamiento que no encuentra datos pasa por vacuidad:
 * «cero filas para el otro inquilino» es trivialmente cierto si tampoco hay
 * filas para el propio. Así que se inserta una nota de verdad, se comprueba
 * que SÍ se ve desde su clínica y que NO se ve desde otra, y se hace
 * `rollback`: la base de desarrollo queda como estaba.
 *
 * `npm run verificar:bienestar-alcance -w @nutrismart/api`
 */
import { pool } from '../src/db.js'

const fallos: string[] = []
function ok(cond: boolean, msg: string): void {
  console.log(`  ${cond ? '✓' : '✗'} ${msg}`)
  if (!cond) fallos.push(msg)
}

/** La consulta EXACTA que añade `routes/rpm.ts`. */
const SQL_RPM = `
  select to_char(fecha,'YYYY-MM-DD') as fecha, estado, sintomas, nota,
         to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as actualizado_en
    from registro_bienestar
   where paciente_id = $1 and clinica_id = $2 and activo = true
     and fecha >= (now() at time zone 'America/Costa_Rica')::date - make_interval(months => $3)
   order by fecha, id`

/** La consulta EXACTA que añade `routes/paciente-registros.ts`. */
const SQL_REGISTROS = `
  select to_char(fecha,'YYYY-MM-DD') as fecha, estado, sintomas, nota,
         to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as actualizado_en
    from registro_bienestar
   where paciente_id = $1 and clinica_id = $2 and activo = true
     and fecha >= (now() at time zone 'America/Costa_Rica')::date - ($3::int - 1)
   order by fecha, id`

const NOTA = 'Nota de prueba con tildes: náuseas, <b>no interpretar</b>.\nSegundo renglón.'

const cliente = await pool.connect()
try {
  await cliente.query('begin')

  const { rows: pacs } = await cliente.query<{ id: string; clinica_id: string }>(
    `select id, clinica_id from paciente where estado = 'activo' limit 1`,
  )
  const pac = pacs[0]
  if (!pac) {
    console.log('  · no hay pacientes sembrados: se omite')
    await cliente.query('rollback')
    await pool.end()
    process.exit(0)
  }

  /* ---- Una nota de verdad, en una fecha de hoy ---- */
  await cliente.query(
    `insert into registro_bienestar (clinica_id, paciente_id, fecha, estado, sintomas, nota)
     values ($1, $2, (now() at time zone 'America/Costa_Rica')::date, 3, '{fatiga}', $3)
     on conflict (paciente_id, fecha) do update set nota = excluded.nota, updated_at = now()`,
    [pac.clinica_id, pac.id, NOTA],
  )

  /* ---- Otra clínica, cualquiera menos la suya ---- */
  const { rows: otras } = await cliente.query<{ id: string }>(
    `select id from clinica where id <> $1 limit 1`,
    [pac.clinica_id],
  )
  // Si la base solo tiene una clínica, un uuid inventado sirve igual: lo
  // que se mide es que el WHERE filtre por `clinica_id`, no cuál sea.
  const ajena = otras[0]?.id ?? '00000000-0000-0000-0000-0000000000ff'

  console.log('\n── 1. Monitoreo: se ve desde su clínica ──')
  {
    const { rows } = await cliente.query(SQL_RPM, [pac.id, pac.clinica_id, 3])
    ok(rows.length > 0, `la nota se lee desde su propia clínica (${rows.length} partes)`)
    ok(
      rows.some((r) => r['nota'] === NOTA),
      'y llega entera, con sus tildes y su salto de línea',
    )
    ok(
      rows.every((r) => typeof r['actualizado_en'] === 'string' && r['actualizado_en'] !== null),
      'cada parte trae la hora en que quedó como quedó',
    )
  }

  console.log('\n── 2. Monitoreo: NO se ve desde otra clínica ──')
  {
    const { rows } = await cliente.query(SQL_RPM, [pac.id, ajena, 3])
    ok(rows.length === 0, `otra clínica no lee ni una fila (lee ${rows.length})`)
  }

  console.log('\n── 3. Ficha: se ve desde su clínica y no desde otra ──')
  {
    const propias = await cliente.query(SQL_REGISTROS, [pac.id, pac.clinica_id, 14])
    ok(propias.rows.length > 0, `la ficha lee la nota (${propias.rows.length} partes)`)
    const ajenas = await cliente.query(SQL_REGISTROS, [pac.id, ajena, 14])
    ok(ajenas.rows.length === 0, `y otra clínica no lee ni una (lee ${ajenas.rows.length})`)
  }

  console.log('\n── 4. Un paciente que no es ese ──')
  {
    const { rows } = await cliente.query(SQL_RPM, [
      '00000000-0000-0000-0000-0000000000aa',
      pac.clinica_id,
      3,
    ])
    ok(rows.length === 0, 'pedir otro paciente de la misma clínica no devuelve estas notas')
  }

  console.log('\n── 5. Un parte por día ──')
  {
    const { rows } = await cliente.query<{ n: string }>(
      `select count(*)::text as n
         from (select paciente_id, fecha from registro_bienestar
                group by paciente_id, fecha having count(*) > 1) d`,
    )
    ok(rows[0]?.n === '0', 'no hay ningún paciente con dos partes el mismo día')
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
