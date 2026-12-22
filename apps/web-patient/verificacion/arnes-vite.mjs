/**
 * Levantar y bajar el Vite de los arneses, en un solo sitio.
 *
 * `verificar-lab2.mjs`, `verificar-plan-editor.mjs` y el de la app del
 * paciente llevan cada uno su copia de estas ochenta lineas. Los arneses
 * nuevos usan esta: la logica es delicada —el puerto real sale de la salida
 * coloreada de Vite, y en Windows hay que matar el arbol de procesos— y
 * tenerla tres veces garantiza que un arreglo se aplique a una sola.
 *
 * No se tocan los tres scripts viejos: funcionan, y reescribirlos entraria
 * en un PR que no va de eso.
 */
import { spawn, execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const AQUI = fileURLToPath(new URL('.', import.meta.url))

/**
 * Arranca Vite sobre `vite.verificar.config.ts` y espera a que CONTESTE.
 *
 * El puerto no se fija con `--strictPort`: se pide uno y se lee el que Vite
 * acabo usando, porque un servidor olvidado de una ejecucion anterior hacia
 * fallar el arnes por algo que no es el codigo que se prueba.
 *
 * @param {string} entrada  el `index-*.html` de ESTE arnes
 * @returns {Promise<{direccion: string, matar: () => void}>}
 */
export async function levantarVite(entrada) {
  const puerto = 5200 + Math.floor(Math.random() * 300)
  const proc = spawn(`npx vite -c vite.verificar.config.ts --port ${puerto}`, {
    cwd: join(AQUI, '..'),
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  const matar = () => {
    if (proc.killed) return
    try {
      // `proc.kill()` mata la shell que lanzo npx, no el node de Vite que
      // cuelga de ella: sin matar el arbol queda un servidor escuchando.
      if (process.platform === 'win32') execSync(`taskkill /pid ${proc.pid} /T /F`, { stdio: 'ignore' })
      else process.kill(-proc.pid)
    } catch {
      /* ya habia terminado */
    }
  }
  process.on('exit', matar)

  const puertoReal = await new Promise((resolver, rechazar) => {
    let salida = ''
    const temporizador = setTimeout(
      () => rechazar(new Error(`Vite no arranco:\n${salida}`)),
      60_000,
    )
    const mirar = (trozo) => {
      /*
       * Vite colorea su salida y los codigos ANSI caen justo en medio del
       * puerto (`localhost:<esc>[1m5199<esc>[22m/`).
       *
       * El escape va INCLUIDO en la expresion. Quitar solo el `[1m` deja el
       * `<esc>` pegado al numero —`localhost:<esc>5199`— y entonces `(\d+)`
       * no encuentra nada aunque por consola la linea se lea limpia, porque
       * el escape suelto no se ve. Es el fallo por el que este arnes decia
       * «Vite no arranco» imprimiendo debajo la direccion de Vite.
       */
      salida += String(trozo).replace(/\u001b\[[0-9;]*m/g, '')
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
   * Arrancado no es servido. Y se prueban las tres formas de nombrar el
   * bucle local: en Windows Vite escucha en ::1 y el `fetch` de Node
   * resuelve «localhost» a IPv4 primero, asi que comprobar solo 127.0.0.1
   * daba «no contesta» contra un servidor vivo.
   */
  const candidatas = [
    `http://localhost:${puertoReal}/`,
    `http://127.0.0.1:${puertoReal}/`,
    `http://[::1]:${puertoReal}/`,
  ]
  for (let i = 0; i < 60; i += 1) {
    for (const base of candidatas) {
      try {
        // `status < 500` y no `ok`: se comprueba que Vite responda, no que
        // la ruta exista; exigir 200 convertiria un 404 en «no contesta».
        if ((await fetch(base)).status < 500) return { direccion: base + entrada, matar }
      } catch {
        /* esa no; se prueba la siguiente */
      }
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  matar()
  throw new Error(`Vite escucha en el ${puertoReal} pero no contesta por ninguna via`)
}

/** Contador de comprobaciones con su informe por consola. */
export function marcador() {
  const fallos = []
  return {
    fallos,
    ok(cond, msg) {
      console.log(`  ${cond ? '✓' : '✗'} ${msg}`)
      if (!cond) fallos.push(msg)
    },
  }
}

/**
 * Los tres tamanos que pide el reporte: iPad en las dos orientaciones y un
 * celular de 390. No son inventados —son los de un iPad de 11" y un iPhone
 * de los que usan las nutricionistas— y van con `deviceScaleFactor` 2 para
 * que las capturas se vean como en el aparato.
 */
export const PANTALLAS = [
  { nombre: 'ipad-horizontal', width: 1180, height: 820 },
  { nombre: 'ipad-vertical', width: 820, height: 1180 },
  { nombre: 'celular-390', width: 390, height: 844 },
]
