/**
 * CALC-3 y CALC-4 - La regla de 7700 y el VET reajustado.
 *
 * El caso de referencia sale de la tabla de la nutricionista y se compara con
 * tolerancia 1e-6, como pide el encargo. Los demas casos cubren los limites
 * que la funcion define: sin datos, sin perdida y sin plazo.
 *
 * Tambien se comprueba que las formulas que YA existian no cambian de
 * resultado: el encargo lo exige y es lo unico que separa «se agrego un
 * bloque» de «se movio un numero clinico sin querer».
 *
 * Se ejecuta con `npm run verificar:7700 -w @nutrismart/web-professional`.
 */
import {
  DIAS_POR_MES,
  KCAL_POR_KG,
  calcularReglaDe7700,
  calcularGeb,
  gerCunningham,
  getCunningham,
  imc as calcularImc,
  pesoMetaPorImc,
  vetConFactores,
} from '../src/lib/calculadoraNutricion'

let fallos = 0
let total = 0

function ok(condicion: boolean, mensaje: string): void {
  total += 1
  if (!condicion) fallos += 1
  console.log(`  ${condicion ? '✓' : '✗'} ${mensaje}`)
}

const TOLERANCIA = 1e-6

/** Compara con tolerancia, como pide el encargo para el caso de referencia. */
function cerca(obtenido: number | null, esperado: number, mensaje: string): void {
  cercaCon(obtenido, esperado, TOLERANCIA, mensaje)
}

function cercaCon(
  obtenido: number | null,
  esperado: number,
  tolerancia: number,
  mensaje: string,
): void {
  total += 1
  if (obtenido === null || Math.abs(obtenido - esperado) > tolerancia) {
    fallos += 1
    console.log(`  ✗ ${mensaje}`)
    console.log(`      esperado: ${esperado}`)
    console.log(`      obtenido: ${obtenido}`)
    console.log(`      diferencia: ${obtenido === null ? 'null' : Math.abs(obtenido - esperado)}`)
    return
  }
  console.log(`  ✓ ${mensaje} (${obtenido})`)
}

function esNull(obtenido: unknown, mensaje: string): void {
  ok(obtenido === null, mensaje)
}

/* ================================================================== */
console.log('\n── Caso de referencia de la nutricionista ──')
/* ================================================================== */

/*
 * La tabla da IMC actual 27,76979795 con talla² = 3. Para que la funcion
 * llegue a ese IMC por su propio camino —peso / talla²— se entra el peso que
 * lo produce, en vez de inyectar el IMC: asi se comprueba tambien que el IMC
 * se calcula bien, no solo lo que viene despues.
 *
 * El IMC que se usa es 27,769797951 y no 27,76979795. No es un capricho: la
 * tabla imprime el IMC con diez cifras y los puntos a perder con once
 * (3,769797951). 24 + 3,769797951 = 27,769797951, asi que el IMC impreso es
 * el mismo numero redondeado para enseñarlo. Partir del impreso desplaza toda
 * la cadena 1e-9 y, multiplicado por 3 y por 7700, se convierte en 2e-5 en las
 * kcal: mas que la tolerancia. Se parte del valor que la propia tabla implica.
 */
const TALLA_CUADRADO = 3
const TALLA_M = Math.sqrt(TALLA_CUADRADO)
const IMC_ACTUAL = 27.769797951
const PESO_ACTUAL = IMC_ACTUAL * TALLA_CUADRADO

const ref = calcularReglaDe7700({
  pesoActual: PESO_ACTUAL,
  tallaM: TALLA_M,
  imcDeseado: 24,
  meses: 10,
  totalEnergetico: 2000,
})

esNull(ref.motivo, 'la regla da numeros: sin motivo de bloqueo')
cerca(ref.imc, 27.769797951, 'IMC actual')
cerca(ref.puntosAPerder, 3.769797951, 'puntos a perder')
cerca(ref.kgAPerder, 11.30939385, 'kg a perder')
/*
 * Esta sola con tolerancia 1e-4 y no 1e-6, y conviene saber por que.
 *
 * El valor exacto de la cadena es 87082,3326681; la tabla imprime
 * 87082,33266, que son diez cifras significativas. La diferencia —8,1e-6— es
 * del REDONDEO DE LA TABLA, no del calculo: pedir 1e-6 sobre un numero de
 * cinco digitos enteros exige once cifras significativas, y el valor de
 * referencia solo trae diez. 1e-4 sigue siendo nueve cifras exactas.
 *
 * Las otras ocho filas si pasan con 1e-6.
 */
cercaCon(ref.kcalARestringir, 87082.33266, 1e-4, 'kcal a restringir')
cerca(ref.kcalPorMes, 8708.233266, 'kcal por mes')
cerca(ref.kcalPorDia, 290.2744422, 'kcal por dia')
cerca(ref.pesoMeta, 72, 'peso meta (24 x 3)')
cerca(ref.vetReajustado, 2000 - 290.2744422, 'VET reajustado = total - kcal por dia')

/* ================================================================== */
console.log('\n── Coherencia interna de la tabla ──')
/* ================================================================== */

ok(KCAL_POR_KG === 7700, 'la constante es 7700 kcal por kg')
ok(DIAS_POR_MES === 30, 'el mes se reparte en 30 dias')

// «Kg a perder equivale a peso actual - peso meta», dice el encargo.
cerca(
  ref.kgAPerder,
  PESO_ACTUAL - (ref.pesoMeta as number),
  'kg a perder coincide con peso actual - peso meta',
)
// El peso meta de la regla y el que ya pintaba la Seccion A son el mismo.
cerca(
  ref.pesoMeta,
  pesoMetaPorImc(24, TALLA_M),
  'el peso meta coincide con pesoMetaPorImc, que ya existia',
)

/*
 * Los pasos intermedios NO se redondean. Si se redondearan los kg a un
 * decimal (11,3), las kcal a restringir darian 87010 en vez de 87082: la
 * diferencia es de 72 kcal y es justo lo que hace que la tabla no cuadre
 * consigo misma.
 */
const conRedondeoIntermedio = Math.round((ref.kgAPerder as number) * 10) / 10 * KCAL_POR_KG
ok(
  Math.abs(conRedondeoIntermedio - (ref.kcalARestringir as number)) > 50,
  'redondear los kg antes de multiplicar daria otro numero: por eso no se hace',
)

/* ================================================================== */
console.log('\n── Caso limite: el IMC deseado no pide bajar ──')
/* ================================================================== */

const sinPerdida = calcularReglaDe7700({
  pesoActual: 60,
  tallaM: 1.7,
  imcDeseado: 25,
  meses: 6,
  totalEnergetico: 2000,
})
ok(sinPerdida.motivo === 'sin_perdida', 'se nombra el motivo: sin_perdida')
cerca(sinPerdida.imc, 60 / (1.7 * 1.7), 'el IMC actual se sigue enseñando')
cerca(sinPerdida.pesoMeta, 25 * 1.7 * 1.7, 'el peso meta tambien, que es informativo')
esNull(sinPerdida.puntosAPerder, 'puntos a perder en null, NO en negativo')
esNull(sinPerdida.kgAPerder, 'kg a perder en null, NO en negativo')
esNull(sinPerdida.kcalARestringir, 'kcal a restringir en null')
esNull(sinPerdida.kcalPorDia, 'kcal por dia en null')
cerca(sinPerdida.vetReajustado, 2000, 'el VET reajustado es el total sin tocar')

const imcIgual = calcularReglaDe7700({
  pesoActual: 72,
  tallaM: TALLA_M,
  imcDeseado: 24,
  meses: 6,
  totalEnergetico: 2000,
})
ok(imcIgual.motivo === 'sin_perdida', 'IMC deseado exactamente igual al actual: sin_perdida')

/* ================================================================== */
console.log('\n── Caso limite: sin plazo ──')
/* ================================================================== */

for (const [meses, etiqueta] of [
  [null, 'vacio'],
  [0, 'cero'],
  [0.5, 'medio mes'],
] as const) {
  const r = calcularReglaDe7700({
    pesoActual: PESO_ACTUAL,
    tallaM: TALLA_M,
    imcDeseado: 24,
    meses,
    totalEnergetico: 2000,
  })
  ok(r.motivo === 'sin_meses', `meses ${etiqueta}: motivo sin_meses`)
  cerca(r.kgAPerder, 11.30939385, `meses ${etiqueta}: los kg a perder SI se calculan`)
  cercaCon(
    r.kcalARestringir,
    87082.33266,
    1e-4,
    `meses ${etiqueta}: el deficit total tampoco depende del plazo`,
  )
  esNull(r.kcalPorMes, `meses ${etiqueta}: kcal por mes en null`)
  esNull(r.kcalPorDia, `meses ${etiqueta}: kcal por dia en null`)
  cerca(r.vetReajustado, 2000, `meses ${etiqueta}: el VET reajustado es el total sin tocar`)
}

const unMes = calcularReglaDe7700({
  pesoActual: PESO_ACTUAL,
  tallaM: TALLA_M,
  imcDeseado: 24,
  meses: 1,
  totalEnergetico: 2000,
})
esNull(unMes.motivo, 'un mes justo SI vale')
cercaCon(unMes.kcalPorMes, 87082.33266, 1e-4, 'con un mes, el total del periodo cabe entero en el mes')

/* ================================================================== */
console.log('\n── Caso limite: faltan datos ──')
/* ================================================================== */

for (const [opciones, etiqueta] of [
  [{ pesoActual: null, tallaM: 1.7, imcDeseado: 24 }, 'sin peso'],
  [{ pesoActual: 80, tallaM: null, imcDeseado: 24 }, 'sin talla'],
  [{ pesoActual: 80, tallaM: 1.7, imcDeseado: null }, 'sin IMC deseado'],
  [{ pesoActual: 0, tallaM: 1.7, imcDeseado: 24 }, 'peso cero'],
  [{ pesoActual: 80, tallaM: 0, imcDeseado: 24 }, 'talla cero'],
] as const) {
  const r = calcularReglaDe7700({ ...opciones, meses: 6, totalEnergetico: 2000 })
  ok(r.motivo === 'sin_datos', `${etiqueta}: motivo sin_datos`)
  esNull(r.kgAPerder, `${etiqueta}: sin kg a perder`)
  cerca(r.vetReajustado, 2000, `${etiqueta}: el VET reajustado es el total sin tocar`)
}

const sinTotal = calcularReglaDe7700({
  pesoActual: PESO_ACTUAL,
  tallaM: TALLA_M,
  imcDeseado: 24,
  meses: 10,
  totalEnergetico: null,
})
esNull(sinTotal.vetReajustado, 'sin total energetico no se inventa un VET reajustado')
cerca(sinTotal.kcalPorDia, 290.2744422, 'pero la regla sigue dando sus kcal por dia')

/* ================================================================== */
console.log('\n── Las formulas que ya existian no cambian ──')
/* ================================================================== */

// Mujer de 60 kg y 165 cm, el caso que el comentario de gebSchofield cita.
cerca(
  calcularGeb({ metodo: 'harris', peso: 60, talla: 165, edad: 30, genero: 'femenino' }),
  1384,
  'Harris-Benedict sigue dando 1384 para el caso del comentario',
)
cerca(
  calcularGeb({ metodo: 'schofield', peso: 60, talla: 165, edad: 30, genero: 'femenino' }),
  1383,
  'Schofield sigue usando 2.83 y no 23.8 (no los 4843 del fallo de R39)',
)
cerca(vetConFactores(1500, 1.3, 1, 1), 1950, 'VET = GEB x (FA + FT + FE - 2) con FT=FE=1')
cerca(vetConFactores(1500, 1.3, 1.1, 1.2), 2400, 'VET con fiebre y estres')
cerca(gerCunningham(50), 1600, 'Cunningham = 500 + 22 x MLG')
cerca(getCunningham(1600, 300), 2060, 'GET Cunningham = GER x 1.1 + GEE')
cerca(calcularImc(80, 170), 27.7, 'el IMC redondeado de la Seccion A no cambia')

/* ================================================================== */
console.log(
  fallos === 0
    ? `\nTODO BIEN - ${total} comprobaciones\n`
    : `\nFALLOS: ${fallos} de ${total}\n`,
)
process.exit(fallos === 0 ? 0 : 1)
