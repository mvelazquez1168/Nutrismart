# Laboratorios: agregar de una vez los analitos no reconocidos (LAB-2)

## Contexto ya relevado
- El alta de un estudio vive en `LaboratorioModal.tsx` (pasos "archivo" y "revision"). El estado está en `useState` del modal; no hay hook propio.
- Cuando se importa un CSV, el servidor devuelve `reconocidos[]` y `noReconocidos[]` con `{etiqueta, valor}`, ambos texto, sin unidad, rango, grupo ni código. El cliente guarda esa lista en `noReconocidos` (`:143`, `:264-265`) y la muestra en una caja "No reconocidos en el archivo" (`:540-558`) que solo da una instrucción y no tiene ninguna acción.
- Hoy el profesional, por cada analito faltante, lee la etiqueta en esa caja, pulsa "Agregar resultado no catalogado" (`:746-752`, handler `agregarLibre`, `:216-234`), teclea el nombre y vuelve a teclear el valor. La fila es "libre": `codigo: null`, `esLibre: true`, y se guarda con `nombre_libre` y `valor_texto` por el flujo normal de `guardar()` (`:354-408`).
- No existe endpoint para crear analitos en el catálogo, y lo que llega del archivo no alcanza para crear uno (faltan código, unidad, decimales, grupo y orden). Por eso esta tarea no crea analitos en el catálogo.

## Resultado esperado
1. Que la caja "No reconocidos en el archivo" tenga un botón "Agregar todos como no catalogados". Al pulsarlo, cada línea de la caja se convierte en una fila libre en el formulario, con el nombre igual a la etiqueta y el valor ya copiado (sin que el profesional lo vuelva a teclear), y unidad y rangos vacíos y editables.
2. Que las líneas ya agregadas salgan de la caja, de modo que pulsar el botón dos veces no duplique filas, y que el botón se deshabilite o desaparezca cuando no quedan líneas.
3. Que las filas agregadas se comporten exactamente como las filas libres que se agregan hoy a mano: editables, eliminables, con el mismo aviso de cambios sin guardar y guardadas por el mismo `guardar()`.
4. Que, si la vía del PDF también deja analitos sin reconocer, reciban el mismo tratamiento. Si el PDF no los produce, repórtalo.
5. Que el texto de ayuda de la caja se actualice para mencionar el botón. Texto en español de Latinoamérica.

## Restricciones
- Solo cambio de interfaz: sin endpoints ni migraciones nuevos y sin tocar el catálogo.
- No cambies cómo se guardan las filas libres (el valor sigue guardándose como texto).
- Verifica en tema claro y oscuro y en ancho móvil. `tsc --noEmit`, los tests y `vite build` pasan.
- Si encuentras una contradicción con lo descrito, una decisión irreversible o trabajo mucho mayor al supuesto, detente y repórtalo; en cualquier otro caso construye sin esperar confirmación.
- Trabaja en su propia rama. Sin commit en main ni deploy.

## Reporte final
Qué se cambió, cómo se evita la duplicación, qué ocurre con el PDF y qué se verificó.
