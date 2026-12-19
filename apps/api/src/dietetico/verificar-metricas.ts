/**
 * R58, ola 2 - Ejercicio y calidad del sueño, contra una base real.
 *
 * Lo que de verdad hay que comprobar aquí no son los rangos —eso lo dice un
 * CHECK— sino la decisión de fondo: que **dos sesiones de ejercicio el mismo
 * día entren las dos** y que **dos calificaciones de sueño del mismo día sean
 * una sola**. Son las dos mitades de la contradicción que obligó a tratarlas
 * distinto, y es lo que se rompería sin avisar si alguien «unifica» el
 * anclaje más adelante.
 *
 * Se ejecuta con `npm run verificar:metricas -w @nutrismart/api` y necesita
 * `DATABASE_URL` apuntando a una base con las migraciones aplicadas. Crea sus
 * propias filas y las borra al terminar.
 */
import { pool, closeDb } from '../db.js'

let fallos = 0
let total = 0

function ok(condicion: boolean, mensaje: string): void {
  total += 1
  if (!condicion) fallos += 1
  console.log(`  ${condicion ? '✓' : '✗'} ${mensaje}`)
}

const ZONA = 'America/Costa_Rica'

/** Clínica y paciente de prueba, creados y borrados por este script. */
const CLINICA = '00000000-0000-0000-0000-0000000f0001'
const PACIENTE = '00000000-0000-0000-0000-0000000f0002'

async function sembrar(): Promise<void> {
  await pool.query(
    `insert into clinica (id, nombre_comercial, pais)
     values ($1, 'Clinica de prueba R58', 'CR')
     on conflict (id) do nothing`,
    [CLINICA],
  )
  await pool.query(
    `insert into paciente (id, clinica_id, nombre) values ($1, $2, 'Paciente de prueba R58')
     on conflict (id) do nothing`,
    [PACIENTE, CLINICA],
  )
  await pool.query(`delete from registro_metrica where paciente_id = $1`, [PACIENTE])
}

async function limpiar(): Promise<void> {
  await pool.query(`delete from registro_metrica where paciente_id = $1`, [PACIENTE])
  await pool.query(`delete from paciente where id = $1`, [PACIENTE])
  await pool.query(`delete from clinica where id = $1`, [CLINICA])
}

/** El mediodía del día de hoy en la zona de la clínica, como lo hace la API. */
async function anclaDeHoy(): Promise<string> {
  const { rows } = await pool.query<{ ancla: string }>(
    `select (((now() at time zone $1)::date + time '12:00') at time zone $1)::text as ancla`,
    [ZONA],
  )
  return rows[0]!.ancla
}

/** Inserta como la API: con `on conflict` sobre el índice de deduplicación. */
async function apuntar(
  tipo: string,
  valor: number,
  medidoEn: string | null,
  unidad: string,
): Promise<void> {
  await pool.query(
    `insert into registro_metrica
       (clinica_id, paciente_id, tipo, valor, unidad, medido_en)
     values ($1,$2,$3,$4,$5, coalesce($6::timestamptz, now()))
     on conflict (paciente_id, tipo, medido_en, fuente) where activo = true
     do update set valor = excluded.valor`,
    [CLINICA, PACIENTE, tipo, valor, unidad, medidoEn],
  )
}

async function main(): Promise<void> {
  await sembrar()

  console.log('\n── El enum trae las dos métricas nuevas ──')
  const { rows: etiquetas } = await pool.query<{ v: string }>(
    `select unnest(enum_range(null::tipo_metrica))::text as v`,
  )
  const valores = etiquetas.map((e) => e.v)
  ok(valores.includes('ejercicio'), `el enum incluye 'ejercicio' (${valores.join(', ')})`)
  ok(valores.includes('sueno'), "el enum incluye 'sueno'")

  console.log('\n── Ejercicio: cada sesión es una fila ──')
  // Dos sesiones el mismo día, a horas distintas: las dos valen.
  const hoy = (await anclaDeHoy()).slice(0, 10)
  await apuntar('ejercicio', 30, `${hoy} 07:15`, 'min')
  await apuntar('ejercicio', 45, `${hoy} 18:40`, 'min')

  const { rows: ej } = await pool.query<{ sesiones: string; minutos: string }>(
    `select count(*) as sesiones, coalesce(sum(valor),0) as minutos
       from registro_metrica
      where paciente_id = $1 and tipo = 'ejercicio' and activo = true`,
    [PACIENTE],
  )
  ok(Number(ej[0]!.sesiones) === 2, `dos sesiones el mismo día son DOS filas (${ej[0]!.sesiones})`)
  ok(
    Number(ej[0]!.minutos) === 75,
    `los minutos se suman: 30 + 45 = ${Number(ej[0]!.minutos)}`,
  )

  console.log('\n── Sueño: una calificación por día, y corregir no duplica ──')
  const ancla = await anclaDeHoy()
  await apuntar('sueno', 6, ancla, '/10')
  await apuntar('sueno', 8, ancla, '/10')

  const { rows: su } = await pool.query<{ filas: string; valor: string }>(
    `select count(*) as filas, max(valor) as valor
       from registro_metrica
      where paciente_id = $1 and tipo = 'sueno' and activo = true`,
    [PACIENTE],
  )
  ok(Number(su[0]!.filas) === 1, `dos calificaciones del mismo día son UNA fila (${su[0]!.filas})`)
  ok(Number(su[0]!.valor) === 8, `y vale la última: ${Number(su[0]!.valor)}`)

  // El ancla es el mediodía, no la medianoche: con medianoche, un huso al
  // oeste manda la medición al día anterior.
  const { rows: hora } = await pool.query<{ h: string }>(
    `select to_char(medido_en at time zone $2, 'HH24:MI') as h
       from registro_metrica
      where paciente_id = $1 and tipo = 'sueno' and activo = true`,
    [PACIENTE, ZONA],
  )
  ok(hora[0]!.h === '12:00', `el sueño queda anclado al mediodía (${hora[0]!.h})`)

  console.log('\n── Los rangos los defiende la base ──')
  for (const [tipo, valor, etiqueta] of [
    ['sueno', 0, 'sueño 0'],
    ['sueno', 11, 'sueño 11'],
    ['ejercicio', 0, 'ejercicio 0 minutos'],
    ['ejercicio', 1441, 'ejercicio 1441 minutos'],
  ] as const) {
    let rechazado = false
    try {
      await apuntar(tipo, valor, `${hoy} 03:0${Math.abs(valor) % 10}`, tipo === 'sueno' ? '/10' : 'min')
    } catch {
      rechazado = true
    }
    ok(rechazado, `${etiqueta} se rechaza`)
  }

  for (const [tipo, valor, etiqueta] of [
    ['sueno', 1, 'sueño 1'],
    ['sueno', 10, 'sueño 10'],
    ['ejercicio', 1, 'ejercicio 1 minuto'],
    ['ejercicio', 1440, 'ejercicio 1440 minutos'],
  ] as const) {
    let aceptado = true
    try {
      // Horas distintas para no chocar entre ellas en el índice.
      await apuntar(
        tipo,
        valor,
        `${hoy} 0${valor % 9}:${String(valor % 60).padStart(2, '0')}`,
        tipo === 'sueno' ? '/10' : 'min',
      )
    } catch {
      aceptado = false
    }
    ok(aceptado, `${etiqueta} se acepta`)
  }

  console.log('\n── Sin reglas de alerta nuevas ──')
  const { rows: alertas } = await pool.query<{ n: string }>(
    `select count(*) as n from pg_enum e
       join pg_type t on t.oid = e.enumtypid
      where t.typname = 'alerta_metrica' and e.enumlabel in ('ejercicio','sueno')`,
  )
  ok(
    Number(alertas[0]!.n) === 0,
    'ejercicio y sueño NO entraron en el enum de métricas de alerta',
  )

  console.log(
    fallos === 0
      ? `\nTODO BIEN - ${total} comprobaciones\n`
      : `\nFALLOS: ${fallos} de ${total}\n`,
  )
}

await main()
  .catch((e) => {
    console.error(e)
    fallos += 1
  })
  .finally(async () => {
    await limpiar().catch(() => {})
    await closeDb()
  })

process.exit(fallos === 0 ? 0 : 1)
