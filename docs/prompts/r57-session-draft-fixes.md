# R57 — Sesión rota y pérdida de datos en consulta

## Contexto

El 5 de noviembre de 2026 se detectó un evento de sesión rota: el token de Keycloak era válido
pero `/api/me` fallaba ("sin profesional para este token", 3 veces en ~5 minutos). Durante ese
tiempo el profesional siguió llenando datos de una consulta y los guardados fueron rechazados
silenciosamente. Los datos se perdieron porque la UI no avisó nada.

Dos fixes para que no vuelva a ocurrir.

---

## Fix 1 — Banner de sesión rota (`apps/web-professional/src/`)

Relevar cómo se llama `/api/me` hoy (hook, contexto, dónde se maneja el error) antes de tocar nada.

Que exista detección de sesión rota: cuando la llamada a `/api/me` falla con 401, 403 o cualquier
respuesta que indique que el profesional no pudo resolverse, mostrar un banner fijo en la parte
superior de la pantalla (no un toast que desaparece) con el mensaje:

> "Tu sesión tiene un problema. Guardá una copia de tu trabajo y recargá la página."

El banner debe:
- Ser visible sobre cualquier contenido (z-index alto)
- Fondo amarillo/naranja de advertencia, texto oscuro
- Tener un botón "Recargar ahora" que haga `window.location.reload()`
- Permanecer hasta que el usuario recargue (no se puede cerrar)

No mostrar el banner por errores de red transitorios (solo si `/api/me` falla con respuesta del
servidor). Seguir el patrón de componentes existente en el proyecto.

---

## Fix 2 — Borrador local de valoración (`apps/web-professional/src/`)

Relevar los componentes del formulario de valoración (la consulta que se llena durante la atención
de un paciente) antes de tocar nada. Identificar cuál es el componente raíz del formulario y qué
secciones guarda (antrop, conclusión, etc.).

Que exista persistencia local de borrador:

1. **Guardado automático**: cada vez que el profesional modifica datos en el formulario de
   valoración, guardar el estado en `localStorage` con clave
   `nutrismart_draft_valoracion_{paciente_id}_{fecha}`. Frecuencia: como máximo cada 30 segundos
   (debounce), no en cada keystroke. Envolver en try/catch.

2. **Detección al cargar**: al abrir la valoración de un paciente, si existe un borrador en
   localStorage para ese paciente y esa fecha, mostrar un aviso discreto:
   > "Hay un borrador sin guardar del [fecha/hora]. ¿Restaurarlo?"
   Con dos botones: "Restaurar" y "Descartar". Si el profesional descarta, borrar la clave.

3. **Limpieza**: cuando el guardado al servidor se completa con éxito, borrar el borrador de
   localStorage para ese paciente/fecha.

4. **Límite**: no guardar en localStorage datos de laboratorio (archivos/PDFs) ni campos de más
   de 10 000 caracteres. Solo campos de texto, números y selects del formulario principal.

---

## No tocar

- El flujo de autenticación de Keycloak
- Los endpoints del API
- Otros formularios fuera de la valoración

**No crear** archivos `.md` ni README.
