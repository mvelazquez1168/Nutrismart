/**
 * «Mi plan» — el plan como material, no como ficha clínica — R59.
 *
 * ## Qué resuelve
 *
 * La pantalla «Plan» enseñaba calorías, macros, objetivos y acuerdos: lo que
 * se PRESCRIBE. Lo que el paciente necesita para hacer la compra y para
 * sentarse a comer —cuántas frutas le tocan, qué pinta tiene un desayuno—
 * estaba guardado y **no viajaba a su aplicación**. Las porciones viven en
 * `conclusion_valoracion.datos_calculadora` y el patrón en `plan_comida`, y
 * ninguna ruta `/api/paciente/*` las consultaba.
 *
 * ## El orden no es casual
 *
 * Macros → grupos → menú. De lo general a lo concreto, que es como se mira:
 * primero cuánto, luego de qué, y al final cómo queda eso en un día. Al
 * revés, la tabla del menú se lee sin saber contra qué contrastarla.
 *
 * ## Lo que NO hace
 *
 * No calcula nada. Todo lo que pinta se lo da el servidor tal como lo
 * prescribió la nutricionista. Esta pantalla no es un segundo sitio donde
 * las cuentas puedan salir distintas.
 */
import type { PlanPaciente } from '../../lib/api'
import { dibujoDeGrupo, porcionesTexto } from './GRUPOS'

/**
 * Las seis franjas del plan, con el nombre que usa el paciente.
 *
 * Son las claves del enum `tiempo_comida_plan` (migración 041). «Merienda
 * AM» es como se llama en la app profesional; aquí se dice «Media mañana»,
 * que es como lo llama la gente.
 */
const FRANJA: Record<string, string> = {
  desayuno: 'Desayuno',
  merienda_am: 'Media mañana',
  almuerzo: 'Almuerzo',
  merienda_pm: 'Merienda',
  cena: 'Cena',
  colacion_nocturna: 'Antes de dormir',
}

/** Una barra de macros, la misma que ya usa la vista de siempre. */
function BarraMacros({ plan }: { plan: PlanPaciente }) {
  const partes = [
    { etiqueta: 'Carbohidratos', pct: plan.pctCho, g: plan.choG, color: 'var(--chart-1)' },
    { etiqueta: 'Proteína', pct: plan.pctProteina, g: plan.proteinaG, color: 'var(--chart-2)' },
    { etiqueta: 'Grasa', pct: plan.pctGrasa, g: plan.grasaG, color: 'var(--chart-3)' },
  ].filter((p) => p.pct !== null && p.pct > 0)

  if (partes.length === 0) return null

  return (
    <>
      <div
        className="flex h-3 overflow-hidden rounded-pill"
        role="img"
        aria-label={partes.map((p) => `${p.etiqueta} ${p.pct}%`).join(', ')}
      >
        {partes.map((p) => (
          <span key={p.etiqueta} style={{ width: `${p.pct}%`, backgroundColor: p.color }} />
        ))}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        {partes.map((p) => (
          <div key={p.etiqueta}>
            <span
              aria-hidden="true"
              className="mx-auto mb-1 block h-2 w-2 rounded-pill"
              style={{ backgroundColor: p.color }}
            />
            <p className="text-xs text-muted">{p.etiqueta}</p>
            <p className="text-sm font-semibold tabular-nums text-ink">
              {p.pct}% {p.g !== null && <span className="font-normal text-muted">· {p.g} g</span>}
            </p>
          </div>
        ))}
      </div>
    </>
  )
}

export function MiPlan({
  plan,
  mostrarMacros,
}: {
  plan: PlanPaciente
  /**
   * El interruptor `mostrar_panel_macros` del profesional (migración 068).
   *
   * Apaga **las cifras**: calorías, porcentajes y gramos. Las porciones y el
   * menú NO se ocultan — son lo que hay que hacer para comer, y esconderlo
   * dejaría la pantalla sin su motivo de existir.
   */
  mostrarMacros: boolean
}) {
  const kcal = plan.kcal ?? plan.metaCalorica

  return (
    <div className="space-y-5">
      {/* ---- 1. Cuánto comer ---- */}
      {mostrarMacros && (kcal !== null || plan.pctCho !== null) && (
        <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
          <h2 className="text-sm font-semibold text-ink">Tu distribución del día</h2>
          {kcal !== null && (
            <p className="mb-3 mt-1">
              <span className="text-3xl font-bold tabular-nums text-ink">{Math.round(kcal)}</span>
              <span className="ml-1 text-sm text-muted">kcal al día</span>
            </p>
          )}
          <BarraMacros plan={plan} />
        </section>
      )}

      {/* ---- 2. Los grupos, con su dibujo ---- */}
      {plan.gruposAlimentos.length > 0 && (
        <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
          <h2 className="text-sm font-semibold text-ink">Grupos de alimentos con sus porciones</h2>
          <p className="mb-3 mt-0.5 text-xs text-muted">
            Es lo que te toca al día, repartido como prefieras entre tus tiempos de comida.
          </p>
          {/*
            Dos columnas en el celular y tres desde 420 px. No cuatro: con el
            dibujo, el título y la nota, cuatro columnas dejan cada tarjeta
            demasiado estrecha para leer «Leche semidescremada» sin partirlo
            en tres renglones.
          */}
          <ul className="grid grid-cols-2 gap-2 min-[420px]:grid-cols-3">
            {plan.gruposAlimentos.map((g) => (
              <li
                key={g.grupo}
                className="flex flex-col items-center rounded-md border border-border bg-surface-2 p-2.5 text-center"
              >
                <img
                  src={dibujoDeGrupo(g.grupo)}
                  alt=""
                  aria-hidden="true"
                  width={40}
                  height={40}
                  /*
                   * `lazy` aunque los archivos sean locales: con once
                   * tarjetas en una pantalla de teléfono, las de abajo no
                   * hacen falta hasta que se baja. Y al servirse del propio
                   * origen, siguen estando sin conexión.
                   */
                  loading="lazy"
                  className="h-10 w-10"
                />
                <p className="mt-1.5 text-xs font-semibold leading-tight text-ink">{g.grupo}</p>
                <p className="text-xs tabular-nums text-primary">
                  {porcionesTexto(g.porciones)}
                </p>
                {g.nota && (
                  <p className="mt-1 text-[0.7rem] leading-snug text-muted">{g.nota}</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ---- 3. El día, tiempo por tiempo ---- */}
      {plan.comidas.length > 0 && (
        <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
          <h2 className="mb-3 text-sm font-semibold text-ink">Ejemplo de menú</h2>

          {/*
            En celular se apila: dos columnas de texto en 390 px dejan
            cuatro palabras por renglón y nadie lee eso. Desde `sm` vuelve a
            ser una tabla de dos columnas, que es como está pensada.
          */}
          <ul className="space-y-3 sm:hidden">
            {plan.comidas.map((c) => (
              <li key={c.tipoComida} className="rounded-md border border-border bg-surface-2 p-2.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                  {FRANJA[c.tipoComida] ?? c.tipoComida}
                </p>
                {c.patron && (
                  <p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted">
                    {c.patron}
                  </p>
                )}
                {c.ejemploMenu && (
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink">
                    {c.ejemploMenu}
                  </p>
                )}
              </li>
            ))}
          </ul>

          <div className="hidden sm:block">
            <table className="w-full table-fixed text-left text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="w-1/2 pb-2 pr-2 text-xs font-semibold uppercase tracking-wide text-muted">
                    Patrón por tiempo de comida
                  </th>
                  <th className="w-1/2 pb-2 pl-2 text-xs font-semibold uppercase tracking-wide text-muted">
                    Ejemplo de menú
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {plan.comidas.map((c) => (
                  <tr key={c.tipoComida} className="align-top">
                    <td className="py-2 pr-2">
                      <p className="text-xs font-semibold text-primary">
                        {FRANJA[c.tipoComida] ?? c.tipoComida}
                      </p>
                      {c.patron && (
                        <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-muted">
                          {c.patron}
                        </p>
                      )}
                    </td>
                    <td className="py-2 pl-2 whitespace-pre-wrap break-words text-ink">
                      {c.ejemploMenu}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ---- Sin nada que enseñar ---- */}
      {plan.gruposAlimentos.length === 0 && plan.comidas.length === 0 && (
        <section className="rounded-lg border border-border bg-surface p-6 text-center shadow-sm">
          <p className="text-sm text-ink">Tu nutricionista todavía no ha armado esta parte.</p>
          <p className="mt-1 text-xs text-muted">
            En cuanto lo haga, aquí vas a ver tus porciones y un ejemplo de menú para el día.
          </p>
        </section>
      )}
    </div>
  )
}
