/**
 * «Hacia tus metas» en la app del paciente — R59.
 *
 * Antes era una tarjeta de meta de peso y decía «tu nutricionista todavía no
 * ha fijado una meta» aunque la hubiera fijado — porque solo leía
 * `conclusion_valoracion.peso_objetivo` de la última consulta **finalizada**.
 *
 * Ahora enseña **todas** las metas publicadas: las medibles con su barra de
 * avance, y las cualitativas que la nutricionista marcó visibles, con su
 * gráfica y una frase de tendencia.
 *
 * ## El tono
 *
 * Esta pantalla la abre alguien que está intentando cambiar algo de su vida y
 * quiere saber si va bien. No se le dice «incumplido», ni «por debajo del
 * objetivo», ni se le pinta nada en rojo. Lo que no va bien se dice sin
 * adornos pero sin reproche, y lo que va bien se dice con ganas.
 *
 * ## Qué NO hace
 *
 * No califica. El paciente no se puntúa a sí mismo en ninguna parte de esta
 * pantalla: lo que ve son las notas que le puso su nutricionista en consulta.
 */
import type { MetaCualitativaPaciente, MetaCuantitativaPaciente } from '../../lib/api'

/** Una línea de calificaciones, pequeña, para el teléfono. */
function LineaCalificaciones({ serie }: { serie: { fecha: string; valor: number }[] }) {
  if (serie.length < 2) return null
  const W = 280
  const H = 56
  const P = 6
  const x = (i: number) => P + (i / (serie.length - 1)) * (W - P * 2)
  // Eje fijo de 1 a 10, no del mínimo al máximo: un eje que se ajusta hace
  // que pasar de 7 a 8 dibuje la misma subida que pasar de 2 a 9.
  const y = (v: number) => P + (1 - (v - 1) / 9) * (H - P * 2)
  const d = serie.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.valor).toFixed(1)}`).join(' ')

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mt-2 h-14 w-full"
      role="img"
      aria-label={`Tus calificaciones: ${serie.map((s) => s.valor).join(', ')} sobre 10`}
    >
      <path d={d} fill="none" stroke="var(--primary)" strokeWidth={2} strokeLinejoin="round" />
      {serie.map((p, i) => (
        <circle key={`${p.fecha}-${i}`} cx={x(i)} cy={y(p.valor)} r={2.5} fill="var(--primary)" />
      ))}
    </svg>
  )
}

/**
 * La frase de tendencia, en cálido.
 *
 * «Bajando» no se le dice así a quien está poniendo de su parte. Se dice lo
 * que pasa y se deja la puerta abierta, que es lo que haría su nutricionista
 * si se lo contara en voz alta.
 */
function frase(tendencia: string | null, nombre: string): string {
  const n = nombre.toLowerCase()
  switch (tendencia) {
    case 'mejorando':
      return `Tu ${n} viene mejorando. Se nota.`
    case 'estable':
      return `Tu ${n} se mantiene parejo.`
    case 'bajando':
      return `Tu ${n} ha bajado un poco últimamente. Habla con tu nutricionista en la próxima consulta.`
    default:
      return `Hacen falta unas cuantas consultas más para ver cómo va tu ${n}.`
  }
}

export function MisMetas({
  cuantitativas,
  cualitativas,
}: {
  cuantitativas: MetaCuantitativaPaciente[]
  cualitativas: MetaCualitativaPaciente[]
}) {
  /*
   * Sin metas, el mensaje va en PLURAL — R59.
   *
   * «Todavía no tienes una meta» daba por hecho que solo puede haber una, que
   * es justo lo que esta rebanada deja de ser verdad.
   */
  if (cuantitativas.length === 0 && cualitativas.length === 0) {
    return (
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="mb-1 text-sm font-semibold text-ink">Hacia tus metas</h2>
        <p className="text-sm text-muted">
          Tu nutricionista todavía no ha fijado metas contigo. Cuando lo haga, aquí vas a ver cómo
          vas en cada una.
        </p>
      </section>
    )
  }

  return (
    <section className="space-y-4 rounded-lg border border-border bg-surface p-4 shadow-sm">
      <h2 className="text-sm font-semibold text-ink">Hacia tus metas</h2>

      {cuantitativas.map((m) => (
        <div key={m.id} data-meta={m.metrica}>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-sm font-medium text-ink">{m.etiqueta}</p>
            {m.avance.actual !== null && (
              <p className="text-sm font-bold tabular-nums text-ink">
                {m.avance.actual}
                <span className="ml-0.5 text-xs font-normal text-muted">{m.unidad}</span>
              </p>
            )}
          </div>

          {m.avance.porcentaje !== null ? (
            <>
              <div className="mt-1.5 h-2.5 overflow-hidden rounded-pill bg-surface-2">
                <div
                  className="h-full rounded-pill transition-all"
                  style={{
                    width: `${m.avance.porcentaje}%`,
                    backgroundColor: m.avance.alcanzada
                      ? 'var(--status-normal)'
                      : 'var(--primary)',
                  }}
                />
              </div>
              <div className="mt-1 flex justify-between text-xs text-muted">
                <span>
                  {m.valorPartida !== null
                    ? `Empezaste en ${m.valorPartida} ${m.unidad}`
                    : 'Sin punto de partida'}
                </span>
                <span>
                  Meta {m.valorObjetivo} {m.unidad}
                </span>
              </div>
              <p className="mt-2 text-sm text-ink">
                {m.avance.alcanzada ? (
                  <>
                    <span aria-hidden="true">🎉 </span>
                    Llegaste a tu meta de {m.etiqueta.toLowerCase()}.
                  </>
                ) : (
                  <>
                    Llevas <strong>{m.avance.porcentaje} %</strong> del camino.
                    {m.avance.restante !== null && (
                      <>
                        {' '}
                        Te quedan {Math.abs(m.avance.restante)} {m.unidad}
                        {m.fechaObjetivo && ` (meta para el ${m.fechaObjetivo})`}.
                      </>
                    )}
                  </>
                )}
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted">
              Meta: {m.valorObjetivo} {m.unidad}
              {m.avance.actual === null
                ? '. Todavía no hay una medición con la que decirte cuánto llevas.'
                : '.'}
            </p>
          )}

          {m.nota && <p className="mt-1.5 text-xs text-muted">{m.nota}</p>}

          {/*
            Contra qué se mide. Es la misma advertencia que ya daba la
            tarjeta de peso, y vale para todas: el dato de consulta y el de
            casa no son comparables.
          */}
          <p className="mt-1 text-xs text-muted">
            {m.fuente === 'consulta'
              ? 'Se calcula con lo que se mide en consulta.'
              : 'Se calcula con el promedio de la semana de lo que apuntas en casa.'}
          </p>
        </div>
      ))}

      {cualitativas.length > 0 && (
        <div className="space-y-3 border-t border-border pt-3">
          {/* Quién pone estas notas. Sin decirlo, parecen una autoevaluación. */}
          <p className="text-xs text-muted">
            Lo que tu nutricionista anota de ti en cada consulta.
          </p>
          {cualitativas.map((c) => (
            <div key={c.id} data-meta-cual={c.id}>
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm font-medium text-ink">{c.nombre}</p>
                {c.ultima !== null && (
                  <p className="text-sm font-bold tabular-nums text-primary">
                    {c.ultima}
                    <span className="text-xs font-normal text-muted">/10</span>
                  </p>
                )}
              </div>
              <LineaCalificaciones serie={c.serie} />
              <p className="mt-1 text-sm text-ink">{frase(c.tendencia, c.nombre)}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
