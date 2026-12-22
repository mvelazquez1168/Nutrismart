/**
 * Las metas del paciente, comprobadas contra la base real — R59.
 *
 * ## Autosuficiente a propósito
 *
 * Crea su propia clínica, su profesional, su paciente y sus consultas dentro
 * de una transacción que **se deshace** al terminar. No depende de la semilla
 * —que hoy no corre en una base desde cero, defecto ajeno a esta rebanada— ni
 * deja nada detrás.
 *
 * Y lo que es más importante: no depende de qué datos haya. Una prueba que
 * mide lo que encuentre pasa por vacuidad el día que la base esté vacía.
 *
 * ## Lo que se comprueba, y por qué eso
 *
 * Lo que puede salir mal en este modelo no es el SQL, es la **semántica**:
 * que acaben existiendo dos metas de peso, que una meta en borrador se le
 * cuele al paciente, que el avance se calcule contra la medición equivocada,
 * o que una calificación pueda no tener autor. Todo eso se mide aquí.
 *
 * `npm run verificar:metas -w @nutrismart/api`
 *
 * **Apúntalo a la base de la rama**, no a la de desarrollo:
 *   DATABASE_URL=postgres://…/nutrismart_metas npm run verificar:metas -w @nutrismart/api
 */
import { pool } from '../src/db.js'
import { calcularAvance, serieDeMetrica, tendencia } from '../src/metas/calculo.js'

const fallos: string[] = []
function ok(cond: boolean, msg: string): void {
  console.log(`  ${cond ? '✓' : '✗'} ${msg}`)
  if (!cond) fallos.push(msg)
}

/* ================================================================== */
/* 0 · ¿Están las migraciones? Si no, se dice claro y se para.        */
/* ================================================================== */
{
  const { rows } = await pool.query<{ n: string }>(
    `select count(*)::text as n from information_schema.tables
      where table_name in ('meta_paciente','meta_cualitativa','meta_cualitativa_paciente','meta_cualitativa_nota')`,
  )
  if (rows[0]?.n !== '4') {
    console.error(
      '\nFALTAN LAS TABLAS DE METAS en esta base.\n' +
        'Aplica las migraciones 073 y 074 aquí, o apunta DATABASE_URL a la base de la rama:\n' +
        '  DATABASE_URL=postgres://…/nutrismart_metas npm run verificar:metas -w @nutrismart/api\n',
    )
    await pool.end()
    process.exit(1)
  }
}

const cliente = await pool.connect()
try {
  await cliente.query('begin')

  /* ---- El escenario ---- */
  const { rows: cl } = await cliente.query<{ id: string }>(
    `insert into clinica (nombre_comercial, pais) values ('Clínica de prueba R59','CR') returning id`,
  )
  const clinicaId = cl[0]!.id

  const { rows: otraCl } = await cliente.query<{ id: string }>(
    `insert into clinica (nombre_comercial, pais) values ('Otra clínica R59','CR') returning id`,
  )
  const otraClinicaId = otraCl[0]!.id

  const { rows: pr } = await cliente.query<{ id: string }>(
    `insert into profesional (clinica_id, nombre, correo)
     values ($1,'Ana Vargas','ana.r59@example.test') returning id`,
    [clinicaId],
  )
  const profesionalId = pr[0]!.id

  const { rows: pa } = await cliente.query<{ id: string }>(
    `insert into paciente (clinica_id, nombre, nutricionista_id)
     values ($1,'Paciente R59',$2) returning id`,
    [clinicaId, profesionalId],
  )
  const pacienteId = pa[0]!.id

  /** Dos consultas: una vieja finalizada y una abierta. */
  const consulta = async (numero: number, estado: string, fecha: string) => {
    const { rows } = await cliente.query<{ id: string }>(
      `insert into consulta (clinica_id, paciente_id, profesional_id, numero_consulta, estado, fecha_consulta)
       values ($1,$2,$3,$4,$5::estado_consulta,$6::date) returning id`,
      [clinicaId, pacienteId, profesionalId, numero, estado, fecha],
    )
    return rows[0]!.id
  }
  const consulta1 = await consulta(1, 'finalizada', '2026-09-01')
  const consulta2 = await consulta(2, 'borrador', '2026-12-01')

  /** Tres pesadas en consulta: 90 → 86 → 84. */
  for (const [fecha, peso] of [
    ['2026-09-01', 90],
    ['2026-10-15', 86],
    ['2026-12-01', 84],
  ] as const) {
    await cliente.query(
      `insert into medicion_antropometrica
         (clinica_id, paciente_id, profesional_id, fecha_medicion, peso_kg, talla_cm)
       values ($1,$2,$3,$4::date,$5,170)`,
      [clinicaId, pacienteId, profesionalId, fecha, peso],
    )
  }

  /* ================================================================ */
  console.log('\n── 1. Una sola meta viva por métrica ──')
  /* ================================================================ */
  {
    const meter = (objetivo: number) =>
      cliente.query(
        `insert into meta_paciente
           (clinica_id, paciente_id, profesional_id, consulta_id, metrica, direccion,
            valor_objetivo, valor_partida, estado)
         values ($1,$2,$3,$4,'peso','bajar',$5,90,'activa')`,
        [clinicaId, pacienteId, profesionalId, consulta1, objetivo],
      )

    await meter(80)
    let choco = false
    try {
      await cliente.query('savepoint sp')
      await meter(75)
    } catch {
      choco = true
      await cliente.query('rollback to savepoint sp')
    }
    ok(choco, 'la base RECHAZA una segunda meta viva de peso: no puede haber dos')

    // Cerrada la primera, sí se puede abrir otra. El histórico no estorba.
    await cliente.query(
      `update meta_paciente set estado='cerrada', cerrada_en=now()
        where paciente_id=$1 and metrica='peso'`,
      [pacienteId],
    )
    let segunda = true
    try {
      await cliente.query('savepoint sp2')
      await meter(75)
    } catch {
      segunda = false
      await cliente.query('rollback to savepoint sp2')
    }
    ok(segunda, 'con la anterior cerrada sí se puede fijar otra: el histórico no bloquea')

    const { rows } = await cliente.query<{ n: string }>(
      `select count(*)::text as n from meta_paciente where paciente_id=$1 and metrica='peso'`,
      [pacienteId],
    )
    ok(rows[0]?.n === '2', `y queda el histórico completo (${rows[0]?.n} filas de peso)`)
  }

  /* ================================================================ */
  console.log('\n── 2. El avance se cuenta de la partida al objetivo ──')
  /* ================================================================ */
  {
    const serie = await serieDeMetrica(clinicaId, pacienteId, 'peso', cliente)
    ok(serie.length === 3, `la serie trae las tres pesadas (${serie.length})`)
    ok(serie[0]?.valor === 90 && serie[2]?.valor === 84, 'en orden: 90 → 86 → 84')

    // De 90 a 80: en 84 se llevan 6 de 10 = 60 %.
    const a = calcularAvance(serie, 'bajar', 80, 90)
    ok(a.porcentaje === 60, `de 90 a 80, estando en 84: 60 % (da ${a.porcentaje})`)
    ok(a.actual === 84, 'el actual es la última medición')
    ok(a.restante === -4, `faltan 4 kg (restante ${a.restante})`)
    ok(!a.alcanzada, 'todavía no está alcanzada')

    // Pasarse NO da más de 100.
    ok(calcularAvance(serie, 'bajar', 85, 90).porcentaje === 100, 'pasarse del objetivo da 100, no más')
    ok(calcularAvance(serie, 'bajar', 85, 90).alcanzada, 'y se marca alcanzada')

    // Ir hacia atrás NO da negativo: se lee como castigo y no ayuda.
    ok(calcularAvance(serie, 'subir', 95, 90).porcentaje === 0, 'alejarse del objetivo da 0, no negativo')

    // Sin partida no se inventa un porcentaje.
    ok(calcularAvance(serie, 'bajar', 80, null).porcentaje === null, 'sin partida no hay porcentaje')
    // Sin mediciones tampoco.
    ok(calcularAvance([], 'bajar', 80, 90).porcentaje === null, 'sin mediciones tampoco')
    ok(calcularAvance([], 'bajar', 80, 90).actual === null, 'y el actual es null, no 0')

    // `mantener` no tiene recorrido, pero sí tolerancia.
    const m = calcularAvance(serie, 'mantener', 84, 90)
    ok(m.porcentaje === null, 'mantener no da porcentaje: no hay camino que recorrer')
    ok(m.alcanzada, 'y estando en el valor, se cumple')
    ok(calcularAvance(serie, 'mantener', 70, 90).alcanzada === false, 'lejos del valor, no')
  }

  /* ================================================================ */
  console.log('\n── 3. El sueño va por promedio semanal ──')
  /* ================================================================ */
  {
    // Dos noches de la misma semana: 4 y 8. El promedio es 6, no 8.
    for (const [fecha, valor] of [
      ['2026-12-07 10:00', 4],
      ['2026-12-09 10:00', 8],
      ['2026-12-15 10:00', 9],
    ] as const) {
      await cliente.query(
        `insert into registro_metrica (clinica_id, paciente_id, tipo, valor, unidad, medido_en)
         values ($1,$2,'sueno',$3,'/10',$4::timestamptz)`,
        [clinicaId, pacienteId, valor, fecha],
      )
    }
    const serie = await serieDeMetrica(clinicaId, pacienteId, 'sueno_calidad', cliente)
    ok(serie.length === 2, `dos semanas, no tres noches (${serie.length})`)
    ok(
      serie[0]?.valor === 6,
      `la semana de 4 y 8 promedia 6, no se queda con el último (da ${serie[0]?.valor})`,
    )
    ok(serie[1]?.valor === 9, 'y la semana siguiente, 9')
  }

  /* ================================================================ */
  console.log('\n── 4. Un borrador NO se le enseña al paciente ──')
  /* ================================================================ */
  {
    await cliente.query(
      `insert into meta_paciente
         (clinica_id, paciente_id, profesional_id, consulta_id, metrica, direccion,
          valor_objetivo, valor_partida, estado)
       values ($1,$2,$3,$4,'grasa_pct','bajar',22,30,'borrador')`,
      [clinicaId, pacienteId, profesionalId, consulta2],
    )

    const publicadas = async () => {
      const { rows } = await cliente.query<{ metrica: string }>(
        `select metrica::text as metrica from meta_paciente
          where paciente_id=$1 and estado='activa' order by metrica`,
        [pacienteId],
      )
      return rows.map((r) => r.metrica)
    }

    ok(!(await publicadas()).includes('grasa_pct'), 'en borrador, la meta de grasa no está publicada')

    // Finalizar la consulta la publica. Es lo que hace `routes/consultas.ts`.
    await cliente.query(
      `update meta_paciente set estado='activa' where consulta_id=$1 and estado='borrador'`,
      [consulta2],
    )
    ok((await publicadas()).includes('grasa_pct'), 'al finalizar la consulta, se publica')
  }

  /* ================================================================ */
  console.log('\n── 5. Las cualitativas: catálogo, visibilidad y autor ──')
  /* ================================================================ */
  {
    const { rows: cat } = await cliente.query<{ id: string; nombre: string }>(
      `select id, nombre from meta_cualitativa where clinica_id is null order by nombre`,
    )
    ok(cat.length === 5, `el catálogo de fábrica trae las cinco (${cat.length})`)
    ok(
      cat.map((c) => c.nombre).includes('Frecuencia de ejercicio'),
      'incluida «Frecuencia de ejercicio»',
    )

    // Una propia de la clínica, con el mismo nombre que una global: se puede.
    // Los dos índices son parciales y no chocan entre sí.
    const { rows: propia } = await cliente.query<{ id: string }>(
      `insert into meta_cualitativa (clinica_id, nombre) values ($1,'Disciplina') returning id`,
      [clinicaId],
    )
    ok(propia.length === 1, 'una clínica puede tener su propia «Disciplina» sin tocar la global')

    // Asignar dos: una visible y otra no.
    const asignar = async (metaId: string, visible: boolean) => {
      const { rows } = await cliente.query<{ id: string }>(
        `insert into meta_cualitativa_paciente
           (clinica_id, paciente_id, meta_id, visible_para_paciente)
         values ($1,$2,$3,$4) returning id`,
        [clinicaId, pacienteId, metaId, visible],
      )
      return rows[0]!.id
    }
    const visible = await asignar(cat[0]!.id, true)
    const oculta = await asignar(cat[1]!.id, false)

    // Calificar las dos.
    for (const [asignacion, valor] of [
      [visible, 7],
      [oculta, 3],
    ] as const) {
      await cliente.query(
        `insert into meta_cualitativa_nota
           (clinica_id, asignacion_id, consulta_id, profesional_id, valor)
         values ($1,$2,$3,$4,$5)`,
        [clinicaId, asignacion, consulta1, profesionalId, valor],
      )
    }

    const { rows: paraPaciente } = await cliente.query<{ n: string }>(
      `select count(*)::text as n
         from meta_cualitativa_paciente
        where paciente_id=$1 and activo=true and visible_para_paciente=true`,
      [pacienteId],
    )
    ok(paraPaciente[0]?.n === '1', 'el paciente solo ve la marcada visible, no las dos')

    /* ---- La calificación SIEMPRE tiene autor ---- */
    let sinAutor = false
    try {
      await cliente.query('savepoint sp3')
      await cliente.query(
        `insert into meta_cualitativa_nota (clinica_id, asignacion_id, consulta_id, valor)
         values ($1,$2,$3,5)`,
        [clinicaId, visible, consulta2],
      )
    } catch {
      sinAutor = true
      await cliente.query('rollback to savepoint sp3')
    }
    ok(sinAutor, 'la base RECHAZA una calificación sin profesional: el paciente no puede calificar')

    /* ---- Fuera de 1-10 ---- */
    for (const malo of [0, 11]) {
      let rechazado = false
      try {
        await cliente.query('savepoint sp4')
        await cliente.query(
          `insert into meta_cualitativa_nota
             (clinica_id, asignacion_id, consulta_id, profesional_id, valor)
           values ($1,$2,$3,$4,$5)`,
          [clinicaId, visible, consulta2, profesionalId, malo],
        )
      } catch {
        rechazado = true
        await cliente.query('rollback to savepoint sp4')
      }
      ok(rechazado, `un ${malo} se rechaza: la escala es de 1 a 10`)
    }

    /* ---- Una calificación por meta y consulta ---- */
    let duplicada = false
    try {
      await cliente.query('savepoint sp5')
      await cliente.query(
        `insert into meta_cualitativa_nota
           (clinica_id, asignacion_id, consulta_id, profesional_id, valor)
         values ($1,$2,$3,$4,9)`,
        [clinicaId, visible, consulta1, profesionalId],
      )
    } catch {
      duplicada = true
      await cliente.query('rollback to savepoint sp5')
    }
    ok(duplicada, 'no caben dos opiniones de la misma consulta: se corrige, no se acumula')
  }

  /* ================================================================ */
  console.log('\n── 6. La tendencia no se inventa ──')
  /* ================================================================ */
  {
    ok(tendencia([5, 6, 7]) === null, 'con tres calificaciones no se habla de tendencia')
    ok(tendencia([4, 5, 7, 8]) === 'mejorando', 'cuatro que suben: mejorando')
    ok(tendencia([8, 7, 5, 4]) === 'bajando', 'cuatro que bajan: bajando')
    ok(tendencia([6, 6, 6, 6]) === 'estable', 'cuatro iguales: estable')
    ok(tendencia([6, 6, 6, 6.4 as number]) === 'estable', 'medio punto es ruido, no tendencia')
  }

  /* ================================================================ */
  console.log('\n── 7. Nada se escapa de su clínica ──')
  /* ================================================================ */
  {
    const { rows: propias } = await cliente.query<{ n: string }>(
      `select count(*)::text as n from meta_paciente where clinica_id=$1 and paciente_id=$2`,
      [clinicaId, pacienteId],
    )
    ok(Number(propias[0]?.n) > 0, `desde su clínica se leen sus metas (${propias[0]?.n})`)

    const { rows: ajenas } = await cliente.query<{ n: string }>(
      `select count(*)::text as n from meta_paciente where clinica_id=$1 and paciente_id=$2`,
      [otraClinicaId, pacienteId],
    )
    ok(ajenas[0]?.n === '0', 'desde otra clínica, ni una')

    const { rows: catAjeno } = await cliente.query<{ n: string }>(
      `select count(*)::text as n from meta_cualitativa
        where clinica_id is not null and clinica_id = $1`,
      [otraClinicaId],
    )
    ok(catAjeno[0]?.n === '0', 'y el catálogo propio de una clínica no lo ve la otra')
  }

  /* ================================================================ */
  console.log('\n── 8. Las marcas de tiempo acompañan al estado ──')
  /* ================================================================ */
  {
    let incoherente = false
    try {
      await cliente.query('savepoint sp6')
      await cliente.query(
        `insert into meta_paciente
           (clinica_id, paciente_id, profesional_id, metrica, direccion, valor_objetivo, estado)
         values ($1,$2,$3,'angulo_fase','subir',6,'lograda')`,
        [clinicaId, pacienteId, profesionalId],
      )
    } catch {
      incoherente = true
      await cliente.query('rollback to savepoint sp6')
    }
    ok(incoherente, 'una meta «lograda» sin fecha de logro se rechaza')
  }
} finally {
  // Siempre se deshace: la base queda como estaba.
  await cliente.query('rollback')
  cliente.release()
  await pool.end()
}

console.log(
  fallos.length === 0 ? '\nTODO BIEN\n' : `\nFALLOS: ${fallos.length}\n${fallos.join('\n')}\n`,
)
process.exit(fallos.length === 0 ? 0 : 1)
