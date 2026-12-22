/**
 * DIET-2 - La precarga dentro del editor, comprobada en un navegador.
 *
 * Las funciones puras ya las cubre `verificar-precarga-menu.ts`. Esto cubre lo
 * que solo existe montado: que la precarga ocurra UNA vez, que vaciar una
 * franja precargada no la vuelva a rellenar, que el distintivo aparezca y
 * desaparezca, y que lo precargado viaje al guardar.
 *
 * Se ejecuta con `npm run verificar:plan -w @nutrismart/web-professional`.
 * Levanta Vite el solo y lo baja al terminar.
 */
import { spawn, execSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer'

const AQUI = fileURLToPath(new URL('.', import.meta.url))
const SALIDA = mkdtempSync(join(tmpdir(), 'diet2-'))
/** La entrada de ESTE arnes: `verificacion/` sirve varias. */
const ENTRADA = 'index-plan.html'
const ANSI = new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g')

let fallos = 0
let total = 0
const ok = (condicion, mensaje) => {
  total += 1
  if (!condicion) fallos += 1
  console.log(`  ${condicion ? '✓' : '✗'} ${mensaje}`)
}

/** Arranca Vite y devuelve la direccion que de verdad contesta. */
async function levantarVite() {
  const puerto = 5600 + Math.floor(Math.random() * 300)
  const proc = spawn(`npx vite -c vite.verificar.config.ts --port ${puerto}`, {
    cwd: join(AQUI, '..'),
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  const puertoReal = await new Promise((resolver, rechazar) => {
    let salida = ''
    const reloj = setTimeout(() => rechazar(new Error(`Vite no arranco:\n${salida}`)), 60_000)
    const mirar = (trozo) => {
      // Vite colorea su salida y los codigos ANSI caen dentro del puerto.
      salida += String(trozo).replace(ANSI, '')
      const m = salida.match(/https?:\/\/localhost:(\d+)\//)
      if (m) {
        clearTimeout(reloj)
        resolver(m[1])
      }
    }
    proc.stdout.on('data', mirar)
    proc.stderr.on('data', mirar)
    proc.on('exit', (c) => {
      clearTimeout(reloj)
      rechazar(new Error(`Vite termino con codigo ${c}:\n${salida}`))
    })
  })

  // En Windows Vite escucha en ::1 y el fetch de Node va a IPv4 primero: se
  // prueban las tres formas y se usa la que responda. `status < 500` y no
  // `ok`, porque lo que se comprueba es que conteste, no que la ruta exista.
  const candidatas = [
    `http://localhost:${puertoReal}/`,
    `http://127.0.0.1:${puertoReal}/`,
    `http://[::1]:${puertoReal}/`,
  ]
  for (let i = 0; i < 60; i += 1) {
    for (const direccion of candidatas) {
      try {
        if ((await fetch(direccion)).status < 500) return { proc, direccion: direccion + ENTRADA }
      } catch {
        /* esa no */
      }
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  proc.kill()
  throw new Error(`Vite escucha en el ${puertoReal} pero no contesta`)
}

const { proc: vite, direccion: PAGINA } = await levantarVite()

/** `proc.kill()` solo mata la shell de npx, no el node de Vite. */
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

const navegador = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] })

/** Las seis areas de «Ejemplo de menú», en orden. */
const leerMenus = (pagina) =>
  pagina.evaluate(() =>
    [...document.querySelectorAll('tbody tr')].map((tr) => {
      const celda = tr.querySelectorAll('td')[1]
      return {
        franja: tr.querySelector('th').innerText.trim(),
        texto: celda.querySelector('textarea').value,
        marcada: celda.innerText.includes('del consumo usual'),
      }
    }),
  )

async function abrir(pagina) {
  await pagina.goto(PAGINA, { waitUntil: 'networkidle0' })
  await pagina.waitForSelector('tbody tr', { timeout: 10_000 })
  // La precarga llega en una promesa: se espera a que aparezca el aviso.
  await pagina
    .waitForFunction(
      () => document.body.innerText.includes('se precargaron') || document.body.innerText.includes('se precargó'),
      { timeout: 10_000 },
    )
    .catch(() => {})
}

/* ---- 1. Precarga inicial ---- */
console.log('\n── 1. Al abrir el editor ──')
const p1 = await navegador.newPage()
await p1.setViewport({ width: 1280, height: 1100 })
await abrir(p1)
const inicial = await leerMenus(p1)

ok(inicial.length === 6, `se pintan las seis franjas (son ${inicial.length})`)
const porFranja = Object.fromEntries(inicial.map((m) => [m.franja, m]))

ok(
  porFranja['Desayuno'].texto === 'café con leche, 2 panes',
  `el desayuno toma lo marcado entre paréntesis: "${porFranja['Desayuno'].texto}"`,
)
ok(
  porFranja['Merienda AM'].texto === 'una fruta de temporada',
  'merienda_manana aterriza en Merienda AM con el texto entero',
)
ok(
  porFranja['Merienda PM'].texto === 'galletas con café',
  'merienda_tarde aterriza en Merienda PM',
)
ok(
  porFranja['Almuerzo'].texto === 'LO QUE YA HABIA ESCRITO',
  `el almuerzo ya escrito NO se pisa: "${porFranja['Almuerzo'].texto}"`,
)
ok(!porFranja['Almuerzo'].marcada, 'el almuerzo no lleva el distintivo: no se precargó')

/*
 * La franja que el paciente dejo EN BLANCO en el consumo usual — R59.
 *
 * Es la otra mitad del caso reportado. Una franja sin texto no puede
 * rellenarse con una cadena vacia ni contarse como precargada: el plan
 * quedaria con un «Ejemplo de menu» vacio y marcado como si viniera de algun
 * sitio, que es peor que dejarlo en blanco.
 */
ok(porFranja['Cena'].texto === '', `la cena, sin texto en el consumo usual, queda vacia`)
ok(!porFranja['Cena'].marcada, 'y no lleva distintivo: no se precargo nada ahi')

ok(
  inicial.filter((m) => m.marcada).length === 4,
  `cuatro franjas llevan «del consumo usual» (son ${inicial.filter((m) => m.marcada).length})`,
)
const aviso = await p1.evaluate(() => document.body.innerText)
// La fecha se pinta legible, no en ISO: se comprueba la forma final.
ok(
  aviso.includes('1 de diciembre de 2026'),
  'el aviso dice de qué consumo usual viene, con la fecha legible',
)
ok(aviso.includes('Solo se rellenaron los que estaban vacíos'), 'el aviso explica la regla')
await p1.screenshot({ path: `${SALIDA}/diet2-claro.png`, fullPage: true })

/* ---- 2. Vaciar una franja precargada no la vuelve a rellenar ---- */
console.log('\n── 2. Vaciar a propósito ──')
await p1.evaluate(() => {
  const fila = [...document.querySelectorAll('tbody tr')].find((tr) =>
    tr.querySelector('th').innerText.includes('Desayuno'),
  )
  const area = fila.querySelectorAll('td')[1].querySelector('textarea')
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  setter.call(area, '')
  area.dispatchEvent(new Event('input', { bubbles: true }))
})
await new Promise((r) => setTimeout(r, 600))
const trasVaciar = await leerMenus(p1)
const desayuno = trasVaciar.find((m) => m.franja === 'Desayuno')
ok(desayuno.texto === '', 'el desayuno vaciado SIGUE vacío: no se vuelve a precargar')
ok(!desayuno.marcada, 'al editarla, la franja pierde el distintivo')
ok(
  trasVaciar.filter((m) => m.marcada).length === 3,
  `quedan tres marcadas (son ${trasVaciar.filter((m) => m.marcada).length})`,
)

/* ---- 3. Editar una precargada la deja como del profesional ---- */
console.log('\n── 3. Editar una precargada ──')
await p1.evaluate(() => {
  const fila = [...document.querySelectorAll('tbody tr')].find((tr) =>
    tr.querySelector('th').innerText.includes('Cena'),
  )
  const area = fila.querySelectorAll('td')[1].querySelector('textarea')
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  setter.call(area, 'sopa ligera y una tortilla')
  area.dispatchEvent(new Event('input', { bubbles: true }))
})
await new Promise((r) => setTimeout(r, 400))
const trasEditar = await leerMenus(p1)
const cena = trasEditar.find((m) => m.franja === 'Cena')
ok(cena.texto === 'sopa ligera y una tortilla', 'la edición se conserva')
ok(!cena.marcada, 'la franja editada pierde el distintivo')

/* ---- 4. Lo precargado se guarda con el plan ---- */
console.log('\n── 4. Guardar ──')
await p1.evaluate(() => {
  ;[...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Guardar').click()
})
await new Promise((r) => setTimeout(r, 600))
const enviado = await p1.evaluate(() => window.__ultimoEnvio)
ok(Array.isArray(enviado), 'se llamó a guardarComidas')
const porClave = Object.fromEntries((enviado ?? []).map((c) => [c.tipoComida, c]))
ok(
  porClave['merienda_am']?.ejemploMenu === 'una fruta de temporada',
  'lo precargado y no tocado viaja al servidor',
)
ok(
  porClave['cena']?.ejemploMenu === 'sopa ligera y una tortilla',
  'lo precargado y editado viaja con la edición',
)
ok(porClave['desayuno'] === undefined, 'la franja vaciada no viaja: queda sin prescribir')
ok(
  porClave['almuerzo']?.ejemploMenu === 'LO QUE YA HABIA ESCRITO',
  'lo que ya estaba escrito viaja intacto',
)

/* ---- 5. Tema oscuro y ancho móvil ---- */
console.log('\n── 5. Tema oscuro y móvil ──')
const p2 = await navegador.newPage()
await p2.setViewport({ width: 390, height: 900 })
await abrir(p2)
await p2.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
await new Promise((r) => setTimeout(r, 300))
const fondo = await p2.evaluate(() => getComputedStyle(document.body).backgroundColor)
ok(fondo !== 'rgb(255, 255, 255)', `el tema oscuro aplica (fondo ${fondo})`)
const oscuro = await leerMenus(p2)
ok(oscuro.filter((m) => m.marcada).length === 4, 'el distintivo también se pinta en oscuro')
const desborde = await p2.evaluate(
  () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
)
ok(!desborde, 'a 390 px no hay desbordamiento horizontal de la página')
await p2.screenshot({ path: `${SALIDA}/diet2-oscuro-movil.png`, fullPage: true })

await navegador.close()
matarVite()
console.log(`\nCapturas en ${SALIDA}`)
console.log(fallos === 0 ? `\nTODO BIEN - ${total} comprobaciones\n` : `\nFALLOS: ${fallos} de ${total}\n`)
process.exit(fallos === 0 ? 0 : 1)
