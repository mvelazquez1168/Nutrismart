/**
 * Borrador local de la valoración — R57.
 *
 * ── El problema ──────────────────────────────────────────────────────
 *
 * El 5 de noviembre de 2026 una sesión se rompió a mitad de consulta: el
 * token valía, `/api/me` respondía 404 y cada guardado se rechazaba. Lo
 * escrito solo existía en el estado de React, así que se fue con la
 * recarga. `BannerSesionRota` avisa; esto es lo que hace que el aviso
 * sirva para algo, porque recargar ya no cuesta la consulta.
 *
 * No sustituye al guardado en el servidor ni al aviso de cambios sin
 * guardar (`CambiosSinGuardar`): el expediente clínico es lo que está en
 * la base. Esto es una red por debajo, y por eso vive en el navegador y
 * nunca bloquea nada.
 *
 * ── Cómo se usa (dos añadidos por formulario) ────────────────────────
 *
 *   const { marcarGuardado, sucio } = useCambiosSinGuardar({ … })
 *
 *   const { limpiarBorrador } = useBorradorSeccion({
 *     seccion: 'antrop',
 *     activo: !cargando && !bloqueada,
 *     sucio,                              // solo se apunta lo no guardado
 *     valores: { campos, metodo, formula, pliegues },
 *     restaurar: (b) => { … setCampos(…) … },
 *   })
 *
 * y, en el camino de éxito del guardado, un `limpiarBorrador()`.
 *
 * Los `valores` son los MISMOS que ya se le entregan a
 * `useCambiosSinGuardar`: ese objeto es, por definición, «lo que hay en
 * pantalla». Y `sucio` sale de allí, así que un formulario que solo ha
 * leído del servidor no escribe borrador — sin eso, abrir una consulta y
 * no tocar nada dejaría un borrador que luego se ofrece restaurar.
 *
 * ── Qué NO se guarda ─────────────────────────────────────────────────
 *
 * Laboratorios no está enganchado: son archivos y PDF, no caben y no son
 * campos de formulario. Y `limpiarValor` tira todo lo que no sea texto,
 * número, booleano o un objeto/arreglo plano de esos, además de los
 * textos de más de 10 000 caracteres. El localStorage tiene ~5 MB para
 * todo el origen: llenarlo rompería lo demás que lo usa.
 *
 * ── Una clave por paciente y fecha ───────────────────────────────────
 *
 *   nutrismart_draft_valoracion_{pacienteId}_{fecha}
 *
 * Dentro, una entrada por sección. La fecha es la de la consulta, no la
 * de hoy: así el borrador de una consulta abierta ayer y dejada a medias
 * no se ofrece dentro de la de hoy.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { fechaHoraCorta } from '../lib/fechas'

const PREFIJO = 'nutrismart_draft_valoracion_'

/** Un texto más largo que esto no es un campo: es un pegado o un archivo. */
const MAX_TEXTO = 10_000

/** Una escritura cada 30 s como máximo. Ver `apuntar`. */
const INTERVALO_MS = 30_000

/** Hasta dónde se baja al limpiar. `datosCalculadora` es lo más hondo. */
const MAX_PROFUNDIDAD = 5

type Secciones = Record<string, unknown>

interface Almacen {
  /** Cuándo se escribió, para poder decirlo en el aviso. */
  guardadoEn: string
  secciones: Secciones
}

function claveDe(pacienteId: string, fecha: string): string {
  return `${PREFIJO}${pacienteId}_${fecha}`
}

/**
 * Deja solo lo que es un campo de formulario.
 *
 * `undefined` significa «esto no se guarda»: un `File`, un `Blob`, una
 * función, un `Date` o un texto desmesurado. Las clases se descartan por
 * el prototipo —un `File` serializado a JSON sería `{}`, y guardar un
 * objeto vacío en su sitio es peor que no guardarlo—.
 */
function limpiarValor(valor: unknown, profundidad = 0): unknown {
  if (valor === null) return null
  if (typeof valor === 'string') return valor.length > MAX_TEXTO ? undefined : valor
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : undefined
  if (typeof valor === 'boolean') return valor
  if (typeof valor !== 'object') return undefined
  if (profundidad >= MAX_PROFUNDIDAD) return undefined

  if (Array.isArray(valor)) {
    const lista: unknown[] = []
    for (const x of valor) {
      const limpio = limpiarValor(x, profundidad + 1)
      if (limpio !== undefined) lista.push(limpio)
    }
    return lista
  }

  const prototipo: unknown = Object.getPrototypeOf(valor)
  if (prototipo !== Object.prototype && prototipo !== null) return undefined

  const salida: Record<string, unknown> = {}
  for (const [clave, x] of Object.entries(valor as Record<string, unknown>)) {
    const limpio = limpiarValor(x, profundidad + 1)
    if (limpio !== undefined) salida[clave] = limpio
  }
  return salida
}

/**
 * Todo lo que toca `localStorage` va en try/catch.
 *
 * No es ceremonia: en modo privado de Safari `setItem` lanza, con la
 * cuota llena lanza, y con las cookies de terceros bloqueadas el propio
 * acceso a `localStorage` lanza. Un borrador que no se puede escribir no
 * puede tumbar la consulta.
 */
function leer(clave: string): Almacen | null {
  try {
    const crudo = localStorage.getItem(clave)
    if (crudo === null) return null
    const datos = JSON.parse(crudo) as Partial<Almacen> | null
    if (typeof datos?.guardadoEn !== 'string') return null
    const secciones = datos.secciones
    if (typeof secciones !== 'object' || secciones === null || Array.isArray(secciones)) return null
    if (Object.keys(secciones).length === 0) return null
    return { guardadoEn: datos.guardadoEn, secciones: secciones as Secciones }
  } catch {
    return null
  }
}

function escribir(clave: string, secciones: Secciones): void {
  try {
    if (Object.keys(secciones).length === 0) {
      localStorage.removeItem(clave)
      return
    }
    localStorage.setItem(
      clave,
      JSON.stringify({ guardadoEn: new Date().toISOString(), secciones }),
    )
  } catch {
    /* sin sitio o sin permiso: el guardado del servidor sigue siendo el que manda */
  }
}

function borrar(clave: string): void {
  try {
    localStorage.removeItem(clave)
  } catch {
    /* ídem */
  }
}

/**
 * Tira el borrador de una consulta desde fuera del provider.
 *
 * La usa el cierre de la valoración: una consulta finalizada no se puede
 * editar, así que su borrador ya no se puede restaurar en ninguna parte y
 * lo único que haría es ocupar sitio.
 */
export function borrarBorradorValoracion(pacienteId: string, fecha: string): void {
  borrar(claveDe(pacienteId, fecha))
}

/* ================================================================== */
/* Contexto                                                           */
/* ================================================================== */

interface Contexto {
  /** Lo que hay en pantalla en esa sección, para la próxima escritura. */
  apuntar: (seccion: string, valores: unknown) => void
  /** El servidor aceptó esa sección: su borrador ya no hace falta. */
  limpiar: (seccion: string) => void
  /** Secciones que el profesional pidió restaurar y nadie ha aplicado aún. */
  porRestaurar: Secciones | null
  consumir: (seccion: string) => void
  /** Borrador encontrado al abrir, mientras no se decida qué hacer con él. */
  pendiente: Almacen | null
  restaurar: () => void
  descartar: () => void
}

const Ctx = createContext<Contexto | null>(null)

export function BorradorValoracionProvider({
  pacienteId,
  fecha,
  children,
}: {
  pacienteId: string
  /** Fecha de la consulta, 'YYYY-MM-DD'. Entra en la clave. */
  fecha: string
  children: ReactNode
}) {
  const clave = claveDe(pacienteId, fecha)

  const [pendiente, setPendiente] = useState<Almacen | null>(null)
  const [porRestaurar, setPorRestaurar] = useState<Secciones | null>(null)

  /** Lo último que apuntó cada sección. En ref: no se pinta. */
  const vivos = useRef<Secciones>({})
  const temporizador = useRef<number | null>(null)
  const ultimaEscritura = useRef(0)

  useEffect(() => {
    // Otra consulta: ni los valores en vuelo ni el aviso de la anterior
    // valen aquí.
    vivos.current = {}
    setPorRestaurar(null)
    setPendiente(leer(clave))
  }, [clave])

  /** Escribe EXACTAMENTE estas secciones y reinicia la ventana de 30 s. */
  const escribirAhora = useCallback(
    (secciones: Secciones) => {
      if (temporizador.current !== null) {
        window.clearTimeout(temporizador.current)
        temporizador.current = null
      }
      ultimaEscritura.current = Date.now()
      vivos.current = secciones
      escribir(clave, secciones)
    },
    [clave],
  )

  /**
   * Vuelca lo apuntado SIN pisar lo que no esté en pantalla.
   *
   * La mezcla con el disco no es una precaución: es el arreglo de una
   * pérdida de datos que se vio en la prueba. Solo apuntan las secciones
   * montadas y sucias, así que escribir `vivos` tal cual borraba del
   * disco las demás. El caso real: con borrador de Antropometría y
   * Prescripción, al recargar y restaurar solo Antropometría está
   * montada; su primera escritura dejaba la clave con una sola sección y
   * lo de Prescripción se perdía en la siguiente recarga.
   *
   * Quitar una sección es, por tanto, siempre explícito: lo hace
   * `limpiar` cuando el servidor acepta, y `descartar` con la clave
   * entera.
   */
  const volcar = useCallback(() => {
    escribirAhora({ ...(leer(clave)?.secciones ?? {}), ...vivos.current })
  }, [clave, escribirAhora])

  /**
   * Primera tecla: escribe. Las siguientes 30 s: solo apuntan.
   *
   * Es un acelerador, no un debounce de cola: con un debounce puro, quien
   * teclea sin pausa —que es como se llena una consulta— no escribiría
   * nunca. Así la primera modificación ya queda a salvo, hay una escritura
   * cada 30 s como máximo, y la última siempre acaba en disco porque
   * cierra la ventana en curso.
   */
  const apuntar = useCallback(
    (seccion: string, valores: unknown) => {
      const limpio = limpiarValor(valores)
      if (limpio === undefined) return
      vivos.current = { ...vivos.current, [seccion]: limpio }

      if (temporizador.current !== null) return
      const falta = INTERVALO_MS - (Date.now() - ultimaEscritura.current)
      if (falta <= 0) {
        volcar()
        return
      }
      temporizador.current = window.setTimeout(volcar, falta)
    },
    [volcar],
  )

  /**
   * Se borra la sección, no la clave entera.
   *
   * Guardar Antropometría no dice nada de lo que haya escrito sin guardar
   * en Prescripción; cuando no queda ninguna sección, `escribir` quita la
   * clave. Se mezcla con lo que haya en disco porque puede venir de otra
   * pestaña o de antes de esta recarga.
   */
  const limpiar = useCallback(
    (seccion: string) => {
      const resto: Secciones = { ...(leer(clave)?.secciones ?? {}), ...vivos.current }
      delete resto[seccion]
      // Directo, no por `volcar`: aquí la mezcla con el disco resucitaría
      // justo la sección que se acaba de guardar.
      escribirAhora(resto)
    },
    [clave, escribirAhora],
  )

  const restaurar = useCallback(() => {
    // La clave NO se borra aquí: si la recarga llega antes de que los
    // formularios apliquen lo restaurado, el borrador sigue estando. Lo
    // quita el guardado en el servidor, que es cuando ya sobra.
    setPorRestaurar(pendiente?.secciones ?? null)
    setPendiente(null)
  }, [pendiente])

  const descartar = useCallback(() => {
    if (temporizador.current !== null) {
      window.clearTimeout(temporizador.current)
      temporizador.current = null
    }
    vivos.current = {}
    borrar(clave)
    setPorRestaurar(null)
    setPendiente(null)
  }, [clave])

  const consumir = useCallback((seccion: string) => {
    setPorRestaurar((previo) => {
      if (previo === null || !(seccion in previo)) return previo
      const resto = { ...previo }
      delete resto[seccion]
      return Object.keys(resto).length === 0 ? null : resto
    })
  }, [])

  /**
   * Volcado al cerrar la pestaña y al desmontar.
   *
   * Sin esto se pierde la ventana en curso: hasta 30 s de escritura, que
   * es justo lo que el profesional acababa de teclear.
   */
  useEffect(() => {
    function alCerrar() {
      if (temporizador.current !== null) volcar()
    }
    window.addEventListener('pagehide', alCerrar)
    return () => {
      window.removeEventListener('pagehide', alCerrar)
      alCerrar()
    }
  }, [volcar])

  const valor = useMemo<Contexto>(
    () => ({ apuntar, limpiar, porRestaurar, consumir, pendiente, restaurar, descartar }),
    [apuntar, limpiar, porRestaurar, consumir, pendiente, restaurar, descartar],
  )

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}

/* ================================================================== */
/* Hook para los formularios                                          */
/* ================================================================== */

export function useBorradorSeccion({
  seccion,
  valores,
  sucio,
  activo,
  restaurar,
}: {
  /** Clave de la sección del ABCD: 'antrop', 'clinico', 'conclusion'… */
  seccion: string
  /** Lo que hay en pantalla. El mismo objeto de `useCambiosSinGuardar`. */
  valores: unknown
  /** Solo se apunta lo que difiere de lo guardado. */
  sucio: boolean
  /** false mientras carga o si la consulta está finalizada. */
  activo: boolean
  /** Devuelve a los estados del formulario lo que había en el borrador. */
  restaurar: (borrador: Record<string, unknown>) => void
}): { limpiarBorrador: () => void } {
  const ctx = useContext(Ctx)

  const serie = JSON.stringify(valores)
  const valoresRef = useRef(valores)
  valoresRef.current = valores

  useEffect(() => {
    if (!ctx || !activo || !sucio) return
    // `serie` está en las dependencias y no en el cuerpo: es lo que
    // detecta el cambio, pero lo que se apunta es el objeto, no su texto.
    void serie
    ctx.apuntar(seccion, valoresRef.current)
  }, [ctx, activo, sucio, seccion, serie])

  const restaurarRef = useRef(restaurar)
  restaurarRef.current = restaurar

  const guardado = ctx?.porRestaurar?.[seccion]

  /**
   * Se aplica solo con `activo`, que en todos los formularios es
   * `!cargando && !bloqueada`.
   *
   * Importa el orden: si se aplicara antes de que termine la lectura del
   * servidor, el `setCampos` de la carga pasaría por encima del borrador y
   * «Restaurar» no haría nada visible. Y si el formulario está en otra
   * pestaña, lo restaurado espera en el contexto hasta que se monte.
   */
  useEffect(() => {
    if (!ctx || !activo || guardado === undefined) return
    if (typeof guardado === 'object' && guardado !== null && !Array.isArray(guardado)) {
      restaurarRef.current(guardado as Record<string, unknown>)
    }
    ctx.consumir(seccion)
  }, [ctx, activo, guardado, seccion])

  const limpiarBorrador = useCallback(() => {
    ctx?.limpiar(seccion)
  }, [ctx, seccion])

  return { limpiarBorrador }
}

/* ================================================================== */
/* Aviso                                                              */
/* ================================================================== */

/**
 * «Hay un borrador sin guardar…», con Restaurar y Descartar.
 *
 * Discreto a propósito: lo normal es abrir una consulta y no encontrar
 * nada: cuando aparece, es porque algo salió mal la vez anterior, y en ese
 * caso lo que hace falta es una pregunta clara, no una alarma.
 *
 * No se decide por el profesional: restaurar sobrescribiría lo que hoy
 * tiene en pantalla, y descartar no tiene vuelta atrás.
 */
export function AvisoBorrador() {
  const ctx = useContext(Ctx)
  if (ctx === null || ctx.pendiente === null) return null

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface-2 p-3"
    >
      <p className="text-sm text-ink">
        Hay un borrador sin guardar del {fechaHoraCorta(ctx.pendiente.guardadoEn)}. ¿Restaurarlo?
      </p>
      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          onClick={ctx.descartar}
          className="rounded-md px-3 py-1.5 text-sm font-medium text-muted hover:text-ink"
        >
          Descartar
        </button>
        <button
          type="button"
          onClick={ctx.restaurar}
          className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium text-ink hover:bg-surface-2"
        >
          Restaurar
        </button>
      </div>
    </div>
  )
}
