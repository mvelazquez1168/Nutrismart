/**
 * Autoguardado con retardo, para la calculadora — CALC-1.
 *
 * ## Por qué un hook y no un `useEffect` suelto
 *
 * Porque hay cuatro cosas que salen mal si se escribe a mano cada vez, y las
 * cuatro han sido errores reales en formularios parecidos:
 *
 * 1. **Guardar el estado inicial.** El efecto corre al montar, así que lo
 *    primero que hace es reescribir en el servidor justo lo que acaba de leer
 *    de él. Inofensivo pero ruidoso, y mueve `updated_at` sin que nadie haya
 *    tocado nada.
 * 2. **Perder lo escrito si falla la red.** Si tras un error se olvida que
 *    había cambios, la siguiente pulsación guarda solo lo nuevo y lo anterior
 *    no vuelve nunca. Aquí un fallo NO limpia el pendiente: se reintenta con
 *    la siguiente pulsación, y lo digitado sigue en pantalla mientras tanto.
 * 3. **Pisar lo nuevo con lo viejo.** Dos guardados en vuelo pueden llegar
 *    desordenados. Se guarda de uno en uno y, si llegó algo mientras tanto,
 *    se encadena otro al terminar.
 * 4. **Guardar después de desmontar.** El temporizador sobrevive al cierre
 *    del panel si nadie lo cancela.
 *
 * ## Qué NO hace
 *
 * No resuelve conflictos entre dos pestañas abiertas con el mismo paciente:
 * gana la última en escribir. Para un borrador de una sola persona es el
 * comportamiento correcto; si algún día lo editan dos a la vez, hará falta
 * algo más y no un parche encima de esto.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

export type EstadoGuardado = 'inactivo' | 'pendiente' | 'guardando' | 'guardado' | 'error'

export interface Autoguardado {
  estado: EstadoGuardado
  /** ISO del último guardado correcto, o null. */
  guardadoEn: string | null
  /** Fuerza un guardado inmediato, sin esperar el retardo. */
  guardarYa: () => void
}

/** Milisegundos de calma antes de guardar. Suficiente para no ir por letra. */
export const RETARDO_AUTOGUARDADO = 1200

export function useAutoguardado<T>(opciones: {
  /** Lo que hay que guardar. Se compara serializado. */
  valores: T
  /** Si no, no se guarda nada (panel cerrado, datos sin cargar…). */
  activo: boolean
  guardar: (valores: T) => Promise<{ actualizadoEn: string }>
  retardo?: number
}): Autoguardado {
  const { valores, activo, guardar, retardo = RETARDO_AUTOGUARDADO } = opciones

  const [estado, setEstado] = useState<EstadoGuardado>('inactivo')
  const [guardadoEn, setGuardadoEn] = useState<string | null>(null)

  /**
   * La referencia contra la que se decide si hay cambios.
   *
   * `null` significa «todavía no sé qué había»: el primer paso con `activo` la
   * fija sin guardar. Es lo que evita el guardado espurio del montaje.
   */
  const referencia = useRef<string | null>(null)
  const enVuelo = useRef(false)
  const pendiente = useRef<string | null>(null)
  const reloj = useRef<ReturnType<typeof setTimeout> | null>(null)
  const desmontado = useRef(false)

  // Las funciones en refs: cambian de identidad en cada render del
  // componente y no deben reiniciar el temporizador.
  const guardarRef = useRef(guardar)
  guardarRef.current = guardar
  const valoresRef = useRef(valores)
  valoresRef.current = valores

  useEffect(() => {
    desmontado.current = false
    return () => {
      desmontado.current = true
      if (reloj.current) clearTimeout(reloj.current)
    }
  }, [])

  const enviar = useCallback(async () => {
    if (enVuelo.current) return
    const serie = pendiente.current
    if (serie === null) return

    enVuelo.current = true
    pendiente.current = null
    if (!desmontado.current) setEstado('guardando')

    try {
      const r = await guardarRef.current(valoresRef.current)
      // La referencia se mueve a lo que SE ENVIÓ, no a lo que hay ahora: si
      // el profesional siguió escribiendo durante la petición, eso sigue
      // contando como cambio pendiente.
      referencia.current = serie
      if (!desmontado.current) {
        setGuardadoEn(r.actualizadoEn)
        setEstado(pendiente.current === null ? 'guardado' : 'pendiente')
      }
    } catch {
      /*
       * No se limpia nada: `referencia` se queda como estaba, así que lo
       * escrito sigue contando como pendiente y la siguiente pulsación lo
       * reintenta. Lo digitado no se pierde — está en el estado del
       * formulario, que esto no toca.
       */
      if (!desmontado.current) setEstado('error')
    } finally {
      enVuelo.current = false
      // Llegó algo mientras se guardaba: se encadena en vez de perderlo.
      if (pendiente.current !== null && !desmontado.current) {
        void enviar()
      }
    }
  }, [])

  useEffect(() => {
    if (!activo) return

    const serie = JSON.stringify(valores)

    // Primer paso con datos: solo se toma la referencia. Ver el punto 1.
    if (referencia.current === null) {
      referencia.current = serie
      return
    }
    if (serie === referencia.current) return

    pendiente.current = serie
    setEstado((e) => (e === 'guardando' ? e : 'pendiente'))

    if (reloj.current) clearTimeout(reloj.current)
    reloj.current = setTimeout(() => void enviar(), retardo)

    return () => {
      if (reloj.current) clearTimeout(reloj.current)
    }
  }, [valores, activo, retardo, enviar])

  const guardarYa = useCallback(() => {
    if (reloj.current) clearTimeout(reloj.current)
    if (pendiente.current !== null) void enviar()
  }, [enviar])

  return { estado, guardadoEn, guardarYa }
}
