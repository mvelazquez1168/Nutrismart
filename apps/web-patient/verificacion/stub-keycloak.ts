/** Stub de Keycloak: el arnés no tiene sesión y no la necesita. */
export function initKeycloak(): Promise<boolean> {
  return Promise.resolve(true)
}
export function entrar(): void {}
export function salir(): void {}
export function tokenVigente(): Promise<string | null> {
  return Promise.resolve('token-de-mentira')
}
