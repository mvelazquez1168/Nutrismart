import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url))

/** Arnes de verificacion: el panel REAL con la red sustituida por stubs. */
export default defineConfig({
  root: r('./verificacion'),
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^\.\.\/\.\.\/api\/calculadora$/, replacement: r('./verificacion/stub-calculadora.ts') },
      { find: /^\.\.\/\.\.\/api\/valoracion$/, replacement: r('./verificacion/stub-valoracion.ts') },
    ],
  },
  build: { outDir: r('./verificacion/dist'), emptyOutDir: true },
  envDir: r('../..'),
})
