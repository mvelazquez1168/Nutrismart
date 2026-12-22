/**
 * Stub de `api/client` para el arnés de Monitoreo.
 *
 * No finge la red: finge **el servidor**. Devuelve lo que devolvería
 * `/api/rpm/pacientes/:id`, con la forma exacta que define `routes/rpm.ts`,
 * y el escenario se elige por la interrogación de la dirección.
 *
 * Los escenarios existen porque lo que se comprueba son **decisiones de qué
 * enseñar**: una tarjeta que aparece con datos y desaparece sin ellos solo
 * se puede probar teniendo las dos situaciones.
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

export const API_BASE = ''

const caso = () => new URLSearchParams(location.search).get('caso') ?? 'completo'

/**
 * La nota que escribió el paciente, con todo lo que puede traer un texto
 * libre: tildes, saltos de línea, una palabra larguísima y unas etiquetas
 * HTML escritas a mano. Las etiquetas tienen que verse COMO TEXTO.
 */
const NOTA_DIFICIL =
  'Hoy amanecí con náuseas y muchísimo cansancio.\n' +
  'Creo que fue la cena: comí <b>demasiado</b> tarde.\n\n' +
  '¿Podríamos revisar la cena? Me cuesta dormir.\n' +
  'Palabra larga de prueba: supercalifragilisticoespialidosisimo'

const BIENESTAR_COMPLETO = [
  { fecha: '2026-12-10', estado: 2, sintomas: ['fatiga'], nota: null, actualizadoEn: '2026-12-10T14:05:00Z' },
  { fecha: '2026-12-11', estado: 3, sintomas: [], nota: 'Mejor que ayer.', actualizadoEn: '2026-12-11T09:30:00Z' },
  { fecha: '2026-12-12', estado: 4, sintomas: ['antojos'], nota: null, actualizadoEn: '2026-12-12T20:15:00Z' },
  { fecha: '2026-12-13', estado: 3, sintomas: ['insomnio', 'estres'], nota: null, actualizadoEn: '2026-12-13T08:00:00Z' },
  { fecha: '2026-12-14', estado: 5, sintomas: [], nota: null, actualizadoEn: '2026-12-14T19:45:00Z' },
  { fecha: '2026-12-15', estado: 4, sintomas: [], nota: null, actualizadoEn: '2026-12-15T07:20:00Z' },
  {
    fecha: '2026-12-16',
    estado: 2,
    sintomas: ['nauseas', 'fatiga'],
    nota: NOTA_DIFICIL,
    actualizadoEn: '2026-12-16T21:40:00Z',
  },
]

const PESOS = [
  { tipo: 'peso', valor: 78.4, sistolica: null, diastolica: null, unidad: 'kg', medidoEn: '2026-12-12T07:00:00Z' },
  { tipo: 'peso', valor: 78.0, sistolica: null, diastolica: null, unidad: 'kg', medidoEn: '2026-12-16T07:10:00Z' },
]

const MEDIDAS = [
  { fecha: '2026-11-20', cinturaCm: 94, caderaCm: 104, pechoCm: null, brazoCm: null, musloCm: null, cuelloCm: null },
]

function detalle() {
  const c = caso()
  return {
    paciente: { id: 'p1', nombre: 'María José Núñez' },
    meses: 3,
    modulos: {
      panelMacros: true,
      diario: true,
      // «sin-peso» y «peso-apagado-con-datos» apagan la captura de peso.
      pesoInicio: c !== 'sin-peso' && c !== 'peso-apagado-con-datos',
    },
    metricas: c === 'sin-peso' || c === 'vacio' ? [] : PESOS,
    bienestar: c === 'vacio' ? [] : BIENESTAR_COMPLETO,
    sintomasFrecuentes:
      c === 'vacio' ? [] : [{ sintoma: 'fatiga', veces: 2 }, { sintoma: 'nauseas', veces: 1 }],
    // Solo el escenario «completo» tiene medidas viejas.
    medidas: c === 'completo' ? MEDIDAS : [],
    diario: [],
    comidas: [],
  }
}

export function apiGet<T>(ruta: string): Promise<T> {
  if (ruta.startsWith('/api/rpm/pacientes/')) {
    return Promise.resolve(detalle() as T)
  }
  if (ruta === '/api/rpm/pacientes') {
    // La forma exacta de `FilaRpm`: una fila de menos campos deja la tabla
    // reventando antes de llegar al detalle, que es lo que se quiere medir.
    return Promise.resolve([
      {
        id: 'p1',
        nombre: 'María José Núñez',
        fotoUrl: null,
        ultimoPeso: { valor: 78, medidoEn: '2026-12-16T07:10:00Z' },
        ultimaGlucosa: null,
        ultimaPresion: null,
        ultimoBienestar: { estado: 2, fecha: '2026-12-16' },
        diasSinBienestar: 0,
        diasSinDiario: 1,
        sparklinePeso: [
          { fecha: '2026-12-12', valor: 78.4 },
          { fecha: '2026-12-16', valor: 78 },
        ],
        alertasAbiertas: 0,
      },
    ] as T)
  }
  // Las alertas: vacías, que no es lo que se mide aquí.
  if (ruta.includes('/alertas')) return Promise.resolve([] as T)
  if (ruta.includes('/reglas')) return Promise.resolve([] as T)
  return Promise.resolve([] as T)
}

export const apiPost = <T,>(): Promise<T> => Promise.resolve(undefined as T)
export const apiPut = <T,>(): Promise<T> => Promise.resolve(undefined as T)
export const apiPatch = <T,>(): Promise<T> => Promise.resolve(undefined as T)
export const apiDelete = <T,>(): Promise<T> => Promise.resolve(undefined as T)
