/** Stub del aviso de cambios sin guardar: el arnés no tiene router. */
import type { ReactNode } from 'react'
export function useCambiosSinGuardar(_: unknown) {
  return { marcarGuardado: () => {} }
}
export function useSalidaSegura() {
  return (accion: () => void) => accion()
}
export function CambiosSinGuardarProvider({ children }: { children: ReactNode }) {
  return <>{children}</>
}
