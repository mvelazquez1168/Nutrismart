# Calculadora: autoguardado, Cunningham, regla de 7700 y VET reajustado (CALC-1 a CALC-4), versión con relevamiento

Esta versión reemplaza a `prompt-calculadora-v2.md`.

## Contexto ya relevado
- Todo vive en `components/eval/PanelCalculadora.tsx` (UI y estado, cálculo en el cliente) y `lib/calculadoraNutricion.ts` (fórmulas puras).
- **Estado:** 25 `useState` locales (`:207-248`), los numéricos como cadenas. Al cerrar el panel se desmonta.
- **Qué se persiste hoy:** solo lo que `aplicar()` (`:576-609`) envía al guardar la conclusión: `conclusion_valoracion.datos_calculadora` (jsonb, migración 042), modelado a propósito como documento cerrado y por consulta. No existe ninguna tabla ni columna de estado de la calculadora por paciente.
- **Qué se pierde al salir:** peso usual, altura de rodilla, circunferencia de muñeca, braquial, abdominal y cadera, porcentaje de grasa, PAL/FA/FT/FE, peso a utilizar, PI a utilizar, IMC deseado, sodio recomendado y aportado, y edad y género editados a mano. Peso, talla, % grasa, cintura, cadera, brazo y masa libre de grasa se rehidratan desde la última medición antropométrica (`:296-330`, solo rellenan campos vacíos), no desde lo que el profesional escribió. El peso y PI a utilizar se vuelven a autorrellenar (`:465-470`) y pisan un valor elegido a mano.
- **Fórmulas:** `VET = GEB × (FA + FT + FE − 2)` (`calculadoraNutricion.ts:287-289`). Con Cunningham: `gerCunningham = 500 + 22 × MLG` y el total es `GER × 1.1 + GEE` (`:354`). El total que baja a la Sección B es `esCunningham ? getCunningham : vet` (`PanelCalculadora.tsx:437`).
- **Masa libre de grasa hoy:** manda lo escrito; si está vacía se deriva de peso y % de grasa y se muestra como lectura, sin rellenar la casilla (`:385-397`), con el comentario de que un número que aparece solo en una casilla editable no se distingue de uno medido.
- **Bloques:** la Sección A tiene el método de GEB y factores, "Peso a utilizar", "PI a utilizar", "IMC deseado" (`:742-773`), las lecturas derivadas con "Peso meta (IMC deseado)" (`:777-778`) y el resumen de requerimiento con el total (`:781-815`).

## Resultado esperado

### CALC-1: autoguardado por paciente
- Que el estado de la calculadora se guarde automáticamente en el backend, por paciente, sin botón: una tabla nueva (migración aditiva) con una fila por paciente y clínica, un jsonb con las entradas de la calculadora (incluidas las que hoy se pierden, el IMC deseado y los meses de CALC-3) y la fecha de actualización. No se toca la migración 042 ni el contrato de `aplicar()`.
- Que al abrir la calculadora el orden de prioridad sea: lo guardado por el profesional, luego la última medición antropométrica para los campos vacíos, luego los valores por defecto. Que un valor elegido a mano no sea pisado por el autorrelleno de peso a utilizar o PI a utilizar.
- Que haya debounce, que un fallo de red no pierda lo digitado, y que se vea un indicador discreto del estado (guardando, guardado, error). Que la tabla respete el aislamiento por clínica como el resto del sistema.

### CALC-2: Cunningham con masa libre de grasa
- Que con el método Cunningham no se pida el "Peso a utilizar" del bloque del método, porque Cunningham no lo usa. El "Peso actual" de la antropometría se mantiene, porque alimenta el IMC y la regla de 7700.
- Que la masa libre de grasa venga cargada automáticamente en su casilla con el valor calculado (peso × (1 − % grasa / 100)) o con la medida del expediente, y que el profesional pueda editarla. Para no perder la distinción que el código protege, la casilla debe indicar su origen ("calculada del peso y % de grasa", "medida del expediente" o "editada") y cambiar a "editada" cuando el profesional la modifique. El valor editado se respeta y se persiste (CALC-1). Si no hay datos suficientes, queda vacía y editable.

### CALC-3: bloque de regla de 7700
Que exista un bloque nuevo inmediatamente después de las lecturas derivadas (peso ajustado y peso meta), presentado como tabla de filas en este orden:

| # | Fila | Cómo se obtiene |
|---|------|-----------------|
| 1 | IMC | IMC actual del paciente (solo lectura) |
| 2 | Puntos a perder | IMC actual − IMC deseado |
| 3 | Peso meta | IMC deseado × talla² |
| 4 | Kg a perder | puntos a perder × talla² (equivale a peso actual − peso meta) |
| 5 | Kcal a restringir | kg a perder × 7700 (total del periodo) |
| 6 | Meses de restricción | lo digita el profesional (editable) |
| 7 | Kcal por mes | kcal a restringir ÷ meses de restricción |
| 8 | Kcal por día | kcal por mes ÷ 30 |
| 9 | VET reajustado | total − kcal por día (ver CALC-4) |

- Que cada fila tenga su propio color distintivo, tomado de los tokens de color existentes (si no hay suficientes tokens distintos, usa tonos de fondo suaves derivados de ellos), legible en tema claro y oscuro.
- Que los valores se muestren redondeados (kg con un decimal, kcal sin decimales) pero se calculen sin redondear los pasos intermedios.
- Que los meses y el resultado se persistan (CALC-1).
- Que el caso en que el IMC deseado no implique pérdida de peso (puntos a perder menor o igual a cero) y el caso de meses vacíos o menores a 1 no muestren valores negativos o confusos. Define el comportamiento, aplícalo y repórtalo.
- Caso de referencia para los tests unitarios, tomado de la tabla de la nutricionista: IMC actual 27,76979795, IMC deseado 24, talla² = 3, meses = 10. Resultado esperado: puntos a perder 3,769797951; kg a perder 11,30939385; kcal a restringir 87082,33266; kcal por mes 8708,233266; kcal por día 290,2744422. Compara con una tolerancia de 1e-6.

### CALC-4: VET reajustado
- Que en el resumen de requerimiento, junto al total, exista el campo "VET reajustado" = el total que hoy baja a la Sección B (`getCunningham` con Cunningham, `vet` con los demás métodos) − kcal por día de CALC-3.
- Que se calcule y actualice solo cuando el profesional cambie el método, los factores, los meses o el IMC deseado, y que mientras no haya meses digitados muestre el total sin ajuste.
- Que la fila 9 de la tabla de CALC-3 muestre el mismo valor, calculado en un único lugar y no duplicando la lógica.
- Que lo que baja a la Sección B y se guarda con `aplicar()` siga siendo el total sin ajustar, salvo que la nutricionista pida lo contrario; reporta esta decisión.

## Restricciones
- Los cálculos existentes (GEB, factores, VET, Cunningham, IMC deseado) no cambian de resultado. Cubre las fórmulas nuevas con tests unitarios.
- Cualquier cambio de esquema es aditivo, con migración.
- `tsc --noEmit`, los tests y `vite build` pasan. Verifica en tema claro y oscuro.
- Si encuentras una contradicción con lo descrito, una decisión irreversible o trabajo mucho mayor al supuesto, detente y repórtalo; en cualquier otro caso construye sin esperar confirmación.
- Trabaja en su propia rama. Sin commit en main ni deploy.

## Reporte final
Qué se construyó por cada CALC, decisiones tomadas en los casos límite, archivos y migraciones creados, y qué se verificó.
