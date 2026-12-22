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
      /*
       * La cena SIN texto — R59.
       *
       * Es la mitad del caso que se reporto y que faltaba aqui: una franja
       * que el paciente dejo en blanco en el consumo usual. Tiene que
       * quedarse vacia en el plan y SIN distintivo, no rellenarse con una
       * cadena vacia ni contarse como precargada.
       */
      { tiempoComida: 'cena', alimentos: '' },
      { tiempoComida: 'colacion_nocturna', alimentos: 'un vaso de leche' },
    ],
  })
}
