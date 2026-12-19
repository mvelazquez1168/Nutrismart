# Búsqueda de alimentos en la lista de intercambios (DIET-1)

## Contexto
El relevamiento de la búsqueda mostró que `buscarEquivalencia` (`apps/api/src/dietetico/intercambios.ts`) consulta un solo campo (`alimento`) de `equivalencia_intercambio`, que la tabla no tiene sinónimos (se pasa `'{}'::text[]`), que `subtipo` y `grupo_intercambio.nombre` no entran en la búsqueda, y que la regla de contención exige que lo guardado esté dentro de lo escrito y cubra al menos el 60 %. Por eso "galletas oreo" no encuentra "Oreo" (cubre 36 %) y, por similitud de trigramas, devuelve otra galleta; y "yogurt descremado" no encuentra "yogurt sin azúcar" (grupo lácteo descremado). Además, el camino que el profesional usa hoy (`/calcular`) empareja con el modelo de IA sobre el catálogo completo, y `/analizar-ia` usa la consulta SQL.

## Resultado esperado

1. **Sinónimos.** Que `equivalencia_intercambio` tenga una columna de sinónimos (arreglo de texto, vacío por defecto), con migración aditiva, igual en espíritu a la de `alimento_catalogo.sinonimos`. Que se siembren los sinónimos conocidos: "yogurt descremado" y "yogur descremado" para "yogurt sin azúcar", y "galletas oreo" y "galleta oreo" para "Oreo". Que el seed deje comentado que el mapeo de yogurt requiere validación de la nutricionista.
2. **Texto buscable.** Que la búsqueda considere, normalizados con minúsculas y sin tildes, el nombre del alimento, sus sinónimos, su subtipo y el nombre de su grupo, y que cada alimento siga siendo el resultado (nunca el subtipo ni el grupo).
3. **Regla de coincidencia por palabras.** Que un alimento coincida cuando todas las palabras significativas de su nombre (o de alguno de sus sinónimos) aparecen entre las palabras de lo escrito, tolerando plurales simples, sin el umbral de cobertura del 60 %. Que gane la coincidencia más específica (más palabras coincidentes), y que a igualdad se conserve la preferencia actual de la fila propia de la clínica sobre la global.
4. **Sin sustituciones silenciosas.** Que una coincidencia débil por similitud de texto no reemplace al alimento escrito por otro distinto. Si no hay coincidencia por palabras ni una similitud suficientemente alta para ser inequívoca, el alimento queda sin equivalencia, con el aviso que la interfaz ya muestra.
5. **Camino real verificado.** Que se reproduzcan los casos con el flujo que usa hoy el profesional (`/calcular`) y con la consulta SQL (`/analizar-ia`): "gallo pinto", "galletas oreo" y "yogurt descremado", más "galletas Recreo", "galletas Chicky", "leche agria descremada", "kéfir" y "leche 2% grasa". Que se reporte, antes y después, qué devuelve cada camino. Si `/calcular` no usa la lógica corregida y necesita un cambio más allá de la búsqueda, repórtalo en lugar de rediseñarlo.
6. **Pruebas de regresión.** Que existan tests con los casos anteriores, con las 252 filas buscadas por su propio nombre exacto (todas deben encontrarse), con un alimento inexistente (no devuelve nada) y con "galletas Recreo" (no debe devolver "galletas Tosh" ni "galletas Club").

## Restricciones
- No cambies el significado de los datos existentes ni borres filas del seed.
- La migración es aditiva y se aplica desde cero sin errores. Normaliza el archivo en disco a LF si hace falta para que `npm run migrate` no aborte por cambio de contenido.
- `tsc --noEmit`, los tests y `vite build` pasan.
- Para reproducir, levanta la base y la API locales si están paradas; no toques producción ni `.env`.
- Si encuentras una contradicción con lo descrito, una decisión irreversible o trabajo mucho mayor al supuesto, detente y repórtalo; en cualquier otro caso construye sin esperar confirmación.
- No hagas commit ni deploy.

## Reporte final
Qué se cambió, resultados antes y después por cada caso y por cada camino, archivos y migración creados, y qué no se pudo verificar.
