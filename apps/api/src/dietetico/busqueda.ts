/**
 * Emparejar lo que el profesional escribe con una fila de la lista de
 * intercambios — DIET-1.
 *
 * ## Que estaba mal
 *
 * La version anterior hacia tres cosas en SQL: igualdad exacta, contencion
 * con cobertura del 60 %, y parecido por trigramas con umbral 0,45. Las tres
 * sobre UN campo, `alimento`.
 *
 * La contencion iba al reves de como se escribe: exigia que el nombre
 * GUARDADO estuviera dentro de lo ESCRITO y ademas lo cubriera en un 60 %.
 * «Oreo» cabe en «galletas oreo» pero solo cubre el 36 %, asi que se
 * descartaba — y entonces ganaba el parecido de letras, que devolvia
 * «galletas Tosh». El profesional veia una galleta por otra, con sus valores,
 * y nada en pantalla decia que hubo una sustitucion.
 *
 * ## Que hace ahora
 *
 * Compara PALABRAS, no subcadenas. Un alimento coincide cuando todas las
 * palabras significativas de su nombre —o de alguno de sus sinonimos—
 * aparecen entre las palabras de lo escrito. «Oreo» ⊆ «galletas oreo»:
 * coincide. «galletas Tosh» ⊄ «galletas oreo»: no coincide, y ya no hay forma
 * de que gane.
 *
 * Las palabras sobrantes de lo escrito no estorban, pero tampoco salen
 * gratis: si el subtipo o el grupo de la fila las explican —«galletas» es el
 * subtipo de «Oreo»— la coincidencia puntua mas alto. Es lo que hace que
 * gane la mas especifica.
 *
 * ## Lo que NO hace, a proposito
 *
 * No sustituye en silencio. El parecido por letras quedo como ultimo recurso
 * y solo cuando es INEQUIVOCO: muy alto y claramente por delante del
 * segundo. Ante la duda no se devuelve nada, y la interfaz ya sabe decir «sin
 * equivalencia». Para un calculo clinico, un hueco que el profesional corrige
 * es mejor que un acierto plausible que nadie revisa — el mismo criterio que
 * ya traia el codigo anterior, llevado hasta el final.
 */

/**
 * Palabras que no distinguen a un alimento de otro.
 *
 * Se quitan de los NOMBRES para decidir la coincidencia, no del texto
 * escrito: si «de» contara, «galletas de arroz» exigiria que el profesional
 * escribiera el «de».
 *
 * `sin` NO esta en la lista aunque sea una preposicion. «yogurt sin azucar» y
 * «yogurt con azucar» son dos filas distintas con grupos distintos, y
 * tratarlas como la misma es exactamente el error que esto viene a evitar.
 */
const VACIAS = new Set([
  'de',
  'del',
  'la',
  'las',
  'el',
  'los',
  'un',
  'una',
  'unos',
  'unas',
  'y',
  'o',
  'en',
  'a',
  'al',
  'por',
  'para',
])

/** Minusculas y sin tildes. Misma normalizacion que `alimento_texto_busqueda`. */
export function sinTildes(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ñ/gi, 'n')
    .toLowerCase()
}

/**
 * Plural simple a singular, para comparar.
 *
 * «galletas» y «galleta» son la misma palabra para esto. Se aplica a los dos
 * lados, asi que no importa cual se escribio.
 *
 * Es deliberadamente tonto: no sabe de plurales irregulares ni los quiere
 * saber. Un «singularizador» listo acabaria juntando palabras que no son la
 * misma, y en una lista de intercambios eso manda un alimento al grupo de
 * otro.
 */
export function singular(palabra: string): string {
  if (palabra.length > 4 && palabra.endsWith('es')) return palabra.slice(0, -2)
  if (palabra.length > 3 && palabra.endsWith('s')) return palabra.slice(0, -1)
  return palabra
}

/**
 * Las palabras de un texto, normalizadas.
 *
 * Se parte por todo lo que no sea letra o numero, asi que «leche 2% grasa» da
 * ['leche', '2', 'grasa'] y el porcentaje no estorba.
 */
export function palabras(texto: string): string[] {
  return sinTildes(texto)
    .split(/[^a-z0-9]+/)
    .filter((p) => p !== '')
    .map(singular)
}

/** Las palabras que distinguen: sin las vacias. */
export function palabrasSignificativas(texto: string): string[] {
  return palabras(texto).filter((p) => !VACIAS.has(p))
}

/** Una fila de la lista, con todo lo que la busqueda mira. */
export interface FilaBuscable {
  alimento: string
  sinonimos: string[]
  subtipo: string | null
  /** Nombre del grupo de intercambio al que pertenece la fila. */
  grupo: string | null
  /** true = es de la clinica, no global. Gana a igualdad. */
  propio: boolean
}

export interface Coincidencia<T extends FilaBuscable> {
  fila: T
  /** Cuantas palabras del nombre (o del sinonimo) se encontraron. */
  palabrasNombre: number
  /** Cuantas palabras sobrantes de lo escrito explican el subtipo o el grupo. */
  palabrasContexto: number
  /** Parecido por trigramas, solo para el ultimo recurso. */
  similitud: number
}

/* ------------------------------------------------------------------ */
/* Parecido por trigramas, el de pg_trgm                               */
/* ------------------------------------------------------------------ */

/**
 * Trigramas al estilo de `pg_trgm`: cada palabra con dos espacios delante y
 * uno detras.
 *
 * Se reimplementa en vez de llamar a `similarity()` de Postgres porque esta
 * decision ya no se toma en SQL: la toma `elegirEquivalencia`, que se puede
 * probar sin base de datos. Y porque mezclar un orden calculado aqui con otro
 * calculado alla es como acaban dos listas que deberian ser la misma siendo
 * distintas.
 */
export function trigramas(texto: string): Set<string> {
  const salida = new Set<string>()
  for (const palabra of sinTildes(texto).split(/[^a-z0-9]+/)) {
    if (palabra === '') continue
    const relleno = `  ${palabra} `
    for (let i = 0; i + 3 <= relleno.length; i += 1) salida.add(relleno.slice(i, i + 3))
  }
  return salida
}

/** Jaccard sobre trigramas, como `similarity()`. */
export function similitud(a: string, b: string): number {
  const A = trigramas(a)
  const B = trigramas(b)
  if (A.size === 0 || B.size === 0) return 0
  let comunes = 0
  for (const t of A) if (B.has(t)) comunes += 1
  const union = A.size + B.size - comunes
  return union === 0 ? 0 : comunes / union
}

/* ------------------------------------------------------------------ */
/* La decision                                                         */
/* ------------------------------------------------------------------ */

/**
 * Umbral del ultimo recurso.
 *
 * Mas alto que el 0,45 de antes, y con margen: el parecido por letras ya no
 * decide salvo que sea inequivoco. 0,45 era lo bastante bajo para que
 * «galletas oreo» acabara en «galletas Tosh» (0,474).
 */
export const UMBRAL_SIMILITUD = 0.7

/**
 * Distancia minima al segundo candidato para fiarse del primero.
 *
 * Dos filas igual de parecidas significan que el texto no alcanza para
 * decidir, por alta que sea la cifra. Entonces no se elige: se devuelve nada.
 */
export const MARGEN_INEQUIVOCO = 0.1

/**
 * Elige la fila que corresponde a lo escrito, o `null`.
 *
 * El orden de desempate es, en este orden:
 *
 *   1. Mas palabras del nombre coincidentes — la coincidencia mas especifica.
 *      «leche agria» (2) gana a una fila «leche» (1) para «leche agria
 *      descremada».
 *   2. Mas palabras sobrantes explicadas por el subtipo o el grupo.
 *   3. La fila PROPIA de la clinica sobre la global. Se conserva de la
 *      version anterior: si alguien dio de alta «casado del dia» en su
 *      clinica, es lo que quiere encontrar.
 *   4. El nombre mas largo, que es el mas especifico de los que quedan.
 */
export function elegirEquivalencia<T extends FilaBuscable>(
  filas: T[],
  texto: string,
): T | null {
  const escrito = palabras(texto)
  if (escrito.length === 0) return null
  const escritoSet = new Set(escrito)

  const porPalabras: Coincidencia<T>[] = []
  const porParecido: Coincidencia<T>[] = []

  for (const fila of filas) {
    /*
     * El nombre y cada sinonimo compiten por separado y gana el que mas
     * palabras encaje. Un sinonimo es otro nombre del mismo alimento, no una
     * bolsa de palabras: juntarlos todos dejaria que media frase de uno y
     * media del otro formaran una coincidencia que nadie escribio.
     */
    let mejorNombre = 0
    let encaja = false
    for (const nombre of [fila.alimento, ...fila.sinonimos]) {
      const palabrasNombre = palabrasSignificativas(nombre)
      if (palabrasNombre.length === 0) continue
      if (palabrasNombre.every((p) => escritoSet.has(p))) {
        encaja = true
        mejorNombre = Math.max(mejorNombre, palabrasNombre.length)
      }
    }

    if (encaja) {
      /*
       * Lo que sobra de lo escrito, explicado por el subtipo o el grupo.
       *
       * Aqui es donde entran los dos campos que el encargo pide mirar, y
       * donde NO pueden convertirse en el resultado: solo suben la posicion
       * de una fila que ya coincidio por su nombre.
       */
      const delNombre = new Set(
        [fila.alimento, ...fila.sinonimos].flatMap((n) => palabrasSignificativas(n)),
      )
      const contexto = new Set([
        ...palabrasSignificativas(fila.subtipo ?? ''),
        ...palabrasSignificativas(fila.grupo ?? ''),
      ])
      const palabrasContexto = escrito.filter(
        (p) => !delNombre.has(p) && contexto.has(p),
      ).length

      porPalabras.push({ fila, palabrasNombre: mejorNombre, palabrasContexto, similitud: 0 })
      continue
    }

    // Candidato de ultimo recurso. Se mide contra el nombre y cada sinonimo y
    // vale el mejor.
    const s = Math.max(
      ...[fila.alimento, ...fila.sinonimos].map((n) => similitud(n, texto)),
    )
    if (s > 0) porParecido.push({ fila, palabrasNombre: 0, palabrasContexto: 0, similitud: s })
  }

  if (porPalabras.length > 0) {
    porPalabras.sort(
      (a, b) =>
        b.palabrasNombre - a.palabrasNombre ||
        b.palabrasContexto - a.palabrasContexto ||
        Number(b.fila.propio) - Number(a.fila.propio) ||
        b.fila.alimento.length - a.fila.alimento.length,
    )
    return porPalabras[0]!.fila
  }

  /*
   * Ultimo recurso, y solo si es inequivoco. Dos condiciones, no una:
   * suficientemente parecido Y suficientemente por delante del siguiente.
   * Con una sola, «natilla» volveria a encontrar «mantequilla» el dia que
   * alguien baje el umbral medio punto.
   */
  porParecido.sort((a, b) => b.similitud - a.similitud)
  const mejor = porParecido[0]
  if (!mejor || mejor.similitud < UMBRAL_SIMILITUD) return null
  const segundo = porParecido[1]
  if (segundo && mejor.similitud - segundo.similitud < MARGEN_INEQUIVOCO) return null
  return mejor.fila
}
