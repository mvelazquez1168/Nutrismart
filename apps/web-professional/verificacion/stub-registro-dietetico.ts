/** Stub del consumo usual reciente. No se publica. */
export interface ConsumoUsualReciente {
  consultaId: string | null
  fecha: string | null
  numeroConsulta: number | null
  filas: { tiempoComida: string; alimentos: string }[]
}

export function getConsumoUsualReciente(): Promise<ConsumoUsualReciente> {
  return Promise.resolve({
    consultaId: 'c1',
    fecha: '2026-12-01',
    numeroConsulta: 4,
    filas: [
      { tiempoComida: 'desayuno', alimentos: 'Entra a las 6, casi siempre (café con leche) y (2 panes)' },
      { tiempoComida: 'merienda_manana', alimentos: 'una fruta de temporada' },
      { tiempoComida: 'almuerzo', alimentos: 'come fuera, pide (casado con pollo)' },
      { tiempoComida: 'merienda_tarde', alimentos: 'galletas con café' },
      { tiempoComida: 'cena', alimentos: 'sopa ligera' },
      { tiempoComida: 'colacion_nocturna', alimentos: 'un vaso de leche' },
    ],
  })
}
