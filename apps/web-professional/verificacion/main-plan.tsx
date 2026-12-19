import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PlanEditor } from '../src/components/PlanEditor'
import '../src/index.css'

/*
 * «Almuerzo» llega YA ESCRITO desde el plan: es el caso que comprueba que la
 * precarga no pisa lo que el profesional redactó antes.
 */
const COMIDAS = [
  {
    id: 'x1',
    tipoComida: 'almuerzo' as const,
    patron: '2 harinas + 1 proteína',
    ejemploMenu: 'LO QUE YA HABIA ESCRITO',
  },
]

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div className="min-h-screen bg-background p-4">
      <PlanEditor
        planId="p1"
        pacienteId="00000000-0000-0000-0000-000000000001"
        comidas={COMIDAS}
        onGuardado={() => {}}
        onCancelar={() => {}}
      />
    </div>
  </StrictMode>,
)
