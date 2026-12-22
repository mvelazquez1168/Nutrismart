/**
 * La pestaña «Metas» del profesional, en un navegador — R59.
 *
 * Lo que solo existe pintado: que el aviso de «sin publicar» aparezca cuando
 * hay borradores, que las gráficas se dibujen con la escala correcta, que la
 * consulta finalizada no deje escribir, y que lo que se manda al guardar sea
 * lo que se escribió.
 *
 * ## La comprobación que más importa
 *
 * **Que nada proponga una meta.** El formulario nace vacío: sin objetivo
 * precargado, sin fecha sugerida, sin nota de fábrica. Lo que el paciente
 * acabe viendo tiene que haberlo escrito su nutricionista, y una casilla con
 * un número puesto de antemano es media decisión tomada por el sistema.
 *
 * `npm run verificar:metas-pro -w @nutrismart/web-professional`
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'
import { levantarVite, marcador, PANTALLAS } from './arnes-vite.mjs'

const SALIDA = mkdtempSync(join(tmpdir(), 'metas-pro-'))
const { direccion: PAGINA, matar } = await levantarVite('index-metas.html')
const { fallos, ok } = marcador()

async function abrir(navegador, caso, pantalla) {
  const ctx = await navegador.newContext({
    viewport: { width: pantalla.width, height: pantalla.height },
    deviceScaleFactor: 2,
    hasTouch: true,
  })
  const pagina = await ctx.newPage()
  await pagina.goto(`${PAGINA}?caso=${caso}`, { waitUntil: 'networkidle' })
  /*
   * Por el ENCABEZADO, no por el texto.
   *
   * «Metas medibles» aparece también dentro de «Este paciente todavía no
   * tiene metas medibles», así que buscar el texto suelto da dos
   * coincidencias en el escenario vacío y Playwright se planta, con razón.
   */
  await pagina.getByRole('heading', { name: 'Metas medibles' }).waitFor({ timeout: 15_000 })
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
      ok(await pagina.getByText('Peso', { exact: true }).first().isVisible(), 'la meta de peso se ve')
      ok(
        await pagina.getByText(/Bajar hasta/).first().isVisible(),
        'con su dirección y su objetivo escritos',
      )
      ok(await pagina.getByText('60%').isVisible(), 'y su avance: 60 %')
      ok(
        await pagina.getByText(/faltan 4 kg/).isVisible(),
        'y lo que falta, en la unidad de la métrica',
      )

      /* ---- Una meta sin mediciones NO inventa un avance ---- */
      ok(
        await pagina.getByText(/Todavía no hay ninguna medición de esta métrica/).isVisible(),
        'una meta sin mediciones lo dice, en vez de enseñar un 0 %',
      )

      /* ---- De dónde sale el dato ---- */
      const dice = await pagina.evaluate(() => document.body.innerText)
      ok(
        /la misma que la de Prescripción/.test(dice),
        'la pantalla dice que la meta de peso es la misma que la de Prescripción',
      )
    }

    /* ============================================================== */
    console.log('\n── 2. Las gráficas ──')
    /* ============================================================== */
    {
      const svgs = await pagina.evaluate(() =>
        [...document.querySelectorAll('svg[role="img"]')].map((s) => ({
          etiqueta: s.getAttribute('aria-label'),
          lineas: s.querySelectorAll('path').length,
          alto: Math.round(s.getBoundingClientRect().height),
        })),
      )
      ok(svgs.length >= 2, `hay gráficas dibujadas (${svgs.length})`)
      ok(
        svgs.some((s) => /Evolución/.test(s.etiqueta ?? '')),
        'la de evolución, con su texto alternativo',
      )
      ok(
        svgs.some((s) => /Calificaciones por consulta/.test(s.etiqueta ?? '')),
        'y la de calificaciones',
      )
      ok(
        svgs.every((s) => s.alto > 0),
        'todas con alto: ninguna colapsada',
      )

      /* ---- La escala de calificaciones es FIJA de 1 a 10 ---- */
      const ejes = await pagina.evaluate(() => {
        const svg = [...document.querySelectorAll('svg[role="img"]')].find((s) =>
          /Calificaciones/.test(s.getAttribute('aria-label') ?? ''),
        )
        return svg ? [...svg.querySelectorAll('text')].map((t) => t.textContent) : []
      })
      ok(
        ejes.includes('1') && ejes.includes('10'),
        `el eje va de 1 a 10 siempre, no del mínimo al máximo (${ejes.filter((e) => /^\d+$/.test(e ?? '')).join(', ')})`,
      )
    }

    /* ============================================================== */
    console.log('\n── 3. Nada propone una meta ──')
    /* ============================================================== */
    {
      const formulario = await pagina.evaluate(() => {
        const objetivo = [...document.querySelectorAll('input[type=number]')].at(-1)
        const fecha = [...document.querySelectorAll('input[type=date]')].at(-1)
        const nota = [...document.querySelectorAll('input[placeholder*="Nota para el paciente"]')][0]
        return {
          objetivo: objetivo ? objetivo.value : null,
          fecha: fecha ? fecha.value : null,
          nota: nota ? nota.value : null,
        }
      })
      ok(formulario.objetivo === '', 'el objetivo nace VACÍO: nadie sugiere un número')
      ok(formulario.fecha === '', 'la fecha nace vacía')
      ok(formulario.nota === '', 'y la nota también: sin consejos de fábrica')
    }

    /* ============================================================== */
    console.log('\n── 4. Lo que se manda es lo que se escribió ──')
    /* ============================================================== */
    {
      await pagina.evaluate(() => {
        window.__METAS__ = []
      })
      const objetivo = pagina.locator('input[type=number]').last()
      await objetivo.fill('78.5')
      await pagina.getByRole('button', { name: 'Guardar meta' }).click()
      await pagina.waitForTimeout(250)

      const mandado = await pagina.evaluate(() => window.__METAS__ ?? [])
      const m = mandado.find((x) => x.tipo === 'cuantitativa')
      ok(m !== undefined, 'se intentó guardar')
      ok(m?.datos?.valorObjetivo === 78.5, `con el objetivo escrito (${m?.datos?.valorObjetivo})`)
      ok(
        m?.datos?.consultaId === '00000000-0000-0000-0000-0000000000c1',
        'y atado a la consulta: así se publica al finalizarla',
      )
      ok(m?.datos?.nota === null, 'sin nota, la nota va null y no cadena vacía')
    }

    /* ============================================================== */
    console.log('\n── 5. El paciente no se califica: lo hace ella ──')
    /* ============================================================== */
    {
      const dice = await pagina.evaluate(() => document.body.innerText)
      ok(
        /Las califica .*el profesional/i.test(dice.replace(/\s+/g, ' ')),
        'la pantalla dice quién califica',
      )
      ok(
        /nunca se califica a sí mismo/i.test(dice),
        'y dice explícitamente que el paciente no',
      )

      await pagina.evaluate(() => {
        window.__METAS__ = []
      })
      // Un 7 a «Motivación».
      await pagina.getByRole('button', { name: '7', exact: true }).first().click()
      await pagina.waitForTimeout(250)
      const mandado = await pagina.evaluate(() => window.__METAS__ ?? [])
      const c = mandado.find((x) => x.tipo === 'calificar')
      ok(c !== undefined, 'calificar manda la calificación')
      ok(c?.calificaciones?.[0]?.valor === 7, `con el valor pulsado (${c?.calificaciones?.[0]?.valor})`)
    }

    /* ============================================================== */
    console.log('\n── 6. Los dos interruptores son cosas distintas ──')
    /* ============================================================== */
    {
      const casillas = await pagina.evaluate(() =>
        [...document.querySelectorAll('input[type=checkbox]')].map((c) => ({
          etiqueta: c.closest('label')?.innerText.trim(),
          marcada: c.checked,
        })),
      )
      ok(
        casillas.some((c) => /Calificar en cada consulta/.test(c.etiqueta ?? '')),
        'está el de «calificar en cada consulta»',
      )
      ok(
        casillas.some((c) => /Visible para el paciente/.test(c.etiqueta ?? '')),
        'y el de «visible para el paciente»',
      )
      const visibles = casillas.filter((c) => /Visible/.test(c.etiqueta ?? ''))
      ok(
        visibles.some((c) => c.marcada) && visibles.some((c) => !c.marcada),
        'y son independientes: una meta visible y otra no, calificándose las dos',
      )
    }

    await pagina.screenshot({
      path: `${SALIDA}/${motor.nombre}-${pantalla.nombre}-metas.png`,
      fullPage: true,
    })
    await ctx.close()

    /* ============================================================== */
    console.log('\n── 7. El aviso de publicación ──')
    /* ============================================================== */
    {
      const a = await abrir(navegador, 'borrador', pantalla)
      ok(
        await a.pagina.getByText(/meta sin publicar/).isVisible(),
        'con un borrador, se avisa de que el paciente todavía no la ve',
      )
      ok(
        await a.pagina.getByText(/cuando finalices esta consulta/).isVisible(),
        'y se dice cuándo la verá',
      )
      ok(
        await a.pagina.getByText('sin publicar').nth(1).isVisible(),
        'y la meta concreta lleva su propia marca',
      )
      await a.ctx.close()

      const b = await abrir(navegador, 'completo', pantalla)
      ok(
        !(await b.pagina.getByText(/metas? sin publicar/).isVisible()),
        'sin borradores, no se avisa de nada',
      )
      await b.ctx.close()
    }

    /* ============================================================== */
    console.log('\n── 8. Consulta finalizada: se mira, no se escribe ──')
    /* ============================================================== */
    {
      const c = await abrir(navegador, 'bloqueada', pantalla)
      ok(
        !(await c.pagina.getByRole('button', { name: 'Guardar meta' }).isVisible()),
        'no se ofrece fijar metas en una consulta cerrada',
      )
      ok(
        !(await c.pagina.getByRole('button', { name: 'Lograda' }).first().isVisible()),
        'ni cerrarlas',
      )
      ok(
        await c.pagina.getByText('Peso', { exact: true }).first().isVisible(),
        'pero lo registrado se sigue viendo',
      )
      const casillas = await c.pagina.evaluate(() =>
        [...document.querySelectorAll('input[type=checkbox]')].every((x) => x.disabled),
      )
      ok(casillas, 'y los interruptores quedan apagados')
      await c.ctx.close()
    }

    /* ============================================================== */
    console.log('\n── 9. Un paciente sin metas ──')
    /* ============================================================== */
    {
      const d = await abrir(navegador, 'vacio', pantalla)
      ok(
        await d.pagina.getByText(/todavía no tiene metas medibles/i).isVisible(),
        'se dice que no hay, sin inventar una lista vacía',
      )
      ok(
        await d.pagina.getByText(/Elige del catálogo/).isVisible(),
        'y se ofrece el catálogo para empezar',
      )
      await d.ctx.close()
    }
  }
  await navegador.close()
}

matar()
console.log(`\nCapturas en ${SALIDA}`)
console.log(fallos.length === 0 ? '\nTODO BIEN\n' : `\nFALLOS: ${fallos.length}\n${fallos.join('\n')}\n`)
process.exit(fallos.length === 0 ? 0 : 1)
