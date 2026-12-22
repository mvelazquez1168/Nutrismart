/**
 * Valoración nutricional ABCD — EVAL-00, contenedor.
 *
 * Las cinco secciones del ABCD, completas desde la Rebanada 15:
 * antropometría, laboratorios, clínico, dietético y conclusiones.
 */
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { getPaciente } from '../api/pacientes'
import {
  SECCIONES,
  SECCIONES_EXIGIDAS,
  etiquetaTipoConsulta,
  finalizarConsulta,
  getConsulta,
  type Consulta,
  type Seccion,
} from '../api/valoracion'
import type { PacienteDetalle } from '../api/tipos'
import { TabsValoracion } from '../components/eval/TabsValoracion'
import { FormAntropometria } from '../components/eval/FormAntropometria'
import { PanelBioquimica } from '../components/eval/PanelBioquimica'
import { FormHistorialClinico } from '../components/eval/FormHistorialClinico'
import { HabitosClinicos } from '../components/eval/HabitosClinicos'
import { ObservacionesHistorial } from '../components/eval/ObservacionesHistorial'
import { TabsDietetico } from '../components/eval/TabsDietetico'
import { FormConclusion } from '../components/eval/FormConclusion'
import { ResumenPlanPrescrito } from '../components/eval/ResumenPlanPrescrito'
import { PanelMetas } from '../components/eval/PanelMetas'
import { BannerSeguimiento } from '../components/eval/BannerSeguimiento'
import { DashboardDeltaConsultas } from '../components/eval/DashboardDeltaConsultas'
import { getUltimaFinalizada, type FotoConsulta } from '../api/seguimiento'

export function ValoracionPaciente() {
  const { id = '', consultaId = '' } = useParams<{ id: string; consultaId: string }>()
  const navigate = useNavigate()

  const [consulta, setConsulta] = useState<Consulta | null>(null)
  const [paciente, setPaciente] = useState<PacienteDetalle | null>(null)
  const [tab, setTab] = useState<Seccion>('antrop')
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [finalizando, setFinalizando] = useState(false)
  const [anterior, setAnterior] = useState<FotoConsulta | null>(null)
  /** Cuántas metas se publicaron al finalizar. null = no hubo ninguna. */
  const [metasPublicadas, setMetasPublicadas] = useState<number | null>(null)

  const refrescar = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const c = await getConsulta(id, consultaId, signal)
        if (!signal?.aborted) setConsulta(c)
      } catch (e) {
        if (signal?.aborted) return
        if (e instanceof DOMException && e.name === 'AbortError') return
        setError(e instanceof Error ? e.message : 'No se pudo cargar la consulta')
      }
    },
    [id, consultaId],
  )

  useEffect(() => {
    const ctrl = new AbortController()
    setCargando(true)
    // La valoración anterior se pide siempre: si no hay ninguna
    // finalizada la API responde 404 y esto se comporta como una consulta
    // inicial, sin ruido. Así el modo seguimiento no depende de que el
    // tipo esté bien calculado.
    Promise.allSettled([
      refrescar(ctrl.signal),
      getPaciente(id, ctrl.signal),
      getUltimaFinalizada(id, ctrl.signal),
    ]).then(([, pac, previa]) => {
      if (ctrl.signal.aborted) return
      if (pac.status === 'fulfilled') setPaciente(pac.value)
      if (previa.status === 'fulfilled') setAnterior(previa.value)
      setCargando(false)
    })
    return () => ctrl.abort()
  }, [id, refrescar])

  async function finalizar() {
    setFinalizando(true)
    setError(null)
    try {
      const c = await finalizarConsulta(id, consultaId)
      setConsulta(c)
      /*
       * El aviso de que las metas ya se publicaron — R59.
       *
       * Publicar es un efecto de finalizar, y sin decirlo es invisible: la
       * nutricionista pulsa «Finalizar» y lo que cambia es lo que el paciente
       * ve en su teléfono. Mejor que lo sepa en el momento.
       */
      const n = c.metasPublicadas ?? 0
      setMetasPublicadas(n > 0 ? n : null)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo finalizar la valoración')
    } finally {
      setFinalizando(false)
    }
  }

  if (cargando) {
    return (
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="h-20 animate-pulse rounded-lg bg-surface-2" />
        <div className="h-96 animate-pulse rounded-lg bg-surface-2" />
      </div>
    )
  }

  if (!consulta) {
    return (
      <div className="mx-auto max-w-5xl rounded-lg border border-border bg-surface p-10 text-center">
        <p className="font-semibold text-ink">No se encontró la valoración</p>
        <p className="mt-1 text-sm text-muted">{error ?? 'No existe, o pertenece a otra clínica.'}</p>
        <Link
          to={`/pacientes/${id}`}
          className="mt-4 inline-block rounded-md border border-border px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2"
        >
          Volver al expediente
        </Link>
      </div>
    )
  }

  const finalizada = consulta.estado === 'finalizada'
  const seguimiento = anterior !== null && anterior.consulta.id !== consulta.id
  const completas = consulta.seccionesCompletas
  const faltan = SECCIONES_EXIGIDAS.filter((s) => completas[s] !== true)

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link to={`/pacientes/${id}`} className="inline-block text-sm text-muted hover:text-ink">
        ← Expediente
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-border bg-surface p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-ink">{paciente?.nombre ?? 'Paciente'}</h1>
            <span
              className="rounded-pill px-2.5 py-0.5 text-xs font-semibold"
              style={{
                color: finalizada ? 'var(--status-normal)' : 'var(--status-alert)',
                backgroundColor: `color-mix(in srgb, ${
                  finalizada ? 'var(--status-normal)' : 'var(--status-alert)'
                } 14%, transparent)`,
              }}
            >
              {finalizada ? 'Finalizada' : 'En curso'}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-muted">
            Consulta #{consulta.numeroConsulta} ·{' '}
            {etiquetaTipoConsulta(consulta.tipo)} · {consulta.fechaConsulta}
          </p>
        </div>

        {!finalizada && (
          <button
            type="button"
            onClick={() => void finalizar()}
            disabled={finalizando || faltan.length > 0}
            title={
              faltan.length > 0
                ? `Faltan por completar: ${faltan
                    .map((f) => SECCIONES.find((s) => s.clave === f)?.etiqueta ?? f)
                    .join(', ')}`
                : undefined
            }
            className="rounded-md bg-primary px-5 py-2 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-60"
          >
            {finalizando ? 'Finalizando…' : 'Finalizar valoración'}
          </button>
        )}
      </header>

      {/*
        Las metas ya se publicaron — R59.

        Va por delante del aviso de «finalizada» porque es lo que acaba de
        cambiar para el paciente, y es lo que la nutricionista no puede ver
        desde aquí: lo ve él, en su teléfono.
      */}
      {metasPublicadas !== null && (
        <p
          className="rounded-md border p-3 text-sm"
          style={{
            borderColor: 'var(--status-normal)',
            backgroundColor: 'color-mix(in srgb, var(--status-normal) 8%, transparent)',
            color: 'var(--ink)',
          }}
        >
          <span aria-hidden="true">✓ </span>
          {metasPublicadas === 1
            ? 'Se publicó 1 meta.'
            : `Se publicaron ${metasPublicadas} metas.`}{' '}
          El paciente ya las ve en su aplicación.
        </p>
      )}

      {finalizada && (
        <p className="rounded-md border border-border bg-surface-2 p-3 text-sm text-muted">
          Esta valoración está finalizada: se conserva como registro de lo que se valoró y no se
          puede editar.
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-md border border-[color:var(--status-critical)] bg-surface p-3 text-sm text-ink"
        >
          {error}
        </p>
      )}

      {seguimiento && anterior && (
        <>
          <BannerSeguimiento anterior={anterior} />
          {/* Antes de las pestañas: lo primero al abrir un seguimiento es
              qué ha pasado desde la última vez. */}
          <DashboardDeltaConsultas pacienteId={id} consultaId={consultaId} />
        </>
      )}

      <TabsValoracion activa={tab} completas={completas} onCambiar={setTab} />

      {tab === 'antrop' && (
        <FormAntropometria
          pacienteId={id}
          consultaId={consultaId}
          edad={paciente?.edad ?? null}
          sexo={(paciente?.sexoBiologico ?? null) as never}
          bloqueada={finalizada}
          anterior={seguimiento ? (anterior?.antropometria ?? null) : null}
          fechaAnterior={seguimiento ? (anterior?.consulta.fechaConsulta ?? null) : null}
          onGuardado={refrescar}
        />
      )}
      {tab === 'bioquim' && (
        <PanelBioquimica
          pacienteId={id}
          sexoPaciente={paciente?.sexoBiologico ?? null}
          consultaId={consultaId}
          bloqueada={finalizada}
          onGuardado={refrescar}
        />
      )}
      {tab === 'clinico' && (
        <div className="space-y-6">
          <FormHistorialClinico
            pacienteId={id}
            consultaId={consultaId}
            bloqueada={finalizada}
            fechaAnterior={seguimiento ? (anterior?.consulta.fechaConsulta ?? null) : null}
            onGuardado={refrescar}
          />
          {/* Hábitos del paciente (R36). Bloque aparte y con su propio
              botón: se guardan en la ficha del paciente, no en el
              historial de esta consulta. */}
          <HabitosClinicos pacienteId={id} bloqueada={finalizada} />
          {/* Observaciones del historial (R44). Después de Hábitos y con
              su propio botón, por el mismo motivo: no se guardan con el
              formulario del historial. */}
          <ObservacionesHistorial pacienteId={id} bloqueada={finalizada} />
        </div>
      )}
      {tab === 'dietetico' && (
        <TabsDietetico
          pacienteId={id}
          consultaId={consultaId}
          bloqueada={finalizada}
          fechaAnterior={seguimiento ? (anterior?.consulta.fechaConsulta ?? null) : null}
          onGuardado={refrescar}
        />
      )}
      {tab === 'conclusion' && (
        <div className="space-y-8">
          <FormConclusion
            pacienteId={id}
            consultaId={consultaId}
            edad={paciente?.edad ?? null}
            sexo={paciente?.sexoBiologico ?? null}
            alergias={paciente?.alergias ?? []}
            bloqueada={finalizada}
            onGuardado={refrescar}
          />
          <ResumenPlanPrescrito pacienteId={id} />
        </div>
      )}

      {/* «Metas», justo después de Prescripción — R59. */}
      {tab === 'metas' && (
        <PanelMetas pacienteId={id} consultaId={consultaId} bloqueada={finalizada} />
      )}

      {/* Atajo de vuelta cuando la valoración ya se cerró. */}
      {finalizada && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => navigate(`/pacientes/${id}`)}
            className="rounded-md border border-border px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2"
          >
            Volver al expediente
          </button>
        </div>
      )}
    </div>
  )
}
