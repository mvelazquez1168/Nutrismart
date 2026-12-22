/**
 * Elegir una opción TIENE que cambiar el dibujo — R59.
 *
 * ## El defecto que cierra
 *
 * «Color de cabello» no hacía nada. La causa no era el iPad, ni el `#`, ni
 * el nombre de la opción: **Open Peeps no tiene color de cabello**. El
 * editor lo mapeaba a `headContrastColor`, que es un tono de acento usado
 * por **10 de las 48 cabezas**; las otras 38 dibujan el pelo con un `fill`
 * fijo. Y la cabeza de fábrica es una de esas 38.
 *
 * ## Por qué el arnés anterior no lo cazó
 *
 * `verificar-avatar.mjs` toca cuatro categorías y «Color de cabello» no
 * estaba entre ellas. Y su única aserción sobre la vista previa mide la
 * **longitud** del HTML (`> 500`): un avatar que ignora por completo lo que
 * se pulsa pasa esa prueba. Este arnés mide **si el dibujo cambió**.
 *
 * ## Qué comprueba
 *
 * 1. Que la lista escrita de peinados que admiten tono **coincide con la
 *    librería**, derivándola otra vez. Si una actualización la mueve, falla
 *    aquí y no en el celular del paciente.
 * 2. Que en **todas** las categorías, elegir una opción cambia el SVG.
 * 3. Que el caso «este peinado no se tiñe» está **declarado como tal**: el
 *    editor lo dice, y entonces que el dibujo no cambie es lo correcto y no
 *    un fallo.
 * 4. Que con un peinado que SÍ se tiñe, el tono cambia el dibujo.
 * 5. Elegir → ver → **guardar → recargar** en todas las categorías.
 *
 * WebKit (iPad y iPhone) y Chromium, con entrada táctil.
 *
 * `npm run verificar:avatar-categorias -w @nutrismart/web-patient`
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'
import { levantarVite, marcador } from './arnes-vite.mjs'

const SALIDA = mkdtempSync(join(tmpdir(), 'avatar-cat-'))
const { direccion: PAGINA, matar } = await levantarVite('index-avatar.html')
const { fallos, ok } = marcador()

/** Las ocho categorías, con su rótulo tal como se pinta. */
const CATEGORIAS = [
  'Cabello',
  'Expresión',
  'Piel',
  'Tono del cabello',
  'Barba',
  'Lentes',
  'Mascarilla',
  'Color de ropa',
]

const PANTALLAS = [
  { nombre: 'ipad', width: 820, height: 1180 },
  { nombre: 'iphone', width: 390, height: 844 },
]

/** El SVG que se está enseñando en la vista previa del editor. */
const previo = (pagina) =>
  pagina.evaluate(() => {
    const el = document.querySelector('[aria-label^="Vista previa"]')
    return el ? el.innerHTML : ''
  })

/**
 * Abre el editor desde la página del arnés y espera a su rejilla.
 *
 * El arnés tiene dos mitades —«Ejemplos» y «Editor»— y la segunda está tras
 * un botón, igual que en la aplicación: el editor se abre desde el perfil.
 */
async function abrirEditor(pagina) {
  await pagina.getByRole('button', { name: 'Personalizar avatar', exact: true }).click()
  await pagina.locator('[role="tablist"]').waitFor({ timeout: 20_000 })
  await pagina.waitForTimeout(700)
}

/** Pulsa una categoría del editor. */
async function abrirCategoria(pagina, etiqueta) {
  await pagina.getByRole('tab', { name: etiqueta, exact: true }).click()
  await pagina.waitForTimeout(120)
}

/** Los botones de opción de la categoría abierta. */
const opciones = (pagina, etiqueta) =>
  pagina.locator(`[role="group"][aria-label="${etiqueta}"] button`)

/**
 * Una opción que NO sea la que ya está puesta.
 *
 * Pulsar la que ya está elegida no cambia el dibujo, y la prueba lo leería
 * como «elegir no hace nada» — que es justo el defecto que se busca. Pasó:
 * el bloque 3 fallaba porque el bloque 2 ya había dejado puesta la última.
 */
const otraOpcion = (pagina, etiqueta) =>
  pagina.locator(`[role="group"][aria-label="${etiqueta}"] button[aria-pressed="false"]`)

for (const motor of [
  { nombre: 'webkit', lanzar: webkit },
  { nombre: 'chromium', lanzar: chromium },
]) {
  const navegador = await motor.lanzar.launch()

  for (const pantalla of PANTALLAS) {
    console.log(`\n══════ ${motor.nombre} · ${pantalla.nombre} ══════`)
    const ctx = await navegador.newContext({
      viewport: { width: pantalla.width, height: pantalla.height },
      deviceScaleFactor: 2,
      hasTouch: true,
    })
    const pagina = await ctx.newPage()
    await pagina.goto(PAGINA, { waitUntil: 'networkidle' })
    await pagina.waitForFunction(() => !!window.__peeps, { timeout: 20_000 })
    await abrirEditor(pagina)

    /* ============================================================== */
    console.log('\n── 1. La lista escrita coincide con la librería ──')
    /* ============================================================== */
    {
      const comparacion = await pagina.evaluate(async () => {
        const { cargarDibujante, CABEZAS, CABEZAS_CON_COLOR, CONFIG_POR_DEFECTO } = window.__peeps
        const dibujar = await cargarDibujante()
        const derivadas = []
        for (const c of CABEZAS) {
          const a = dibujar({ ...CONFIG_POR_DEFECTO, cabeza: c.v, colorCabello: '2c1b18' })
          const b = dibujar({ ...CONFIG_POR_DEFECTO, cabeza: c.v, colorCabello: 'ecdcbf' })
          if (a !== b) derivadas.push(c.v)
        }
        return {
          derivadas: derivadas.sort(),
          escritas: [...CABEZAS_CON_COLOR].sort(),
          total: CABEZAS.length,
        }
      })

      const coinciden =
        JSON.stringify(comparacion.derivadas) === JSON.stringify(comparacion.escritas)
      ok(
        coinciden,
        coinciden
          ? `la lista escrita coincide con la librería (${comparacion.escritas.length} de ${comparacion.total})`
          : `LA LISTA SE DESFASÓ — librería: ${JSON.stringify(comparacion.derivadas)} · escrita: ${JSON.stringify(comparacion.escritas)}`,
      )
      ok(
        comparacion.derivadas.length > 0 && comparacion.derivadas.length < comparacion.total,
        `no son todas ni ninguna: ${comparacion.derivadas.length} de ${comparacion.total} se tiñen`,
      )
    }

    /* ============================================================== */
    console.log('\n── 2. Elegir cambia el dibujo, categoría por categoría ──')
    /* ============================================================== */
    for (const etiqueta of CATEGORIAS) {
      await abrirCategoria(pagina, etiqueta)
      const botones = opciones(pagina, etiqueta)
      const total = await botones.count()
      ok(total > 1, `«${etiqueta}» ofrece ${total} opciones`)

      const antes = await previo(pagina)
      // Una que no esté ya puesta: pulsar la elegida no cambiaría nada y
      // la prueba lo leería como el defecto que busca.
      await otraOpcion(pagina, etiqueta).last().click()
      await pagina.waitForTimeout(220)
      const despues = await previo(pagina)

      if (etiqueta === 'Tono del cabello') {
        /*
         * El caso declarado. Con un peinado que no se tiñe, que el dibujo
         * NO cambie es lo correcto — pero el editor tiene que decirlo.
         */
        const cabezaActual = await pagina.evaluate(
          () => JSON.parse(localStorage.getItem('arnes-avatar') ?? 'null')?.cabeza ?? null,
        )
        const avisa = await pagina.getByText(/se dibuja con un color fijo/i).isVisible()
        if (avisa) {
          ok(true, `«${etiqueta}»: el peinado puesto no se tiñe, y el editor LO DICE`)
          ok(
            antes === despues,
            'y entonces el dibujo no cambia, que es lo correcto, no un fallo',
          )
        } else {
          ok(
            antes !== despues,
            `«${etiqueta}»: sin aviso, el tono TIENE que cambiar el dibujo (cabeza: ${cabezaActual})`,
          )
        }
      } else {
        ok(antes !== despues, `«${etiqueta}»: elegir una opción cambia el dibujo`)
      }
    }

    /* ============================================================== */
    console.log('\n── 3. Con un peinado que sí se tiñe, el tono funciona ──')
    /* ============================================================== */
    {
      // Se pone a mano una cabeza de las que usan el tono.
      await abrirCategoria(pagina, 'Cabello')
      const indice = await pagina.evaluate(() => {
        const { CABEZAS, CABEZAS_CON_COLOR } = window.__peeps
        return CABEZAS.findIndex((c) => CABEZAS_CON_COLOR.includes(c.v))
      })
      ok(indice >= 0, 'hay al menos un peinado que admite tono en el catálogo')
      await opciones(pagina, 'Cabello').nth(indice).click()
      await pagina.waitForTimeout(200)

      await abrirCategoria(pagina, 'Tono del cabello')
      const sinAviso = !(await pagina.getByText(/se dibuja con un color fijo/i).isVisible())
      ok(sinAviso, 'con ese peinado, el aviso de «color fijo» desaparece')

      const antes = await previo(pagina)
      await otraOpcion(pagina, 'Tono del cabello').first().click()
      await pagina.waitForTimeout(220)
      ok((await previo(pagina)) !== antes, 'y elegir un tono SÍ cambia el cabello del dibujo')
    }

    /* ============================================================== */
    console.log('\n── 4. El punto marca los que se tiñen ──')
    /* ============================================================== */
    {
      await abrirCategoria(pagina, 'Cabello')
      const marcados = await pagina.evaluate(() => {
        const grupo = document.querySelector('[role="group"][aria-label="Cabello"]')
        const botones = [...grupo.querySelectorAll('button')]
        return botones
          .filter((b) => b.querySelector('[data-tine="1"]'))
          .map((b) => b.getAttribute('aria-label'))
      })
      const esperados = await pagina.evaluate(() => window.__peeps.CABEZAS_CON_COLOR.length)
      ok(
        marcados.length === esperados,
        `hay ${marcados.length} peinados marcados con el punto, y se esperaban ${esperados}`,
      )
      ok(
        marcados.every((m) => /admite tono de cabello/.test(m ?? '')),
        'y el punto también va dicho en el nombre, no solo en el color',
      )
    }

    /* ============================================================== */
    console.log('\n── 5. Guardar y recargar, con todas las categorías tocadas ──')
    /* ============================================================== */
    {
      // Se toca una opción de cada categoría antes de guardar.
      for (const etiqueta of CATEGORIAS) {
        await abrirCategoria(pagina, etiqueta)
        await otraOpcion(pagina, etiqueta).first().click()
        await pagina.waitForTimeout(90)
      }
      const antesDeGuardar = await previo(pagina)

      await pagina.getByRole('button', { name: /Guardar/i }).first().click()
      await pagina.waitForTimeout(300)

      const guardado = await pagina.evaluate(() =>
        JSON.parse(localStorage.getItem('arnes-avatar') ?? 'null'),
      )
      ok(guardado !== null, 'lo elegido queda guardado')
      ok(
        guardado && Object.keys(guardado).length === 8,
        `con sus ocho claves: ${guardado ? Object.keys(guardado).join(', ') : '—'}`,
      )

      // Recarga de verdad.
      await pagina.reload({ waitUntil: 'networkidle' })
      await pagina.waitForFunction(() => !!window.__peeps, { timeout: 20_000 })
      await abrirEditor(pagina)

      ok(
        (await previo(pagina)) === antesDeGuardar,
        'y tras recargar vuelve exactamente el mismo dibujo',
      )
    }

    await pagina.screenshot({
      path: `${SALIDA}/${motor.nombre}-${pantalla.nombre}.png`,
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
