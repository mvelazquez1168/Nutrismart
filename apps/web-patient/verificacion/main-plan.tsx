import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { Plan } from '../src/pages/Plan'
import '../src/index.css'

/**
 * La pantalla «Plan» REAL, con la red sustituida.
 *
 * `MemoryRouter` porque la página usa `useNavigate` para mandar a iniciar
 * sesión cuando no hay token. Aquí no hace falta navegar a ningún sitio: lo
 * que se mide es lo que pinta.
 */
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MemoryRouter>
      <Plan />
    </MemoryRouter>
  </StrictMode>,
)
