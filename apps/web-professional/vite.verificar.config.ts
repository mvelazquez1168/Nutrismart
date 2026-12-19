import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url))

/**
 * Arnes de verificacion: monta el editor REAL con la red y el aviso de
 * cambios sin guardar sustituidos por stubs. No entra en el build normal.
 */
export default defineConfig({
  root: r('./verificacion'),
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^\.\.\/api\/planes$/, replacement: r('./verificacion/stub-planes.ts') },
      { find: /^\.\.\/api\/registroDietetico$/, replacement: r('./verificacion/stub-registro-dietetico.ts') },
      { find: /^\.\.\/contexts\/CambiosSinGuardar$/, replacement: r('./verificacion/stub-cambios.tsx') },
    ],
  },
  build: { outDir: r('./verificacion/dist'), emptyOutDir: true },
  // El .env vive en la raiz del repo, igual que en vite.config.ts.
  envDir: r('../..'),
})
