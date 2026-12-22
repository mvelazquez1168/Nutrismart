/**
 * La pestaña «Metas» — R59.
 *
 * Va después de «Prescripción» porque una meta se fija sabiendo lo que se
 * prescribió, no al revés.
 *
 * ## Qué hay aquí, y qué sigue estando en Prescripción
 *
 * La **meta de peso** se escribe en los dos sitios y es **la misma**. Los
 * campos de Prescripción no se movieron: siguen donde estaban y, desde R59,
 * escriben la fila de `meta_paciente` igual que esta pantalla. Por eso aquí
 * aparece ya rellena cuando se puso allí.
 *
 * **«Agua recomendada» no está aquí** y no se toca: vive en Prescripción, es
 * una indicación diaria y no una meta con recorrido y avance.
 *
 * ## Nada propone metas
 *
 * No hay sugerencias, ni valores de fábrica, ni un «peso ideal» precargado.
 * La calculadora enseña un peso meta por IMC en su propia pantalla, y ese
 * número **no llega hasta aquí**: lo que el paciente ve es lo que escribió su
 * nutricionista.
 *
 * ## Publicar
 *
 * Lo que se escribe dentro de una consulta sin finalizar queda en
 * **borrador** y el paciente no lo ve. La pantalla lo dice en cada meta y en
 * un aviso arriba, porque «lo guardé y no le llega» es exactamente la
 * confusión que hay que evitar.
 */
import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../../api/client'
import {
  asignarMetaCualitativa,
  calificarMetas,
  cerrarMeta,
  crearMetaCualitativa,
  getMetas,
  guardarMetaCuantitativa,
  type Direccion,
  type MetasPaciente,
  type Metrica,
} from '../../api/metas'
import { GraficaCalificaciones, GraficaEvolucion } from './GraficasMeta'

const DIRECCIONES: { v: Direccion; e: string }[] = [
  { v: 'bajar', e: 'Bajar' },
  { v: 'subir', e: 'Subir' },
  { v: 'mantener', e: 'Mantener' },
]

const CTRL =
  'w-full rounded-md border border-border bg-surface px-2 py-1.5 text-sm text-ink outline-none placeholder:text-muted focus:border-primary'

/** La barra de avance. Verde cuando ya se alcanzó. */
function Barra({ pct, alcanzada }: { pct: number | null; alcanzada: boolean }) {
  if (pct === null) {
    return (
      <p className="text-xs text-muted">
        Sin avance que calcular todavía: hace falta una medición de partida y una actual.
      </p>
    )
  }
  const color = alcanzada ? 'var(--status-normal)' : 'var(--primary)'
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 flex-1 overflow-hidden rounded-pill bg-surface-2">
        <div className="h-full rounded-pill" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
      <span className="shrink-0 text-xs font-semibold tabular-nums" style={{ color }}>
        {pct}%
      </span>
    </div>
  )
}

export function PanelMetas({
  pacienteId,
  consultaId,
  bloqueada,
}: {
  pacienteId: string
  consultaId: string
  /** La consulta ya está finalizada: se mira, no se escribe. */
  bloqueada: boolean
}) {
  const [datos, setDatos] = useState<MetasPaciente | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  /* ---- Formulario de meta cuantitativa ---- */
  const [metrica, setMetrica] = useState<Metrica>('peso')
  const [direccion, setDireccion] = useState<Direccion>('bajar')
  const [objetivo, setObjetivo] = useState('')
  const [fecha, setFecha] = useState('')
  const [nota, setNota] = useState('')

  /* ---- Catálogo cualitativo ---- */
  const [nombreNueva, setNombreNueva] = useState('')
  /** Lo tecleado en las casillas de calificación, por asignación. */
  const [notas, setNotas] = useState<Record<string, string>>({})

  const cargar = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const d = await getMetas(pacienteId, signal)
        if (!signal?.aborted) setDatos(d)
      } catch (e) {
        if (signal?.aborted) return
        setError(e instanceof ApiError ? e.message : 'No se pudieron cargar las metas')
      }
    },
    [pacienteId],
  )

  useEffect(() => {
    const ctrl = new AbortController()
    void cargar(ctrl.signal)
    return () => ctrl.abort()
  }, [cargar])

  async function conOcupado(accion: () => Promise<unknown>) {
    if (ocupado) return
    setOcupado(true)
    setError(null)
    try {
      await accion()
      await cargar()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo guardar')
    } finally {
      setOcupado(false)
    }
  }

  if (!datos) {
    return <div className="h-64 animate-pulse rounded-lg bg-surface-2" />
  }

  const vivas = datos.cuantitativas.filter((m) => m.estado === 'activa' || m.estado === 'borrador')
  const historico = datos.cuantitativas.filter((m) => m.estado === 'lograda' || m.estado === 'cerrada')
  const borradores = vivas.filter((m) => m.estado === 'borrador').length
  const yaFijadas = new Set(vivas.map((m) => m.metrica))

  return (
    <div className="space-y-5">
      {error && (
        <p role="alert" className="text-sm" style={{ color: 'var(--status-critical)' }}>
          {error}
        </p>
      )}

      {/*
        El aviso de publicación — R59.

        «Lo guardé y no le llega» es la confusión que hay que evitar. Se dice
        arriba, con el número, y además en cada meta.
      */}
      {borradores > 0 && (
        <p
          className="rounded-md border px-3 py-2 text-sm"
          style={{
            borderColor: 'var(--status-alert)',
            backgroundColor: 'color-mix(in srgb, var(--status-alert) 8%, transparent)',
            color: 'var(--ink)',
          }}
        >
          <span aria-hidden="true">ⓘ </span>
          {borradores === 1
            ? 'Hay 1 meta sin publicar.'
            : `Hay ${borradores} metas sin publicar.`}{' '}
          El paciente las verá <strong>cuando finalices esta consulta</strong>.
        </p>
      )}

      {/* ============================================================ */}
      <section className="space-y-3 rounded-lg border border-border bg-surface p-5">
        <div>
          <h3 className="font-semibold text-ink">Metas medibles</h3>
          <p className="text-xs text-muted">
            El avance se calcula contra lo que ya se mide. La meta de peso es la misma que la de
            Prescripción: se escriba donde se escriba, es una sola.
          </p>
        </div>

        {vivas.length === 0 && (
          <p className="text-sm text-muted">Este paciente todavía no tiene metas medibles.</p>
        )}

        {vivas.map((m) => (
          <div key={m.id} className="rounded-md border border-border p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">
                  {m.etiqueta}
                  {m.estado === 'borrador' && (
                    <span
                      className="ml-2 rounded-pill px-1.5 py-0.5 text-[0.65rem] font-semibold"
                      style={{
                        color: 'var(--status-alert)',
                        backgroundColor: 'color-mix(in srgb, var(--status-alert) 14%, transparent)',
                      }}
                    >
                      sin publicar
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted">
                  {DIRECCIONES.find((d) => d.v === m.direccion)?.e} hasta{' '}
                  <strong className="text-ink">
                    {m.valorObjetivo} {m.unidad}
                  </strong>
                  {m.valorPartida !== null && ` · desde ${m.valorPartida} ${m.unidad}`}
                  {m.fechaObjetivo && ` · para el ${m.fechaObjetivo}`}
                  {/* De dónde sale el dato. No son comparables y se dice. */}
                  {m.fuente === 'casa' && ' · lo apunta el paciente en casa'}
                </p>
              </div>
              {!bloqueada && (
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => void conOcupado(() => cerrarMeta(pacienteId, m.id, true))}
                    disabled={ocupado}
                    className="rounded-md border border-border px-2 py-1 text-xs font-medium text-ink hover:bg-surface-2 disabled:opacity-60"
                  >
                    Lograda
                  </button>
                  <button
                    type="button"
                    onClick={() => void conOcupado(() => cerrarMeta(pacienteId, m.id, false))}
                    disabled={ocupado}
                    className="rounded-md border border-border px-2 py-1 text-xs font-medium text-muted hover:bg-surface-2 disabled:opacity-60"
                  >
                    Cerrar
                  </button>
                </div>
              )}
            </div>

            <div className="mt-2">
              <Barra pct={m.avance.porcentaje} alcanzada={m.avance.alcanzada} />
              <p className="mt-1 text-xs text-muted">
                {m.avance.actual !== null ? (
                  <>
                    Actual <strong className="text-ink">{m.avance.actual} {m.unidad}</strong>
                    {m.avance.fechaActual && ` (${m.avance.fechaActual})`}
                    {m.avance.restante !== null && !m.avance.alcanzada && (
                      <> · faltan {Math.abs(m.avance.restante)} {m.unidad}</>
                    )}
                    {m.avance.alcanzada && ' · objetivo alcanzado'}
                  </>
                ) : (
                  'Todavía no hay ninguna medición de esta métrica.'
                )}
              </p>
            </div>

            {m.nota && <p className="mt-2 text-xs text-ink">{m.nota}</p>}

            <div className="mt-3">
              <GraficaEvolucion
                serie={m.serie}
                objetivo={m.valorObjetivo}
                partida={m.valorPartida}
                unidad={m.unidad}
              />
            </div>
          </div>
        ))}

        {/* ---- Fijar una meta ---- */}
        {!bloqueada && (
          <div className="rounded-md border border-dashed border-border p-3">
            <p className="mb-2 text-xs font-semibold text-ink">Fijar una meta</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <label className="text-xs text-muted">
                Métrica
                <select
                  value={metrica}
                  onChange={(e) => setMetrica(e.target.value as Metrica)}
                  className={`${CTRL} mt-0.5`}
                >
                  {datos.metricas.map((m) => (
                    <option key={m.clave} value={m.clave}>
                      {m.etiqueta}
                      {yaFijadas.has(m.clave) ? ' (ya fijada: se corrige)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-muted">
                Dirección
                <select
                  value={direccion}
                  onChange={(e) => setDireccion(e.target.value as Direccion)}
                  className={`${CTRL} mt-0.5`}
                >
                  {DIRECCIONES.map((d) => (
                    <option key={d.v} value={d.v}>
                      {d.e}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-muted">
                Objetivo ({datos.metricas.find((m) => m.clave === metrica)?.unidad})
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  value={objetivo}
                  onChange={(e) => setObjetivo(e.target.value)}
                  className={`${CTRL} mt-0.5 tabular-nums`}
                />
              </label>
              <label className="text-xs text-muted">
                Para cuándo (opcional)
                <input
                  type="date"
                  value={fecha}
                  onChange={(e) => setFecha(e.target.value)}
                  className={`${CTRL} mt-0.5`}
                />
              </label>
            </div>
            <input
              type="text"
              value={nota}
              maxLength={500}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Nota para el paciente (opcional)"
              className={`${CTRL} mt-2`}
            />
            <button
              type="button"
              disabled={ocupado || objetivo.trim() === ''}
              onClick={() =>
                void conOcupado(async () => {
                  await guardarMetaCuantitativa(pacienteId, {
                    metrica,
                    direccion,
                    valorObjetivo: Number(objetivo),
                    fechaObjetivo: fecha === '' ? null : fecha,
                    nota: nota.trim() === '' ? null : nota.trim(),
                    consultaId,
                  })
                  setObjetivo('')
                  setFecha('')
                  setNota('')
                })
              }
              className="mt-2 rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-60"
            >
              Guardar meta
            </button>
          </div>
        )}

        {/* ---- Histórico ---- */}
        {historico.length > 0 && (
          <details className="rounded-md border border-border p-3">
            <summary className="cursor-pointer text-xs font-semibold text-ink">
              Histórico ({historico.length})
            </summary>
            <ul className="mt-2 divide-y divide-border text-xs">
              {historico.map((m) => (
                <li key={m.id} className="flex items-baseline justify-between gap-2 py-1.5">
                  <span className="text-ink">
                    {m.etiqueta}: {m.valorObjetivo} {m.unidad}
                    {m.valorPartida !== null && ` (desde ${m.valorPartida})`}
                  </span>
                  <span
                    className="shrink-0 font-medium"
                    style={{
                      color:
                        m.estado === 'lograda' ? 'var(--status-normal)' : 'var(--muted)',
                    }}
                  >
                    {m.estado === 'lograda' ? 'Lograda' : 'Cerrada'}{' '}
                    {(m.logradaEn ?? m.cerradaEn)?.slice(0, 10)}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {/* ============================================================ */}
      <section className="space-y-3 rounded-lg border border-border bg-surface p-5">
        <div>
          <h3 className="font-semibold text-ink">Metas cualitativas</h3>
          <p className="text-xs text-muted">
            Las califica <strong>el profesional</strong> de 1 a 10 en cada consulta. El paciente
            nunca se califica a sí mismo; solo ve las que marques como visibles.
          </p>
        </div>

        {datos.cualitativas.length === 0 && (
          <p className="text-sm text-muted">
            Todavía no le sigues ninguna. Elige del catálogo, abajo.
          </p>
        )}

        {datos.cualitativas.map((c) => {
          const yaCalificada = c.serie.some((s) => s.numeroConsulta !== undefined)
          void yaCalificada
          return (
            <div key={c.id} className="rounded-md border border-border p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">{c.nombre}</p>
                  {c.descripcion && <p className="text-xs text-muted">{c.descripcion}</p>}
                </div>
                <div className="flex shrink-0 flex-wrap gap-3 text-xs">
                  <label className="flex items-center gap-1 text-muted">
                    <input
                      type="checkbox"
                      checked={c.calificarEnConsulta}
                      disabled={bloqueada || ocupado}
                      onChange={(e) =>
                        void conOcupado(() =>
                          asignarMetaCualitativa(pacienteId, c.metaId, {
                            calificarEnConsulta: e.target.checked,
                            visibleParaPaciente: c.visibleParaPaciente,
                          }),
                        )
                      }
                    />
                    Calificar en cada consulta
                  </label>
                  <label className="flex items-center gap-1 text-muted">
                    <input
                      type="checkbox"
                      checked={c.visibleParaPaciente}
                      disabled={bloqueada || ocupado}
                      onChange={(e) =>
                        void conOcupado(() =>
                          asignarMetaCualitativa(pacienteId, c.metaId, {
                            calificarEnConsulta: c.calificarEnConsulta,
                            visibleParaPaciente: e.target.checked,
                          }),
                        )
                      }
                    />
                    Visible para el paciente
                  </label>
                </div>
              </div>

              {/* Calificar esta consulta */}
              {!bloqueada && c.calificarEnConsulta && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted">Hoy:</span>
                  {Array.from({ length: 10 }, (_, i) => i + 1).map((v) => (
                    <button
                      key={v}
                      type="button"
                      disabled={ocupado}
                      onClick={() =>
                        void conOcupado(() =>
                          calificarMetas(pacienteId, consultaId, [
                            {
                              asignacionId: c.id,
                              valor: v,
                              nota: notas[c.id]?.trim() || null,
                            },
                          ]),
                        )
                      }
                      className={`h-7 w-7 rounded-md border text-xs font-semibold ${
                        c.serie[c.serie.length - 1]?.valor === v
                          ? 'border-primary bg-primary text-white'
                          : 'border-border text-ink hover:bg-surface-2'
                      }`}
                    >
                      {v}
                    </button>
                  ))}
                  <input
                    type="text"
                    maxLength={500}
                    value={notas[c.id] ?? ''}
                    onChange={(e) => setNotas((p) => ({ ...p, [c.id]: e.target.value }))}
                    placeholder="Nota (opcional)"
                    className={`${CTRL} ml-1 min-w-0 flex-1`}
                  />
                </div>
              )}

              <div className="mt-3">
                <GraficaCalificaciones serie={c.serie} tendencia={c.tendencia} />
              </div>
            </div>
          )
        })}

        {/* ---- Catálogo ---- */}
        {!bloqueada && (
          <div className="rounded-md border border-dashed border-border p-3">
            <p className="mb-2 text-xs font-semibold text-ink">Catálogo de tu clínica</p>
            <ul className="flex flex-wrap gap-1.5">
              {datos.catalogo.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() =>
                      void conOcupado(() =>
                        asignarMetaCualitativa(pacienteId, c.id, { activo: !c.asignada }),
                      )
                    }
                    className={`rounded-pill border px-2.5 py-1 text-xs font-medium ${
                      c.asignada
                        ? 'border-primary bg-primary-tint text-primary'
                        : 'border-border text-ink hover:bg-surface-2'
                    }`}
                  >
                    {c.asignada ? '✓ ' : '+ '}
                    {c.nombre}
                    {!c.deFabrica && <span className="ml-1 text-muted">·propia</span>}
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex gap-2">
              <input
                type="text"
                maxLength={80}
                value={nombreNueva}
                onChange={(e) => setNombreNueva(e.target.value)}
                placeholder="Añadir una meta propia de la clínica"
                className={`${CTRL} min-w-0 flex-1`}
              />
              <button
                type="button"
                disabled={ocupado || nombreNueva.trim() === ''}
                onClick={() =>
                  void conOcupado(async () => {
                    await crearMetaCualitativa({ nombre: nombreNueva.trim() })
                    setNombreNueva('')
                  })
                }
                className="shrink-0 rounded-md border border-primary px-3 py-1.5 text-sm font-medium text-primary hover:bg-primary-tint disabled:opacity-60"
              >
                Añadir
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
