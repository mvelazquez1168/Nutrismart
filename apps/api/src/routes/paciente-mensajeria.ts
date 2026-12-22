/**
 * Mensajería y plan desde la app del paciente — PAC-03, PAC-04.
 *
 * Reutiliza `conversacion` y `mensaje` de la Rebanada 13, ya probadas
 * desde el lado del profesional. La clínica sale de la fila de
 * `paciente`, nunca del token.
 */
import type { FastifyInstance } from 'fastify'
import { pool } from '../db.js'
import { requireAuthPaciente } from '../auth.js'
import { esUuid } from '../pacientes/validacion.js'

interface Pac {
  id: string
  clinica_id: string
}

async function resolverPaciente(sub: string): Promise<Pac | undefined> {
  const { rows } = await pool.query<Pac>(
    `select id, clinica_id from paciente
      where keycloak_user_id = $1 and estado = 'activo'`,
    [sub],
  )
  return rows[0]
}

/**
 * Distingue al profesional que se equivocó de aplicación del paciente
 * que aún no ha usado su enlace. Mismo criterio que en `paciente.ts`.
 */
async function sinExpediente(sub: string) {
  const { rows } = await pool.query(
    `select 1 from profesional where keycloak_user_id = $1 limit 1`,
    [sub],
  )
  return rows[0]
    ? {
        codigo: 403,
        cuerpo: {
          error: 'solo_pacientes',
          message: 'Esta zona es solo para pacientes. Entra por la aplicación profesional.',
        },
      }
    : {
        codigo: 404,
        cuerpo: {
          error: 'sin_vincular',
          message: 'Tu cuenta todavía no está vinculada a un expediente.',
        },
      }
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

/**
 * Las porciones por grupo que el paciente tiene que ver — R59.
 *
 * `conclusion_valoracion.datos_calculadora` es un documento cerrado (migración
 * 042) que guarda TODO el trabajo de la calculadora: fórmulas, gasto
 * energético, método, disponibilidad energética. De ahí sale solo
 * `listasIntercambio`, y de cada línea solo tres cosas: el grupo, sus
 * porciones y la nota que escribió la nutricionista.
 *
 * Se filtra aquí y no en el cliente a propósito. Lo que no sale del servidor
 * no puede acabar en una pantalla por accidente, y el resto del documento es
 * trabajo interno del profesional.
 *
 * `porciones > 0` porque es lo que ya garantiza el saneado de
 * `routes/conclusion.ts`: un grupo con cero porciones no está prescrito.
 */
function gruposDeCalculadora(datos: unknown): { grupo: string; porciones: number; nota: string | null }[] {
  const d = datos as Record<string, unknown> | null
  const lista = d?.['listasIntercambio']
  if (!Array.isArray(lista)) return []
  return lista
    .map((l) => l as Record<string, unknown>)
    .filter((l) => typeof l['grupo'] === 'string' && Number(l['porciones']) > 0)
    .map((l) => ({
      grupo: String(l['grupo']),
      porciones: Number(l['porciones']),
      // La nota es opcional y nace vacía: sin consejos por defecto.
      nota: typeof l['nota'] === 'string' && l['nota'].trim() !== '' ? l['nota'].trim() : null,
    }))
}

/**
 * La meta calórica del documento de la calculadora.
 *
 * No es lo mismo que `kcal_prescritas`, que es la columna: la meta es lo que
 * la calculadora propuso y las kcal son lo que se prescribió. Normalmente
 * coinciden; cuando no, manda la columna, y por eso el cliente la prefiere.
 */
function metaCaloricaDe(datos: unknown): number | null {
  const d = datos as Record<string, unknown> | null
  const m = Number(d?.['metaCalorica'])
  return Number.isFinite(m) && m > 0 ? m : null
}

export async function registerPacienteMensajeriaRoutes(app: FastifyInstance): Promise<void> {
  /* ================================================================ */
  /* PAC-03 · Mensajería                                               */
  /* ================================================================ */

  app.get(
    '/api/paciente/conversacion',
    { preHandler: requireAuthPaciente },
    async (request, reply) => {
      const pac = await resolverPaciente(request.authPac.sub)
      if (!pac) {
        const r = await sinExpediente(request.authPac.sub)
        return reply.code(r.codigo).send(r.cuerpo)
      }

      const SQL_LEER = `
        select c.id, c.profesional_id, c.mensajes_no_leidos_pac,
               prof.nombre as profesional
          from conversacion c
          join profesional prof on prof.id = c.profesional_id
         where c.clinica_id = $1 and c.paciente_id = $2 and c.activa = true
         order by c.ultimo_mensaje_at desc nulls last
         limit 1`

      const existente = await pool.query(SQL_LEER, [pac.clinica_id, pac.id])
      if (existente.rows[0]) {
        const c = existente.rows[0]
        return reply.send({
          id: c['id'],
          profesional: c['profesional'],
          mensajesSinLeer: Number(c['mensajes_no_leidos_pac'] ?? 0),
        })
      }

      // No hay conversación todavía. Se abre con el profesional que le
      // invitó; si no hay invitación aceptada, no hay a quién escribir.
      const { rows: inv } = await pool.query<{ profesional_id: string }>(
        `select profesional_id from invitacion_paciente
          where paciente_id = $1 and clinica_id = $2 and estado = 'aceptada'
          order by usado_en desc limit 1`,
        [pac.id, pac.clinica_id],
      )
      const profesionalId = inv[0]?.profesional_id
      if (!profesionalId) {
        return reply.code(404).send({
          error: 'sin_conversacion',
          message: 'Todavía no hay una conversación abierta. Tu nutricionista la iniciará.',
        })
      }

      // UPSERT contra el índice único real (clinica, paciente,
      // profesional). El encargo usaba `on conflict do nothing` sin
      // objetivo y luego releía: con dos pestañas abiertas la relectura
      // puede caer entre el insert y el commit de la otra.
      await pool.query(
        `insert into conversacion (clinica_id, paciente_id, profesional_id)
         values ($1,$2,$3)
         on conflict (clinica_id, paciente_id, profesional_id)
         do update set activa = true`,
        [pac.clinica_id, pac.id, profesionalId],
      )

      const creada = await pool.query(SQL_LEER, [pac.clinica_id, pac.id])
      const c = creada.rows[0]!
      return reply.send({
        id: c['id'],
        profesional: c['profesional'],
        mensajesSinLeer: Number(c['mensajes_no_leidos_pac'] ?? 0),
      })
    },
  )

  app.get<{ Querystring: { desde?: string } }>(
    '/api/paciente/conversacion/mensajes',
    { preHandler: requireAuthPaciente },
    async (request, reply) => {
      const pac = await resolverPaciente(request.authPac.sub)
      if (!pac) {
        const r = await sinExpediente(request.authPac.sub)
        return reply.code(r.codigo).send(r.cuerpo)
      }

      const { rows: convs } = await pool.query<{ id: string }>(
        `select id from conversacion
          where clinica_id = $1 and paciente_id = $2 and activa = true
          limit 1`,
        [pac.clinica_id, pac.id],
      )
      const conv = convs[0]
      // Sin conversación no hay mensajes, y eso no es un error: la
      // pantalla enseña el hilo vacío.
      if (!conv) return reply.send([])

      // Abrir el hilo marca como leído lo del profesional. Es un efecto
      // sobre un GET, y es lo correcto aquí: leer es exactamente lo que
      // el paciente está haciendo.
      await pool.query(
        `update mensaje set leido = true, leido_en = now()
          where conversacion_id = $1 and autor_tipo = 'profesional' and leido = false`,
        [conv.id],
      )
      await pool.query(`update conversacion set mensajes_no_leidos_pac = 0 where id = $1`, [
        conv.id,
      ])

      const desde = request.query.desde
      const hayDesde = typeof desde === 'string' && desde.trim() !== ''

      // `created_at` se devuelve con microsegundos porque el cliente lo
      // reenvia tal cual como `desde`. Truncado al segundo, el ultimo
      // mensaje vuelve a salir en cada sondeo.

      // Los últimos 50, no los primeros. El encargo ordenaba ascendente
      // con LIMIT 50: en un hilo de doscientos mensajes eso devuelve los
      // cincuenta MAS ANTIGUOS y el paciente nunca ve lo recién escrito.
      const { rows } = await pool.query(
        `select * from (
           select m.id, m.autor_tipo::text as autor_tipo, m.contenido, m.leido,
                  to_char(m.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created_at,
                  m.created_at as orden
             from mensaje m
            where m.conversacion_id = $1
              and ($2::timestamptz is null or m.created_at > $2::timestamptz)
            order by m.created_at desc
            limit 50
         ) ultimos
         order by orden asc`,
        [conv.id, hayDesde ? desde : null],
      )

      return reply.send(
        rows.map((m) => ({
          id: m['id'],
          autorTipo: m['autor_tipo'],
          contenido: m['contenido'],
          leido: m['leido'],
          createdAt: m['created_at'],
        })),
      )
    },
  )

  app.post<{ Body: { contenido?: unknown } }>(
    '/api/paciente/conversacion/mensajes',
    { preHandler: requireAuthPaciente },
    async (request, reply) => {
      const pac = await resolverPaciente(request.authPac.sub)
      if (!pac) {
        const r = await sinExpediente(request.authPac.sub)
        return reply.code(r.codigo).send(r.cuerpo)
      }

      const bruto = request.body?.contenido
      const contenido = typeof bruto === 'string' ? bruto.trim() : ''
      if (contenido === '' || contenido.length > 4000) {
        return reply.code(400).send({
          error: 'validacion',
          message: 'El mensaje debe tener entre 1 y 4000 caracteres',
        })
      }

      const { rows: convs } = await pool.query<{ id: string; profesional_id: string }>(
        `select id, profesional_id from conversacion
          where clinica_id = $1 and paciente_id = $2 and activa = true
          limit 1`,
        [pac.clinica_id, pac.id],
      )
      const conv = convs[0]
      if (!conv) {
        return reply.code(404).send({
          error: 'sin_conversacion',
          message: 'Todavía no hay una conversación abierta',
        })
      }

      const cliente = await pool.connect()
      try {
        await cliente.query('begin')

        // clinica_id es NOT NULL en `mensaje`: el insert del encargo lo
        // omitía y habría fallado siempre.
        const { rows } = await cliente.query(
          `insert into mensaje (clinica_id, conversacion_id, autor_tipo, autor_id, contenido)
           values ($1,$2,'paciente',$3,$4)
           returning id, autor_tipo::text as autor_tipo, contenido, leido,
                     to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created_at`,
          [pac.clinica_id, conv.id, pac.id, contenido],
        )

        await cliente.query(
          `update conversacion
              set ultimo_mensaje_at = now(),
                  mensajes_no_leidos_prof = mensajes_no_leidos_prof + 1
            where id = $1`,
          [conv.id],
        )

        // Misma forma que la notificación al paciente de la Rebanada 13,
        // en sentido contrario. Sin clave_dedup, igual que allí: cambiar
        // solo este lado dejaría las dos direcciones comportándose
        // distinto sin motivo.
        await cliente.query(
          `insert into notificacion
             (clinica_id, destinatario_id, destinatario_tipo, tipo, titulo, contenido, enlace)
           values ($1,$2,'profesional','mensaje_nuevo',$3,$4,$5)`,
          [
            pac.clinica_id,
            conv.profesional_id,
            'Nuevo mensaje de un paciente',
            contenido.slice(0, 140),
            `/mensajeria/${conv.id}`,
          ],
        )

        await cliente.query('commit')

        const m = rows[0]!
        return reply.code(201).send({
          id: m['id'],
          autorTipo: m['autor_tipo'],
          contenido: m['contenido'],
          leido: m['leido'],
          createdAt: m['created_at'],
        })
      } catch (e) {
        await cliente.query('rollback')
        throw e
      } finally {
        cliente.release()
      }
    },
  )

  /* ================================================================ */
  /* PAC-04 · Plan y acuerdos                                          */
  /* ================================================================ */

  app.get('/api/paciente/plan', { preHandler: requireAuthPaciente }, async (request, reply) => {
    const pac = await resolverPaciente(request.authPac.sub)
    if (!pac) {
      const r = await sinExpediente(request.authPac.sub)
      return reply.code(r.codigo).send(r.cuerpo)
    }

    const { rows: planes } = await pool.query(
      `select con.id as consulta_id, con.numero_consulta,
              to_char(con.fecha_consulta,'YYYY-MM-DD') as fecha,
              cv.kcal_prescritas, cv.pct_proteina, cv.pct_cho, cv.pct_grasa,
              cv.proteina_g, cv.cho_g, cv.grasa_g,
              cv.restricciones, cv.suplementos, cv.acuerdos,
              -- R47: la meta de peso y lo prescrito, que el paciente no veia.
              cv.peso_objetivo,
              to_char(cv.fecha_objetivo_peso,'YYYY-MM-DD') as fecha_objetivo_peso,
              cv.objetivos, cv.recomendaciones,
              -- R59: las porciones por grupo, para la vista «Mi plan».
              cv.datos_calculadora,
              prof.nombre as profesional
         from conclusion_valoracion cv
         join consulta con on con.id = cv.consulta_id
         left join profesional prof on prof.id = con.profesional_id
        where con.clinica_id = $1 and con.paciente_id = $2
          and con.estado = 'finalizada'
        order by con.numero_consulta desc
        limit 1`,
      [pac.clinica_id, pac.id],
    )
    const p = planes[0]

    if (!p) {
      return reply.send({
        plan: null,
        mensaje: 'Tu nutricionista todavía no ha cerrado una consulta con tu plan.',
      })
    }

    /*
     * El patrón diario y el ejemplo de menú del plan ACTIVO — R59.
     *
     * Va aparte de la conclusión porque vive en otra tabla y cuelga del
     * PACIENTE, no de la consulta: `plan_alimentario` tiene un índice único
     * parcial que garantiza un solo plan `activo` por paciente, así que no
     * hace falta elegir.
     *
     * Las franjas sin nada escrito no viajan: una fila vacía en la tabla del
     * paciente es una fila que ocupa sitio y no dice nada. El orden lo da el
     * enum `tiempo_comida_plan`, que está declarado en orden cronológico
     * justo para esto (migración 041).
     */
    const { rows: comidasRows } = await pool.query(
      `select pc.tipo_comida::text as tipo_comida, pc.patron, pc.ejemplo_menu
         from plan_comida pc
         join plan_alimentario pa on pa.id = pc.plan_id
        where pa.clinica_id = $1 and pa.paciente_id = $2 and pa.estado = 'activo'
          and (coalesce(btrim(pc.patron), '') <> '' or coalesce(btrim(pc.ejemplo_menu), '') <> '')
        order by pc.tipo_comida`,
      [pac.clinica_id, pac.id],
    )
    const comidas = comidasRows.map((c) => ({
      tipoComida: c['tipo_comida'],
      patron: c['patron'],
      ejemploMenu: c['ejemplo_menu'],
    }))

    const { rows: registros } = await pool.query(
      `select acuerdo_index, acuerdo_texto, cumplido, nota_paciente,
              to_char(registrado_en at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as registrado_en
         from cumplimiento_acuerdo
        where paciente_id = $1 and consulta_id = $2`,
      [pac.id, p['consulta_id']],
    )

    const acuerdos = ((p['acuerdos'] ?? []) as { texto: string; cumplido: boolean }[]).map(
      (a, i) => {
        const r = registros.find((x) => Number(x['acuerdo_index']) === i)
        // El registro solo cuenta si el acuerdo sigue diciendo lo mismo.
        // Si el profesional lo editó o reordenó la lista, lo que el
        // paciente marcó era otra cosa: se descarta y el acuerdo aparece
        // sin marcar, que es la verdad.
        const vigente = r !== undefined && r['acuerdo_texto'] === a.texto
        return {
          index: i,
          texto: a.texto,
          // Lo que marcó el profesional en consulta y lo que reporta el
          // paciente son dos cosas distintas, y se muestran por separado.
          cumplidoProfesional: a.cumplido === true,
          cumplidoPaciente: vigente ? r['cumplido'] === true : false,
          registradoEn: vigente ? r['registrado_en'] : null,
          notaPaciente: vigente ? r['nota_paciente'] : null,
        }
      },
    )

    return reply.send({
      plan: {
        consultaId: p['consulta_id'],
        numeroConsulta: Number(p['numero_consulta']),
        fecha: p['fecha'],
        profesional: p['profesional'],
        kcal: num(p['kcal_prescritas']),
        pctProteina: num(p['pct_proteina']),
        pctCho: num(p['pct_cho']),
        pctGrasa: num(p['pct_grasa']),
        proteinaG: num(p['proteina_g']),
        choG: num(p['cho_g']),
        grasaG: num(p['grasa_g']),
        restricciones: (p['restricciones'] ?? []) as string[],
        suplementos: p['suplementos'],
        /*
         * **Lo que el profesional prescribio, no todo lo que escribio** — R47.
         *
         * Viajan la meta de peso, los objetivos y las recomendaciones: son lo
         * que se redacta PARA el paciente y lo que el esperaba encontrar aqui.
         *
         * NO viajan `diagnostico_principal`, `diagnostico_cie10`,
         * `observaciones_clinicas` ni `justificacion`. Son documentacion
         * clinica dirigida a otro profesional, y un diagnostico que el
         * nutricionista aun no ha comunicado no debe enterarse el paciente por
         * una pantalla. Si manana hay que enseñarlo, sera una decision
         * explicita, no el efecto de haber añadido un campo al select.
         */
        pesoObjetivo: num(p['peso_objetivo']),
        fechaObjetivoPeso: p['fecha_objetivo_peso'],
        objetivos: p['objetivos'],
        recomendaciones: (p['recomendaciones'] ?? []) as string[],
        acuerdos,
        /*
         * «Mi plan»: las porciones por grupo y el patrón diario — R59.
         *
         * Hasta ahora el paciente NO veía nada de esto. Las porciones viven
         * en `conclusion_valoracion.datos_calculadora` y el patrón en
         * `plan_alimentario`/`plan_comida`, y **ninguna ruta `/api/paciente/*`
         * las consultaba**: el plan alimentario era invisible para quien tiene
         * que seguirlo.
         *
         * Se manda solo lo que el paciente necesita para comer: el grupo, sus
         * porciones y la nota de su nutricionista. El resto del documento de
         * la calculadora —fórmulas, gasto energético, método— es trabajo
         * interno del profesional y se queda donde está.
         */
        gruposAlimentos: gruposDeCalculadora(p['datos_calculadora']),
        metaCalorica: metaCaloricaDe(p['datos_calculadora']),
        comidas,
      },
    })
  })

  app.post<{
    Params: { consultaId: string; index: string }
    Body: { cumplido?: unknown; nota?: unknown }
  }>(
    '/api/paciente/acuerdos/:consultaId/:index/cumplir',
    { preHandler: requireAuthPaciente },
    async (request, reply) => {
      const pac = await resolverPaciente(request.authPac.sub)
      if (!pac) {
        const r = await sinExpediente(request.authPac.sub)
        return reply.code(r.codigo).send(r.cuerpo)
      }

      const { consultaId, index } = request.params
      const idx = Number.parseInt(index, 10)
      if (!esUuid(consultaId) || !Number.isInteger(idx) || idx < 0) {
        return reply
          .code(400)
          .send({ error: 'validacion', message: 'Consulta o índice no válidos' })
      }

      // La consulta tiene que ser de ESTE paciente y estar finalizada.
      // Un consultaId de otro paciente cae aquí como 404.
      const { rows: acuerdosFila } = await pool.query<{ acuerdos: unknown }>(
        `select cv.acuerdos
           from conclusion_valoracion cv
           join consulta con on con.id = cv.consulta_id
          where con.id = $1 and con.clinica_id = $2 and con.paciente_id = $3
            and con.estado = 'finalizada'`,
        [consultaId, pac.clinica_id, pac.id],
      )
      const lista = (acuerdosFila[0]?.acuerdos ?? []) as { texto: string }[]
      const acuerdo = lista[idx]
      if (!acuerdo) {
        return reply
          .code(404)
          .send({ error: 'acuerdo_no_encontrado', message: 'No se encontró ese acuerdo' })
      }

      const cumplido = request.body?.cumplido !== false
      const notaBruta = request.body?.nota
      const nota =
        typeof notaBruta === 'string' && notaBruta.trim() !== ''
          ? notaBruta.trim().slice(0, 500)
          : null

      const { rows } = await pool.query(
        `insert into cumplimiento_acuerdo
           (clinica_id, paciente_id, consulta_id, acuerdo_index, acuerdo_texto, cumplido, nota_paciente)
         values ($1,$2,$3,$4,$5,$6,$7)
         on conflict (paciente_id, consulta_id, acuerdo_index)
         do update set cumplido = excluded.cumplido,
                       acuerdo_texto = excluded.acuerdo_texto,
                       nota_paciente = excluded.nota_paciente,
                       registrado_en = now()
         returning cumplido,
                   to_char(registrado_en at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as registrado_en`,
        [pac.clinica_id, pac.id, consultaId, idx, acuerdo.texto, cumplido, nota],
      )

      return reply.send({
        cumplido: rows[0]!['cumplido'],
        registradoEn: rows[0]!['registrado_en'],
      })
    },
  )
  /* ================================================================ */
  /* AGE-02 · Agenda del paciente                                      */
  /* ================================================================ */

  app.get('/api/paciente/citas', { preHandler: requireAuthPaciente }, async (request, reply) => {
    const pac = await resolverPaciente(request.authPac.sub)
    if (!pac) {
      const r = await sinExpediente(request.authPac.sub)
      return reply.code(r.codigo).send(r.cuerpo)
    }

    const SELECT = `
      select c.id,
             to_char(c.inicio at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as inicio,
             c.duracion_minutos, c.tipo::text as tipo, c.estado::text as estado,
             c.motivo, prof.nombre as profesional
        from cita c
        left join profesional prof on prof.id = c.profesional_id
       where c.clinica_id = $1 and c.paciente_id = $2`

    const [proximas, pasadas] = await Promise.all([
      // Próximas: solo las que siguen en pie. Una cancelada futura no es
      // una cita, es un hueco.
      pool.query(
        `${SELECT} and c.estado in ('programada','confirmada') and c.inicio >= now()
         order by c.inicio asc limit 5`,
        [pac.clinica_id, pac.id],
      ),
      // Pasadas: se incluyen canceladas y ausencias. Al paciente le
      // sirve ver que aquel día no fue; ocultarlo deja huecos que no
      // puede explicarse.
      pool.query(
        `${SELECT} and c.inicio < now() order by c.inicio desc limit 20`,
        [pac.clinica_id, pac.id],
      ),
    ])

    const mapear = (c: Record<string, unknown>) => ({
      id: c['id'],
      inicio: c['inicio'],
      duracionMinutos: Number(c['duracion_minutos']),
      tipo: c['tipo'],
      estado: c['estado'],
      motivo: c['motivo'],
      profesional: c['profesional'],
    })

    const lista = proximas.rows.map(mapear)
    return reply.send({
      proxima: lista[0] ?? null,
      siguientes: lista.slice(1),
      historial: pasadas.rows.map(mapear),
    })
  })
  /* ---------------------------------------------------------------- */
  /* PATCH /api/paciente/citas/:id/confirmar — AGE-03                  */
  /* ---------------------------------------------------------------- */
  app.patch<{ Params: { id: string } }>(
    '/api/paciente/citas/:id/confirmar',
    { preHandler: requireAuthPaciente },
    async (request, reply) => {
      const pac = await resolverPaciente(request.authPac.sub)
      if (!pac) {
        const r = await sinExpediente(request.authPac.sub)
        return reply.code(r.codigo).send(r.cuerpo)
      }

      const { id } = request.params
      if (!esUuid(id)) {
        return reply.code(404).send({ error: 'cita_no_encontrada', message: 'No se encontró la cita' })
      }

      // Las cuatro condiciones van en el WHERE, no en comprobaciones
      // previas: entre el SELECT y el UPDATE la cita puede cancelarse.
      const { rows } = await pool.query(
        `update cita set estado = 'confirmada', updated_at = now()
          where id = $1 and paciente_id = $2 and clinica_id = $3
            and estado = 'programada' and inicio > now()
          returning id, estado::text as estado`,
        [id, pac.id, pac.clinica_id],
      )

      if (!rows[0]) {
        // Se distingue "no es tuya" de "ya no se puede": lo segundo el
        // paciente lo está viendo en pantalla y merece saber por qué el
        // botón no hizo nada.
        const { rows: existe } = await pool.query<{ estado: string }>(
          `select estado::text as estado from cita
            where id = $1 and paciente_id = $2 and clinica_id = $3`,
          [id, pac.id, pac.clinica_id],
        )
        const estado = existe[0]?.estado
        if (estado === 'confirmada') {
          return reply.send({ id, estado: 'confirmada' })
        }
        if (estado) {
          return reply.code(409).send({
            error: 'no_confirmable',
            message:
              estado === 'cancelada'
                ? 'Esta cita se canceló.'
                : 'Esta cita ya pasó o no se puede confirmar.',
          })
        }
        return reply.code(404).send({ error: 'cita_no_encontrada', message: 'No se encontró la cita' })
      }

      return reply.send({ id: rows[0]['id'], estado: rows[0]['estado'] })
    },
  )

  /* ---------------------------------------------------------------- */
  /* PATCH /api/paciente/citas/:id/cancelar — R47                      */
  /* ---------------------------------------------------------------- */
  /**
   * El paciente cancela una cita que habia confirmado.
   *
   * ## Por que PATCH y no DELETE
   *
   * Una cita cancelada **no se borra**: cambia de estado y sigue en la agenda
   * del profesional, que necesita ver que ese hueco se libero y cuando. Es la
   * regla de trazabilidad del proyecto —nada se borra fisicamente— y ademas es
   * lo que ya hace `/confirmar`, con el que este endpoint es simetrico.
   *
   * ## Las condiciones van en el WHERE
   *
   * Igual que en `/confirmar`, y por lo mismo: entre un SELECT de comprobacion
   * y el UPDATE la cita puede cambiar —el profesional la completa, otro
   * dispositivo la cancela— y una comprobacion previa habria mirado un estado
   * que ya no existe.
   *
   * **Solo `confirmada` y solo futura.** Confirmada porque es lo que pide el
   * requerimiento: una cita que el paciente nunca confirmo se gestiona
   * hablando con la clinica. Futura porque cancelar algo que ya ocurrio no es
   * cancelar: es reescribir lo que paso, y eso lo decide el profesional.
   */
  app.patch<{ Params: { id: string } }>(
    '/api/paciente/citas/:id/cancelar',
    { preHandler: requireAuthPaciente },
    async (request, reply) => {
      const pac = await resolverPaciente(request.authPac.sub)
      if (!pac) {
        const r = await sinExpediente(request.authPac.sub)
        return reply.code(r.codigo).send(r.cuerpo)
      }

      const { id } = request.params
      if (!esUuid(id)) {
        return reply.code(404).send({ error: 'cita_no_encontrada', message: 'No se encontró la cita' })
      }

      const { rows } = await pool.query(
        `update cita set estado = 'cancelada', updated_at = now()
          where id = $1 and paciente_id = $2 and clinica_id = $3
            and estado = 'confirmada' and inicio > now()
          returning id, estado::text as estado`,
        [id, pac.id, pac.clinica_id],
      )

      if (!rows[0]) {
        const { rows: existe } = await pool.query<{ estado: string }>(
          `select estado::text as estado from cita
            where id = $1 and paciente_id = $2 and clinica_id = $3`,
          [id, pac.id, pac.clinica_id],
        )
        const estado = existe[0]?.estado
        // Ya cancelada: se responde que si. El paciente pidio que quedara
        // cancelada y lo esta; un error aqui solo le haria pulsar otra vez.
        if (estado === 'cancelada') {
          return reply.send({ id, estado: 'cancelada' })
        }
        if (estado) {
          return reply.code(409).send({
            error: 'no_cancelable',
            message:
              estado === 'programada'
                ? 'Esta cita aún no está confirmada. Escríbele a tu nutricionista para cambiarla.'
                : 'Esta cita ya pasó o no se puede cancelar desde aquí. Escríbele a tu nutricionista.',
          })
        }
        return reply.code(404).send({ error: 'cita_no_encontrada', message: 'No se encontró la cita' })
      }

      return reply.send({ id: rows[0]['id'], estado: rows[0]['estado'] })
    },
  )
}
