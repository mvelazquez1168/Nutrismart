import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PanelCalculadora } from '../src/components/eval/PanelCalculadora'
import '../src/index.css'

function Arnes() {
  const [abierto, setAbierto] = useState(true)
  return (
    <div className="min-h-screen bg-background">
      <PanelCalculadora
        abierto={abierto}
        pacienteId="00000000-0000-0000-0000-000000000001"
        edad={34}
        sexo="femenino"
        fafHistorial={null}
        onCerrar={() => setAbierto(false)}
        onEnviar={(r) => {
          ;(window as unknown as Record<string, unknown>)['__aplicado'] = r
        }}
      />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Arnes />
  </StrictMode>,
)
