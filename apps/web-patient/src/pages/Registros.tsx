/**
 * Lo que el paciente apunta desde casa — diario de comidas y medidas.
 *
 * Dos pestañas dentro de una sola pantalla, no dos entradas más en la
 * barra inferior: son la misma acción («apuntar lo mío») y separarlas
 * habría dejado seis pestañas en un móvil.
 */
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ApiError,
  FRANJAS,
  borrarComida,
  getDiario,
  getMetricas,
  getModoDiario,
  getSemanaDiario,
  guardarComida,
  guardarMetrica,
  modulosDe,
  setModoDiario,
  type Diario,
  type DiaSemana,
  type Franja,
  type Metrica,
  type ModoDiario,
  type TipoMetrica,
} from '../lib/api'
import { entrar, initKeycloak } from '../lib/keycloak'
import ApuntarTab from '../components/ingesta/ApuntarTab'
import { PanelBienestar } from '../components/PanelBienestar'
import { NavBar } from '../components/NavBar'
import { usePerfil } from '../hooks/usePerfil'

/**
 * Las pestañas de «Mis registros».
 *
 * «Cuerpo» desapareció en la R58 y «Peso y más» pasó a llamarse «Métricas»,
 * porque el peso ya no se registra aquí: vive en la tarjeta «Tu peso» de
 * Inicio, que es donde el paciente lo mira.
 *
 * «Qué comí» puede estar apagada por el profesional, así que la lista se
 * filtra en cada render en vez de ser una constante.
 */
const PESTANAS = [
  { clave: 'bienestar', etiqueta: 'Cómo estoy' },
  { clave: 'diario', etiqueta: 'Qué comí' },
  { clave: 'medidas', etiqueta: 'Métricas' },
] as const

type Pestana = (typeof PESTANAS)[number]['clave']

/**
 * Lo que se apunta desde «Métricas».
 *
 * El peso salió de aquí en la R58 —se apunta desde Inicio— pero el tipo
 * `peso` sigue existiendo en la API y en la base: lo apuntado antes se
 * conserva, el profesional lo sigue viendo y las alertas de peso siguen
 * evaluándose. Lo que cambió es por dónde entra, no si entra.
 */
const METRICAS: { clave: TipoMetrica; etiqueta: string; unidad: string }[] = [
  { clave: 'presion_arterial', etiqueta: 'Presión', unidad: 'mmHg' },
  { clave: 'glucosa', etiqueta: 'Glucosa', unidad: 'mg/dL' },
  // R58, ola 2. Ver `PanelMetricas` para por qué cada una pide lo suyo en
  // vez de compartir la casilla de número.
  { clave: 'ejercicio', etiqueta: 'Ejercicio', unidad: 'min' },
  { clave: 'sueno', etiqueta: 'Sueño', unidad: '/10' },
]

/** Duraciones típicas de una sesión, para no teclear en el celular. */
const MINUTOS_SUGERIDOS = [15, 20, 30, 45, 60, 90]

function hoyLocal(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function control(extra = ''): string {
  return `w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-muted focus:border-primary ${extra}`
}

/* ------------------------------------------------------------------ */
/* Diario                                                              */
/* ------------------------------------------------------------------ */

function BarraSemana({ dias }: { dias: DiaSemana[] }) {
  const max = Math.max(...dias.map((d) => d.kcal), 1)
  return (
    <div className="flex items-end gap-1.5" aria-hidden="true">
      {dias.map((d) => (
        <div key={d.fecha} className="flex flex-1 flex-col items-center gap-1">
          <div
            className="w-full rounded-sm"
            style={{
              height: `${Math.max((d.kcal / max) * 44, d.kcal > 0 ? 4 : 2)}px`,
              backgroundColor: d.kcal > 0 ? 'var(--primary)' : 'var(--border)',
            }}
          />
          <span className="text-[10px] text-muted">
            {new Date(`${d.fecha}T12:00:00`).toLocaleDateString('es-CR', { weekday: 'narrow' })}
          </span>
        </div>
      ))}
    </div>
  )
}

function PanelDiario({ panelMacros }: { panelMacros: boolean }) {
  const [fecha, setFecha] = useState(hoyLocal())
  const [diario, setDiario] = useState<Diario | null>(null)
  const [semana, setSemana] = useState<DiaSemana[]>([])
  const [modo, setModo] = useState<ModoDiario>('simple')
  const [editando, setEditando] = useState<Franja | null>(null)
  const [texto, setTexto] = useState('')
  const [kcal, setKcal] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const cargar = useCallback(async (f: string) => {
    const [d, s] = await Promise.all([getDiario(f), getSemanaDiario(7)])
    setDiario(d)
    setSemana(s)
  }, [])

  useEffect(() => {
    cargar(fecha).catch((e) =>
      setError(e instanceof ApiError ? e.message : 'No hemos podido cargar tu diario'),
    )
  }, [fecha, cargar])

  useEffect(() => {
    getModoDiario()
      .then((r) => setModo(r.modoDiario))
      .catch(() => {
        /* sin respuesta se queda en simple, que es lo que menos estorba */
      })
  }, [])

  async function cambiarModo(nuevo: ModoDiario) {
    setModo(nuevo)
    setEditando(null)
    // Al volver de «Detallado» hay que releer el día: esa pantalla tiene
    // su propio estado y lo que se apuntó allí no pasó por el `diario`
    // de aquí. Sin esto, el modo Rápido enseña el día como estaba antes
    // de añadir nada — y el trigger de la base ya había reescrito la
    // descripción de la comida con los alimentos.
    if (nuevo === 'simple') {
      cargar(fecha).catch(() => {
        /* el error ya se enseña por el camino normal de carga */
      })
    }
    try {
      await setModoDiario(nuevo)
    } catch {
      /* la preferencia no es crítica: si no se guarda, se pierde el
         cambio, pero nada de lo apuntado se ve afectado */
    }
  }

  function abrir(franja: Franja) {
    const ya = diario?.registros.find((r) => r.tipoComida === franja)
    setTexto(ya?.descripcion ?? '')
    setKcal(ya?.kcal !== null && ya?.kcal !== undefined ? String(ya.kcal) : '')
    setEditando(franja)
    setError(null)
  }

  async function guardar() {
    if (!editando || texto.trim() === '' || ocupado) return
    setOcupado(true)
    setError(null)
    try {
      await guardarComida({
        tipoComida: editando,
        descripcion: texto.trim(),
        fecha,
        kcal: kcal.trim() === '' ? null : Number(kcal),
      })
      setEditando(null)
      await cargar(fecha)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo guardar')
    } finally {
      setOcupado(false)
    }
  }

  async function borrar(id: string) {
    setOcupado(true)
    try {
      await borrarComida(id)
      setEditando(null)
      await cargar(fecha)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo borrar')
    } finally {
      setOcupado(false)
    }
  }

  if (!diario) return <div className="h-64 animate-pulse rounded-lg bg-surface-2" />

  const objetivo = diario.objetivo?.kcal ?? null
  const pct = objetivo ? Math.min((diario.totales.kcal / objetivo) * 100, 100) : 0

  return (
    <div className="space-y-4">
      {/* El modo lo elige el paciente, no la clínica. Hay quien no va a
          apuntar alimento por alimento nunca, y forzarlo consigue que
          deje de apuntar del todo.

          Va arriba y fuera de la rama porque en R52 las dos vistas ya no
          comparten nada: «Detallado» es una pantalla entera con su
          propio navegador de días. */}
      <div className="flex gap-1.5" role="group" aria-label="Modo del diario">
        {(
          [
            { clave: 'simple', etiqueta: 'Rápido', pie: 'Una frase por comida' },
            { clave: 'detallado', etiqueta: 'Detallado', pie: 'Alimento por alimento' },
          ] as const
        ).map((m) => (
          <button
            key={m.clave}
            type="button"
            onClick={() => void cambiarModo(m.clave)}
            aria-pressed={modo === m.clave}
            className={`flex-1 rounded-md border px-2 py-2 text-center ${
              modo === m.clave
                ? 'border-primary bg-primary-tint text-primary'
                : 'border-border text-muted'
            }`}
          >
            <span className="block text-xs font-semibold">{m.etiqueta}</span>
            <span className="block text-[0.65rem] leading-tight">{m.pie}</span>
          </button>
        ))}
      </div>

      {modo === 'detallado' ? (
        <ApuntarTab panelMacros={panelMacros} />
      ) : (
        <>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="fecha" className="text-sm font-medium text-ink">
          Día
        </label>
        <input
          id="fecha"
          type="date"
          value={fecha}
          max={hoyLocal()}
          onChange={(e) => setFecha(e.target.value)}
          className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm text-ink"
        />
      </div>

      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <p className="text-3xl font-bold text-ink">
          {diario.totales.kcal}
          <span className="ml-1 text-base font-normal text-muted">
            {objetivo ? `de ${objetivo} kcal` : 'kcal'}
          </span>
        </p>

        {objetivo !== null && (
          <div className="mt-2 h-2 overflow-hidden rounded-pill bg-surface-2">
            <div className="h-full rounded-pill bg-primary" style={{ width: `${pct}%` }} />
          </div>
        )}

        {/* Un total al que le faltan tres comidas no es un total, y
            callarlo hace que parezca que se ha comido de menos. */}
        {diario.totales.sinEstimar > 0 && (
          <p className="mt-2 text-xs text-muted">
            {diario.totales.sinEstimar === 1
              ? 'Una comida sin calorías apuntadas: no cuenta en el total.'
              : `${diario.totales.sinEstimar} comidas sin calorías apuntadas: no cuentan en el total.`}
          </p>
        )}

        {semana.length > 1 && (
          <div className="mt-4 border-t border-border pt-3">
            <p className="mb-2 text-xs text-muted">Últimos 7 días</p>
            <BarraSemana dias={semana} />
          </div>
        )}
      </section>

      <ul className="space-y-2">
        {FRANJAS.map((f) => {
          const r = diario.registros.find((x) => x.tipoComida === f.clave)
          const abierta = editando === f.clave
          return (
            <li key={f.clave} className="rounded-lg border border-border bg-surface shadow-sm">
              <button
                type="button"
                onClick={() => (abierta ? setEditando(null) : abrir(f.clave))}
                className="flex w-full items-start justify-between gap-3 p-4 text-left"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink">{f.etiqueta}</p>
                  <p className={`mt-0.5 text-sm ${r ? 'text-ink' : 'text-muted'}`}>
                    {r ? r.descripcion : 'Sin apuntar'}
                  </p>
                </div>
                {r?.kcal !== null && r?.kcal !== undefined && (
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-primary">
                    {r.kcal} kcal
                  </span>
                )}
              </button>

              {abierta && (
                <div className="space-y-2 border-t border-border p-4">
                  <label htmlFor={`d-${f.clave}`} className="block text-xs text-muted">
                    ¿Qué comiste?
                  </label>
                  <textarea
                    id={`d-${f.clave}`}
                    rows={2}
                    maxLength={1000}
                    value={texto}
                    onChange={(e) => setTexto(e.target.value)}
                    placeholder="Arroz con pollo y ensalada"
                    className={control('resize-none')}
                  />
                  <label htmlFor={`k-${f.clave}`} className="block text-xs text-muted">
                    Calorías, si las sabes
                  </label>
                  <input
                    id={`k-${f.clave}`}
                    type="number"
                    min={0}
                    max={9999}
                    value={kcal}
                    onChange={(e) => setKcal(e.target.value)}
                    placeholder="Opcional"
                    className={control()}
                  />
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void guardar()}
                      disabled={ocupado || texto.trim() === ''}
                      className="flex-1 rounded-md bg-primary py-2.5 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
                    >
                      Guardar
                    </button>
                    {r && (
                      <button
                        type="button"
                        onClick={() => void borrar(r.id)}
                        disabled={ocupado}
                        className="rounded-md border border-border px-4 text-sm font-medium text-muted hover:text-ink"
                      >
                        Borrar
                      </button>
                    )}
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {error && (
        <p role="alert" className="text-center text-sm" style={{ color: 'var(--status-critical)' }}>
          {error}
        </p>
      )}
        </>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Métricas                                                            */
/* ------------------------------------------------------------------ */

function PanelMetricas() {
  const [tipo, setTipo] = useState<TipoMetrica>('presion_arterial')
  const [lecturas, setLecturas] = useState<Metrica[]>([])
  const [valor, setValor] = useState('')
  const [sis, setSis] = useState('')
  const [dia, setDia] = useState('')
  const [nota, setNota] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const cargar = useCallback(async (t: TipoMetrica) => {
    setLecturas(await getMetricas(t, 30))
  }, [])

  useEffect(() => {
    cargar(tipo).catch(() => {})
  }, [tipo, cargar])

  const esPresion = tipo === 'presion_arterial'
  const esEjercicio = tipo === 'ejercicio'
  const esSueno = tipo === 'sueno'

  async function guardar() {
    if (ocupado) return
    setOcupado(true)
    setError(null)
    try {
      await guardarMetrica({
        tipo,
        ...(esPresion
          ? { sistolica: Number(sis), diastolica: Number(dia) }
          : { valor: Number(valor) }),
        // El sueño se ancla al día: se manda la fecha y el servidor la pone
        // al mediodía. Así calificar dos veces el mismo día corrige en vez
        // de duplicar. El ejercicio NO la manda: cada sesión va con su hora.
        ...(esSueno ? { fecha: hoyLocal() } : {}),
        ...(nota.trim() !== '' ? { nota: nota.trim() } : {}),
      })
      setValor('')
      setSis('')
      setDia('')
      setNota('')
      await cargar(tipo)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo guardar')
    } finally {
      setOcupado(false)
    }
  }

  const completo = esPresion ? sis.trim() !== '' && dia.trim() !== '' : valor.trim() !== ''
  const unidad = METRICAS.find((m) => m.clave === tipo)?.unidad ?? ''

  return (
    <div className="space-y-4">
      <div className="flex gap-1.5">
        {METRICAS.map((m) => (
          <button
            key={m.clave}
            type="button"
            onClick={() => setTipo(m.clave)}
            aria-pressed={tipo === m.clave}
            className={`flex-1 rounded-md border px-2 py-2 text-sm font-medium ${
              tipo === m.clave
                ? 'border-primary bg-primary-tint text-primary'
                : 'border-border bg-surface text-ink'
            }`}
          >
            {m.etiqueta}
          </button>
        ))}
      </div>

      <section className="space-y-3 rounded-lg border border-border bg-surface p-4 shadow-sm">
        {esPresion ? (
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label htmlFor="sis" className="mb-1 block text-xs text-muted">
                Sistólica
              </label>
              <input
                id="sis"
                type="number"
                inputMode="numeric"
                value={sis}
                onChange={(e) => setSis(e.target.value)}
                placeholder="120"
                className={control()}
              />
            </div>
            <span className="pb-2 text-lg text-muted">/</span>
            <div className="flex-1">
              <label htmlFor="dia" className="mb-1 block text-xs text-muted">
                Diastólica
              </label>
              <input
                id="dia"
                type="number"
                inputMode="numeric"
                value={dia}
                onChange={(e) => setDia(e.target.value)}
                placeholder="80"
                className={control()}
              />
            </div>
          </div>
        ) : esEjercicio ? (
          /*
            Ejercicio — R58. Cada registro es UNA sesión y lo que se pide son
            los minutos que duró.

            Los botones van primero porque son el camino normal: en un
            celular, elegir «30» es un toque y teclearlo son tres. La casilla
            se queda para lo que no cae en la lista, que también pasa.
          */
          <div>
            <span className="mb-1 block text-xs text-muted">
              ¿Cuánto duró la sesión? En minutos
            </span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Duración en minutos">
              {MINUTOS_SUGERIDOS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setValor(String(m))}
                  aria-pressed={valor === String(m)}
                  className={`min-w-[3.25rem] rounded-md border px-3 py-2 text-sm font-medium ${
                    valor === String(m)
                      ? 'border-primary bg-primary-tint text-primary'
                      : 'border-border bg-surface text-ink'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <label htmlFor="valor" className="mt-2 mb-1 block text-xs text-muted">
              U otra cantidad
            </label>
            <input
              id="valor"
              type="number"
              inputMode="numeric"
              step="1"
              min="1"
              max="1440"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              placeholder="minutos"
              className={control()}
            />
            <p className="mt-1 text-xs text-muted">
              Apunta una sesión cada vez. Si hoy entrenaste dos veces, apunta las dos.
            </p>
          </div>
        ) : esSueno ? (
          /*
            Sueño — R58. Una calificación del 1 al 10 de la noche.

            Diez botones y no un deslizador: en un celular, un deslizador de
            diez pasos obliga a acertar con el pulgar y a confiar en lo que
            marca; diez botones se tocan y el elegido se ve. Además queda
            accesible sin arrastrar.
          */
          <div>
            <span className="mb-1 block text-xs text-muted">
              ¿Cómo dormiste anoche? Del 1 (muy mal) al 10 (muy bien)
            </span>
            <div
              className="grid grid-cols-5 gap-1.5"
              role="group"
              aria-label="Calidad del sueño, del 1 al 10"
            >
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setValor(String(n))}
                  aria-pressed={valor === String(n)}
                  className={`rounded-md border py-2.5 text-sm font-semibold ${
                    valor === String(n)
                      ? 'border-primary bg-primary text-white'
                      : 'border-border bg-surface text-ink'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted">
              Una calificación por día. Si vuelves a calificar hoy, se corrige la anterior.
            </p>
          </div>
        ) : (
          <div>
            <label htmlFor="valor" className="mb-1 block text-xs text-muted">
              Valor en {unidad}
            </label>
            <input
              id="valor"
              type="number"
              inputMode="decimal"
              step="0.1"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              className={control()}
            />
          </div>
        )}

        <div>
          <label htmlFor="nota" className="mb-1 block text-xs text-muted">
            Nota, si quieres
          </label>
          <input
            id="nota"
            type="text"
            maxLength={500}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="En ayunas, después de caminar…"
            className={control()}
          />
        </div>

        <button
          type="button"
          onClick={() => void guardar()}
          disabled={ocupado || !completo}
          className="w-full rounded-md bg-primary py-2.5 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
        >
          {ocupado ? 'Guardando…' : 'Apuntar'}
        </button>

        {error && (
          <p role="alert" className="text-sm" style={{ color: 'var(--status-critical)' }}>
            {error}
          </p>
        )}
      </section>

      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="mb-2 text-sm font-semibold text-ink">Lo que has apuntado</h2>
        {lecturas.length === 0 ? (
          <p className="text-sm text-muted">Todavía nada. Lo que apuntes aparecerá aquí.</p>
        ) : (
          <ul>
            {lecturas.map((l) => (
              <li
                key={l.id}
                className="flex items-baseline justify-between gap-2 border-b border-border py-2 last:border-0"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold tabular-nums text-ink">
                    {l.tipo === 'presion_arterial'
                      ? `${l.sistolica}/${l.diastolica}`
                      : l.valor}{' '}
                    <span className="text-xs font-normal text-muted">{l.unidad}</span>
                  </p>
                  {l.nota && <p className="truncate text-xs text-muted">{l.nota}</p>}
                </div>
                <span className="shrink-0 text-xs text-muted">
                  {new Date(l.medidoEn).toLocaleDateString('es-CR', {
                    day: 'numeric',
                    month: 'short',
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}

      </section>
    </div>
  )
}

/* ------------------------------------------------------------------ */

export function Registros() {
  const navegar = useNavigate()
  const [pestana, setPestana] = useState<Pestana>('bienestar')
  const [listo, setListo] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Los interruptores del profesional (R58). `usePerfil` ya los trae y ya
  // está montado en la barra de navegación: no hay petición extra.
  const { perfil } = usePerfil()
  const modulos = modulosDe(perfil)

  const pestanas = PESTANAS.filter((p) => p.clave !== 'diario' || modulos.diario)

  /*
   * Si el diario se apaga mientras está abierto, la pestaña activa dejaría
   * de existir y la pantalla se quedaría en blanco bajo una fila de botones.
   * Se vuelve a «Cómo estoy», que existe siempre.
   */
  useEffect(() => {
    if (pestana === 'diario' && !modulos.diario) setPestana('bienestar')
  }, [pestana, modulos.diario])

  useEffect(() => {
    let vivo = true
    async function arrancar() {
      try {
        if (!(await initKeycloak())) {
          entrar(`${window.location.origin}/registros`)
          return
        }
        if (vivo) setListo(true)
      } catch (e) {
        if (!vivo) return
        if (e instanceof ApiError && e.codigo === 'sin_vincular') {
          navegar('/activar', { replace: true })
          return
        }
        setError('No hemos podido abrir tus registros')
      }
    }
    void arrancar()
    return () => {
      vivo = false
    }
  }, [navegar])

  return (
    <main className="min-h-screen bg-background pb-nav">
      <header className="bg-primary px-4 pb-8 pt-10 text-white">
        <h1 className="text-xl font-bold">Mis registros</h1>
        <p className="mt-1 text-sm opacity-90">
          Lo que apuntes aquí lo verá tu nutricionista en la próxima consulta.
        </p>
      </header>

      <div className="-mt-4 px-4">
        {/* Pestañas y no entradas más en la barra inferior: son la misma
            acción («apuntar lo mío»). El bienestar va primero porque es lo
            que se contesta a diario; el resto se rellena cuando toca. */}
        <div className="mb-4 flex overflow-hidden rounded-md border border-border bg-surface">
          {pestanas.map((p) => (
            <button
              key={p.clave}
              type="button"
              onClick={() => setPestana(p.clave)}
              aria-pressed={pestana === p.clave}
              className={`flex-1 px-1 py-2.5 text-xs font-medium ${
                pestana === p.clave ? 'bg-primary text-white' : 'text-ink'
              }`}
            >
              {p.etiqueta}
            </button>
          ))}
        </div>

        {error && (
          <p role="alert" className="text-center text-sm" style={{ color: 'var(--status-critical)' }}>
            {error}
          </p>
        )}

        {listo && pestana === 'bienestar' && <PanelBienestar />}
        {listo && pestana === 'diario' && modulos.diario && (
          <PanelDiario panelMacros={modulos.panelMacros} />
        )}
        {listo && pestana === 'medidas' && <PanelMetricas />}
      </div>

      <NavBar />
    </main>
  )
}
