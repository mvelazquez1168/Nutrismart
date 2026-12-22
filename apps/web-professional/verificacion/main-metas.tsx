import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PanelMetas } from '../src/components/eval/PanelMetas'
import '../src/index.css'

/**
 * La pestaña «Metas» real, con `api/metas` sustituido.
 *
 * `bloqueada` sale de la interrogación: es el caso de la consulta ya
 * finalizada, donde la pantalla se mira pero no se escribe.
 */
const bloqueada = new URLSearchParams(location.search).get('caso') === 'bloqueada'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div className="mx-auto max-w-5xl bg-background p-4">
      <PanelMetas
        pacienteId="00000000-0000-0000-0000-000000000001"
        consultaId="00000000-0000-0000-0000-0000000000c1"
        bloqueada={bloqueada}
      />
    </div>
  </StrictMode>,
)
