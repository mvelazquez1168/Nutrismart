/** Stub de la antropometria. No se publica. */
export interface Medicion { [k: string]: unknown }
const w = window as unknown as Record<string, unknown>

export function getMediciones(): Promise<Medicion[]> {
  return Promise.resolve([
    (w['__medicion'] as Medicion) ?? {
      id: 'm1', fechaMedicion: '2026-12-01', consultaId: null,
      pesoKg: 83.31, tallaCm: 173.2, imc: null, cinturaCm: 95, caderaCm: 102,
      icc: null, brazoCm: 30, piernaCm: null, metodo: null,
      masaLibreGrasaKg: null, masaMuscularKg: null, pctGrasa: 32,
      masaGrasaKg: null, aguaCorporalPct: null, anguloFase: null,
      plieguesDatos: null, plieguesFormula: null, createdAt: '2026-12-01T00:00:00Z',
    },
  ])
}
