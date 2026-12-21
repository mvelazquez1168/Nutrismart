/**
 * Invitación del paciente a la app — PAC-01, lado del profesional.
 *
 * El enlace se muestra SIEMPRE, no solo cuando falla el correo. Aunque
 * el envío haya salido bien, un correo puede acabar en la carpeta de no
 * deseado, y entonces el profesional lo dicta por teléfono o lo pasa por
 * mensaje. Ocultar el enlace convierte un contratiempo en un callejón.
 *
 * ── Un fallo no se puede leer como un acierto — R59 ──────────────────
 *
 * El caso que lo motiva: se invitó a un paciente en producción y el
 * correo nunca llegó. La API ya devolvía un mensaje honesto —«el correo
 * no salió»— y esta pantalla lo pintaba en la MISMA caja gris con la
 * MISMA tipografía que «Invitación enviada». Un aviso que se ve igual
 * que un acierto no es un aviso.
 *
 * Ahora el resultado se pinta según `emailEnviado`: verde de confirmación
 * cuando salió, color de alerta con su motivo cuando no. El motivo viene
 * del servidor y dice qué arreglar («falta RESEND_FROM en el servidor»),
 * no solo que algo falló.
 *
 * ── El estado vive en la ficha, no en esta sesión ────────────────────
 *
 * Antes, lo que había pasado con la invitación solo se veía si no te
 * habías movido de la pantalla desde que pulsaste el botón. Al recargar,
 * la ficha volvía a ofrecer «Invitar a la app» como si nunca se hubiera
 * intentado. El estado llega ahora en el detalle del paciente
 * (`invitacion`), así que sobrevive a la recarga y lo ve cualquier
 * profesional que abra la ficha.
 */
import { useState } from 'react'
import { ApiError, apiPost } from '../api/client'
import type { EstadoInvitacion } from '../api/tipos'

interface Respuesta {
  mensaje: string
  emailEnviado: boolean
  motivo: string | null
  enlace: string
  expiraEn: string
}

/** Lo que se dice de cada estado, y con qué color se dice. */
const ESTADO: Record<
  EstadoInvitacion['estado'],
  { texto: string; color: string; detalle?: (i: EstadoInvitacion) => string | null }
> = {
  sin_invitar: { texto: 'Sin invitar a la app', color: 'var(--muted)' },
  enviada: {
    texto: 'Invitación enviada',
    color: 'var(--status-normal)',
    detalle: (i) => (i.expiraEn ? `Vence el ${fecha(i.expiraEn)}` : null),
  },
  fallo: {
    texto: 'La invitación NO se envió',
    color: 'var(--status-critical)',
    detalle: (i) => i.motivo,
  },
  caducada: {
    texto: 'La invitación venció',
    color: 'var(--status-alert)',
    detalle: () => 'Envíale una nueva para que pueda entrar.',
  },
  aceptada: { texto: 'Este paciente ya usa la app de NutriSmart', color: 'var(--status-normal)' },
}

function fecha(iso: string): string {
  return new Date(iso).toLocaleDateString('es-CR')
}

export function InvitarPaciente({
  pacienteId,
  tieneCuenta,
  correo,
  invitacion,
}: {
  pacienteId: string
  tieneCuenta: boolean
  correo: string | null
  invitacion: EstadoInvitacion
}) {
  const [enviando, setEnviando] = useState(false)
  const [resultado, setResultado] = useState<Respuesta | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copiado, setCopiado] = useState(false)

  if (tieneCuenta) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted">
        <span
          aria-hidden="true"
          className="h-2 w-2 shrink-0 rounded-pill"
          style={{ backgroundColor: 'var(--status-normal)' }}
        />
        {ESTADO.aceptada.texto}
      </p>
    )
  }

  async function invitar() {
    setEnviando(true)
    setError(null)
    setCopiado(false)
    try {
      setResultado(await apiPost<Respuesta>(`/api/pacientes/${pacienteId}/invitar`, {}))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo crear la invitación')
    } finally {
      setEnviando(false)
    }
  }

  async function copiar() {
    if (!resultado) return
    try {
      await navigator.clipboard.writeText(resultado.enlace)
      setCopiado(true)
    } catch {
      setError('El navegador no dejó copiar. Selecciona el enlace a mano.')
    }
  }

  /*
   * El estado guardado solo se enseña MIENTRAS no se haya pulsado el
   * botón en esta sesión. Después manda lo que acaba de pasar: el
   * detalle del paciente se cargó antes y diría lo de la vez anterior.
   */
  const guardado = resultado === null ? ESTADO[invitacion.estado] : null
  const detalleGuardado = guardado?.detalle?.(invitacion) ?? null

  return (
    <div className="space-y-2">
      {guardado && (
        <p className="flex items-start gap-2 text-sm" style={{ color: guardado.color }}>
          <span
            aria-hidden="true"
            className="mt-1.5 h-2 w-2 shrink-0 rounded-pill"
            style={{ backgroundColor: guardado.color }}
          />
          <span>
            <span className="font-medium">{guardado.texto}</span>
            {detalleGuardado && (
              <>
                {' '}
                <span className="text-muted">— {detalleGuardado}</span>
              </>
            )}
          </span>
        </p>
      )}

      <button
        type="button"
        onClick={() => void invitar()}
        disabled={enviando || correo === null}
        title={correo === null ? 'Añade primero un correo al paciente' : undefined}
        className="inline-flex items-center gap-2 rounded-md border border-primary px-4 py-2 text-sm font-medium text-primary hover:bg-primary-tint disabled:cursor-not-allowed disabled:opacity-50"
      >
        {enviando && (
          <span className="h-4 w-4 animate-spin rounded-pill border-2 border-primary border-t-transparent" />
        )}
        {/*
          «Reenviar» en cuanto consta un intento anterior, sea de esta
          sesión o de la ficha. Ofrecer «Invitar a la app» a quien ya
          invitó y no recibió nada sugiere que no se había hecho.
        */}
        {resultado || invitacion.estado !== 'sin_invitar'
          ? 'Reenviar invitación'
          : 'Invitar a la app'}
      </button>

      {correo === null && (
        <p className="text-xs text-muted">
          Necesita un correo registrado. Añádelo desde <strong>Editar</strong>.
        </p>
      )}

      {error && (
        <p role="alert" className="text-sm" style={{ color: 'var(--status-critical)' }}>
          {error}
        </p>
      )}

      {resultado && (
        <div
          className="space-y-2 rounded-md border p-3"
          style={{
            // El fallo NO se pinta igual que el acierto. Es el defecto
            // que cierra R59: los dos usaban la misma caja gris.
            borderColor: resultado.emailEnviado ? 'var(--border)' : 'var(--status-critical)',
            backgroundColor: resultado.emailEnviado
              ? 'var(--surface-2)'
              : 'color-mix(in srgb, var(--status-critical) 8%, transparent)',
          }}
        >
          <p
            role={resultado.emailEnviado ? undefined : 'alert'}
            className="text-sm font-medium"
            style={{ color: resultado.emailEnviado ? 'var(--ink)' : 'var(--status-critical)' }}
          >
            {!resultado.emailEnviado && <span aria-hidden="true">⚠ </span>}
            {resultado.mensaje}
          </p>

          {/*
            El motivo, que es lo que alguien puede arreglar. Sin él, «no
            salió» obliga a adivinar entre el servidor, el correo del
            paciente y la red.
          */}
          {resultado.motivo && !resultado.emailEnviado && (
            <p className="text-xs text-muted">{resultado.motivo}</p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-md border border-border bg-surface px-2 py-1 text-xs text-muted">
              {resultado.enlace}
            </code>
            <button
              type="button"
              onClick={() => void copiar()}
              className="shrink-0 rounded-md border border-border px-3 py-1 text-xs font-medium text-ink hover:bg-surface"
            >
              {copiado ? 'Copiado' : 'Copiar'}
            </button>
          </div>

          <p className="text-xs text-muted">
            Vence el {fecha(resultado.expiraEn)}. Al reenviar, el enlace anterior deja de servir.
          </p>
        </div>
      )}
    </div>
  )
}
