/**
 * Plan alimentario en modo EDICIÓN (CLI-09 / R38).
 *
 * Seis filas fijas —los tiempos del día— con dos campos cada una: patrón
 * y ejemplo de menú. Se envía el patrón ENTERO y el servidor reemplaza lo
 * que había: es la única semántica honesta cuando el profesional puede
 * vaciar una franja.
 *
 * Las filas sin patrón ni ejemplo no viajan: una franja en blanco es «no
 * hay comida prescrita», no una comida vacía.
 */
import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { TIPOS_COMIDA, guardarComidas, type ComidaPlan, type TipoComida } from '../api/planes'
import { getConsumoUsualReciente } from '../api/registroDietetico'
import { precargaDesdeConsumoUsual } from '../lib/precargaMenu'
import { useCambiosSinGuardar } from '../contexts/CambiosSinGuardar'

interface Fila {
  patron: string
  ejemploMenu: string
}

const VACIA: Fila = { patron: '', ejemploMenu: '' }

/**
 * «2026-12-01» → «1 de diciembre de 2026».
 *
 * Se parte la cadena y se construye la fecha con componentes locales en vez de
 * pasarla a `new Date(iso)`: así interpretada es medianoche UTC, y en Costa
 * Rica eso es el día anterior. La fecha de una consulta no puede retroceder un
 * día al pintarse.
 */
function fechaLegible(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number)
  if (!a || !m || !d) return iso
  return new Date(a, m - 1, d).toLocaleDateString('es-CR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

function estadoInicial(comidas: ComidaPlan[]): Record<string, Fila> {
  const estado: Record<string, Fila> = {}
  for (const t of TIPOS_COMIDA) estado[t.clave] = { ...VACIA }
  for (const c of comidas) {
    estado[c.tipoComida] = { patron: c.patron ?? '', ejemploMenu: c.ejemploMenu ?? '' }
  }
  return estado
}

export function PlanEditor({
  planId,
  pacienteId,
  comidas,
  onGuardado,
  onCancelar,
}: {
  planId: string
  /** Para buscar el consumo usual del paciente y precargar el menú — DIET-2. */
  pacienteId: string
  comidas: ComidaPlan[]
  onGuardado: () => void | Promise<void>
  onCancelar: () => void
}) {
  const [filas, setFilas] = useState<Record<string, Fila>>(() => estadoInicial(comidas))
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  /**
   * Qué franjas se precargaron y de qué consulta — DIET-2.
   *
   * Solo para el distintivo en pantalla: lo precargado ya vive en `filas`
   * como texto normal y se guarda por el camino de siempre. Una franja sale
   * de este conjunto en cuanto se la toca, porque a partir de ahí el texto es
   * del profesional y decir «viene del consumo usual» sería mentira.
   */
  const [precargadas, setPrecargadas] = useState<Set<string>>(() => new Set())
  const [origenPrecarga, setOrigenPrecarga] = useState<{ fecha: string | null } | null>(null)

  /**
   * La precarga ocurre UNA vez por montaje del editor.
   *
   * Sin este cerrojo, vaciar a mano una franja precargada la volvería a
   * rellenar en el siguiente render —el efecto vería el hueco otra vez— y el
   * profesional no podría dejarla en blanco. «Vacío a propósito» y «vacío
   * porque todavía no se ha precargado» se ven igual en el estado; lo único
   * que los distingue es si ya pasamos por aquí.
   */
  const yaPrecargado = useRef(false)

  useEffect(() => {
    if (yaPrecargado.current) return
    const ctrl = new AbortController()

    getConsumoUsualReciente(pacienteId, ctrl.signal)
      .then((r) => {
        if (ctrl.signal.aborted || yaPrecargado.current) return
        yaPrecargado.current = true
        if (r.filas.length === 0) return

        setFilas((prev) => {
          // Lo que YA tiene contenido no se toca. Se mira `prev` y no las
          // `comidas` de la prop: si la respuesta tarda y el profesional ya
          // escribió algo, lo suyo manda.
          const conContenido = new Set(
            Object.entries(prev)
              .filter(([, f]) => f.ejemploMenu.trim() !== '')
              .map(([clave]) => clave),
          )
          const nuevo = precargaDesdeConsumoUsual(r.filas, conContenido)
          const claves = Object.keys(nuevo)
          if (claves.length === 0) return prev

          setPrecargadas(new Set(claves))
          setOrigenPrecarga({ fecha: r.fecha })

          const siguiente = { ...prev }
          for (const [clave, texto] of Object.entries(nuevo)) {
            siguiente[clave] = { ...(siguiente[clave] ?? VACIA), ejemploMenu: texto }
          }
          return siguiente
        })
      })
      .catch(() => {
        // Que no haya consumo usual, o que falle la consulta, no rompe el
        // editor: el plan se escribe a mano como siempre. No se enseña error
        // porque el profesional no pidió esto.
        yaPrecargado.current = true
      })

    return () => ctrl.abort()
  }, [pacienteId])

  function actualizar(clave: string, campo: keyof Fila, valor: string) {
    setFilas((prev) => ({ ...prev, [clave]: { ...(prev[clave] ?? VACIA), [campo]: valor } }))
    // Tocarla deja de ser «precargado»: el texto pasa a ser del profesional.
    if (campo === 'ejemploMenu') {
      setPrecargadas((prev) => {
        if (!prev.has(clave)) return prev
        const siguiente = new Set(prev)
        siguiente.delete(clave)
        return siguiente
      })
    }
  }

  const llenas = TIPOS_COMIDA.filter((t) => {
    const f = filas[t.clave] ?? VACIA
    return f.patron.trim() !== '' || f.ejemploMenu.trim() !== ''
  }).length

  // Aviso al salir con cambios sin guardar (R46).
  const { marcarGuardado } = useCambiosSinGuardar({
    nombre: 'Plan alimentario',
    valores: filas,
    guardar: () => guardar(),
  })

  async function guardar() {
    setGuardando(true)
    setError(null)
    try {
      const envio = []
      for (const t of TIPOS_COMIDA) {
        const f = filas[t.clave] ?? VACIA
        const patron = f.patron.trim()
        const ejemploMenu = f.ejemploMenu.trim()
        if (patron === '' && ejemploMenu === '') continue
        envio.push({
          tipoComida: t.clave as TipoComida,
          patron: patron === '' ? null : patron,
          ejemploMenu: ejemploMenu === '' ? null : ejemploMenu,
        })
      }
      await guardarComidas(planId, envio)
      marcarGuardado()
      await onGuardado()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudieron guardar las comidas')
    } finally {
      setGuardando(false)
    }
  }

  /**
   * La barra de acciones, arriba y abajo de la tabla.
   *
   * Es un ELEMENTO, no un componente declarado en el render: declararlo
   * como función aquí dentro le daba un tipo nuevo en cada render y React
   * remontaba los dos botones en cada pulsación de tecla de la tabla. Es
   * el mismo fallo que se corrigió en el Clínico, donde sí costaba el
   * foco del campo que se estaba escribiendo.
   */
  const acciones = (
    <div className="flex items-center justify-between gap-3">
      <p className="text-xs text-muted">
        {llenas === 0
          ? 'Sin comidas: guardar dejará el plan vacío.'
          : `${llenas} ${llenas === 1 ? 'tiempo de comida' : 'tiempos de comida'} con contenido.`}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCancelar}
          disabled={guardando}
          className="rounded-md border border-border px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2 disabled:opacity-60"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={guardar}
          disabled={guardando}
          className="rounded-md bg-primary px-5 py-2 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-60"
        >
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </div>
  )

  return (
    <div className="space-y-3">
      {error && (
        <p
          role="alert"
          className="rounded-md border border-[color:var(--status-critical)] bg-surface p-3 text-sm text-ink"
        >
          {error}
        </p>
      )}

      {acciones}

      {/* DIET-2. Se dice de dónde salió el texto y que es editable: un campo
          que aparece lleno solo, sin explicación, se lee como un dato del
          sistema y nadie se atreve a cambiarlo. */}
      {precargadas.size > 0 && (
        <p className="rounded-md border border-border bg-surface-2 p-3 text-xs text-ink">
          <span className="font-semibold">
            {precargadas.size === 1
              ? 'Un ejemplo de menú se precargó'
              : `${precargadas.size} ejemplos de menú se precargaron`}
          </span>{' '}
          con el consumo usual
          {origenPrecarga?.fecha ? ` registrado el ${fechaLegible(origenPrecarga.fecha)}` : ''}. Es un
          punto de
          partida: edítalo o bórralo como cualquier otro campo. Solo se rellenaron los que estaban
          vacíos.
        </p>
      )}

      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="min-w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              <th
                scope="col"
                className="w-40 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted"
              >
                Tiempo de comida
              </th>
              <th
                scope="col"
                className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted"
              >
                Patrón
              </th>
              <th
                scope="col"
                className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted"
              >
                Ejemplo de menú
              </th>
            </tr>
          </thead>
          <tbody>
            {TIPOS_COMIDA.map((tipo) => {
              const f = filas[tipo.clave] ?? VACIA
              return (
                <tr key={tipo.clave} className="border-t border-border align-top">
                  <th
                    scope="row"
                    className="w-40 whitespace-nowrap bg-surface-2 px-3 py-2 text-left text-xs font-medium text-ink"
                  >
                    {tipo.etiqueta}
                  </th>
                  <td className="px-2 py-2">
                    <textarea
                      rows={2}
                      value={f.patron}
                      maxLength={1000}
                      onChange={(e) => actualizar(tipo.clave, 'patron', e.target.value)}
                      placeholder="Un lácteo, una fruta, 1 cereal"
                      aria-label={`Patrón de ${tipo.etiqueta}`}
                      className="min-h-[3rem] w-full resize-y rounded-md border border-border bg-surface p-1.5 text-xs text-ink outline-none placeholder:text-muted focus:border-primary focus:ring-2 focus:ring-[color:var(--ring)]"
                    />
                  </td>
                  <td className="px-2 py-2">
                    <textarea
                      rows={2}
                      value={f.ejemploMenu}
                      maxLength={1000}
                      onChange={(e) => actualizar(tipo.clave, 'ejemploMenu', e.target.value)}
                      placeholder="Una taza de yogurt + 1/4 de granola + 1 banano mediano"
                      aria-label={`Ejemplo de menú de ${tipo.etiqueta}`}
                      className="min-h-[3rem] w-full resize-y rounded-md border border-border bg-surface p-1.5 text-xs text-ink outline-none placeholder:text-muted focus:border-primary focus:ring-2 focus:ring-[color:var(--ring)]"
                    />
                    {/* Por franja además del aviso de arriba: con seis filas,
                        saber CUÁL viene del consumo usual exige mirarlo al
                        lado del campo. Desaparece al editarla. */}
                    {precargadas.has(tipo.clave) && (
                      <span className="mt-1 block text-[0.65rem] text-primary">
                        · del consumo usual
                      </span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Repetidas abajo: la tabla es alta y obligar a subir para guardar
          es una fricción gratuita. */}
      {acciones}
    </div>
  )
}
