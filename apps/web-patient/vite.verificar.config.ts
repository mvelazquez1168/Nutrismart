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
   * La carpeta publica de la APLICACION, no la del arnes — R59.
   *
   * Con `root` apuntando a `verificacion/`, Vite busca los archivos estaticos
   * en `verificacion/public/`, que no existe. Las ilustraciones de los grupos
   * viven en `public/grupos/` y se piden como `/grupos/x.svg`: sin esto, las
   * diez daban 404 y el arnes media una pantalla sin imagenes.
   */
  publicDir: r('./public'),
  /*
   * «Mi plan» y «Hacia tus metas» SI sustituyen modulos — R59.
   *
   * El arnes del avatar no necesitaba ninguno: se dibuja entero en el
   * navegador. Esas dos pantallas, en cambio, piden a la API, pasan por
   * Keycloak y leen el perfil, y nada de eso existe en una pagina suelta. Lo
   * que se mide es lo que pintan con una respuesta dada, asi que la respuesta
   * la da el stub.
   *
   * `lib/api` apunta a UN solo stub, `stub-api.ts`, porque un alias resuelve
   * un especificador a un archivo y las dos pantallas lo importan igual. Ese
   * archivo no finge nada: solo reexporta los dos stubs que si lo hacen, uno
   * por endpoint. Ahi esta explicado por que.
   *
   * Los alias NO afectan al arnes del avatar: aquellos modulos no importan
   * `lib/api`, `lib/keycloak` ni `hooks/usePerfil`.
   */
  resolve: {
    alias: [
      { find: /^\.\.\/lib\/api$/, replacement: r('./verificacion/stub-api.ts') },
      { find: /^\.\.\/lib\/keycloak$/, replacement: r('./verificacion/stub-keycloak.ts') },
      { find: /^\.\.\/hooks\/usePerfil$/, replacement: r('./verificacion/stub-perfil.tsx') },
    ],
  },
  build: { outDir: r('./verificacion/dist'), emptyOutDir: true },
  // El .env vive en la raiz del repo, igual que en vite.config.ts.
  envDir: r('../..'),
})
