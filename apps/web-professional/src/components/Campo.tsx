/** Envoltura de campo: etiqueta, control y error inline. */
import type { ReactNode } from 'react'

/**
 * El alto común de todos los controles.
 *
 * `px-3 py-2 text-sm` deja la caja en 38 px para un `input` de texto, pero
 * `input[type=date]` mide 40 y un `select` 39: cada uno arrastra el alto
 * intrínseco de su widget nativo. Medido en Chromium, los tres a la vez en
 * una rejilla de dos columnas quedaban con los bordes inferiores a distinta
 * altura — que es el defecto de LAB-1 y PAC-1.
 *
 * `min-h-10` (40 px) los iguala por arriba en vez de recortar al más alto:
 * forzar `h-10` dejaría sin sitio a un `textarea` de dos filas, que usa esta
 * misma clase y necesita crecer. Con `min-h` el área de texto conserva su
 * alto natural y los controles de una línea suben todos a 40.
 *
 * `leading-5` fija la interlínea en vez de heredarla: sin ella, una fuente
 * del sistema con otra métrica vuelve a descuadrar los 38 px de partida.
 * `box-border` es el valor que ya pone preflight; se escribe para que el
 * cálculo de arriba no dependa de que nadie lo cambie.
 */
export const CLASE_CONTROL =
  'box-border min-h-10 w-full rounded-md border bg-surface px-3 py-2 text-sm leading-5 text-ink outline-none placeholder:text-muted focus:ring-2 focus:ring-[color:var(--ring)] disabled:opacity-60'

export function claseControl(hayError: boolean): string {
  // El error se marca con el color de estado crítico, no con un rojo
  // suelto: es el mismo token que usa el resto de la app.
  return `${CLASE_CONTROL} ${hayError ? 'border-[color:var(--status-critical)]' : 'border-border focus:border-primary'}`
}

interface Props {
  id: string
  etiqueta: string
  requerido?: boolean
  error?: string | undefined
  ayuda?: string | undefined
  children: ReactNode
}

export function Campo({ id, etiqueta, requerido, error, ayuda, children }: Props) {
  return (
    /*
     * `min-w-0` porque esto suele ser una celda de rejilla, y una celda de
     * rejilla nace con `min-width: auto`: no puede encogerse por debajo del
     * ancho mínimo de su contenido. `input[type=date]` tiene uno propio —el
     * campo de edición más el icono del calendario— que no atiende al
     * `w-full` del control, así que en una columna estrecha la celda empuja a
     * su vecina en vez de encogerse. Con `min-w-0` el control se encoge y la
     * rejilla manda.
     *
     * `flex flex-col` para que la ayuda y el error se apoyen abajo con
     * `mt-auto`: las celdas de una fila se estiran todas al alto de la más
     * alta, y sin esto una ayuda de dos líneas junto a otra de una dejaba los
     * dos textos a distinta altura. Ver la nota de `mt-auto` más abajo.
     */
    <div className="flex min-w-0 flex-col">
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-ink">
        {etiqueta}
        {requerido && (
          <span className="ml-0.5 text-[color:var(--status-critical)]" aria-hidden="true">
            *
          </span>
        )}
      </label>

      {children}

      {/*
       * `mt-auto pt-1` en vez de `mt-1`.
       *
       * Con la celda estirada, `mt-1` deja el texto pegado a su control y el
       * hueco sobrante al final; dos celdas vecinas con ayudas de distinto
       * largo acaban con los textos a distinta altura. Apoyándolos abajo, las
       * ayudas de una misma fila se alinean entre sí y el hueco queda entre
       * el control y su ayuda, que es donde no se ve.
       *
       * `pt-1` conserva la separación mínima de antes para cuando no hay
       * celda vecina más alta —una sola columna— y `mt-auto` no reparte nada.
       */}
      {error ? (
        <p
          id={`${id}-error`}
          role="alert"
          className="mt-auto pt-1 text-xs text-[color:var(--status-critical)]"
        >
          {error}
        </p>
      ) : (
        ayuda && <p className="mt-auto pt-1 text-xs text-muted">{ayuda}</p>
      )}
    </div>
  )
}
