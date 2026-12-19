/**
 * LAB-2 - «Agregar todos como no catalogados», comprobado en un navegador.
 *
 * El modal de laboratorio no se puede abrir sin sesion de Keycloak ni API,
 * asi que este arnes monta el componente REAL con dos sustituciones:
 * `api/laboratorios` y el aviso de cambios sin guardar (ver
 * `vite.verificar.config.ts`). Todo lo demas -el modal, `Campo`, el estado,
 * los manejadores- es el codigo que se publica.
 *
 * Se ejecuta con `npm run verificar:lab2 -w @nutrismart/web-professional`.
 * Levanta Vite el solo en el 5199 y lo baja al terminar. Sale con codigo 1
 * si falla alguna comprobacion, para que sirva en una tuberia.
 */
import { spawn, execSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer'

const AQUI = fileURLToPath(new URL('.', import.meta.url))
const SALIDA = mkdtempSync(join(tmpdir(), 'lab2-'))
/** La entrada de ESTE arnes: `verificacion/` sirve varias. */
const ENTRADA = 'index-lab2.html'

/**
 * Arranca Vite y devuelve la direccion que eligio.
 *
 * El puerto NO se fija: se deja que Vite busque uno libre y se lee de su
 * salida. Con `--strictPort` el arnes fallaba cuando habia quedado otro
 * servidor escuchando, y ese fallo no dice nada del codigo que se prueba.
 */
async function levantarVite() {
  const puerto = 5200 + Math.floor(Math.random() * 300)
  const proc = spawn(`npx vite -c vite.verificar.config.ts --port ${puerto}`, {
    cwd: join(AQUI, '..'),
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  // El puerto REAL: si el pedido estaba ocupado, Vite coge otro y lo dice.
  const puertoReal = await new Promise((resolver, rechazar) => {
    let salida = ''
    const temporizador = setTimeout(() => rechazar(new Error(`Vite no arranco:
${salida}`)), 60_000)
    const mirar = (trozo) => {
      // Vite colorea su salida, y los codigos ANSI caen justo en medio del
      // puerto (`localhost:<esc>[1m5199<esc>[22m/`). Sin quitarlos, la
      // expresion no encuentra nada aunque el servidor este listo.
      salida += String(trozo).replace(/\[[0-9;]*m/g, '')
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
      rechazar(new Error(`Vite termino con codigo ${c}:
${salida}`))
    })
  })

  /*
   * Arrancado no es servido: se espera a que conteste de verdad.
   *
   * Y se prueban las tres formas de nombrar el bucle local. En Windows,
   * Vite escucha en ::1 y el `fetch` de Node resuelve «localhost» a IPv4
   * primero, asi que comprobar solo con 127.0.0.1 daba «no contesta»
   * contra un servidor perfectamente vivo. Se usa la primera que responda.
   */
  const candidatas = [`http://localhost:${puertoReal}/`, `http://127.0.0.1:${puertoReal}/`, `http://[::1]:${puertoReal}/`]
  for (let i = 0; i < 60; i += 1) {
    for (const direccion of candidatas) {
      try {
        // `status < 500` y no `ok`: lo que se comprueba es que Vite
        // responda, no que la ruta exista. Exigir 200 hacia que un 404
        // por una ruta mal puesta se reportara como «no contesta», que
        // manda a buscar el fallo justo donde no esta.
        if ((await fetch(direccion)).status < 500) return { proc, direccion: direccion + ENTRADA }
      } catch {
        /* esa no; se prueba la siguiente */
      }
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  proc.kill()
  throw new Error(`Vite escucha en el ${puertoReal} pero no contesta por ninguna via`)
}

const { proc: vite, direccion: PAGINA } = await levantarVite()

/*
 * `proc.kill()` solo mata la shell que lanzo npx, no el node de Vite que
 * cuelga de ella: sin esto cada ejecucion dejaba un servidor escuchando y
 * la siguiente chocaba de puerto. Se mata el arbol, y se hace en `finally`
 * y en `process.on('exit')` porque el camino que mas lo necesita es el que
 * revienta a la mitad.
 */
function matarVite() {
  if (!vite || vite.killed) return
  try {
    if (process.platform === 'win32') execSync(`taskkill /pid ${vite.pid} /T /F`, { stdio: 'ignore' })
    else process.kill(-vite.pid)
  } catch {
    /* ya habia terminado */
  }
}
process.on('exit', matarVite)



const fallos = []
const ok = (cond, msg) => { console.log(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) fallos.push(msg) }

const navegador = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] })

async function abrirRevision(pagina) {
  await pagina.goto(PAGINA, { waitUntil: 'networkidle0' })
  // Paso «archivo» → se simula adjuntar un CSV con el input de fichero.
  const input = await pagina.$('input[type=file]')
  await input.uploadFile(join(AQUI, 'informe.csv'))
  await pagina.waitForFunction(
    () => [...document.querySelectorAll('p')].some((p) => p.textContent.includes('No reconocidos en el archivo')),
    { timeout: 10000 },
  )
}

const estado = (pagina) => pagina.evaluate(() => {
  const caja = [...document.querySelectorAll('div')].find(
    (d) => d.querySelector('p')?.textContent === 'No reconocidos en el archivo',
  )
  const boton = caja && [...caja.querySelectorAll('button')].find((b) => b.textContent.includes('Agregar'))
  const filas = [...document.querySelectorAll('tbody tr')].map((tr) => {
    const tds = tr.querySelectorAll('td')
    const nombreInput = tds[0].querySelector('input')
    return {
      nombre: nombreInput ? nombreInput.value : tds[0].innerText.split('\n')[0].trim(),
      libre: !!nombreInput,
      delInforme: tds[0].innerText.includes('del informe'),
      valor: tds[1].querySelector('input')?.value ?? '',
      unidad: tds[2].querySelector('input')?.value ?? tds[2].innerText.trim(),
    }
  })
  const avisos = [...document.querySelectorAll('ul li')].map((l) => l.innerText)
  return {
    hayCaja: !!caja,
    lineas: caja ? [...caja.querySelectorAll('ul li')].map((l) => l.innerText) : [],
    textoBoton: boton ? boton.innerText.trim() : null,
    filas,
    avisos,
    guardarTexto: [...document.querySelectorAll('footer button')].map((b) => b.innerText.trim()),
  }
})

/* ---- 1. Recorrido normal ---- */
console.log('\n── 1. Pulsar el botón una vez ──')
const p1 = await navegador.newPage()
await p1.setViewport({ width: 390, height: 900 })
await abrirRevision(p1)
const antes = await estado(p1)
ok(antes.hayCaja, 'la caja de no reconocidos aparece')
ok(antes.lineas.length === 6, `la caja trae 6 líneas (trae ${antes.lineas.length})`)
ok(/Agregar los 6 como no catalogados/.test(antes.textoBoton ?? ''), `el botón dice el número: "${antes.textoBoton}"`)
ok(antes.filas.length === 1 && !antes.filas[0].libre, 'antes solo está la fila catalogada (Glucosa)')

await p1.evaluate(() => {
  const caja = [...document.querySelectorAll('div')].find(
    (d) => d.querySelector('p')?.textContent === 'No reconocidos en el archivo',
  )
  ;[...caja.querySelectorAll('button')].find((b) => b.textContent.includes('Agregar')).click()
})
await new Promise((r) => setTimeout(r, 300))
const despues = await estado(p1)

ok(!despues.hayCaja, 'la caja desaparece al quedarse sin líneas')
const libres = despues.filas.filter((f) => f.libre)
ok(libres.length === 5, `se agregaron 5 filas libres; la de nombre vacío se omitió (son ${libres.length})`)
ok(libres.some((f) => f.nombre === 'Sin valor' && f.valor === ''), 'una línea sin valor sí entra: el nombre es lo que hace falta')
ok(!libres.some((f) => f.nombre.trim() === ''), 'ninguna fila quedó sin nombre')
ok(libres.every((f) => f.delInforme), 'todas las filas nuevas se marcan «del informe»')
ok(libres.every((f) => f.unidad === ''), 'la unidad queda vacía y editable')
const porNombre = Object.fromEntries(libres.map((f) => [f.nombre, f.valor]))
ok(porNombre['Ferritina'] === '45.2', `el valor viaja copiado: Ferritina = ${porNombre['Ferritina']}`)
ok(porNombre['VIH 1/2'] === 'No Reactiva', `un valor cualitativo también: VIH = ${porNombre['VIH 1/2']}`)
ok(porNombre['Ácido úrico'] === '6.1', 'el acento del nombre se conserva')
ok(despues.avisos.some((a) => a.includes('no se agregó')), 'se avisa de la línea omitida')
ok(despues.guardarTexto.some((t) => /Guardar \(5 valores\)/.test(t)), `el pie cuenta solo las que tienen valor: ${JSON.stringify(despues.guardarTexto)}`)
await p1.screenshot({ path: `${SALIDA}/lab2-despues-movil.png`, fullPage: true })

/* ---- 2. Doble pulsación ---- */
console.log('\n── 2. No se puede pulsar dos veces ──')
ok(despues.textoBoton === null, 'el botón ya no existe tras agregar: no hay segunda pulsación posible')

/* ---- 3. Deduplicación contra una fila escrita a mano ---- */
console.log('\n── 3. Ya agregado a mano ──')
const p3 = await navegador.newPage()
await p3.setViewport({ width: 1280, height: 1000 })
await abrirRevision(p3)
await p3.evaluate(() => {
  // «Agregar resultado no catalogado» y escribir «ferritina» en minúsculas.
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Agregar resultado no catalogado'))
  b.click()
})
await new Promise((r) => setTimeout(r, 200))
await p3.evaluate(() => {
  const filas = [...document.querySelectorAll('tbody tr')]
  const input = filas[filas.length - 1].querySelector('td input')
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  setter.call(input, '  FERRITINA  ')
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
await new Promise((r) => setTimeout(r, 200))
await p3.evaluate(() => {
  const caja = [...document.querySelectorAll('div')].find(
    (d) => d.querySelector('p')?.textContent === 'No reconocidos en el archivo',
  )
  ;[...caja.querySelectorAll('button')].find((b) => b.textContent.includes('Agregar')).click()
})
await new Promise((r) => setTimeout(r, 300))
const e3 = await estado(p3)
const ferritinas = e3.filas.filter((f) => f.nombre.trim().toLowerCase() === 'ferritina')
ok(ferritinas.length === 1, `«FERRITINA» escrita a mano no se duplica (hay ${ferritinas.length})`)
ok(ferritinas[0].nombre === '  FERRITINA  ', 'gana la fila que escribió el profesional, no la del archivo')
ok(e3.avisos.some((a) => a.includes('2 líneas no se agregaron')), 'el aviso cuenta las dos omitidas (la duplicada y la de nombre vacío)')
await p3.screenshot({ path: `${SALIDA}/lab2-dedup-escritorio.png`, fullPage: true })

/* ---- 4. Tema oscuro ---- */
console.log('\n── 4. Tema oscuro ──')
const p4 = await navegador.newPage()
await p4.setViewport({ width: 390, height: 900 })
await abrirRevision(p4)
// Despues de cargar: `evaluateOnNewDocument` corre antes de que exista
// documentElement y el atributo no llegaba a ponerse.
await p4.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
await new Promise((r) => setTimeout(r, 200))
await p4.screenshot({ path: `${SALIDA}/lab2-antes-oscuro.png`, fullPage: true })
const fondo = await p4.evaluate(() => getComputedStyle(document.body).backgroundColor)
ok(fondo !== 'rgb(255, 255, 255)', `el tema oscuro aplica (fondo ${fondo})`)

await navegador.close()
matarVite()
console.log(`
Capturas en ${SALIDA}`)
console.log(fallos.length === 0 ? '\nTODO BIEN\n' : `\nFALLOS: ${fallos.length}\n${fallos.join('\n')}\n`)
process.exit(fallos.length === 0 ? 0 : 1)
