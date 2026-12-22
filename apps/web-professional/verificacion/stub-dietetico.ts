/**
 * Stub del registro dietético para el arnés de «sin equivalencia».
 *
 * Imita el camino real de la pantalla: se carga un registro YA guardado con
 * texto en dos tiempos de comida y sin analizar, y «Analizar IA» devuelve el
 * registro con `ai_no_encontrado` y `ai_reconocidos` puestos, que es
 * exactamente lo que persiste el servidor (R45, R48).
 *
 * Lo que el servidor reporta se publica en `window.__ANALISIS__` para que la
 * comprobación contraste la pantalla contra lo que la API dijo, y no contra
 * una lista escrita a mano en el script: así el arnés falla si la pantalla
 * deja de listar CUALQUIER alimento, no solo los que alguien se acordó de
 * poner en la prueba.
 *
 * No se publica: solo lo usa `vite.verificar.config.ts`.
 */
import type {
  FilaDietetica,
  RegistroCalculado,
  RegistroDietetico,
  TipoRegistro,
} from '../src/api/registroDietetico'

export type { FilaDietetica, RegistroDietetico, RegistroCalculado, TipoRegistro }
export type { FilaEnvio, AlimentoCalculado } from '../src/api/registroDietetico'

const TIEMPOS = [
  'desayuno',
  'merienda_manana',
  'almuerzo',
  'merienda_tarde',
  'cena',
  'colacion_nocturna',
]

/**
 * Lo que el «servidor» va a reportar por tiempo de comida al analizar.
 *
 * Dos filas con alimentos sin equivalencia y de distinta cardinalidad: una
 * con varios (plural en la insignia) y otra con uno solo (singular). El
 * singular importa porque es una rama distinta del texto de la insignia.
 *
 * Nombres con acento, con espacios y con mayúsculas a propósito: son los
 * que llegan «tal como se interpretó del texto».
 */
const ANALISIS: Record<string, { noEncontrado: string[]; reconocidos: string[] }> = {
  desayuno: {
    noEncontrado: ['pizza con piña', 'marañón tostado', 'Café de olla'],
    reconocidos: ['café con leche', '2 panes cuadrados', 'papaya', 'huevo duro'],
  },
  almuerzo: {
    noEncontrado: ['casado con pollo'],
    reconocidos: ['arroz blanco', 'frijoles negros'],
  },
}

function fila(tiempo: string, analizado: boolean): FilaDietetica {
  const a = ANALISIS[tiempo]
  const texto =
    tiempo === 'desayuno'
      ? 'Entra a las 6, casi siempre (café con leche) y (2 panes cuadrados), (papaya), (huevo duro), a veces (pizza con piña), (marañón tostado) o (Café de olla)'
      : tiempo === 'almuerzo'
        ? 'Come fuera, pide (casado con pollo) con (arroz blanco) y (frijoles negros)'
        : null

  return {
    tiempo_comida: tiempo,
    hora: tiempo === 'desayuno' ? '06:30' : null,
    alimentos_consumidos: texto,
    ai_kcal: analizado && a ? 520 : null,
    ai_cho_g: analizado && a ? 62.5 : null,
    ai_prot_g: analizado && a ? 18.2 : null,
    ai_grasas_g: analizado && a ? 21.4 : null,
    ai_calculado_en: analizado && a ? '2026-12-21T10:00:00.000Z' : null,
    kcal_manual: null,
    cho_g_manual: null,
    prot_g_manual: null,
    grasas_g_manual: null,
    ai_no_encontrado: analizado && a ? a.noEncontrado : null,
    ai_reconocidos: analizado && a ? a.reconocidos : null,
  }
}

function registro(analizado: boolean): RegistroDietetico {
  return {
    observaciones: null,
    totalKcal: analizado ? 1040 : null,
    totalChoG: analizado ? 125 : null,
    totalProtG: analizado ? 36.4 : null,
    totalGrasasG: analizado ? 42.8 : null,
    filas: TIEMPOS.map((t) => fila(t, analizado)),
  }
}

/** Lo que el arnés contrasta: lo que la API dijo, no lo que se espera ver. */
declare global {
  interface Window {
    __ANALISIS__?: Record<string, { noEncontrado: string[]; reconocidos: string[] }>
  }
}
if (typeof window !== 'undefined') window.__ANALISIS__ = ANALISIS

export function getRegistroDietetico(): Promise<RegistroDietetico> {
  return Promise.resolve(registro(false))
}

export function guardarRegistroDietetico(): Promise<RegistroDietetico> {
  return Promise.resolve(registro(false))
}

export function analizarFilaDietetica(): Promise<RegistroCalculado> {
  // Devuelve el registro ENTERO, como `/calcular`: la tabla rehidrata las
  // seis filas con la respuesta.
  return Promise.resolve(registro(true))
}

export function getConsumoUsualReciente(): Promise<{
  consultaId: string | null
  fecha: string | null
  numeroConsulta: number | null
  filas: { tiempoComida: string; alimentos: string }[]
}> {
  return Promise.resolve({ consultaId: null, fecha: null, numeroConsulta: null, filas: [] })
}
