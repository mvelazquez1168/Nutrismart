/**
 * Tailwind v3, con el preset del design system.
 *
 * No se redefine ningun color de marca aqui. El preset ya mapea
 * bg-primary, text-ink, border-border… contra las variables de
 * tokens.css, y eso es lo que hace que la app se vista con los colores
 * de la clinica del paciente sin volver a compilar.
 */
module.exports = {
  presets: [require('@nutrismart/design-system/tailwind.preset')],
  /*
   * `verificacion/` entra tambien. Esas paginas montan los componentes
   * REALES, y sin escanearlas Tailwind no genera las clases que usan solo
   * ellas: un `hidden` que no existe deja a la vista un SVG de trece mil
   * caracteres y el arnes mide un desborde que la aplicacion no tiene. Es
   * lo que paso al escribir `verificar:avatar`.
   *
   * No engorda el CSS que se publica: la entrada de produccion es
   * `index.html` + `src/`, y Tailwind solo emite lo que alguna de las dos
   * referencia. Lo exclusivo del arnes se queda en el CSS del arnes.
   */
  content: ['./index.html', './src/**/*.{ts,tsx}', './verificacion/**/*.{ts,tsx,html}'],
}
