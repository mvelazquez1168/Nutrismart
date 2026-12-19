/**
 * Precarga del «ejemplo de menú» del plan desde el consumo usual — DIET-2.
 *
 * ## Qué problema resuelve
 *
 * El profesional escribe en el consumo usual lo que el paciente le cuenta que
 * come, y después, al armar el plan, vuelve a teclear casi lo mismo en el
 * ejemplo de menú de cada tiempo de comida. Son dos textos libres en dos
 * tablas distintas sin ninguna relación entre sí: nadie los copiaba por gusto,
 * los copiaba porque no había otra forma.
 *
 * ## De texto a texto, y nada más
 *
 * La precarga NO llama a `/calcular`, no toca la lista de intercambios y no
 * cambia el modelo. Coge el texto guardado, elige qué parte de él sirve y lo
 * deja escrito en el editor. A partir de ahí es un campo normal: el
 * profesional lo edita, lo borra o lo deja, y se guarda con el plan como
 * cualquier otra cosa que hubiera escrito él.
 *
 * ## Las tres decisiones que no son obvias
 *
 * 1. **Las claves de merienda no coinciden entre las dos tablas.** El registro
 *    dietético usa `merienda_manana` / `merienda_tarde` (migración 043) y el
 *    plan usa `merienda_am` / `merienda_pm` (migración 041, que estrenó enum
 *    propio a propósito). Sin traducir, dos de las seis franjas se perderían
 *    en silencio — y serían justo las dos que menos se revisan.
 * 2. **Los paréntesis mandan si los hay.** En consumo usual el texto mezcla
 *    relato clínico con los alimentos marcados entre paréntesis. Precargar la
 *    frase entera metería «entra a trabajar a las 6» dentro de un menú. Si no
 *    hay paréntesis no hay nada marcado, y entonces el texto completo es lo
 *    mejor que se puede ofrecer.
 * 3. **El tope de 1000 es de la base**, no un capricho: `plan_comida.ejemplo_menu`
 *    lo lleva como CHECK. Recortar a mitad de palabra deja un menú que dice
 *    «2 rebanadas de pan inte», así que se corta por el último espacio.
 */

/** Las seis franjas del registro dietético (migración 043). */
export const TIEMPOS_REGISTRO = [
  'desayuno',
  'merienda_manana',
  'almuerzo',
  'merienda_tarde',
  'cena',
  'colacion_nocturna',
] as const

export type TiempoRegistro = (typeof TIEMPOS_REGISTRO)[number]

/**
 * Del tiempo de comida del REGISTRO al del PLAN.
 *
 * Cuatro coinciden literalmente y dos no. Se escriben las seis igual, sin
 * atajos del tipo «si no está en el mapa, úsalo tal cual»: ese atajo haría que
 * una clave nueva en cualquiera de las dos tablas se colara sin avisar.
 */
export const TIEMPO_REGISTRO_A_PLAN: Record<TiempoRegistro, string> = {
  desayuno: 'desayuno',
  merienda_manana: 'merienda_am',
  almuerzo: 'almuerzo',
  merienda_tarde: 'merienda_pm',
  cena: 'cena',
  colacion_nocturna: 'colacion_nocturna',
}

/** Tope de `plan_comida.ejemplo_menu` (migración 041). */
export const TOPE_EJEMPLO_MENU = 1000

/**
 * El contenido de los paréntesis, unido por comas; null si no hay ninguno.
 *
 * Misma regla que `apps/api/src/dietetico/parentesis.ts`, incluido aceptar un
 * paréntesis abierto y nunca cerrado: es lo que queda al guardar a medias, y
 * descartarlo perdería justo el alimento que se estaba marcando.
 *
 * Está duplicada a propósito y no importada: el cliente no comparte código con
 * la API, y la alternativa —un endpoint que devuelva el texto ya recortado—
 * metería una decisión de presentación del editor dentro del servidor.
 */
export function alimentosEntreParentesis(texto: string): string | null {
  const grupos: string[] = []
  let dentro = false
  let actual = ''

  for (const c of texto) {
    if (c === '(') {
      // Un «(» dentro de otro no abre nada nuevo: no hay anidamiento que
      // signifique algo aquí, y tratarlo como apertura partiría el alimento.
      if (!dentro) {
        dentro = true
        actual = ''
      }
      continue
    }
    if (c === ')') {
      if (dentro) {
        const limpio = actual.trim()
        if (limpio !== '') grupos.push(limpio)
        dentro = false
        actual = ''
      }
      continue
    }
    if (dentro) actual += c
  }

  if (dentro) {
    const limpio = actual.trim()
    if (limpio !== '') grupos.push(limpio)
  }

  return grupos.length === 0 ? null : grupos.join(', ')
}

/**
 * Recorta sin partir una palabra.
 *
 * Si el último espacio queda demasiado atrás —una sola palabra larguísima, o
 * un texto sin espacios— se corta en seco: más vale un corte feo que devolver
 * algo más largo que el tope y que la base rechace al guardar.
 */
export function recortar(texto: string, tope = TOPE_EJEMPLO_MENU): string {
  if (texto.length <= tope) return texto
  const cortado = texto.slice(0, tope)
  const ultimoEspacio = cortado.lastIndexOf(' ')
  // La mitad del tope como suelo: por debajo de eso, respetar la palabra
  // costaría más texto del que salva.
  if (ultimoEspacio > tope / 2) return cortado.slice(0, ultimoEspacio).trimEnd()
  return cortado.trimEnd()
}

/**
 * El texto que se ofrece para una franja: lo marcado, o todo, recortado.
 *
 * Devuelve '' cuando no hay nada que ofrecer, para que quien llama no tenga
 * que distinguir entre null, undefined y espacios en blanco.
 */
export function textoPrecarga(alimentos: string, tope = TOPE_EJEMPLO_MENU): string {
  const marcados = alimentosEntreParentesis(alimentos)
  const elegido = (marcados ?? alimentos).trim()
  return elegido === '' ? '' : recortar(elegido, tope)
}

/** Una franja del consumo usual, tal como la devuelve la API. */
export interface FilaConsumoUsual {
  tiempoComida: string
  alimentos: string
}

/**
 * Qué precargar, por clave del PLAN.
 *
 * `yaConContenido` son las franjas que el plan ya tiene escritas: no se tocan
 * nunca. Es la regla que impide que abrir el editor pise lo que el profesional
 * redactó en otra sesión.
 *
 * Devuelve solo lo que hay que escribir. Una franja ausente del resultado es
 * una franja que se deja como está, que no es lo mismo que una franja vacía.
 */
export function precargaDesdeConsumoUsual(
  filas: FilaConsumoUsual[],
  yaConContenido: ReadonlySet<string>,
  tope = TOPE_EJEMPLO_MENU,
): Record<string, string> {
  const salida: Record<string, string> = {}

  for (const fila of filas) {
    const clavePlan = TIEMPO_REGISTRO_A_PLAN[fila.tiempoComida as TiempoRegistro]
    // Una franja que no esté en el mapa se ignora: antes que adivinar a qué
    // tiempo del plan corresponde, se deja sin precargar y se ve vacía.
    if (!clavePlan) continue
    if (yaConContenido.has(clavePlan)) continue
    // Dos filas del registro no pueden caer en la misma franja del plan —el
    // mapa es uno a uno— pero si el jsonb trajera una franja repetida, manda
    // la primera y no la última.
    if (clavePlan in salida) continue

    const texto = textoPrecarga(fila.alimentos, tope)
    if (texto !== '') salida[clavePlan] = texto
  }

  return salida
}
