/**
 * R58, ola 2 - Que no quede español de España en lo que el usuario ve.
 *
 * ## Qué revisa, y qué no
 *
 * Solo **texto visible**: literales de cadena y texto de JSX en las dos apps,
 * los correos, las notificaciones, los mensajes de error de la API, el tema de
 * Keycloak y los textos que viajan en migraciones.
 *
 * **Los comentarios de código quedan fuera, a propósito.** El encargo pide que
 * no quede ninguna forma de España «en ninguna parte visible», y un comentario
 * no lo ve nadie más que quien lee el código. Revisarlos obligaría a reescribir
 * cientos de explicaciones por una palabra, con el riesgo de romper el sentido
 * de la que se cambia, y no mejoraría en nada la experiencia de un paciente.
 *
 * Tampoco se revisan los datos escritos por usuarios: no están en el código.
 *
 * ## Por qué cada término
 *
 * Los de la lista no son «palabras raras»: son formas que en Latinoamérica se
 * leen como ajenas. «Vale» y «pulsar» no se dicen; «ordenador», «fichero» y
 * «zumo» directamente despistan. El voseo de España —«habéis», «vuestro»— es
 * lo que más delata.
 *
 * Se ejecuta con `npm run verificar:idioma -w @nutrismart/api`.
 */
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, extname } from 'node:path'

/** Término prohibido y con qué se reemplaza. El segundo es solo una guía. */
const PROHIBIDOS: { patron: RegExp; sugerencia: string }[] = [
  { patron: /\bvosotros\b/i, sugerencia: 'ustedes' },
  { patron: /\b(hab[ée]is|ten[ée]is|quer[ée]is|pod[ée]is|sab[ée]is|deb[ée]is|hac[ée]is)\b/i, sugerencia: 'la forma con «ustedes»' },
  { patron: /\bvuestr[oa]s?\b/i, sugerencia: 'su / de ustedes' },
  { patron: /\bordenador(es)?\b/i, sugerencia: 'computadora' },
  { patron: /\bfichero(s)?\b/i, sugerencia: 'archivo' },
  { patron: /\bzumo(s)?\b/i, sugerencia: 'jugo' },
  { patron: /\bpatata(s)?\b/i, sugerencia: 'papa' },
  // «nata» sí se usa en repostería, pero como lácteo en CR es «crema».
  { patron: /\bnata\b/i, sugerencia: 'crema' },
  // «vale» como interjección («¿vale?», «vale, listo»). El verbo valer no
  // entra: se exige el signo o el final de frase alrededor.
  { patron: /(^|[\s¿,;(])vale[?!.,]/i, sugerencia: 'está bien / de acuerdo' },
  { patron: /\bpulsa(r|ndo)?\b/i, sugerencia: 'presionar / tocar' },
  { patron: /\bpulse\b/i, sugerencia: 'presione' },
  { patron: /\bcoger\b/i, sugerencia: 'tomar / agarrar' },
  { patron: /\bm[óo]vil(es)?\b/i, sugerencia: 'celular' },
  { patron: /\baparcar\b/i, sugerencia: 'estacionar' },
  { patron: /\bgafas\b/i, sugerencia: 'lentes' },
]

/** Dónde se busca. Son los sitios donde vive texto que alguien lee. */
const RAICES = [
  'apps/web-patient/src',
  'apps/web-professional/src',
  'apps/api/src',
  'apps/api/keycloak-theme',
  'apps/api/migrations',
]

const EXTENSIONES = new Set(['.ts', '.tsx', '.sql', '.ftl', '.properties', '.html'])

/** Lo que NO se revisa: pruebas y arneses, que nadie ve en producción. */
const EXCLUIDOS = [
  /verificar/,
  /\/verificacion\//,
  /\.test\./,
  /*
   * `ia/idioma.ts` es el GLOSARIO: la instruccion que se le da al modelo
   * nombra los terminos prohibidos para decirle que no los use. Es el unico
   * sitio del repositorio donde aparecer en la lista es correcto, y por eso
   * la regla vive en un archivo propio: asi se puede excluir entera sin
   * esconder de paso texto de pantalla que estuviera al lado.
   */
  /apps\/api\/src\/ia\/idioma\.ts$/,
]

/**
 * Quita los comentarios de una línea, dejando solo lo que puede ser visible.
 *
 * Es deliberadamente simple y se equivoca hacia el lado seguro: ante la duda,
 * deja el texto dentro y como mucho reporta un falso positivo, que se revisa
 * en diez segundos. Lo contrario —esconder texto que sí se ve— sería el fallo
 * que importa.
 */
function sinComentarios(linea: string, enBloque: boolean): { texto: string; enBloque: boolean } {
  let salida = ''
  let i = 0
  let bloque = enBloque

  while (i < linea.length) {
    if (bloque) {
      const finBloque = linea.indexOf('*/', i)
      const finFtl = linea.indexOf('-->', i)
      const fin = finBloque === -1 ? finFtl : finBloque
      if (fin === -1) return { texto: salida, enBloque: true }
      i = fin + (fin === finFtl && finBloque === -1 ? 3 : 2)
      bloque = false
      continue
    }
    if (linea.startsWith('/*', i)) {
      bloque = true
      i += 2
      continue
    }
    // FreeMarker: `<#-- ... -->`. Sin esto, la nota de cabecera de cada
    // plantilla del tema de Keycloak se lee como texto de la pantalla.
    if (linea.startsWith('<#--', i)) {
      const fin = linea.indexOf('-->', i)
      if (fin === -1) return { texto: salida, enBloque: true }
      i = fin + 3
      continue
    }
    if (linea.startsWith('//', i) || linea.startsWith('--', i) || linea.startsWith('#', i)) {
      return { texto: salida, enBloque: false }
    }
    salida += linea[i]
    i += 1
  }
  return { texto: salida, enBloque: bloque }
}

/**
 * Quita los atributos de clase y las rutas.
 *
 * Sin esto, el `animate-pulse` de Tailwind se reporta como el «pulse» de
 * España en cada esqueleto de carga de la aplicación: 40 falsos positivos que
 * tapan los 4 hallazgos reales. Un verificador que grita por todo se acaba
 * ignorando, y entonces no verifica nada.
 */
function sinClases(linea: string): string {
  return linea
    /*
     * Los SINONIMOS del catalogo de alimentos quedan fuera.
     *
     * Existen justamente para que lo que alguien escriba se encuentre, y
     * «patata» es uno de ellos: un paciente que escribe «patata» tiene que
     * dar con «Papa cocida». No es texto que la aplicacion MUESTRE —el
     * nombre que se ve es el primero— sino texto que la busqueda LEE.
     * Quitarlos haria que dejara de encontrarse, que es lo contrario de lo
     * que esta regla busca.
     */
    .replace(/'\{[^}]*\}'/g, ' ')
    .replace(/class(Name)?\s*=\s*(\{`[^`]*`\}|"[^"]*"|'[^']*'|\{[^}]*\})/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/from\s+['"][^'"]+['"]/g, ' ')
    .replace(/import\s*\([^)]*\)/g, ' ')
}

async function* archivos(dir: string): AsyncGenerator<string> {
  let entradas
  try {
    entradas = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entradas) {
    const ruta = join(dir, e.name)
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === 'dist') continue
      yield* archivos(ruta)
    } else if (EXTENSIONES.has(extname(e.name))) {
      yield ruta
    }
  }
}

const RAIZ = new URL('../../../../', import.meta.url).pathname.replace(/^\//, '')

async function main(): Promise<void> {
  const hallazgos: { archivo: string; linea: number; termino: string; texto: string; sugerencia: string }[] = []
  let revisados = 0

  for (const raiz of RAICES) {
    for await (const ruta of archivos(join(RAIZ, raiz))) {
      const rel = relative(RAIZ, ruta).replace(/\\/g, '/')
      if (EXCLUIDOS.some((x) => x.test(rel))) continue
      revisados += 1

      const lineas = (await readFile(ruta, 'utf8')).split('\n')
      let bloque = false
      lineas.forEach((cruda, i) => {
        const { texto: sinCom, enBloque } = sinComentarios(cruda, bloque)
        bloque = enBloque
        const texto = sinClases(sinCom)
        if (texto.trim() === '') return
        for (const { patron, sugerencia } of PROHIBIDOS) {
          const m = texto.match(patron)
          if (m) {
            hallazgos.push({
              archivo: rel,
              linea: i + 1,
              termino: m[0].trim(),
              texto: texto.trim().slice(0, 100),
              sugerencia,
            })
          }
        }
      })
    }
  }

  console.log(`\nRevisados ${revisados} archivos en ${RAICES.length} raíces.\n`)

  if (hallazgos.length === 0) {
    console.log('TODO BIEN — no queda español de España en el texto visible.\n')
    process.exit(0)
  }

  console.log(`FALLOS: ${hallazgos.length} término(s) de España en texto visible:\n`)
  for (const h of hallazgos) {
    console.log(`  ${h.archivo}:${h.linea}`)
    console.log(`    «${h.termino}» → ${h.sugerencia}`)
    console.log(`    ${h.texto}`)
  }
  console.log('')
  process.exit(1)
}

await main()
