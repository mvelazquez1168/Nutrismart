# Plan alimentario: precarga del ejemplo de menú (DIET-2) y ocultar fibra (RESUMEN-1), versión con relevamiento

Esta versión reemplaza a `prompt-plan-alimentario.md`.

## Contexto ya relevado
- **Consumo usual:** tabla `registro_dietetico` (migración 043), una fila por consulta y tipo, con un jsonb `filas`: una entrada por tiempo de comida (`desayuno`, `merienda_manana`, `almuerzo`, `merienda_tarde`, `cena`, `colacion_nocturna`) con `alimentos_consumidos` como texto libre. En consumo usual solo se analiza lo escrito entre paréntesis (`textoAAnalizar`, `routes/registroDietetico.ts:793`). El desglose por alimento y cantidad no se persiste. Interfaz: `TablaDietetica.tsx`.
- **Ejemplo de menú:** tabla `plan_comida` (migración 041), una fila por plan y tiempo de comida (`desayuno`, `merienda_am`, `almuerzo`, `merienda_pm`, `cena`, `colacion_nocturna`), con `ejemplo_menu` de hasta 1000 caracteres. Se edita en `PlanEditor.tsx` y se guarda con `PUT /api/planes/:planId/comidas`, que reemplaza el patrón entero.
- **Diferencias a resolver:** las claves de merienda no coinciden (`merienda_manana`/`merienda_tarde` frente a `merienda_am`/`merienda_pm`); el registro cuelga de la consulta y el plan no tiene vínculo con ella; el consumo usual mezcla relato clínico con alimentos marcados entre paréntesis; `ejemplo_menu` tiene tope de 1000 caracteres.
- **Fibra:** columna `evaluacion_dietetica.fibra_g`, declarada por el profesional. Solo se muestra y escribe en la sub-pestaña "Resumen y macros": `ResumenDietetico.tsx:20` y `:30`, estado y envío en `TabsDietetico.tsx:51`, `:93`, `:167`, `:172`. El PDF del plan y la app del paciente no muestran fibra.

## Resultado esperado

### DIET-2: precarga del ejemplo de menú
- Que al abrir el editor del plan, cada tiempo de comida cuyo `ejemplo_menu` esté vacío se precargue con lo registrado en el consumo usual más reciente del paciente para ese mismo tiempo de comida, con el mapeo `merienda_manana` a `merienda_am` y `merienda_tarde` a `merienda_pm`.
- Que lo precargado sea el texto de los alimentos: si el texto tiene alimentos entre paréntesis, se precargan esos; si no, se precarga el texto completo. Siempre recortado al tope de 1000 caracteres, sin cortar una palabra a la mitad.
- Que lo precargado viva en el editor y se guarde cuando el profesional guarde el plan; que sea totalmente editable, con una indicación visible de que viene del consumo usual.
- Que nunca se sobrescriba un `ejemplo_menu` que ya tenga contenido, ni se vuelva a precargar encima de lo que el profesional editó o vació a propósito dentro de la misma sesión de edición.
- Que no se llame a `/calcular` ni se cambie el modelo de datos; la precarga es de texto a texto. Si el paciente no tiene consumo usual, no pasa nada.
- Que los tests cubran el mapeo de claves, la extracción de paréntesis, el tope de longitud y que no se sobrescriba contenido existente.

### RESUMEN-1: ocultar fibra
- Que el campo "Fibra (g)" no se muestre en "Resumen y macros".
- Que la columna `fibra_g` y su cálculo se mantengan, y que un valor ya guardado no se borre: al estar oculto el campo, el envío del formulario no debe mandar `fibraG` (ni mandarlo como `null`), de modo que guardar el resumen conserve el valor existente.
- Que no cambie nada en el PDF ni en la app del paciente, que no muestran fibra.

## Restricciones
- No cambies el comportamiento del consumo usual ni del recordatorio de 24 horas, ni el campo `patron` del plan.
- Verifica en tema claro y oscuro. `tsc --noEmit`, los tests y `vite build` pasan.
- Si encuentras una contradicción con lo descrito, una decisión irreversible o trabajo mucho mayor al supuesto, detente y repórtalo; en cualquier otro caso construye sin esperar confirmación.
- Trabaja en su propia rama. Sin commit en main ni deploy.

## Reporte final
Qué se construyó, decisiones tomadas, archivos modificados y qué se verificó.
