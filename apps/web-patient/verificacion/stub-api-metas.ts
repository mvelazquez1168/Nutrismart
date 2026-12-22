/**
 * Stub de `lib/api` para el arnés de «Hacia tus metas».
 *
 * Devuelve lo que devuelve `GET /api/paciente/progreso` con la forma exacta
 * de `routes/paciente-progreso.ts`. El escenario se elige por la
 * interrogación de la dirección.
 */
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

export type {
  AvatarPaciente,
  AvatarPeeps,
  MetaCualitativaPaciente,
  MetaCuantitativaPaciente,
  Perfil,
  Progreso,
} from '../src/lib/api'

/*
 * Lo que necesitan `usePerfil` y la barra de navegación.
 *
 * `Progreso` monta la `NavBar`, que lee el perfil, que importa media docena
 * de funciones de `lib/api`. Al sustituir el módulo entero hay que
 * devolverlas todas: una que falte no da un error de red, da un
 * «Importing binding name … is not found» y la página no monta.
 */
export function getPerfil() {
  return Promise.resolve({
    nombrePreferido: null,
    paleta: null,
    fondo: null,
    avatar: null,
    avatarPeeps: null,
    modulos: { panelMacros: true, diario: true, pesoInicio: true },
  })
}
export const guardarPerfil = () => Promise.resolve()
export const guardarPaleta = () => Promise.resolve()
export const guardarFondo = () => Promise.resolve()
export const guardarAvatar = () => Promise.resolve()
export const guardarAvatarPeeps = () => Promise.resolve()
export const urlApi = (ruta: string) => ruta
export const getYo = () =>
  Promise.resolve({
    id: 'p1',
    nombre: 'Paciente de prueba',
    correo: null,
    telefono: null,
    fechaNacimiento: null,
    sexo: null,
    clinica: { nombre: 'Clínica', colorPrimario: null, tieneLogo: false, logoUrl: null },
  })

const caso = () => new URLSearchParams(location.search).get('caso') ?? 'completo'

const CUANTITATIVAS = [
  {
    id: 'm-peso',
    metrica: 'peso',
    etiqueta: 'Peso',
    unidad: 'kg',
    fuente: 'consulta' as const,
    direccion: 'bajar' as const,
    valorObjetivo: 80,
    valorPartida: 90,
    fechaObjetivo: '2027-03-01',
    nota: 'Sin prisa; lo importante es sostenerlo.',
    avance: {
      actual: 84,
      fechaActual: '2026-12-01',
      porcentaje: 60,
      restante: -4,
      alcanzada: false,
    },
  },
  {
    // Una ya alcanzada: se celebra, no se queda en «60 %».
    id: 'm-grasa',
    metrica: 'grasa_pct',
    etiqueta: 'Grasa corporal',
    unidad: '%',
    fuente: 'consulta' as const,
    direccion: 'bajar' as const,
    valorObjetivo: 25,
    valorPartida: 32,
    fechaObjetivo: null,
    nota: null,
    avance: { actual: 24, fechaActual: '2026-11-01', porcentaje: 100, restante: 1, alcanzada: true },
  },
  {
    // La del sueño: la apunta él en casa, y la pantalla lo dice.
    id: 'm-sueno',
    metrica: 'sueno_calidad',
    etiqueta: 'Calidad del sueño',
    unidad: '/10',
    fuente: 'casa' as const,
    direccion: 'subir' as const,
    valorObjetivo: 8,
    valorPartida: 5,
    fechaObjetivo: null,
    nota: null,
    avance: { actual: 6, fechaActual: '2026-12-14', porcentaje: 33, restante: 2, alcanzada: false },
  },
]

const CUALITATIVAS = [
  {
    id: 'a-motivacion',
    nombre: 'Motivación',
    descripcion: null,
    serie: [
      { fecha: '2026-06-01', valor: 5 },
      { fecha: '2026-08-01', valor: 6 },
      { fecha: '2026-10-01', valor: 7 },
      { fecha: '2026-12-01', valor: 8 },
    ],
    ultima: 8,
    tendencia: 'mejorando' as const,
  },
]

export function getProgreso(_meses?: number) {
  const c = caso()
  const sinMetas = c === 'sin-metas'
  return Promise.resolve({
    meses: 6,
    meta: { pesoObjetivo: null, fechaObjetivo: null, kcalObjetivo: 1800 },
    avance: null,
    pesoEnConsulta: [
      { fecha: '2026-09-01', pesoKg: 90 },
      { fecha: '2026-12-01', pesoKg: 84 },
    ],
    pesoEnCasa: [],
    calorias: [],
    otrasMetricas: [],
    metas: {
      cuantitativas: sinMetas ? [] : CUANTITATIVAS,
      cualitativas: sinMetas ? [] : CUALITATIVAS,
    },
  })
}
