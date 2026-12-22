import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { TablaDietetica } from '../src/components/eval/TablaDietetica'
import '../src/index.css'

/**
 * Las DOS pestañas que usan la misma tabla, una debajo de la otra.
 *
 * Consumo Usual es donde se vio el fallo, pero `TablaDietetica` es el mismo
 * componente para el Recordatorio de 24 horas: montando los dos, el arnés
 * comprueba que la lista vuelve en los dos sitios y no solo en el que se
 * reportó.
 */
function Arnes() {
  return (
    <div className="space-y-8 p-4">
      <section data-arnes="consumo_usual">
        <TablaDietetica
          pacienteId="00000000-0000-0000-0000-000000000001"
          consultaId="00000000-0000-0000-0000-0000000000c1"
          tipo="consumo_usual"
        />
      </section>
      <section data-arnes="recordatorio_24h">
        <TablaDietetica
          pacienteId="00000000-0000-0000-0000-000000000001"
          consultaId="00000000-0000-0000-0000-0000000000c1"
          tipo="recordatorio_24h"
        />
      </section>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Arnes />
  </StrictMode>,
)
