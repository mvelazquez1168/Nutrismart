/**
 * El único stub de `lib/api` del arnés del paciente — R59.
 *
 * ## Por qué existe este archivo
 *
 * Los tres arneses del paciente comparten un solo `vite.verificar.config.ts`,
 * y un alias de Vite resuelve **un** especificador a **un** archivo: no hay
 * forma de que `../lib/api` sea una cosa en `index-plan.html` y otra en
 * `index-metas.html`. Al juntar las dos rebanadas en el lote R59, «Mi plan» y
 * «Hacia tus metas» pedían justo eso, cada una con su propio stub.
 *
 * La alternativa era un config por arnés, y el de la aplicación profesional ya
 * explica por qué no: archivos casi iguales que se desincronizan a la primera.
 *
 * Así que los dos stubs se quedan donde están, cada uno fingiendo su endpoint,
 * y esto es solo la ventanilla única por la que los ven las pantallas reales.
 * Las dos superficies son **disjuntas** —una contesta `GET /api/paciente/plan`
 * y la otra `GET /api/paciente/progreso`— salvo `ApiError`, que se toma de la
 * de metas por ser la de la firma completa (lleva `codigo`).
 *
 * Cada stub sigue eligiendo su escenario por la interrogación de la dirección,
 * y como cada arnés abre su propia página, no se estorban.
 */
export * from './stub-api-metas'

export {
  cumplirAcuerdo,
  getPlan,
  MODULOS_ENCENDIDOS,
  modulosDe,
} from './stub-api-plan'

export type { AcuerdoPaciente, ModulosApp, PlanPaciente } from './stub-api-plan'
