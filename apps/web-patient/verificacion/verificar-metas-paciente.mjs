/**
 * «Hacia tus metas» en la app del paciente, en un navegador — R59.
 *
 * ## Lo que se comprueba, y por qué
 *
 * Esta pantalla la abre alguien que está intentando cambiar algo de su vida.
 * Lo que puede salir mal no es que el número esté torcido, es **el tono** y
 * **lo que se le enseña de más**:
 *
 *   · Sin metas, el mensaje tiene que ir en **plural**. «Todavía no tienes
 *     una meta» daba por hecho que solo puede haber una, que es justo lo que
 *     esta rebanada deja de ser verdad.
 *   · La meta de peso NO puede salir dos veces —una en la tarjeta de siempre
 *     y otra en la nueva— con dos cálculos distintos.
 *   · Tiene que decir **de dónde sale cada número**: lo de consulta y lo de
 *     casa no son comparables, y la pantalla lleva años defendiéndolo.
 *   · Y tiene que quedar claro que las calificaciones **se las pone su
 *     nutricionista**; si no, parecen una autoevaluación que él no hizo.
 *
 * WebKit y Chromium, iPhone e iPad.
 *
 * `npm run verificar:metas-paciente -w @nutrismart/web-patient`
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'
import { levantarVite, marcador } from './arnes-vite.mjs'

const SALIDA = mkdtempSync(join(tmpdir(), 'metas-pac-'))
const { direccion: PAGINA, matar } = await levantarVite('index-metas.html')
const { fallos, ok } = marcador()

const PANTALLAS = [
  { nombre: 'iphone', width: 390, height: 844 },
  { nombre: 'ipad', width: 820, height: 1180 },
]

async function abrir(navegador, caso, pantalla) {
  const ctx = await navegador.newContext({
    viewport: { width: pantalla.width, height: pantalla.height },
    deviceScaleFactor: 2,
    hasTouch: true,
  })
  const pagina = await ctx.newPage()
  await pagina.goto(`${PAGINA}?caso=${caso}`, { waitUntil: 'networkidle' })
  await pagina.getByRole('heading', { name: 'Mi progreso' }).waitFor({ timeout: 15_000 })
  return { ctx, pagina }
}

for (const motor of [
  { nombre: 'webkit', lanzar: webkit },
  { nombre: 'chromium', lanzar: chromium },
]) {
  const navegador = await motor.lanzar.launch()

  for (const pantalla of PANTALLAS) {
    console.log(`\n══════ ${motor.nombre} · ${pantalla.nombre} ══════`)

    /* ============================================================== */
    console.log('\n── 1. Las metas medibles ──')
    /* ============================================================== */
    const { ctx, pagina } = await abrir(navegador, 'completo', pantalla)
    {
      ok(
        await pagina.getByRole('heading', { name: 'Hacia tus metas' }).isVisible(),
        'el encabezado va en PLURAL',
      )

      const metas = await pagina.evaluate(() =>
        [...document.querySelectorAll('[data-meta]')].map((m) => ({
          metrica: m.getAttribute('data-meta'),
          texto: m.innerText,
        })),
      )
      ok(metas.length === 3, `se pintan las tres metas medibles (${metas.length})`)

      const peso = metas.find((m) => m.metrica === 'peso')
      ok(/60 %/.test(peso?.texto ?? ''), 'la de peso dice el 60 % del camino')
      ok(/Te quedan 4 kg/.test(peso?.texto ?? ''), 'y lo que falta, con su unidad')
      ok(/Empezaste en 90 kg/.test(peso?.texto ?? ''), 'y de dónde partía')
      ok(
        /Se calcula con lo que se mide en consulta/.test(peso?.texto ?? ''),
        'y de dónde sale el dato: de consulta',
      )
      ok(
        /Sin prisa; lo importante es sostenerlo/.test(peso?.texto ?? ''),
        'la nota de su nutricionista se lee',
      )

      /* ---- Una alcanzada se celebra, no se queda en un porcentaje ---- */
      const grasa = metas.find((m) => m.metrica === 'grasa_pct')
      ok(
        /Llegaste a tu meta/.test(grasa?.texto ?? ''),
        'una meta alcanzada se celebra en vez de enseñar «100 %»',
      )

      /* ---- La del sueño dice que la apunta él ---- */
      const sueno = metas.find((m) => m.metrica === 'sueno_calidad')
      ok(
        /promedio de la semana de lo que apuntas en casa/.test(sueno?.texto ?? ''),
        'la del sueño dice que sale del promedio semanal de lo que apunta en casa',
      )
    }

    /* ============================================================== */
    console.log('\n── 2. La meta de peso NO sale dos veces ──')
    /* ============================================================== */
    {
      const titulos = await pagina.evaluate(() =>
        [...document.querySelectorAll('h2')].map((h) => h.textContent?.trim()),
      )
      ok(
        !titulos.includes('Hacia tu meta'),
        `la tarjeta vieja de peso no se pinta: ${JSON.stringify(titulos)}`,
      )
      ok(titulos.includes('Hacia tus metas'), 'la que se pinta es la nueva, en plural')

      const vecesPeso = await pagina.evaluate(
        () => document.querySelectorAll('[data-meta="peso"]').length,
      )
      ok(vecesPeso === 1, `y la meta de peso aparece UNA vez (${vecesPeso})`)
    }

    /* ============================================================== */
    console.log('\n── 3. Las cualitativas: quién las pone ──')
    /* ============================================================== */
    {
      const bloque = await pagina.evaluate(() => {
        const el = document.querySelector('[data-meta-cual]')
        return el ? el.innerText : null
      })
      ok(bloque !== null, 'la meta cualitativa visible se pinta')
      ok(/Motivación/.test(bloque ?? ''), 'con su nombre')
      ok(/8\/10/.test(bloque ?? ''), 'y su última calificación sobre 10')
      ok(
        /viene mejorando/i.test(bloque ?? ''),
        'con una frase de tendencia en cálido, no «mejorando» a secas',
      )

      const dice = await pagina.evaluate(() => document.body.innerText)
      ok(
        /Lo que tu nutricionista anota de ti/.test(dice),
        'y se dice que las pone ella: no es una autoevaluación',
      )

      /* ---- La NO visible no está ---- */
      ok(!/Disciplina/.test(dice), 'la meta no marcada visible no se le enseña')

      /* ---- La gráfica, con su texto alternativo ---- */
      const svg = await pagina.evaluate(() => {
        const s = [...document.querySelectorAll('svg[role="img"]')].find((x) =>
          /calificaciones/i.test(x.getAttribute('aria-label') ?? ''),
        )
        return s ? s.getAttribute('aria-label') : null
      })
      ok(svg !== null, `la gráfica de calificaciones tiene texto alternativo: «${svg}»`)
    }

    /* ---- Nada se desborda ---- */
    {
      const d = await pagina.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      ok(d <= 0, `la página no se desplaza en horizontal (sobra ${d}px)`)
    }

    await pagina.screenshot({
      path: `${SALIDA}/${motor.nombre}-${pantalla.nombre}-metas.png`,
      fullPage: true,
    })
    await ctx.close()

    /* ============================================================== */
    console.log('\n── 4. Sin metas, el mensaje va en PLURAL ──')
    /* ============================================================== */
    {
      const a = await abrir(navegador, 'sin-metas', pantalla)
      const dice = await a.pagina.evaluate(() => document.body.innerText)
      ok(
        /no ha fijado metas contigo/.test(dice),
        'dice «metas», en plural, no «una meta»',
      )
      ok(
        !/todavía no tienes una meta/i.test(dice),
        'y no queda rastro del mensaje en singular',
      )
      ok(
        /aquí vas a ver cómo vas en cada una/.test(dice),
        'y se explica qué aparecerá cuando las haya',
      )
      await a.pagina.screenshot({
        path: `${SALIDA}/${motor.nombre}-${pantalla.nombre}-sin-metas.png`,
        fullPage: true,
      })
      await a.ctx.close()
    }
  }
  await navegador.close()
}

matar()
console.log(`\nCapturas en ${SALIDA}`)
console.log(fallos.length === 0 ? '\nTODO BIEN\n' : `\nFALLOS: ${fallos.length}\n${fallos.join('\n')}\n`)
process.exit(fallos.length === 0 ? 0 : 1)
