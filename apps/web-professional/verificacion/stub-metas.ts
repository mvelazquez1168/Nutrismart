/**
 * Stub de `api/metas` para el arnés de la pestaña «Metas».
 *
 * Finge el servidor con la forma exacta de `routes/metas.ts`. El escenario se
 * elige por la interrogación de la dirección, porque lo que se comprueba son
 * decisiones de qué enseñar y hacen falta varias situaciones de la misma
 * pantalla.
 *
 * Lo que se escribe se apunta en `window.__METAS__` en vez de mandarse: así
 * la prueba puede comprobar QUÉ se iba a guardar sin levantar la API.
 */
import type { EntradaCatalogo, EstadoMeta, MetasPaciente } from '../src/api/metas'

export type {
  Avance,
  CalificacionMeta,
  Direccion,
  EntradaCatalogo,
  EstadoMeta,
  MetaCualitativa,
  MetaCuantitativa,
  MetasPaciente,
  Metrica,
  PuntoSerie,
} from '../src/api/metas'

const caso = () => new URLSearchParams(location.search).get('caso') ?? 'completo'

const SERIE_PESO = [
  { fecha: '2026-09-01', valor: 90 },
  { fecha: '2026-10-15', valor: 86 },
  { fecha: '2026-12-01', valor: 84 },
]

function datos(): MetasPaciente {
  const c = caso()
  const vacio = c === 'vacio'
  return {
    cuantitativas: vacio
      ? []
      : [
          {
            id: 'm-peso',
            metrica: 'peso',
            etiqueta: 'Peso',
            unidad: 'kg',
            fuente: 'consulta',
            direccion: 'bajar',
            valorObjetivo: 80,
            valorPartida: 90,
            fechaObjetivo: '2027-03-01',
            nota: 'Sin prisa; lo importante es sostenerlo.',
            // «borrador» es el escenario que prueba el aviso de publicación.
            estado: (c === 'borrador' ? 'borrador' : 'activa') as EstadoMeta,
            creadaEn: '2026-09-01T10:00:00Z',
            logradaEn: null,
            cerradaEn: null,
            profesional: 'Ana Vargas',
            avance: {
              actual: 84,
              fechaActual: '2026-12-01',
              porcentaje: 60,
              restante: -4,
              alcanzada: false,
            },
            serie: SERIE_PESO,
          },
          {
            // Una meta SIN mediciones: no hay avance que calcular y se dice.
            id: 'm-angulo',
            metrica: 'angulo_fase',
            etiqueta: 'Ángulo de fase',
            unidad: '°',
            fuente: 'consulta',
            direccion: 'subir',
            valorObjetivo: 6,
            valorPartida: null,
            fechaObjetivo: null,
            nota: null,
            estado: 'activa' as EstadoMeta,
            creadaEn: '2026-12-01T10:00:00Z',
            logradaEn: null,
            cerradaEn: null,
            profesional: 'Ana Vargas',
            avance: {
              actual: null,
              fechaActual: null,
              porcentaje: null,
              restante: null,
              alcanzada: false,
            },
            serie: [],
          },
          {
            // Una del histórico: no se dibuja, se lista.
            id: 'm-grasa',
            metrica: 'grasa_pct',
            etiqueta: 'Grasa corporal',
            unidad: '%',
            fuente: 'consulta',
            direccion: 'bajar',
            valorObjetivo: 25,
            valorPartida: 32,
            fechaObjetivo: null,
            nota: null,
            estado: 'lograda' as EstadoMeta,
            creadaEn: '2026-05-01T10:00:00Z',
            logradaEn: '2026-11-01T10:00:00Z',
            cerradaEn: null,
            profesional: 'Ana Vargas',
            avance: {
              actual: 24,
              fechaActual: '2026-11-01',
              porcentaje: 100,
              restante: 1,
              alcanzada: true,
            },
            serie: [],
          },
        ],
    cualitativas: vacio
      ? []
      : [
          {
            id: 'a-motivacion',
            metaId: 'c-motivacion',
            nombre: 'Motivación',
            descripcion: 'Cuánto empuje propio trae para sostener el plan.',
            calificarEnConsulta: true,
            visibleParaPaciente: true,
            serie: [
              { numeroConsulta: 1, fecha: '2026-06-01', valor: 5, nota: null },
              { numeroConsulta: 2, fecha: '2026-08-01', valor: 6, nota: null },
              { numeroConsulta: 3, fecha: '2026-10-01', valor: 7, nota: null },
              { numeroConsulta: 4, fecha: '2026-12-01', valor: 8, nota: 'Viene con ganas.' },
            ],
            ultima: 8,
            tendencia: 'mejorando',
          },
          {
            id: 'a-disciplina',
            metaId: 'c-disciplina',
            nombre: 'Disciplina',
            descripcion: null,
            calificarEnConsulta: true,
            // NO visible: el paciente no la ve, y la pantalla lo deja elegir.
            visibleParaPaciente: false,
            serie: [{ numeroConsulta: 4, fecha: '2026-12-01', valor: 4, nota: null }],
            ultima: 4,
            tendencia: null,
          },
        ],
    catalogo: [
      { id: 'c-actitud', nombre: 'Actitud del paciente', descripcion: null, deFabrica: true, asignada: false },
      { id: 'c-motivacion', nombre: 'Motivación', descripcion: null, deFabrica: true, asignada: !vacio },
      { id: 'c-disciplina', nombre: 'Disciplina', descripcion: null, deFabrica: true, asignada: !vacio },
      { id: 'c-ejercicio', nombre: 'Frecuencia de ejercicio', descripcion: null, deFabrica: true, asignada: false },
      { id: 'c-energia', nombre: 'Nivel de energía', descripcion: null, deFabrica: true, asignada: false },
      { id: 'c-propia', nombre: 'Hidratación', descripcion: null, deFabrica: false, asignada: false },
    ] as EntradaCatalogo[],
    metricas: [
      { clave: 'peso', etiqueta: 'Peso', unidad: 'kg', decimales: 1, fuente: 'consulta' },
      { clave: 'grasa_pct', etiqueta: 'Grasa corporal', unidad: '%', decimales: 1, fuente: 'consulta' },
      { clave: 'masa_muscular', etiqueta: 'Masa muscular', unidad: 'kg', decimales: 1, fuente: 'consulta' },
      { clave: 'angulo_fase', etiqueta: 'Ángulo de fase', unidad: '°', decimales: 2, fuente: 'consulta' },
      { clave: 'sueno_calidad', etiqueta: 'Calidad del sueño', unidad: '/10', decimales: 1, fuente: 'casa' },
    ],
  }
}

declare global {
  interface Window {
    __METAS__?: unknown[]
  }
}

/** Lo que se iba a guardar, para que la prueba lo lea. */
function apuntar(que: unknown) {
  if (typeof window !== 'undefined') {
    window.__METAS__ = [...(window.__METAS__ ?? []), que]
  }
}

export function getMetas(): Promise<MetasPaciente> {
  return Promise.resolve(datos())
}

export function guardarMetaCuantitativa(_pacienteId: string, d: unknown) {
  apuntar({ tipo: 'cuantitativa', datos: d })
  return Promise.resolve({ id: 'nueva', estado: 'borrador' as EstadoMeta, publicada: false })
}

export function cerrarMeta(_pacienteId: string, metaId: string, lograda: boolean) {
  apuntar({ tipo: 'cerrar', metaId, lograda })
  return Promise.resolve({ id: metaId, estado: (lograda ? 'lograda' : 'cerrada') as EstadoMeta })
}

export function crearMetaCualitativa(d: { nombre: string }) {
  apuntar({ tipo: 'catalogo', nombre: d.nombre })
  return Promise.resolve({
    id: 'nueva',
    nombre: d.nombre,
    descripcion: null,
    deFabrica: false,
    asignada: false,
  })
}

export function asignarMetaCualitativa(_pacienteId: string, metaId: string, d: unknown) {
  apuntar({ tipo: 'asignar', metaId, datos: d })
  return Promise.resolve({
    id: 'a',
    calificarEnConsulta: true,
    visibleParaPaciente: false,
    activo: true,
  })
}

export function calificarMetas(_pacienteId: string, _consultaId: string, calificaciones: unknown[]) {
  apuntar({ tipo: 'calificar', calificaciones })
  return Promise.resolve({ guardadas: calificaciones.length })
}
