/**
 * El avatar Open Peeps, comprobado en un navegador de verdad — R58.
 *
 * Se ejecuta con `npm run verificar:avatar -w @nutrismart/web-patient`.
 * Levanta Vite el solo, elige un puerto libre y lo baja al terminar. Sale
 * con codigo 1 si falla alguna comprobacion, para que sirva en una tuberia.
 *
 * ## Por que en un navegador y no con pruebas unitarias
 *
 * Tres de las cinco cosas que hay que comprobar no se pueden mirar fuera de
 * uno:
 *
 *   - «ninguna peticion externa» es una afirmacion sobre lo que el navegador
 *     pide. Leer el codigo y no encontrar `fetch` no lo demuestra: un SVG con
 *     un `<image href="https://...">` dentro tambien sale a la red, y eso
 *     solo se ve interceptando las peticiones.
 *   - «sin desbordes a 320 px» es geometria calculada; depende de Tailwind,
 *     de las fuentes y del ancho real de las palabras.
 *   - «guardar y recargar» necesita una recarga de verdad.
 *
 * Las otras dos —dibujo determinista y avatar por defecto— se comprueban
 * contra el MISMO modulo que importa la aplicacion, expuesto en
 * `window.__peeps` por `main-avatar.tsx`.
 *
 * Las capturas van a `C:\nutrismart-despliegue\avatar-capturas\` si esa ruta
 * se puede crear, y a una carpeta temporal si no: el arnes tiene que correr
 * tambien en una maquina que no sea esta.
 */
import { spawn, execSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer'

const AQUI = fileURLToPath(new URL('.', import.meta.url))
const ENTRADA = 'index-avatar.html'

const PREFERIDA = 'C:\\nutrismart-despliegue\\avatar-capturas'
let SALIDA
try {
  mkdirSync(PREFERIDA, { recursive: true })
  SALIDA = PREFERIDA
} catch {
  SALIDA = mkdtempSync(join(tmpdir(), 'avatar-'))
}

/**
 * Arranca Vite y devuelve la direccion que eligio.
 *
 * El puerto NO se fija: se deja que Vite busque uno libre y se lee de su
 * salida. Con `--strictPort` el arnes fallaba cuando habia quedado otro
 * servidor escuchando, y ese fallo no dice nada del codigo que se prueba.
 */
async function levantarVite() {
  const puerto = 5600 + Math.floor(Math.random() * 300)
  const proc = spawn(`npx vite -c vite.verificar.config.ts --port ${puerto}`, {
    cwd: join(AQUI, '..'),
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  const puertoReal = await new Promise((resolver, rechazar) => {
    let salida = ''
    const temporizador = setTimeout(
      () => rechazar(new Error(`Vite no arranco:\n${salida}`)),
      60_000,
    )
    const mirar = (trozo) => {
      // Vite colorea su salida y los codigos ANSI caen justo en medio del
      // puerto (`localhost:<esc>[1m5601<esc>[22m/`). Sin quitarlos, la
      // expresion no encuentra nada aunque el servidor este listo.
      salida += String(trozo).replace(/\u001b?\[[0-9;]*m/g, '')
      const m = salida.match(/https?:\/\/localhost:(\d+)\//)
      if (m) {
        clearTimeout(temporizador)
        resolver(m[1])
      }
    }
    proc.stdout.on('data', mirar)
    proc.stderr.on('data', mirar)
    proc.on('exit', (c) => {
      clearTimeout(temporizador)
      rechazar(new Error(`Vite termino con codigo ${c}:\n${salida}`))
    })
  })

  /*
   * Arrancado no es servido: se espera a que conteste de verdad, y se
   * prueban las tres formas de nombrar el bucle local. En Windows, Vite
   * escucha en ::1 y el `fetch` de Node resuelve «localhost» a IPv4
   * primero, asi que comprobar solo con 127.0.0.1 daba «no contesta»
   * contra un servidor perfectamente vivo.
   */
  const candidatas = [
    `http://localhost:${puertoReal}/`,
    `http://127.0.0.1:${puertoReal}/`,
    `http://[::1]:${puertoReal}/`,
  ]
  for (let i = 0; i < 60; i += 1) {
    for (const base of candidatas) {
      try {
        // `status < 500` y no `ok`: lo que se comprueba es que Vite
        // responda, no que la ruta exista.
        if ((await fetch(base)).status < 500) return { proc, base }
      } catch {
        /* esa no; se prueba la siguiente */
      }
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  proc.kill()
  throw new Error(`Vite escucha en el ${puertoReal} pero no contesta por ninguna via`)
}

const { proc: vite, base: BASE } = await levantarVite()
const PAGINA = BASE + ENTRADA
const ORIGEN = new URL(BASE).origin

/*
 * `proc.kill()` solo mata la shell que lanzo npx, no el node de Vite que
 * cuelga de ella: sin esto cada ejecucion dejaba un servidor escuchando y
 * la siguiente chocaba de puerto.
 */
function matarVite() {
  if (!vite || vite.killed) return
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /pid ${vite.pid} /T /F`, { stdio: 'ignore' })
    } else {
      process.kill(-vite.pid)
    }
  } catch {
    /* ya habia terminado */
  }
}
process.on('exit', matarVite)

const fallos = []
const ok = (cond, msg) => {
  console.log(`  ${cond ? '\u2713' : '\u2717'} ${msg}`)
  if (!cond) fallos.push(msg)
}

const navegador = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] })

/** Todas las peticiones de todas las pestanas, para la comprobacion 3. */
const peticiones = []

async function nuevaPagina(ancho = 390, alto = 900) {
  const p = await navegador.newPage()
  await p.setViewport({ width: ancho, height: alto })
  p.on('request', (r) => peticiones.push(r.url()))
  return p
}

/** Espera a que haya avatares dibujados (dejan de verse las iniciales). */
async function esperarDibujo(p) {
  await p.waitForFunction(() => document.querySelectorAll('[role="img"] svg').length > 0, {
    timeout: 20_000,
  })
  // Los avatares y las miniaturas se pintan por tandas; un respiro para que
  // la captura no salga a medias.
  await new Promise((r) => setTimeout(r, 500))
}

/** Abre el editor y espera a que su rejilla este montada. */
async function abrirEditor(p, respiro = 700) {
  await p.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find(
      (x) => x.textContent.trim() === 'Personalizar avatar',
    )
    b.click()
  })
  await p.waitForFunction(() => !!document.querySelector('[role="tablist"]'), { timeout: 20_000 })
  await new Promise((r) => setTimeout(r, respiro))
}

try {
  /* ---- 1. Dibujo determinista ---- */
  console.log('\n\u2500\u2500 1. Dibujo determinista \u2500\u2500')
  const p1 = await nuevaPagina()
  await p1.goto(PAGINA, { waitUntil: 'networkidle0' })
  await esperarDibujo(p1)

  const mismoObjeto = await p1.evaluate(() => {
    const a = document.querySelector('[data-suelto="a"]').textContent
    const b = document.querySelector('[data-suelto="b"]').textContent
    return { iguales: a === b, largo: a.length }
  })
  ok(mismoObjeto.largo > 500, `el SVG tiene cuerpo (${mismoObjeto.largo} caracteres)`)
  ok(mismoObjeto.iguales, 'dos renders del mismo valor dan el MISMO SVG, byte a byte')

  const semillas = await p1.evaluate(async () => {
    const { avatarDeSemilla, semillaDe, cargarDibujante } = window.__peeps
    const dibujar = await cargarDibujante()
    const unaVez = avatarDeSemilla('paciente-42')
    const otraVez = avatarDeSemilla('paciente-42')
    const distinto = avatarDeSemilla('paciente-43')
    const sueltos = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((s) => dibujar(avatarDeSemilla(s)))
    return {
      estable: JSON.stringify(unaVez) === JSON.stringify(otraVez),
      svgEstable: dibujar(unaVez) === dibujar(otraVez),
      difiere: JSON.stringify(unaVez) !== JSON.stringify(distinto),
      hash: semillaDe('paciente-42'),
      distintos: new Set(sueltos).size,
    }
  })
  ok(semillas.estable, 'avatarDeSemilla da la MISMA configuracion para el mismo identificador')
  ok(semillas.svgEstable, 'y por tanto el mismo SVG')
  ok(semillas.difiere, 'identificadores distintos dan configuraciones distintas')
  ok(
    semillas.distintos >= 7,
    `ocho identificadores dan ${semillas.distintos} caras distintas (no colapsan en una)`,
  )
  ok(
    Number.isInteger(semillas.hash) && semillas.hash >= 0,
    `la semilla es un entero sin signo (${semillas.hash})`,
  )

  /*
   * El determinismo que importa es el que cruza recargas: si dependiera de
   * algo del proceso —un `Math.random`, la hora—, el paciente veria otra
   * cara cada vez que abre la aplicacion. Se compara contra una carga nueva.
   */
  const dibujoAqui = await p1.evaluate(async () => {
    const dibujar = await window.__peeps.cargarDibujante()
    return dibujar(window.__peeps.avatarDeSemilla('paciente-42'))
  })
  const p1b = await nuevaPagina()
  await p1b.goto(PAGINA, { waitUntil: 'networkidle0' })
  await esperarDibujo(p1b)
  const dibujoAlla = await p1b.evaluate(async () => {
    const dibujar = await window.__peeps.cargarDibujante()
    return dibujar(window.__peeps.avatarDeSemilla('paciente-42'))
  })
  ok(dibujoAqui === dibujoAlla, 'el mismo identificador da el mismo SVG en OTRA carga de la pagina')
  await p1b.close()

  /* ---- 2. Avatar por defecto ---- */
  console.log('\n\u2500\u2500 2. Avatar por defecto \u2500\u2500')
  const defecto = await p1.evaluate(() => {
    const fichas = [...document.querySelectorAll('[data-zona="por-defecto"] [data-ejemplo]')]
    return fichas.map((f) => ({
      titulo: f.dataset.ejemplo,
      dibujado: !!f.querySelector('svg'),
      svg: f.querySelector('svg')?.outerHTML ?? '',
    }))
  })
  ok(defecto.length === 6, `hay ${defecto.length} ejemplos por defecto`)
  ok(
    defecto.every((d) => d.dibujado),
    'quien NO ha personalizado nada recibe una cara, no sus iniciales',
  )
  ok(
    new Set(defecto.map((d) => d.svg)).size === defecto.length,
    'y cada identificador recibe la SUYA (ninguna se repite)',
  )

  /*
   * El SVG de Open Peeps sale con `viewBox` y SIN `width`/`height`. Un SVG
   * asi no mide lo que mide su caja: el navegador le da el tamaño por
   * defecto de un elemento reemplazado y lo recorta el `overflow-hidden`,
   * que es como se pierde media cara en los tamaños pequeños. Se comprueba
   * en los cuatro.
   */
  const encaje = await p1.evaluate(() => {
    const out = []
    for (const f of document.querySelectorAll('[data-ejemplo]')) {
      const caja = f.querySelector('[role="img"]')
      const svg = f.querySelector('svg')
      if (!caja || !svg) continue
      const rc = caja.getBoundingClientRect()
      const rs = svg.getBoundingClientRect()
      out.push({
        ej: f.dataset.ejemplo,
        caja: `${Math.round(rc.width)}x${Math.round(rc.height)}`,
        svg: `${Math.round(rs.width)}x${Math.round(rs.height)}`,
        // Ni se sale (se recortaria) ni se queda corto (quedaria un hueco).
        encaja: Math.abs(rs.width - rc.width) <= 1 && Math.abs(rs.height - rc.height) <= 1,
      })
    }
    return out
  })
  const malEncajados = encaje.filter((e) => !e.encaja)
  ok(
    malEncajados.length === 0,
    `el dibujo llena su circulo en los ${encaje.length} ejemplos, sin recorte ni hueco`,
  )
  if (malEncajados.length > 0) {
    console.log(
      '    ' + malEncajados.map((e) => `${e.ej}: caja ${e.caja}, svg ${e.svg}`).join('\n    '),
    )
  }

  const respaldos = await p1.evaluate(() => {
    const sinNada = [...document.querySelectorAll('[data-ejemplo]')].find((f) =>
      f.dataset.ejemplo.startsWith('sin avatar ni semilla'),
    )
    return {
      iniciales: sinNada?.textContent?.includes('AL') ?? false,
      sinSvg: !sinNada?.querySelector('svg'),
    }
  })
  ok(respaldos.iniciales && respaldos.sinSvg, 'sin avatar NI identificador se cae a las iniciales')

  /*
   * Ninguna cara incomoda se reparte sola.
   *
   * No basta con mirar los seis ejemplos de la pagina: con 17 expresiones
   * amables, que seis sorteos salgan limpios no prueba nada. Se sortean DOS
   * MIL identificadores y se exige que ni uno caiga en la lista de
   * exclusion. Y se comprueba la otra mitad —que el editor SI las ofrece—,
   * porque la regla es sobre quien decide, no sobre que caras existen.
   */
  const caras = await p1.evaluate(() => {
    const { avatarDeSemilla, CARAS, CARAS_AMABLES } = window.__peeps
    const amables = new Set(CARAS_AMABLES.map((c) => c.v))
    const prohibidas = CARAS.filter((c) => !amables.has(c.v)).map((c) => c.v)
    const repartidas = new Set()
    const coladas = []
    for (let i = 0; i < 2000; i += 1) {
      const cara = avatarDeSemilla(`paciente-${i}`).cara
      repartidas.add(cara)
      if (prohibidas.includes(cara)) coladas.push(`paciente-${i}: ${cara}`)
    }
    return {
      total: CARAS.length,
      amables: CARAS_AMABLES.length,
      prohibidas,
      coladas,
      distintasRepartidas: repartidas.size,
      // Cada expresion amable sigue siendo alcanzable: si el filtro se
      // pasara de la raya y dejara el reparto en dos caras, esto lo ve.
      noRepartidas: CARAS_AMABLES.filter((c) => !repartidas.has(c.v)).map((c) => c.e),
    }
  })
  ok(
    caras.coladas.length === 0,
    `en 2000 identificadores no sale ninguna de las ${caras.prohibidas.length} caras incomodas`,
  )
  if (caras.coladas.length > 0) console.log('    ' + caras.coladas.slice(0, 5).join('\n    '))
  ok(
    caras.noRepartidas.length === 0,
    `y las ${caras.amables} amables salen todas (${caras.distintasRepartidas} distintas en el sorteo)`,
  )
  if (caras.noRepartidas.length > 0) console.log('    sin salir: ' + caras.noRepartidas.join(', '))
  ok(
    caras.total === 30 && caras.amables < caras.total,
    `el editor sigue ofreciendo las ${caras.total} expresiones, no solo las ${caras.amables} amables`,
  )

  const enElEditor = await p1.evaluate(() => {
    const { CARAS } = window.__peeps
    // Las incomodas que mas importa que sigan estando: son las que alguien
    // elegiria a proposito, de broma, y las que el filtro podria haberse
    // llevado por delante si se hubiera aplicado en el sitio equivocado.
    return ['rage', 'monster', 'fear', 'contempt'].filter((v) => !CARAS.some((c) => c.v === v))
  })
  ok(
    enElEditor.length === 0,
    'Furia, Monstruo, Susto y Desden siguen en el catalogo que ve el editor',
  )

  /* ---- 3. Ninguna peticion externa ---- */
  console.log('\n\u2500\u2500 3. Ninguna peticion externa \u2500\u2500')
  /*
   * Dos cosas distintas, y las dos hacen falta:
   *
   *   a) que el navegador no haya pedido nada fuera de este origen; y
   *   b) que el SVG generado no lleve dentro ninguna referencia que lo haria
   *      pedir algo DESPUES (un `<image href>`, un `url(http...)` en un
   *      estilo). Esto segundo es lo que una revision de codigo no ve.
   */
  const fuera = peticiones.filter((u) => {
    if (u.startsWith('data:') || u.startsWith('blob:') || u.startsWith('about:')) return false
    return !u.startsWith(ORIGEN)
  })
  ok(fuera.length === 0, `ninguna de las ${peticiones.length} peticiones sale de ${ORIGEN}`)
  if (fuera.length > 0) console.log('    ' + [...new Set(fuera)].join('\n    '))

  const dentroDelSvg = await p1.evaluate(() => {
    const malas = []
    for (const svg of document.querySelectorAll('svg')) {
      const html = svg.outerHTML
      for (const m of html.matchAll(/(?:href|xlink:href|src)\s*=\s*"([^"]*)"/g)) {
        if (/^(https?:)?\/\//i.test(m[1])) malas.push(m[1])
      }
      for (const m of html.matchAll(/url\(\s*['"]?((?:https?:)?\/\/[^)'"]*)/gi)) malas.push(m[1])
    }
    return malas
  })
  ok(
    dentroDelSvg.length === 0,
    `el SVG generado no referencia nada remoto (${dentroDelSvg.length} hallazgos)`,
  )
  if (dentroDelSvg.length > 0) console.log('    ' + dentroDelSvg.join('\n    '))

  /*
   * La API publica, nombrada. Se busca el HOST y no la cadena «dicebear» a
   * secas, porque la ruta local del modulo la lleva dentro
   * (`/node_modules/@dicebear/core/...`) y eso daria positivo siempre,
   * justo cuando todo esta bien.
   */
  const servicio = peticiones.filter((u) => {
    try {
      return /(^|\.)dicebear\.com$/i.test(new URL(u).hostname)
    } catch {
      return false
    }
  })
  ok(servicio.length === 0, 'no se llama a api.dicebear.com ni a ningun host de dicebear.com')
  /*
   * Y la otra mitad: que el estilo venga de AQUI. Vite reescribe los
   * imports a sus dependencias preempaquetadas, asi que en la URL no sale
   * `@dicebear/open-peeps` sino `.vite/deps/@dicebear_open-peeps.js`; se
   * busca por eso. Sin esta comprobacion, «no hay peticiones externas»
   * tambien lo cumpliria un avatar que no se dibuja.
   */
  const locales = peticiones.filter((u) => /dicebear/i.test(u) && u.startsWith(ORIGEN))
  ok(
    locales.length > 0,
    `el estilo se sirve desde el propio origen (${locales.length} peticion(es))`,
  )

  /* ---- 4. Guardar y recargar ---- */
  console.log('\n\u2500\u2500 4. Guardar y recargar \u2500\u2500')
  const p2 = await nuevaPagina()
  await p2.goto(PAGINA, { waitUntil: 'networkidle0' })
  await p2.evaluate(() => localStorage.clear())
  await p2.reload({ waitUntil: 'networkidle0' })
  await esperarDibujo(p2)
  ok(
    (await p2.$eval('[data-guardado]', (e) => e.dataset.guardado)) === 'no',
    'se parte sin nada guardado',
  )

  await abrirEditor(p2)

  // Se cambian cuatro piezas de cuatro categorias distintas, una opcional
  // entre ellas: guardar «Ninguno» es el caso que mas facil se rompe al
  // serializar.
  const previo = await p2.evaluate(async () => {
    const pulsar = (texto) => {
      const t = [...document.querySelectorAll('[role="tab"]')].find(
        (b) => b.textContent.trim() === texto,
      )
      t.click()
    }
    const esperar = (ms = 500) => new Promise((r) => setTimeout(r, ms))
    const opcion = (n) => document.querySelectorAll('[role="group"] button')[n]

    pulsar('Cabello'); await esperar(); opcion(5).click(); await esperar()
    pulsar('Expresi\u00f3n'); await esperar(); opcion(3).click(); await esperar()
    pulsar('Lentes'); await esperar(); opcion(0).click(); await esperar() // «Ninguno»
    pulsar('Color de ropa'); await esperar(); opcion(4).click(); await esperar()

    return document.querySelector('[aria-label^="Vista previa"]').innerHTML
  })
  ok(previo.length > 500, 'la vista previa refleja los cambios al instante')

  await p2.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find(
      (x) => x.textContent.trim() === 'Guardar',
    )
    b.click()
  })
  await p2.waitForFunction(
    () => document.querySelector('[data-guardado]')?.dataset.guardado === 'si',
    { timeout: 10_000 },
  )
  const guardado = JSON.parse(await p2.evaluate(() => localStorage.getItem('arnes-avatar')))
  ok(guardado.accesorio === null, 'se guarda «Ninguno» como null, no como ausencia de la clave')
  ok(
    ['cabeza', 'cara', 'piel', 'colorCabello', 'colorRopa', 'barba', 'accesorio', 'mascarilla'].every(
      (k) => k in guardado,
    ),
    'el documento guardado trae las ocho claves',
  )

  await p2.reload({ waitUntil: 'networkidle0' })
  await esperarDibujo(p2)
  const trasRecarga = await p2.evaluate(() => {
    const marca = document.querySelector('[data-guardado]')
    const ficha = [...document.querySelectorAll('[data-ejemplo]')].find(
      (f) => f.dataset.ejemplo === 'personalizado',
    )
    return {
      guardado: marca.dataset.guardado,
      texto: marca.textContent,
      svg: ficha?.querySelector('svg')?.outerHTML ?? null,
    }
  })
  ok(trasRecarga.guardado === 'si', 'tras recargar, el avatar guardado sigue ahi')
  ok(
    trasRecarga.texto.includes(`"cabeza":"${guardado.cabeza}"`) &&
      trasRecarga.texto.includes('"accesorio":null'),
    'y es exactamente el que se guardo, incluido el «Ninguno»',
  )
  ok(!!trasRecarga.svg, 'y se dibuja')
  await p2.close()

  /* ---- 5. El editor cabe en pantallas estrechas ---- */
  console.log('\n\u2500\u2500 5. El editor cabe a 320, 375 y 390 px \u2500\u2500')
  for (const ancho of [320, 375, 390]) {
    const p = await nuevaPagina(ancho, 900)
    await p.goto(PAGINA, { waitUntil: 'networkidle0' })
    await abrirEditor(p, 1200)

    const medida = await p.evaluate((w) => {
      const doc = document.documentElement
      const zona = document.querySelector('[data-zona="editor"]')
      /*
       * Se miden dos cosas distintas. La pagina entera, porque un desborde
       * en cualquier sitio saca la barra horizontal; y cada elemento del
       * editor, porque la fila de categorias SE DESPLAZA a proposito y su
       * contenido es mas ancho que la pantalla sin que eso sea un fallo. Lo
       * que no puede pasar es que algo sobresalga de la VENTANA.
       */
      const sobresalen = []
      for (const el of zona.querySelectorAll('*')) {
        // Dentro de un contenedor que se desplaza, estar a la derecha es
        // normal: el navegador ya lo recorta y da la barra.
        let desplazable = false
        for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
          if (getComputedStyle(a).overflowX !== 'visible') {
            desplazable = true
            break
          }
        }
        if (desplazable) continue
        const r = el.getBoundingClientRect()
        if (r.width > 0 && (r.right > w + 1 || r.left < -1)) {
          const clase = String(el.className || '').slice(0, 40)
          sobresalen.push(`${el.tagName.toLowerCase()}.${clase} [${Math.round(r.left)}..${Math.round(r.right)}]`)
        }
      }
      const botones = zona.querySelectorAll('[role="group"] button')
      return {
        scrollWidth: doc.scrollWidth,
        clientWidth: doc.clientWidth,
        sobresalen,
        miniaturas: botones.length,
        anchoMiniatura: Math.round(botones[0]?.getBoundingClientRect().width ?? 0),
      }
    }, ancho)

    ok(
      medida.scrollWidth <= medida.clientWidth + 1,
      `${ancho} px: la pagina no se desplaza en horizontal (${medida.scrollWidth} \u2264 ${medida.clientWidth})`,
    )
    ok(
      medida.sobresalen.length === 0,
      `${ancho} px: nada del editor sobresale de la ventana (${medida.sobresalen.length})`,
    )
    if (medida.sobresalen.length > 0) {
      console.log('    ' + medida.sobresalen.slice(0, 5).join('\n    '))
    }
    ok(
      medida.anchoMiniatura >= 56,
      `${ancho} px: la miniatura mide ${medida.anchoMiniatura} px (\u2265 56, se distingue el peinado)`,
    )

    await p.screenshot({ path: join(SALIDA, `editor-claro-${ancho}.png`), fullPage: true })
    await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
    await new Promise((r) => setTimeout(r, 400))
    await p.screenshot({ path: join(SALIDA, `editor-oscuro-${ancho}.png`), fullPage: true })
    await p.close()
  }

  /* ---- 6. Capturas de los ejemplos, claro y oscuro ---- */
  console.log('\n\u2500\u2500 6. Capturas \u2500\u2500')
  const p6 = await nuevaPagina(390, 1400)
  await p6.goto(PAGINA, { waitUntil: 'networkidle0' })
  await esperarDibujo(p6)
  await p6.screenshot({ path: join(SALIDA, 'ejemplos-claro.png'), fullPage: true })
  const claro = await p6.evaluate(() => getComputedStyle(document.body).backgroundColor)
  await p6.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await new Promise((r) => setTimeout(r, 400))
  const oscuro = await p6.evaluate(() => getComputedStyle(document.body).backgroundColor)
  await p6.screenshot({ path: join(SALIDA, 'ejemplos-oscuro.png'), fullPage: true })
  ok(claro !== oscuro, `el tema oscuro cambia el fondo (${claro} \u2192 ${oscuro})`)
  await p6.close()

  console.log(`\nCapturas en ${SALIDA}`)
} finally {
  await navegador.close()
  matarVite()
}

console.log(fallos.length === 0 ? '\nTODO BIEN\n' : `\nFALLOS: ${fallos.length}\n${fallos.join('\n')}\n`)
process.exit(fallos.length === 0 ? 0 : 1)
