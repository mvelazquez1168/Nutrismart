/**
 * «Personalizar avatar» — el editor, al estilo del de Memoji — R58.
 *
 * ## La forma, y por qué esta
 *
 * Memoji resuelve un problema concreto: hay demasiadas piezas para caber en
 * una pantalla de celular. Lo hace con dos niveles —una fila de categorías
 * arriba y la rejilla de la categoría elegida abajo— y con la cara **siempre
 * a la vista**, grande, encima de todo. Aquí es igual:
 *
 *   - La vista previa no se va con el desplazamiento. Es lo que se está
 *     eligiendo; mandarla fuera de pantalla al bajar por las 48 opciones de
 *     peinado convierte cada toque en una apuesta.
 *   - Cada opción se dibuja **con la cara del paciente**, no con un icono
 *     genérico. Ver «Afro» sobre su propio tono de piel y su color de cabello
 *     es lo que permite elegir sin probar una por una.
 *   - Las categorías opcionales traen «Ninguno» como primera opción, no un
 *     interruptor aparte: quitarse los lentes es una elección más, y
 *     esconderla en otro control la hace difícil de encontrar.
 *
 * ## Las miniaturas se dibujan por tandas
 *
 * 48 peinados × un SVG cada uno es trabajo suficiente para que el navegador
 * se note trabado si se hace todo de golpe. Se dibujan en tandas con
 * `requestAnimationFrame`, así la rejilla aparece llenándose y la pantalla
 * responde mientras tanto.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ACCESORIOS,
  BARBAS,
  CABEZAS,
  CARAS,
  COLORES_CABELLO,
  COLORES_ROPA,
  MASCARILLAS,
  PIELES,
  admiteColorCabello,
  avatarAleatorio,
  type ConfigPeeps,
} from './peeps'
import { cargarDibujante, useAvatarSvg } from './AvatarPeeps'

type Clave = keyof ConfigPeeps

interface Categoria {
  clave: Clave
  etiqueta: string
  opciones: readonly { v: string; e: string }[]
  /** Admite «Ninguno»: son las piezas que se pueden no llevar. */
  opcional: boolean
  /** Las de color se pintan como muestras, no como caras. */
  color: boolean
}

const CATEGORIAS: Categoria[] = [
  { clave: 'cabeza', etiqueta: 'Cabello', opciones: CABEZAS, opcional: false, color: false },
  { clave: 'cara', etiqueta: 'Expresión', opciones: CARAS, opcional: false, color: false },
  { clave: 'piel', etiqueta: 'Piel', opciones: PIELES, opcional: false, color: true },
  /*
   * «Tono del cabello» y no «Color de cabello» — R59.
   *
   * El nombre viejo prometía lo que el dibujo no da: Open Peeps no tiene
   * color de cabello, tiene un tono de contraste que solo usan 10 de los
   * 48 peinados (ver `CABEZAS_CON_COLOR`). «Tono» dice lo que hace sin
   * prometer de más, y la categoría avisa cuando el peinado elegido no lo
   * admite en vez de ofrecer diez círculos que no cambian nada.
   */
  {
    clave: 'colorCabello',
    etiqueta: 'Tono del cabello',
    opciones: COLORES_CABELLO,
    opcional: false,
    color: true,
  },
  { clave: 'barba', etiqueta: 'Barba', opciones: BARBAS, opcional: true, color: false },
  { clave: 'accesorio', etiqueta: 'Lentes', opciones: ACCESORIOS, opcional: true, color: false },
  { clave: 'mascarilla', etiqueta: 'Mascarilla', opciones: MASCARILLAS, opcional: true, color: false },
  { clave: 'colorRopa', etiqueta: 'Color de ropa', opciones: COLORES_ROPA, opcional: false, color: true },
]

/** Una miniatura: la configuración actual con UNA pieza cambiada. */
function conPieza(base: ConfigPeeps, clave: Clave, valor: string | null): ConfigPeeps {
  return { ...base, [clave]: valor } as ConfigPeeps
}

/**
 * Dibuja las miniaturas de una categoría, por tandas.
 *
 * Devuelve un mapa de valor → SVG que se va llenando. Ver la nota de
 * cabecera sobre por qué no se hacen todas de una vez.
 */
function useMiniaturas(base: ConfigPeeps, cat: Categoria): Record<string, string> {
  const [svgs, setSvgs] = useState<Record<string, string>>({})
  // Solo las piezas que no son color cambian el dibujo de la miniatura; para
  // las de color basta una muestra, y redibujar ocho caras sería gratuito.
  const clave = `${cat.clave}|${JSON.stringify(base)}`
  const vigente = useRef(clave)

  useEffect(() => {
    if (cat.color) {
      setSvgs({})
      return
    }
    vigente.current = clave
    setSvgs({})
    let cancelado = false
    let pendiente = 0

    cargarDibujante().then((dibujar) => {
      if (cancelado || vigente.current !== clave) return
      const lista = [...cat.opciones]
      let i = 0
      const TANDA = 6

      const paso = () => {
        if (cancelado || vigente.current !== clave) return
        const trozo = lista.slice(i, i + TANDA)
        if (trozo.length === 0) return
        const nuevos: Record<string, string> = {}
        for (const o of trozo) nuevos[o.v] = dibujar(conPieza(base, cat.clave, o.v))
        setSvgs((prev) => ({ ...prev, ...nuevos }))
        i += TANDA
        pendiente = requestAnimationFrame(paso)
      }
      pendiente = requestAnimationFrame(paso)
    })

    return () => {
      cancelado = true
      if (pendiente) cancelAnimationFrame(pendiente)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, cat.color])

  return svgs
}

export function EditorAvatar({
  inicial,
  nombre,
  onGuardar,
  onCancelar,
}: {
  inicial: ConfigPeeps
  nombre: string
  onGuardar: (config: ConfigPeeps) => Promise<void> | void
  onCancelar: () => void
}) {
  const [config, setConfig] = useState<ConfigPeeps>(inicial)
  const [catActiva, setCatActiva] = useState<Clave>('cabeza')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const cat = useMemo(
    () => CATEGORIAS.find((c) => c.clave === catActiva) ?? CATEGORIAS[0]!,
    [catActiva],
  )
  const previo = useAvatarSvg(config)
  const miniaturas = useMiniaturas(config, cat)

  const valorActual = config[cat.clave]

  async function guardar() {
    if (guardando) return
    setGuardando(true)
    setError(null)
    try {
      await onGuardar(config)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar tu avatar')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="space-y-4">
      {/*
        La vista previa, pegada arriba. `sticky` y no `fixed`: tiene que
        quedarse dentro de la tarjeta, no flotar sobre toda la pantalla.
      */}
      <div className="sticky top-0 z-10 -mx-4 bg-surface px-4 pb-3 pt-1">
        <div className="flex items-center gap-4">
          <span
            className="inline-flex h-[104px] w-[104px] shrink-0 items-center justify-center overflow-hidden rounded-pill bg-primary-tint ring-4 ring-primary-tint"
            role="img"
            aria-label={`Vista previa del avatar de ${nombre}`}
            {...(previo ? { dangerouslySetInnerHTML: { __html: previo } } : {})}
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">Personalizar avatar</p>
            <p className="mt-0.5 text-xs text-muted">
              Elige una categoría y toca la opción que quieras. Se ve aquí al instante.
            </p>
            <button
              type="button"
              onClick={() => setConfig(avatarAleatorio())}
              className="mt-2 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-2"
            >
              🎲 Aleatorio
            </button>
          </div>
        </div>
      </div>

      {/* Categorías. Se desplazan en horizontal: a 320 px no caben ocho. */}
      <div className="-mx-4 overflow-x-auto px-4">
        <div className="flex w-max gap-1.5" role="tablist" aria-label="Categorías del avatar">
          {CATEGORIAS.map((c) => (
            <button
              key={c.clave}
              type="button"
              role="tab"
              aria-selected={c.clave === catActiva}
              onClick={() => setCatActiva(c.clave)}
              className={`whitespace-nowrap rounded-pill border px-3 py-1.5 text-xs font-medium ${
                c.clave === catActiva
                  ? 'border-primary bg-primary text-white'
                  : 'border-border bg-surface text-ink'
              }`}
            >
              {c.etiqueta}
            </button>
          ))}
        </div>
      </div>

      {/*
        El aviso de que este peinado no se tiñe — R59.

        Va ARRIBA de las muestras, no debajo: el paciente toca un color y
        mira el avatar; si el aviso quedara al pie, lo leería después de
        haber decidido que la aplicación está rota.

        Las muestras NO se desactivan, solo se atenúan. Lo elegido se
        guarda igual, así que cambiar luego a un peinado que sí lo use
        aplica el tono que ya se había escogido. Bloquearlas obligaría a
        volver aquí después, que es trabajo que el aviso ya evita.
      */}
      {cat.clave === 'colorCabello' && !admiteColorCabello(config.cabeza) && (
        <p
          role="status"
          className="rounded-md border border-border bg-surface-2 px-3 py-2 text-xs text-muted"
        >
          <span aria-hidden="true">ⓘ </span>
          Este peinado se dibuja con un color fijo, así que el tono no lo cambia. Los peinados
          que sí se tiñen llevan un punto en la pestaña <strong>Cabello</strong>. Tu elección se
          guarda y se aplica si cambias a uno de ellos.
        </p>
      )}

      {/* Opciones de la categoría elegida. */}
      {cat.color ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label={cat.etiqueta}>
          {cat.opciones.map((o) => (
            <button
              key={o.v}
              type="button"
              onClick={() => setConfig((c) => conPieza(c, cat.clave, o.v))}
              aria-pressed={valorActual === o.v}
              aria-label={o.e}
              title={o.e}
              className={`h-11 w-11 rounded-pill border-2 ${
                valorActual === o.v ? 'border-primary' : 'border-border'
              } ${
                cat.clave === 'colorCabello' && !admiteColorCabello(config.cabeza)
                  ? 'opacity-40'
                  : ''
              }`}
              style={{ backgroundColor: `#${o.v}` }}
            />
          ))}
        </div>
      ) : (
        <div
          /*
           * Cuatro columnas, fijas. No hay un `xs:` en el preset del
           * sistema de diseño, y a 320 px —la pantalla más estrecha que
           * se soporta— cinco columnas dejan cada miniatura en 52 px:
           * demasiado pequeña para distinguir un peinado de otro, que es
           * justo lo que la rejilla tiene que dejar hacer.
           */
          className="grid grid-cols-4 gap-2"
          role="group"
          aria-label={cat.etiqueta}
        >
          {cat.opcional && (
            <button
              type="button"
              onClick={() => setConfig((c) => conPieza(c, cat.clave, null))}
              aria-pressed={valorActual === null}
              className={`flex aspect-square items-center justify-center rounded-md border-2 text-[0.65rem] font-medium ${
                valorActual === null
                  ? 'border-primary bg-primary-tint text-primary'
                  : 'border-border bg-surface text-muted'
              }`}
            >
              Ninguno
            </button>
          )}
          {cat.opciones.map((o) => {
            const svg = miniaturas[o.v]
            /*
             * El punto de «este se tiñe» — R59.
             *
             * Solo en la pestaña Cabello. Es la mitad honesta del aviso de
             * arriba: decir «este peinado no admite tono» sin enseñar
             * cuáles sí deja al paciente probando los 48 de uno en uno.
             *
             * Va como punto y además en el `aria-label`, porque un punto de
             * color no lo lee nadie con la pantalla apagada.
             */
            const seTine = cat.clave === 'cabeza' && admiteColorCabello(o.v)
            return (
              <button
                key={o.v}
                type="button"
                onClick={() => setConfig((c) => conPieza(c, cat.clave, o.v))}
                aria-pressed={valorActual === o.v}
                aria-label={seTine ? `${o.e} · admite tono de cabello` : o.e}
                title={seTine ? `${o.e} · admite tono de cabello` : o.e}
                className={`relative aspect-square overflow-hidden rounded-md border-2 ${
                  valorActual === o.v ? 'border-primary bg-primary-tint' : 'border-border bg-surface'
                }`}
              >
                {svg ? (
                  <span
                    className="block h-full w-full"
                    aria-hidden="true"
                    dangerouslySetInnerHTML={{ __html: svg }}
                  />
                ) : (
                  // Mientras se dibuja su tanda. No es un error.
                  <span className="block h-full w-full animate-pulse bg-surface-2" />
                )}
                {seTine && (
                  <span
                    aria-hidden="true"
                    data-tine="1"
                    className="absolute right-1 top-1 h-2 w-2 rounded-pill bg-primary ring-2 ring-surface"
                  />
                )}
              </button>
            )
          })}
        </div>
      )}

      {/* La leyenda del punto, solo donde el punto existe. */}
      {cat.clave === 'cabeza' && (
        <p className="text-xs text-muted">
          <span
            aria-hidden="true"
            className="mr-1 inline-block h-2 w-2 rounded-pill bg-primary align-middle"
          />
          Los peinados marcados se pueden teñir desde <strong>Tono del cabello</strong>.
        </p>
      )}

      {error && (
        <p role="alert" className="text-sm" style={{ color: 'var(--status-critical)' }}>
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void guardar()}
          disabled={guardando}
          className="flex-1 rounded-md bg-primary py-2.5 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
        >
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
        <button
          type="button"
          onClick={onCancelar}
          disabled={guardando}
          className="flex-1 rounded-md border border-border py-2.5 text-sm font-medium text-ink hover:bg-surface-2 disabled:opacity-50"
        >
          Cancelar
        </button>
      </div>
    </div>
  )
}

export default EditorAvatar
