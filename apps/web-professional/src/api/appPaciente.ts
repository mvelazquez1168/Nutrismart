/**
 * Qué ve el paciente en su app, decidido por el profesional — R58.
 *
 * No es un dato del expediente: no describe a la persona, configura su
 * aplicación. Por eso vive aparte del `PUT` del paciente y en su propio
 * cliente.
 */
import { apiGet, apiPut } from './client'

export interface ModulosApp {
  /** El panel de calorías y macros de «Qué comí». */
  panelMacros: boolean
  /** La pestaña «Qué comí» entera. */
  diario: boolean
  /** La tarjeta «Tu peso» de Inicio, con su editor. */
  pesoInicio: boolean
}

export function getModulosApp(pacienteId: string, signal?: AbortSignal): Promise<ModulosApp> {
  return apiGet<ModulosApp>(`/api/pacientes/${pacienteId}/app-paciente`, signal)
}

/**
 * Enciende o apaga los que vengan.
 *
 * Parcial a propósito: la pantalla manda solo el interruptor que se tocó. Si
 * tuviera que mandar los tres, dos pestañas abiertas con el mismo paciente se
 * pisarían la una a la otra.
 */
export function guardarModulosApp(
  pacienteId: string,
  cambios: Partial<ModulosApp>,
): Promise<ModulosApp> {
  return apiPut<ModulosApp>(`/api/pacientes/${pacienteId}/app-paciente`, cambios)
}
