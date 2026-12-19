# Layout: laboratorios (LAB-1) y agregar paciente (PAC-1), versión con relevamiento

Esta versión reemplaza a `prompt-layout-lab-pac.md`.

## Contexto ya relevado
- Los dos pares de campos ya están en la misma rejilla responsiva: `LaboratorioModal.tsx:560` ("Fecha de la muestra" y "Laboratorio") y `PacienteModal.tsx:294` ("Fecha de nacimiento" y "Sexo biológico"), ambos con `grid grid-cols-1 gap-4 sm:grid-cols-2`.
- Las causas probables están en el par `Campo` + `CLASE_CONTROL` (`components/Campo.tsx:4-5`, `:22-44`):
  - **A.** El bloque de ayuda o error de `Campo` cambia la altura de la celda. En el paciente es asimétrico: la ayuda de la edad es condicional y la de "Sexo biológico" ocupa dos líneas en una columna estrecha.
  - **B.** `CLASE_CONTROL` no fija altura ni apariencia; `input[type=text]`, `input[type=date]` y `select` conservan alturas nativas distintas.
  - **C.** Las celdas de la rejilla no tienen `min-w-0`, y `input[type=date]` tiene un ancho mínimo intrínseco que desborda o se solapa en columnas estrechas.
- No se reprodujo el defecto: cuál de las tres causas lo produce depende del navegador y del ancho.

## Resultado esperado
1. Que en ambos formularios los dos campos queden alineados entre sí, con la misma altura de control, etiquetas alineadas arriba, sin traslape ni desborde, a anchos de 320, 375, 768, 1024 y 1280 píxeles.
2. Que la corrección esté en el componente compartido (`Campo` y `CLASE_CONTROL`) y atienda las tres causas: celdas con `min-w-0`, altura y apariencia uniformes en `input`, `date` y `select`, y una ayuda o error que no descuadre a la celda vecina.
3. Que la verificación sea con capturas antes y después de ambos modales a esos anchos, en Chromium y, si está disponible, WebKit y Firefox. Reporta si el defecto se reproduce y con cuál de las tres causas.
4. Que el cambio al componente compartido no empeore otros formularios: compara capturas de al menos tres más que usen `Campo`.

## Restricciones
- No cambies lógica, validaciones, nombres de campos ni orden de tabulación.
- Usa los tokens y clases que la app ya tiene; sin colores fijos.
- Verifica en tema claro y oscuro. `tsc --noEmit` y `vite build` pasan.
- Si encuentras una contradicción con lo descrito, una decisión irreversible o trabajo mucho mayor al supuesto, detente y repórtalo; en cualquier otro caso construye sin esperar confirmación.
- Trabaja en su propia rama. Sin commit en main ni deploy.

## Reporte final
Causa observada, archivos modificados, capturas comparadas y qué se verificó.
