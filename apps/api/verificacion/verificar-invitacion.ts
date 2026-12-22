/**
 * La invitación al paciente: qué pasó con el correo queda dicho — R59.
 *
 * El caso que lo motiva: se invitó a un paciente en producción y el correo
 * nunca llegó. Lo que faltaba no era el envío, era **saber por qué**: la
 * fila guardaba `email_enviado = false` y nada más, y cada causa se
 * arregla en un sitio distinto.
 *
 * ── Buzón de pruebas: NUNCA sale un correo real ─────────────────────
 *
 * Esto hay que leerlo antes de tocar el archivo, porque la primera
 * versión sí mandó correo de verdad y conviene que no vuelva a pasar.
 *
 * El `.env` de la raíz lleva la clave de Resend DE PRODUCCIÓN. `config.ts`
 * lo carga con dotenv al importarse, así que cualquier intento de cambiar
 * `process.env` desde dentro del proceso llega tarde: el cliente de Resend
 * ya está construido con la clave buena, y lo que parecía un escenario de
 * prueba era un envío real.
 *
 * Por eso cada escenario corre en un **proceso hijo** con su entorno
 * preparado desde fuera. Dos cosas lo hacen seguro:
 *
 *   1. dotenv **no pisa** una variable que ya exista en el entorno. El
 *      padre pone `RESEND_API_KEY` antes de arrancar al hijo, así que la
 *      del `.env` no llega a cargarse nunca.
 *   2. La clave que se pone es **falsa**. Aunque todo lo demás fallara, no
 *      hay credencial con la que mandar nada.
 *
 * Y el escenario que de verdad importa —el remitente de cajón de arena—
 * se corta antes de tocar la red.
 *
 * ## Qué comprueba
 *
 * 1. Los tres desenlaces del envío, con su motivo.
 * 2. Que el motivo NO lleva secretos: la clave no aparece en ninguna parte.
 * 3. Que el correo del paciente está completo: enlace a la app del
 *    paciente, caducidad explicada y español latinoamericano.
 * 4. Que la migración 072 guarda resultado y motivo, y que el estado que
 *    ve la ficha se deriva bien.
 *
 * `npm run verificar:invitacion -w @nutrismart/api`
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const AQUI = fileURLToPath(import.meta.url)

/** Clave FALSA. Si aparece en una salida, es una fuga de secreto. */
const CLAVE_DE_MENTIRA = 're_clave_de_mentira_que_no_debe_aparecer_12345'

const CORREO = {
  para: 'paciente.de.prueba@example.test',
  asunto: 'Asunto de prueba',
  html: '<p>hola</p>',
  texto: 'hola',
  tipo: 'prueba',
}

/* ================================================================== */
/* El hijo: un escenario, su entorno ya puesto por el padre            */
/* ================================================================== */

const escenario = process.env['ESCENARIO_INVITACION']
if (escenario) {
  const salida: string[] = []
  const log = console.log
  const err = console.error
  const recoger = (...args: unknown[]) => {
    salida.push(args.map(String).join(' '))
  }
  console.log = recoger
  console.error = recoger

  let resultado: unknown = null
  try {
    if (escenario === 'correo-paciente') {
      process.env['PAC_APP_URL'] = 'https://pacientes-nutrismart.solutechit.com'
      const { enviarInvitacion } = await import('../src/pac/email.js')
      resultado = await enviarInvitacion({
        clinicaId: '00000000-0000-0000-0000-000000000000',
        correoPaciente: CORREO.para,
        nombrePaciente: 'María José Núñez',
        token: 'token-de-prueba',
      })
    } else {
      const mod = await import('../src/email/enviar.js')
      const envio = await mod.enviarCorreoDetallado(CORREO)
      resultado = {
        ...envio,
        configurado: mod.correoConfigurado(),
        cajonDeArena: mod.remitenteEsCajonDeArena(),
      }
    }
  } catch (e) {
    resultado = { error: e instanceof Error ? e.message : String(e) }
  } finally {
    console.log = log
    console.error = err
  }

  // Una sola línea de JSON por la salida estándar: es el contrato con el
  // padre, y va marcada para no confundirla con lo que imprima el módulo.
  log('__RESULTADO__' + JSON.stringify({ resultado, salida: salida.join('\n') }))
  process.exit(0)
}

/* ================================================================== */
/* El padre: prepara entornos, lanza hijos y comprueba                 */
/* ================================================================== */

const fallos: string[] = []
function ok(cond: boolean, msg: string): void {
  console.log(`  ${cond ? '✓' : '✗'} ${msg}`)
  if (!cond) fallos.push(msg)
}

interface Respuesta {
  resultado: {
    resultado?: string
    motivo?: string | null
    configurado?: boolean
    cajonDeArena?: boolean
    error?: string
  }
  salida: string
}

/**
 * Corre un escenario en un proceso hijo.
 *
 * `RESEND_API_KEY` SIEMPRE se pasa explícitamente, incluso vacía: es lo
 * que impide que dotenv cargue la clave real del `.env` de la raíz.
 */
function correr(escenario: string, env: Record<string, string>): Respuesta {
  const r = spawnSync(
    process.execPath,
    ['--import', 'tsx', AQUI],
    {
      env: {
        ...process.env,
        ESCENARIO_INVITACION: escenario,
        // Las dos van siempre, aunque sean cadena vacía.
        RESEND_API_KEY: env['RESEND_API_KEY'] ?? '',
        RESEND_FROM: env['RESEND_FROM'] ?? '',
      },
      encoding: 'utf8',
      timeout: 60_000,
    },
  )
  const linea = (r.stdout ?? '')
    .split('\n')
    .find((l) => l.startsWith('__RESULTADO__'))
  if (!linea) {
    throw new Error(
      `el escenario «${escenario}» no devolvió nada:\n${r.stdout}\n${r.stderr}`,
    )
  }
  return JSON.parse(linea.slice('__RESULTADO__'.length)) as Respuesta
}

/* ---------------------------------------------------------------- */
console.log('\n── 1. Sin RESEND_API_KEY: no se envía, y se dice ──')
/* ---------------------------------------------------------------- */
{
  const { resultado: r, salida } = correr('envio', { RESEND_API_KEY: '' })
  ok(r.resultado === 'sin_configurar', `el desenlace es «sin_configurar» (es «${r.resultado}»)`)
  ok(r.configurado === false, 'correoConfigurado() dice que no')
  ok((r.motivo ?? '').includes('RESEND_API_KEY'), `el motivo nombra lo que falta: «${r.motivo}»`)
  // El buzón de pruebas: sin clave, el correo entero se imprime.
  ok(salida.includes(CORREO.para), 'el buzón de pruebas recibe el destinatario')
  ok(salida.includes(CORREO.texto), 'el buzón de pruebas recibe el cuerpo en texto')
}

/* ---------------------------------------------------------------- */
console.log('\n── 2. Con clave y SIN RESEND_FROM: es el fallo de producción ──')
/* ---------------------------------------------------------------- */
{
  const { resultado: r, salida } = correr('envio', { RESEND_API_KEY: CLAVE_DE_MENTIRA })
  ok(r.cajonDeArena === true, 'se detecta que el remitente es el cajón de arena de Resend')
  ok(r.resultado === 'fallo', `el desenlace es «fallo» (es «${r.resultado}»)`)
  ok((r.motivo ?? '').includes('RESEND_FROM'), `el motivo dice QUÉ arreglar: «${r.motivo}»`)
  /*
   * Lo importante: se para ANTES de llamar a Resend. Llamando, el error
   * del proveedor hablaría del destinatario y mandaría a revisar el
   * correo del paciente, que está bien.
   */
  ok(
    !/rechaz/i.test(salida),
    'ni se llama al proveedor: se sabe de antemano que no puede entregar',
  )
  ok(!(r.motivo ?? '').includes(CLAVE_DE_MENTIRA), 'el motivo NO lleva la clave')
  ok(!salida.includes(CLAVE_DE_MENTIRA), 'lo registrado NO lleva la clave')
}

/* ---------------------------------------------------------------- */
console.log('\n── 3. Clave inválida y remitente propio: el rechazo se traduce ──')
/* ---------------------------------------------------------------- */
{
  const { resultado: r, salida } = correr('envio', {
    RESEND_API_KEY: CLAVE_DE_MENTIRA,
    RESEND_FROM: 'NutriSmart <noreply@nutrismart.solutechit.com>',
  })
  ok(r.cajonDeArena === false, 'el remitente propio ya no es el cajón de arena')
  /*
   * La clave es falsa, así que Resend la rechaza. Lo que se comprueba no
   * es que entregue —no hay correo real— sino que un rechazo del
   * proveedor acaba en «fallo» CON motivo y sin filtrar la clave.
   */
  ok(r.resultado === 'fallo', `una clave inválida da «fallo» (es «${r.resultado}»)`)
  ok(!!r.motivo && r.motivo.length > 0, `el motivo viene del proveedor: «${r.motivo}»`)
  ok(!(r.motivo ?? '').includes(CLAVE_DE_MENTIRA), 'el motivo NO lleva la clave')
  ok(!salida.includes(CLAVE_DE_MENTIRA), 'lo registrado NO lleva la clave')
}

/* ---------------------------------------------------------------- */
console.log('\n── 4. El correo del paciente está completo ──')
/* ---------------------------------------------------------------- */
{
  const { resultado: r, salida } = correr('correo-paciente', { RESEND_API_KEY: '' })
  ok(
    (r as { resultado?: string }).resultado === 'sin_configurar',
    'sin clave, la invitación no se envía y lo dice',
  )

  const ENLACE = 'https://pacientes-nutrismart.solutechit.com/activar?token=token-de-prueba'
  ok(salida.includes(ENLACE), 'el correo lleva el enlace a la app del paciente')
  ok(/vence 7 días/.test(salida), 'la caducidad se explica, no solo se menciona')
  ok(/pídele a tu nutricionista que te envíe uno nuevo/i.test(salida), 'dice qué hacer si ya venció')
  ok(salida.includes('María José Núñez'), 'las tildes del nombre viajan intactas')
  // Español latinoamericano: nada de formas de España.
  ok(!/\bvosotros\b|\báis\b|\béis\b/i.test(salida), 'el texto es español latinoamericano')
}

/* ---------------------------------------------------------------- */
console.log('\n── 5. La fila guarda el intento (migración 072) ──')
/* ---------------------------------------------------------------- */
{
  const { pool } = await import('../src/db.js')
  const { rows } = await pool.query<{ column_name: string; is_nullable: string }>(
    `select column_name, is_nullable
       from information_schema.columns
      where table_name = 'invitacion_paciente'
        and column_name in ('email_resultado','email_motivo','email_intentado_en')
      order by column_name`,
  )
  ok(rows.length === 3, `las tres columnas de la 072 existen (hay ${rows.length})`)
  ok(
    rows.every((r) => r.is_nullable === 'YES'),
    'las tres son nullable: las invitaciones viejas no se inventan un resultado',
  )

  const { rows: viejas } = await pool.query<{ n: string }>(
    `select count(*)::text as n from invitacion_paciente
      where email_resultado is not null and email_intentado_en is null`,
  )
  ok(viejas[0]?.n === '0', 'no hay filas con resultado y sin fecha de intento')

  /* ---- 6. El estado que ve la ficha ---- */
  console.log('\n── 6. El estado que ve la ficha ──')
  const { rows: algun } = await pool.query<{ id: string; clinica_id: string }>(
    `select id, clinica_id from paciente where estado = 'activo' limit 1`,
  )
  const p = algun[0]
  if (!p) {
    console.log('  · sin pacientes sembrados: se omite')
  } else {
    const { obtenerDetalle } = await import('../src/pacientes/repositorio.js')
    const detalle = await obtenerDetalle(p.clinica_id, p.id, null)
    ok(detalle !== null, 'el detalle del paciente se lee')
    ok(
      detalle !== null &&
        ['sin_invitar', 'enviada', 'fallo', 'caducada', 'aceptada'].includes(
          detalle.invitacion.estado,
        ),
      `el estado es uno de los cinco (es «${detalle?.invitacion.estado}»)`,
    )
    ok(
      detalle !== null && (detalle.invitacion.estado === 'fallo' || detalle.invitacion.motivo === null),
      'el motivo solo aparece cuando algo falló',
    )
  }

  await pool.end()
}

console.log(
  fallos.length === 0 ? '\nTODO BIEN\n' : `\nFALLOS: ${fallos.length}\n${fallos.join('\n')}\n`,
)
process.exit(fallos.length === 0 ? 0 : 1)
