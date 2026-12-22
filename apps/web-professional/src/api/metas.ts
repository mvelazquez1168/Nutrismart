/** Metas del paciente — R59. */
import { apiGet, apiPost, apiPut } from './client'

export type Metrica = 'peso' | 'grasa_pct' | 'masa_muscular' | 'angulo_fase' | 'sueno_calidad'
export type Direccion = 'bajar' | 'subir' | 'mantener'
export type EstadoMeta = 'borrador' | 'activa' | 'lograda' | 'cerrada'

export interface PuntoSerie {
  fecha: string
  valor: number
}

export interface Avance {
  actual: number | null
  fechaActual: string | null
  /** De 0 a 100. null = no se puede calcular (ver `metas/calculo.ts`). */
  porcentaje: number | null
  restante: number | null
  alcanzada: boolean
}

export interface MetaCuantitativa {
  id: string
  metrica: Metrica
  etiqueta: string
  unidad: string
  /** «En consulta» o «en casa»: no son datos comparables y la pantalla lo dice. */
  fuente: 'consulta' | 'casa'
  direccion: Direccion
  valorObjetivo: number
  valorPartida: number | null
  fechaObjetivo: string | null
  nota: string | null
  estado: EstadoMeta
  creadaEn: string
  logradaEn: string | null
  cerradaEn: string | null
  profesional: string | null
  avance: Avance
  serie: PuntoSerie[]
}

export interface CalificacionMeta {
  numeroConsulta: number
  fecha: string
  valor: number
  nota: string | null
}

export interface MetaCualitativa {
  /** El id de la ASIGNACIÓN, que es lo que se califica. */
  id: string
  metaId: string
  nombre: string
  descripcion: string | null
  calificarEnConsulta: boolean
  visibleParaPaciente: boolean
  serie: CalificacionMeta[]
  ultima: number | null
  tendencia: 'mejorando' | 'estable' | 'bajando' | null
}

export interface EntradaCatalogo {
  id: string
  nombre: string
  descripcion: string | null
  deFabrica: boolean
  asignada: boolean
}

export interface MetasPaciente {
  cuantitativas: MetaCuantitativa[]
  cualitativas: MetaCualitativa[]
  catalogo: EntradaCatalogo[]
  metricas: { clave: Metrica; etiqueta: string; unidad: string; decimales: number; fuente: string }[]
}

export function getMetas(pacienteId: string, signal?: AbortSignal): Promise<MetasPaciente> {
  return apiGet<MetasPaciente>(`/api/pacientes/${pacienteId}/metas`, signal)
}

export function guardarMetaCuantitativa(
  pacienteId: string,
  datos: {
    metrica: Metrica
    direccion: Direccion
    valorObjetivo: number
    valorPartida?: number | null
    fechaObjetivo?: string | null
    nota?: string | null
    consultaId?: string | null
  },
): Promise<{ id: string; estado: EstadoMeta; publicada: boolean }> {
  return apiPut(`/api/pacientes/${pacienteId}/metas/cuantitativas`, datos)
}

export function cerrarMeta(
  pacienteId: string,
  metaId: string,
  lograda: boolean,
): Promise<{ id: string; estado: EstadoMeta }> {
  return apiPost(`/api/pacientes/${pacienteId}/metas/${metaId}/cerrar`, { lograda })
}

export function crearMetaCualitativa(datos: {
  nombre: string
  descripcion?: string | null
}): Promise<EntradaCatalogo> {
  return apiPost('/api/clinica/metas-cualitativas', datos)
}

export function asignarMetaCualitativa(
  pacienteId: string,
  metaId: string,
  datos: { activo?: boolean; calificarEnConsulta?: boolean; visibleParaPaciente?: boolean },
): Promise<{
  id: string
  calificarEnConsulta: boolean
  visibleParaPaciente: boolean
  activo: boolean
}> {
  return apiPut(`/api/pacientes/${pacienteId}/metas-cualitativas/${metaId}`, datos)
}

export function calificarMetas(
  pacienteId: string,
  consultaId: string,
  calificaciones: { asignacionId: string; valor: number; nota?: string | null }[],
): Promise<{ guardadas: number }> {
  return apiPut(`/api/pacientes/${pacienteId}/consultas/${consultaId}/metas-cualitativas`, {
    calificaciones,
  })
}
