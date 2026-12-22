/**
 * DIET-2 - Precarga del ejemplo de menu desde el consumo usual.
 *
 * Cubre lo que pide el encargo: el mapeo de claves entre las dos tablas, la
 * extraccion de parentesis, el tope de longitud y que no se sobrescriba
 * contenido existente.
 *
 * Se ejecuta con `npm run verificar:precarga -w @nutrismart/web-professional`.
 * Sale con codigo 1 si falla algo, para que sirva en una tuberia.
 *
 * Son funciones puras a proposito: la logica que decide QUE texto se ofrece
 * vive en `lib/precargaMenu.ts` y no dentro del componente, justo para poder
 * comprobarla sin montar un navegador. Lo que el componente añade encima -el
 * cerrojo de una sola precarga y el distintivo- se comprueba leyendo el
 * codigo; no hay corredor de tests de React en el repo.
 */
import {
  TIEMPO_REGISTRO_A_PLAN,
  TIEMPOS_REGISTRO,
  TOPE_EJEMPLO_MENU,
  alimentosEntreParentesis,
  precargaDesdeConsumoUsual,
  recortar,
  textoPrecarga,
} from '../src/lib/precargaMenu'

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

/* ================================================================== */
console.log('\n── Mapeo de claves entre registro dietetico y plan ──')
/* ================================================================== */

igual(
  TIEMPO_REGISTRO_A_PLAN['merienda_manana'],
  'merienda_am',
  'merienda_manana -> merienda_am',
)
igual(TIEMPO_REGISTRO_A_PLAN['merienda_tarde'], 'merienda_pm', 'merienda_tarde -> merienda_pm')
igual(TIEMPO_REGISTRO_A_PLAN['desayuno'], 'desayuno', 'desayuno no cambia')
igual(TIEMPO_REGISTRO_A_PLAN['almuerzo'], 'almuerzo', 'almuerzo no cambia')
igual(TIEMPO_REGISTRO_A_PLAN['cena'], 'cena', 'cena no cambia')
igual(
  TIEMPO_REGISTRO_A_PLAN['colacion_nocturna'],
  'colacion_nocturna',
  'colacion_nocturna no cambia',
)
ok(
  TIEMPOS_REGISTRO.every((t) => TIEMPO_REGISTRO_A_PLAN[t] !== undefined),
  'las seis franjas del registro tienen destino en el plan',
)
ok(
  new Set(Object.values(TIEMPO_REGISTRO_A_PLAN)).size === TIEMPOS_REGISTRO.length,
  'el mapeo es uno a uno: dos franjas no caen en la misma del plan',
)

/* ================================================================== */
console.log('\n── Extraccion de parentesis ──')
/* ================================================================== */

igual(
  alimentosEntreParentesis('Entra a las 6, casi siempre (cafe con leche) y (2 panes)'),
  'cafe con leche, 2 panes',
  'varios grupos se unen por comas y el relato se descarta',
)
igual(alimentosEntreParentesis('Solo cafe negro'), null, 'sin parentesis devuelve null')
igual(
  alimentosEntreParentesis('toma (1 taza de cafe'),
  '1 taza de cafe',
  'un parentesis abierto y nunca cerrado vale hasta el final',
)
igual(alimentosEntreParentesis('nada util ()'), null, 'un parentesis vacio no cuenta')
igual(
  alimentosEntreParentesis('a veces ((gallo pinto))'),
  'gallo pinto',
  'un parentesis dentro de otro no parte el alimento',
)

igual(
  textoPrecarga('Entra a las 6, casi siempre (cafe con leche) y (2 panes)'),
  'cafe con leche, 2 panes',
  'textoPrecarga prefiere lo marcado cuando lo hay',
)
igual(
  textoPrecarga('Desayuna avena con banano'),
  'Desayuna avena con banano',
  'textoPrecarga usa el texto entero cuando no hay parentesis',
)
igual(textoPrecarga('   '), '', 'un texto en blanco no ofrece nada')
igual(textoPrecarga(''), '', 'un texto vacio no ofrece nada')

/* ================================================================== */
console.log('\n── Tope de longitud ──')
/* ================================================================== */

igual(TOPE_EJEMPLO_MENU, 1000, 'el tope es el CHECK de plan_comida (1000)')

const corto = 'avena con banano'
igual(recortar(corto), corto, 'lo que cabe no se toca')

const largo = ('palabra '.repeat(200)).trim() // 1599 caracteres
const recortado = recortar(largo)
ok(recortado.length <= TOPE_EJEMPLO_MENU, `el recorte respeta el tope (${recortado.length} <= 1000)`)
ok(!recortado.endsWith('palab'), 'no se corta una palabra a la mitad')
ok(recortado.endsWith('palabra'), 'termina en una palabra completa')
ok(!recortado.endsWith(' '), 'no deja un espacio colgando al final')

const sinEspacios = 'a'.repeat(1500)
igual(recortar(sinEspacios).length, 1000, 'un texto sin espacios se corta en seco al tope')

// Una sola palabra larga seguida de poco texto: respetar la palabra costaria
// mas de lo que salva, asi que se corta en seco.
const palabraEnorme = 'x'.repeat(900) + ' ' + 'y'.repeat(300)
ok(
  recortar(palabraEnorme).length <= TOPE_EJEMPLO_MENU,
  'con una palabra enorme tambien se respeta el tope',
)

igual(
  textoPrecarga('(' + 'pan '.repeat(400) + ')', 1000).length <= 1000,
  true,
  'lo extraido de parentesis tambien pasa por el tope',
)

/* ================================================================== */
console.log('\n── No se sobrescribe lo que ya tiene contenido ──')
/* ================================================================== */

const filas = [
  { tiempoComida: 'desayuno', alimentos: 'cafe con leche y pan' },
  { tiempoComida: 'merienda_manana', alimentos: 'una fruta' },
  { tiempoComida: 'almuerzo', alimentos: 'casado con pollo' },
  { tiempoComida: 'merienda_tarde', alimentos: 'galletas' },
  { tiempoComida: 'cena', alimentos: 'sopa' },
  { tiempoComida: 'colacion_nocturna', alimentos: 'un vaso de leche' },
]

igual(
  precargaDesdeConsumoUsual(filas, new Set()),
  {
    desayuno: 'cafe con leche y pan',
    merienda_am: 'una fruta',
    almuerzo: 'casado con pollo',
    merienda_pm: 'galletas',
    cena: 'sopa',
    colacion_nocturna: 'un vaso de leche',
  },
  'con el plan vacio se precargan las seis, ya traducidas',
)

igual(
  precargaDesdeConsumoUsual(filas, new Set(['desayuno', 'merienda_pm'])),
  {
    merienda_am: 'una fruta',
    almuerzo: 'casado con pollo',
    cena: 'sopa',
    colacion_nocturna: 'un vaso de leche',
  },
  'las franjas con contenido quedan fuera del resultado',
)

igual(
  precargaDesdeConsumoUsual(filas, new Set(TIEMPOS_REGISTRO.map((t) => TIEMPO_REGISTRO_A_PLAN[t]))),
  {},
  'con el plan entero escrito no se precarga nada',
)

igual(precargaDesdeConsumoUsual([], new Set()), {}, 'sin consumo usual no pasa nada')

igual(
  precargaDesdeConsumoUsual([{ tiempoComida: 'media_manana', alimentos: 'algo' }], new Set()),
  {},
  'una franja que no esta en el mapa se ignora en vez de adivinarse',
)

igual(
  precargaDesdeConsumoUsual([{ tiempoComida: 'desayuno', alimentos: '   ' }], new Set()),
  {},
  'una franja en blanco no crea una entrada vacia',
)

igual(
  precargaDesdeConsumoUsual(
    [
      { tiempoComida: 'desayuno', alimentos: 'primera' },
      { tiempoComida: 'desayuno', alimentos: 'segunda' },
    ],
    new Set(),
  ),
  { desayuno: 'primera' },
  'ante una franja repetida manda la primera',
)

igual(
  precargaDesdeConsumoUsual(
    [{ tiempoComida: 'almuerzo', alimentos: 'come fuera, pide (casado con pollo)' }],
    new Set(),
  ),
  { almuerzo: 'casado con pollo' },
  'la precarga aplica la regla de los parentesis',
)

/* ================================================================== */
console.log('\n── El caso real de R59, entero ──')
/* ================================================================== */

/*
 * El escenario que se reporto: las dos pantallas con sus nombres distintos
 * de tiempo de comida, una franja SIN texto y una CON texto en las dos.
 *
 * Se comprueba de una pieza, y no por partes, porque es asi como falla:
 * cada regla por separado ya estaba probada arriba, y aun asi el caso
 * completo no rellenaba nada.
 */

const CONSUMO_USUAL_REAL = [
  // Las dos meriendas, que son las que cambian de nombre entre pantallas.
  { tiempoComida: 'merienda_manana', alimentos: 'A media manana (una fruta)' },
  { tiempoComida: 'merienda_tarde', alimentos: 'Por la tarde (un yogur) y (galletas)' },
  // Una franja con texto en las dos pantallas: el plan ya la tiene escrita.
  { tiempoComida: 'almuerzo', alimentos: 'Come fuera, pide (casado con pollo)' },
  // Una franja SIN texto en el consumo usual.
  { tiempoComida: 'cena', alimentos: '' },
  // Y una con texto que el plan tiene vacia: esta si se precarga.
  { tiempoComida: 'desayuno', alimentos: 'Entra a las 6, (cafe con leche) y (2 panes)' },
]

/** Lo que el plan YA tiene escrito: solo el almuerzo. */
const PLAN_CON_ALMUERZO = new Set(['almuerzo'])

igual(
  precargaDesdeConsumoUsual(CONSUMO_USUAL_REAL, PLAN_CON_ALMUERZO),
  {
    merienda_am: 'una fruta',
    merienda_pm: 'un yogur, galletas',
    desayuno: 'cafe con leche, 2 panes',
  },
  'el caso real: las meriendas cambian de nombre, la vacia no entra y el almuerzo escrito no se pisa',
)

igual(
  Object.keys(precargaDesdeConsumoUsual(CONSUMO_USUAL_REAL, PLAN_CON_ALMUERZO)).includes('cena'),
  false,
  'la franja sin texto no crea una entrada en el plan',
)

igual(
  Object.keys(precargaDesdeConsumoUsual(CONSUMO_USUAL_REAL, PLAN_CON_ALMUERZO)).includes('almuerzo'),
  false,
  'y la que el plan ya tenia escrita NO se toca, aunque el consumo usual traiga texto',
)

/*
 * Con el plan en blanco, las cuatro franjas con texto entran — incluido el
 * almuerzo. Es el otro lado de la misma regla: lo que no se precarga no es
 * «el almuerzo», es «lo que ya estaba escrito».
 */
igual(
  precargaDesdeConsumoUsual(CONSUMO_USUAL_REAL, new Set()),
  {
    merienda_am: 'una fruta',
    merienda_pm: 'un yogur, galletas',
    almuerzo: 'casado con pollo',
    desayuno: 'cafe con leche, 2 panes',
  },
  'con el plan en blanco entran las cuatro franjas que tienen texto',
)

/* ================================================================== */
console.log(
  fallos === 0
    ? `\nTODO BIEN - ${total} comprobaciones\n`
    : `\nFALLOS: ${fallos} de ${total}\n`,
)
process.exit(fallos === 0 ? 0 : 1)
