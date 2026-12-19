import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { LaboratorioModal } from '../src/components/LaboratorioModal'
import '../src/index.css'

function Arnes() {
  const [abierto, setAbierto] = useState(true)
  return (
    <LaboratorioModal
      abierto={abierto}
      pacienteId="00000000-0000-0000-0000-000000000001"
      sexoPaciente="femenino"
      onCerrar={() => setAbierto(false)}
      onGuardado={() => setAbierto(false)}
    />
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Arnes />
  </StrictMode>,
)
