/**
 * Los grupos de alimentos que ve el paciente, con su dibujo — R59.
 *
 * ## De qué taxonomía salen, y por qué de esa
 *
 * De la del **código**, no de la de la base. Hay dos y **no coinciden**:
 *
 *   `grupo_intercambio` (tabla, migración 048)   `harina`, `azucar`,
 *                                                `proteina_magra`, `lácteo_descremado`…
 *   `METODOS_DIETA.ADA` (app profesional)        `Cereales`, `Azúcares`,
 *                                                `Carnes magras`, `Leche descremada`…
 *
 * La primera sirve para **calcular** el registro dietético del paciente; la
 * segunda es con la que la nutricionista **prescribe**, y es la que se guarda
 * en `conclusion_valoracion.datos_calculadora`. Lo que llega a esta pantalla
 * viene de ahí, así que el catálogo de dibujos se hace contra ESA.
 *
 * (Las dos divergen además en el azúcar: 15 g de CHO y 60 kcal en la tabla,
 * 5 y 20 en el código. Es un defecto anterior a esta rebanada; está
 * reportado y **no se toca aquí**.)
 *
 * ## Por qué un mapa y no el nombre del archivo
 *
 * Porque el grupo llega como **texto libre** desde un `jsonb`: si mañana se
 * ofrece otro método de dieta, llegarán nombres que este mapa no conoce. Con
 * `generico` como respaldo, esa tarjeta sale con un dibujo en vez de con un
 * hueco o con una petición a un archivo que no existe.
 */

/** Carpeta pública de la que se sirven. Mismo origen, nunca un CDN. */
const BASE = '/grupos'

/**
 * Nombre del grupo prescrito → archivo.
 *
 * Las claves se comparan **sin mayúsculas ni acentos** (ver `dibujoDeGrupo`),
 * porque «Azúcares» viaja tal como lo escribió la tabla de la calculadora y
 * una tilde de diferencia no puede dejar sin dibujo a una tarjeta.
 */
const POR_GRUPO: Record<string, string> = {
  'leche descremada': 'leche',
  'leche semidescremada': 'leche',
  'leche entera': 'leche',
  vegetales: 'vegetales',
  frutas: 'frutas',
  azucares: 'azucares',
  cereales: 'cereales',
  'carnes magras': 'carne-magra',
  'carnes semimagras': 'carne-semimagra',
  'carnes alta grasa': 'carne-alta-grasa',
  grasas: 'grasas',
}

/** Sin mayúsculas ni acentos, para que una tilde no deje una tarjeta sin dibujo. */
function clave(grupo: string): string {
  return grupo
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .trim()
}

/**
 * La ruta del dibujo de un grupo. Siempre devuelve algo.
 *
 * Nunca `null`: una tarjeta sin imagen rompe la cuadrícula y deja al paciente
 * con un hueco que parece un fallo de carga. El genérico es un plato con
 * cubiertos, que no promete nada que no sea comida.
 */
export function dibujoDeGrupo(grupo: string): string {
  return `${BASE}/${POR_GRUPO[clave(grupo)] ?? 'generico'}.svg`
}

/**
 * El texto alternativo del dibujo.
 *
 * El dibujo NO aporta información que no esté ya en el título de la tarjeta
 * —el grupo y sus porciones están escritos al lado—, así que para quien usa
 * lector de pantalla lo correcto es que no estorbe. Se marca decorativo con
 * `alt=""` y el título hace el trabajo; esta función existe para los casos en
 * que la imagen se use suelta, fuera de la tarjeta.
 */
export function textoAlternativo(grupo: string): string {
  return `Ilustración de ${grupo.toLowerCase()}`
}

/**
 * «1 porción» / «2 porciones», y las medias bien dichas.
 *
 * El singular solo con el uno exacto: «1,5 porciones» lleva plural, y «0,5
 * porciones» también. Es la regla del español, y es la clase de detalle que
 * delata que una pantalla se escribió con prisa.
 */
export function porcionesTexto(n: number): string {
  const limpio = Number.isInteger(n) ? String(n) : String(n).replace('.', ',')
  return `${limpio} ${n === 1 ? 'porción' : 'porciones'}`
}
