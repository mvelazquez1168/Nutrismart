/**
 * El avatar Open Peeps, dibujado — R58.
 *
 * ## La librería se carga aparte, y por qué
 *
 * `@dicebear/core` y el estilo pesan lo suyo, y la mayoría de las pantallas
 * del paciente no enseñan ningún avatar. Entran con `import()` dinámico, así
 * que no están en el paquete inicial: el avatar aparece un instante después
 * que el resto, y mientras tanto se ve un círculo del color de la marca con
 * sus iniciales.
 *
 * Se importa `@dicebear/open-peeps`, el estilo suelto, y NO
 * `@dicebear/collection`. La colección reexporta los treinta y tantos
 * estilos de DiceBear y el empaquetador no puede podarlos a través de un
 * `import()` dinámico —se trae el espacio de nombres entero—, así que pedirla
 * costaba 1.9 MB de los que se usaba uno. El estilo suelto trae solo este.
 *
 * Esa espera NO es un hueco en blanco a propósito: las iniciales ya son una
 * identificación válida —son las que usaba la aplicación antes de que
 * existieran los avatares— así que el intervalo no se nota como una carga.
 *
 * ## El módulo se carga una vez para toda la aplicación
 *
 * La promesa se guarda a nivel de módulo. Con diez avatares en una lista, el
 * `import()` ocurre una vez y los diez esperan a la misma promesa; sin eso,
 * cada uno dispararía su propia resolución.
 *
 * ## Sin red
 *
 * Todo se genera en el navegador. No hay ninguna llamada a la API pública de
 * DiceBear ni a ningún servicio externo. Ver `peeps.ts`.
 */
import { useEffect, useRef, useState } from 'react'
import {
  avatarDeSemilla,
  configSegura,
  opcionesDiceBear,
  type ConfigPeeps,
  type ConfigPeepsBruta,
} from './peeps'

const TAMANOS = {
  sm: 'h-9 w-9 text-xs',
  md: 'h-12 w-12 text-sm',
  lg: 'h-20 w-20 text-xl',
  // 104 px: el tamaño del previo del editor. Valor arbitrario porque
  // Tailwind salta de 96 a 112 y ninguno deja el círculo centrado con el
  // anillo de `--primary-tint`.
  xl: 'h-[104px] w-[104px] text-2xl',
} as const

export type TamanoAvatar = keyof typeof TAMANOS

/** Dos iniciales como mucho; una si el nombre es de una sola palabra. */
function inicialesDe(nombre: string): string {
  const p = nombre.trim().split(/\s+/).filter(Boolean)
  if (p.length === 0) return '?'
  if (p.length === 1) return (p[0] ?? '').slice(0, 2).toUpperCase()
  return ((p[0]?.[0] ?? '') + (p[1]?.[0] ?? '')).toUpperCase()
}

type Dibujante = (config: ConfigPeeps) => string

let cargando: Promise<Dibujante> | null = null

/** Carga DiceBear una sola vez y devuelve la función que dibuja. */
export function cargarDibujante(): Promise<Dibujante> {
  if (!cargando) {
    cargando = Promise.all([import('@dicebear/core'), import('@dicebear/open-peeps')]).then(
      ([core, estilo]) =>
        (config: ConfigPeeps) =>
          core.createAvatar(estilo, {
            ...opcionesDiceBear(config),
            // La semilla no influye: cada categoría lleva un solo valor y su
            // probabilidad fijada. Se pasa constante para que el SVG salga
            // byte a byte igual en cada render.
            seed: 'nutrismart',
          }).toString(),
    )
  }
  return cargando
}

/**
 * Dibuja un avatar y devuelve su SVG, o null mientras carga la librería.
 *
 * Se expone aparte del componente porque el editor necesita lo mismo para su
 * vista previa y para las miniaturas de cada pieza, y duplicar la carga del
 * módulo en dos sitios acaba con dos promesas distintas.
 */
export function useAvatarSvg(config: ConfigPeeps | null): string | null {
  const [svg, setSvg] = useState<string | null>(null)
  // La configuración se compara serializada: es un objeto nuevo en cada
  // render del editor, y por identidad esto redibujaría sin parar.
  const clave = config ? JSON.stringify(config) : null
  const ultimo = useRef<string | null>(null)

  useEffect(() => {
    if (!config) {
      setSvg(null)
      return
    }
    let vivo = true
    ultimo.current = clave
    cargarDibujante()
      .then((dibujar) => {
        // Si llegó otra configuración mientras tanto, esta ya no vale.
        if (!vivo || ultimo.current !== clave) return
        setSvg(dibujar(config))
      })
      .catch(() => {
        // Sin librería se cae a las iniciales, que es exactamente lo que se
        // ve mientras carga. Nada que avisar: el paciente no pidió esto.
        if (vivo) setSvg(null)
      })
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave])

  return svg
}

export function AvatarPeeps({
  nombre,
  fotoUrl,
  avatar,
  semilla,
  size = 'md',
  className = '',
}: {
  nombre: string
  fotoUrl?: string | null
  /** Lo que el paciente personalizó. null = todavía no lo ha hecho. */
  avatar?: ConfigPeepsBruta | null
  /**
   * Identificador del paciente, para el avatar por defecto.
   *
   * Sin él, quien no ha personalizado nada cae a sus iniciales en vez de a
   * una cara: es lo correcto cuando no se sabe de quién es el círculo.
   */
  semilla?: string | null
  size?: TamanoAvatar
  className?: string
}) {
  const [fallaFoto, setFallaFoto] = useState(false)

  const config: ConfigPeeps | null = avatar
    ? configSegura(avatar)
    : semilla
      ? avatarDeSemilla(semilla)
      : null

  const svg = useAvatarSvg(config)
  const base = `inline-flex shrink-0 items-center justify-center overflow-hidden rounded-pill bg-primary-tint font-semibold text-primary ${TAMANOS[size]} ${className}`

  /*
   * Tres niveles, en este orden: la foto, el avatar, las iniciales.
   *
   * El tercero no es solo «no ha elegido nada»: es la red de seguridad de la
   * foto, que es una URL externa y puede fallar. Cayendo al avatar o a las
   * iniciales nunca se ve el icono roto del navegador.
   */
  if (fotoUrl && !fallaFoto) {
    return (
      <img
        src={fotoUrl}
        alt={`Foto de ${nombre}`}
        onError={() => setFallaFoto(true)}
        className={`${base} object-cover`}
      />
    )
  }

  if (svg) {
    return (
      <span
        className={base}
        role="img"
        aria-label={`Avatar de ${nombre}`}
        /*
         * El SVG lo genera DiceBear en este mismo navegador a partir de
         * valores de una lista cerrada —`configSegura` no deja pasar otra
         * cosa—, así que no hay ninguna cadena del servidor que se esté
         * interpretando como marcado.
         */
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    )
  }

  return (
    <span className={base} aria-hidden="true">
      {inicialesDe(nombre)}
    </span>
  )
}
