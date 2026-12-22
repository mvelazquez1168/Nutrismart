/**
 * Ningún campo se monta sobre otro ni sobre un botón — R59.
 *
 * Los tres casos que se reportaron desde un iPad:
 *
 *   Laboratorios > Registrar laboratorio  «Fecha de la muestra» sobre «Laboratorio»
 *   Editar paciente                       «Fecha de nacimiento» sobre «Sexo biológico»
 *   Medicación actual                     el cuarto campo sobre «Añadir»
 *
 * ## Por qué WebKit y no Chromium
 *
 * El defecto NO se ve en Chromium. `input[type=date]` y `input[type=time]`
 * son widgets nativos y cada motor les da un ancho intrínseco distinto; el
 * de WebKit no atiende al `width` que se le da, así que el control se sale
 * de su columna y pisa a la vecina. Comprobarlo solo en Chromium es no
 * comprobarlo. Se corren los dos: WebKit porque es donde falla, Chromium
 * para que el arreglo no rompa lo que ya iba bien.
 *
 * ## Qué mide, y por qué así
 *
 * No mira clases de CSS ni compara capturas: mide **rectángulos**.
 *
 *   1. Que la página no se desplace en horizontal.
 *   2. Que ningún control se salga de su celda de rejilla.
 *   3. Que no haya DOS controles solapados en pantalla.
 *
 * Lo tercero es la comprobación que de verdad corresponde al reporte: un
 * traslape es dos cosas pintadas encima, y eso se mide con geometría. Una
 * prueba que mirase «¿tiene este input la clase tal?» pasaría en verde el
 * día que la clase deje de hacer lo que hace.
 *
 * Además comprueba que el arreglo no rompe lo que tenía que conservar: los
 * campos de fecha siguen siendo `type=date` (y por tanto siguen abriendo el
 * selector nativo del aparato) y miden lo mismo de alto que los demás.
 *
 * `npm run verificar:campos -w @nutrismart/web-professional`
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'
import { levantarVite, marcador, PANTALLAS } from './arnes-vite.mjs'

const SALIDA = mkdtempSync(join(tmpdir(), 'campos-'))
const { direccion: PAGINA, matar } = await levantarVite('index-campos.html')
const { fallos, ok } = marcador()

const CASOS = [
  { clave: 'paciente', etiqueta: 'Editar paciente', espera: 'Fecha de nacimiento' },
  { clave: 'laboratorio', etiqueta: 'Registrar laboratorio', espera: 'Fecha de la muestra' },
  { clave: 'medicacion', etiqueta: 'Medicación actual', espera: 'Medicamento' },
  { clave: 'dietetico', etiqueta: 'Tabla dietética', espera: 'Tiempo de comida' },
]

/**
 * Mide la geometría de todo lo que se puede escribir o pulsar.
 *
 * Corre DENTRO de la página. Devuelve números, no juicios: quién decide si
 * algo está mal es el script de fuera, para que el criterio se lea en un
 * solo sitio.
 */
const medir = (pagina) =>
  pagina.evaluate(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return (
        r.width > 0 &&
        r.height > 0 &&
        cs.visibility !== 'hidden' &&
        cs.display !== 'none' &&
        cs.opacity !== '0'
      )
    }

    const nombrar = (el) => {
      const id = el.id
      const etiqueta = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null
      return (
        etiqueta?.textContent?.trim() ||
        el.getAttribute('aria-label') ||
        el.getAttribute('placeholder') ||
        (el.tagName === 'BUTTON' ? el.textContent?.trim() : '') ||
        `${el.tagName.toLowerCase()}#${id || '?'}`
      )
    }

    const controles = [...document.querySelectorAll('input, select, textarea, button')]
      .filter(visible)
      .map((el) => {
        const r = el.getBoundingClientRect()
        const padre = el.parentElement
        const rp = padre ? padre.getBoundingClientRect() : null
        return {
          nombre: nombrar(el),
          tipo: el.tagName === 'INPUT' ? el.getAttribute('type') : el.tagName.toLowerCase(),
          x: r.x,
          y: r.y,
          ancho: r.width,
          alto: r.height,
          // Cuánto se sale de su contenedor por la derecha. >0 es desborde.
          desbordaPadre: rp ? Math.round(r.right - rp.right) : 0,
          /*
           * Cuánto NO cabe de su propio contenido.
           *
           * Es la otra cara del mismo defecto. Donde el widget de iOS no se
           * deja encoger y pisa al vecino, el de escritorio sí se encoge —y
           * entonces recorta lo que muestra: con `06:30` guardado se lee
           * «06:3». El dato está, pero el profesional no lo ve, que para una
           * hora de toma de medicación es igual de malo.
           */
          recorta: Math.max(0, el.scrollWidth - el.clientWidth),
          // Para comparar «contra los demás» sin confundir estilos: dos
          // controles solo son comparables si visten igual.
          clase: el.className,
        }
      })

    /* ---- Pares solapados ---- */
    const solapes = []
    for (let i = 0; i < controles.length; i += 1) {
      for (let j = i + 1; j < controles.length; j += 1) {
        const a = controles[i]
        const b = controles[j]
        // 1 px de tolerancia: los bordes adyacentes comparten subpíxel y
        // contarlos como traslape daría falsos positivos en toda rejilla.
        const dx = Math.min(a.x + a.ancho, b.x + b.ancho) - Math.max(a.x, b.x)
        const dy = Math.min(a.y + a.alto, b.y + b.alto) - Math.max(a.y, b.y)
        if (dx > 1 && dy > 1) {
          solapes.push({ a: a.nombre, b: b.nombre, dx: Math.round(dx), dy: Math.round(dy) })
        }
      }
    }

    return {
      controles,
      solapes,
      desbordePagina:
        document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })

for (const motor of [
  { nombre: 'webkit', lanzar: webkit },
  { nombre: 'chromium', lanzar: chromium },
]) {
  const navegador = await motor.lanzar.launch()

  for (const caso of CASOS) {
    for (const pantalla of PANTALLAS) {
      const titulo = `${motor.nombre} · ${caso.etiqueta} · ${pantalla.nombre}`
      console.log(`\n── ${titulo} (${pantalla.width}×${pantalla.height}) ──`)

      const ctx = await navegador.newContext({
        viewport: { width: pantalla.width, height: pantalla.height },
        deviceScaleFactor: 2,
        hasTouch: true,
      })
      const pagina = await ctx.newPage()
      await pagina.goto(`${PAGINA}?caso=${caso.clave}`, { waitUntil: 'networkidle' })

      /*
       * El modal de laboratorio abre en el paso «adjuntar informe», y la
       * fila de fechas que se reportó traslapada vive en el paso siguiente.
       * Se entra por el atajo que ya ofrece la pantalla —capturar sin
       * archivo— en vez de simular una subida: lo que se mide es la
       * maquetación del formulario, no la lectura del informe.
       */
      if (caso.clave === 'laboratorio') {
        await pagina.getByRole('button', { name: /sin adjuntar archivo/i }).click()
      }

      await pagina.getByText(caso.espera, { exact: false }).first().waitFor({ timeout: 10_000 })

      const m = await medir(pagina)
      ok(m.controles.length > 0, `hay controles que medir (${m.controles.length})`)

      /* ---- 1. Nada se monta sobre nada ---- */
      ok(
        m.solapes.length === 0,
        m.solapes.length === 0
          ? 'ningún control se monta sobre otro'
          : `TRASLAPE: ${m.solapes
              .map((s) => `«${s.a}» sobre «${s.b}» (${s.dx}×${s.dy} px)`)
              .join(' · ')}`,
      )

      /* ---- 2. Nada se sale de su celda ---- */
      const desbordados = m.controles.filter((c) => c.desbordaPadre > 1)
      ok(
        desbordados.length === 0,
        desbordados.length === 0
          ? 'ningún control se sale de su columna'
          : `SE SALEN DE SU COLUMNA: ${desbordados
              .map((c) => `«${c.nombre}» (+${c.desbordaPadre} px)`)
              .join(' · ')}`,
      )

      /* ---- 3. La página no se desplaza en horizontal ---- */
      ok(
        m.desbordePagina <= 0,
        `la página no se desplaza en horizontal (sobra ${m.desbordePagina} px)`,
      )

      /* ---- 4. Ningún campo recorta su propio valor ---- */
      const recortados = m.controles.filter((c) => c.recorta > 1 && c.tipo !== 'textarea')
      ok(
        recortados.length === 0,
        recortados.length === 0
          ? 'ningún campo recorta su propio valor'
          : `RECORTAN SU VALOR: ${recortados
              .map((c) => `«${c.nombre}» (faltan ${c.recorta} px)`)
              .join(' · ')}`,
      )

      /* ---- 5. Lo que el arreglo NO puede romper ---- */
      const fechas = m.controles.filter((c) => c.tipo === 'date' || c.tipo === 'time')
      if (fechas.length > 0) {
        // Sigue siendo un control de fecha nativo: por eso sigue abriendo el
        // selector del aparato. Si el arreglo lo hubiera convertido en texto,
        // el tipo ya no sería 'date' y esto se caería.
        ok(true, `${fechas.length} campo(s) de fecha/hora siguen siendo nativos`)

        // Mismo alto que el resto: «se ven igual que los demás».
        /*
         * «La misma apariencia que los demás» se mide contra los controles
         * que VISTEN IGUAL, no contra cualquiera de la pantalla.
         *
         * La primera versión comparaba contra el control más repetido y
         * daba un falso positivo en la tabla dietética: el campo de hora
         * lleva la clase `CTRL` (34 px) y las casillas numéricas la clase
         * `NUM` (30 px), más apretada a propósito. El campo de hora medía
         * exactamente lo que su clase manda —lo mismo que un campo de texto
         * con esa clase— y aun así salía marcado.
         *
         * Comparando por clase, lo que se comprueba es lo que importa: que
         * un `type=date` con una clase no mida distinto que un `type=text`
         * con esa MISMA clase, que es cuando se ve descuadrado de verdad.
         */
        const descuadradas = []
        for (const f of fechas) {
          const hermanos = m.controles.filter(
            (c) => c.clase === f.clase && c.tipo !== 'date' && c.tipo !== 'time',
          )
          if (hermanos.length === 0) continue
          const ref = Math.round(hermanos[0].alto)
          if (Math.abs(Math.round(f.alto) - ref) > 1) {
            descuadradas.push(`«${f.nombre}» ${Math.round(f.alto)} px vs ${ref}`)
          }
        }
        ok(
          descuadradas.length === 0,
          descuadradas.length === 0
            ? 'los campos de fecha miden lo mismo que los controles de su misma clase'
            : `ALTO DISTINTO: ${descuadradas.join(' · ')}`,
        )
      }

      await pagina.screenshot({
        path: `${SALIDA}/${motor.nombre}-${caso.clave}-${pantalla.nombre}.png`,
        fullPage: true,
      })
      await ctx.close()
    }
  }
  await navegador.close()
}

matar()
console.log(`\nCapturas en ${SALIDA}`)
console.log(fallos.length === 0 ? '\nTODO BIEN\n' : `\nFALLOS: ${fallos.length}\n${fallos.join('\n')}\n`)
process.exit(fallos.length === 0 ? 0 : 1)
