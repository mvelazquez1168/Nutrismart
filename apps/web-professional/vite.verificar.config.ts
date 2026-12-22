import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url))

/**
 * Arnes de verificacion: monta componentes REALES con la red sustituida por
 * stubs. No entra en el build normal de la aplicacion.
 *
 * ## Un solo config, varios arneses
 *
 * Cada arnes tiene su propia entrada —`index-lab2.html`, `index-plan.html`,
 * `index-calculadora.html`, cada una con su `main-*.tsx`— y todas comparten
 * esta configuracion. Un `main.tsx` unico que montara los tres componentes
 * obligaria a cada script de verificacion a esconder los otros dos antes de
 * medir nada, y un fallo de uno ensuciaria la pantalla de los demas.
 *
 * ## Los alias van todos juntos
 *
 * Aunque cada arnes use solo los suyos. Son rutas distintas —ningun modulo
 * cae en dos alias— y tenerlos en una lista evita la alternativa real, que
 * era un config por arnes: tres archivos casi iguales que se desincronizan a
 * la primera.
 *
 * Lo que se sustituye y por que:
 *
 *   api/laboratorios        el modal de laboratorio no abre sin API
 *   api/planes              el editor de plan guarda contra el servidor
 *   api/registroDietetico   de ahi sale el consumo usual que se precarga
 *   api/calculadora         el borrador que se autoguarda
 *   api/valoracion          la ultima medicion antropometrica
 *   contexts/CambiosSinGuardar  usa el router, y el arnes no lo tiene
 */
export default defineConfig({
  root: r('./verificacion'),
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^\.\.\/api\/laboratorios$/, replacement: r('./verificacion/stub-laboratorios.ts') },
      { find: /^\.\.\/api\/planes$/, replacement: r('./verificacion/stub-planes.ts') },
      {
        find: /^\.\.\/api\/registroDietetico$/,
        replacement: r('./verificacion/stub-registro-dietetico.ts'),
      },
      {
        find: /^\.\.\/contexts\/CambiosSinGuardar$/,
        replacement: r('./verificacion/stub-cambios.tsx'),
      },
      {
        find: /^\.\.\/\.\.\/api\/calculadora$/,
        replacement: r('./verificacion/stub-calculadora.ts'),
      },
      {
        find: /^\.\.\/\.\.\/api\/valoracion$/,
        replacement: r('./verificacion/stub-valoracion.ts'),
      },
      /*
       * `api/client` entero, solo para el arnes de Monitoreo.
       *
       * Los demas arneses sustituyen el MODULO de cada recurso; aqui se
       * sustituye el cliente porque lo que se prueba es una pantalla que
       * decide que ensenar segun lo que conteste el servidor, y hacen falta
       * varias respuestas distintas para la misma pantalla.
       *
       * Con uno y con dos niveles de `../`: lo importan tanto `pages/` como
       * `components/rpm/`, y Vite resuelve el alias contra el especificador
       * tal como se escribio.
       */
      { find: /^\.\.\/api\/client$/, replacement: r('./verificacion/stub-client-rpm.ts') },
      { find: /^\.\.\/\.\.\/api\/client$/, replacement: r('./verificacion/stub-client-rpm.ts') },
    ],
  },
  build: { outDir: r('./verificacion/dist'), emptyOutDir: true },
  // El .env vive en la raiz del repo, igual que en vite.config.ts.
  envDir: r('../..'),
})
