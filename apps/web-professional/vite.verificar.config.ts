import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url))

// Arnés de verificación: monta el modal real con la red y el aviso de
// cambios sin guardar sustituidos por stubs. No entra en el build normal.
export default defineConfig({
  root: r('./verificacion'),
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^\.\.\/api\/laboratorios$/, replacement: r('./verificacion/stub-laboratorios.ts') },
      { find: /^\.\.\/contexts\/CambiosSinGuardar$/, replacement: r('./verificacion/stub-cambios.tsx') },
    ],
  },
  build: { outDir: r('./verificacion/dist'), emptyOutDir: true },
  // El .env vive en la raiz del repo, igual que en vite.config.ts: sin
  // esto, `lib/keycloak` lanza al importarse por falta de VITE_*.
  envDir: r('../..'),
})
