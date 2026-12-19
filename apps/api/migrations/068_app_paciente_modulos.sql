-- 068_app_paciente_modulos.sql
--
-- R58 / ola 1: tres interruptores por paciente que decide el PROFESIONAL
-- y respeta la app del paciente.
--
-- ## El numero
--
-- Es el 068 y no el 065, que es con el que nacio este archivo. Los numeros
-- se reservaron de antemano para que varios trabajos en paralelo no
-- chocaran (`docs/prompts/reglas-migraciones.md`): 066 para la busqueda de
-- intercambios, 067 para la calculadora y 068 para esta ola. Las dos
-- primeras ya estan integradas; el 065 nunca llego a existir fuera de este
-- trabajo, asi que queda como hueco. El ejecutor los tolera: ordena por
-- nombre de archivo y aplica lo que encuentra, y `main` ya convive con otro
-- hueco en el 015.
--
-- ## Por que van en `configuracion_paciente` y no en una tabla nueva
--
-- Es el unico sitio del esquema donde ya vive una preferencia POR
-- PACIENTE que cambia lo que la app muestra: `modo_diario` (026) decide
-- si el diario de comidas pide una frase o alimento por alimento. La
-- clave primaria ya es (paciente_id, clinica_id), el upsert de
-- `/api/paciente/configuracion` ya existe y la app ya lee esa fila al
-- arrancar. Abrir una tabla paralela obligaria a una segunda consulta en
-- el mismo arranque para contestar la misma clase de pregunta.
--
-- ## Lo que SI cambia respecto a `modo_diario`
--
-- `modo_diario` lo elige el paciente; estos tres los elige el
-- profesional. La fila es la misma, pero los caminos de escritura no:
-- el PATCH del paciente (`/api/paciente/configuracion`) no toca estas
-- columnas, y el PUT del profesional
-- (`/api/pacientes/:id/app-paciente`) no toca `modo_diario` ni `fondo`.
-- Quien puede escribir que lo decide la API, no la tabla.
--
-- ## El default es `true`, y eso es el requisito
--
-- «Los existentes quedan activados». Con `not null default true` los
-- pacientes que ya tienen fila la reciben en true, y los que no tienen
-- fila caen en el mismo valor por el LEFT JOIN de la API. No hace falta
-- UPDATE de relleno: no hay fila que corregir.
--
-- Aditiva: solo ADD COLUMN IF NOT EXISTS. No borra ni reescribe nada.

alter table configuracion_paciente
  -- El panel de calorias y macros de «Que comi» (la barra de kcal y las
  -- tres barras de macros). Apagarlo no apaga el diario: se siguen
  -- apuntando comidas, pero sin la cuenta delante.
  add column if not exists mostrar_panel_macros boolean not null default true,

  -- La pestana «Que comi» entera. Con false desaparece de las pestanas
  -- de Mis registros; lo ya apuntado se conserva y el profesional lo
  -- sigue viendo en Monitoreo.
  add column if not exists mostrar_diario boolean not null default true,

  -- La tarjeta «Tu peso» de Inicio. Con false no se pinta, y con ella
  -- desaparece tambien el unico sitio desde el que el paciente puede
  -- apuntar su peso; por eso el control del profesional lo advierte.
  add column if not exists mostrar_peso_inicio boolean not null default true;

comment on column configuracion_paciente.mostrar_panel_macros is
  'R58: el profesional decide si el paciente ve el panel de calorias y macros en «Que comi». true = visible.';
comment on column configuracion_paciente.mostrar_diario is
  'R58: el profesional decide si el paciente ve la pestana «Que comi». false la oculta sin borrar lo apuntado.';
comment on column configuracion_paciente.mostrar_peso_inicio is
  'R58: el profesional decide si el paciente ve —y puede editar— la tarjeta «Tu peso» de Inicio.';
