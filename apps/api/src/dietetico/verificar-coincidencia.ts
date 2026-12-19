/**
 * DIET-1 - La regla de coincidencia, sin base de datos.
 *
 * `verificar-busqueda.ts` comprueba el resultado contra las 252 filas reales;
 * esto comprueba la REGLA: plurales, palabras vacias, sinonimos, el desempate
 * por especificidad y que un parecido debil no sustituya un alimento por otro.
 *
 * Se ejecuta con `npm run verificar:coincidencia -w @nutrismart/api`.
 */
import {
  MARGEN_INEQUIVOCO,
  UMBRAL_SIMILITUD,
  elegirEquivalencia,
  palabrasSignificativas,
  similitud,
  singular,
  type FilaBuscable,
} from './busqueda.js'

let fallos = 0
let total = 0

function ok(condicion: boolean, mensaje: string): void {
  total += 1
  if (!condicion) fallos += 1
  console.log(`  ${condicion ? '✓' : '✗'} ${mensaje}`)
}

function igual(obtenido: unknown, esperado: unknown, mensaje: string): void {
  const a = JSON.stringify(obtenido)
  const b = JSON.stringify(esperado)
  total += 1
  if (a !== b) {
    fallos += 1
    console.log(`  ✗ ${mensaje}`)
    console.log(`      esperado: ${b}`)
    console.log(`      obtenido: ${a}`)
    return
  }
  console.log(`  ✓ ${mensaje}`)
}

const fila = (alimento: string, extra: Partial<FilaBuscable> = {}): FilaBuscable => ({
  alimento,
  sinonimos: [],
  subtipo: null,
  grupo: null,
  propio: false,
  ...extra,
})

const elegir = (filas: FilaBuscable[], texto: string) =>
  elegirEquivalencia(filas, texto)?.alimento ?? null

console.log('\n── Normalizacion ──')
igual(singular('galletas'), 'galleta', 'plural simple en -s')
igual(singular('panes'), 'pan', 'plural en -es')
igual(singular('mes'), 'mes', 'una palabra corta en -es no se toca')
igual(singular('arroz'), 'arroz', 'una palabra en -z no se toca')
igual(palabrasSignificativas('galletas de arroz'), ['galleta', 'arroz'], 'se quitan las vacias')
igual(palabrasSignificativas('yogurt sin azúcar'), ['yogurt', 'sin', 'azucar'], '«sin» NO es vacia')
igual(palabrasSignificativas('leche 2% grasa'), ['leche', '2', 'grasa'], 'el % no estorba')
igual(palabrasSignificativas('ñampí'), ['nampi'], 'tildes y enes fuera')

console.log('\n── Todas las palabras del nombre tienen que estar ──')
const galletas = [
  fila('Oreo', { subtipo: 'galletas y snacks', grupo: 'harina' }),
  fila('galletas Tosh', { subtipo: 'galletas y snacks', grupo: 'harina' }),
  fila('galletas Club', { subtipo: 'galletas y snacks', grupo: 'harina' }),
  fila('Recreo', { subtipo: 'galletas y snacks', grupo: 'harina' }),
]
igual(elegir(galletas, 'galletas oreo'), 'Oreo', '«galletas oreo» → Oreo')
igual(elegir(galletas, 'galletas Recreo'), 'Recreo', '«galletas Recreo» → Recreo, no Tosh ni Club')
igual(elegir(galletas, 'oreo'), 'Oreo', 'el nombre a secas tambien')
igual(elegir(galletas, 'galletas'), null, 'solo el generico no elige ninguna')
igual(elegir(galletas, 'galletas Tosh'), 'galletas Tosh', 'la que si se nombro entera')

console.log('\n── Sinonimos ──')
const lacteos = [
  fila('yogurt sin azúcar', {
    sinonimos: ['yogurt descremado', 'yogur descremado'],
    subtipo: 'descremados',
    grupo: 'lácteo_descremado',
  }),
  fila('yogurt regular azucarado', { subtipo: 'semidescremados', grupo: 'lácteo_semidescremado' }),
]
igual(elegir(lacteos, 'yogurt descremado'), 'yogurt sin azúcar', 'por sinonimo')
igual(elegir(lacteos, 'yogur descremado'), 'yogurt sin azúcar', 'el otro sinonimo')
igual(elegir(lacteos, 'yogurt sin azucar'), 'yogurt sin azúcar', 'por su nombre, sin tildes')
igual(elegir(lacteos, 'yogurt'), null, '«yogurt» a secas no decide entre dos yogures')

console.log('\n── Gana la coincidencia mas especifica ──')
const leches = [
  fila('leche agria', { subtipo: 'descremados', grupo: 'lácteo_descremado' }),
  fila('leche 2% grasa', { subtipo: 'semidescremados', grupo: 'lácteo_semidescremado' }),
]
igual(elegir(leches, 'leche agria descremada'), 'leche agria', 'dos palabras ganan a una')
igual(elegir(leches, 'leche 2% grasa'), 'leche 2% grasa', 'el porcentaje cuenta como palabra')

const especificidad = [fila('arroz'), fila('arroz blanco'), fila('arroz blanco cocido')]
igual(elegir(especificidad, 'arroz blanco'), 'arroz blanco', 'la mas especifica que cabe entera')
igual(
  elegir(especificidad, 'arroz blanco cocido'),
  'arroz blanco cocido',
  'y la mas larga cuando se nombra entera',
)

console.log('\n── El subtipo y el grupo desempatan, no deciden ──')
const contexto = [
  fila('yogurt', { subtipo: 'descremados', grupo: 'lácteo_descremado' }),
  fila('yogurt', { subtipo: 'enteros', grupo: 'lácteo_entero' }),
]
// Las dos coinciden por nombre; la palabra sobrante «descremado» la explica
// el subtipo de la primera.
const ganador = elegirEquivalencia(contexto, 'yogurt descremado')
ok(ganador?.subtipo === 'descremados', 'la palabra sobrante la explica el subtipo de la ganadora')

console.log('\n── La fila propia de la clinica gana a igualdad ──')
const propias = [
  fila('casado', { propio: false }),
  fila('casado', { propio: true, subtipo: 'de la casa' }),
]
ok(elegirEquivalencia(propias, 'casado')?.propio === true, 'gana la propia de la clinica')

console.log('\n── Sin sustituciones silenciosas ──')
const sueltos = [fila('mantequilla'), fila('natilla'), fila('margarina')]
igual(elegir(sueltos, 'natilla'), 'natilla', 'lo escrito exacto si se encuentra')
igual(elegir(sueltos, 'rodajas de kriptonita'), null, 'un alimento inventado no devuelve nada')
ok(
  similitud('mantequilla', 'natilla') < UMBRAL_SIMILITUD,
  `«natilla» no se parece bastante a «mantequilla» (${similitud('mantequilla', 'natilla').toFixed(3)})`,
)
ok(
  similitud('galletas tosh', 'galletas oreo') < UMBRAL_SIMILITUD,
  `el parecido que antes elegia «galletas Tosh» ya no alcanza (${similitud('galletas tosh', 'galletas oreo').toFixed(3)})`,
)

// Dos filas casi identicas: por mucho que se parezca, el texto no alcanza
// para decidir, asi que no se elige ninguna.
const ambiguas = [fila('arroz integrall'), fila('arroz integrale')]
igual(elegir(ambiguas, 'arroz integral'), null, 'dos candidatas igual de parecidas → nada')
ok(UMBRAL_SIMILITUD >= 0.7, `el umbral del ultimo recurso es alto (${UMBRAL_SIMILITUD})`)
ok(MARGEN_INEQUIVOCO > 0, `y exige margen sobre el segundo (${MARGEN_INEQUIVOCO})`)

console.log('\n── Bordes ──')
igual(elegir([], 'lo que sea'), null, 'sin filas no hay resultado')
igual(elegir(galletas, ''), null, 'texto vacio')
igual(elegir(galletas, '   '), null, 'solo espacios')
igual(elegir(galletas, '((('), null, 'solo signos')

console.log(
  fallos === 0 ? `\nTODO BIEN - ${total} comprobaciones\n` : `\nFALLOS: ${fallos} de ${total}\n`,
)
process.exit(fallos === 0 ? 0 : 1)
