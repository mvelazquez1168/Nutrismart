/**
 * Borrador de la calculadora, por paciente — CALC-1.
 *
 * Es el estado EN CURSO del formulario, no el resultado aplicado. El
 * resultado sigue viajando por `aplicar()` a la conclusión
 * (`conclusion_valoracion.datos_calculadora`), que se versiona con la
 * consulta; esto es «dónde se quedó el profesional la última vez».
 */
import { apiGet, apiPut } from './client'

/**
 * Las entradas del formulario que se persisten.
 *
 * Todo opcional: un borrador guardado antes de que existiera un campo no lo
 * trae, y la pantalla tiene que poder abrirlo igual. Los numéricos van como
 * CADENA, el mismo tipo que tienen en el estado de la calculadora — guardar
 * `number` obligaría a convertir en los dos sentidos y un campo a medio
 * teclear («1.») no sobreviviría al viaje.
 */
export interface BorradorCalculadora {
  /* Sección A — antropometría */
  genero?: string | null
  edad?: string
  pesoActual?: string
  pesoUsual?: string
  talla?: string
  rodilla?: string
  muneca?: string
  braquial?: string
  abdominal?: string
  cadera?: string
  pctGrasa?: string
  mlg?: string
  /** De dónde salió la masa libre de grasa que se ve en la casilla (CALC-2). */
  mlgOrigen?: 'calculada' | 'medida' | 'editada'

  /* Sección A — método y factores */
  metodoGeb?: string
  pal?: string
  ft?: string
  fe?: string
  geeFilas?: { id: string; actividad: string; mets: string; kg: string; minutos: string }[]

  pesoUtilizar?: string
  piUtilizar?: string
  imcDeseado?: string

  /** Meses de restricción de la regla de 7700 (CALC-3). */
  mesesRestriccion?: string

  /* Sección B — distribución */
  metodoDieta?: string
  choPct?: string
  protPct?: string
  grasaPct?: string
  reqDieta?: string
  porciones?: Record<string, number>
  naRecomendado?: string
  naAportado?: string
  sodioMg?: number | null
}

export interface EstadoCalculadora {
  datos: BorradorCalculadora
  /** ISO, o null si nunca se guardó. */
  actualizadoEn: string | null
}

export function getCalculadora(
  pacienteId: string,
  signal?: AbortSignal,
): Promise<EstadoCalculadora> {
  return apiGet<EstadoCalculadora>(`/api/pacientes/${pacienteId}/calculadora`, signal)
}

export function guardarCalculadora(
  pacienteId: string,
  datos: BorradorCalculadora,
): Promise<{ actualizadoEn: string }> {
  return apiPut<{ actualizadoEn: string }>(`/api/pacientes/${pacienteId}/calculadora`, { datos })
}
