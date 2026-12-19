-- 067_calculadora_estado.sql
--
-- CALC-1: lo que el profesional escribe en la calculadora deja de perderse
-- al cerrar el panel.
--
-- ## El problema
--
-- La calculadora vive entera en el estado de `PanelCalculadora.tsx` y al
-- cerrarse se desmonta. Lo unico que sobrevive es lo que `aplicar()` manda a
-- `conclusion_valoracion.datos_calculadora` (migracion 042), que es el
-- RESULTADO —meta calorica, macros, intercambios—, no las ENTRADAS.
--
-- Se perdian: peso usual, altura de rodilla, circunferencias de muñeca,
-- braquial, abdominal y cadera, porcentaje de grasa, PAL/FA/FT/FE, peso a
-- utilizar, PI a utilizar, IMC deseado y el sodio. Volver a una consulta
-- obligaba a teclearlo todo otra vez, y lo peor: el peso y el PI a utilizar
-- se autorrellenaban encima del valor que el profesional habia elegido a
-- mano.
--
-- ## Por que una tabla nueva y no mas columnas en la 042
--
-- Son dos cosas distintas y el encargo pide no tocar la 042:
--
--   `conclusion_valoracion.datos_calculadora`  el resultado APLICADO, por
--                                              CONSULTA, versionado con ella.
--                                              Mirando marzo se ve lo que se
--                                              prescribio en marzo.
--   `calculadora_estado`                       el borrador EN CURSO, por
--                                              PACIENTE. No es historia
--                                              clinica: es donde se quedo el
--                                              profesional la ultima vez.
--
-- Mezclarlas haria que guardar un borrador reescribiera una prescripcion ya
-- cerrada, que es exactamente lo que la 042 vino a evitar.
--
-- ## Por que un solo jsonb y no veinticinco columnas
--
-- Mismo criterio que la 042: es un documento cerrado que se lee y se escribe
-- entero, nunca se consulta por sus partes. Veinticinco columnas atarian el
-- esquema a una version del formulario, y cada campo nuevo de la calculadora
-- —que cambia a menudo— pediria su migracion.
--
-- El contenido NO se valida aqui a proposito. Es un borrador: un numero a
-- medio teclear es un estado legitimo, y un CHECK que lo rechazara haria que
-- el autoguardado fallara justo mientras se escribe.
--
-- Aditiva: solo CREATE ... IF NOT EXISTS. No toca ninguna tabla existente.

create table if not exists calculadora_estado (
  -- La clave es (paciente, clinica), como `configuracion_paciente` (026): un
  -- paciente tiene UN borrador de calculadora, no uno por consulta. Si hiciera
  -- falta uno por consulta seria otra tabla, no una fila mas en esta.
  paciente_id uuid        not null references paciente(id) on delete cascade,
  clinica_id  uuid        not null references clinica(id),

  -- Las entradas del formulario. Ver el comentario de arriba sobre por que va
  -- sin validar y por que no son columnas.
  datos       jsonb       not null default '{}'::jsonb,

  -- Quien lo dejo asi. Sirve para el indicador de «guardado» de la pantalla y
  -- para saber, al reabrir, si el borrador es de hace un rato o de hace meses.
  updated_at  timestamptz not null default now(),

  primary key (paciente_id, clinica_id)
);

comment on table calculadora_estado is
  'CALC-1: borrador de las entradas de la calculadora, por paciente y clinica. El resultado aplicado vive en conclusion_valoracion.datos_calculadora (042), que es otra cosa.';
comment on column calculadora_estado.datos is
  'Documento cerrado con las entradas del formulario. Sin validar: es un borrador y un numero a medio teclear es legitimo.';

-- El aislamiento por clinica es la regla del proyecto, y esta tabla no es la
-- excepcion: toda consulta la acota por clinica_id. El indice existe para que
-- un borrado de clinica no tenga que recorrer la tabla entera.
create index if not exists idx_calculadora_estado_clinica
  on calculadora_estado (clinica_id);

drop trigger if exists trg_calculadora_estado_updated on calculadora_estado;
create trigger trg_calculadora_estado_updated
  before update on calculadora_estado
  for each row execute function set_updated_at();
