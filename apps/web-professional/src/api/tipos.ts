/** Contratos de docs/REBANADA-01.md y docs/REBANADA-02.md. */

export type EstadoClinico = 'normal' | 'alerta' | 'critico'

/**
 * Ciclo de vida administrativo, distinto del estado clínico:
 *   activo   = en seguimiento
 *   inactivo = sin citas activas, puede volver; SÍ aparece en la lista
 *   baja     = archivado; la API nunca lo devuelve en el listado
 */
export type EstadoPaciente = 'activo' | 'inactivo' | 'baja'

export const DOCUMENTO_TIPOS = ['cedula', 'dimex', 'pasaporte', 'nite'] as const
export type DocumentoTipo = (typeof DOCUMENTO_TIPOS)[number]

export const SEXOS_BIOLOGICOS = ['masculino', 'femenino', 'intersexual'] as const
export type SexoBiologico = (typeof SEXOS_BIOLOGICOS)[number]

export interface Paciente {
  id: string
  nombre: string
  /** null si el paciente no tiene fecha de nacimiento registrada. */
  edad: number | null
  estado: EstadoPaciente
  estadoClinico: EstadoClinico
  /** 'YYYY-MM-DD' o null si nunca ha venido. */
  ultimaVisita: string | null
  nutricionista: string | null
}

export interface PacienteDetalle {
  id: string
  numeroExpediente: number | null
  nombre: string
  edad: number | null
  fechaNacimiento: string | null
  sexoBiologico: SexoBiologico | null
  documento: { tipo: DocumentoTipo | null; numero: string | null }
  telefono: string | null
  correo: string | null
  /** true cuando el paciente ya activó su cuenta en la app. */
  tieneCuenta: boolean
  estado: EstadoPaciente
  estadoClinico: EstadoClinico
  motivoConsulta: string | null
  /** Nota libre del profesional. Nunca viaja a la app del paciente. R41. */
  notaProfesional: string | null
  diagnosticos: { descripcion: string }[]
  alergias: { descripcion: string }[]
  nutricionista: string | null
  baja: { motivo: string | null; fecha: string } | null
  /** En qué quedó la invitación a la app — R59. */
  invitacion: EstadoInvitacion
}

/**
 * En qué quedó la invitación a la app del paciente.
 *
 * `caducada` está aparte de `fallo` a propósito: el correo salió y el
 * plazo se agotó, que se arregla mandando otra invitación y no revisando
 * el servidor.
 */
export interface EstadoInvitacion {
  estado: 'sin_invitar' | 'enviada' | 'fallo' | 'caducada' | 'aceptada'
  /** Por qué no salió el correo. Solo en `fallo`. */
  motivo: string | null
  expiraEn: string | null
  intentadoEn: string | null
}

/** Cuerpo de POST y PUT. Coincide con validarPaciente() de la API. */
export interface DatosPacienteEnvio {
  nombre: string
  documentoTipo: DocumentoTipo | null
  documentoNumero: string | null
  fechaNacimiento: string | null
  sexoBiologico: SexoBiologico | null
  telefono: string | null
  correo: string | null
  motivoConsulta: string | null
  diagnosticos: string[]
  alergias: string[]
}

/** Un error de validación de la API, ya asociado a su campo. */
export interface ErrorCampo {
  campo: string
  mensaje: string
}

export interface Me {
  profesional: { id: string; nombre: string; rol: string }
  clinica: { id: string; nombre: string }
}

/* ---------------- Rebanada 3 · expediente y timeline ---------------- */

export interface MetricaCatalogo {
  codigo: string
  nombre: string
  unidad: string
  decimales: number
  minPlausible: number | null
  maxPlausible: number | null
}

/**
 * `tendencia` es DIRECCIÓN, no juicio clínico: bajar de peso puede ser
 * el objetivo o una alarma según el paciente. La UI muestra hacia dónde
 * se movió el dato; interpretarlo es del profesional.
 */
export type Tendencia = 'sube' | 'baja' | 'igual' | null

export interface MetricaValor {
  codigo: string
  nombre: string
  unidad: string
  valor: number
  fecha?: string
  /** null = no hay punto previo con el que comparar (distinto de 0). */
  anterior: number | null
  delta: number | null
  tendencia: Tendencia
}

export type EstadoSnapshot = 'borrador' | 'cerrado' | 'corregido'

export interface SnapshotResumen {
  id: string
  fecha: string
  estado: EstadoSnapshot
  profesional: string | null
  /** Nota de Consulta (la histórica). */
  nota: string | null
  /** Nota Clínica (R40); va primero en la interfaz. */
  notaClinica: string | null
  metricas: MetricaValor[]
  corrigeA: string | null
  /** Versión anterior, anidada bajo la que la reemplaza. */
  corregidoPor: SnapshotResumen | null
  /** Enganches de CLI-04 y CLI-05; hoy siempre null. */
  labs: null
  estrategia: null
}

export interface Expediente {
  paciente: { id: string; nombre: string; edad: number | null }
  metricas: MetricaValor[]
  diagnosticos: { descripcion: string }[]
  alergias: { descripcion: string }[]
  antecedentes: { tipo: string; descripcion: string }[]
  ultimoSnapshot: { id: string; fecha: string } | null
}

export interface DatosSnapshotEnvio {
  fecha: string
  metricas: Record<string, number>
  nota: string | null
  notaClinica: string | null
}

/* ---------------------- Rebanada 4 · agenda ---------------------- */

export const CITA_TIPOS = ['primera_vez', 'seguimiento', 'control', 'urgencia'] as const
export type CitaTipo = (typeof CITA_TIPOS)[number]

export const CITA_ESTADOS = [
  'programada',
  'confirmada',
  'completada',
  'cancelada',
  'no_asistio',
] as const
export type CitaEstado = (typeof CITA_ESTADOS)[number]

export interface Cita {
  id: string
  /** Instante en UTC; se formatea en el huso del navegador. */
  inicio: string
  fin: string
  duracionMinutos: number
  tipo: CitaTipo
  estado: CitaEstado
  notas: string | null
  /** Control clínico generado por esta cita, si lo hay. */
  snapshotId: string | null
  paciente: { id: string; nombre: string }
  profesional: string | null
}

export interface DatosCitaEnvio {
  pacienteId?: string
  inicio: string
  duracionMinutos: number
  tipo: CitaTipo
  notas: string | null
}

export interface Profesional {
  id: string
  nombre: string
  rol: string
}

/* ------------------ Rebanada 5 · laboratorios ------------------ */

/**
 * `sin_referencia` NO es un nivel de gravedad entre normal y alterado:
 * es la ausencia de criterio. Ocurre cuando la clínica no ha definido
 * rango para ese analito, o cuando el paciente no tiene sexo biológico
 * registrado y el rango solo existe segmentado.
 */
export type EstadoResultado = 'normal' | 'alterado' | 'sin_referencia'

export interface Biomarcador {
  codigo: string
  nombre: string
  unidad: string
  decimales: number
  grupo: string
  minimo: number | null
  maximo: number | null
  origenRango: 'por_sexo' | 'general' | 'ninguno'
  /** true = el resultado es texto («No Reactiva»), no un número — R49. */
  es_cualitativo: boolean
  activo: boolean
}

export interface ResultadoLab {
  /** null cuando el analito no está catalogado; entonces manda `nombre_libre` — R49. */
  codigo: string | null
  nombre: string
  unidad: string
  /** null en los cualitativos y en los libres escritos como texto — R49. */
  valor: number | null
  valor_texto: string | null
  nombre_libre: string | null
  rango: { minimo: number | null; maximo: number | null } | null
  /**
   * El rango que el profesional escribió para un analito libre — R51.
   *
   * Aparte de `rango`: aquél sale del catálogo o del informe y decide el
   * `estado`; éste solo se enseña en el detalle del estudio.
   */
  rangoLibre: { minimo: number | null; maximo: number | null } | null
  estado: EstadoResultado
  anterior: number | null
  delta: number | null
  tendencia: Tendencia
}

/**
 * La serie histórica de un analito — R49.
 *
 * Solo los CATALOGADOS: un `nombre_libre` escrito distinto en dos estudios
 * no garantiza ser la misma medición, y unirlos por parecido construiría una
 * tendencia que nadie midió.
 */
export interface AnalitoHistorico {
  codigo: string
  nombre: string
  grupo: string
  unidad: string
  es_cualitativo: boolean
  refMin: number | null
  refMax: number | null
  serie: {
    fecha: string
    valor: number | null
    valor_texto: string | null
    estudio_id: string
  }[]
}

export interface ArchivoAdjunto {
  id: string
  nombreOriginal: string
  mime: string
}

export interface EstudioLab {
  id: string
  fecha: string
  laboratorio: string | null
  notas: string | null
  snapshotId: string | null
  profesional: string | null
  archivo: ArchivoAdjunto | null
  resultados: ResultadoLab[]
}

export interface ArchivoSubido {
  id: string
  nombreOriginal: string
  mime: string
  tamanoBytes: number
  sha256: string
}

/**
 * El rango de referencia que venia impreso en el informe — R44.
 *
 * Un lado puede faltar: hay informes que solo declaran «< 200» o «> 40».
 */
export interface ReferenciaDeclarada {
  minimo: number | null
  maximo: number | null
}

export interface PrevisualizacionCsv {
  reconocidos: {
    codigo: string
    nombre: string
    unidad: string
    valor: number
    /** Solo presente en la previsualización de PDF. */
    referencia?: ReferenciaDeclarada | null
  }[]
  noReconocidos: { etiqueta: string; valor: string }[]
  avisos: string[]
}

export interface DatosEstudioEnvio {
  fecha: string
  laboratorio: string | null
  notas: string | null
  archivoId: string | null
  snapshotId: string | null
  resultados: {
    /** Ausente = analito sin catalogar; entonces `nombre_libre` es obligatorio — R49. */
    codigo?: string
    nombre_libre?: string
    /** Para los cuantitativos del catálogo. */
    valor?: number
    /** Para los cualitativos y para los libres — R49. */
    valor_texto?: string
    /**
     * Rango de referencia declarado por el laboratorio (del PDF) — R44.
     *
     * Ausente o null = el informe no lo traía; el expediente cae entonces al
     * catálogo de rangos de la clínica.
     */
    refMinimo?: number | null
    refMaximo?: number | null
  }[]
}

/* ------------------------------------------------------------------ */
/* Roles (CLI-06)                                                      */
/* ------------------------------------------------------------------ */

/**
 * Rol de realm que autoriza la configuración de la clínica. Mismo valor
 * que ROL_ADMIN_CLINICA en la API (apps/api/src/pacientes/acceso.ts):
 * es una cadena que viaja en el token, así que tiene que coincidir
 * literalmente en ambos lados.
 */
export const ROL_ADMIN_CLINICA = 'admin_clinica'

/**
 * Rol de plataforma: accede al panel de super-administrador.
 * Se asigna directamente en Keycloak — la aplicación no puede concederlo.
 */
export const ROL_SUPER_ADMIN = 'super_admin'

/* ------------------------------------------------------------------ */
/* Sociodemografía (CLI-07)                                            */
/* ------------------------------------------------------------------ */

export const NIVELES_ACTIVIDAD = ['sedentario', 'leve', 'moderada', 'intensa'] as const
export type NivelActividad = (typeof NIVELES_ACTIVIDAD)[number]

export const FRECUENCIAS_ALCOHOL = ['nunca', 'ocasional', 'frecuente'] as const
export type FrecuenciaAlcohol = (typeof FRECUENCIAS_ALCOHOL)[number]

export const ESCOLARIDADES = [
  'ninguna',
  'primaria',
  'secundaria',
  'tecnica',
  'universitaria',
  'posgrado',
] as const
export type Escolaridad = (typeof ESCOLARIDADES)[number]

export const TIPOS_HOGAR = [
  'solo',
  'pareja',
  'familia_nuclear',
  'familia_extendida',
  'companeros',
] as const
export type TipoHogar = (typeof TIPOS_HOGAR)[number]

export interface DatosSocio {
  /**
   * Los tres primeros ya no tienen formulario (R41): se recogen en
   * Valoración → Clínico. Siguen en el tipo porque hay pacientes con el
   * dato guardado, el PDF lo imprime, y el PUT reemplaza el bloque
   * entero — omitirlos al guardar los borraría.
   */
  nivelActividad: NivelActividad | null
  horasSueno: number | null
  tabaco: boolean | null
  alcohol: FrecuenciaAlcohol | null
  /** Percepción del descanso, 1 (muy malo) a 10 (excelente). R41. */
  calificacionDescanso: number | null
  vecesDespiertaNoche: number | null
  notasHabitos: string | null
  ocupacion: string | null
  escolaridad: Escolaridad | null
  personasEnHogar: number | null
  tipoHogar: TipoHogar | null
  religion: string | null
  nacionalidad: string | null
  lugarTrabajo: string | null
}

export interface Sociodemografia {
  consentimientoOtorgado: boolean
  consentimientoFecha: string | null
  /** true si existe fila, aunque el consentimiento esté revocado. */
  recolectado: boolean
  /** null mientras no haya consentimiento vigente: la API no los envía. */
  datos: DatosSocio | null
}

export interface DatosSocioEnvio extends DatosSocio {
  consentimientoOtorgado: boolean
}
