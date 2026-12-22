/**
 * La página del arnés del avatar — R58.
 *
 * Tiene dos mitades, y las dos montan el componente que se publica:
 *
 *   «Ejemplos»  — `AvatarPeeps` en sus cuatro tamaños, más los tres
 *                 caminos de respaldo (foto, avatar, iniciales) y el avatar
 *                 por defecto de varios identificadores distintos. Es lo que
 *                 se fotografía para el informe.
 *   «Editor»    — `EditorAvatar` tal cual, con el guardado apuntando a
 *                 `localStorage`.
 *
 * `window.__peeps` expone las funciones puras para poder comprobarlas desde
 * el script sin reimplementarlas. Es el MISMO módulo que importa la
 * aplicación, no una copia: si `peeps.ts` cambia, esto cambia con él.
 */
import { StrictMode, Suspense, lazy, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../src/index.css'
import { AvatarPeeps, cargarDibujante, useAvatarSvg } from '../src/components/avatar/AvatarPeeps'
import {
  CABEZAS,
  CARAS,
  CARAS_AMABLES,
  BARBAS,
  ACCESORIOS,
  MASCARILLAS,
  PIELES,
  COLORES_CABELLO,
  COLORES_ROPA,
  CABEZAS_CON_COLOR,
  CONFIG_POR_DEFECTO,
  admiteColorCabello,
  avatarAleatorio,
  avatarDeSemilla,
  configSegura,
  opcionesDiceBear,
  semillaDe,
  type ConfigPeeps,
} from '../src/components/avatar/peeps'

const EditorAvatar = lazy(() => import('../src/components/avatar/EditorAvatar'))

/** El guardado de mentira. Ver la nota de `vite.verificar.config.ts`. */
const LLAVE = 'arnes-avatar'
function leerGuardado(): ConfigPeeps | null {
  const crudo = localStorage.getItem(LLAVE)
  // `configSegura` sobre lo que salga del almacén: es exactamente el mismo
  // paso que hace la aplicación con lo que sale de la columna `jsonb`.
  return crudo ? configSegura(JSON.parse(crudo)) : null
}

Object.assign(window as unknown as Record<string, unknown>, {
  __peeps: {
    CABEZAS, CARAS, CARAS_AMABLES, BARBAS, ACCESORIOS, MASCARILLAS, PIELES, COLORES_CABELLO,
    COLORES_ROPA,
    CONFIG_POR_DEFECTO, avatarAleatorio, avatarDeSemilla, configSegura, opcionesDiceBear, semillaDe,
    cargarDibujante,
    // R59: la lista de peinados que admiten tono, para que la prueba la
    // contraste contra la librería en vez de repetirla escrita.
    CABEZAS_CON_COLOR: [...CABEZAS_CON_COLOR],
    admiteColorCabello,
  },
})

/** Una ficha de ejemplo, con su etiqueta debajo. */
function Ejemplo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1" data-ejemplo={titulo}>
      {children}
      <span className="max-w-[104px] break-words text-center text-[0.6rem] leading-tight text-muted">
        {titulo}
      </span>
    </div>
  )
}

function Arnes() {
  const [editando, setEditando] = useState(false)
  const [guardado, setGuardado] = useState<ConfigPeeps | null>(() => leerGuardado())
  const inicial = guardado ?? avatarDeSemilla('paciente-arnes')
  // Se dibuja también suelto para comprobar que el mismo objeto da el mismo
  // SVG dos veces en la misma página.
  const sueltoA = useAvatarSvg(inicial)
  const sueltoB = useAvatarSvg({ ...inicial })

  return (
    <div className="mx-auto max-w-md space-y-6 bg-surface p-4">
      <section data-zona="ejemplos" className="space-y-3">
        <h2 className="text-sm font-semibold text-ink">Ejemplos</h2>

        <div className="flex flex-wrap items-end gap-3">
          <Ejemplo titulo="sm"><AvatarPeeps nombre="Ana López" semilla="p-1" size="sm" /></Ejemplo>
          <Ejemplo titulo="md"><AvatarPeeps nombre="Ana López" semilla="p-1" size="md" /></Ejemplo>
          <Ejemplo titulo="lg"><AvatarPeeps nombre="Ana López" semilla="p-1" size="lg" /></Ejemplo>
          <Ejemplo titulo="xl"><AvatarPeeps nombre="Ana López" semilla="p-1" size="xl" /></Ejemplo>
        </div>

        <h3 className="text-xs font-semibold text-muted">Por defecto, según el identificador</h3>
        <div className="flex flex-wrap gap-3" data-zona="por-defecto">
          {['p-1', 'p-2', 'p-3', 'p-4', 'p-5', 'p-6'].map((s) => (
            <Ejemplo key={s} titulo={s}>
              <AvatarPeeps nombre={`Paciente ${s}`} semilla={s} size="lg" />
            </Ejemplo>
          ))}
        </div>

        <h3 className="text-xs font-semibold text-muted">Respaldos</h3>
        <div className="flex flex-wrap items-end gap-3">
          <Ejemplo titulo="sin avatar ni semilla → iniciales">
            <AvatarPeeps nombre="Ana López" size="lg" />
          </Ejemplo>
          <Ejemplo titulo="foto rota → avatar">
            <AvatarPeeps nombre="Ana López" semilla="p-1" fotoUrl="/no-existe.png" size="lg" />
          </Ejemplo>
          <Ejemplo titulo="personalizado">
            <AvatarPeeps nombre="Ana López" avatar={inicial} size="lg" />
          </Ejemplo>
        </div>

        {/* Dos renders del mismo valor, para comparar byte a byte. */}
        <div className="hidden">
          <span data-suelto="a">{sueltoA ?? ''}</span>
          <span data-suelto="b">{sueltoB ?? ''}</span>
        </div>

        {/*
          `break-all`: es un JSON de una sola linea, sin espacios donde partir.
          Sin esto es la PROPIA pagina del arnes la que desborda, y entonces la
          medida de «la pagina no se desplaza» deja de decir nada del editor.
        */}
        <p className="break-all text-xs text-muted" data-guardado={guardado ? 'si' : 'no'}>
          Guardado: {guardado ? JSON.stringify(guardado) : '(ninguno)'}
        </p>
      </section>

      <section data-zona="editor" className="space-y-3">
        <h2 className="text-sm font-semibold text-ink">Editor</h2>
        {editando ? (
          <Suspense fallback={<p className="text-sm text-muted">Cargando…</p>}>
            <EditorAvatar
              inicial={inicial}
              nombre="Ana López"
              onGuardar={(c) => {
                localStorage.setItem(LLAVE, JSON.stringify(c))
                setGuardado(c)
                setEditando(false)
              }}
              onCancelar={() => setEditando(false)}
            />
          </Suspense>
        ) : (
          <button
            type="button"
            onClick={() => setEditando(true)}
            className="rounded-md border border-border px-3 py-2 text-sm font-medium text-ink"
          >
            Personalizar avatar
          </button>
        )}
      </section>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Arnes />
  </StrictMode>,
)
