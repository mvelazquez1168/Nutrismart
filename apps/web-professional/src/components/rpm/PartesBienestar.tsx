/**
 * Lo que el paciente dice de sí mismo, con su nota — R59.
 *
 * ## El defecto que cierra
 *
 * En «Apuntar → Cómo estoy» el paciente elige ánimo, marca síntomas y
 * **escribe una nota libre**, y la pantalla le promete que su nutricionista
 * la verá. La nota se guardaba (`registro_bienestar.nota`, migración 029),
 * la API la devolvía y **estaba incluso tipada** en Monitoreo — y el JSX
 * nunca la pintaba. No se perdía en la red ni en la base: se perdía aquí.
 *
 * ## Por qué un componente y no dos copias
 *
 * Hace falta en dos sitios —el panel de Monitoreo y la ficha, que es donde
 * la nutricionista prepara la consulta— y son la misma lista. Dos copias se
 * desincronizan a la primera corrección, y esta en concreto lleva reglas que
 * no se pueden olvidar en una de las dos: el texto va como TEXTO.
 *
 * ## El texto es texto
 *
 * Se pinta por interpolación de React, que escapa por su cuenta: unas
 * `<b>etiquetas</b>` escritas a mano se leen como lo que son y no se
 * interpretan. `whitespace-pre-wrap` conserva los saltos de línea del
 * paciente —un parte escrito en tres renglones son tres renglones— y
 * `break-words` evita que una palabra larguísima rompa la columna.
 *
 * ## Una versión por día, sin deduplicar aquí
 *
 * `registro_bienestar` tiene `unique (paciente_id, fecha)`: hay un parte por
 * día y corregirlo lo reemplaza. Así que no hay duplicados que quitar, y
 * `actualizadoEn` dice a qué hora quedó como quedó. Deduplicar aquí sería
 * fingir que resolvemos un problema que la base ya impide.
 */
import { useState, type CSSProperties } from 'react'

/**
 * Los cinco ánimos y los trece síntomas, en UN sitio.
 *
 * Vivían sueltos en `pages/Monitoreo.tsx`. Al hacer falta también en la
 * ficha, o se exportaban o se copiaban; copiados, el día que la migración
 * 029 añada un síntoma habría que acordarse de dos archivos, y el que se
 * olvide enseñará `dolor_lumbar` en crudo al profesional.
 *
 * Los síntomas son la lista CERRADA del `check` de la tabla. Si llega uno
 * que no está, se enseña su clave tal cual: es feo y es honesto, y mejor
 * que esconderlo.
 */
export const ESTADO_BIENESTAR: Record<number, { texto: string; token: string }> = {
  1: { texto: 'Muy mal', token: '--status-critical' },
  2: { texto: 'Mal', token: '--status-serious' },
  3: { texto: 'Regular', token: '--status-alert' },
  4: { texto: 'Bien', token: '--status-normal' },
  5: { texto: 'Excelente', token: '--status-normal' },
}

export const SINTOMA: Record<string, string> = {
  dolor_cabeza: 'Dolor de cabeza',
  fatiga: 'Cansancio',
  insomnio: 'Insomnio',
  ansiedad: 'Ansiedad',
  estres: 'Estrés',
  hinchazon: 'Hinchazón',
  estrenimiento: 'Estreñimiento',
  diarrea: 'Diarrea',
  acidez: 'Acidez',
  nauseas: 'Náuseas',
  antojos: 'Antojos',
  mareo: 'Mareo',
  dolor_muscular: 'Dolor muscular',
}

export interface ParteBienestar {
  fecha: string
  estado: number
  sintomas: string[]
  nota: string | null
  actualizadoEn: string
}

/** Cuántos se ven antes de pulsar «ver más». */
const AL_PRINCIPIO = 5

function fechaYHora(parte: ParteBienestar): string {
  const dia = new Date(`${parte.fecha}T12:00:00`).toLocaleDateString('es-CR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
  const hora = new Date(parte.actualizadoEn).toLocaleTimeString('es-CR', {
    hour: '2-digit',
    minute: '2-digit',
  })
  return `${dia} · ${hora}`
}

export function PartesBienestar({ partes }: { partes: ParteBienestar[] }) {
  const [todos, setTodos] = useState(false)

  if (partes.length === 0) {
    return <p className="text-sm text-muted">No ha reportado nada en este periodo.</p>
  }

  /*
   * El más reciente primero. La API los manda en orden ascendente porque es
   * lo que necesitan las gráficas; aquí se lee al revés, que es como se
   * repasa: lo último que dijo el paciente es lo que importa hoy.
   */
  const ordenados = [...partes].reverse()
  const visibles = todos ? ordenados : ordenados.slice(0, AL_PRINCIPIO)

  return (
    <div>
      {/* `data-partes` es para el arnés: sin una marca, contar «los partes»
          desde fuera obliga a adivinar con selectores que cuentan de más. */}
      <ul data-partes="bienestar" className="space-y-2">
        {visibles.map((p) => {
          const e = ESTADO_BIENESTAR[p.estado]
          return (
            <li
              key={p.fecha}
              data-fecha={p.fecha}
              data-con-nota={p.nota ? '1' : '0'}
              className="rounded-md border border-border bg-surface-2 p-2.5"
              /*
               * El borde de color marca los que traen nota — R59.
               *
               * «Que un registro con nota se distinga a simple vista»: con
               * veinte partes en pantalla, el que lleva algo escrito es el
               * que hay que leer, y buscarlo uno a uno es lo que hace que no
               * se lea ninguno.
               */
              style={
                p.nota
                  ? ({
                      borderInlineStartWidth: '3px',
                      borderInlineStartColor: 'var(--primary)',
                    } as CSSProperties)
                  : undefined
              }
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-xs font-medium tabular-nums text-ink">{fechaYHora(p)}</span>
                {e && (
                  <span
                    className="inline-flex items-center gap-1 text-xs text-muted"
                    title={e.texto}
                  >
                    <span
                      aria-hidden="true"
                      className="inline-block h-2 w-2 rounded-pill"
                      style={{ backgroundColor: `var(${e.token})` }}
                    />
                    {e.texto}
                  </span>
                )}
                {p.nota && (
                  <span className="rounded-pill bg-primary-tint px-1.5 py-0.5 text-[0.65rem] font-semibold text-primary">
                    con nota
                  </span>
                )}
              </div>

              {p.sintomas.length > 0 && (
                <ul className="mt-1.5 flex flex-wrap gap-1">
                  {p.sintomas.map((s) => (
                    <li
                      key={s}
                      className="rounded-pill border border-border bg-surface px-2 py-0.5 text-[0.7rem] text-ink"
                    >
                      {SINTOMA[s] ?? s}
                    </li>
                  ))}
                </ul>
              )}

              {p.nota && (
                <p className="mt-1.5 whitespace-pre-wrap break-words text-sm text-ink">{p.nota}</p>
              )}
            </li>
          )
        })}
      </ul>

      {ordenados.length > AL_PRINCIPIO && (
        <button
          type="button"
          onClick={() => setTodos((v) => !v)}
          className="mt-2 text-xs font-medium text-primary hover:underline"
        >
          {todos
            ? 'Ver menos'
            : `Ver los ${ordenados.length - AL_PRINCIPIO} anteriores`}
        </button>
      )}
    </div>
  )
}
