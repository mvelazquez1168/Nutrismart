-- 071_avatar_peeps.sql
--
-- R58: el avatar del paciente pasa al estilo Open Peeps.
--
-- ## Una columna nueva, y las viejas intactas
--
-- Las siete columnas `avatar_*` de la 059 —personaje, piel, cabello_estilo,
-- cabello_color, ojos, expresion, lentes— NO se tocan. Lo que cada paciente
-- eligio con el avatar anterior sigue ahi, exactamente como lo dejo.
--
-- No es prudencia de mas: ese avatar se dibujaba con una geometria propia
-- (`perfil/CaraSVG.tsx`) y sus valores no se pueden traducir al estilo
-- nuevo. «Moño» de la 059 y `bun` de Open Peeps no son el mismo dibujo, y
-- convertir uno en otro seria decidir por el paciente que cara tiene. Si
-- manana se decide migrarlos, los datos estan; si se decide no hacerlo, no
-- se perdio nada.
--
-- ## Por que jsonb y no ocho columnas
--
-- El estilo expone ocho categorias hoy y podria exponer otra manana. Con
-- columnas, cada pieza nueva pide su migracion y su CHECK; con un documento,
-- el formulario crece y la base no se entera. Y es un documento cerrado: se
-- lee y se escribe entero desde una sola pantalla, nunca se consulta por sus
-- partes. Mismo criterio que `conclusion_valoracion.datos_calculadora` (042)
-- y `calculadora_estado.datos` (067).
--
-- El contenido NO se valida con un CHECK. La validacion vive en la API, que
-- compara contra las listas del estilo y puede explicar cual es el valor
-- malo; un CHECK solo sabria decir que la fila no entra, y ese error llega
-- al paciente como un 500.
--
-- ## NULL quiere decir algo
--
-- `NULL` = este paciente todavia no ha personalizado su avatar. No es lo
-- mismo que un documento vacio: con NULL, la aplicacion le dibuja el avatar
-- determinista que sale de su identificador (`avatarDeSemilla`), y en cuanto
-- toca «Guardar» la columna deja de ser NULL para siempre.
--
-- Esa distincion hace falta porque las columnas de la 059 son NOT NULL con
-- valor por defecto: cualquiera que haya tocado su fondo o su paleta «tiene
-- avatar» aunque nunca eligiera una cara. Con una columna que admite NULL,
-- «no ha elegido» vuelve a poder decirse.
--
-- Aditiva e idempotente: ADD COLUMN IF NOT EXISTS. No borra ni reescribe
-- nada.

alter table configuracion_paciente
  add column if not exists avatar_peeps jsonb;

comment on column configuracion_paciente.avatar_peeps is
  'R58: avatar Open Peeps personalizado por el paciente. NULL = no lo ha personalizado y se le dibuja el determinista de su identificador. Las columnas avatar_* de la 059 son del avatar anterior y se conservan.';
