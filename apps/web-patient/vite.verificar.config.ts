import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url))

/**
 * Arnés de verificación del avatar — R58.
 *
 * Monta los componentes REALES (`AvatarPeeps`, `EditorAvatar`) sin tocarlos.
 * No sustituye ningún módulo: a diferencia de los arneses de la aplicación
 * profesional, aquí no hay nada que fingir —el avatar se dibuja entero en el
 * navegador y no pide nada a la API—, así que lo único que aporta el arnés es
 * una página donde montarlo sin pasar por Keycloak.
 *
 * El guardado sí es de mentira, y a propósito: `main-avatar.tsx` lo manda a
 * `localStorage` para poder comprobar «guardar y recargar» sin levantar la
 * base. Serializa con el mismo `JSON.stringify`/`parse` que hace el viaje a
 * la columna `jsonb`, que es la parte que se quiere probar.
 *
 * No entra en el build normal de la aplicación.
 */
export default defineConfig({
  root: r('./verificacion'),
  plugins: [react()],
  /*
   * El arnés de «Hacia tus metas» SÍ sustituye módulos — R59.
   *
   * El del avatar no necesitaba ninguno: se dibuja entero en el navegador.
   * «Mi progreso», en cambio, pide a la API y pasa por Keycloak, y nada de
   * eso existe en una página suelta. Lo que se mide es lo que pinta con una
   * respuesta dada, así que la respuesta la da el stub.
   *
   * Los alias NO afectan al arnés del avatar: aquellos módulos no importan
   * `lib/api` ni `lib/keycloak`.
   */
  resolve: {
    alias: [
      { find: /^\.\.\/lib\/api$/, replacement: r('./verificacion/stub-api-metas.ts') },
      { find: /^\.\.\/lib\/keycloak$/, replacement: r('./verificacion/stub-keycloak.ts') },
    ],
  },
  build: { outDir: r('./verificacion/dist'), emptyOutDir: true },
  // El .env vive en la raiz del repo, igual que en vite.config.ts.
  envDir: r('../..'),
})
