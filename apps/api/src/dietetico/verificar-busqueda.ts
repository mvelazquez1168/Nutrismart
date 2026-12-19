/**
 * DIET-1 - La busqueda en la lista de intercambios, contra una base real.
 *
 * Dos cosas distintas y las dos hacen falta:
 *
 *  1. Los casos del encargo, uno por uno, con lo que devuelve la busqueda.
 *  2. Las 252 filas buscadas por su propio nombre: la red de seguridad que
 *     dice si arreglar «galletas oreo» rompio «arroz blanco».
 *
 * Se ejecuta con `npm run verificar:busqueda -w @nutrismart/api` y necesita
 * `DATABASE_URL` apuntando a una base con las migraciones aplicadas. NO usa la
 * base compartida de desarrollo: cada rama trabaja con la suya.
 *
 * Sale con codigo 1 si algo falla, para que sirva en una tuberia.
 */
import { pool, closeDb } from '../db.js'
import { buscarEquivalencia } from './intercambios.js'
import { construirPromptIdentificacion, leerCatalogo } from './identificacion.js'

/** Clinica ficticia: todas las filas del seed son globales (clinica_id null). */
const CLINICA = '00000000-0000-0000-0000-000000000000'

let fallos = 0
let total = 0

function ok(condicion: boolean, mensaje: string): void {
  total += 1
  if (!condicion) fallos += 1
  console.log(`  ${condicion ? '✓' : '✗'} ${mensaje}`)
}

/** Los ocho casos que el encargo pide reproducir, con lo que debe salir. */
const CASOS: { texto: string; espera: string | null; nota?: string }[] = [
  { texto: 'gallo pinto', espera: 'gallo pinto' },
  { texto: 'galletas oreo', espera: 'Oreo', nota: 'antes devolvia «galletas Tosh»' },
  { texto: 'yogurt descremado', espera: 'yogurt sin azúcar', nota: 'antes no devolvia nada' },
  { texto: 'galletas Recreo', espera: 'Recreo', nota: 'antes no devolvia nada' },
  { texto: 'galletas Chicky', espera: 'Chicky', nota: 'antes devolvia «galletas Club»' },
  { texto: 'leche agria descremada', espera: 'leche agria', nota: 'ya funcionaba antes' },
  { texto: 'kéfir', espera: 'kéfir' },
  { texto: 'leche 2% grasa', espera: 'leche 2% grasa', nota: 'ya funcionaba antes' },
]

async function main(): Promise<void> {
  console.log('\n── Los casos del encargo ──')
  for (const caso of CASOS) {
    const r = await buscarEquivalencia(CLINICA, caso.texto)
    const obtenido = r?.alimento ?? null
    const bien = obtenido === caso.espera
    const cola = caso.nota && bien ? ` · ${caso.nota}` : ''
    ok(bien, `«${caso.texto}» → ${obtenido ?? 'sin equivalencia'}${cola}`)
    if (!bien) console.log(`      esperado: ${caso.espera ?? 'sin equivalencia'}`)
  }

  console.log('\n── Sin sustituciones silenciosas ──')
  const recreo = await buscarEquivalencia(CLINICA, 'galletas Recreo')
  ok(
    recreo?.alimento !== 'galletas Tosh' && recreo?.alimento !== 'galletas Club',
    `«galletas Recreo» no devuelve otra galleta (devuelve ${recreo?.alimento ?? 'nada'})`,
  )

  for (const inventado of [
    'rodajas de kriptonita',
    'zzzzzz',
    'un alimento que no existe en ninguna lista',
  ]) {
    const r = await buscarEquivalencia(CLINICA, inventado)
    ok(r === null, `«${inventado}» no devuelve nada en vez de lo mas parecido`)
  }

  const vacio = await buscarEquivalencia(CLINICA, '   ')
  ok(vacio === null, 'un texto en blanco no devuelve nada')

  console.log('\n── Las 252 filas, por su propio nombre ──')
  const { rows } = await pool.query<{ alimento: string }>(
    `select alimento from equivalencia_intercambio
      where activo = true and clinica_id is null
      order by alimento`,
  )
  const perdidas: { alimento: string; devuelto: string | null }[] = []
  for (const fila of rows) {
    const r = await buscarEquivalencia(CLINICA, fila.alimento)
    if (r?.alimento !== fila.alimento) {
      perdidas.push({ alimento: fila.alimento, devuelto: r?.alimento ?? null })
    }
  }
  ok(
    perdidas.length === 0,
    `las ${rows.length} filas se encuentran por su propio nombre (fallan ${perdidas.length})`,
  )
  for (const p of perdidas) {
    console.log(`      «${p.alimento}» → ${p.devuelto ?? 'nada'}`)
  }

  console.log('\n── El grupo y el subtipo ayudan, pero nunca son el resultado ──')
  for (const generico of ['granos', 'galletas y snacks', 'descremados', 'harina', 'vegetal']) {
    const r = await buscarEquivalencia(CLINICA, generico)
    const esFila = rows.some((f) => f.alimento.toLowerCase() === generico.toLowerCase())
    ok(
      r === null || esFila,
      `«${generico}» (subtipo o grupo) no se devuelve como alimento${
        r ? ` — devolvio «${r.alimento}»` : ''
      }`,
    )
  }

  /*
   * El OTRO camino: `/calcular`.
   *
   * No usa `buscarEquivalencia` —empareja con el modelo sobre el catalogo
   * entero—, asi que esta correccion no lo cambia salvo en UNA cosa: los
   * sinonimos ahora viajan en el prompt. Ejecutarlo de verdad necesita una
   * llamada a la API de Claude y aqui no hay clave configurada; lo que si se
   * puede comprobar sin gastar una llamada es que el modelo RECIBE el dato.
   */
  console.log('\n── El camino de /calcular: qué ve el modelo ──')
  const catalogo = await leerCatalogo(CLINICA)
  ok(catalogo.length === 252, `el catálogo del prompt trae las ${catalogo.length} filas`)

  const prompt = construirPromptIdentificacion('galletas oreo y yogurt descremado', catalogo)
  ok(
    prompt.includes('Oreo (tambien: galletas oreo, galleta oreo)'),
    'la línea de «Oreo» lleva sus sinónimos',
  )
  ok(
    prompt.includes('yogurt sin azúcar (tambien: yogurt descremado, yogur descremado)'),
    'la línea de «yogurt sin azúcar» lleva los suyos',
  )
  ok(
    prompt.includes('[galletas y snacks]') && prompt.includes('[descremados]'),
    'y el subtipo sigue ahí, como antes',
  )
  const conAlias = catalogo.filter((e) => e.sinonimos.length > 0).length
  ok(conAlias === 2, `solo las dos filas sembradas llevan sinónimos (son ${conAlias})`)

  console.log(
    fallos === 0
      ? `\nTODO BIEN - ${total} comprobaciones\n`
      : `\nFALLOS: ${fallos} de ${total}\n`,
  )
}

await main()
  .catch((e) => {
    console.error(e)
    fallos += 1
  })
  .finally(() => closeDb())

process.exit(fallos === 0 ? 0 : 1)
