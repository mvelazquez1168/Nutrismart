import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { Progreso } from '../src/pages/Progreso'
import '../src/index.css'

/**
 * La pantalla «Mi progreso» REAL, con la red sustituida.
 *
 * Se monta la página entera y no solo `MisMetas`: lo que se comprueba
 * incluye que la tarjeta vieja de peso NO se duplique con la nueva, y eso
 * solo se ve montando las dos juntas.
 */
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MemoryRouter>
      <Progreso />
    </MemoryRouter>
  </StrictMode>,
)
