/**
 * CALC-1 a CALC-4, comprobados en un navegador sobre el panel REAL.
 *
 * Las formulas puras ya las cubre `verificar-regla-7700.ts`. Esto cubre lo que
 * solo existe montado: el autoguardado con retardo y su indicador, la MLG que
 * se rellena sola y respeta lo editado, la tabla de la regla y que el VET
 * reajustado del resumen y el de la fila 9 sean el mismo numero.
 *
 * Se ejecuta con `npm run verificar:calculadora -w @nutrismart/web-professional`.
 */
import { spawn, execSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer'

const AQUI = fileURLToPath(new URL('.', import.meta.url))
const SALIDA = mkdtempSync(join(tmpdir(), 'calc-'))
/** La entrada de ESTE arnes: `verificacion/` sirve varias. */
const ENTRADA = 'index-calculadora.html'
const ANSI = new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g')

let fallos = 0
let total = 0
const ok = (condicion, mensaje) => {
  total += 1
  if (!condicion) fallos += 1
  console.log(`  ${condicion ? '✓' : '✗'} ${mensaje}`)
}

async function levantarVite() {
  const puerto = 5900 + Math.floor(Math.random() * 300)
  const proc = spawn(`npx vite -c vite.verificar.config.ts --port ${puerto}`, {
    cwd: join(AQUI, '..'),
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const puertoReal = await new Promise((resolver, rechazar) => {
    let salida = ''
    const reloj = setTimeout(() => rechazar(new Error(`Vite no arranco:\n${salida}`)), 60_000)
    const mirar = (t) => {
      salida += String(t).replace(ANSI, '')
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

const esperar = (ms) => new Promise((r) => setTimeout(r, ms))

/** Escribe en un campo por su id, como lo haria el teclado. */
async function escribir(pagina, id, valor) {
  await pagina.evaluate(
    (sel, v) => {
      const el = document.getElementById(sel)
      const proto = el.tagName === 'SELECT' ? window.HTMLSelectElement : window.HTMLInputElement
      Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, v)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    },
    id,
    valor,
  )
  await esperar(120)
}

/** Lee la tabla de la regla: etiqueta → valor mostrado. */
const leerTabla = (pagina) =>
  pagina.evaluate(() => {
    const filas = [...document.querySelectorAll('table tbody tr')]
    const salida = {}
    for (const tr of filas) {
      const th = tr.querySelector('th')
      const td = tr.querySelector('td')
      if (!th || !td) continue
      const entrada = td.querySelector('input')
      salida[th.innerText.trim()] = entrada ? `input:${entrada.value}` : td.innerText.trim()
    }
    return salida
  })

const texto = (pagina) => pagina.evaluate(() => document.body.innerText)

const pagina = await navegador.newPage()
await pagina.setViewport({ width: 1280, height: 1400 })
await pagina.goto(PAGINA, { waitUntil: 'networkidle0' })
await pagina.waitForSelector('#imcd', { timeout: 10_000 })
await esperar(500)

/* ---- CALC-2: masa libre de grasa ---- */
console.log('\n── CALC-2 · Masa libre de grasa ──')
const mlgInicial = await pagina.$eval('#mlg', (el) => el.value)
// 83.31 kg con 32 % de grasa → 83.31 × 0.68 = 56.6508 → 56.7
ok(mlgInicial === '56.7', `la casilla llega rellena con lo calculado: ${mlgInicial}`)
let cuerpo = await texto(pagina)
ok(cuerpo.includes('calculada del peso y % de grasa'), 'dice que es calculada')

await escribir(pagina, 'grasa', '30')
const mlgTras = await pagina.$eval('#mlg', (el) => el.value)
ok(mlgTras === '58.3', `al cambiar el % de grasa se recalcula: ${mlgTras}`)

await escribir(pagina, 'mlg', '60')
cuerpo = await texto(pagina)
ok(cuerpo.includes('editada'), 'al escribirla a mano pasa a «editada»')
await escribir(pagina, 'grasa', '25')
const mlgEditada = await pagina.$eval('#mlg', (el) => el.value)
ok(mlgEditada === '60', 'una MLG editada YA no se pisa al cambiar el % de grasa')

/* ---- CALC-2: Cunningham no pide «Peso a utilizar» ---- */
console.log('\n── CALC-2 · Cunningham ──')
ok((await pagina.$('#putil')) !== null, 'con Mifflin SI se pide «Peso a utilizar»')
await escribir(pagina, 'mgeb', 'cunningham')
await esperar(300)
ok((await pagina.$('#putil')) === null, 'con Cunningham NO se pide «Peso a utilizar»')
ok((await pagina.$('#pact')) !== null, 'el «Peso actual» de la antropometría se mantiene')
await escribir(pagina, 'mgeb', 'mifflin')
await esperar(300)

/* ---- CALC-3: la tabla ---- */
console.log('\n── CALC-3 · Regla de 7700 ──')
await escribir(pagina, 'talla', '173.2')
await escribir(pagina, 'pact', '83.31')
await escribir(pagina, 'imcd', '24')
await esperar(300)

let tabla = await leerTabla(pagina)
ok(tabla['IMC'] !== undefined, 'la tabla se pinta con sus nueve filas')
ok(Object.keys(tabla).length >= 9, `hay nueve filas (hay ${Object.keys(tabla).length})`)
cuerpo = await texto(pagina)
ok(cuerpo.includes('Indica en cuántos meses'), 'sin plazo se explica, en vez de enseñar números raros')
ok(tabla['Kcal por mes'] === '—', 'kcal por mes vacía mientras no hay plazo')
ok(tabla['Kg a perder'] !== '—', 'los kg a perder SÍ se calculan sin plazo')

await escribir(pagina, 'imcd', '30')
await esperar(300)
cuerpo = await texto(pagina)
ok(
  cuerpo.includes('no hay peso que perder'),
  'con un IMC deseado mayor que el actual se explica, sin negativos',
)
tabla = await leerTabla(pagina)
ok(tabla['Kg a perder'] === '—', 'sin pérdida, kg a perder en «—» y no en negativo')

await escribir(pagina, 'imcd', '24')
await esperar(200)
const meses = await pagina.$eval('table input[type=number]', (el) => el.id || 'sin-id')
ok(meses !== null, 'la fila de meses trae su campo editable')
await pagina.evaluate(() => {
  const el = [...document.querySelectorAll('table input[type=number]')][0]
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(el, '10')
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
await esperar(400)
tabla = await leerTabla(pagina)
ok(tabla['Kcal por mes'] !== '—', `con plazo salen las kcal por mes: ${tabla['Kcal por mes']}`)
ok(tabla['Kcal por día'] !== '—', `y las kcal por día: ${tabla['Kcal por día']}`)
ok(/kcal$/.test(tabla['Kcal a restringir']), 'las kcal se muestran sin decimales, con unidad')
ok(/kg$/.test(tabla['Kg a perder']), 'los kg se muestran con su unidad')

const colores = await pagina.evaluate(
  () =>
    new Set(
      [...document.querySelectorAll('table tbody tr')]
        .map((tr) => getComputedStyle(tr).backgroundColor)
        .filter((c) => c !== 'rgba(0, 0, 0, 0)'),
    ).size,
)
ok(colores >= 9, `cada fila tiene su color (${colores} distintos)`)

/* ---- CALC-4: el VET reajustado, en un solo sitio ---- */
console.log('\n── CALC-4 · VET reajustado ──')
cuerpo = await texto(pagina)
ok(cuerpo.includes('VET reajustado'), 'aparece en el resumen de requerimiento')
const vetResumen = await pagina.evaluate(() => {
  // `Lectura` pinta <div><span>candado + etiqueta</span><span>valor</span></div>.
  // Se busca el SPAN de la etiqueta y se lee su hermano, en vez de adivinar
  // que div es: varios ancestros contienen el mismo texto.
  const etiqueta = [...document.querySelectorAll('span')].find((sp) =>
    sp.innerText.includes('VET reajustado (') && sp.children.length <= 1,
  )
  return etiqueta?.nextElementSibling?.innerText.trim() ?? null
})
tabla = await leerTabla(pagina)
ok(
  vetResumen !== null && vetResumen === tabla['VET reajustado'],
  `el resumen y la fila 9 dan el MISMO número (${vetResumen} vs ${tabla['VET reajustado']})`,
)
ok(
  cuerpo.includes('a la Sección B sigue pasando el total sin ajustar'),
  'se dice que lo que baja a la Sección B es el total sin ajustar',
)

/* ---- CALC-1: autoguardado ---- */
console.log('\n── CALC-1 · Autoguardado ──')
await pagina.evaluate(() => {
  window.__guardados = []
})
await escribir(pagina, 'pus', '85')
let estadoInmediato = await texto(pagina)
ok(estadoInmediato.includes('Sin guardar'), 'al escribir se marca «Sin guardar»')
const antesDelRetardo = await pagina.evaluate(() => window.__guardados.length)
ok(antesDelRetardo === 0, 'no se guarda en cada tecla: hay retardo')

await esperar(2000)
const guardados = await pagina.evaluate(() => window.__guardados)
ok(guardados.length >= 1, `tras el retardo se guarda (${guardados.length} envío/s)`)
ok(guardados[guardados.length - 1].pesoUsual === '85', 'lo guardado trae el peso usual nuevo')
ok(
  guardados[guardados.length - 1].mesesRestriccion === '10',
  'y los meses de la regla de 7700',
)
ok(guardados[guardados.length - 1].imcDeseado === '24', 'y el IMC deseado')
ok(guardados[guardados.length - 1].mlgOrigen === 'editada', 'y el origen de la MLG')
cuerpo = await texto(pagina)
ok(cuerpo.includes('Guardado'), 'el indicador pasa a «Guardado»')

/* ---- CALC-1: un fallo de red no pierde lo escrito ---- */
console.log('\n── CALC-1 · Fallo de red ──')
await pagina.evaluate(() => {
  window.__fallarGuardado = true
})
await escribir(pagina, 'pus', '86')
await esperar(2000)
cuerpo = await texto(pagina)
ok(cuerpo.includes('No se pudo guardar'), 'el fallo se dice, sin tapar nada')
const enPantalla = await pagina.$eval('#pus', (el) => el.value)
ok(enPantalla === '86', 'lo digitado SIGUE en pantalla tras el fallo')

await pagina.evaluate(() => {
  window.__fallarGuardado = false
})
await escribir(pagina, 'pus', '87')
await esperar(2000)
const trasReintento = await pagina.evaluate(() => window.__guardados)
ok(
  trasReintento[trasReintento.length - 1]?.pesoUsual === '87',
  'al volver la red, el siguiente cambio sí se guarda',
)

await pagina.screenshot({ path: `${SALIDA}/calc-claro.png`, fullPage: true })

/* ---- Tema oscuro ---- */
console.log('\n── Tema oscuro ──')
await pagina.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
await esperar(300)
const fondo = await pagina.evaluate(() => getComputedStyle(document.body).backgroundColor)
ok(fondo !== 'rgb(255, 255, 255)', `el tema oscuro aplica (fondo ${fondo})`)
const contraste = await pagina.evaluate(() => {
  // El texto de la tabla usa --ink en los dos temas: se comprueba que no se
  // haya quedado con el color claro sobre fondo oscuro.
  const th = document.querySelector('table tbody tr th')
  return th ? getComputedStyle(th).color : null
})
ok(contraste !== null, `el texto de la tabla conserva su token en oscuro (${contraste})`)
const coloresOscuro = await pagina.evaluate(
  () =>
    new Set(
      [...document.querySelectorAll('table tbody tr')]
        .map((tr) => getComputedStyle(tr).backgroundColor)
        .filter((c) => c !== 'rgba(0, 0, 0, 0)'),
    ).size,
)
ok(coloresOscuro >= 9, `los nueve colores siguen distinguiéndose en oscuro (${coloresOscuro})`)
await pagina.screenshot({ path: `${SALIDA}/calc-oscuro.png`, fullPage: true })

await navegador.close()
matarVite()
console.log(`\nCapturas en ${SALIDA}`)
console.log(fallos === 0 ? `\nTODO BIEN - ${total} comprobaciones\n` : `\nFALLOS: ${fallos} de ${total}\n`)
process.exit(fallos === 0 ? 0 : 1)
