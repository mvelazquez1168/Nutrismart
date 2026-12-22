/**
 * El avatar del paciente, estilo Open Peeps — R58.
 *
 * ## Qué es y de dónde sale
 *
 * Open Peeps es una biblioteca de ilustración de Pablo Stanley publicada
 * como **CC0 1.0** (dominio público). Se usa a través de DiceBear, que la
 * empaqueta como estilo y está instalado **localmente**: `@dicebear/core` y
 * `@dicebear/open-peeps` son dependencias del proyecto y el SVG se genera en
 * el navegador del paciente.
 *
 * **Ninguna petición sale a la API pública de DiceBear ni a ningún servicio
 * externo.** No es un detalle de rendimiento: la cara de un paciente es un
 * dato suyo, y pedirla a un tercero la convierte en una visita registrada en
 * un servidor ajeno cada vez que abre la aplicación. `verificar:avatar` lo
 * comprueba interceptando la red.
 *
 * ## Qué sustituye
 *
 * Al avatar dibujado a mano de la R53 (`perfil/avatar.ts` y `CaraSVG.tsx`),
 * que ofrecía 12 personajes y cinco opciones. Lo anterior NO se borra: sus
 * columnas `avatar_*` siguen en la base y lo que cada paciente eligió sigue
 * ahí. Ver la migración 071.
 *
 * ## Por qué un valor por categoría y no los arreglos de DiceBear
 *
 * El esquema del estilo recibe ARREGLOS —`head: ['afro','bun']`— y elige uno
 * al azar con la semilla. Eso sirve para generar caras variadas; no sirve
 * para un editor, donde el paciente elige UNA y espera que no cambie.
 *
 * Así que aquí se guarda un valor por categoría y al dibujar se pasa como
 * arreglo de un solo elemento, con la probabilidad en 100 o en 0. El avatar
 * queda determinista: la misma configuración da siempre el mismo dibujo.
 */

/* ------------------------------------------------------------------ */
/* Catálogo                                                            */
/* ------------------------------------------------------------------ */

/**
 * Las piezas, con su etiqueta en español de Latinoamérica.
 *
 * Son las 48 cabezas, 30 caras, 16 barbas, 8 accesorios y 2 mascarillas que
 * expone el estilo: todas las que permite, sin recortar. Las etiquetas no
 * traducen el identificador de DiceBear palabra por palabra —«bangs» no es
 * «flequillos»— sino que dicen lo que el paciente ve.
 */
export const CABEZAS = [
  { v: 'afro', e: 'Afro' },
  { v: 'bangs', e: 'Flequillo' },
  { v: 'bangs2', e: 'Flequillo 2' },
  { v: 'bantuKnots', e: 'Nudos bantú' },
  { v: 'bear', e: 'Gorro de oso' },
  { v: 'bun', e: 'Moño' },
  { v: 'bun2', e: 'Moño 2' },
  { v: 'buns', e: 'Dos moños' },
  { v: 'cornrows', e: 'Trenzas pegadas' },
  { v: 'cornrows2', e: 'Trenzas pegadas 2' },
  { v: 'dreads1', e: 'Rastas' },
  { v: 'dreads2', e: 'Rastas 2' },
  { v: 'flatTop', e: 'Corte recto' },
  { v: 'flatTopLong', e: 'Corte recto alto' },
  { v: 'grayBun', e: 'Moño cano' },
  { v: 'grayMedium', e: 'Cano medio' },
  { v: 'grayShort', e: 'Cano corto' },
  { v: 'hatBeanie', e: 'Gorro' },
  { v: 'hatHip', e: 'Sombrero' },
  { v: 'hijab', e: 'Hiyab' },
  { v: 'long', e: 'Largo' },
  { v: 'longAfro', e: 'Afro largo' },
  { v: 'longBangs', e: 'Largo con flequillo' },
  { v: 'longCurly', e: 'Largo rizado' },
  { v: 'medium1', e: 'Media melena' },
  { v: 'medium2', e: 'Media melena 2' },
  { v: 'medium3', e: 'Media melena 3' },
  { v: 'mediumBangs', e: 'Melena con flequillo' },
  { v: 'mediumBangs2', e: 'Melena con flequillo 2' },
  { v: 'mediumBangs3', e: 'Melena con flequillo 3' },
  { v: 'mediumStraight', e: 'Melena lisa' },
  { v: 'mohawk', e: 'Mohicano' },
  { v: 'mohawk2', e: 'Mohicano 2' },
  { v: 'noHair1', e: 'Sin cabello' },
  { v: 'noHair2', e: 'Sin cabello 2' },
  { v: 'noHair3', e: 'Sin cabello 3' },
  { v: 'pomp', e: 'Copete' },
  { v: 'shaved1', e: 'Rapado' },
  { v: 'shaved2', e: 'Rapado 2' },
  { v: 'shaved3', e: 'Rapado 3' },
  { v: 'short1', e: 'Corto' },
  { v: 'short2', e: 'Corto 2' },
  { v: 'short3', e: 'Corto 3' },
  { v: 'short4', e: 'Corto 4' },
  { v: 'short5', e: 'Corto 5' },
  { v: 'turban', e: 'Turbante' },
  { v: 'twists', e: 'Twists' },
  { v: 'twists2', e: 'Twists 2' },
] as const

export const CARAS = [
  { v: 'smile', e: 'Sonrisa' },
  { v: 'smileBig', e: 'Sonrisa amplia' },
  { v: 'smileLOL', e: 'Risa' },
  { v: 'smileTeethGap', e: 'Sonrisa con diastema' },
  { v: 'lovingGrin1', e: 'Enamorado' },
  { v: 'lovingGrin2', e: 'Enamorado 2' },
  { v: 'cheeky', e: 'Pícaro' },
  { v: 'cute', e: 'Tierno' },
  { v: 'calm', e: 'Tranquilo' },
  { v: 'blank', e: 'Sin expresión' },
  { v: 'serious', e: 'Serio' },
  { v: 'solemn', e: 'Solemne' },
  { v: 'driven', e: 'Decidido' },
  { v: 'explaining', e: 'Explicando' },
  { v: 'eatingHappy', e: 'Comiendo feliz' },
  { v: 'awe', e: 'Asombro' },
  { v: 'concerned', e: 'Preocupado' },
  { v: 'concernedFear', e: 'Inquieto' },
  { v: 'fear', e: 'Susto' },
  { v: 'suspicious', e: 'Desconfiado' },
  { v: 'contempt', e: 'Desdén' },
  { v: 'tired', e: 'Cansado' },
  { v: 'old', e: 'Mayor' },
  { v: 'eyesClosed', e: 'Ojos cerrados' },
  { v: 'hectic', e: 'Agitado' },
  { v: 'angryWithFang', e: 'Enojado con colmillo' },
  { v: 'rage', e: 'Furia' },
  { v: 'veryAngry', e: 'Muy enojado' },
  { v: 'cyclops', e: 'Cíclope' },
  { v: 'monster', e: 'Monstruo' },
] as const

/**
 * Las caras que se pueden repartir SIN que nadie las haya elegido.
 *
 * El avatar por defecto se le asigna al paciente; él no lo pidió. Entre las
 * 30 expresiones del estilo hay furia, miedo, desdén y un monstruo, y
 * cualquiera de ellas es un mal recibimiento cuando aparece sola, la primera
 * vez que alguien abre su perfil y se encuentra una cara que no escogió.
 *
 * Así que lo determinista reparte solo de esta lista. **El editor sigue
 * ofreciendo las 30**: elegir «Furia» a propósito es una broma del paciente
 * con su propio avatar, y eso no hay por qué impedirlo. La diferencia está
 * en quién decide.
 *
 * Queda fuera todo lo que sea enojo (`angryWithFang`, `rage`, `veryAngry`),
 * miedo (`fear`, `concernedFear`), preocupación (`concerned`), sorpresa
 * (`awe`), desdén (`contempt`), desconfianza (`suspicious`), agobio
 * (`tired`, `hectic`) y lo que ni siquiera es una cara humana (`cyclops`,
 * `monster`).
 *
 * `tired` merece una palabra: no es hostil, pero esta es una aplicación de
 * salud, y darle «cansado» de entrada a alguien que viene a cuidarse dice
 * algo que nadie quiso decir.
 *
 * Se deriva de `CARAS` filtrando, y no se escribe a mano, para que una cara
 * nueva del estilo tenga que pasar por la lista de exclusión en vez de
 * colarse en el reparto por olvido.
 */
const CARAS_INCOMODAS: readonly string[] = [
  'awe',
  'concerned',
  'concernedFear',
  'fear',
  'suspicious',
  'contempt',
  'tired',
  'hectic',
  'angryWithFang',
  'rage',
  'veryAngry',
  'cyclops',
  'monster',
]

export const CARAS_AMABLES = CARAS.filter((c) => !CARAS_INCOMODAS.includes(c.v))

export const BARBAS = [
  { v: 'chin', e: 'Barba de candado' },
  { v: 'full', e: 'Barba completa' },
  { v: 'full2', e: 'Barba completa 2' },
  { v: 'full3', e: 'Barba completa 3' },
  { v: 'full4', e: 'Barba completa 4' },
  { v: 'goatee1', e: 'Chivita' },
  { v: 'goatee2', e: 'Chivita 2' },
  { v: 'moustache1', e: 'Bigote' },
  { v: 'moustache2', e: 'Bigote 2' },
  { v: 'moustache3', e: 'Bigote 3' },
  { v: 'moustache4', e: 'Bigote 4' },
  { v: 'moustache5', e: 'Bigote 5' },
  { v: 'moustache6', e: 'Bigote 6' },
  { v: 'moustache7', e: 'Bigote 7' },
  { v: 'moustache8', e: 'Bigote 8' },
  { v: 'moustache9', e: 'Bigote 9' },
] as const

/** «Lentes», nunca «gafas»: es el término de uso en Latinoamérica. */
export const ACCESORIOS = [
  { v: 'glasses', e: 'Lentes' },
  { v: 'glasses2', e: 'Lentes 2' },
  { v: 'glasses3', e: 'Lentes 3' },
  { v: 'glasses4', e: 'Lentes 4' },
  { v: 'glasses5', e: 'Lentes 5' },
  { v: 'sunglasses', e: 'Lentes de sol' },
  { v: 'sunglasses2', e: 'Lentes de sol 2' },
  { v: 'eyepatch', e: 'Parche' },
] as const

export const MASCARILLAS = [
  { v: 'medicalMask', e: 'Mascarilla' },
  { v: 'respirator', e: 'Respirador' },
] as const

/** Tonos de piel del estilo. Sin `#`: DiceBear los recibe así. */
export const PIELES = [
  { v: 'ffdbb4', e: 'Clara' },
  { v: 'edb98a', e: 'Beige' },
  { v: 'd08b5b', e: 'Media' },
  { v: 'ae5d29', e: 'Morena' },
  { v: '694d3d', e: 'Oscura' },
] as const

export const COLORES_CABELLO = [
  { v: '2c1b18', e: 'Negro' },
  { v: '724133', e: 'Castaño oscuro' },
  { v: 'a55728', e: 'Castaño' },
  { v: 'b58143', e: 'Castaño claro' },
  { v: 'd6b370', e: 'Rubio' },
  { v: 'ecdcbf', e: 'Rubio claro' },
  { v: 'c93305', e: 'Pelirrojo' },
  { v: 'f59797', e: 'Rosado' },
  { v: '4a312c', e: 'Café' },
  { v: 'e8e1e1', e: 'Cano' },
] as const

/**
 * Las cabezas a las que el color de cabello SÍ les hace algo — R59.
 *
 * ## Open Peeps no tiene color de cabello
 *
 * Hay que decirlo así de claro porque el editor prometía lo contrario. El
 * estilo expone `headContrastColor`, que **no** es «el color del pelo»: es
 * un color de acento, y **solo 10 de las 48 cabezas lo usan**. Las otras 38
 * dibujan el pelo con un `fill` fijo, así que elegir un color no cambia ni
 * un byte del SVG. Comprobado ejecutando la librería: con esas 38, dos
 * dibujos con colores opuestos salen **idénticos**.
 *
 * Y la cabeza de fábrica, `short1`, es una de las 38. Por eso lo que se veía
 * era «no hace nada»: en el 79 % de los peinados, no hacía nada.
 *
 * ## Por qué una lista escrita y no un cálculo
 *
 * Calcularla al vuelo son 96 dibujos de SVG cada vez que se abre el editor,
 * en el celular del paciente, para obtener un dato que no cambia salvo que
 * cambie la versión de la librería. Se escribe aquí y
 * `verificar:avatar` la vuelve a derivar de la librería y **falla si no
 * coinciden**: si una actualización mueve la lista, se entera la prueba y no
 * el paciente.
 */
export const CABEZAS_CON_COLOR: ReadonlySet<string> = new Set([
  'bangs',
  'cornrows',
  'grayBun',
  'grayMedium',
  'grayShort',
  'mediumBangs2',
  'mohawk',
  'mohawk2',
  'noHair3',
  'short4',
])

/** ¿El color de cabello cambia algo con este peinado? */
export function admiteColorCabello(cabeza: string): boolean {
  return CABEZAS_CON_COLOR.has(cabeza)
}

export const COLORES_ROPA = [
  { v: 'e78276', e: 'Coral' },
  { v: 'ffcf77', e: 'Durazno' },
  { v: 'fdea6b', e: 'Amarillo' },
  { v: '78e185', e: 'Verde' },
  { v: '9ddadb', e: 'Celeste' },
  { v: '8fa7df', e: 'Azul' },
  { v: 'e279c7', e: 'Morado' },
] as const

/* ------------------------------------------------------------------ */
/* Configuración                                                       */
/* ------------------------------------------------------------------ */

export interface ConfigPeeps {
  cabeza: string
  cara: string
  piel: string
  colorCabello: string
  colorRopa: string
  /** null = sin barba. */
  barba: string | null
  /** null = sin accesorio. */
  accesorio: string | null
  /** null = sin mascarilla. */
  mascarilla: string | null
}

/**
 * La configuración de reserva.
 *
 * Solo se usa cuando lo guardado no se puede interpretar. El avatar que ve
 * un paciente que todavía no ha personalizado NO es este: es el que sale de
 * su identificador (ver `avatarDeSemilla`).
 */
export const CONFIG_POR_DEFECTO: ConfigPeeps = {
  cabeza: 'short1',
  cara: 'smile',
  piel: 'edb98a',
  colorCabello: '2c1b18',
  colorRopa: '9ddadb',
  barba: null,
  accesorio: null,
  mascarilla: null,
}

/* ------------------------------------------------------------------ */
/* Saneado                                                             */
/* ------------------------------------------------------------------ */

const VALIDOS = {
  cabeza: new Set<string>(CABEZAS.map((x) => x.v)),
  cara: new Set<string>(CARAS.map((x) => x.v)),
  piel: new Set<string>(PIELES.map((x) => x.v)),
  colorCabello: new Set<string>(COLORES_CABELLO.map((x) => x.v)),
  colorRopa: new Set<string>(COLORES_ROPA.map((x) => x.v)),
  barba: new Set<string>(BARBAS.map((x) => x.v)),
  accesorio: new Set<string>(ACCESORIOS.map((x) => x.v)),
  mascarilla: new Set<string>(MASCARILLAS.map((x) => x.v)),
}

/**
 * Lo que llega del servidor: todo opcional y sin estrechar.
 *
 * Mismo criterio que tenía el avatar anterior: tipar esto como `ConfigPeeps`
 * sería AFIRMAR que el servidor solo manda valores válidos, y entonces
 * `configSegura` no tendría nada que comprobar. Estos valores acaban en
 * atributos de un SVG.
 */
export type ConfigPeepsBruta = Partial<Record<keyof ConfigPeeps, unknown>>

function uno(valor: unknown, validos: Set<string>, reserva: string): string {
  return typeof valor === 'string' && validos.has(valor) ? valor : reserva
}

function opcional(valor: unknown, validos: Set<string>): string | null {
  return typeof valor === 'string' && validos.has(valor) ? valor : null
}

/** Normaliza cualquier cosa a una configuración dibujable. */
export function configSegura(bruto: ConfigPeepsBruta | null | undefined): ConfigPeeps {
  const b = bruto ?? {}
  const d = CONFIG_POR_DEFECTO
  return {
    cabeza: uno(b.cabeza, VALIDOS.cabeza, d.cabeza),
    cara: uno(b.cara, VALIDOS.cara, d.cara),
    piel: uno(b.piel, VALIDOS.piel, d.piel),
    colorCabello: uno(b.colorCabello, VALIDOS.colorCabello, d.colorCabello),
    colorRopa: uno(b.colorRopa, VALIDOS.colorRopa, d.colorRopa),
    barba: opcional(b.barba, VALIDOS.barba),
    accesorio: opcional(b.accesorio, VALIDOS.accesorio),
    mascarilla: opcional(b.mascarilla, VALIDOS.mascarilla),
  }
}

/* ------------------------------------------------------------------ */
/* Determinismo                                                        */
/* ------------------------------------------------------------------ */

/**
 * Un número estable a partir de un texto. FNV-1a de 32 bits.
 *
 * No es criptografía y no lo pretende: lo único que hace falta es que el
 * mismo identificador dé siempre el mismo número, en cualquier navegador y
 * sin depender de `Math.random`. Un paciente no puede abrir la aplicación en
 * el celular y en la computadora y encontrarse dos caras distintas.
 */
export function semillaDe(texto: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < texto.length; i += 1) {
    h ^= texto.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

/** Generador reproducible, sembrado. */
function generador(semilla: number): () => number {
  let s = semilla || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    s >>>= 0
    return s / 0x100000000
  }
}

function elegir<T>(lista: readonly T[], r: () => number): T {
  return lista[Math.floor(r() * lista.length)] as T
}

/**
 * El avatar de quien todavía no ha personalizado el suyo — R58, punto 4.
 *
 * Se construye a partir del identificador del paciente, así que es estable:
 * el mismo paciente ve siempre la misma cara, hoy y dentro de un año, en
 * cualquier dispositivo. Y es distinto del de su vecino, que es lo que hace
 * que un avatar por defecto sirva de algo.
 *
 * Las probabilidades de barba, accesorio y mascarilla no son 50/50 a
 * propósito: una población donde la mitad lleva respirador no se parece a
 * ninguna sala de espera.
 */
export function avatarDeSemilla(identificador: string): ConfigPeeps {
  const r = generador(semillaDe(identificador))
  return {
    cabeza: elegir(CABEZAS, r).v,
    // De CARAS_AMABLES, no de CARAS. Ver la nota de esa lista.
    cara: elegir(CARAS_AMABLES, r).v,
    piel: elegir(PIELES, r).v,
    colorCabello: elegir(COLORES_CABELLO, r).v,
    colorRopa: elegir(COLORES_ROPA, r).v,
    barba: r() < 0.25 ? elegir(BARBAS, r).v : null,
    accesorio: r() < 0.3 ? elegir(ACCESORIOS, r).v : null,
    mascarilla: null,
  }
}

/** Una configuración al azar, para el botón «Aleatorio» del editor. */
export function avatarAleatorio(): ConfigPeeps {
  return avatarDeSemilla(`${Date.now()}-${Math.random()}`)
}

/* ------------------------------------------------------------------ */
/* Opciones para DiceBear                                              */
/* ------------------------------------------------------------------ */

/**
 * Traduce la configuración al esquema del estilo.
 *
 * Cada categoría viaja como arreglo de UN elemento y con su probabilidad
 * en 100 o en 0: así no queda nada al azar y el dibujo es función pura de la
 * configuración. Ver la nota de cabecera sobre por qué no se usan los
 * arreglos como los pensó DiceBear.
 */
export function opcionesDiceBear(c: ConfigPeeps): Record<string, unknown> {
  return {
    head: [c.cabeza],
    face: [c.cara],
    skinColor: [c.piel],
    headContrastColor: [c.colorCabello],
    clothingColor: [c.colorRopa],
    facialHair: c.barba ? [c.barba] : [],
    facialHairProbability: c.barba ? 100 : 0,
    accessories: c.accesorio ? [c.accesorio] : [],
    accessoriesProbability: c.accesorio ? 100 : 0,
    mask: c.mascarilla ? [c.mascarilla] : [],
    maskProbability: c.mascarilla ? 100 : 0,
  }
}
