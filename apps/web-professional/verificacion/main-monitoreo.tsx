import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { Monitoreo } from '../src/pages/Monitoreo'
import '../src/index.css'

/**
 * La pantalla de Monitoreo, con el servidor sustituido.
 *
 * Se monta la página ENTERA y se entra al detalle pulsando el paciente,
 * como lo haría la nutricionista: el panel de detalle no se exporta, y
 * exportarlo solo para la prueba cambiaría el código que se publica para
 * acomodar al arnés.
 */
function Arnes() {
  useEffect(() => {
    /*
     * Entrar al detalle en cuanto la fila esté.
     *
     * La fila es un `<tr onClick>`, no un botón: se pulsa el `<tr>`, que es
     * lo que hace la nutricionista. El panel de detalle no se exporta, y
     * exportarlo solo para la prueba sería cambiar el código que se publica
     * para acomodar al arnés.
     */
    const t = setInterval(() => {
      const fila = [...document.querySelectorAll('tbody tr')].find((f) =>
        f.textContent?.includes('María José Núñez'),
      )
      if (fila) {
        ;(fila as HTMLElement).click()
        clearInterval(t)
      }
    }, 100)
    return () => clearInterval(t)
  }, [])

  return (
    <div className="bg-background p-4">
      <Monitoreo />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Arnes />
  </StrictMode>,
)
