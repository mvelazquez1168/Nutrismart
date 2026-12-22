/**
 * Stub de `lib/api` para el arnés de «Mi plan».
 *
 * Finge el servidor, no la red: devuelve lo que devuelve
 * `GET /api/paciente/plan` con la forma exacta de `routes/paciente-mensajeria.ts`.
 * El escenario se elige por la interrogación de la dirección, porque lo que
 * se comprueba son **decisiones de qué enseñar** y hacen falta varias
 * situaciones de la misma pantalla.
 *
 * No se publica: solo lo usa `vite.verificar.config.ts`.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export interface AcuerdoPaciente {
  index: number
  texto: string
  cumplidoProfesional: boolean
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
  pesoObjetivo: number | null
  fechaObjetivoPeso: string | null
  objetivos: string | null
  recomendaciones: string[]
  acuerdos: AcuerdoPaciente[]
  gruposAlimentos: { grupo: string; porciones: number; nota: string | null }[]
  metaCalorica: number | null
  comidas: { tipoComida: string; patron: string | null; ejemploMenu: string | null }[]
}

const caso = () => new URLSearchParams(location.search).get('caso') ?? 'completo'

/**
 * Los once grupos del método ADA, tal como los guarda la calculadora.
 *
 * Con tildes y mayúsculas como las escribe la tabla —«Azúcares»—, porque el
 * mapa de dibujos tiene que encontrarlos igualmente. Y con **una porción
 * exacta** y **una media** entre ellos, que son los dos casos del singular y
 * el plural.
 */
const GRUPOS = [
  { grupo: 'Leche descremada', porciones: 2, nota: 'Preferible sin azúcar añadida.' },
  { grupo: 'Leche semidescremada', porciones: 1, nota: null },
  { grupo: 'Vegetales', porciones: 4, nota: null },
  { grupo: 'Frutas', porciones: 3, nota: 'Mejor enteras que en jugo.' },
  { grupo: 'Azúcares', porciones: 1, nota: null },
  { grupo: 'Cereales', porciones: 9, nota: null },
  { grupo: 'Carnes magras', porciones: 5, nota: null },
  { grupo: 'Carnes semimagras', porciones: 1.5, nota: null },
  { grupo: 'Grasas', porciones: 5, nota: null },
  // Un grupo que el mapa NO conoce: tiene que salir con el dibujo genérico
  // en vez de con un hueco o una petición a un archivo inexistente.
  { grupo: 'Grupo inventado del futuro', porciones: 2, nota: null },
]

const COMIDAS = [
  {
    tipoComida: 'desayuno',
    patron: '1 lácteo + 2 cereales + 1 fruta',
    ejemploMenu: 'Café con leche descremada, 2 rebanadas de pan integral y media papaya',
  },
  { tipoComida: 'merienda_am', patron: '1 fruta', ejemploMenu: 'Un banano' },
  {
    tipoComida: 'almuerzo',
    patron: '3 cereales + 2 carnes magras + 2 vegetales + 1 grasa',
    ejemploMenu: 'Arroz, frijoles, pechuga de pollo a la plancha, ensalada y aguacate',
  },
  { tipoComida: 'cena', patron: '2 cereales + 1 carne magra', ejemploMenu: 'Sopa de verduras con pollo' },
]

function plan(): PlanPaciente {
  const c = caso()
  return {
    consultaId: 'c1',
    numeroConsulta: 4,
    fecha: '2026-12-15',
    profesional: 'Ana Vargas',
    kcal: 1800,
    pctProteina: 20,
    pctCho: 50,
    pctGrasa: 30,
    proteinaG: 90,
    choG: 225,
    grasaG: 60,
    restricciones: [],
    suplementos: null,
    pesoObjetivo: 72,
    fechaObjetivoPeso: '2027-03-01',
    objetivos: 'Bajar de peso sin pasar hambre.',
    recomendaciones: ['Caminar 30 minutos al día'],
    acuerdos: [],
    // «sin-menu» = la nutricionista aún no armó esta parte.
    gruposAlimentos: c === 'sin-menu' ? [] : GRUPOS,
    metaCalorica: 1800,
    comidas: c === 'sin-menu' ? [] : COMIDAS,
  }
}

export function getPlan(): Promise<{ plan: PlanPaciente | null; mensaje?: string }> {
  if (caso() === 'sin-plan') {
    return Promise.resolve({
      plan: null,
      mensaje: 'Tu nutricionista todavía no ha cerrado una consulta con tu plan.',
    })
  }
  return Promise.resolve({ plan: plan() })
}

export function cumplirAcuerdo(): Promise<void> {
  return Promise.resolve()
}

/* ---- Los interruptores del profesional ---- */
export interface ModulosApp {
  panelMacros: boolean
  diario: boolean
  pesoInicio: boolean
}

export const MODULOS_ENCENDIDOS: ModulosApp = {
  panelMacros: true,
  diario: true,
  pesoInicio: true,
}

export function modulosDe(_perfil: unknown): ModulosApp {
  // «sin-macros» apaga `mostrar_panel_macros`, que es lo que el profesional
  // puede apagar desde su aplicación.
  return { ...MODULOS_ENCENDIDOS, panelMacros: caso() !== 'sin-macros' }
}
