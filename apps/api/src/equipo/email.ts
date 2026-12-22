/**
 * Correo de alta a un profesional — GAM-02.
 *
 * Lo que este correo NO puede prometer: una contraseña. El alta en la
 * clínica y la cuenta de acceso son dos cosas distintas —la primera vive
 * aquí, la segunda en Keycloak— y decirle a alguien «ya puedes entrar»
 * cuando todavía no tiene usuario es hacerle perder la tarde.
 *
 * Sin `RESEND_API_KEY` el aviso sale por consola y el proceso sigue,
 * como en las Rebanadas 17, 21 y 27.
 */
import { enviarCorreo, type ResultadoEnvio } from '../email/enviar.js'
import { esc } from '../email/layout.js'

/**
 * Pasa por `email/enviar.ts` y ya no construye su propio Resend — R59.
 *
 * El módulo de envío dice de sí mismo que es «el único sitio que habla
 * con Resend», y este se había quedado fuera de esa unificación junto con
 * `rpm/email-alerta.ts`. No era cosmético: la comprobación del remitente
 * de cajón de arena —la que explica por qué no llegó el correo de
 * invitación en producción— vive ahí, así que este envío la esquivaba y
 * habría fallado con el mensaje genérico del proveedor.
 */
export async function enviarBienvenidaProfesional(datos: {
  nombre: string
  correo: string
  clinica: string
}): Promise<ResultadoEnvio> {
  const asunto = `Te han dado de alta en ${datos.clinica}`
  const texto =
    `Hola ${datos.nombre}:\n\n` +
    `Te han dado de alta como profesional en ${datos.clinica}, dentro de NutriSmart.\n\n` +
    `Todavía te falta la cuenta de acceso: pídesela al administrador de tu clínica. ` +
    `Cuando entres por primera vez con ella, tu usuario quedará vinculado a esta ficha.\n`

  return enviarCorreo({
    para: datos.correo,
    asunto,
    texto,
    html:
      `<p>Hola <strong>${esc(datos.nombre)}</strong>:</p>` +
      `<p>Te han dado de alta como profesional en <strong>${esc(datos.clinica)}</strong>, dentro de NutriSmart.</p>` +
      `<p>Todavía te falta la cuenta de acceso: pídesela al administrador de tu clínica. ` +
      `Cuando entres por primera vez con ella, tu usuario quedará vinculado a esta ficha.</p>`,
    tipo: 'bienvenida-profesional',
  })
}
