/**
 * Qué ve este paciente en su app — R58.
 *
 * Tres interruptores que el profesional enciende o apaga por paciente. No
 * configuran la clínica: configuran a ESTA persona, porque lo que ayuda a una
 * estorba a otra. Un paciente con trastorno de la conducta alimentaria no
 * debería tener delante un contador de calorías; otro lo quiere.
 *
 * ## Se guarda solo, sin botón
 *
 * Es un interruptor: pulsarlo ya es la decisión, y un «Guardar» aparte
 * convertiría un gesto en dos. Se pinta el cambio antes de que conteste el
 * servidor y se revierte si falla — en una pantalla con la red lenta, esperar
 * medio segundo a que el interruptor se mueva hace creer que no funcionó.
 *
 * ## Lo que NO hace apagar un módulo
 *
 * Nada se borra. Lo que el paciente ya apuntó sigue en la base y el
 * profesional lo sigue viendo en Monitoreo; lo único que cambia es que deja
 * de aparecer en la app. Se dice en pantalla, porque «desactivar» se lee
 * fácilmente como «borrar».
 */
import { useEffect, useState } from 'react'
import { ApiError } from '../api/client'
import { getModulosApp, guardarModulosApp, type ModulosApp } from '../api/appPaciente'

type Clave = keyof ModulosApp

const MODULOS: { clave: Clave; etiqueta: string; descripcion: string; aviso?: string }[] = [
  {
    clave: 'panelMacros',
    etiqueta: 'Calorías y macros',
    descripcion:
      'El panel con las kilocalorías del día y las barras de proteína, carbohidratos y grasa, dentro de «Qué comí».',
  },
  {
    clave: 'diario',
    etiqueta: 'Qué comí',
    descripcion:
      'La pestaña del diario de comidas. Al apagarla desaparece de la app; lo ya apuntado se conserva y lo sigues viendo en Monitoreo.',
  },
  {
    clave: 'pesoInicio',
    etiqueta: 'Tu peso (inicio)',
    descripcion:
      'La tarjeta de peso en la pantalla de inicio, con su gráfica y el botón para apuntar el peso del día.',
    aviso:
      'Es el único lugar de la app donde el paciente puede apuntar su peso en casa. Al apagarla, deja de poder hacerlo.',
  },
]

export function AppDelPacienteCard({ pacienteId }: { pacienteId: string }) {
  const [modulos, setModulos] = useState<ModulosApp | null>(null)
  const [guardando, setGuardando] = useState<Clave | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    getModulosApp(pacienteId, ctrl.signal)
      .then((m) => {
        if (!ctrl.signal.aborted) setModulos(m)
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setError('No se pudo cargar la configuración de la app')
      })
    return () => ctrl.abort()
  }, [pacienteId])

  async function alternar(clave: Clave) {
    if (!modulos || guardando !== null) return
    const antes = modulos
    const nuevo = { ...modulos, [clave]: !modulos[clave] }

    setModulos(nuevo)
    setGuardando(clave)
    setError(null)
    try {
      setModulos(await guardarModulosApp(pacienteId, { [clave]: nuevo[clave] }))
    } catch (e) {
      // Vuelve a como estaba: un interruptor que se queda movido sin haberse
      // guardado miente sobre lo que el paciente va a ver.
      setModulos(antes)
      setError(e instanceof ApiError ? e.message : 'No se pudo guardar el cambio')
    } finally {
      setGuardando(null)
    }
  }

  return (
    <section className="rounded-lg border border-border bg-surface p-4">
      <h3 className="font-semibold text-ink">App del paciente</h3>
      <p className="mt-0.5 text-sm text-muted">
        Qué ve esta persona en su aplicación. Se guarda solo al tocar cada interruptor.
      </p>

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-md border border-[color:var(--status-critical)] bg-surface-2 p-2 text-xs text-ink"
        >
          {error}
        </p>
      )}

      {modulos === null ? (
        <div className="mt-4 h-24 animate-pulse rounded-md bg-surface-2" />
      ) : (
        <ul className="mt-4 space-y-3">
          {MODULOS.map((m) => {
            const activo = modulos[m.clave]
            return (
              <li key={m.clave} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <label
                    htmlFor={`mod-${m.clave}`}
                    className="block text-sm font-medium text-ink"
                  >
                    {m.etiqueta}
                  </label>
                  <p className="mt-0.5 text-xs text-muted">{m.descripcion}</p>
                  {/* El aviso solo cuando apagarlo tiene una consecuencia que
                      no se deduce de la descripción. */}
                  {m.aviso && activo && (
                    <p className="mt-1 text-xs" style={{ color: 'var(--status-alert)' }}>
                      {m.aviso}
                    </p>
                  )}
                </div>

                {/*
                  Interruptor con `role="switch"`: un lector de pantalla dice
                  «activado/desactivado», no «casilla marcada», que es lo que
                  esto significa.
                */}
                <button
                  id={`mod-${m.clave}`}
                  type="button"
                  role="switch"
                  aria-checked={activo}
                  onClick={() => void alternar(m.clave)}
                  disabled={guardando !== null}
                  className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-pill border transition-colors disabled:opacity-60 ${
                    activo ? 'border-primary bg-primary' : 'border-border bg-surface-2'
                  }`}
                >
                  <span className="sr-only">
                    {activo ? `Desactivar ${m.etiqueta}` : `Activar ${m.etiqueta}`}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`absolute top-0.5 h-4 w-4 rounded-pill bg-white shadow-sm transition-[left] ${
                      activo ? 'left-6' : 'left-0.5'
                    }`}
                  />
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <p className="mt-4 text-xs text-muted">
        Apagar un módulo no borra nada: lo que el paciente ya registró se conserva y lo sigues
        viendo en su expediente.
      </p>
    </section>
  )
}
