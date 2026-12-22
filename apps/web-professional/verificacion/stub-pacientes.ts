/**
 * Stub de `api/pacientes` para el arnés de campos.
 *
 * `PacienteModal` solo necesita crear y actualizar, y el arnés no guarda:
 * lo que se mide es dónde cae cada campo, no qué viaja al servidor.
 */
import type { DatosPacienteEnvio, PacienteDetalle } from '../src/api/tipos'

/**
 * Lo último que se mandó al servidor, a la vista del arnés.
 *
 * Es lo que permite comprobar «guardar» sin servidor: lo que importa no es
 * que la fila llegue a Postgres —eso no cambió en esta rebanada— sino que
 * el formulario envíe CINCO alergias y no una frase con cinco palabras.
 */
declare global {
  interface Window {
    __ENVIADO__?: DatosPacienteEnvio
  }
}

export function crearPaciente(datos: DatosPacienteEnvio): Promise<{ id: string }> {
  if (typeof window !== 'undefined') window.__ENVIADO__ = datos
  return Promise.resolve({ id: '00000000-0000-0000-0000-000000000001' })
}

export function actualizarPaciente(
  _id: string,
  _datos: DatosPacienteEnvio,
): Promise<PacienteDetalle> {
  return Promise.reject(new Error('el arnés no guarda'))
}
