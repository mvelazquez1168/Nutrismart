/**
 * «Mi plan»: el plan como material, comprobado en un navegador — R59.
 *
 * ## Qué se comprueba, y por qué en un navegador
 *
 * Lo que esta rebanada añade es, casi todo, **cosas que solo existen
 * pintadas**: que las ilustraciones carguen, que no salga ni una petición a
 * un servidor ajeno, que las porciones digan «1 porción» y no «1 porciones»,
 * que la tabla se apile en el celular, que un grupo desconocido salga con el
 * dibujo genérico en vez de con un hueco.
 *
 * ## La comprobación que más importa
 *
 * **Ninguna petición externa.** Las ilustraciones son de Fluent Emoji y se
 * sirven desde `public/grupos/`, no desde GitHub ni desde un CDN. Se
 * interceptan TODAS las peticiones del navegador y se exige que ninguna
 * salga del propio origen: el plan de alguien no puede convertirse en una
 * visita registrada en un servidor ajeno cada vez que abre la aplicación.
 * Es la misma regla que ya se aplicaba al avatar.
 *
 * WebKit y Chromium, iPhone y iPad.
 *
 * `npm run verificar:plan-visual -w @nutrismart/web-patient`
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'
import { levantarVite, marcador } from './arnes-vite.mjs'

const SALIDA = mkdtempSync(join(tmpdir(), 'plan-visual-'))
const { direccion: PAGINA, matar } = await levantarVite('index-plan.html')
const { fallos, ok } = marcador()

const PANTALLAS = [
  { nombre: 'iphone', width: 390, height: 844 },
  { nombre: 'ipad', width: 820, height: 1180 },
]

/** Abre la pantalla en un escenario, con la red vigilada. */
async function abrir(navegador, caso, pantalla) {
  const ctx = await navegador.newContext({
    viewport: { width: pantalla.width, height: pantalla.height },
    deviceScaleFactor: 2,
    hasTouch: true,
  })
  const externas = []
  const pagina = await ctx.newPage()
  const origen = new URL(PAGINA).origin
  pagina.on('request', (p) => {
    const u = p.url()
    if (u.startsWith('data:') || u.startsWith('blob:')) return
    if (!u.startsWith(origen)) externas.push(u)
  })
  await pagina.goto(`${PAGINA}?caso=${caso}`, { waitUntil: 'networkidle' })
  return { ctx, pagina, externas }
}

/** Entra a la pestaña «Mi plan». */
async function irAMiPlan(pagina) {
  await pagina.getByRole('tab', { name: 'Mi plan' }).click()
  await pagina.waitForTimeout(250)
}

for (const motor of [
  { nombre: 'webkit', lanzar: webkit },
  { nombre: 'chromium', lanzar: chromium },
]) {
  const navegador = await motor.lanzar.launch()

  for (const pantalla of PANTALLAS) {
    console.log(`\n══════ ${motor.nombre} · ${pantalla.nombre} ══════`)

    /* ============================================================== */
    console.log('\n── 1. Las dos vistas ──')
    /* ============================================================== */
    const { ctx, pagina, externas } = await abrir(navegador, 'completo', pantalla)
    {
      ok(
        await pagina.getByRole('tab', { name: 'Lo prescrito' }).isVisible(),
        'la vista de siempre sigue ahí y va primera',
      )
      ok(await pagina.getByRole('tab', { name: 'Mi plan' }).isVisible(), '«Mi plan» es la segunda')
      ok(
        await pagina.getByText('Cuánto comer').isVisible(),
        'al entrar se ve lo prescrito, sin cambios',
      )
      await irAMiPlan(pagina)
      ok(
        await pagina.getByText('Grupos de alimentos con sus porciones').isVisible(),
        'y «Mi plan» enseña los grupos',
      )
    }

    /* ============================================================== */
    console.log('\n── 2. Las ilustraciones ──')
    /* ============================================================== */
    {
      const imgs = await pagina.evaluate(() =>
        [...document.querySelectorAll('li img')].map((i) => ({
          src: i.getAttribute('src'),
          alt: i.getAttribute('alt'),
          lazy: i.getAttribute('loading'),
          cargada: i.complete && i.naturalWidth > 0,
          ancho: Math.round(i.getBoundingClientRect().width),
        })),
      )
      ok(imgs.length === 10, `hay una ilustración por grupo (son ${imgs.length})`)

      /*
       * Con `loading="lazy"`, las de abajo NO han cargado todavía — y eso es
       * lo correcto, no un fallo. Lo que hay que comprobar son las dos cosas:
       * que lo de arriba ya esté dibujado, y que al bajar carguen las demás.
       *
       * La primera version daba por hecho que estaban todas cargadas al
       * abrir, y marcaba en rojo justo la optimizacion que se pedia.
       */
      ok(imgs.some((i) => i.cargada), 'las primeras cargan al abrir, sin esperar')

      await pagina.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await pagina.waitForTimeout(600)
      const trasBajar = await pagina.evaluate(() =>
        [...document.querySelectorAll('li img')].map((i) => i.complete && i.naturalWidth > 0),
      )
      ok(
        trasBajar.every(Boolean),
        `al bajar cargan todas (${trasBajar.filter(Boolean).length}/${trasBajar.length})`,
      )
      await pagina.evaluate(() => window.scrollTo(0, 0))
      ok(
        imgs.every((i) => (i.src ?? '').startsWith('/grupos/')),
        'todas se sirven de /grupos/, del propio origen',
      )
      ok(imgs.every((i) => i.lazy === 'lazy'), 'todas con carga diferida')
      ok(
        imgs.every((i) => i.alt === ''),
        'decorativas para el lector de pantalla: el nombre del grupo ya está escrito al lado',
      )
      ok(
        imgs.every((i) => i.ancho >= 32 && i.ancho <= 48),
        `todas con el mismo tamaño (${[...new Set(imgs.map((i) => i.ancho))].join(', ')} px)`,
      )

      /* ---- El grupo que el mapa no conoce ---- */
      const generico = imgs.filter((i) => (i.src ?? '').includes('generico'))
      ok(
        generico.length === 1,
        'un grupo desconocido sale con el dibujo genérico, no con un hueco',
      )
    }

    /* ============================================================== */
    console.log('\n── 3. Ninguna petición sale del propio origen ──')
    /* ============================================================== */
    {
      ok(
        externas.length === 0,
        externas.length === 0
          ? 'ni una petición externa: las ilustraciones son locales'
          : `PETICIONES EXTERNAS: ${externas.slice(0, 5).join(' · ')}`,
      )
      // Y por dentro: un SVG puede traer un `href` remoto que no se ve
      // interceptando la red hasta que el navegador lo pide.
      const remotosDentro = await pagina.evaluate(async () => {
        const srcs = [...new Set([...document.querySelectorAll('li img')].map((i) => i.src))]
        const malos = []
        for (const s of srcs) {
          const texto = await (await fetch(s)).text()
          if (/(href|src)\s*=\s*["']https?:/i.test(texto) || /url\(\s*["']?https?:/i.test(texto)) {
            malos.push(s)
          }
        }
        return malos
      })
      ok(
        remotosDentro.length === 0,
        `ningún SVG referencia nada remoto por dentro${remotosDentro.length ? `: ${remotosDentro.join(', ')}` : ''}`,
      )
    }

    /* ============================================================== */
    console.log('\n── 4. Singular y plural ──')
    /* ============================================================== */
    {
      const textos = await pagina.evaluate(() =>
        [...document.querySelectorAll('li')]
          .map((l) => l.innerText)
          .filter((t) => /porci/.test(t)),
      )
      ok(
        textos.some((t) => /\b1 porción\b/.test(t)),
        'una porción exacta se dice en singular: «1 porción»',
      )
      ok(
        !textos.some((t) => /\b1 porciones\b/.test(t)),
        'y nunca «1 porciones»',
      )
      ok(
        textos.some((t) => /1,5 porciones/.test(t)),
        'una media va en plural y con coma decimal: «1,5 porciones»',
      )
      ok(
        textos.some((t) => /\b9 porciones\b/.test(t)),
        'y el resto en plural: «9 porciones»',
      )
    }

    /* ============================================================== */
    console.log('\n── 5. Las notas, solo donde las hay ──')
    /* ============================================================== */
    {
      ok(
        await pagina.getByText('Preferible sin azúcar añadida.').isVisible(),
        'la nota de la nutricionista se ve en su grupo',
      )
      const conNota = await pagina.evaluate(
        () => [...document.querySelectorAll('li')].filter((l) => /Mejor enteras|Preferible sin/.test(l.innerText)).length,
      )
      ok(conNota === 2, `solo los dos grupos con nota la llevan (son ${conNota})`)
    }

    /* ============================================================== */
    console.log('\n── 6. El menú, apilado en celular y en tabla en iPad ──')
    /* ============================================================== */
    {
      ok(
        await pagina.getByRole('heading', { name: 'Ejemplo de menú' }).isVisible(),
        'la sección del menú está',
      )
      const forma = await pagina.evaluate(() => {
        const tabla = document.querySelector('table')
        const visible = (el) => !!el && el.getBoundingClientRect().height > 0
        /*
         * La `i` de la expresión no sobra.
         *
         * El rótulo de la franja lleva `uppercase`, y `innerText` devuelve el
         * texto RENDERIZADO: «DESAYUNO», no «Desayuno». Sin la `i`, la lista
         * no se encontraba y el arnés decía que la pantalla no se apilaba
         * cuando se apilaba perfectamente.
         */
        const lista = [...document.querySelectorAll('ul')].find((u) =>
          /desayuno/i.test(u.innerText),
        )
        return { tabla: visible(tabla), lista: visible(lista) }
      })
      if (pantalla.width < 640) {
        ok(
          forma.lista && !forma.tabla,
          `en celular se apila: lista ${forma.lista ? 'sí' : 'NO'}, tabla ${forma.tabla ? 'SÍ (mal)' : 'no'}`,
        )
      } else {
        ok(forma.tabla, `en iPad es una tabla de dos columnas (tabla: ${forma.tabla})`)
      }

      /*
       * Las dos formas —lista y tabla— están EN EL DOM a la vez, y solo una
       * se ve. Así que todo lo que se cuente aquí hay que filtrarlo por
       * visibilidad: sin eso, en iPad salían ocho filas donde hay cuatro, y
       * `.first()` daba con el párrafo de la forma oculta.
       */
      const menu = await pagina.evaluate(() => {
        const seVe = (el) => el.getBoundingClientRect().height > 0
        const filas = [...document.querySelectorAll('tbody tr, ul > li')]
          .filter(seVe)
          .filter((f) => /desayuno|media mañana|almuerzo|cena/i.test(f.innerText))
        return {
          filas: filas.length,
          almuerzoCompleto: filas.some((f) =>
            f.innerText.includes('Arroz, frijoles, pechuga de pollo a la plancha'),
          ),
        }
      })
      ok(menu.almuerzoCompleto, 'el ejemplo de menú del almuerzo se lee entero')
      ok(
        menu.filas === 4,
        `una fila por tiempo con algo escrito, sin filas vacías (son ${menu.filas})`,
      )
    }

    /* ---- Nada se desborda ---- */
    {
      const d = await pagina.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      ok(d <= 0, `la página no se desplaza en horizontal (sobra ${d}px)`)
    }

    await pagina.screenshot({
      path: `${SALIDA}/${motor.nombre}-${pantalla.nombre}-miplan.png`,
      fullPage: true,
    })
    await ctx.close()

    /* ============================================================== */
    console.log('\n── 7. Con las cifras apagadas ──')
    /* ============================================================== */
    {
      const a = await abrir(navegador, 'sin-macros', pantalla)
      ok(
        !(await a.pagina.getByText('Cuánto comer').isVisible()),
        'con `mostrar_panel_macros` apagado, la tarjeta de kcal de la vista de siempre no se pinta',
      )
      await irAMiPlan(a.pagina)
      ok(
        !(await a.pagina.getByText('Tu distribución del día').isVisible()),
        'y en «Mi plan» tampoco se pintan las kcal ni los macros',
      )
      ok(
        await a.pagina.getByText('Grupos de alimentos con sus porciones').isVisible(),
        'pero las PORCIONES siguen ahí: es lo que hay que hacer para comer',
      )
      ok(
        await a.pagina.getByRole('heading', { name: 'Ejemplo de menú' }).isVisible(),
        'y el menú también: el interruptor apaga cifras, no el plan',
      )
      await a.pagina.screenshot({
        path: `${SALIDA}/${motor.nombre}-${pantalla.nombre}-sin-macros.png`,
        fullPage: true,
      })
      await a.ctx.close()
    }

    /* ============================================================== */
    console.log('\n── 8. Sin plan y sin menú ──')
    /* ============================================================== */
    {
      const b = await abrir(navegador, 'sin-plan', pantalla)
      ok(
        await b.pagina.getByText('Todavía no tienes plan').isVisible(),
        'sin plan, el mensaje amable de siempre',
      )
      ok(
        !(await b.pagina.getByRole('tab', { name: 'Mi plan' }).isVisible()),
        'y no se ofrecen pestañas de algo que no existe',
      )
      await b.ctx.close()

      const c = await abrir(navegador, 'sin-menu', pantalla)
      await irAMiPlan(c.pagina)
      ok(
        await c.pagina.getByText('Tu nutricionista todavía no ha armado esta parte.').isVisible(),
        'con plan pero sin porciones ni menú, un mensaje amable en vez de una pantalla en blanco',
      )
      await c.ctx.close()
    }
  }
  await navegador.close()
}

matar()
console.log(`\nCapturas en ${SALIDA}`)
console.log(fallos.length === 0 ? '\nTODO BIEN\n' : `\nFALLOS: ${fallos.length}\n${fallos.join('\n')}\n`)
process.exit(fallos.length === 0 ? 0 : 1)
