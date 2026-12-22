/** Cliente de API de la app del paciente. */
import { tokenVigente } from './keycloak'

const BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:4001'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly codigo?: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

async function pedir<T>(ruta: string, opciones: RequestInit & { conAuth: boolean }): Promise<T> {
  const { conAuth, ...resto } = opciones
  const cabeceras: Record<string, string> = { Accept: 'application/json' }
  if (conAuth) cabeceras['Authorization'] = `Bearer ${await tokenVigente()}`
  if (resto.body !== undefined) cabeceras['Content-Type'] = 'application/json'

  let respuesta: Response
  try {
    respuesta = await fetch(`${BASE}${ruta}`, { ...resto, headers: cabeceras })
  } catch {
    throw new ApiError(0, 'No hay conexión con el servidor. Revisa tu red.')
  }

  if (!respuesta.ok) {
    let mensaje = 'Algo no ha salido bien'
    let codigo: string | undefined
    try {
      const cuerpo = (await respuesta.json()) as { error?: string; message?: string }
      mensaje = cuerpo.message ?? mensaje
      codigo = cuerpo.error
    } catch {
      /* el cuerpo no era JSON: nos quedamos con el estado */
    }
    throw new ApiError(respuesta.status, mensaje, codigo)
  }

  // 204 no trae cuerpo: intentar parsearlo lanzaría.
  if (respuesta.status === 204) return undefined as T
  return (await respuesta.json()) as T
}

export interface InfoInvitacion {
  nombrePaciente: string
  nombreClinica: string
  expiraEn: string
}

export interface Yo {
  id: string
  nombre: string
  correo: string | null
  telefono: string | null
  fechaNacimiento: string | null
  sexo: string | null
  clinica: {
    nombre: string
    colorPrimario: string | null
    tieneLogo: boolean
    /** R53. Ya montada por el servidor; null si la clínica no tiene logo. */
    logoUrl: string | null
  }
}

export interface Dashboard {
  pesoActual: { pesoKg: number; fecha: string } | null
  historialPeso: { pesoKg: number; fecha: string }[]
  proximaCita: {
    inicio: string
    duracionMinutos: number | null
    tipo: string | null
    profesional: string | null
  } | null
  plan: {
    kcal: number | null
    pctProteina: number | null
    pctCho: number | null
    pctGrasa: number | null
    proteinaG: number | null
    choG: number | null
    grasaG: number | null
    fecha: string
  } | null
  acuerdos: { texto: string; cumplido: boolean }[]
  mensajesSinLeer: number
}

/** Pública: el paciente aún no tiene cuenta cuando la llama. */
export function getInvitacion(token: string): Promise<InfoInvitacion> {
  return pedir<InfoInvitacion>(`/api/invitacion/${encodeURIComponent(token)}`, { conAuth: false })
}

export function vincular(token: string): Promise<{ mensaje: string }> {
  return pedir(`/api/invitacion/${encodeURIComponent(token)}/vincular`, {
    method: 'POST',
    conAuth: true,
  })
}

/**
 * Una ruta relativa de la API, lista para un `src` o un `href`.
 *
 * El servidor devuelve rutas sin host (`/api/brand/logo?...`). En dev
 * `VITE_API_URL` va vacía y todo pasa por el proxy de Vite, así que la
 * ruta tal cual vale; en producción hay que anteponer el host. Esto
 * resuelve los dos casos en un sitio.
 */
export function urlApi(ruta: string): string {
  return `${BASE}${ruta}`
}

export function getYo(): Promise<Yo> {
  return pedir<Yo>('/api/paciente/yo', { conAuth: true })
}

export function getDashboard(): Promise<Dashboard> {
  return pedir<Dashboard>('/api/paciente/dashboard', { conAuth: true })
}

/* ---- PAC-03 · Mensajería ---- */

export interface Conversacion {
  id: string
  profesional: string
  mensajesSinLeer: number
}

export interface Mensaje {
  id: string
  autorTipo: 'profesional' | 'paciente'
  contenido: string
  leido: boolean
  createdAt: string
}

export function getConversacion(): Promise<Conversacion> {
  return pedir<Conversacion>('/api/paciente/conversacion', { conAuth: true })
}

/** `desde` filtra por marca de tiempo: se le pasa el createdAt del último. */
export function getMensajes(desde?: string): Promise<Mensaje[]> {
  const q = desde ? `?desde=${encodeURIComponent(desde)}` : ''
  return pedir<Mensaje[]>(`/api/paciente/conversacion/mensajes${q}`, { conAuth: true })
}

export function enviarMensaje(contenido: string): Promise<Mensaje> {
  return pedir<Mensaje>('/api/paciente/conversacion/mensajes', {
    method: 'POST',
    conAuth: true,
    body: JSON.stringify({ contenido }),
  })
}

/* ---- PAC-04 · Plan y acuerdos ---- */

export interface AcuerdoPaciente {
  index: number
  texto: string
  /** Lo que marcó el profesional en consulta. */
  cumplidoProfesional: boolean
  /** Lo que reporta el paciente desde la app. */
  cumplidoPaciente: boolean
  registradoEn: string | null
  notaPaciente: string | null
}

export interface PlanPaciente {
  consultaId: string
  numeroConsulta: number
  fecha: string
  profesional: string | null
  kcal: number | null
  pctProteina: number | null
  pctCho: number | null
  pctGrasa: number | null
  proteinaG: number | null
  choG: number | null
  grasaG: number | null
  restricciones: string[]
  suplementos: string | null
  /**
   * La meta de peso que fijó el profesional — R47.
   *
   * null = no la fijó. La fecha solo existe si existe el peso (lo garantiza
   * un CHECK en la base).
   */
  pesoObjetivo: number | null
  fechaObjetivoPeso: string | null
  /** Los objetivos del tratamiento, en las palabras del profesional. */
  objetivos: string | null
  /** Lo que el profesional indicó hacer. Es el «plan prescrito». */
  recomendaciones: string[]
  acuerdos: AcuerdoPaciente[]
  /**
   * Los grupos de alimentos con sus porciones — R59.
   *
   * Salen de `conclusion_valoracion.datos_calculadora`, y **hasta ahora no
   * viajaban al paciente**: tenía un plan con calorías y macros y ninguna
   * forma de saber cuántas frutas le tocaban.
   *
   * `nota` es opcional y la escribe la nutricionista. `null` significa que no
   * escribió nada — no hay consejos de fábrica.
   */
  gruposAlimentos: { grupo: string; porciones: number; nota: string | null }[]
  /** La meta calórica de la calculadora. `kcal` manda si las dos existen. */
  metaCalorica: number | null
  /**
   * El patrón diario y el ejemplo de menú del plan ACTIVO — R59.
   *
   * De `plan_alimentario`/`plan_comida`, que tampoco viajaban: el plan
   * alimentario era invisible para quien tiene que seguirlo.
   *
   * Solo las franjas con algo escrito, en orden cronológico — lo da el enum
   * `tiempo_comida_plan` de la migración 041.
   */
  comidas: { tipoComida: string; patron: string | null; ejemploMenu: string | null }[]
}

export function getPlan(): Promise<{ plan: PlanPaciente | null; mensaje?: string }> {
  return pedir('/api/paciente/plan', { conAuth: true })
}

export function cumplirAcuerdo(
  consultaId: string,
  index: number,
  cumplido: boolean,
): Promise<{ cumplido: boolean; registradoEn: string }> {
  return pedir(`/api/paciente/acuerdos/${consultaId}/${index}/cumplir`, {
    method: 'POST',
    conAuth: true,
    body: JSON.stringify({ cumplido }),
  })
}

/* ---- AGE-02 · Agenda del paciente ---- */

export interface CitaPaciente {
  id: string
  inicio: string
  duracionMinutos: number
  tipo: string
  estado: 'programada' | 'confirmada' | 'completada' | 'cancelada' | 'no_asistio'
  motivo: string | null
  profesional: string | null
}

export interface AgendaPaciente {
  proxima: CitaPaciente | null
  siguientes: CitaPaciente[]
  historial: CitaPaciente[]
}

export function getCitasPaciente(): Promise<AgendaPaciente> {
  return pedir<AgendaPaciente>('/api/paciente/citas', { conAuth: true })
}

export function confirmarCita(id: string): Promise<{ id: string; estado: string }> {
  return pedir(`/api/paciente/citas/${id}/confirmar`, { method: 'PATCH', conAuth: true })
}

/**
 * Cancelar una cita confirmada — R47.
 *
 * PATCH y no DELETE: la cita no se borra, cambia de estado. El profesional
 * tiene que seguir viendo que ese hueco se liberó.
 */
export function cancelarCita(id: string): Promise<{ id: string; estado: string }> {
  return pedir(`/api/paciente/citas/${id}/cancelar`, { method: 'PATCH', conAuth: true })
}

/* ---- Diario de comidas y métricas ---- */

export const FRANJAS = [
  { clave: 'desayuno', etiqueta: 'Desayuno' },
  { clave: 'media_manana', etiqueta: 'Media mañana' },
  { clave: 'almuerzo', etiqueta: 'Almuerzo' },
  { clave: 'merienda', etiqueta: 'Merienda' },
  { clave: 'cena', etiqueta: 'Cena' },
  { clave: 'extra', etiqueta: 'Otro' },
] as const

export type Franja = (typeof FRANJAS)[number]['clave']

export interface Comida {
  id: string
  tipoComida: Franja
  descripcion: string
  kcal: number | null
  proteinaG: number | null
  choG: number | null
  grasaG: number | null
  actualizadoEn: string
  /**
   * Los alimentos de la comida — R52.
   *
   * Vacío en las comidas del modo simple, donde la descripción es una
   * frase y no hay nada que desglosar. Vienen en la misma respuesta que
   * el día para no pedir los items franja por franja.
   */
  items: ItemComida[]
}

export interface Diario {
  fecha: string
  registros: Comida[]
  totales: {
    kcal: number
    proteinaG: number
    choG: number
    grasaG: number
    /** Comidas apuntadas sin calorías: el total no las incluye. */
    sinEstimar: number
  }
  objetivo: {
    kcal: number | null
    proteinaG: number | null
    choG: number | null
    grasaG: number | null
  } | null
}

export interface DiaSemana {
  fecha: string
  kcal: number
  comidas: number
}

export type TipoMetrica =
  | 'peso'
  | 'presion_arterial'
  | 'glucosa'
  /** Una SESION de ejercicio; su valor son los minutos que duro (R58). */
  | 'ejercicio'
  /** Calidad del sueño de la noche, del 1 al 10 (R58). */
  | 'sueno'
  | 'otro'

export interface Metrica {
  id: string
  tipo: TipoMetrica
  valor: number | null
  sistolica: number | null
  diastolica: number | null
  unidad: string
  nota: string | null
  medidoEn: string
}

export function getDiario(fecha?: string): Promise<Diario> {
  const q = fecha ? `?fecha=${encodeURIComponent(fecha)}` : ''
  return pedir<Diario>(`/api/paciente/diario${q}`, { conAuth: true })
}

export function guardarComida(datos: {
  tipoComida: Franja
  descripcion: string
  fecha?: string
  kcal?: number | null
}): Promise<Comida> {
  return pedir('/api/paciente/diario', {
    method: 'POST',
    conAuth: true,
    body: JSON.stringify(datos),
  })
}

export async function borrarComida(id: string): Promise<void> {
  await pedir<unknown>(`/api/paciente/diario/${id}`, { method: 'DELETE', conAuth: true })
}

export function getSemanaDiario(dias = 7): Promise<DiaSemana[]> {
  return pedir<DiaSemana[]>(`/api/paciente/diario/semana?dias=${dias}`, { conAuth: true })
}

export function getMetricas(tipo?: TipoMetrica, limite = 30): Promise<Metrica[]> {
  const q = new URLSearchParams({ limite: String(limite) })
  if (tipo) q.set('tipo', tipo)
  return pedir<Metrica[]>(`/api/paciente/metricas?${q.toString()}`, { conAuth: true })
}

export function guardarMetrica(datos: {
  tipo: TipoMetrica
  valor?: number
  sistolica?: number
  diastolica?: number
  nota?: string
  /**
   * El día medido, AAAA-MM-DD — R58.
   *
   * Solo lo usan las métricas que el servidor ancla al mediodía (hoy, la
   * calidad del sueño). Para el resto se ignora: el instante es la hora real
   * en que se apuntó.
   */
  fecha?: string
}): Promise<Metrica> {
  return pedir('/api/paciente/metricas', {
    method: 'POST',
    conAuth: true,
    body: JSON.stringify(datos),
  })
}

/* ---- R55 · Agua del día ---- */

export interface AguaHoy {
  /** Fecha en la zona horaria de la clínica, no la del navegador. */
  fecha: string
  /** `null` si el profesional no fijó meta. No se inventa ninguna. */
  metaMl: number | null
  registradoHoyMl: number
}

/**
 * El servidor responde en snake_case en estas dos rutas.
 *
 * Es la forma que fijó el encargo de R55 y se respeta, pero se traduce
 * aquí: el resto de la app es camelCase, y dejar que la diferencia
 * llegue a los componentes obliga a recordar en cuál de las dos está
 * cada pantalla.
 */
interface AguaBruta {
  fecha: string
  meta_ml: number | null
  registrado_hoy_ml: number
}

const aAgua = (b: AguaBruta): AguaHoy => ({
  fecha: b.fecha,
  metaMl: b.meta_ml === null || b.meta_ml === undefined ? null : Number(b.meta_ml),
  registradoHoyMl: Number(b.registrado_hoy_ml ?? 0),
})

export async function getAguaHoy(): Promise<AguaHoy> {
  return aAgua(await pedir<AguaBruta>('/api/gamificacion/agua/hoy', { conAuth: true }))
}

export async function registrarAgua(ml: number): Promise<AguaHoy> {
  return aAgua(
    await pedir<AguaBruta>('/api/gamificacion/agua/registro', {
      method: 'POST',
      conAuth: true,
      body: JSON.stringify({ ml }),
    }),
  )
}

/* ---- Progreso y tareas ---- */

export interface Progreso {
  meses: number
  meta: { pesoObjetivo: number | null; fechaObjetivo: string | null; kcalObjetivo: number | null }
  avance: {
    pesoInicial: number
    pesoActual: number
    objetivo: number
    recorrido: number
    restante: number
    pctCompletado: number
  } | null
  /** Serie medida en consulta: la que cuenta contra la meta. */
  pesoEnConsulta: { fecha: string; pesoKg: number }[]
  /** Promedio semanal de lo que el paciente se pesa en casa. */
  pesoEnCasa: { semana: string; promedio: number; lecturas: number }[]
  calorias: { semana: string; kcalDia: number | null; diasConRegistro: number }[]
  otrasMetricas: {
    tipo: string
    valor: number | null
    sistolica: number | null
    diastolica: number | null
    unidad: string
    medidoEn: string
  }[]
  /**
   * Las metas publicadas — R59.
   *
   * `meta` (arriba) se queda como estaba: es la meta de peso que esta
   * pantalla ya leía. Lo nuevo va aparte para que la tarjeta vieja no cambie
   * de forma el día del despliegue.
   *
   * Solo llega lo publicado. Un borrador de una consulta sin finalizar no
   * está aquí: todavía no es una meta.
   */
  metas: {
    cuantitativas: MetaCuantitativaPaciente[]
    cualitativas: MetaCualitativaPaciente[]
  }
}

export interface MetaCuantitativaPaciente {
  id: string
  metrica: string
  etiqueta: string
  unidad: string
  /** «En consulta» o «en casa»: no son datos comparables y se dice. */
  fuente: 'consulta' | 'casa'
  direccion: 'bajar' | 'subir' | 'mantener'
  valorObjetivo: number
  valorPartida: number | null
  fechaObjetivo: string | null
  nota: string | null
  avance: {
    actual: number | null
    fechaActual: string | null
    /** De 0 a 100. null = no se puede calcular todavía. */
    porcentaje: number | null
    restante: number | null
    alcanzada: boolean
  }
}

export interface MetaCualitativaPaciente {
  id: string
  nombre: string
  descripcion: string | null
  /** Las calificaciones que le puso su nutricionista, por consulta. */
  serie: { fecha: string; valor: number }[]
  ultima: number | null
  tendencia: 'mejorando' | 'estable' | 'bajando' | null
}

export interface Tarea {
  id: string
  titulo: string
  descripcion: string | null
  fechaLimite: string | null
  prioridad: 'alta' | 'normal' | 'baja'
  estado: 'pendiente' | 'completada' | 'archivada'
  completadaEn: string | null
  createdAt: string
  profesional: string | null
}

export function getProgreso(meses = 6): Promise<Progreso> {
  return pedir<Progreso>(`/api/paciente/progreso?meses=${meses}`, { conAuth: true })
}

export function getTareas(soloPendientes = false): Promise<Tarea[]> {
  const q = soloPendientes ? '?estado=pendiente' : ''
  return pedir<Tarea[]>(`/api/paciente/tareas${q}`, { conAuth: true })
}

export function marcarTarea(id: string, completada: boolean): Promise<Tarea> {
  return pedir(`/api/paciente/tareas/${id}`, {
    method: 'PATCH',
    conAuth: true,
    body: JSON.stringify({ completada }),
  })
}

/* ------------------------------------------------------------------ */
/* PAC-07 — contador de porciones                                      */
/* ------------------------------------------------------------------ */

export type ModoDiario = 'simple' | 'detallado'

/** Una medida del alimento: «1 taza (160 g)». R52. */
export interface UnidadAlimento {
  id: string
  nombre: string
  gramosEquivalentes: number
  /** La que se preselecciona al abrir el detalle. Hay exactamente una. */
  esDefecto: boolean
}

export interface Alimento {
  id: string
  nombre: string
  categoria: string
  kcalPor100g: number
  proteinaPor100g: number
  choPor100g: number
  grasaPor100g: number
  /** R52. Null en los 46 alimentos sembrados antes: no se conoce. */
  fibraPor100g: number | null
  porcionTipicaG: number
  unidadPorcion: 'g' | 'ml' | 'pza'
  /** Ficha contrastada contra una fuente (USDA, INCAP). R52. */
  verificado: boolean
  propio: boolean
  /** Siempre al menos dos: la porción típica y los 100 g. R52. */
  unidades: UnidadAlimento[]
}

export interface ItemComida {
  id: string
  alimentoId: string | null
  nombre: string
  cantidadG: number
  /** Nº de unidades («1.5» tazas). Null si se apuntó en gramos. R52. */
  cantidad: number | null
  unidadId: string | null
  /** Null si se apuntó en gramos o si la clínica retiró la medida. */
  unidadNombre: string | null
  kcal: number | null
  proteinaG: number | null
  choG: number | null
  grasaG: number | null
  apuntadoEn: string
}

export function getModoDiario(): Promise<{ modoDiario: ModoDiario }> {
  return pedir('/api/paciente/configuracion', { conAuth: true })
}

export function setModoDiario(modoDiario: ModoDiario): Promise<{ modoDiario: ModoDiario }> {
  return pedir('/api/paciente/configuracion', {
    method: 'PATCH',
    conAuth: true,
    body: JSON.stringify({ modoDiario }),
  })
}

/** Las dos pestañas del buscador de R52. */
export type FuenteAlimento = 'biblioteca' | 'mis-alimentos'

export function buscarAlimentos(
  q: string,
  opciones: { categoria?: string; fuente?: FuenteAlimento; limite?: number } = {},
): Promise<Alimento[]> {
  const p = new URLSearchParams()
  if (q.trim() !== '') p.set('q', q.trim())
  if (opciones.categoria) p.set('categoria', opciones.categoria)
  if (opciones.fuente) p.set('fuente', opciones.fuente)
  if (opciones.limite) p.set('limite', String(opciones.limite))
  const cola = p.toString()
  return pedir(`/api/paciente/alimentos${cola ? `?${cola}` : ''}`, { conAuth: true })
}

export function getAlimento(id: string): Promise<Alimento> {
  return pedir(`/api/paciente/alimentos/${id}`, { conAuth: true })
}

export function getItems(registroId: string): Promise<ItemComida[]> {
  return pedir(`/api/paciente/diario/${registroId}/items`, { conAuth: true })
}

/**
 * Apunta un alimento en una franja del día.
 *
 * Dos formas de decir cuánto: `unidadId` + `cantidad` («1.5 tazas»), que
 * es la de la pantalla de R52, o `cantidadG` en gramos, que es la del
 * modo detallado anterior. Con unidad, los gramos los calcula el
 * servidor desde el catálogo — aquí no se mandan.
 */
export function anadirItem(datos: {
  fecha: string
  tipoComida: Franja
  alimentoId?: string
  nombre?: string
  cantidadG?: number
  unidadId?: string
  cantidad?: number
}): Promise<ItemComida & { registroId: string }> {
  return pedir('/api/paciente/diario/items', {
    method: 'POST',
    conAuth: true,
    body: JSON.stringify(datos),
  })
}

export async function quitarItem(registroId: string, itemId: string): Promise<void> {
  await pedir(`/api/paciente/diario/${registroId}/items/${itemId}`, {
    method: 'DELETE',
    conAuth: true,
  })
}

/* ------------------------------------------------------------------ */
/* PAC-08 — biblioteca                                                 */
/* ------------------------------------------------------------------ */

export const CATEGORIAS_RECURSO = [
  { clave: 'nutricion', etiqueta: 'Nutrición' },
  { clave: 'recetas', etiqueta: 'Recetas' },
  { clave: 'ejercicio', etiqueta: 'Ejercicio' },
  { clave: 'habitos', etiqueta: 'Hábitos' },
  { clave: 'otro', etiqueta: 'Otros' },
] as const

export type TipoRecurso = 'texto' | 'enlace' | 'archivo'

export interface RecursoResumen {
  id: string
  titulo: string
  resumen: string | null
  categoria: string
  tipo: TipoRecurso
  imagenPortadaUrl: string | null
  urlExterna: string | null
  tieneArchivo: boolean
  autor: string
  publicadoEn: string
  leido: boolean
}

export interface Recurso extends Omit<RecursoResumen, 'leido' | 'tieneArchivo'> {
  contenido: string | null
  archivo: { nombre: string; mime: string; tamanoBytes: number } | null
}

/**
 * Trae el archivo de un recurso para **verlo**, no para descargarlo — R47.
 *
 * No sirve un `<a href>`: la API exige la cabecera Authorization y un enlace
 * normal no la envía. Se pide con fetch y se devuelve una dirección de blob
 * que el visor monta en pantalla.
 *
 * ## Lo que esto es y lo que no
 *
 * Antes esto mismo terminaba en un `<a download>` sintético. Se quitó: el
 * material de la biblioteca se consulta dentro de la aplicación.
 *
 * **No es una protección criptográfica y no se presenta como tal.** Los bytes
 * llegan al navegador —tienen que llegar para poder verse— y quien sepa
 * abrir las herramientas de desarrollo los tiene. Lo que se quita es la
 * invitación: ni botón de descargar, ni de compartir, ni barra del visor.
 * Ver el comentario del visor en `pages/Biblioteca.tsx` para el detalle de
 * qué cubre esto y qué no.
 *
 * Quien llama es responsable de `URL.revokeObjectURL` al cerrar: sin eso el
 * blob se queda en memoria hasta recargar la página.
 */
export async function abrirArchivoRecurso(
  id: string,
): Promise<{ url: string; mime: string }> {
  const token = await tokenVigente()
  const r = await fetch(`${BASE}/api/paciente/recursos/${id}/archivo`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!r.ok) throw new ApiError(r.status, 'No se pudo abrir el documento')
  const blob = await r.blob()
  return { url: URL.createObjectURL(blob), mime: blob.type }
}

/* ---- R47 · Preferencias de biblioteca ---- */

export interface PreferenciasBiblioteca {
  /** El catálogo completo, para pintar todas las casillas. */
  categorias: string[]
  /** Las que el paciente sigue. Vacío = no ha elegido, y ve todo. */
  seguidas: string[]
}

export function getPreferenciasBiblioteca(): Promise<PreferenciasBiblioteca> {
  return pedir('/api/paciente/preferencias-biblioteca', { conAuth: true })
}

export function guardarPreferenciasBiblioteca(
  categorias: string[],
): Promise<PreferenciasBiblioteca> {
  return pedir('/api/paciente/preferencias-biblioteca', {
    method: 'PUT',
    conAuth: true,
    body: JSON.stringify({ categorias }),
  })
}

export function getRecursos(
  categoria?: string,
  pagina = 1,
): Promise<{ pagina: number; total: number; hayMas: boolean; recursos: RecursoResumen[] }> {
  const p = new URLSearchParams({ pagina: String(pagina) })
  if (categoria) p.set('categoria', categoria)
  return pedir(`/api/paciente/recursos?${p.toString()}`, { conAuth: true })
}

export function getRecurso(id: string): Promise<Recurso> {
  return pedir(`/api/paciente/recursos/${id}`, { conAuth: true })
}

/* ------------------------------------------------------------------ */
/* PAC-09 — perfil y fondo                                             */
/* ------------------------------------------------------------------ */

/** Los siete campos del avatar ilustrado — R53. */
export interface AvatarPaciente {
  personaje: number
  piel: string
  cabelloEstilo: string
  cabelloColor: string
  ojos: string
  expresion: string
  lentes: boolean
}

/**
 * El avatar Open Peeps que el paciente personalizó — R58.
 *
 * `null` en `Perfil.avatarPeeps` significa que todavía NO lo ha hecho, y
 * entonces se le dibuja el determinista de `pacienteId`. Es distinto de un
 * objeto con valores por defecto: aquello sería una cara que él nunca eligió.
 */
export interface AvatarPeeps {
  cabeza: string
  cara: string
  piel: string
  colorCabello: string
  colorRopa: string
  barba: string | null
  accesorio: string | null
  mascarilla: string | null
}

export interface Perfil {
  modoDiario: ModoDiario
  fondo: 'neutro' | 'verde' | 'azul' | 'morado' | 'salmon' | 'cafe' | 'noche'
  fotoUrl: string | null
  /** El que se muestra: el preferido si lo hay, si no el del expediente. */
  nombre: string
  nombrePreferido: string | null
  /** El del expediente clínico. No lo cambia el paciente. */
  nombreExpediente: string
  /** R53. Una de las diez de `lib/palette.ts`. */
  paleta: string
  avatar: AvatarPaciente
  /** R58. null = no lo ha personalizado; se dibuja el de `pacienteId`. */
  avatarPeeps: AvatarPeeps | null
  /** Siembra el avatar por defecto. Es el uuid que ya tiene en su sesión. */
  pacienteId: string
  /**
   * Si el paciente llegó a construirse un avatar.
   *
   * `avatar` trae siempre valores —los de fábrica— para que la pantalla
   * de perfil tenga de dónde partir. Esto distingue «eligió esta cara»
   * de «todavía no ha elegido», que es cuando se enseñan las iniciales.
   */
  tieneAvatar: boolean
  /**
   * Lo que el profesional dejó encendido o apagado — R58.
   *
   * A diferencia del resto de este objeto, el paciente NO lo elige ni lo
   * puede cambiar: llega para que la app sepa qué pintar. Se lee desde
   * `usePerfil()`, que ya es lo único presente en todas las pantallas.
   *
   * Opcional porque una app servida contra una API anterior a la R58 no lo
   * trae, y en ese caso `modulosDe()` lo resuelve como todo encendido: el
   * comportamiento de siempre.
   */
  modulos?: ModulosApp
}

export interface ModulosApp {
  /** El panel de calorías y macros de «Qué comí». */
  panelMacros: boolean
  /** La pestaña «Qué comí» entera. */
  diario: boolean
  /** La tarjeta «Tu peso» de Inicio, con su editor. */
  pesoInicio: boolean
}

/** Todo encendido: lo que ve un paciente cuyo profesional no tocó nada. */
export const MODULOS_ENCENDIDOS: ModulosApp = {
  panelMacros: true,
  diario: true,
  pesoInicio: true,
}

/**
 * Los módulos de un perfil que puede no haber cargado todavía.
 *
 * Mientras `usePerfil()` devuelve null, la app pinta como si todo estuviera
 * encendido y lo corrige al llegar la respuesta. Al revés —ocultar y luego
 * mostrar— haría parpadear una pestaña que sí existe, que se ve peor que el
 * caso contrario y es el más frecuente de los dos.
 */
export function modulosDe(perfil: { modulos?: ModulosApp } | null): ModulosApp {
  return perfil?.modulos ?? MODULOS_ENCENDIDOS
}

export function getPerfil(): Promise<Perfil> {
  return pedir('/api/paciente/configuracion', { conAuth: true })
}

export function guardarPaleta(paleta: string): Promise<{ paleta: string }> {
  return pedir('/api/paciente/perfil/paleta', {
    method: 'PATCH',
    conAuth: true,
    body: JSON.stringify({ paleta }),
  })
}

/** Guarda el avatar Open Peeps — R58. */
export function guardarAvatarPeeps(avatar: AvatarPeeps): Promise<AvatarPeeps> {
  return pedir('/api/paciente/perfil/avatar-peeps', {
    method: 'PATCH',
    conAuth: true,
    body: JSON.stringify(avatar),
  })
}

/**
 * El avatar ANTERIOR (R53), conservado a propósito — R58.
 *
 * Su interfaz desapareció: la reemplazó el editor Open Peeps. Esto y su
 * endpoint (`PATCH /api/paciente/perfil/avatar`) siguen en pie porque las
 * siete columnas `avatar_*` de la migración 059 siguen en la base con lo que
 * cada paciente eligió. Mientras ese dato exista, el camino para leerlo y
 * escribirlo existe; borrarlo lo dejaría inalcanzable sin que nadie lo
 * hubiera decidido.
 *
 * Hoy no lo llama ninguna pantalla.
 */
export function guardarAvatar(avatar: AvatarPaciente): Promise<AvatarPaciente> {
  return pedir('/api/paciente/perfil/avatar', {
    method: 'PATCH',
    conAuth: true,
    body: JSON.stringify(avatar),
  })
}

export function guardarFondo(fondo: Perfil['fondo']): Promise<{ fondo: Perfil['fondo'] }> {
  return pedir('/api/paciente/configuracion', {
    method: 'PATCH',
    conAuth: true,
    body: JSON.stringify({ fondo }),
  })
}

export function guardarPerfil(datos: {
  fotoUrl?: string | null
  nombrePreferido?: string | null
}): Promise<{ fotoUrl: string | null; nombrePreferido: string | null }> {
  return pedir('/api/paciente/perfil', {
    method: 'PATCH',
    conAuth: true,
    body: JSON.stringify(datos),
  })
}

/* ------------------------------------------------------------------ */
/* RPM-01 — bienestar y medidas corporales                             */
/* ------------------------------------------------------------------ */

/**
 * Cinco escalones, no diez. Pedirle a alguien que distinga su ánimo
 * entre un 6 y un 7 produce un número inventado; cinco se contestan sin
 * pensar, que es la única forma de que se conteste todos los días.
 */
export const ESTADOS_BIENESTAR = [
  { valor: 1, etiqueta: 'Muy mal', cara: '😞' },
  { valor: 2, etiqueta: 'Mal', cara: '🙁' },
  { valor: 3, etiqueta: 'Regular', cara: '😐' },
  { valor: 4, etiqueta: 'Bien', cara: '🙂' },
  { valor: 5, etiqueta: 'Excelente', cara: '😄' },
] as const

export const SINTOMAS_ETIQUETA: Record<string, string> = {
  dolor_cabeza: 'Dolor de cabeza',
  fatiga: 'Cansancio',
  insomnio: 'Dormí mal',
  ansiedad: 'Ansiedad',
  estres: 'Estrés',
  hinchazon: 'Hinchazón',
  estrenimiento: 'Estreñimiento',
  diarrea: 'Diarrea',
  acidez: 'Acidez',
  nauseas: 'Náuseas',
  antojos: 'Antojos',
  mareo: 'Mareo',
  dolor_muscular: 'Dolor muscular',
}

export interface ParteBienestar {
  fecha: string
  estado: number
  sintomas: string[]
  nota: string | null
}

export interface Bienestar {
  dias: number
  hoy: string
  partes: ParteBienestar[]
  racha: number
  sintomasPosibles: string[]
}

export function getBienestar(dias = 30): Promise<Bienestar> {
  return pedir(`/api/paciente/bienestar?dias=${dias}`, { conAuth: true })
}

export function guardarBienestar(datos: {
  estado: number
  sintomas?: string[]
  nota?: string
  fecha?: string
}): Promise<ParteBienestar> {
  return pedir('/api/paciente/bienestar', {
    method: 'PUT',
    conAuth: true,
    body: JSON.stringify(datos),
  })
}

/**
 * Las medidas de cinta — RPM-01.
 *
 * La pantalla que las pedia («Cuerpo») desaparecio en la R58, pero esto NO se
 * borra: `registro_medida_corporal` conserva lo que los pacientes ya
 * apuntaron, el profesional lo sigue viendo en el panel de monitoreo
 * (`routes/rpm.ts`) y los tres endpoints siguen en pie. Quitar el cliente
 * dejaria esos datos sin forma de leerse desde la app el dia que se vuelva a
 * necesitar.
 */
export const MEDIDAS_CUERPO = [
  { clave: 'cinturaCm', etiqueta: 'Cintura' },
  { clave: 'caderaCm', etiqueta: 'Cadera' },
  { clave: 'pechoCm', etiqueta: 'Pecho' },
  { clave: 'brazoCm', etiqueta: 'Brazo' },
  { clave: 'musloCm', etiqueta: 'Muslo' },
  { clave: 'cuelloCm', etiqueta: 'Cuello' },
] as const

export type ClaveMedida = (typeof MEDIDAS_CUERPO)[number]['clave']

export type MedidaCorporal = { fecha: string; nota: string | null } & {
  [K in ClaveMedida]: number | null
}

export interface Cambio {
  primero: number
  ultimo: number
  delta: number
}

export interface MedidasCorporales {
  dias: number
  registros: MedidaCorporal[]
  cambios: Record<ClaveMedida, Cambio | null>
}

export function getMedidasCorporales(dias = 180): Promise<MedidasCorporales> {
  return pedir(`/api/paciente/medidas-corporales?dias=${dias}`, { conAuth: true })
}

export function guardarMedidasCorporales(
  datos: Partial<Record<ClaveMedida, number>> & { fecha?: string; nota?: string },
): Promise<MedidaCorporal> {
  return pedir('/api/paciente/medidas-corporales', {
    method: 'PUT',
    conAuth: true,
    body: JSON.stringify(datos),
  })
}

/* ------------------------------------------------------------------ */
/* RPM-01 — pulseras y relojes                                         */
/* ------------------------------------------------------------------ */

export interface EstadoWearable {
  proveedor: 'fitbit' | 'google_fit' | 'withings'
  etiqueta: string
  /** Que datos aporta, para poder elegir entre bascula y pulsera. */
  queTrae: string
  /** `false` = este servidor no ofrece ese proveedor. Distinto de «no conectado». */
  disponible: boolean
  motivoNoDisponible: string | null
  conectado: boolean
  ultimoSync: string | null
  ultimoError: string | null
  lecturas: number
}

export function getWearables(): Promise<EstadoWearable[]> {
  return pedir('/api/paciente/wearables', { conAuth: true })
}

export function conectarWearable(proveedor: string): Promise<{ url: string }> {
  return pedir(`/api/paciente/wearables/${proveedor}/conectar`, {
    method: 'POST',
    conAuth: true,
  })
}

export function sincronizarWearable(
  proveedor: string,
): Promise<{ nuevas: number; dias: number }> {
  return pedir(`/api/paciente/wearables/${proveedor}/sincronizar`, {
    method: 'POST',
    conAuth: true,
  })
}

export async function desconectarWearable(proveedor: string): Promise<void> {
  await pedir(`/api/paciente/wearables/${proveedor}`, { method: 'DELETE', conAuth: true })
}
