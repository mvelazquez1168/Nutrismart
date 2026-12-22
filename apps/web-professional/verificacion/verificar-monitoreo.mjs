/**
 * Monitoreo: la nota del paciente se ve, y las tarjetas sin captura no — R59.
 *
 * Dos encargos, un arnés, porque son la misma pantalla.
 *
 * ## 1 · La nota de «Cómo estoy»
 *
 * El paciente escribe una nota libre y la pantalla le promete que su
 * nutricionista la verá. Se guardaba (`registro_bienestar.nota`, migración
 * 029), la API la devolvía y **estaba tipada** en `Monitoreo.tsx` — y el JSX
 * nunca la pintaba. Se perdía en el último metro.
 *
 * ## 2 · Las tarjetas que prometen datos que nadie puede capturar
 *
 * «Medidas que se toma en casa» decía «sin medidas en este periodo» a todo
 * el mundo, para siempre: la pantalla que las capturaba desapareció en la
 * ola 1. Y «Peso en casa» no distinguía «no se ha pesado» de «no tiene
 * dónde pesarse», que se arreglan en sitios distintos.
 *
 * ## Qué se mide, y por qué en un navegador
 *
 * Lo que falla aquí es de pintado, no de datos: el texto tiene que salir
 * COMO TEXTO —unas `<b>etiquetas</b>` escritas a mano no pueden
 * interpretarse—, los saltos de línea tienen que respetarse y una palabra
 * larguísima no puede romper la columna. Nada de eso se comprueba leyendo
 * JSON.
 *
 * `npm run verificar:monitoreo -w @nutrismart/web-professional`
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'
import { levantarVite, marcador, PANTALLAS } from './arnes-vite.mjs'

const SALIDA = mkdtempSync(join(tmpdir(), 'monitoreo-'))
const { direccion: PAGINA, matar } = await levantarVite('index-monitoreo.html')
const { fallos, ok } = marcador()

/** Las tarjetas del panel, por su encabezado. */
const tarjetas = (pagina) =>
  pagina.evaluate(() =>
    [...document.querySelectorAll('section h3')].map((h) => h.textContent.trim()),
  )

/** ¿Hay hueco en la rejilla? Se mide por las filas que ocupan las tarjetas. */
const huecos = (pagina) =>
  pagina.evaluate(() => {
    const rejilla = [...document.querySelectorAll('div')].find((d) =>
      d.className.includes('md:grid-cols-2'),
    )
    if (!rejilla) return { hay: false, motivo: 'sin rejilla' }
    const hijos = [...rejilla.children]
    // Una sección vacía —sin encabezado— sí dejaría hueco.
    const vacias = hijos.filter((h) => h.getBoundingClientRect().height < 20).length
    return { hay: vacias > 0, vacias, total: hijos.length }
  })

async function abrir(navegador, caso, pantalla) {
  const ctx = await navegador.newContext({
    viewport: { width: pantalla.width, height: pantalla.height },
    deviceScaleFactor: 2,
    hasTouch: true,
  })
  const pagina = await ctx.newPage()
  await pagina.goto(`${PAGINA}?caso=${caso}`, { waitUntil: 'networkidle' })
  await pagina.getByText('Cómo dice que se encuentra').waitFor({ timeout: 15_000 })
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
    console.log('\n── 1. La nota se ve, y se ve como texto ──')
    /* ============================================================== */
    {
      const { ctx, pagina } = await abrir(navegador, 'completo', pantalla)

      const nota = pagina.getByText(/Hoy amanecí con náuseas/)
      ok(await nota.isVisible(), 'la nota del paciente aparece en pantalla')

      const medido = await pagina.evaluate(() => {
        const p = [...document.querySelectorAll('p')].find((x) =>
          x.textContent.includes('Hoy amanecí con náuseas'),
        )
        if (!p) return null
        const cs = getComputedStyle(p)
        const caja = p.getBoundingClientRect()
        const padre = p.parentElement.getBoundingClientRect()
        return {
          // El HTML del propio nodo: si `<b>` se hubiera interpretado,
          // aquí habría un elemento y no la secuencia escapada.
          html: p.innerHTML,
          texto: p.textContent,
          etiquetasDentro: p.querySelectorAll('*').length,
          espacioBlanco: cs.whiteSpace,
          desborda: Math.round(caja.right - padre.right),
          recorta: Math.max(0, p.scrollWidth - p.clientWidth),
        }
      })

      ok(medido !== null, 'la nota está en el DOM')
      if (medido) {
        /* ---- Las etiquetas escritas a mano NO se interpretan ---- */
        ok(
          medido.etiquetasDentro === 0,
          `la nota no contiene ningún elemento HTML (contiene ${medido.etiquetasDentro})`,
        )
        ok(
          medido.texto.includes('<b>demasiado</b>'),
          'el «<b>demasiado</b>» que escribió el paciente se lee tal cual',
        )
        ok(
          medido.html.includes('&lt;b&gt;'),
          'y en el HTML va escapado, que es lo que lo hace texto',
        )

        /* ---- Los saltos de línea se respetan ---- */
        ok(
          medido.espacioBlanco.startsWith('pre-wrap'),
          `los saltos de línea se conservan (white-space: ${medido.espacioBlanco})`,
        )
        ok(
          medido.texto.includes('\n'),
          'y el texto llega con sus saltos, no aplanado a una línea',
        )

        /* ---- Las tildes ---- */
        ok(
          medido.texto.includes('náuseas') && medido.texto.includes('¿Podríamos'),
          'las tildes y los signos de apertura viajan intactos',
        )

        /* ---- Una palabra larguísima no rompe la columna ---- */
        ok(
          medido.desborda <= 1 && medido.recorta <= 1,
          `la palabra larga no desborda (sobra ${medido.desborda} px, recorta ${medido.recorta} px)`,
        )
      }

      /* ---- El más reciente primero ---- */
      const fechas = await pagina.evaluate(() =>
        [...document.querySelectorAll('[data-partes="bienestar"] > li')].map(
          (l) => l.dataset.fecha,
        ),
      )
      ok(fechas.length === 5, `al principio se ven cinco partes (son ${fechas.length})`)
      ok(
        JSON.stringify(fechas) === JSON.stringify([...fechas].sort().reverse()),
        `el más reciente primero: ${JSON.stringify(fechas)}`,
      )
      ok(fechas[0] === '2026-12-16', 'y el primero es el último que apuntó el paciente')

      /* ---- Los que traen nota se distinguen ---- */
      const conNota = pagina.evaluate(
        () => document.querySelectorAll('[data-con-nota="1"]').length,
      )
      // Uno de los cinco primeros. El otro está más atrás y aparece al
      // pulsar «ver más», que es lo que se comprueba abajo.
      ok((await conNota) === 1, `entre los cinco visibles, uno trae nota y se distingue`)

      /* ---- «Ver más» ---- */
      const verMas = pagina.getByRole('button', { name: /Ver los \d+ anteriores/ })
      ok(await verMas.isVisible(), 'con más de cinco partes aparece «ver más»')
      await verMas.click()
      await pagina.waitForTimeout(150)
      ok(
        await pagina.getByRole('button', { name: 'Ver menos' }).isVisible(),
        'y al pulsarlo se ven todos, con la vuelta atrás',
      )

      /* ---- Todos, y una versión por día ---- */
      const dias = await pagina.evaluate(() => {
        const f = [...document.querySelectorAll('[data-partes="bienestar"] > li')].map(
          (l) => l.dataset.fecha,
        )
        return { total: f.length, unicos: new Set(f).size }
      })
      ok(dias.total === 7, `tras «ver más» se ven los siete partes (son ${dias.total})`)
      ok(
        dias.total === dias.unicos,
        `y no hay días repetidos: ${dias.unicos} fechas distintas de ${dias.total}`,
      )
      const todasConNota = await pagina.evaluate(
        () => document.querySelectorAll('[data-con-nota="1"]').length,
      )
      ok(todasConNota === 2, `y aparecen los dos partes con nota (son ${todasConNota})`)
      ok(
        await pagina.getByText('Mejor que ayer.').isVisible(),
        'incluida la nota corta del parte más antiguo',
      )

      await pagina.screenshot({
        path: `${SALIDA}/${motor.nombre}-${pantalla.nombre}-nota.png`,
        fullPage: true,
      })
      await ctx.close()
    }

    /* ============================================================== */
    console.log('\n── 2. Las tarjetas, según lo que se pueda capturar ──')
    /* ============================================================== */
    {
      /* ---- Con todo: peso encendido y medidas viejas ---- */
      const a = await abrir(navegador, 'completo', pantalla)
      const conTodo = await tarjetas(a.pagina)
      ok(conTodo.includes('Peso en casa'), 'con el módulo encendido, «Peso en casa» está')
      ok(
        conTodo.includes('Medidas que se toma en casa'),
        'con medidas históricas, «Medidas» está',
      )
      const h1 = await huecos(a.pagina)
      ok(!h1.hay, `la rejilla no deja huecos (${h1.total} tarjetas)`)
      await a.ctx.close()

      /* ---- Sin captura de peso y sin registros: la tarjeta se va ---- */
      const b = await abrir(navegador, 'sin-peso', pantalla)
      const sinPeso = await tarjetas(b.pagina)
      ok(
        !sinPeso.includes('Peso en casa'),
        `sin módulo y sin registros, «Peso en casa» NO se pinta: ${JSON.stringify(sinPeso)}`,
      )
      ok(
        !sinPeso.includes('Medidas que se toma en casa'),
        'y «Medidas», que ya no se capturan, tampoco',
      )
      const h2 = await huecos(b.pagina)
      ok(!h2.hay, `y la rejilla se recoloca sin huecos (${h2.total} tarjetas)`)
      await b.ctx.close()

      /* ---- Módulo apagado PERO con registros: se sigue viendo ---- */
      const c = await abrir(navegador, 'peso-apagado-con-datos', pantalla)
      ok(
        (await tarjetas(c.pagina)).includes('Peso en casa'),
        'con el módulo apagado pero con registros, el peso SÍ se enseña: el dato existe',
      )
      await c.ctx.close()

      /* ---- Paciente sin nada ---- */
      const d = await abrir(navegador, 'vacio', pantalla)
      const vacio = await tarjetas(d.pagina)
      ok(
        !vacio.includes('Medidas que se toma en casa'),
        'un paciente sin registros no ve tarjetas que no puede llenar',
      )
      ok(
        await d.pagina.getByText('No ha reportado nada en este periodo.').isVisible(),
        'y el bienestar lo dice sin inventarse una lista vacía',
      )
      await d.pagina.screenshot({
        path: `${SALIDA}/${motor.nombre}-${pantalla.nombre}-vacio.png`,
        fullPage: true,
      })
      await d.ctx.close()
    }
  }
  await navegador.close()
}

matar()
console.log(`\nCapturas en ${SALIDA}`)
console.log(fallos.length === 0 ? '\nTODO BIEN\n' : `\nFALLOS: ${fallos.length}\n${fallos.join('\n')}\n`)
process.exit(fallos.length === 0 ? 0 : 1)
