/** Stub de red para el arnes de la calculadora. No se publica. */
export interface BorradorCalculadora { [k: string]: unknown }
export interface EstadoCalculadora { datos: BorradorCalculadora; actualizadoEn: string | null }

const w = window as unknown as Record<string, unknown>
w['__guardados'] = []
/** Si es true, el PUT falla: para probar el estado de error. */
w['__fallarGuardado'] = false

export function getCalculadora(): Promise<EstadoCalculadora> {
  return Promise.resolve({
    datos: (w['__borradorInicial'] as BorradorCalculadora) ?? {},
    actualizadoEn: null,
  })
}

export function guardarCalculadora(_id: string, datos: BorradorCalculadora) {
  if (w['__fallarGuardado']) return Promise.reject(new Error('red caida'))
  ;(w['__guardados'] as unknown[]).push(datos)
  return Promise.resolve({ actualizadoEn: new Date(0).toISOString() })
}
