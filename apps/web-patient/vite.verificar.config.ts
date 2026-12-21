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
  build: { outDir: r('./verificacion/dist'), emptyOutDir: true },
  // El .env vive en la raiz del repo, igual que en vite.config.ts.
  envDir: r('../..'),
})
