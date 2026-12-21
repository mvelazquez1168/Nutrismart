/**
 * Correo de invitación al paciente — PAC-01, con la marca de la clínica
 * desde R54.
 *
 * Sin `RESEND_API_KEY` el enlace se imprime en la consola de la API y la
 * invitación se crea igual. En desarrollo eso es lo único que hace
 * falta, y en producción un fallo de correo no debe impedir que el
 * profesional copie el enlace y lo entregue por otra vía.
 *
 * El resultado distingue tres desenlaces en vez de un booleano: "no hay
 * correo configurado" y "el envío falló" piden cosas distintas al
 * profesional, y decirle lo primero cuando pasó lo segundo le hace
 * buscar el problema donde no está.
 *
 * ── Qué cambió en R54 ───────────────────────────────────────────────
 *
 * El HTML lo arma `email/layout.ts` con el color y el logo de la
 * clínica, en vez del verde `#0E7C66` que había escrito a mano aquí. El
 * envío lo hace `email/enviar.ts`: este módulo ya no construye su
 * propio cliente de Resend ni tiene su propia copia de `esc()`.
 *
 * Hace falta `clinicaId` para leer la marca. Es lo único que cambió en
 * la firma.
 */
import { config } from '../config.js'
import { enviarCorreoDetallado, type EnvioDetallado, type ResultadoEnvio } from '../email/enviar.js'
import { boton, envoltorio, esc, nota, parrafo, titulo } from '../email/layout.js'
import { obtenerMarca } from '../email/marca.js'

export type { EnvioDetallado, ResultadoEnvio }

export interface DatosInvitacion {
  clinicaId: string
  correoPaciente: string
  nombrePaciente: string
  token: string
}

/**
 * La caducidad, dicha en un solo sitio.
 *
 * Son los 7 días del `default` de `expira_en` (migración 019). Está aquí
 * como constante y no escrito a mano en cada frase porque el correo lo
 * repite tres veces —cuerpo HTML, nota al pie y versión en texto— y tres
 * copias de un número se desincronizan a la primera que alguien cambie el
 * `default` en la base.
 */
const DIAS_VIGENCIA = 7

export async function enviarInvitacion(datos: DatosInvitacion): Promise<EnvioDetallado> {
  const enlace = `${config.pacAppUrl}/activar?token=${datos.token}`
  const marca = await obtenerMarca(datos.clinicaId)

  const cuerpo = [
    titulo(`${marca.nombreClinica} te invita a NutriSmart`),
    parrafo(
      `Hola <strong>${esc(datos.nombrePaciente)}</strong>, tu nutricionista de ` +
        `<strong>${esc(marca.nombreClinica)}</strong> te ha invitado a la aplicación de seguimiento.`,
    ),
    parrafo('Desde ahí vas a poder:'),
    `<ul style="margin:0 0 16px;padding-left:20px;font-size:15px;line-height:1.7;color:#333333;">
      <li>Ver tus citas y confirmarlas</li>
      <li>Consultar tu plan y tus acuerdos</li>
      <li>Apuntar lo que comes y tus medidas</li>
    </ul>`,
    boton(enlace, 'Activar mi cuenta', marca.colorPrimario),
    /*
     * El enlace también escrito, debajo del botón.
     *
     * Hay clientes de correo que no pintan el botón —texto plano, imágenes
     * bloqueadas, vistas previas— y entonces el mensaje llegaba sin forma
     * de entrar: todo lo que decía estaba en un `href` invisible. Escrito,
     * se puede copiar y pegar, o dictar por teléfono.
     */
    parrafo(
      `Si el botón no funciona, copia esta dirección en tu navegador:<br>` +
        `<span style="word-break:break-all;font-size:13px;color:#555555;">${esc(enlace)}</span>`,
    ),
    nota(
      `El enlace es personal y vence ${DIAS_VIGENCIA} días después de recibirlo. ` +
        'Si ya venció, pídele a tu nutricionista que te envíe uno nuevo. ' +
        'Si no esperabas esta invitación, puedes ignorar este correo.',
    ),
  ].join('\n')

  const envio = await enviarCorreoDetallado({
    para: datos.correoPaciente,
    asunto: `Tu invitación a NutriSmart — ${marca.nombreClinica}`,
    html: envoltorio(marca, cuerpo),
    texto:
      `Hola ${datos.nombrePaciente}:\n\n` +
      `Tu nutricionista de ${marca.nombreClinica} te invitó a NutriSmart, donde vas a poder ` +
      `ver tus citas y confirmarlas, consultar tu plan y tus acuerdos, y apuntar lo que comes ` +
      `y tus medidas.\n\n` +
      `Activa tu cuenta aquí:\n${enlace}\n\n` +
      `El enlace es personal y vence ${DIAS_VIGENCIA} días después de recibirlo. Si ya venció, ` +
      `pídele a tu nutricionista que te envíe uno nuevo.\n\n` +
      `Si no esperabas esta invitación, puedes ignorar este correo.`,
    tipo: 'invitacion-paciente',
  })

  // El enlace a consola también cuando el envío falla: la invitación ya
  // existe en la base y el profesional puede entregarlo por otra vía.
  // Es el plan B inmediato, y sin esto habría que ir a buscarlo a la
  // base de datos.
  if (envio.resultado === 'fallo') {
    console.log(`[PAC] Enlace de activación: ${enlace}`)
  }

  return envio
}
