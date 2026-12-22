/**
 * «Sin equivalencia»: la insignia cuenta y la pantalla LISTA — R48.
 *
 * El fallo que esto cierra: tras analizar, la fila enseñaba «1 alimento sin
 * equivalencia» y no decía cuál. Los nombres estaban en el `title` del
 * badge, y en una tableta no hay hover que valga.
 *
 * ## Qué comprueba, y por qué asi
 *
 * El arnés NO compara contra una lista escrita a mano: lee lo que el
 * «servidor» reportó (`window.__ANALISIS__`, que publica el stub) y exige
 * que CADA nombre aparezca en la fila. Con una lista fija, la prueba
 * seguiría pasando el día que la pantalla liste cuatro de cinco; asi no.
 *
 * Esa es la invariante que pidió el reporte: *si el análisis reporta
 * alimentos sin equivalencia y la pantalla no los lista, esto falla*.
 *
 * ## Por qué WebKit y no solo Chromium
 *
 * La pantalla se usa en un iPad. Chromium y WebKit no maquetan igual una
 * celda de tabla con texto largo, y el fallo original era justamente de
 * «no se ve»: comprobarlo en el motor equivocado no comprueba nada. Se
 * corren los dos, en las dos orientaciones del iPad y en un celular.
 *
 * Monta el componente REAL (`TablaDietetica`) con `api/registroDietetico` y
 * el aviso de cambios sin guardar sustituidos (ver `vite.verificar.config.ts`).
 * Todo lo demás —las filas, las insignias, el botón— es lo que se publica.
 *
 * `npm run verificar:sin-equivalencia -w @nutrismart/web-professional`
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'
import { levantarVite, marcador, PANTALLAS } from './arnes-vite.mjs'

const SALIDA = mkdtempSync(join(tmpdir(), 'sin-equivalencia-'))
const { direccion: PAGINA, matar } = await levantarVite('index-dietetico.html')
const { fallos, ok } = marcador()

/** Las dos pestañas que comparten `TablaDietetica`. */
const SECCIONES = [
  { clave: 'consumo_usual', etiqueta: 'Consumo usual' },
  { clave: 'recordatorio_24h', etiqueta: 'Recordatorio 24 h' },
]

/**
 * De `tiempo_comida` al rótulo de la primera columna.
 *
 * Copiados LETRA A LETRA de `TIEMPOS` en `TablaDietetica.tsx`, minúsculas
 * incluidas («Merienda tarde», no «Merienda Tarde»): la fila se busca por
 * el texto de su primera celda, y un rótulo que no coincide da «la fila no
 * existe», que manda a buscar el fallo donde no está.
 */
const ROTULO = {
  desayuno: 'Desayuno',
  merienda_manana: 'Merienda Mañana',
  almuerzo: 'Almuerzo',
  merienda_tarde: 'Merienda tarde',
  cena: 'Cena',
  colacion_nocturna: 'Colación nocturna',
}

/**
 * Lo que se ve en la fila de un tiempo de comida.
 *
 * Se lee del DOM real y no del estado de React: lo que importa es si el
 * nombre está delante de los ojos del profesional.
 */
async function leerFila(pagina, seccion, rotulo) {
  return pagina.evaluate(
    ([seccion, rotulo]) => {
      const raiz = document.querySelector(`[data-arnes="${seccion}"]`)
      if (!raiz) return null
      const tr = [...raiz.querySelectorAll('tbody tr')].find(
        (f) => f.querySelector('td')?.textContent?.trim() === rotulo,
      )
      if (!tr) return null
      const celda = tr.querySelectorAll('td')[2]
      const insignia = [...tr.querySelectorAll('span')].find((s) =>
        /alimentos? sin equivalencia/.test(s.textContent ?? ''),
      )
      const parrafo = [...celda.querySelectorAll('p')].find((p) =>
        /No encontrado en la lista de intercambios/.test(p.textContent ?? ''),
      )
      const visible = (el) => {
        if (!el) return false
        const r = el.getBoundingClientRect()
        const cs = getComputedStyle(el)
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'
      }
      return {
        hayInsignia: !!insignia,
        textoInsignia: insignia?.textContent?.trim() ?? null,
        // El número que canta la insignia, para contrastarlo con la lista.
        numeroInsignia: insignia
          ? Number((insignia.textContent ?? '').match(/\d+/)?.[0] ?? (/^1 alimento /.test(insignia.textContent.trim()) ? 1 : NaN))
          : null,
        hayParrafo: !!parrafo,
        parrafoVisible: visible(parrafo),
        textoParrafo: parrafo?.textContent?.trim() ?? '',
        textoCelda: celda.innerText,
      }
    },
    [seccion, rotulo],
  )
}

/** ¿Se sale algo del ancho de la ventana? (el fallo se reportó en iPad) */
const desborde = (pagina) =>
  pagina.evaluate(() => ({
    documento: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }))

for (const motor of [
  { nombre: 'webkit', lanzar: webkit },
  { nombre: 'chromium', lanzar: chromium },
]) {
  const navegador = await motor.lanzar.launch()
  for (const pantalla of PANTALLAS) {
    console.log(`\n── ${motor.nombre} · ${pantalla.nombre} (${pantalla.width}×${pantalla.height}) ──`)
    const ctx = await navegador.newContext({
      viewport: { width: pantalla.width, height: pantalla.height },
      deviceScaleFactor: 2,
      // Tableta: sin ratón. Es lo que invalidaba el `title` del badge.
      hasTouch: true,
    })
    const pagina = await ctx.newPage()
    await pagina.goto(PAGINA, { waitUntil: 'networkidle' })
    await pagina.waitForSelector('[data-arnes="consumo_usual"] tbody tr')

    // Lo que el «servidor» va a reportar. La prueba se construye con esto.
    const analisis = await pagina.evaluate(() => window.__ANALISIS__)
    ok(
      analisis && Object.keys(analisis).length > 0,
      `el stub reporta alimentos sin equivalencia (${Object.keys(analisis ?? {}).length} tiempos)`,
    )

    /* ---- Antes de analizar no hay ni insignia ni lista ---- */
    const previa = await leerFila(pagina, 'consumo_usual', ROTULO['desayuno'])
    ok(previa && !previa.hayInsignia, 'sin analizar no hay insignia de «sin equivalencia»')
    ok(previa && !previa.hayParrafo, 'sin analizar tampoco hay lista: no se inventa un aviso')
    await pagina.screenshot({
      path: `${SALIDA}/${motor.nombre}-${pantalla.nombre}-antes.png`,
      fullPage: true,
    })

    for (const seccion of SECCIONES) {
      /*
       * Se pulsa «Analizar IA» en UNA fila: `/calcular` devuelve el
       * registro entero, asi que la respuesta hidrata las seis.
       */
      await pagina
        .locator(`[data-arnes="${seccion.clave}"] tbody tr`, { hasText: ROTULO['desayuno'] })
        .getByRole('button', { name: /Analizar IA|Re-analizar/ })
        .click()
      await pagina
        .locator(`[data-arnes="${seccion.clave}"]`)
        .getByText(/alimentos? sin equivalencia/)
        .first()
        .waitFor({ timeout: 10_000 })

      for (const [tiempo, esperado] of Object.entries(analisis)) {
        const rotulo = ROTULO[tiempo]
        const fila = await leerFila(pagina, seccion.clave, rotulo)
        const etiqueta = `${seccion.etiqueta} · ${rotulo}`

        ok(fila !== null, `${etiqueta}: la fila existe`)
        if (!fila) continue

        ok(fila.hayInsignia, `${etiqueta}: la insignia aparece («${fila.textoInsignia}»)`)

        /* ---- LA invariante del reporte ---- */
        ok(
          fila.hayParrafo,
          `${etiqueta}: hay ${esperado.noEncontrado.length} sin equivalencia y la pantalla LOS LISTA`,
        )
        ok(fila.parrafoVisible, `${etiqueta}: la lista se ve de verdad (no es texto oculto)`)

        const faltan = esperado.noEncontrado.filter((n) => !fila.textoParrafo.includes(n))
        ok(
          faltan.length === 0,
          `${etiqueta}: se listan los ${esperado.noEncontrado.length} nombres tal como se interpretaron${
            faltan.length ? ` — faltan: ${faltan.join(' | ')}` : ''
          }`,
        )

        /* ---- El número de la insignia y la lista coinciden ---- */
        const listados = esperado.noEncontrado.filter((n) => fila.textoParrafo.includes(n)).length
        ok(
          fila.numeroInsignia === listados,
          `${etiqueta}: la insignia dice ${fila.numeroInsignia} y se listan ${listados}`,
        )

        /* ---- Nada del análisis se cuela en la lista ---- */
        const reconocidosFiltrados = esperado.reconocidos.filter((r) =>
          fila.textoParrafo.includes(r),
        )
        ok(
          reconocidosFiltrados.length === 0,
          `${etiqueta}: la lista solo trae los que faltaron, no los clasificados`,
        )
      }
    }

    /* ---- Se ve bien: nada se sale del ancho de la ventana ---- */
    const d = await desborde(pagina)
    ok(
      d.documento <= 0,
      `la página no se desplaza en horizontal (sobra ${d.documento}px)`,
    )

    await pagina.screenshot({
      path: `${SALIDA}/${motor.nombre}-${pantalla.nombre}-despues.png`,
      fullPage: true,
    })
    await ctx.close()
  }
  await navegador.close()
}

matar()
console.log(`\nCapturas en ${SALIDA}`)
console.log(fallos.length === 0 ? '\nTODO BIEN\n' : `\nFALLOS: ${fallos.length}\n${fallos.join('\n')}\n`)
process.exit(fallos.length === 0 ? 0 : 1)
