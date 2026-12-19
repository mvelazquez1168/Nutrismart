/** Stub de red para el arnés de verificación de LAB-2. No se publica. */
import type { Biomarcador, PrevisualizacionCsv } from '../src/api/tipos'

export function getBiomarcadores(): Promise<Biomarcador[]> {
  return Promise.resolve([
    { codigo: 'GLU', nombre: 'Glucosa', unidad: 'mg/dL', decimales: 1, grupo: 'perfil_glucemico', minimo: 70, maximo: 100, origenRango: 'general', es_cualitativo: false, activo: true },
    { codigo: 'HB', nombre: 'Hemoglobina', unidad: 'g/dL', decimales: 1, grupo: 'hemograma', minimo: 12, maximo: 16, origenRango: 'general', es_cualitativo: false, activo: true },
  ])
}
export function subirArchivo() {
  return Promise.resolve({ id: 'a1', nombreOriginal: 'informe.csv', mime: 'text/csv', tamanoBytes: 2048, sha256: 'x' })
}
export function previsualizarCsv(): Promise<PrevisualizacionCsv> {
  return Promise.resolve({
    reconocidos: [{ codigo: 'GLU', nombre: 'Glucosa', unidad: 'mg/dL', valor: 95 }],
    noReconocidos: [
      { etiqueta: 'Ferritina', valor: '45.2' },
      { etiqueta: 'Vitamina D 25-OH', valor: '28' },
      { etiqueta: 'VIH 1/2', valor: 'No Reactiva' },
      { etiqueta: 'Ácido úrico', valor: '6.1' },
      { etiqueta: 'Sin valor', valor: '' },
      { etiqueta: '   ', valor: '9' },
    ],
    avisos: ['Se leyeron 1 valores del archivo.'],
  })
}
export const previsualizarPdf = previsualizarCsv
export function crearEstudio() {
  return Promise.resolve({ id: 'e1', fecha: '2026-12-18', resultados: 0 })
}
