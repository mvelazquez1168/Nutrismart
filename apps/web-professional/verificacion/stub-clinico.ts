/**
 * Stub de `api/clinico` para el arnés de campos.
 *
 * Solo lo que usa `FormFarmacologia`: la lista de medicación, la revisión de
 * interacciones y las dos escrituras. El arnés mide maquetación, no guarda
 * nada, así que crear y suspender devuelven lo mínimo para que el componente
 * no reviente.
 *
 * Hay DOS medicamentos a propósito: con la lista vacía el componente pinta
 * «Sin medicación registrada» y la tabla —que es donde se ve el ancho real de
 * las columnas— no llega a existir.
 */
import type { Medicamento, RevisionInteracciones } from '../src/api/clinico'

export type { Medicamento, RevisionInteracciones } from '../src/api/clinico'
export type { Interaccion, Severidad } from '../src/api/clinico'

const LISTA: Medicamento[] = [
  {
    id: 'm1',
    nombre: 'Metformina',
    dosis: '850 mg',
    frecuencia: 'Cada 12 horas con comida',
    desde: '2026-03-14',
    activo: true,
  },
  {
    id: 'm2',
    nombre: 'Levotiroxina',
    dosis: '50 mcg',
    frecuencia: 'En ayunas',
    desde: '2025-11-02',
    activo: true,
  },
]

export function getMedicamentos(): Promise<Medicamento[]> {
  return Promise.resolve(LISTA)
}

export function getInteracciones(): Promise<RevisionInteracciones> {
  return Promise.resolve({ interacciones: [], noReconocidos: [], cobertura: 1 })
}

export function crearMedicamento(): Promise<Medicamento> {
  return Promise.resolve(LISTA[0]!)
}

export function suspenderMedicamento(): Promise<void> {
  return Promise.resolve()
}

export function actualizarMedicamento(): Promise<Medicamento> {
  return Promise.resolve(LISTA[0]!)
}
