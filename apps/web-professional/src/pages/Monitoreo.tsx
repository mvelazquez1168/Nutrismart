/**
 * Panel de monitoreo continuo — RPM-02.
 *
 * Lo que el profesional mira entre consultas.
 *
 * El valor de esta pantalla no está en quien va bien: está en detectar,
 * sin abrir doce expedientes, a quién lleva nueve días sin apuntar nada
 * o lleva una semana reportando que se encuentra mal. Por eso ordena por
 * defecto por «días sin reportar» y no por nombre, y por eso la columna
 * ancha es esa y no el peso.
 *
 * Un nutricionista ve solo sus pacientes; un administrador, los de toda
 * la clínica. Lo resuelve el servidor.
 */
import { useCallback, useEffect, useState } from 'react'
import { ApiError, apiGet } from '../api/client'
import { AlertasPaciente } from '../components/rpm/AlertasPaciente'
import {
  ESTADO_BIENESTAR,
  PartesBienestar,
  SINTOMA,
} from '../components/rpm/PartesBienestar'

/*
 * Los catálogos de ánimo y síntomas se mudaron a `components/rpm/
 * PartesBienestar.tsx` — R59.
 *
 * Hacen falta también en la ficha del paciente, y una página no es sitio
 * del que importar. Se exportan desde el componente que los usa.
 */

interface Lectura {
  valor: number | null
  medidoEn: string
}

interface FilaRpm {
  id: string
  nombre: string
  fotoUrl: string | null
  ultimoPeso: Lectura | null
  ultimaGlucosa: Lectura | null
  ultimaPresion: { sistolica: number; diastolica: number; medidoEn: string } | null
  ultimoBienestar: { estado: number; fecha: string } | null
  diasSinBienestar: number | null
  diasSinDiario: number | null
  sparklinePeso: { fecha: string; valor: number }[]
  alertasAbiertas: number
}

interface Detalle {
  paciente: { id: string; nombre: string }
  meses: number
  /**
   * Los interruptores de la app del paciente — R59.
   *
   * Hacen falta para distinguir «no se ha pesado» de «no tiene dónde
   * pesarse». Ver la nota de la tarjeta «Peso en casa».
   */
  modulos: { panelMacros: boolean; diario: boolean; pesoInicio: boolean }
  metricas: {
    tipo: string
    valor: number | null
    sistolica: number | null
    diastolica: number | null
    unidad: string
    medidoEn: string
  }[]
  bienestar: {
    fecha: string
    estado: number
    sintomas: string[]
    nota: string | null
    /** Cuándo quedó como quedó el parte de ese día. */
    actualizadoEn: string
  }[]
  sintomasFrecuentes: { sintoma: string; veces: number }[]
  medidas: { fecha: string; cinturaCm: number | null; caderaCm: number | null }[]
  diario: { fecha: string; kcal: number | null; comidas: number; comidasConKcal: number }[]
  /** Lo que el paciente apuntó en «Qué comí», con sus alimentos — R48. */
  comidas: {
    id: string
    fecha: string
    tipoComida: string
    descripcion: string
    kcal: number | null
    proteinaG: number | null
    choG: number | null
    grasaG: number | null
    items: { nombre: string; cantidadG: number | null; kcal: number | null }[]
  }[]
}

/** Las seis franjas, como las escribe la app del paciente. */
const TIPO_COMIDA: Record<string, string> = {
  desayuno: 'Desayuno',
  media_manana: 'Media mañana',
  almuerzo: 'Almuerzo',
  merienda: 'Merienda',
  cena: 'Cena',
  extra: 'Otro',
}


/**
 * Minigráfica de peso.
 *
 * Sin ejes ni etiquetas a propósito: aquí no se lee un valor, se lee una
 * dirección. El número exacto está al lado.
 */
function Sparkline({ puntos }: { puntos: { fecha: string; valor: number }[] }) {
  if (puntos.length < 2) {
    return <span className="text-xs text-muted">—</span>
  }
  const W = 80
  const H = 24
  const P = 2
  const vs = puntos.map((p) => p.valor)
  const min = Math.min(...vs)
  const max = Math.max(...vs)
  const rango = max - min || 1
  const d = puntos
    .map((p, i) => {
      const x = P + (i / (puntos.length - 1)) * (W - P * 2)
      const y = P + (1 - (p.valor - min) / rango) * (H - P * 2)
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-6 w-20" role="img" aria-label="Evolución del peso">
      <polyline
        points={d}
        fill="none"
        stroke="var(--primary)"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * «Hace N días» o «nunca».
 *
 * Son cosas distintas y la pantalla las distingue: alguien que nunca ha
 * reportado necesita que le enseñen la aplicación; alguien que reportaba
 * y dejó de hacerlo hace nueve días necesita una llamada.
 */
function Silencio({ dias }: { dias: number | null }) {
  if (dias === null) {
    return <span className="text-xs text-muted">Nunca</span>
  }
  if (dias === 0) return <span className="text-xs text-muted">Hoy</span>
  const token = dias >= 7 ? '--status-alert' : '--muted'
  return (
    <span className="text-xs font-medium tabular-nums" style={{ color: `var(${token})` }}>
      Hace {dias} {dias === 1 ? 'día' : 'días'}
    </span>
  )
}

function Iniciales({ nombre, fotoUrl }: { nombre: string; fotoUrl: string | null }) {
  const p = nombre.trim().split(/\s+/).filter(Boolean)
  const ini =
    p.length === 0
      ? '?'
      : p.length === 1
        ? (p[0] ?? '').slice(0, 2).toUpperCase()
        : ((p[0]?.[0] ?? '') + (p[1]?.[0] ?? '')).toUpperCase()

  if (fotoUrl) {
    return (
      <img
        src={fotoUrl}
        alt=""
        className="h-8 w-8 shrink-0 rounded-pill border border-border object-cover"
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-pill bg-primary text-xs font-semibold text-white"
    >
      {ini}
    </span>
  )
}

/* ------------------------------------------------------------------ */
/* Detalle                                                             */
/* ------------------------------------------------------------------ */

function PanelDetalle({ id, onCerrar }: { id: string; onCerrar: () => void }) {
  const [datos, setDatos] = useState<Detalle | null>(null)
  const [meses, setMeses] = useState(3)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    setDatos(null)
    apiGet<Detalle>(`/api/rpm/pacientes/${id}?meses=${meses}`, ctrl.signal)
      .then((d) => {
        if (!ctrl.signal.aborted) setDatos(d)
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) {
          setError(e instanceof ApiError ? e.message : 'No se pudo cargar el seguimiento')
        }
      })
    return () => ctrl.abort()
  }, [id, meses])

  if (error) {
    return (
      <p role="alert" className="text-sm" style={{ color: 'var(--status-critical)' }}>
        {error}
      </p>
    )
  }
  if (!datos) return <div className="h-64 animate-pulse rounded-lg bg-surface-2" />

  const pesos = datos.metricas.filter((m) => m.tipo === 'peso' && m.valor !== null)
  /*
   * **Presión y glucosa llegaban y se tiraban** — R48.
   *
   * El endpoint devuelve `metricas` con los cuatro tipos desde siempre, pero
   * esta pantalla solo filtraba `peso`: lo que el paciente apuntaba de su
   * presión o su glucosa viajaba hasta el navegador y no se pintaba en ningún
   * sitio. No había que tocar la API, había que enseñarlo.
   */
  const glucosas = datos.metricas.filter((m) => m.tipo === 'glucosa' && m.valor !== null)
  const presiones = datos.metricas.filter(
    (m) => m.tipo === 'presion_arterial' && m.sistolica !== null && m.diastolica !== null,
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onCerrar}
          className="text-sm font-medium text-primary hover:underline"
        >
          ← Todos los pacientes
        </button>
        <div className="flex gap-1.5">
          {[1, 3, 6, 12].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMeses(m)}
              aria-pressed={meses === m}
              className={`rounded-md border px-3 py-1 text-xs font-medium ${
                meses === m ? 'border-primary bg-primary-tint text-primary' : 'border-border text-muted'
              }`}
            >
              {m} {m === 1 ? 'mes' : 'meses'}
            </button>
          ))}
        </div>
      </div>

      <h2 className="text-lg font-semibold text-ink">{datos.paciente.nombre}</h2>

      <AlertasPaciente pacienteId={id} />

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-lg border border-border bg-surface p-5 shadow-sm">
          <h3 className="mb-1 font-semibold text-ink">Cómo dice que se encuentra</h3>
          {/* El aviso importa: esto es lo que el paciente reporta, no un
              diagnóstico. Leerlo como si fuera exploración clínica es el
              error que esta pantalla podría inducir. */}
          <p className="mb-3 text-xs text-muted">
            Es lo que reporta el paciente desde su aplicación.
          </p>

          {datos.bienestar.length === 0 ? (
            <p className="text-sm text-muted">No ha reportado nada en este periodo.</p>
          ) : (
            <>
              <div className="mb-3 flex items-end gap-0.5">
                {datos.bienestar.slice(-30).map((b) => {
                  const e = ESTADO_BIENESTAR[b.estado]!
                  return (
                    <span
                      key={b.fecha}
                      title={`${b.fecha} · ${e.texto}`}
                      className="h-8 flex-1 rounded-sm"
                      style={{
                        backgroundColor: `var(${e.token})`,
                        opacity: 0.35 + b.estado * 0.13,
                      }}
                    />
                  )
                })}
              </div>

              {datos.sintomasFrecuentes.length > 0 && (
                <>
                  <p className="mb-1 text-xs text-muted">Lo que más ha reportado:</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {datos.sintomasFrecuentes.slice(0, 6).map((s) => (
                      <li
                        key={s.sintoma}
                        className="rounded-pill border border-border px-2.5 py-1 text-xs text-ink"
                      >
                        {SINTOMA[s.sintoma] ?? s.sintoma}{' '}
                        <span className="font-semibold tabular-nums">{s.veces}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              {/*
                Y lo que DIJO, parte por parte — R59.

                La barra de arriba resume treinta días en treinta rayas y
                los síntomas frecuentes los cuentan; ninguna de las dos
                cosas enseña la nota que el paciente escribió, que es la
                única que viene con sus palabras. Se guardaba desde la
                migración 029 y no se pintaba en ninguna parte.
              */}
              <div className="mt-4 border-t border-border pt-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
                  Lo que ha apuntado
                </p>
                <PartesBienestar partes={datos.bienestar} />
              </div>
            </>
          )}
        </section>

        {/*
          «Peso en casa» solo cuando el paciente TIENE dónde pesarse — R59.

          El peso salió de «Apuntar» en la ola 1 (`c5ea730`) y hoy se captura
          en un único sitio: la tarjeta «Tu peso» de Inicio, que el
          profesional enciende o apaga por paciente (`mostrar_peso_inicio`,
          migración 068). Con el módulo apagado, esta tarjeta decía «sin
          registros» para siempre, sin forma de distinguir «no se ha pesado»
          —que se recuerda en consulta— de «no tiene dónde pesarse» —que se
          arregla encendiendo el módulo—.

          Se enseña si el módulo está encendido O si hay registros en el
          periodo: los datos viejos de un paciente al que luego se le apagó
          el módulo son datos reales y esconderlos sería perderlos de vista.
        */}
        {(datos.modulos.pesoInicio || pesos.length > 0) && (
        <section className="rounded-lg border border-border bg-surface p-5 shadow-sm">
          <h3 className="mb-1 font-semibold text-ink">Peso en casa</h3>
          <p className="mb-3 text-xs text-muted">
            Báscula del paciente. No sustituye a la medición de consulta.
          </p>
          {pesos.length === 0 ? (
            <p className="text-sm text-muted">Sin registros en este periodo.</p>
          ) : (
            <>
              <Sparkline
                puntos={pesos.map((m) => ({ fecha: m.medidoEn, valor: m.valor as number }))}
              />
              <p className="mt-2 text-sm text-ink">
                Último: <strong className="tabular-nums">{pesos[pesos.length - 1]!.valor} kg</strong>
                <span className="ml-2 text-xs text-muted">
                  {new Date(pesos[pesos.length - 1]!.medidoEn).toLocaleDateString('es-CR')}
                </span>
              </p>
            </>
          )}
        </section>
        )}

        {/* Presión arterial — R48. Las dos cifras juntas y en ese orden:
            separadas dejan de ser una presión. */}
        <section className="rounded-lg border border-border bg-surface p-5 shadow-sm">
          <h3 className="mb-1 font-semibold text-ink">Presión arterial en casa</h3>
          <p className="mb-3 text-xs text-muted">
            Tomada por el paciente con su aparato. No sustituye a la medición de consulta.
          </p>
          {presiones.length === 0 ? (
            <p className="text-sm text-muted">Sin registros en este periodo.</p>
          ) : (
            <>
              <p className="text-sm text-ink">
                Última:{' '}
                <strong className="tabular-nums">
                  {presiones[presiones.length - 1]!.sistolica}/
                  {presiones[presiones.length - 1]!.diastolica} mmHg
                </strong>
                <span className="ml-2 text-xs text-muted">
                  {new Date(presiones[presiones.length - 1]!.medidoEn).toLocaleDateString('es-CR')}
                </span>
              </p>
              <ul className="mt-2 divide-y divide-border text-sm">
                {presiones.slice(-6).reverse().map((m) => (
                  <li key={m.medidoEn} className="flex justify-between gap-2 py-1.5">
                    <span className="text-muted">
                      {new Date(m.medidoEn).toLocaleDateString('es-CR', {
                        day: 'numeric',
                        month: 'short',
                      })}
                    </span>
                    <span className="tabular-nums text-ink">
                      {m.sistolica}/{m.diastolica} mmHg
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        {/* Glucosa — R48. */}
        <section className="rounded-lg border border-border bg-surface p-5 shadow-sm">
          <h3 className="mb-1 font-semibold text-ink">Glucosa en casa</h3>
          <p className="mb-3 text-xs text-muted">
            Medidor del paciente. No sustituye a un laboratorio.
          </p>
          {glucosas.length === 0 ? (
            <p className="text-sm text-muted">Sin registros en este periodo.</p>
          ) : (
            <>
              <Sparkline
                puntos={glucosas.map((m) => ({ fecha: m.medidoEn, valor: m.valor as number }))}
              />
              <p className="mt-2 text-sm text-ink">
                Última:{' '}
                <strong className="tabular-nums">
                  {glucosas[glucosas.length - 1]!.valor} {glucosas[glucosas.length - 1]!.unidad}
                </strong>
                <span className="ml-2 text-xs text-muted">
                  {new Date(glucosas[glucosas.length - 1]!.medidoEn).toLocaleDateString('es-CR')}
                </span>
              </p>
            </>
          )}
        </section>

        {/*
          «Medidas que se toma en casa» solo si HAY medidas — R59.

          El paciente ya no puede tomarlas: la pantalla «Cuerpo» de su
          aplicación desapareció en la ola 1 (`c5ea730`) y hoy no hay ningún
          sitio desde el que apuntarlas. La tarjeta decía «sin medidas en
          este periodo» a todo el mundo, para siempre, prometiendo unos
          datos que nadie puede capturar.

          No se borra, se condiciona. `registro_medida_corporal` sigue en la
          base (migración 030) con lo que los pacientes apuntaron antes, y
          esos sí son datos reales: con ellos, la tarjeta aparece. Sin ellos,
          no ocupa sitio.

          Al no renderizarla, la rejilla —`md:grid-cols-2`, sin `col-span` ni
          `order`— recoloca sola las demás. Lo que dejaría hueco sería pintar
          la sección vacía.
        */}
        {datos.medidas.length > 0 && (
          <section className="rounded-lg border border-border bg-surface p-5 shadow-sm">
            <h3 className="mb-1 font-semibold text-ink">Medidas que se toma en casa</h3>
            {/* Lo que son: historia, no seguimiento. Sin este aviso, la
                tarjeta invita a esperar medidas nuevas que no van a llegar. */}
            <p className="mb-3 text-xs text-muted">
              Las apuntó el paciente cuando su aplicación lo permitía. Hoy ya no se capturan.
            </p>
            <ul className="divide-y divide-border text-sm">
              {datos.medidas
                .slice(-6)
                .reverse()
                .map((m) => (
                  <li key={m.fecha} className="flex justify-between gap-2 py-1.5">
                    <span className="text-muted">
                      {new Date(`${m.fecha}T12:00:00`).toLocaleDateString('es-CR', {
                        day: 'numeric',
                        month: 'short',
                      })}
                    </span>
                    <span className="tabular-nums text-ink">
                      {m.cinturaCm !== null && `cintura ${m.cinturaCm} cm`}
                      {m.cinturaCm !== null && m.caderaCm !== null && ' · '}
                      {m.caderaCm !== null && `cadera ${m.caderaCm} cm`}
                    </span>
                  </li>
                ))}
            </ul>
          </section>
        )}

        <section className="rounded-lg border border-border bg-surface p-5 shadow-sm">
          <h3 className="mb-3 font-semibold text-ink">Días que ha apuntado comidas</h3>
          {datos.diario.length === 0 ? (
            <p className="text-sm text-muted">No ha apuntado ninguna comida.</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {datos.diario.slice(-8).reverse().map((d) => (
                <li key={d.fecha} className="flex justify-between gap-2 py-1.5">
                  <span className="text-muted">
                    {new Date(`${d.fecha}T12:00:00`).toLocaleDateString('es-CR', {
                      day: 'numeric',
                      month: 'short',
                    })}
                  </span>
                  <span className="tabular-nums text-ink">
                    {d.kcal !== null ? `${Math.round(d.kcal)} kcal` : '—'}
                    {/* Si faltan calorías en alguna comida se dice: un
                        total de 400 kcal con tres comidas sin estimar no
                        es un día de 400 kcal. */}
                    {d.comidasConKcal < d.comidas && (
                      <span className="ml-1 text-xs font-normal text-muted">
                        ({d.comidas - d.comidasConKcal} sin estimar)
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/*
        Qué ha comido — R48, bloques 3 y 4 del requerimiento.

        **Son el mismo dato.** «Qué comí» de la app del paciente escribe en
        `registro_comida` (y sus alimentos en `registro_comida_item`), que es
        la misma tabla de la que salía el resumen por día de arriba. No hacían
        falta dos soluciones: faltaba el detalle, y aquí está.

        A ancho completo y fuera de la rejilla: es una lista de texto, y
        partida en media columna se lee en tiras de cuatro palabras.

        El orden es el de la app del paciente —lo más reciente primero— y las
        comidas se agrupan por día: en consulta se repasa «el jueves», no la
        comida número once.
      */}
      <section className="rounded-lg border border-border bg-surface p-5 shadow-sm">
        <h3 className="mb-1 font-semibold text-ink">Qué ha comido</h3>
        <p className="mb-3 text-xs text-muted">
          Lo que el paciente apuntó en su aplicación, tal como lo escribió. Las calorías son una
          estimación suya o de la búsqueda de alimentos, no una medición.
        </p>

        {datos.comidas.length === 0 ? (
          <p className="text-sm text-muted">No ha apuntado ninguna comida en este periodo.</p>
        ) : (
          <div className="space-y-4">
            {[...new Set(datos.comidas.map((c) => c.fecha))].map((fecha) => (
              <div key={fecha}>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">
                  {new Date(`${fecha}T12:00:00`).toLocaleDateString('es-CR', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                  })}
                </p>
                <ul className="divide-y divide-border">
                  {datos.comidas
                    .filter((c) => c.fecha === fecha)
                    .map((c) => (
                      <li key={c.id} className="py-2">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-sm font-medium text-ink">
                            {TIPO_COMIDA[c.tipoComida] ?? c.tipoComida}
                          </span>
                          <span className="text-xs tabular-nums text-muted">
                            {c.kcal !== null ? `${Math.round(c.kcal)} kcal` : 'sin estimar'}
                            {c.proteinaG !== null &&
                              ` · P ${c.proteinaG} g · C ${c.choG ?? '—'} g · G ${c.grasaG ?? '—'} g`}
                          </span>
                        </div>
                        <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">
                          {c.descripcion}
                        </p>
                        {/* Los alimentos desglosados, si los hay. Una comida
                            escrita a mano no los tiene, y no pasa nada: la
                            descripción ya dice qué comió. */}
                        {c.items.length > 0 && (
                          <ul className="mt-1 flex flex-wrap gap-1.5">
                            {c.items.map((i, n) => (
                              <li
                                key={`${c.id}-${n}`}
                                className="rounded-pill border border-border px-2 py-0.5 text-xs text-muted"
                              >
                                {i.nombre}
                                {i.cantidadG !== null && (
                                  <span className="tabular-nums"> · {i.cantidadG} g</span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                </ul>
              </div>
            ))}
            {/* El tope del servidor se dice, no se esconde: una lista
                recortada en silencio se lee como «esto es todo». */}
            {datos.comidas.length >= 60 && (
              <p className="text-xs text-muted">
                Se muestran las 60 comidas más recientes del periodo.
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Lista                                                               */
/* ------------------------------------------------------------------ */

export function Monitoreo() {
  const [filas, setFilas] = useState<FilaRpm[] | null>(null)
  const [orden, setOrden] = useState<'alertas' | 'silencio' | 'nombre' | 'bienestar'>('alertas')
  const [abierto, setAbierto] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    try {
      setFilas(await apiGet<FilaRpm[]>('/api/rpm/pacientes'))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo cargar el monitoreo')
    }
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  if (abierto) {
    return <PanelDetalle id={abierto} onCerrar={() => setAbierto(null)} />
  }

  // «Nunca ha reportado» ordena por delante de cualquier número de días:
  // es el caso que más atención necesita, no el que menos.
  const orden_silencio = (f: FilaRpm) =>
    f.diasSinBienestar === null ? Number.MAX_SAFE_INTEGER : f.diasSinBienestar

  const ordenadas = [...(filas ?? [])].sort((a, b) => {
    if (orden === 'nombre') return a.nombre.localeCompare(b.nombre)
    if (orden === 'alertas') return b.alertasAbiertas - a.alertasAbiertas
    if (orden === 'bienestar') {
      return (a.ultimoBienestar?.estado ?? 99) - (b.ultimoBienestar?.estado ?? 99)
    }
    return orden_silencio(b) - orden_silencio(a)
  })

  const conAlertas = (filas ?? []).reduce((t, f) => t + f.alertasAbiertas, 0)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-ink">Monitoreo</h1>
          <p className="text-sm text-muted">
            Lo que tus pacientes reportan entre consultas.
            {conAlertas > 0 && (
              <>
                {' · '}
                <span className="font-medium" style={{ color: 'var(--status-alert)' }}>
                  {conAlertas} {conAlertas === 1 ? 'alerta abierta' : 'alertas abiertas'}
                </span>
              </>
            )}
          </p>
        </div>
        <select
          value={orden}
          onChange={(e) => setOrden(e.target.value as typeof orden)}
          aria-label="Ordenar por"
          className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm text-ink"
        >
          <option value="alertas">Los que tienen alertas abiertas</option>
          <option value="silencio">Los que llevan más sin reportar</option>
          <option value="bienestar">Los que peor se encuentran</option>
          <option value="nombre">Por nombre</option>
        </select>
      </div>

      {error && (
        <p role="alert" className="text-sm" style={{ color: 'var(--status-critical)' }}>
          {error}
        </p>
      )}

      {filas === null ? (
        <div className="h-48 animate-pulse rounded-lg bg-surface-2" />
      ) : filas.length === 0 ? (
        <p className="rounded-lg border border-border bg-surface p-8 text-center text-sm text-muted shadow-sm">
          No tienes pacientes activos asignados.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted">
                <th className="px-4 py-2 font-medium">Paciente</th>
                <th className="px-4 py-2 font-medium">Alertas</th>
                <th className="px-4 py-2 font-medium">Cómo se encuentra</th>
                <th className="px-4 py-2 font-medium">Sin reportar</th>
                <th className="px-4 py-2 font-medium">Sin apuntar comidas</th>
                <th className="px-4 py-2 font-medium">Peso</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {ordenadas.map((f) => {
                const e = f.ultimoBienestar ? ESTADO_BIENESTAR[f.ultimoBienestar.estado] : null
                return (
                  <tr
                    key={f.id}
                    onClick={() => setAbierto(f.id)}
                    className="cursor-pointer hover:bg-surface-2"
                  >
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <Iniciales nombre={f.nombre} fotoUrl={f.fotoUrl} />
                        <span className="font-medium text-ink">{f.nombre}</span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      {/* Sin alertas no se pinta un cero: una columna
                          llena de ceros esconde los pocos que no lo son. */}
                      {f.alertasAbiertas > 0 ? (
                        <span
                          className="rounded-pill px-2 py-0.5 text-xs font-semibold"
                          style={{
                            color: 'var(--status-alert)',
                            backgroundColor:
                              'color-mix(in srgb, var(--status-alert) 16%, transparent)',
                          }}
                        >
                          {f.alertasAbiertas}
                        </span>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {e ? (
                        <span
                          className="rounded-pill px-2 py-0.5 text-xs font-medium"
                          style={{
                            color: `var(${e.token})`,
                            backgroundColor: `color-mix(in srgb, var(${e.token}) 14%, transparent)`,
                          }}
                        >
                          {e.texto}
                        </span>
                      ) : (
                        <span className="text-xs text-muted">Sin datos</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <Silencio dias={f.diasSinBienestar} />
                    </td>
                    <td className="px-4 py-2.5">
                      <Silencio dias={f.diasSinDiario} />
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <Sparkline puntos={f.sparklinePeso} />
                        {f.ultimoPeso?.valor !== undefined && f.ultimoPeso?.valor !== null && (
                          <span className="tabular-nums text-ink">{f.ultimoPeso.valor} kg</span>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
