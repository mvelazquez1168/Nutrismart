/** Stub de red para el arnes de DIET-2. No se publica. */
export const TIPOS_COMIDA = [
  { clave: 'desayuno', etiqueta: 'Desayuno' },
  { clave: 'merienda_am', etiqueta: 'Merienda AM' },
  { clave: 'almuerzo', etiqueta: 'Almuerzo' },
  { clave: 'merienda_pm', etiqueta: 'Merienda PM' },
  { clave: 'cena', etiqueta: 'Cena' },
  { clave: 'colacion_nocturna', etiqueta: 'Colación nocturna' },
] as const

export type TipoComida = (typeof TIPOS_COMIDA)[number]['clave']
export interface ComidaPlan {
  id: string
  tipoComida: TipoComida
  patron: string | null
  ejemploMenu: string | null
}

/** Lo ultimo guardado, para comprobar que lo precargado SI se guarda. */
export const ultimoEnvio: { comidas: unknown } = { comidas: null }

export function guardarComidas(_planId: string, comidas: unknown) {
  ultimoEnvio.comidas = comidas
  ;(window as unknown as Record<string, unknown>)['__ultimoEnvio'] = comidas
  return Promise.resolve({ planId: 'p1', comidas: (comidas as unknown[]).length })
}
