/**
 * La regla de idioma, en UN solo sitio — R58, ola 2.
 *
 * Va como instruccion de sistema y no pegada a cada prompt por un motivo
 * practico: los prompts de este proyecto son largos —el de identificacion
 * lleva el catalogo entero de equivalencias— y una linea de idioma perdida
 * entre doscientas se obedece a medias. Como `system` llega aparte, pesa lo
 * mismo en todas las llamadas y no compite con el resto de las reglas.
 *
 * Y en un solo sitio porque el dia que haya que ajustarla —otro pais, otro
 * registro— se ajusta aqui y la siguen las cuatro funciones de IA: la
 * identificacion dietetica, el resumen clinico, la lectura de PDF de
 * laboratorio y la interpretacion de resultados.
 *
 * NO dice nada sobre el formato de la respuesta. Cada prompt pide lo suyo
 * —JSON, texto, lo que sea— y meter aqui una regla de formato haria que una
 * de las cuatro dejara de cumplir la suya sin que nadie lo note.
 */
export const INSTRUCCION_IDIOMA = `Responde siempre en espanol de Latinoamerica, con el uso corriente de Costa Rica.

Usa "usted" o "tu" segun lo que pida el texto, nunca "vosotros" ni sus formas (habeis, teneis, vuestro).

No uses terminos de Espana. Algunos equivalentes: computadora y no ordenador; celular y no movil; archivo y no fichero; jugo y no zumo; papa y no patata; crema y no nata; presionar o tocar y no pulsar; tomar o agarrar y no coger; lentes y no gafas.

Esto vale para todo lo que escribas, incluidos los textos dentro de un JSON.`
