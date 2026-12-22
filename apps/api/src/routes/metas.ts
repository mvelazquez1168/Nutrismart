/**
 * Metas del paciente — R59.
 *
 * Dos familias con reglas distintas y una sola pestaña que las junta:
 *
 *   **Cuantitativas** — peso, grasa, músculo, ángulo de fase y calidad del
 *   sueño. Las escribe la nutricionista, y el avance lo calcula el servidor
 *   contra lo que ya se mide. Nadie propone una meta: lo que no escribió
 *   ella, no existe.
 *
 *   **Cualitativas** — actitud, motivación, disciplina, ejercicio y energía.
 *   Salen de un catálogo por clínica, se le asignan al paciente y la
 *   nutricionista las califica de 1 a 10 en cada consulta. **El paciente
 *   nunca califica**: la tabla exige `profesional_id` y él no tiene fila en
 *   `profesional`.
 *
 * ## Las metas se publican al FINALIZAR la consulta
 *
 * Mientras la consulta está abierta, la meta vive en `borrador` y el paciente
 * no la ve. El cambio de estado lo hace `routes/consultas.ts` al finalizar.
 * Aquí solo se escribe el borrador y se dice en la respuesta que está sin
 * publicar, para que la app profesional pueda avisarlo.
 *
 * ## La meta de peso es la MISMA que la de Prescripción
 *
 * `conclusion_valoracion.peso_objetivo` sigue existiendo y sigue
 * escribiéndose, pero desde R59 **manda esta tabla**. El PUT de conclusión
 * actualiza las dos a la vez (ver `routes/conclusion.ts`), así que no hay dos
 * metas de peso que puedan contradecirse: hay una, con un espejo para el
 * código que todavía lee la columna.
 */
import type { FastifyInstance, FastifyReply } from 'fastify'
import { pool } from '../db.js'
import { requireAuth } from '../auth.js'
import { esUuid } from '../pacientes/validacion.js'
import { resolverAlcance } from '../pacientes/acceso.js'
import { pacienteVisible } from './consultas.js'
import {
  METRICAS,
  calcularAvance,
  serieDeMetrica,
  tendencia,
  type Direccion,
  type Metrica,
} from '../metas/calculo.js'

const METRICAS_VALIDAS = Object.keys(METRICAS) as Metrica[]
const DIRECCIONES: Direccion[] = ['bajar', 'subir', 'mantener']

function sinProfesional() {
  return {
    error: 'profesional_no_encontrado',
    message: 'Tu usuario no tiene un profesional asociado en esta clínica',
  }
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

/** `2026-12-21` o nada. Una fecha mal escrita se descarta, no se adivina. */
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/

export async function registerMetasRoutes(app: FastifyInstance): Promise<void> {
  /**
   * El contexto común: alcance resuelto y paciente visible.
   *
   * Un paciente de otra clínica y uno de una compañera responden lo mismo:
   * 404. Desde fuera no se puede distinguir un id inventado de uno que
   * existe pero no te toca.
   */
  async function contexto(
    auth: { tenantId: string; sub: string; roles: string[] },
    pacienteId: string,
    reply: FastifyReply,
  ) {
    const { tenantId, sub, roles } = auth
    const alcance = await resolverAlcance(tenantId, sub, roles)
    if (!alcance) {
      reply.code(403).send(sinProfesional())
      return null
    }
    if (!(await pacienteVisible(pacienteId, tenantId, alcance.restringirA))) {
      reply.code(404).send({ error: 'paciente_no_encontrado', message: 'No se encontró el paciente' })
      return null
    }
    return { tenantId, profesionalId: alcance.profesionalId }
  }

  /* ================================================================ */
  /* GET /api/pacientes/:id/metas                                      */
  /* ================================================================ */
  app.get<{ Params: { id: string } }>(
    '/api/pacientes/:id/metas',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = await contexto(request.auth, request.params.id, reply)
      if (!ctx) return
      const { tenantId } = ctx
      const pacienteId = request.params.id

      /* ---- Cuantitativas ---- */
      const { rows: metas } = await pool.query(
        `select m.id, m.metrica::text as metrica, m.direccion::text as direccion,
                m.valor_objetivo, m.valor_partida,
                to_char(m.fecha_objetivo,'YYYY-MM-DD') as fecha_objetivo,
                m.nota, m.estado::text as estado,
                to_char(m.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as creada_en,
                to_char(m.lograda_en at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as lograda_en,
                to_char(m.cerrada_en at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as cerrada_en,
                prof.nombre as profesional
           from meta_paciente m
           left join profesional prof on prof.id = m.profesional_id
          where m.clinica_id = $1 and m.paciente_id = $2
          order by m.metrica, m.created_at desc`,
        [tenantId, pacienteId],
      )

      /*
       * Una serie por métrica, pedida UNA vez.
       *
       * Con histórico hay varias metas de la misma métrica, y cada una
       * necesita la serie para su avance. Pedirla por meta son cuatro
       * consultas idénticas para dibujar la misma línea.
       */
      const usadas = [...new Set(metas.map((m) => m['metrica'] as Metrica))]
      const series = new Map(
        await Promise.all(
          usadas.map(
            async (m) => [m, await serieDeMetrica(tenantId, pacienteId, m)] as const,
          ),
        ),
      )

      const cuantitativas = metas.map((m) => {
        const metrica = m['metrica'] as Metrica
        const serie = series.get(metrica) ?? []
        const avance = calcularAvance(
          serie,
          m['direccion'] as Direccion,
          Number(m['valor_objetivo']),
          num(m['valor_partida']),
        )
        return {
          id: m['id'],
          metrica,
          etiqueta: METRICAS[metrica].etiqueta,
          unidad: METRICAS[metrica].unidad,
          fuente: METRICAS[metrica].fuente,
          direccion: m['direccion'],
          valorObjetivo: Number(m['valor_objetivo']),
          valorPartida: num(m['valor_partida']),
          fechaObjetivo: m['fecha_objetivo'],
          nota: m['nota'],
          estado: m['estado'],
          creadaEn: m['creada_en'],
          logradaEn: m['lograda_en'],
          cerradaEn: m['cerrada_en'],
          profesional: m['profesional'],
          avance,
          // La serie solo con las vivas: el histórico no se dibuja, se lista.
          serie: m['estado'] === 'activa' || m['estado'] === 'borrador' ? serie : [],
        }
      })

      /* ---- Cualitativas: catálogo, asignaciones y calificaciones ---- */
      const { rows: catalogo } = await pool.query(
        `select id, nombre, descripcion, clinica_id is null as de_fabrica
           from meta_cualitativa
          where activo = true and (clinica_id is null or clinica_id = $1)
          order by clinica_id is not null, nombre`,
        [tenantId],
      )

      const { rows: asignadas } = await pool.query(
        `select a.id, a.meta_id, c.nombre, c.descripcion,
                a.calificar_en_consulta, a.visible_para_paciente
           from meta_cualitativa_paciente a
           join meta_cualitativa c on c.id = a.meta_id
          where a.clinica_id = $1 and a.paciente_id = $2 and a.activo = true
          order by c.nombre`,
        [tenantId, pacienteId],
      )

      const { rows: notas } = await pool.query(
        `select n.asignacion_id, n.valor, n.nota,
                con.numero_consulta,
                to_char(con.fecha_consulta,'YYYY-MM-DD') as fecha
           from meta_cualitativa_nota n
           join consulta con on con.id = n.consulta_id
          where n.clinica_id = $1
            and n.asignacion_id in (
                  select id from meta_cualitativa_paciente
                   where paciente_id = $2 and clinica_id = $1)
          order by con.numero_consulta asc`,
        [tenantId, pacienteId],
      )

      const porAsignacion = new Map<string, { numeroConsulta: number; fecha: string; valor: number; nota: string | null }[]>()
      for (const n of notas) {
        const id = n['asignacion_id'] as string
        if (!porAsignacion.has(id)) porAsignacion.set(id, [])
        porAsignacion.get(id)!.push({
          numeroConsulta: Number(n['numero_consulta']),
          fecha: n['fecha'] as string,
          valor: Number(n['valor']),
          nota: n['nota'] as string | null,
        })
      }

      const cualitativas = asignadas.map((a) => {
        const serie = porAsignacion.get(a['id'] as string) ?? []
        return {
          id: a['id'],
          metaId: a['meta_id'],
          nombre: a['nombre'],
          descripcion: a['descripcion'],
          calificarEnConsulta: a['calificar_en_consulta'],
          visibleParaPaciente: a['visible_para_paciente'],
          serie,
          ultima: serie[serie.length - 1]?.valor ?? null,
          tendencia: tendencia(serie.map((s) => s.valor)),
        }
      })

      return reply.send({
        cuantitativas,
        cualitativas,
        catalogo: catalogo.map((c) => ({
          id: c['id'],
          nombre: c['nombre'],
          descripcion: c['descripcion'],
          deFabrica: c['de_fabrica'],
          // Para que la app pueda pintar el catálogo marcando lo ya puesto.
          asignada: asignadas.some((a) => a['meta_id'] === c['id']),
        })),
        /** Las métricas que se pueden fijar, con su unidad. */
        metricas: METRICAS_VALIDAS.map((m) => ({ clave: m, ...METRICAS[m] })),
      })
    },
  )

  /* ================================================================ */
  /* PUT /api/pacientes/:id/metas/cuantitativas                        */
  /* ================================================================ */
  /**
   * Fija o corrige la meta de una métrica.
   *
   * Una por métrica: el índice único `uq_meta_viva` lo garantiza, y aquí se
   * hace upsert sobre la viva en vez de crear otra. Cambiar el objetivo de
   * una meta en curso es corregirla, no empezar otra — y si de verdad se
   * quiere empezar de cero, se cierra la anterior primero.
   */
  app.put<{
    Params: { id: string }
    Body: {
      metrica?: unknown
      direccion?: unknown
      valorObjetivo?: unknown
      valorPartida?: unknown
      fechaObjetivo?: unknown
      nota?: unknown
      consultaId?: unknown
    }
  }>(
    '/api/pacientes/:id/metas/cuantitativas',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = await contexto(request.auth, request.params.id, reply)
      if (!ctx) return
      const { tenantId, profesionalId } = ctx
      const pacienteId = request.params.id
      const b = request.body ?? {}

      const metrica = String(b.metrica ?? '')
      if (!METRICAS_VALIDAS.includes(metrica as Metrica)) {
        return reply.code(400).send({
          error: 'metrica_invalida',
          message: `La métrica tiene que ser una de: ${METRICAS_VALIDAS.join(', ')}`,
        })
      }
      const direccion = String(b.direccion ?? '')
      if (!DIRECCIONES.includes(direccion as Direccion)) {
        return reply.code(400).send({
          error: 'direccion_invalida',
          message: 'La dirección tiene que ser bajar, subir o mantener',
        })
      }
      const objetivo = Number(b.valorObjetivo)
      if (!Number.isFinite(objetivo) || objetivo <= 0) {
        return reply.code(400).send({
          error: 'objetivo_invalido',
          message: 'El valor objetivo tiene que ser un número mayor que cero',
        })
      }

      /*
       * La partida: la que mande el cliente, o la última medición.
       *
       * Se resuelve AQUÍ y se guarda, en vez de dejarla null y calcularla al
       * leer: el avance tiene que seguir significando lo mismo dentro de un
       * año, y recalculando la partida cada vez, una medición nueva movería
       * un avance ya comunicado al paciente.
       */
      let partida = Number(b.valorPartida)
      if (!Number.isFinite(partida) || partida <= 0) {
        const serie = await serieDeMetrica(tenantId, pacienteId, metrica as Metrica)
        partida = serie[serie.length - 1]?.valor ?? NaN
      }
      const partidaFinal = Number.isFinite(partida) && partida > 0 ? partida : null

      const f = b.fechaObjetivo
      const fecha = typeof f === 'string' && RE_FECHA.test(f) ? f : null
      const notaRaw = typeof b.nota === 'string' ? b.nota.trim() : ''
      const nota = notaRaw === '' ? null : notaRaw.slice(0, 500)
      const consultaId = typeof b.consultaId === 'string' && esUuid(b.consultaId) ? b.consultaId : null

      /*
       * Nace en `borrador` si se fija dentro de una consulta sin finalizar, y
       * `activa` si no hay consulta que la publique. Sin esto, una meta
       * puesta fuera de consulta se quedaría invisible para siempre.
       */
      let estado: 'borrador' | 'activa' = 'activa'
      if (consultaId) {
        const { rows } = await pool.query<{ estado: string }>(
          `select estado::text as estado from consulta
            where id = $1 and paciente_id = $2 and clinica_id = $3`,
          [consultaId, pacienteId, tenantId],
        )
        if (!rows[0]) {
          return reply
            .code(404)
            .send({ error: 'consulta_no_encontrada', message: 'No se encontró la consulta' })
        }
        estado = rows[0].estado === 'finalizada' ? 'activa' : 'borrador'
      }

      const { rows } = await pool.query(
        `insert into meta_paciente (
           clinica_id, paciente_id, profesional_id, consulta_id,
           metrica, direccion, valor_objetivo, valor_partida, fecha_objetivo, nota, estado)
         values ($1,$2,$3,$4,$5::meta_metrica,$6::meta_direccion,$7,$8,$9,$10,$11::meta_estado)
         on conflict (paciente_id, metrica) where estado in ('borrador','activa')
         do update set
           direccion      = excluded.direccion,
           valor_objetivo = excluded.valor_objetivo,
           fecha_objetivo = excluded.fecha_objetivo,
           nota           = excluded.nota,
           profesional_id = excluded.profesional_id,
           consulta_id    = coalesce(excluded.consulta_id, meta_paciente.consulta_id),
           -- La partida NO se pisa si ya había una: corregir el objetivo no
           -- cambia de dónde se partió.
           valor_partida  = coalesce(meta_paciente.valor_partida, excluded.valor_partida),
           -- Si ya estaba publicada, corregirla no la devuelve a borrador.
           estado         = case when meta_paciente.estado = 'activa'
                                 then 'activa'::meta_estado else excluded.estado end,
           updated_at     = now()
         returning id, estado::text as estado`,
        [
          tenantId, pacienteId, profesionalId, consultaId,
          metrica, direccion, objetivo, partidaFinal, fecha, nota, estado,
        ],
      )

      const creada = rows[0]!

      /*
       * El espejo de la columna vieja — R59.
       *
       * `conclusion_valoracion.peso_objetivo` se queda y se mantiene al día
       * desde aquí, para que el código que todavía la lee no vea una meta
       * distinta de la de esta tabla. Es un espejo, no una segunda meta.
       */
      if (metrica === 'peso' && consultaId) {
        await pool.query(
          `update conclusion_valoracion
              set peso_objetivo = $2, fecha_objetivo_peso = $3, updated_at = now()
            where consulta_id = $1`,
          [consultaId, objetivo, fecha],
        )
      }

      return reply.code(201).send({
        id: creada.id,
        estado: creada.estado,
        /** Para el aviso de la app: «se publicará al finalizar la consulta». */
        publicada: creada.estado === 'activa',
      })
    },
  )

  /* ================================================================ */
  /* POST /api/pacientes/:id/metas/:metaId/cerrar                      */
  /* ================================================================ */
  app.post<{ Params: { id: string; metaId: string }; Body: { lograda?: unknown } }>(
    '/api/pacientes/:id/metas/:metaId/cerrar',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = await contexto(request.auth, request.params.id, reply)
      if (!ctx) return
      const lograda = request.body?.lograda === true

      const { rows } = await pool.query(
        `update meta_paciente
            set estado = $3::meta_estado,
                lograda_en = case when $3 = 'lograda' then now() else null end,
                cerrada_en = case when $3 = 'cerrada' then now() else null end,
                updated_at = now()
          where id = $1 and clinica_id = $2 and estado in ('borrador','activa')
          returning id, estado::text as estado`,
        [request.params.metaId, ctx.tenantId, lograda ? 'lograda' : 'cerrada'],
      )
      if (!rows[0]) {
        return reply
          .code(404)
          .send({ error: 'meta_no_encontrada', message: 'No se encontró una meta viva con ese identificador' })
      }
      return reply.send({ id: rows[0]['id'], estado: rows[0]['estado'] })
    },
  )

  /* ================================================================ */
  /* Catálogo cualitativo de la clínica                                */
  /* ================================================================ */
  app.post<{ Body: { nombre?: unknown; descripcion?: unknown } }>(
    '/api/clinica/metas-cualitativas',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { tenantId, sub, roles } = request.auth
      const alcance = await resolverAlcance(tenantId, sub, roles)
      if (!alcance) return reply.code(403).send(sinProfesional())

      const nombre = typeof request.body?.nombre === 'string' ? request.body.nombre.trim() : ''
      if (nombre === '' || nombre.length > 80) {
        return reply.code(400).send({
          error: 'nombre_invalido',
          message: 'El nombre es obligatorio y no puede pasar de 80 caracteres',
        })
      }
      const d = typeof request.body?.descripcion === 'string' ? request.body.descripcion.trim() : ''
      const descripcion = d === '' ? null : d.slice(0, 300)

      const { rows } = await pool.query(
        `insert into meta_cualitativa (clinica_id, nombre, descripcion)
         values ($1,$2,$3)
         on conflict do nothing
         returning id, nombre, descripcion`,
        [tenantId, nombre, descripcion],
      )
      if (!rows[0]) {
        return reply
          .code(409)
          .send({ error: 'ya_existe', message: 'Tu clínica ya tiene una meta con ese nombre' })
      }
      return reply.code(201).send({ ...rows[0], deFabrica: false, asignada: false })
    },
  )

  /* ================================================================ */
  /* Asignar una meta cualitativa a un paciente                        */
  /* ================================================================ */
  app.put<{
    Params: { id: string; metaId: string }
    Body: { activo?: unknown; calificarEnConsulta?: unknown; visibleParaPaciente?: unknown }
  }>(
    '/api/pacientes/:id/metas-cualitativas/:metaId',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = await contexto(request.auth, request.params.id, reply)
      if (!ctx) return
      const b = request.body ?? {}
      const bool = (v: unknown, pordefecto: boolean) => (typeof v === 'boolean' ? v : pordefecto)

      // La meta tiene que ser del catálogo global o de esta clínica.
      const { rows: cat } = await pool.query(
        `select id from meta_cualitativa
          where id = $1 and activo = true and (clinica_id is null or clinica_id = $2)`,
        [request.params.metaId, ctx.tenantId],
      )
      if (!cat[0]) {
        return reply
          .code(404)
          .send({ error: 'meta_no_encontrada', message: 'Esa meta no está en el catálogo de tu clínica' })
      }

      const { rows } = await pool.query(
        `insert into meta_cualitativa_paciente
           (clinica_id, paciente_id, meta_id, calificar_en_consulta, visible_para_paciente, activo)
         values ($1,$2,$3,$4,$5,$6)
         on conflict (paciente_id, meta_id) do update set
           calificar_en_consulta = excluded.calificar_en_consulta,
           visible_para_paciente = excluded.visible_para_paciente,
           activo = excluded.activo,
           updated_at = now()
         returning id, calificar_en_consulta, visible_para_paciente, activo`,
        [
          ctx.tenantId,
          request.params.id,
          request.params.metaId,
          bool(b.calificarEnConsulta, true),
          bool(b.visibleParaPaciente, false),
          bool(b.activo, true),
        ],
      )
      const a = rows[0]!
      return reply.send({
        id: a['id'],
        calificarEnConsulta: a['calificar_en_consulta'],
        visibleParaPaciente: a['visible_para_paciente'],
        activo: a['activo'],
      })
    },
  )

  /* ================================================================ */
  /* Calificar en una consulta                                         */
  /* ================================================================ */
  /**
   * La califica el PROFESIONAL. Siempre.
   *
   * `profesional_id` sale de `resolverAlcance`, nunca del cuerpo: aunque
   * alguien mandara uno, no se mira. Y el paciente no llega aquí — esta ruta
   * usa `requireAuth`, que es la del profesional.
   */
  app.put<{
    Params: { id: string; consultaId: string }
    Body: { calificaciones?: unknown }
  }>(
    '/api/pacientes/:id/consultas/:consultaId/metas-cualitativas',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = await contexto(request.auth, request.params.id, reply)
      if (!ctx) return
      const { tenantId, profesionalId } = ctx

      const { rows: con } = await pool.query(
        `select id from consulta where id = $1 and paciente_id = $2 and clinica_id = $3`,
        [request.params.consultaId, request.params.id, tenantId],
      )
      if (!con[0]) {
        return reply
          .code(404)
          .send({ error: 'consulta_no_encontrada', message: 'No se encontró la consulta' })
      }

      const lista = Array.isArray(request.body?.calificaciones) ? request.body.calificaciones : []
      const guardadas: string[] = []

      for (const bruto of lista) {
        const c = (bruto ?? {}) as Record<string, unknown>
        const asignacionId = typeof c['asignacionId'] === 'string' ? c['asignacionId'] : ''
        const valor = Number(c['valor'])
        // Fuera de 1-10 se descarta en silencio: rechazar el guardado entero
        // por una casilla perdería las demás, que es lo irreemplazable aquí.
        if (!esUuid(asignacionId) || !Number.isInteger(valor) || valor < 1 || valor > 10) continue
        const n = typeof c['nota'] === 'string' ? c['nota'].trim() : ''
        const nota = n === '' ? null : n.slice(0, 500)

        const { rows } = await pool.query(
          `insert into meta_cualitativa_nota
             (clinica_id, asignacion_id, consulta_id, profesional_id, valor, nota)
           select $1, a.id, $3, $4, $5, $6
             from meta_cualitativa_paciente a
            where a.id = $2 and a.clinica_id = $1 and a.paciente_id = $7
           on conflict (asignacion_id, consulta_id) do update set
             valor = excluded.valor, nota = excluded.nota,
             profesional_id = excluded.profesional_id, updated_at = now()
           returning id`,
          [tenantId, asignacionId, request.params.consultaId, profesionalId, valor, nota, request.params.id],
        )
        if (rows[0]) guardadas.push(rows[0]['id'] as string)
      }

      return reply.send({ guardadas: guardadas.length })
    },
  )
}
