/**
 * Plan y acuerdos del paciente — PAC-04.
 *
 * Lo que el paciente marca aquí NO cambia el acuerdo que pactó con su
 * nutricionista: se guarda aparte, con fecha. Por eso la pantalla dice
 * «lo que has ido haciendo» y no «completado».
 *
 * ── Dos cosas distintas, y se dice cuál es cuál ─────────────────────
 *
 * «Lo que acordaste» son los acuerdos que el paciente marca. «Tu plan
 * prescrito» es lo que indicó el profesional y el paciente no toca
 * (R47). Antes solo se veía lo primero, y el plan por el que el paciente
 * venía a esta pantalla no estaba en ninguna parte de la aplicación.
 *
 * Lo que NO se enseña aquí: diagnóstico, código CIE-10, observaciones
 * clínicas y justificación. Son documentación dirigida a otro
 * profesional, y un diagnóstico que el nutricionista todavía no ha
 * comunicado no debe conocerse por una pantalla.
 */
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError, cumplirAcuerdo, getPlan, modulosDe, type PlanPaciente } from '../lib/api'
import { entrar, initKeycloak } from '../lib/keycloak'
import { NavBar } from '../components/NavBar'
import { usePerfil } from '../hooks/usePerfil'
import { MiPlan } from '../components/plan/MiPlan'

/**
 * Las dos vistas de esta pantalla — R59.
 *
 * Mismo patrón que «Apuntar» (`Registros.tsx`): botones segmentados, estado
 * local sin URL. Es el único patrón de pestañas que tiene esta aplicación, y
 * estrenar otro aquí dejaría dos formas de hacer lo mismo.
 *
 * «Lo prescrito» va primera porque es la que ya existía: quien entre
 * buscando lo de siempre lo encuentra donde estaba.
 */
const VISTAS = [
  { clave: 'prescrito', etiqueta: 'Lo prescrito' },
  { clave: 'menu', etiqueta: 'Mi plan' },
] as const
type Vista = (typeof VISTAS)[number]['clave']

/**
 * Las recomendaciones, listas para pintar una viñeta por cada una — R58.
 *
 * El campo de la prescripción es un arreglo de textos, pero cada texto puede
 * traer varios renglones: el profesional escribe en un área de texto y separa
 * con Enter. Pintar el elemento entero dejaría tres consejos dentro de un solo
 * punto, así que se parte también por salto de línea.
 *
 * Se descartan los renglones en blanco —un Enter de más no es una
 * recomendación— y por eso esta función decide además si la tarjeta se pinta:
 * un arreglo con un único elemento vacío no tiene contenido, aunque `length`
 * diga que sí.
 */
function vinetas(recomendaciones: string[]): string[] {
  return recomendaciones
    .flatMap((r) => r.split('\n'))
    .map((r) => r.trim())
    .filter((r) => r !== '')
}

/** «2026-12-15» → «15 de diciembre de 2026». Una meta se lee, no se descifra. */
function fechaLegible(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number)
  if (!a || !m || !d) return iso
  return new Date(a, m - 1, d).toLocaleDateString('es-CR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

function Tarjeta({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
      <h2 className="mb-3 text-sm font-semibold text-ink">{titulo}</h2>
      {children}
    </section>
  )
}

export function Plan() {
  const navegar = useNavigate()
  const [plan, setPlan] = useState<PlanPaciente | null>(null)
  const [vista, setVista] = useState<Vista>('prescrito')
  /*
   * `mostrar_panel_macros` también manda aquí — R59.
   *
   * El interruptor estaba cableado solo al panel de «Qué comí», y esta
   * pantalla enseñaba kcal y gramos sin consultarlo. Son las mismas cifras y
   * el mismo criterio clínico: apagarlo en un sitio y no en el otro deja al
   * profesional creyendo que las ocultó.
   *
   * Mientras el perfil no ha llegado, `modulosDe` devuelve todo encendido:
   * por defecto se ve lo mismo que hoy.
   */
  const { perfil } = usePerfil()
  const mostrarMacros = modulosDe(perfil).panelMacros
  const [aviso, setAviso] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState<number | null>(null)

  useEffect(() => {
    let vivo = true
    async function cargar() {
      try {
        if (!(await initKeycloak())) {
          entrar(`${window.location.origin}/plan`)
          return
        }
        const r = await getPlan()
        if (!vivo) return
        setPlan(r.plan)
        setAviso(r.mensaje ?? null)
      } catch (e) {
        if (!vivo) return
        if (e instanceof ApiError && e.codigo === 'sin_vincular') {
          navegar('/activar', { replace: true })
          return
        }
        setError(e instanceof ApiError ? e.message : 'No hemos podido cargar tu plan')
      } finally {
        if (vivo) setCargando(false)
      }
    }
    void cargar()
    return () => {
      vivo = false
    }
  }, [navegar])

  async function alternar(index: number, cumplidoAhora: boolean) {
    if (!plan || guardando !== null) return
    setGuardando(index)
    setError(null)

    // Se pinta en cuanto se pulsa y se revierte si el servidor dice que
    // no: en un móvil con mala cobertura, esperar la respuesta para
    // mover la casilla hace que parezca que no ha funcionado.
    const antes = plan
    setPlan({
      ...plan,
      acuerdos: plan.acuerdos.map((a) =>
        a.index === index ? { ...a, cumplidoPaciente: !cumplidoAhora } : a,
      ),
    })

    try {
      await cumplirAcuerdo(plan.consultaId, index, !cumplidoAhora)
    } catch (e) {
      setPlan(antes)
      setError(e instanceof ApiError ? e.message : 'No se pudo guardar. Inténtalo otra vez.')
    } finally {
      setGuardando(null)
    }
  }

  if (cargando) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-10 w-10 animate-spin rounded-pill border-4 border-primary border-t-transparent" />
      </main>
    )
  }

  const hechos = plan?.acuerdos.filter((a) => a.cumplidoPaciente).length ?? 0

  return (
    <main className="min-h-screen bg-background pb-nav">
      <header className="bg-primary px-4 pb-8 pt-10 text-white">
        <h1 className="text-xl font-bold">Mi plan</h1>
        {plan && (
          <p className="mt-1 text-sm opacity-90">
            {plan.profesional ?? 'Tu nutricionista'} · consulta del {plan.fecha}
          </p>
        )}
      </header>

      <div className="-mt-4 space-y-4 px-4">
        {!plan && (
          <section className="rounded-lg border border-border bg-surface p-8 text-center shadow-sm">
            <p className="font-medium text-ink">Todavía no tienes plan</p>
            <p className="mx-auto mt-1 max-w-xs text-sm text-muted">
              {aviso ?? 'Tu nutricionista lo preparará después de tu consulta.'}
            </p>
          </section>
        )}

        {plan && (
          <div
            className="flex overflow-hidden rounded-md border border-border bg-surface"
            role="tablist"
            aria-label="Vistas del plan"
          >
            {VISTAS.map((v) => (
              <button
                key={v.clave}
                type="button"
                role="tab"
                onClick={() => setVista(v.clave)}
                aria-selected={vista === v.clave}
                className={`flex-1 px-1 py-2.5 text-xs font-medium ${
                  vista === v.clave ? 'bg-primary text-white' : 'text-ink'
                }`}
              >
                {v.etiqueta}
              </button>
            ))}
          </div>
        )}

        {plan && vista === 'menu' && <MiPlan plan={plan} mostrarMacros={mostrarMacros} />}

        {plan && vista === 'prescrito' && (
          <>
            {/*
              «Cuánto comer» obedece a `mostrar_panel_macros` — R59.

              Son las mismas cifras que el panel de «Qué comí», que el
              profesional ya podía apagar. Que aquí se vieran igual dejaba el
              interruptor a medias: lo apagaba en una pantalla y el paciente
              seguía leyendo sus kcal en la otra.

              Se oculta la TARJETA entera, no solo los números: una tarjeta
              titulada «Cuánto comer» sin ninguna cantidad no dice nada.
            */}
            {mostrarMacros && (
            <Tarjeta titulo="Cuánto comer">
              <p className="text-3xl font-bold text-primary">
                {plan.kcal ?? '—'}
                <span className="ml-1 text-base font-normal text-muted">kcal al día</span>
              </p>

              {plan.pctProteina !== null && (
                <>
                  {/* Colores de gráfica del design system: fijos, para que
                      una barra de macros signifique lo mismo en todas las
                      clínicas aunque cambie la marca. */}
                  <div className="mt-3 flex h-3 overflow-hidden rounded-pill" role="presentation">
                    <div
                      style={{ width: `${plan.pctProteina}%`, backgroundColor: 'var(--chart-1)' }}
                    />
                    <div style={{ width: `${plan.pctCho}%`, backgroundColor: 'var(--chart-2)' }} />
                    <div style={{ width: `${plan.pctGrasa}%`, backgroundColor: 'var(--chart-3)' }} />
                  </div>

                  <ul className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                    {[
                      { n: 'Proteína', p: plan.pctProteina, g: plan.proteinaG, c: 1 },
                      { n: 'Carbohidratos', p: plan.pctCho, g: plan.choG, c: 2 },
                      { n: 'Grasas', p: plan.pctGrasa, g: plan.grasaG, c: 3 },
                    ].map((m) => (
                      <li key={m.n} className="flex flex-col items-center gap-1">
                        <span
                          aria-hidden="true"
                          className="h-3 w-3 rounded-pill"
                          style={{ backgroundColor: `var(--chart-${m.c})` }}
                        />
                        <span className="text-muted">{m.n}</span>
                        <span className="font-semibold text-ink">{m.p} %</span>
                        {m.g !== null && <span className="text-muted">{m.g} g</span>}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Tarjeta>
            )}

            {/*
              «Recomendaciones» — antes «Qué evitar» (R58).
              Sale del campo de recomendaciones de la prescripción, no de
              las restricciones: es lo que el profesional redacta PARA el
              paciente. Ver `vinetas()` para el porqué del salto de línea.
            */}
            {vinetas(plan.recomendaciones).length > 0 && (
              <Tarjeta titulo="Recomendaciones">
                <ul className="space-y-2">
                  {vinetas(plan.recomendaciones).map((r, i) => (
                    <li key={`${i}-${r}`} className="flex items-start gap-2 text-sm text-ink">
                      {/* Un punto, no una casilla: estas no se marcan. Una
                          casilla invitaría a tocarlas y no pasaría nada,
                          que es la peor respuesta a un toque. */}
                      <span
                        aria-hidden="true"
                        className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-pill bg-primary"
                      />
                      <span className="leading-relaxed">{r}</span>
                    </li>
                  ))}
                </ul>
              </Tarjeta>
            )}

            {plan.suplementos && (
              <Tarjeta titulo="Suplementos">
                <p className="whitespace-pre-wrap text-sm text-ink">{plan.suplementos}</p>
              </Tarjeta>
            )}

            {/* La meta de peso — R47. Primero porque es la pregunta con la
                que el paciente abre esta pantalla. */}
            {plan.pesoObjetivo !== null && (
              <Tarjeta titulo="Meta de peso">
                <p className="text-3xl font-bold text-primary">
                  {plan.pesoObjetivo}
                  <span className="ml-1 text-base font-normal text-muted">kg</span>
                </p>
                {plan.fechaObjetivoPeso && (
                  <p className="mt-1 text-sm text-muted">
                    Para el {fechaLegible(plan.fechaObjetivoPeso)}
                  </p>
                )}
                {/* Una meta sin su autor se lee como una exigencia de la
                    aplicación. La puso una persona, en consulta. */}
                <p className="mt-2 text-xs text-muted">
                  La fijó {plan.profesional ?? 'tu nutricionista'} contigo en consulta.
                </p>
              </Tarjeta>
            )}

            {/* El plan prescrito — R47. Separado de «Lo que acordaste» y
                dicho con todas las letras: esto lo indicó el profesional y
                no se marca ni se cambia desde aquí. */}
            {plan.objetivos && (
              <Tarjeta titulo="Tu plan prescrito">
                <p className="-mt-2 mb-3 text-xs text-muted">
                  Lo que te indicó {plan.profesional ?? 'tu nutricionista'} en la consulta del{' '}
                  {plan.fecha}.
                </p>

                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                  Objetivos
                </h3>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink">
                  {plan.objetivos}
                </p>
              </Tarjeta>
            )}

            {plan.acuerdos.length > 0 && (
              <Tarjeta titulo="Lo que acordaste">
                <p className="-mt-2 mb-3 text-xs text-muted">
                  Marca lo que vayas haciendo. Es tu registro: lo comentaréis en la próxima
                  consulta.
                </p>

                <ul className="space-y-1">
                  {plan.acuerdos.map((a) => (
                    <li key={a.index}>
                      <button
                        type="button"
                        onClick={() => void alternar(a.index, a.cumplidoPaciente)}
                        aria-pressed={a.cumplidoPaciente}
                        disabled={guardando !== null}
                        className="flex w-full items-start gap-3 rounded-md py-2 text-left disabled:opacity-60"
                      >
                        <span
                          aria-hidden="true"
                          className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-pill border-2 transition-colors"
                          style={{
                            borderColor: a.cumplidoPaciente ? 'var(--primary)' : 'var(--border)',
                            backgroundColor: a.cumplidoPaciente ? 'var(--primary)' : 'transparent',
                          }}
                        >
                          {a.cumplidoPaciente && (
                            <svg
                              viewBox="0 0 24 24"
                              className="h-3 w-3 fill-none stroke-white"
                              strokeWidth={3}
                            >
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          )}
                        </span>
                        <span className="flex-1">
                          <span
                            className={`block text-sm leading-relaxed ${
                              a.cumplidoPaciente ? 'text-muted line-through' : 'text-ink'
                            }`}
                          >
                            {a.texto}
                          </span>
                          {/* Lo que marcó el profesional en consulta es
                              otra cosa, y se dice aparte para que el
                              paciente no crea que lo suyo lo cambia. */}
                          {a.cumplidoProfesional && (
                            <span className="mt-0.5 block text-xs text-muted">
                              Tu nutricionista ya lo dio por hecho en consulta
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>

                <p className="mt-3 text-xs text-muted">
                  Llevas {hechos} de {plan.acuerdos.length}.
                </p>
              </Tarjeta>
            )}
          </>
        )}

        {error && (
          <p role="alert" className="text-center text-sm" style={{ color: 'var(--status-critical)' }}>
            {error}
          </p>
        )}
      </div>

      <NavBar />
    </main>
  )
}
