/**
 * De dónde sale el valor actual de cada meta, y cómo se cuenta el avance.
 *
 * ## Por qué un módulo y no código en cada ruta
 *
 * El avance lo necesitan DOS pantallas —la pestaña «Metas» del profesional y
 * «Hacia tu meta» del paciente— y tienen que dar el mismo número. Si la
 * nutricionista le dice «vas por el 60 %» y el teléfono dice 55, el que
 * pierde credibilidad es el sistema.
 *
 * ## Las métricas no vienen todas del mismo sitio, y eso importa
 *
 * Cuatro salen de `medicion_antropometrica`: las mide el profesional **en
 * consulta**, con su báscula y su equipo. La quinta —calidad del sueño— sale
 * de `registro_metrica`, donde la apunta **el paciente en casa**, del 1 al 10.
 *
 * `Progreso.tsx` de la app del paciente defiende esa separación («En
 * consulta» vs «En casa») y tiene razón: no son datos comparables. Aquí no se
 * mezclan en ningún promedio; cada meta lee de su fuente y punto.
 *
 * ## El sueño va por PROMEDIO SEMANAL, no por el último dato
 *
 * Una noche mala no es un retroceso. La calidad del sueño es lo único que el
 * paciente apunta a diario, y tomar el último valor convertiría la meta en
 * una moneda al aire: hoy 8, mañana 4. El promedio de los últimos siete días
 * es lo que de verdad dice cómo está durmiendo.
 *
 * No existía: el único `avg()` del backend era el del peso. Se construye
 * aquí.
 */
import type { PoolClient } from 'pg'
import { pool } from '../db.js'

export type Metrica = 'peso' | 'grasa_pct' | 'masa_muscular' | 'angulo_fase' | 'sueno_calidad'
export type Direccion = 'bajar' | 'subir' | 'mantener'

/** Cómo se presenta cada métrica. La unidad vive aquí, no en la base. */
export const METRICAS: Record<
  Metrica,
  { etiqueta: string; unidad: string; decimales: number; fuente: 'consulta' | 'casa' }
> = {
  peso: { etiqueta: 'Peso', unidad: 'kg', decimales: 1, fuente: 'consulta' },
  grasa_pct: { etiqueta: 'Grasa corporal', unidad: '%', decimales: 1, fuente: 'consulta' },
  masa_muscular: { etiqueta: 'Masa muscular', unidad: 'kg', decimales: 1, fuente: 'consulta' },
  angulo_fase: { etiqueta: 'Ángulo de fase', unidad: '°', decimales: 2, fuente: 'consulta' },
  sueno_calidad: { etiqueta: 'Calidad del sueño', unidad: '/10', decimales: 1, fuente: 'casa' },
}

/** La columna de `medicion_antropometrica` de cada métrica de consulta. */
const COLUMNA: Record<Exclude<Metrica, 'sueno_calidad'>, string> = {
  peso: 'peso_kg',
  grasa_pct: 'pct_grasa',
  masa_muscular: 'masa_muscular_kg',
  angulo_fase: 'angulo_fase',
}

export interface PuntoSerie {
  fecha: string
  valor: number
}

/**
 * La serie de una métrica: lo que se dibuja y de donde sale el valor actual.
 *
 * Devuelve TODA la serie y no solo el último punto porque la pestaña «Metas»
 * dibuja la evolución, y pedir dos veces lo mismo —una para el número y otra
 * para la gráfica— es la forma segura de que los dos acaben discrepando.
 */
export async function serieDeMetrica(
  clinicaId: string,
  pacienteId: string,
  metrica: Metrica,
  /**
   * Para leer DENTRO de una transacción abierta.
   *
   * Mismo patrón que `pacientes/repositorio.ts`. Lo necesita el arnés, que
   * construye su escenario en una transacción que luego deshace: sin esto,
   * `pool.query` coge OTRA conexión y no ve nada de lo que la prueba acaba de
   * insertar — y la prueba mide una serie vacía creyendo que mide la suya.
   */
  cliente?: PoolClient,
): Promise<PuntoSerie[]> {
  const ejecutor = cliente ?? pool
  if (metrica === 'sueno_calidad') return serieSuenoSemanal(clinicaId, pacienteId, ejecutor)

  const col = COLUMNA[metrica]
  const { rows } = await ejecutor.query<{ fecha: string; valor: string }>(
    `select to_char(fecha_medicion,'YYYY-MM-DD') as fecha, ${col}::text as valor
       from medicion_antropometrica
      where clinica_id = $1 and paciente_id = $2 and ${col} is not null
      order by fecha_medicion asc`,
    [clinicaId, pacienteId],
  )
  return rows.map((r) => ({ fecha: r.fecha, valor: Number(r.valor) }))
}

/**
 * El promedio semanal de calidad del sueño.
 *
 * Una fila por semana, con la fecha del lunes. Se ancla al huso de Costa Rica
 * —como el resto de lo que apunta el paciente— para que «la semana» empiece
 * donde empieza para él y no donde empieza en UTC.
 *
 * Se piden 26 semanas: medio año es suficiente para ver una tendencia y corto
 * para no mandar al teléfono una serie que nadie va a mirar.
 */
async function serieSuenoSemanal(
  clinicaId: string,
  pacienteId: string,
  ejecutor: PoolClient | typeof pool,
): Promise<PuntoSerie[]> {
  const { rows } = await ejecutor.query<{ semana: string; promedio: string }>(
    `select to_char(
              date_trunc('week', medido_en at time zone 'America/Costa_Rica'),
              'YYYY-MM-DD'
            ) as semana,
            round(avg(valor)::numeric, 1)::text as promedio
       from registro_metrica
      where clinica_id = $1 and paciente_id = $2
        and tipo = 'sueno' and activo = true and valor is not null
        and medido_en >= now() - interval '26 weeks'
      group by 1
      order by 1 asc`,
    [clinicaId, pacienteId],
  )
  return rows.map((r) => ({ fecha: r.semana, valor: Number(r.promedio) }))
}

export interface Avance {
  /** El último valor conocido, o null si nunca se midió. */
  actual: number | null
  fechaActual: string | null
  /**
   * De 0 a 100. null cuando no se puede calcular, que NO es lo mismo que 0:
   *
   *   · no hay valor de partida (la meta se fijó antes de medir nada),
   *   · no hay ninguna medición todavía,
   *   · la dirección es `mantener`, que no tiene recorrido que recorrer.
   *
   * Se limita a [0, 100]: por debajo de la partida el avance es 0 —no
   * negativo, que se lee como castigo— y pasado el objetivo es 100.
   */
  porcentaje: number | null
  /** Lo que falta, en la unidad de la métrica. null si no se puede saber. */
  restante: number | null
  /** true cuando el valor actual ya cumple el objetivo. */
  alcanzada: boolean
}

/**
 * Cuánto se ha avanzado hacia la meta.
 *
 * El recorrido es de la PARTIDA al OBJETIVO, no de cero: bajar de 95 a 90
 * teniendo 85 de meta es la mitad del camino, no el 94 %. Por eso la partida
 * se guarda en la fila y no se recalcula.
 */
export function calcularAvance(
  serie: PuntoSerie[],
  direccion: Direccion,
  objetivo: number,
  partida: number | null,
): Avance {
  const ultimo = serie[serie.length - 1] ?? null
  const actual = ultimo?.valor ?? null
  const fechaActual = ultimo?.fecha ?? null

  if (actual === null) {
    return { actual: null, fechaActual: null, porcentaje: null, restante: null, alcanzada: false }
  }

  const alcanzada =
    direccion === 'bajar'
      ? actual <= objetivo
      : direccion === 'subir'
        ? actual >= objetivo
        : // `mantener`: se considera cumplida mientras no se aleje más de un
          // 5 % del objetivo. Sin tolerancia, «mantener 70 kg» estaría
          // incumplida con 70,1.
          Math.abs(actual - objetivo) <= Math.abs(objetivo) * 0.05

  if (direccion === 'mantener' || partida === null || partida === objetivo) {
    return {
      actual,
      fechaActual,
      porcentaje: null,
      restante: Math.round((objetivo - actual) * 100) / 100,
      alcanzada,
    }
  }

  const recorrido = objetivo - partida
  const hecho = actual - partida
  const bruto = (hecho / recorrido) * 100
  const porcentaje = Math.max(0, Math.min(100, Math.round(bruto)))

  return {
    actual,
    fechaActual,
    porcentaje,
    restante: Math.round((objetivo - actual) * 100) / 100,
    alcanzada,
  }
}

/**
 * La tendencia de una serie de calificaciones, en una palabra.
 *
 * Compara el promedio de la primera mitad con el de la segunda. Con menos de
 * cuatro puntos devuelve null: tres consultas no son una tendencia, y decir
 * «vas mejorando» por dos puntos de diferencia entre dos visitas es
 * inventarse un dato.
 */
export function tendencia(valores: number[]): 'mejorando' | 'estable' | 'bajando' | null {
  if (valores.length < 4) return null
  const mitad = Math.floor(valores.length / 2)
  const media = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
  const antes = media(valores.slice(0, mitad))
  const ahora = media(valores.slice(mitad))
  const delta = ahora - antes
  // Medio punto en una escala de 10 es ruido, no tendencia.
  if (Math.abs(delta) < 0.5) return 'estable'
  return delta > 0 ? 'mejorando' : 'bajando'
}
