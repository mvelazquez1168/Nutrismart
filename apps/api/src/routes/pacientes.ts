/**
 * Rutas de pacientes.
 *
 * Doble acotación: por `clinica_id` del token y por el alcance del
 * solicitante (CLI-02). Un `nutricionista` solo ve a SUS pacientes; un
 * `admin_clinica`, a los de toda la clínica.
 *
 * Un paciente fuera del alcance responde 404, igual que uno de otra
 * clínica: un 403 confirmaría que existe, y a quién pertenece un
 * paciente ya es información clínica.
 */
import type { FastifyInstance } from 'fastify'
import { requireAuth } from '../auth.js'
import { validarPaciente, esUuid } from '../pacientes/validacion.js'
import { resolverAlcance } from '../pacientes/acceso.js'
import {
  listar,
  obtenerDetalle,
  crear,
  actualizar,
  actualizarNotaProfesional,
  obtenerCalculadora,
  guardarCalculadora,
  obtenerModulosApp,
  actualizarModulosApp,
  darDeBaja,
  DocumentoDuplicadoError,
  ExpedienteEnCarreraError,
} from '../pacientes/repositorio.js'

const ESTADOS_CLINICOS = ['normal', 'alerta', 'critico'] as const

interface QueryLista {
  search?: string
  estadoClinico?: string
}

interface ParamsId {
  id: string
}

interface CuerpoBaja {
  motivo?: string
}

interface CuerpoNota {
  notaProfesional?: string | null
}

/** Tope de la nota del profesional. Generoso, pero no ilimitado. */
const LIMITE_NOTA = 10_000

/**
 * Tope del borrador de la calculadora, en caracteres del JSON (CALC-1).
 *
 * El formulario completo ronda el kilobyte; 100 000 deja sitio de sobra para
 * la tabla de actividades del GEE y para lo que venga, y a la vez impide que
 * un cliente roto use la tabla como almacen.
 */
const LIMITE_CALCULADORA = 100_000

/**
 * Los módulos de la app del paciente que el profesional puede apagar (R58).
 *
 * Las claves son las de la respuesta JSON, no las de la tabla: el repositorio
 * hace la traducción a `mostrar_*`. Así la pantalla no conoce nombres de
 * columna y renombrar una no obliga a tocar el cliente.
 */
const CLAVES_MODULO = ['panelMacros', 'diario', 'pesoInicio'] as const
type ClaveModulo = (typeof CLAVES_MODULO)[number]

type CuerpoModulos = Partial<Record<ClaveModulo, unknown>>

function noEncontrado() {
  return { error: 'paciente_no_encontrado', message: 'No se encontró el paciente' }
}

function sinProfesional() {
  return {
    error: 'profesional_no_encontrado',
    message: 'Tu usuario no tiene un profesional asociado en esta clínica',
  }
}

export async function registerPacientesRoutes(app: FastifyInstance): Promise<void> {
  /* ---------------------------------------------------------------- */
  /* GET /api/pacientes                                                */
  /* ---------------------------------------------------------------- */
  app.get<{ Querystring: QueryLista }>(
    '/api/pacientes',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { tenantId, sub, roles } = request.auth
      const alcance = await resolverAlcance(tenantId, sub, roles)
      if (!alcance) return reply.code(403).send(sinProfesional())

      const searchRaw = request.query.search?.trim()
      const search = searchRaw ? searchRaw : null

      const estadoRaw = request.query.estadoClinico?.trim().toLowerCase()
      let estadoClinico: string | null = null

      if (estadoRaw) {
        // Se valida contra la lista en vez de pasarlo a Postgres: un
        // valor fuera del enum daria un 500 en lugar de un 400 claro.
        if (!(ESTADOS_CLINICOS as readonly string[]).includes(estadoRaw)) {
          return reply.code(400).send({
            error: 'estado_clinico_invalido',
            message: `estadoClinico debe ser uno de: ${ESTADOS_CLINICOS.join(', ')}`,
          })
        }
        estadoClinico = estadoRaw
      }

      return listar(tenantId, alcance.restringirA, search, estadoClinico)
    },
  )

  /* ---------------------------------------------------------------- */
  /* POST /api/pacientes                                               */
  /* ---------------------------------------------------------------- */
  app.post('/api/pacientes', { preHandler: requireAuth }, async (request, reply) => {
    const { tenantId, sub, roles } = request.auth

    const validacion = validarPaciente(request.body)
    if (!validacion.ok) {
      return reply.code(400).send({ error: 'validacion', errores: validacion.errores })
    }

    const alcance = await resolverAlcance(tenantId, sub, roles)
    if (!alcance) {
      request.log.warn({ sub, tenantId }, 'POST pacientes: sin profesional en esta clinica')
      return reply.code(403).send(sinProfesional())
    }

    try {
      // El nutricionista asignado es quien da de alta. Sin esto todo
      // paciente nuevo apareceria como "Sin asignar" en la lista —  y
      // ahora, ademas, seria invisible para todos salvo el administrador.
      const creado = await crear(tenantId, alcance.profesionalId, validacion.datos)
      return reply.code(201).send({ ...creado, estado: 'activo' })
    } catch (error) {
      if (error instanceof DocumentoDuplicadoError) {
        // 409 y no 400: la peticion esta bien formada, lo que choca es
        // el estado del servidor. Permite al formulario distinguir
        // "corrige el campo" de "ese paciente ya existe".
        return reply.code(409).send({
          error: 'documento_duplicado',
          message: 'Ya existe un paciente con ese número de documento en tu clínica',
        })
      }
      if (error instanceof ExpedienteEnCarreraError) {
        request.log.error({ tenantId }, 'no se pudo asignar numero de expediente tras varios intentos')
        return reply.code(503).send({
          error: 'expediente_no_asignado',
          message: 'No se pudo asignar el número de expediente. Vuelve a intentarlo.',
        })
      }
      throw error
    }
  })

  /* ---------------------------------------------------------------- */
  /* GET /api/pacientes/:id                                            */
  /* ---------------------------------------------------------------- */
  app.get<{ Params: ParamsId }>(
    '/api/pacientes/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { tenantId, sub, roles } = request.auth
      const { id } = request.params
      if (!esUuid(id)) return reply.code(404).send(noEncontrado())

      const alcance = await resolverAlcance(tenantId, sub, roles)
      if (!alcance) return reply.code(403).send(sinProfesional())

      const detalle = await obtenerDetalle(tenantId, id, alcance.restringirA)
      if (!detalle) return reply.code(404).send(noEncontrado())

      return detalle
    },
  )

  /* ---------------------------------------------------------------- */
  /* PUT /api/pacientes/:id                                            */
  /* ---------------------------------------------------------------- */
  app.put<{ Params: ParamsId }>(
    '/api/pacientes/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { tenantId, sub, roles } = request.auth
      const { id } = request.params
      if (!esUuid(id)) return reply.code(404).send(noEncontrado())

      const alcance = await resolverAlcance(tenantId, sub, roles)
      if (!alcance) return reply.code(403).send(sinProfesional())

      const validacion = validarPaciente(request.body)
      if (!validacion.ok) {
        return reply.code(400).send({ error: 'validacion', errores: validacion.errores })
      }

      try {
        const detalle = await actualizar(tenantId, id, alcance.restringirA, validacion.datos)
        if (!detalle) return reply.code(404).send(noEncontrado())
        return detalle
      } catch (error) {
        if (error instanceof DocumentoDuplicadoError) {
          return reply.code(409).send({
            error: 'documento_duplicado',
            message: 'Ya existe otro paciente con ese número de documento en tu clínica',
          })
        }
        throw error
      }
    },
  )

  /* ---------------------------------------------------------------- */
  /* PATCH /api/pacientes/:id/nota — nota del profesional (R41)        */
  /*                                                                   */
  /* Aparte del PUT del paciente porque se escribe en otro momento y   */
  /* desde otra pantalla: el PUT exige el paciente completo y validado,*/
  /* y esto es un textarea al pie del expediente que se guarda solo.   */
  /* ---------------------------------------------------------------- */
  app.patch<{ Params: ParamsId; Body: CuerpoNota }>(
    '/api/pacientes/:id/nota',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { tenantId, sub, roles } = request.auth
      const { id } = request.params
      if (!esUuid(id)) return reply.code(404).send(noEncontrado())

      const alcance = await resolverAlcance(tenantId, sub, roles)
      if (!alcance) return reply.code(403).send(sinProfesional())

      const bruta = request.body?.notaProfesional
      if (bruta !== undefined && bruta !== null && typeof bruta !== 'string') {
        return reply.code(400).send({
          error: 'validacion',
          message: 'La nota del profesional debe ser texto',
          errores: [{ campo: 'notaProfesional', mensaje: 'Debe ser texto' }],
        })
      }
      if (typeof bruta === 'string' && bruta.length > LIMITE_NOTA) {
        return reply.code(400).send({
          error: 'validacion',
          message: `La nota no puede superar ${LIMITE_NOTA} caracteres`,
          errores: [
            { campo: 'notaProfesional', mensaje: `Máximo ${LIMITE_NOTA} caracteres` },
          ],
        })
      }

      // Vaciar el textarea es borrar la nota: se guarda null, no ''.
      const nota = typeof bruta === 'string' && bruta.trim() !== '' ? bruta.trim() : null

      const resultado = await actualizarNotaProfesional(tenantId, id, alcance.restringirA, nota)
      if (!resultado) return reply.code(404).send(noEncontrado())

      return { id, ...resultado }
    },
  )

  /* ---------------------------------------------------------------- */
  /* GET / PUT /api/pacientes/:id/calculadora — borrador (CALC-1)      */
  /*                                                                   */
  /* El estado EN CURSO de la calculadora, por paciente. Distinto del  */
  /* resultado aplicado, que vive en conclusion_valoracion y se        */
  /* versiona con la consulta. Ver la migracion 067.                   */
  /* ---------------------------------------------------------------- */
  app.get<{ Params: ParamsId }>(
    '/api/pacientes/:id/calculadora',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { tenantId, sub, roles } = request.auth
      const { id } = request.params
      if (!esUuid(id)) return reply.code(404).send(noEncontrado())

      const alcance = await resolverAlcance(tenantId, sub, roles)
      if (!alcance) return reply.code(403).send(sinProfesional())

      const estado = await obtenerCalculadora(tenantId, id, alcance.restringirA)
      if (!estado) return reply.code(404).send(noEncontrado())

      return estado
    },
  )

  app.put<{ Params: ParamsId; Body: { datos?: unknown } }>(
    '/api/pacientes/:id/calculadora',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { tenantId, sub, roles } = request.auth
      const { id } = request.params
      if (!esUuid(id)) return reply.code(404).send(noEncontrado())

      const alcance = await resolverAlcance(tenantId, sub, roles)
      if (!alcance) return reply.code(403).send(sinProfesional())

      /*
       * El contenido NO se valida campo a campo, a proposito.
       *
       * Es un borrador que se guarda solo mientras se escribe: un «1.» a medio
       * teclear o un campo vacio son estados legitimos, y rechazarlos haria
       * que el autoguardado fallara justo cuando mas trabaja. Lo unico que se
       * exige es que sea un objeto —no una lista ni un numero suelto— y que no
       * sea desmesurado.
       */
      const datos = request.body?.datos
      if (typeof datos !== 'object' || datos === null || Array.isArray(datos)) {
        return reply.code(400).send({
          error: 'validacion',
          message: 'El borrador de la calculadora debe ser un objeto',
        })
      }

      const tamano = JSON.stringify(datos).length
      if (tamano > LIMITE_CALCULADORA) {
        return reply.code(400).send({
          error: 'validacion',
          message: `El borrador no puede pasar de ${LIMITE_CALCULADORA} caracteres`,
        })
      }

      const guardado = await guardarCalculadora(
        tenantId,
        id,
        alcance.restringirA,
        datos as Record<string, unknown>,
      )
      if (!guardado) return reply.code(404).send(noEncontrado())

      return guardado
    },
  )

  /* ---------------------------------------------------------------- */
  /* GET / PUT /api/pacientes/:id/app-paciente — módulos (R58)         */
  /*                                                                   */
  /* Qué ve el paciente en su app, decidido por el profesional. Aparte */
  /* del PUT del paciente porque no es un dato del expediente: no      */
  /* describe a la persona, configura su aplicación.                   */
  /* ---------------------------------------------------------------- */
  app.get<{ Params: ParamsId }>(
    '/api/pacientes/:id/app-paciente',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { tenantId, sub, roles } = request.auth
      const { id } = request.params
      if (!esUuid(id)) return reply.code(404).send(noEncontrado())

      const alcance = await resolverAlcance(tenantId, sub, roles)
      if (!alcance) return reply.code(403).send(sinProfesional())

      const modulos = await obtenerModulosApp(tenantId, id, alcance.restringirA)
      if (!modulos) return reply.code(404).send(noEncontrado())

      return modulos
    },
  )

  app.put<{ Params: ParamsId; Body: CuerpoModulos }>(
    '/api/pacientes/:id/app-paciente',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { tenantId, sub, roles } = request.auth
      const { id } = request.params
      if (!esUuid(id)) return reply.code(404).send(noEncontrado())

      const alcance = await resolverAlcance(tenantId, sub, roles)
      if (!alcance) return reply.code(403).send(sinProfesional())

      const b = request.body ?? {}
      const cambios: Partial<Record<ClaveModulo, boolean>> = {}
      for (const clave of CLAVES_MODULO) {
        const v = b[clave]
        if (v === undefined) continue
        if (typeof v !== 'boolean') {
          return reply.code(400).send({
            error: 'validacion',
            message: 'Cada módulo se enciende o se apaga; no acepta otra cosa',
            errores: [{ campo: clave, mensaje: 'Debe ser true o false' }],
          })
        }
        cambios[clave] = v
      }
      if (Object.keys(cambios).length === 0) {
        return reply.code(400).send({ error: 'validacion', message: 'No hay nada que cambiar' })
      }

      const modulos = await actualizarModulosApp(tenantId, id, alcance.restringirA, cambios)
      if (!modulos) return reply.code(404).send(noEncontrado())

      return modulos
    },
  )

  /* ---------------------------------------------------------------- */
  /* POST /api/pacientes/:id/baja                                      */
  /* ---------------------------------------------------------------- */
  app.post<{ Params: ParamsId; Body: CuerpoBaja }>(
    '/api/pacientes/:id/baja',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { tenantId, sub, roles } = request.auth
      const { id } = request.params
      if (!esUuid(id)) return reply.code(404).send(noEncontrado())

      const alcance = await resolverAlcance(tenantId, sub, roles)
      if (!alcance) return reply.code(403).send(sinProfesional())

      const motivoRaw = request.body?.motivo
      const motivo =
        typeof motivoRaw === 'string' && motivoRaw.trim() !== '' ? motivoRaw.trim() : null

      const resultado = await darDeBaja(tenantId, id, alcance.restringirA, motivo)
      if (!resultado) return reply.code(404).send(noEncontrado())

      return { id, ...resultado }
    },
  )
}
