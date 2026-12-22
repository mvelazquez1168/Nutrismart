/**
 * El único sitio que habla con Resend — R54.
 *
 * Antes había cuatro clientes de Resend construidos por separado —uno
 * en `pac/email.ts`, otro en `equipo/email.ts`, otro en
 * `agenda/email-recordatorio.ts` y otro en `rpm/email-alerta.ts`— con
 * su propio manejo de «no hay clave» y su propio formato de log. Cuatro
 * sitios que arreglar cada vez que cambia algo del envío.
 *
 * El comportamiento sin `RESEND_API_KEY` se conserva tal cual, porque
 * es una decisión del proyecto y no un descuido: el aviso sale por
 * consola y **el proceso sigue**. Un fallo de correo no detiene nada;
 * en desarrollo no hay clave y todo tiene que funcionar igual, y en
 * producción una invitación que no se envía se puede copiar y entregar
 * por otra vía.
 */
import { Resend } from 'resend'
import { config } from '../config.js'

/**
 * Tres desenlaces y no un booleano.
 *
 * «No hay correo configurado» y «el envío falló» piden cosas distintas
 * a quien llama —y al profesional que lo lee en pantalla—. Decir lo
 * primero cuando pasó lo segundo le hace buscar el problema donde no
 * está. Viene de `pac/email.ts`, donde ya se había aprendido.
 */
export type ResultadoEnvio = 'enviado' | 'sin_configurar' | 'fallo'

/**
 * El desenlace CON su motivo.
 *
 * `ResultadoEnvio` a secas dice que no salió y no dice por qué, y las
 * causas se arreglan en sitios distintos: «no hay clave» es el `.env` del
 * servidor, «Resend rechazó el remitente» es `RESEND_FROM`, «dirección
 * inválida» es la ficha del paciente y «se cayó la red» es esperar y
 * reintentar. Sin el motivo, quien lo lee —la nutricionista en pantalla,
 * o quien mire la fila meses después— no puede hacer nada con el aviso.
 *
 * `motivo` es texto para una persona y **nunca lleva secretos**: el
 * nombre y el mensaje del error del proveedor, jamás la clave ni la
 * respuesta cruda. Se guarda en la base y se enseña en pantalla.
 */
export interface EnvioDetallado {
  resultado: ResultadoEnvio
  /** null cuando salió bien. */
  motivo: string | null
}

const cliente = config.resend ? new Resend(config.resend.apiKey) : null

export const correoConfigurado = (): boolean => cliente !== null

/**
 * El remitente de reserva es el cajón de arena de Resend.
 *
 * `config.ts` cae a `onboarding@resend.dev` cuando no hay `RESEND_FROM`.
 * Esa dirección **solo entrega a la cuenta verificada de Resend**:
 * cualquier otro destinatario se rechaza con un `validation_error`. Sirve
 * para probar entre nosotros y no para escribirle a un paciente.
 *
 * Saberlo ANTES de llamar a Resend permite dar el motivo exacto —«falta
 * RESEND_FROM en el servidor»— en vez del mensaje genérico del proveedor,
 * que manda a buscar el problema al sitio equivocado. Es exactamente lo
 * que pasó con los seis avisos de agenda de R54 (ver docs/PRUEBAS.md).
 */
const REMITENTE_CAJON_DE_ARENA = 'onboarding@resend.dev'

export function remitenteEsCajonDeArena(): boolean {
  return (config.resend?.from ?? '').includes(REMITENTE_CAJON_DE_ARENA)
}

export interface Correo {
  para: string
  asunto: string
  html: string
  /**
   * La versión en texto plano.
   *
   * No es opcional por capricho: un correo solo-HTML puntúa peor en los
   * filtros de spam, y hay quien lee el correo en texto. Además es lo
   * que se imprime en consola cuando no hay clave, así que escribirla
   * obliga a que el modo desarrollo enseñe algo útil.
   */
  texto: string
  /** Para los logs. Ej. 'cita-confirmada'. */
  tipo: string
}

/**
 * Manda el correo y devuelve el desenlace CON su motivo.
 *
 * Nunca lanza: que esta función lanzara obligaría a envolver en try/catch
 * cada uno de los sitios que manda un correo, y basta olvidarse en uno
 * para tumbar una operación clínica por un aviso.
 */
export async function enviarCorreoDetallado(correo: Correo): Promise<EnvioDetallado> {
  if (!cliente) {
    console.log('─'.repeat(64))
    console.log(`[email] RESEND_API_KEY sin configurar — modo consola (${correo.tipo})`)
    console.log(`[email] Para: ${correo.para}`)
    console.log(`[email] Asunto: ${correo.asunto}`)
    console.log(correo.texto)
    console.log('─'.repeat(64))
    return {
      resultado: 'sin_configurar',
      motivo: 'No hay RESEND_API_KEY en el servidor: no se envía ningún correo.',
    }
  }

  /*
   * El cajón de arena se para ANTES de llamar a Resend.
   *
   * Llamar igual devolvería un `validation_error` cuyo texto habla de la
   * dirección del destinatario, y manda a revisar el correo del paciente
   * —que está bien— en vez del `.env` del servidor, que es lo que falta.
   */
  if (remitenteEsCajonDeArena()) {
    console.error(
      `[email] ${correo.tipo} NO se envía: el remitente es el cajón de arena de Resend. ` +
        'Falta RESEND_FROM en el servidor.',
    )
    return {
      resultado: 'fallo',
      motivo:
        'El remitente configurado es el cajón de arena de Resend, que solo entrega a la ' +
        'cuenta verificada. Falta RESEND_FROM en el servidor.',
    }
  }

  try {
    const { error } = await cliente.emails.send({
      from: config.resend!.from,
      to: correo.para,
      subject: correo.asunto,
      text: correo.texto,
      html: correo.html,
    })

    if (error) {
      console.error(`[email] Resend rechazó ${correo.tipo}:`, error.name, error.message)
      // El nombre y el mensaje del proveedor, no la respuesta cruda: lo
      // que se guarda y se enseña no puede arrastrar cabeceras ni claves.
      return { resultado: 'fallo', motivo: `Resend rechazó el envío: ${error.name} — ${error.message}` }
    }
    return { resultado: 'enviado', motivo: null }
  } catch (e) {
    // La red se cae, Resend tarda, el DNS falla.
    console.error(`[email] excepción enviando ${correo.tipo}:`, e)
    const detalle = e instanceof Error ? e.message : 'causa desconocida'
    return { resultado: 'fallo', motivo: `No se pudo contactar con el proveedor de correo: ${detalle}` }
  }
}

/**
 * La forma corta, para quien solo necesita saber si salió.
 *
 * Se conserva porque la usan los avisos de agenda y las notificaciones,
 * que no guardan el motivo en ninguna parte. Quien SÍ lo guarda —la
 * invitación del paciente— llama a `enviarCorreoDetallado`.
 */
export async function enviarCorreo(correo: Correo): Promise<ResultadoEnvio> {
  return (await enviarCorreoDetallado(correo)).resultado
}
