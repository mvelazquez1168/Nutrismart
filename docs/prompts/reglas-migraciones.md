# Reglas de migraciones para los trabajos en paralelo

La última migración existente al reservar estos números es `065_app_paciente_modulos.sql`. Varios trabajos corren en ramas distintas a la vez; para que no choquen, cada uno tiene sus números reservados de antemano, en el orden en que se integrarán.

## Números reservados

| Trabajo | Migración | Orden de integración |
|---|---|---|
| Búsqueda de intercambios (`prompt-busqueda-intercambios.md`) | `066_...` | 1 |
| Calculadora (`prompt-calculadora-v3.md`) | `067_...` | 2 |
| App del paciente, ola 1 (`prompt-app-paciente-ola1.md`) | `068_...` | 3 |
| App del paciente, ola 2 (`prompt-app-paciente-ola2.md`) | `069_...` y `070_...` si hacen falta dos (métricas y alimentos) | 4 |

Maquetación, laboratorios (LAB-2) y plan alimentario no agregan migraciones.

## Reglas
1. Usa únicamente el número reservado para tu trabajo, aunque en tu rama no existan aún las migraciones anteriores a la tuya. No renumeres nunca. Si tu número ya está ocupado por otro archivo, detente y repórtalo.
2. Usa una base de datos propia para esta rama (por ejemplo, una creada en el Postgres local con el nombre de la rama) y apunta a ella la variable de conexión que usa el proyecto durante tus pruebas. No uses la base de desarrollo compartida, para no dejar aplicada una migración que todavía no está integrada.
3. Escribe migraciones que se puedan repetir sin error: `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `ON CONFLICT DO NOTHING`. Sin borrar datos ni columnas existentes.
4. No edites una migración después de aplicarla, ni la tuya ni las existentes. Si hay un error, corrige con una migración nueva con otro número reservado, o repórtalo si no tienes otro.
5. Normaliza el archivo a LF para que el ejecutor no aborte por cambio de contenido.
6. Antes de dar el trabajo por terminado, aplica todas las migraciones desde cero sobre una base vacía y verifica que el esquema resultante funciona con tus pruebas.
7. En tu reporte final indica el nombre exacto del archivo de migración que creaste.
