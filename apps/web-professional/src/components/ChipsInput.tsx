/**
 * Entrada de etiquetas (chips) para diagnósticos y alergias.
 *
 * Enter o coma confirman el chip. Retroceso con el campo vacío borra el
 * último — el atajo que la gente ya espera de este control.
 *
 * Al perder el foco también se confirma lo escrito: dejar texto a medias
 * y pulsar "Guardar" perdería el dato en silencio, que es justo lo que
 * no puede pasar con una alergia.
 *
 * ── Modo "una palabra por etiqueta" (`unaPalabra`) ───────────────────
 *
 * Las alergias se registran palabra por palabra: "Ajo", "Gluten",
 * "Lactosa". Escribir «Ajo Cebolla Gluten» dejaba UNA etiqueta con las
 * tres, y una etiqueta-frase no se cruza con nada: ni con el catálogo de
 * alimentos ni con el aviso de la pantalla de prescripción.
 *
 * Con `unaPalabra`, el espacio, la coma, el punto y coma y el salto de
 * línea cortan etiqueta, y pegar un texto crea tantas etiquetas como
 * palabras traiga.
 *
 * Diagnósticos NO lleva el modo: «Diabetes tipo 2» es un diagnóstico y
 * son tres palabras.
 *
 * ── Por qué el corte vive en `onChange` y no en `onKeyDown` ──────────
 *
 * Porque el teclado en pantalla del iPad no manda `key: ' '`. iOS
 * entrega la escritura táctil como composición: el `keydown` llega con
 * `key: "Unidentified"` (keyCode 229) y el carácter real solo aparece en
 * el valor del input. Cortar en `onKeyDown` funcionaba con teclado
 * físico y no hacía nada en la tablet, que es donde se pasa la consulta.
 *
 * Mirar el valor en `onChange` es el único punto por el que pasan los
 * tres caminos —teclado físico, teclado táctil y pegado— así que la
 * regla se escribe una vez. En `onKeyDown` queda solo lo que no produce
 * carácter: Enter y Retroceso.
 */
import { useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { claseControl } from './Campo'

/** Espacio, tabulador, salto de línea, coma y punto y coma. */
const SEPARADORES = /[\s,;]+/

/**
 * Clave de comparación para detectar repetidos.
 *
 * Sin mayúsculas y sin acentos: quien escribe rápido pone "aji" donde
 * antes puso "Ají", y dos etiquetas para la misma alergia es justo lo
 * que hace que un listado deje de servir para revisar.
 *
 * El acento se quita descomponiendo (NFD) y borrando los diacríticos;
 * así "ñ" se conserva como "n"... y eso es lo buscado: "Piña"/"pina" son
 * la misma palabra escrita por alguien sin teclado en español.
 */
function clave(texto: string) {
  return texto
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
}

interface Props {
  id: string
  valores: string[]
  onCambio: (valores: string[]) => void
  placeholder?: string
  hayError?: boolean
  /** Atajos para valores frecuentes, p. ej. "Ninguna". */
  sugerencias?: string[]
  disabled?: boolean
  /**
   * Cada etiqueta es una sola palabra: el espacio y el punto y coma
   * también separan, y al pegar se crean tantas etiquetas como palabras.
   */
  unaPalabra?: boolean
}

export function ChipsInput({
  id,
  valores,
  onCambio,
  placeholder,
  hayError = false,
  sugerencias = [],
  disabled = false,
  unaPalabra = false,
}: Props) {
  const [borrador, setBorrador] = useState('')

  /*
   * La comparación de repetidos es más estricta en modo palabra. En
   * diagnósticos se deja como estaba —solo mayúsculas— para no cambiar
   * un campo que esta rebanada no toca.
   */
  const comparar = unaPalabra ? clave : (t: string) => t.toLowerCase()

  const yaEsta = (texto: string, lista: string[]) =>
    lista.some((v) => comparar(v) === comparar(texto))

  /** Los trozos que `texto` aporta: uno en diagnósticos, N en alergias. */
  function trozos(texto: string) {
    if (!unaPalabra) return [texto.trim()].filter(Boolean)
    return texto.split(SEPARADORES).filter(Boolean)
  }

  /**
   * Agrega todo lo que traiga `texto` y vacía el borrador.
   *
   * Agrega en bloque y no uno a uno: `valores` es una prop, así que
   * llamarse a sí misma cinco veces compararía las cinco palabras contra
   * la lista vieja y "Ajo Ajo" entraría dos veces.
   */
  function agregar(texto: string) {
    const lista = [...valores]
    for (const t of trozos(texto)) {
      if (!yaEsta(t, lista)) lista.push(t)
    }
    setBorrador('')
    if (lista.length !== valores.length) onCambio(lista)
  }

  function quitar(indice: number) {
    onCambio(valores.filter((_, i) => i !== indice))
  }

  /**
   * Lo escrito o pegado: se corta por separadores y el último trozo se
   * queda como borrador, porque puede ser una palabra a medias.
   *
   * «ajo » (con espacio al final) confirma "ajo" y deja el borrador
   * vacío; «ajo ceb» confirma "ajo" y deja "ceb" escribiéndose.
   */
  function alEscribir(valor: string) {
    if (!unaPalabra || !SEPARADORES.test(valor)) {
      setBorrador(valor)
      return
    }
    const partes = valor.split(SEPARADORES)
    const cola = partes.pop() ?? ''
    const lista = [...valores]
    for (const t of partes) {
      if (t && !yaEsta(t, lista)) lista.push(t)
    }
    setBorrador(cola)
    if (lista.length !== valores.length) onCambio(lista)
  }

  /**
   * Pegar necesita su propio manejador aunque `alEscribir` ya corte.
   *
   * Pegar «Ajo Cebolla Gluten Picante Pimienta» no termina en separador,
   * así que por el camino normal "Pimienta" se quedaría de borrador y
   * serían cuatro etiquetas y un texto suelto. Al pegar, la última
   * palabra también es una etiqueta: no hay nada a medias que respetar.
   */
  function alPegar(e: ClipboardEvent<HTMLInputElement>) {
    if (!unaPalabra) return
    const pegado = e.clipboardData.getData('text')
    if (!pegado) return
    e.preventDefault()
    agregar(borrador + ' ' + pegado)
  }

  function alTeclear(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      agregar(borrador)
      return
    }
    if (e.key === 'Backspace' && borrador === '' && valores.length > 0) {
      quitar(valores.length - 1)
    }
  }

  return (
    <div>
      <div className={`${claseControl(hayError)} flex flex-wrap items-center gap-1.5 py-1.5`}>
        {valores.map((v, i) => (
          <span
            key={`${v}-${i}`}
            className="inline-flex items-center gap-1 rounded-pill bg-primary-tint px-2 py-0.5 text-xs font-medium text-primary"
          >
            {v}
            <button
              type="button"
              onClick={() => quitar(i)}
              disabled={disabled}
              aria-label={`Quitar ${v}`}
              className="text-primary/70 hover:text-primary"
            >
              ×
            </button>
          </span>
        ))}

        <input
          id={id}
          type="text"
          value={borrador}
          disabled={disabled}
          onChange={(e) => alEscribir(e.target.value)}
          onKeyDown={alTeclear}
          onPaste={alPegar}
          onBlur={() => agregar(borrador)}
          placeholder={valores.length === 0 ? placeholder : ''}
          className="min-w-32 flex-1 bg-transparent py-0.5 text-sm text-ink outline-none placeholder:text-muted"
          {...(hayError ? { 'aria-describedby': `${id}-error` } : {})}
        />
      </div>

      {sugerencias.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {sugerencias
            .filter((s) => !yaEsta(s, valores))
            .map((s) => (
              <button
                key={s}
                type="button"
                disabled={disabled}
                onClick={() => agregar(s)}
                className="rounded-pill border border-border px-2 py-0.5 text-xs text-muted hover:bg-surface-2 hover:text-ink"
              >
                + {s}
              </button>
            ))}
        </div>
      )}
    </div>
  )
}
