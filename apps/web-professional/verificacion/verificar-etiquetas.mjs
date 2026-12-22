/**
 * Cada alergia es UNA palabra, nunca una frase — R59.
 *
 * El caso real: al escribir o pegar «Ajo Cebolla Gluten Picante Pimienta»
 * quedaba UNA etiqueta con las cinco palabras.
 *
 * ## Por qué hay un caso que no usa el teclado
 *
 * El corte vive en `onChange` y no en `onKeyDown` por el iPad: el teclado
 * en pantalla de iOS entrega la escritura como composición —el `keydown`
 * llega con `key: "Unidentified"` y el carácter real solo aparece en el
 * valor del campo—, así que cortar al pulsar la tecla funcionaba con
 * teclado físico y no hacía nada en la tableta.
 *
 * Playwright no emula el teclado de iOS, pero sí permite reproducir el
 * síntoma: `fill()` pone el valor y dispara `input` SIN pasar por
 * `keydown`, que es exactamente lo que hace la composición. El bloque 6
 * usa eso, y es el que fallaría si alguien devolviera la lógica a
 * `onKeyDown`.
 *
 * Se corre en WebKit y Chromium: el campo se usa en el iPad.
 *
 * `npm run verificar:etiquetas -w @nutrismart/web-professional`
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'
import { levantarVite, marcador } from './arnes-vite.mjs'

const SALIDA = mkdtempSync(join(tmpdir(), 'etiquetas-'))
const { direccion: PAGINA, matar } = await levantarVite('index-campos.html')
const { fallos, ok } = marcador()

/** Las etiquetas que se ven ahora mismo en un campo de chips. */
const etiquetas = (pagina, campoId) =>
  pagina.evaluate((id) => {
    const input = document.getElementById(id)
    if (!input) return null
    const caja = input.parentElement
    return [...caja.querySelectorAll('span')]
      .filter((s) => s.querySelector('button[aria-label^="Quitar"]'))
      .map((s) => s.textContent.replace(/×\s*$/, '').trim())
  }, campoId)

/** Lo que queda escrito a medias en el campo. */
const borrador = (pagina, campoId) =>
  pagina.evaluate((id) => document.getElementById(id).value, campoId)

for (const motor of [
  { nombre: 'webkit', lanzar: webkit },
  { nombre: 'chromium', lanzar: chromium },
]) {
  const navegador = await motor.lanzar.launch()
  console.log(`\n══════ ${motor.nombre} ══════`)

  /** Abre el modal limpio. Cada bloque parte de cero: las etiquetas se
      acumulan y un bloque que herede las del anterior no prueba nada. */
  async function abrir(ancho = 1180, alto = 820) {
    const ctx = await navegador.newContext({
      viewport: { width: ancho, height: alto },
      deviceScaleFactor: 2,
      hasTouch: true,
    })
    const pagina = await ctx.newPage()
    await pagina.goto(`${PAGINA}?caso=paciente`, { waitUntil: 'networkidle' })
    await pagina.locator('#alergias').waitFor()
    return { ctx, pagina }
  }

  /* ---------------------------------------------------------------- */
  console.log('\n── 1. Escribir con Espacio y con Enter ──')
  /* ---------------------------------------------------------------- */
  {
    const { ctx, pagina } = await abrir()
    const campo = pagina.locator('#alergias')
    await campo.click()
    await campo.type('ajo')
    await campo.press('Space')
    await campo.type('cebolla')
    await campo.press('Enter')

    const e = await etiquetas(pagina, 'alergias')
    ok(JSON.stringify(e) === JSON.stringify(['ajo', 'cebolla']), `dos etiquetas: ${JSON.stringify(e)}`)
    ok((await borrador(pagina, 'alergias')) === '', 'el campo queda vacío tras confirmar')
    await ctx.close()
  }

  /* ---------------------------------------------------------------- */
  console.log('\n── 2. Pegar cinco palabras da cinco etiquetas ──')
  /* ---------------------------------------------------------------- */
  {
    const { ctx, pagina } = await abrir()
    const campo = pagina.locator('#alergias')
    await campo.click()
    // Pegado de verdad: se escribe en el portapapeles y se pulsa pegar.
    await pagina.evaluate(() => {
      const dt = new DataTransfer()
      dt.setData('text', 'Ajo Cebolla Gluten Picante Pimienta')
      document
        .getElementById('alergias')
        .dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    })
    await pagina.waitForTimeout(100)

    const e = await etiquetas(pagina, 'alergias')
    ok(e?.length === 5, `cinco etiquetas, no una frase: ${JSON.stringify(e)}`)
    ok(
      JSON.stringify(e) ===
        JSON.stringify(['Ajo', 'Cebolla', 'Gluten', 'Picante', 'Pimienta']),
      'cada palabra, tal como se escribió',
    )
    ok(
      (await borrador(pagina, 'alergias')) === '',
      'la última palabra TAMBIÉN es etiqueta, no se queda a medias',
    )
    await ctx.close()
  }

  /* ---------------------------------------------------------------- */
  console.log('\n── 3. Separadores mezclados ──')
  /* ---------------------------------------------------------------- */
  {
    const { ctx, pagina } = await abrir()
    await pagina.locator('#alergias').click()
    await pagina.evaluate(() => {
      const dt = new DataTransfer()
      dt.setData('text', 'Maní,  Nuez;Camarón\nSoya\t Kiwi')
      document
        .getElementById('alergias')
        .dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    })
    await pagina.waitForTimeout(100)

    const e = await etiquetas(pagina, 'alergias')
    ok(
      JSON.stringify(e) === JSON.stringify(['Maní', 'Nuez', 'Camarón', 'Soya', 'Kiwi']),
      `coma, punto y coma, salto de línea, tabulador y espacios de más: ${JSON.stringify(e)}`,
    )
    ok(!e?.some((x) => x === ''), 'ninguna etiqueta vacía entre dos separadores seguidos')
    await ctx.close()
  }

  /* ---------------------------------------------------------------- */
  console.log('\n── 4. Repetidas: ni mayúsculas ni acentos cuentan ──')
  /* ---------------------------------------------------------------- */
  {
    const { ctx, pagina } = await abrir()
    await pagina.locator('#alergias').click()
    await pagina.evaluate(() => {
      const dt = new DataTransfer()
      dt.setData('text', 'Ají aji AJÍ ají Piña pina')
      document
        .getElementById('alergias')
        .dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    })
    await pagina.waitForTimeout(100)

    const e = await etiquetas(pagina, 'alergias')
    ok(
      JSON.stringify(e) === JSON.stringify(['Ají', 'Piña']),
      `cuatro «ají» y dos «piña» dan dos etiquetas: ${JSON.stringify(e)}`,
    )
    ok(e?.[0] === 'Ají', 'gana la primera forma escrita, con su acento')
    await ctx.close()
  }

  /* ---------------------------------------------------------------- */
  console.log('\n── 5. Quitar: la «x», el retroceso y «+ Ninguna» ──')
  /* ---------------------------------------------------------------- */
  {
    const { ctx, pagina } = await abrir()
    const campo = pagina.locator('#alergias')
    await campo.click()
    await campo.type('ajo cebolla gluten ')

    ok((await etiquetas(pagina, 'alergias')).length === 3, 'tres etiquetas de partida')

    // Retroceso con el campo vacío borra la última.
    await campo.press('Backspace')
    let e = await etiquetas(pagina, 'alergias')
    ok(
      JSON.stringify(e) === JSON.stringify(['ajo', 'cebolla']),
      `el retroceso borra la última: ${JSON.stringify(e)}`,
    )

    // La «x» de la primera.
    await pagina.locator('button[aria-label="Quitar ajo"]').click()
    e = await etiquetas(pagina, 'alergias')
    ok(JSON.stringify(e) === JSON.stringify(['cebolla']), `la «x» quita la suya: ${JSON.stringify(e)}`)

    // «+ Ninguna».
    await pagina.getByRole('button', { name: '+ Ninguna' }).click()
    e = await etiquetas(pagina, 'alergias')
    ok(e.includes('Ninguna'), `«+ Ninguna» sigue funcionando: ${JSON.stringify(e)}`)
    await ctx.close()
  }

  /* ---------------------------------------------------------------- */
  console.log('\n── 6. Sin pasar por el teclado (el caso del iPad) ──')
  /* ---------------------------------------------------------------- */
  {
    const { ctx, pagina } = await abrir()
    /*
     * `fill()` pone el valor y dispara `input` sin `keydown`, igual que la
     * composición del teclado táctil de iOS. Si el corte volviera a
     * `onKeyDown`, aquí quedaría una sola etiqueta con las tres palabras.
     */
    await pagina.locator('#alergias').fill('ajo cebolla gluten')
    await pagina.waitForTimeout(100)

    const e = await etiquetas(pagina, 'alergias')
    ok(
      JSON.stringify(e) === JSON.stringify(['ajo', 'cebolla']),
      `se cortan las completas sin tocar una tecla: ${JSON.stringify(e)}`,
    )
    ok(
      (await borrador(pagina, 'alergias')) === 'gluten',
      'la palabra a medias se queda escribiéndose, no se confirma sola',
    )
    await ctx.close()
  }

  /* ---------------------------------------------------------------- */
  console.log('\n── 7. Diagnósticos NO cambia ──')
  /* ---------------------------------------------------------------- */
  {
    const { ctx, pagina } = await abrir()
    const campo = pagina.locator('#diagnosticos')
    await campo.click()
    await campo.type('Diabetes tipo 2')
    await campo.press('Enter')

    const e = await etiquetas(pagina, 'diagnosticos')
    ok(
      JSON.stringify(e) === JSON.stringify(['Diabetes tipo 2']),
      `un diagnóstico de tres palabras sigue siendo UNA etiqueta: ${JSON.stringify(e)}`,
    )
    await ctx.close()
  }

  /* ---------------------------------------------------------------- */
  console.log('\n── 8. El texto de ayuda dice la regla ──')
  /* ---------------------------------------------------------------- */
  {
    const { ctx, pagina } = await abrir(390, 844)
    const ayuda = await pagina.evaluate(() => {
      const campo = document.getElementById('alergias')
      const bloque = campo.closest('div.flex.min-w-0.flex-col')
      return bloque ? bloque.innerText : ''
    })
    ok(/una palabra/i.test(ayuda), `la ayuda nombra la regla nueva: «${ayuda.replace(/\n/g, ' · ')}»`)
    ok(/espacio/i.test(ayuda), 'la ayuda menciona el Espacio como separador')
    ok(/ninguna/i.test(ayuda), 'la ayuda conserva el aviso de «Ninguna»')

    await pagina.locator('#alergias').fill('ajo cebolla gluten picante ')
    await pagina.waitForTimeout(100)
    await pagina.screenshot({ path: `${SALIDA}/${motor.nombre}-etiquetas-390.png`, fullPage: true })
    await ctx.close()
  }

  /* ---------------------------------------------------------------- */
  console.log('\n── 9. Guardar: van cinco alergias, no una frase ──')
  /* ---------------------------------------------------------------- */
  {
    const { ctx, pagina } = await abrir()
    await pagina.locator('#nombre').fill('Paciente de prueba')
    await pagina.locator('#alergias').click()
    await pagina.evaluate(() => {
      const dt = new DataTransfer()
      dt.setData('text', 'Ajo Cebolla Gluten Picante Pimienta')
      document
        .getElementById('alergias')
        .dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    })
    await pagina.getByRole('button', { name: 'Crear paciente' }).click()
    await pagina.waitForFunction(() => window.__ENVIADO__ !== undefined, { timeout: 5000 })

    const enviado = await pagina.evaluate(() => window.__ENVIADO__)
    ok(
      enviado.alergias.length === 5,
      `el formulario manda CINCO alergias: ${JSON.stringify(enviado.alergias)}`,
    )
    ok(
      !enviado.alergias.some((a) => a.includes(' ')),
      'ninguna de las cinco lleva un espacio dentro',
    )
    await ctx.close()
  }

  /* ---------------------------------------------------------------- */
  console.log('\n── 10. Reabrir: lo guardado se ve igual, frases incluidas ──')
  /* ---------------------------------------------------------------- */
  {
    const ctx = await navegador.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true })
    const pagina = await ctx.newPage()
    await pagina.goto(`${PAGINA}?caso=reabierto`, { waitUntil: 'networkidle' })
    await pagina.locator('#alergias').waitFor()

    const e = await etiquetas(pagina, 'alergias')
    ok(e.length === 6, `vuelven las seis etiquetas guardadas: ${JSON.stringify(e)}`)
    ok(
      JSON.stringify(e.slice(0, 5)) ===
        JSON.stringify(['Ajo', 'Cebolla', 'Gluten', 'Picante', 'Pimienta']),
      'las cinco palabras, una por etiqueta',
    )
    /*
     * El dato viejo NO se toca. Una alergia guardada como frase antes de
     * esta regla se sigue viendo entera: la regla manda al AÑADIR, no al
     * mostrar. Partirla al abrir la ficha sería reescribir el expediente
     * de alguien sin que nadie lo pidiera.
     */
    ok(
      e[5] === 'Penicilina en jarabe',
      `una alergia guardada como frase se ve entera: «${e[5]}»`,
    )
    await pagina.locator('button[aria-label="Quitar Penicilina en jarabe"]').click()
    ok(
      (await etiquetas(pagina, 'alergias')).length === 5,
      'y se puede quitar con su «x», como cualquier otra',
    )
    await ctx.close()
  }

  await navegador.close()
}

matar()
console.log(`\nCapturas en ${SALIDA}`)
console.log(fallos.length === 0 ? '\nTODO BIEN\n' : `\nFALLOS: ${fallos.length}\n${fallos.join('\n')}\n`)
process.exit(fallos.length === 0 ? 0 : 1)
