/**
 * Las dos gráficas de «Metas» — R59.
 *
 * SVG escrito a mano con tokens del sistema de diseño, como las otras cuatro
 * de esta aplicación (`GraficaComposicion`, `PanelAnalitica`,
 * `TendenciaModal`, `ResumenDietetico`). No se instala ninguna librería:
 *
 *   · **El white-label.** Los colores tienen que salir de los tokens para que
 *     una gráfica signifique lo mismo en todas las clínicas.
 *   · **Un quinto estilo.** Meter una librería para esta dejaría dos formas
 *     de dibujar conviviendo, y la que no se usa se queda sin mantener.
 *
 * Es el mismo argumento que ya dejó escrito `TendenciaModal` cuando se
 * propuso `recharts`, y sigue valiendo.
 */
import type { CalificacionMeta, PuntoSerie } from '../../api/metas'

const ANCHO = 520
const ALTO = 160
const MARGEN = { arriba: 12, derecha: 12, abajo: 22, izquierda: 38 }

/** Redondea para que el `d` del path no lleve quince decimales. */
const r1 = (n: number) => Math.round(n * 10) / 10

function Vacia({ texto }: { texto: string }) {
  return (
    <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-xs text-muted">
      {texto}
    </p>
  )
}

/**
 * La evolución de una métrica contra su meta.
 *
 * Tres cosas a la vez, y el orden de pintado importa: la **banda** entre la
 * partida y el objetivo primero (al fondo), la **línea de meta** punteada
 * encima, y la **serie** del paciente delante de todo. Al revés, la línea de
 * meta taparía el dato que se viene a mirar.
 */
export function GraficaEvolucion({
  serie,
  objetivo,
  partida,
  unidad,
}: {
  serie: PuntoSerie[]
  objetivo: number
  partida: number | null
  unidad: string
}) {
  if (serie.length === 0) {
    return <Vacia texto="Todavía no hay mediciones con las que dibujar la evolución." />
  }

  const valores = [...serie.map((p) => p.valor), objetivo, ...(partida !== null ? [partida] : [])]
  const min = Math.min(...valores)
  const max = Math.max(...valores)
  /*
   * Un 8 % de aire arriba y abajo. Sin él, la línea de meta queda pegada al
   * borde justo cuando es el valor extremo —que es casi siempre— y se lee
   * como si el eje acabara ahí.
   */
  const aire = (max - min) * 0.08 || Math.abs(max) * 0.05 || 1
  const y0 = min - aire
  const y1 = max + aire

  const ancho = ANCHO - MARGEN.izquierda - MARGEN.derecha
  const alto = ALTO - MARGEN.arriba - MARGEN.abajo
  const x = (i: number) =>
    MARGEN.izquierda + (serie.length === 1 ? ancho / 2 : (i / (serie.length - 1)) * ancho)
  const y = (v: number) => MARGEN.arriba + (1 - (v - y0) / (y1 - y0)) * alto

  const d = serie.map((p, i) => `${i === 0 ? 'M' : 'L'}${r1(x(i))},${r1(y(p.valor))}`).join(' ')

  return (
    <svg
      viewBox={`0 0 ${ANCHO} ${ALTO}`}
      className="h-40 w-full"
      role="img"
      aria-label={`Evolución: de ${serie[0]!.valor} a ${serie[serie.length - 1]!.valor} ${unidad}, meta ${objetivo} ${unidad}`}
    >
      {/* La banda del recorrido: de dónde se partía a dónde se quiere llegar. */}
      {partida !== null && (
        <rect
          x={MARGEN.izquierda}
          y={r1(Math.min(y(partida), y(objetivo)))}
          width={ancho}
          height={r1(Math.abs(y(partida) - y(objetivo)))}
          fill="var(--primary)"
          opacity={0.07}
        />
      )}

      {/* La meta, punteada: es una referencia, no un dato medido. */}
      <line
        x1={MARGEN.izquierda}
        x2={ANCHO - MARGEN.derecha}
        y1={r1(y(objetivo))}
        y2={r1(y(objetivo))}
        stroke="var(--status-normal)"
        strokeWidth={1.5}
        strokeDasharray="5 4"
      />
      <text
        x={ANCHO - MARGEN.derecha}
        y={r1(y(objetivo)) - 4}
        textAnchor="end"
        fontSize={10}
        fill="var(--status-normal)"
      >
        meta {objetivo} {unidad}
      </text>

      {/* La partida, en gris: de dónde venía. */}
      {partida !== null && (
        <>
          <line
            x1={MARGEN.izquierda}
            x2={ANCHO - MARGEN.derecha}
            y1={r1(y(partida))}
            y2={r1(y(partida))}
            stroke="var(--chart-axis)"
            strokeWidth={1}
            strokeDasharray="2 4"
          />
          <text
            x={MARGEN.izquierda}
            y={r1(y(partida)) - 4}
            fontSize={10}
            fill="var(--muted)"
          >
            partida {partida}
          </text>
        </>
      )}

      {/* La serie del paciente, delante de todo. */}
      <path d={d} fill="none" stroke="var(--primary)" strokeWidth={2} strokeLinejoin="round" />
      {serie.map((p, i) => (
        <circle key={`${p.fecha}-${i}`} cx={r1(x(i))} cy={r1(y(p.valor))} r={2.5} fill="var(--primary)" />
      ))}

      {/* El último valor, escrito: la gráfica da la forma, el número da el dato. */}
      <text
        x={r1(x(serie.length - 1))}
        y={r1(y(serie[serie.length - 1]!.valor)) - 8}
        textAnchor="end"
        fontSize={11}
        fontWeight={600}
        fill="var(--ink)"
      >
        {serie[serie.length - 1]!.valor} {unidad}
      </text>

      {/* Solo las fechas de los extremos. Seis fechas en 520 px se pisan. */}
      <text x={MARGEN.izquierda} y={ALTO - 6} fontSize={9} fill="var(--muted)">
        {serie[0]!.fecha}
      </text>
      {serie.length > 1 && (
        <text x={ANCHO - MARGEN.derecha} y={ALTO - 6} textAnchor="end" fontSize={9} fill="var(--muted)">
          {serie[serie.length - 1]!.fecha}
        </text>
      )}
    </svg>
  )
}

const TEXTO_TENDENCIA: Record<string, { texto: string; token: string }> = {
  mejorando: { texto: 'Mejorando', token: '--status-normal' },
  estable: { texto: 'Estable', token: '--muted' },
  bajando: { texto: 'Bajando', token: '--status-alert' },
}

/**
 * La línea de calificaciones por consulta, de 1 a 10.
 *
 * El eje va SIEMPRE de 1 a 10, no del mínimo al máximo de la serie. Con un
 * eje que se ajusta, un paciente que pasó de 7 a 8 dibuja la misma subida
 * dramática que uno que pasó de 2 a 9, y la gráfica miente sin decir una sola
 * cifra falsa.
 */
export function GraficaCalificaciones({
  serie,
  tendencia,
}: {
  serie: CalificacionMeta[]
  tendencia: 'mejorando' | 'estable' | 'bajando' | null
}) {
  if (serie.length === 0) {
    return <Vacia texto="Todavía no se ha calificado en ninguna consulta." />
  }

  const ancho = ANCHO - MARGEN.izquierda - MARGEN.derecha
  const alto = ALTO - MARGEN.arriba - MARGEN.abajo
  const x = (i: number) =>
    MARGEN.izquierda + (serie.length === 1 ? ancho / 2 : (i / (serie.length - 1)) * ancho)
  const y = (v: number) => MARGEN.arriba + (1 - (v - 1) / 9) * alto

  const d = serie.map((p, i) => `${i === 0 ? 'M' : 'L'}${r1(x(i))},${r1(y(p.valor))}`).join(' ')
  const t = tendencia ? TEXTO_TENDENCIA[tendencia] : null

  return (
    <div>
      <svg
        viewBox={`0 0 ${ANCHO} ${ALTO}`}
        className="h-40 w-full"
        role="img"
        aria-label={`Calificaciones por consulta: ${serie.map((s) => s.valor).join(', ')} sobre 10`}
      >
        {/* Las rejillas de 1, 5 y 10: los tres puntos que dan la escala. */}
        {[1, 5, 10].map((v) => (
          <g key={v}>
            <line
              x1={MARGEN.izquierda}
              x2={ANCHO - MARGEN.derecha}
              y1={r1(y(v))}
              y2={r1(y(v))}
              stroke="var(--chart-grid)"
              strokeWidth={1}
            />
            <text x={MARGEN.izquierda - 6} y={r1(y(v)) + 3} textAnchor="end" fontSize={9} fill="var(--muted)">
              {v}
            </text>
          </g>
        ))}

        <path d={d} fill="none" stroke="var(--chart-1)" strokeWidth={2} strokeLinejoin="round" />
        {serie.map((p, i) => (
          <g key={`${p.numeroConsulta}-${i}`}>
            <circle cx={r1(x(i))} cy={r1(y(p.valor))} r={3} fill="var(--chart-1)" />
            <text
              x={r1(x(i))}
              y={ALTO - 6}
              textAnchor="middle"
              fontSize={9}
              fill="var(--muted)"
            >
              #{p.numeroConsulta}
            </text>
          </g>
        ))}
      </svg>

      {t && (
        <p className="mt-1 text-xs font-medium" style={{ color: `var(${t.token})` }}>
          {t.texto}
          <span className="ml-1 font-normal text-muted">
            · comparando las primeras consultas con las últimas
          </span>
        </p>
      )}
      {!t && serie.length > 0 && (
        <p className="mt-1 text-xs text-muted">
          Hacen falta cuatro calificaciones para hablar de tendencia.
        </p>
      )}
    </div>
  )
}
