-- 073_metas_cuantitativas.sql
--
-- R59: las metas medibles del paciente, en un modelo propio.
--
-- ## Por qué una tabla y no más columnas
--
-- Hoy las metas son COLUMNAS de `conclusion_valoracion`: `peso_objetivo`,
-- `fecha_objetivo_peso` (025) y `meta_agua_ml` (062). Añadir las cuatro metas
-- que faltan por esa vía serían ocho columnas más, y seguiría sin haber forma
-- de guardar el valor de partida, la dirección, el estado ni el histórico.
--
-- Con una tabla, una meta es una fila: se fija, se sigue, se logra o se
-- cierra, y queda. Añadir una métrica mañana es un valor más del enum, no
-- otra migración de columnas.
--
-- ## La meta de peso SE MUDA, y las columnas viejas NO se borran
--
-- Esto es lo delicado de esta migración, y conviene leerlo entero.
--
-- `conclusion_valoracion.peso_objetivo` existe desde la 025 y hay pacientes
-- con metas puestas. Se copian aquí (ver el bloque de traspaso, abajo) para
-- que no haya que volver a escribirlas, y **las columnas se quedan donde
-- están**: borrarlas rompería `routes/paciente-progreso.ts` y cualquier cosa
-- que todavía las lea, y la regla del proyecto es que nada se borra.
--
-- Lo que NO puede pasar es que queden DOS metas de peso que se contradigan.
-- Se resuelve en la API, no aquí: a partir de R59 **esta tabla manda**, y el
-- único camino de escritura —el PUT de conclusión— actualiza las dos cosas a
-- la vez. La columna pasa a ser un espejo de lectura para el código viejo.
--
-- ## Las metas se publican al finalizar la consulta
--
-- Por eso existe el estado `borrador`. Una meta escrita en una consulta a
-- medias no es una meta: es un borrador que la nutricionista puede cambiar
-- antes de cerrar. Al finalizar la consulta pasa a `activa` y entonces —y
-- solo entonces— la ve el paciente. Es el mismo criterio que ya sigue el
-- plan, que solo viaja desde consultas `finalizada`.

/* ------------------------------------------------------------------ */
/* Tipos                                                               */
/* ------------------------------------------------------------------ */

-- Las cinco métricas que se piden. `peso` primero porque es la que se muda.
--
-- Son las que tienen una fuente de datos REAL hoy: las cuatro primeras de
-- `medicion_antropometrica` (peso_kg, pct_grasa, masa_muscular_kg,
-- angulo_fase) y la quinta de `registro_metrica` con tipo 'sueno'. Una meta
-- sobre algo que nadie mide no se puede seguir, y entonces no es una meta.
do $$ begin
  create type meta_metrica as enum (
    'peso', 'grasa_pct', 'masa_muscular', 'angulo_fase', 'sueno_calidad'
  );
exception when duplicate_object then null; end $$;

-- Hacia dónde. No se deduce de comparar partida y objetivo: `mantener` es una
-- meta legítima y ahí los dos números son el mismo.
do $$ begin
  create type meta_direccion as enum ('bajar', 'subir', 'mantener');
exception when duplicate_object then null; end $$;

-- `borrador`  escrita en una consulta que aún no se ha finalizado
-- `activa`    publicada: la ve el paciente
-- `lograda`   se alcanzó
-- `cerrada`   se dejó de perseguir, o la sustituyó otra
do $$ begin
  create type meta_estado as enum ('borrador', 'activa', 'lograda', 'cerrada');
exception when duplicate_object then null; end $$;

/* ------------------------------------------------------------------ */
/* Metas                                                               */
/* ------------------------------------------------------------------ */

create table if not exists meta_paciente (
  id             uuid           primary key default gen_random_uuid(),
  clinica_id     uuid           not null references clinica(id),
  paciente_id    uuid           not null references paciente(id),
  -- Quién la fijó y en qué consulta. La consulta es anulable porque las
  -- metas traspasadas de la 025 pueden venir de una conclusión cuya consulta
  -- ya no se quiera tocar, y porque una meta puede fijarse fuera de consulta
  -- si mañana se decide así.
  profesional_id uuid           references profesional(id),
  consulta_id    uuid           references consulta(id),

  metrica        meta_metrica   not null,
  direccion      meta_direccion not null,

  -- El número al que se quiere llegar. Sin unidad en la tabla: la unidad la
  -- define la métrica y vive en el código, que es donde se formatea.
  valor_objetivo numeric(7,2)   not null check (valor_objetivo > 0),

  -- De dónde se partía cuando se fijó. Se GUARDA en vez de calcularse después
  -- porque el avance tiene que seguir significando lo mismo dentro de un año:
  -- recalculando la partida contra la medición más antigua disponible, borrar
  -- una medición vieja movería un avance ya comunicado al paciente.
  --
  -- Anulable: una meta fijada antes de la primera medición no tiene partida,
  -- y eso es «todavía no se puede calcular el avance», no un error.
  valor_partida  numeric(7,2)   check (valor_partida is null or valor_partida > 0),

  fecha_objetivo date,
  nota           text           check (nota is null or char_length(nota) <= 500),

  estado         meta_estado    not null default 'borrador',
  lograda_en     timestamptz,
  cerrada_en     timestamptz,

  created_at     timestamptz    not null default now(),
  updated_at     timestamptz    not null default now(),

  -- Las marcas de tiempo acompañan al estado, no van por libre.
  constraint meta_estado_coherente check (
    (estado = 'lograda' and lograda_en is not null)
    or (estado = 'cerrada' and cerrada_en is not null)
    or (estado in ('borrador', 'activa') and lograda_en is null and cerrada_en is null)
  )
);

-- UNA meta viva por métrica y paciente.
--
-- Es la garantía de «sin dejar dos metas de peso». Lo logrado y lo cerrado no
-- cuenta: ahí está el histórico, y hace falta poder tener diez metas de peso
-- cerradas y una activa.
create unique index if not exists uq_meta_viva
  on meta_paciente (paciente_id, metrica)
  where estado in ('borrador', 'activa');

create index if not exists idx_meta_paciente
  on meta_paciente (clinica_id, paciente_id, estado);

-- Para publicar al finalizar: «dame los borradores de ESTA consulta».
create index if not exists idx_meta_consulta
  on meta_paciente (consulta_id)
  where estado = 'borrador';

comment on table meta_paciente is
  'Metas medibles del paciente (R59). La fija la nutricionista; se publica al finalizar la consulta.';
comment on column meta_paciente.valor_partida is
  'De donde se partia al fijarla. Se guarda para que el avance no cambie si cambian las mediciones viejas.';

/* ------------------------------------------------------------------ */
/* Traspaso de la meta de peso que ya existia                          */
/* ------------------------------------------------------------------ */

-- Se copia la meta de peso de la ULTIMA consulta finalizada de cada paciente,
-- que es exactamente la que hoy lee la app del paciente
-- (`routes/paciente-progreso.ts`). Las de consultas anteriores no se traen:
-- son historia de la conclusión, no metas vivas, y traerlas crearía metas
-- cerradas que nadie fijó como tales.
--
-- `direccion` se deduce comparando con el peso de esa misma consulta. Es la
-- única vez que se deduce, y se puede: para las metas ya escritas no hay otra
-- fuente. Sin medición con la que comparar, 'bajar' —que es para lo que se
-- usa esta meta en la práctica— y queda dicho aquí.
--
-- `on conflict do nothing` sobre el índice único: si la migración se repite,
-- no duplica. Y si alguien ya creó una meta de peso a mano, la suya manda.
insert into meta_paciente (
  clinica_id, paciente_id, profesional_id, consulta_id,
  metrica, direccion, valor_objetivo, valor_partida, fecha_objetivo, estado
)
select
  ultima.clinica_id,
  ultima.paciente_id,
  ultima.profesional_id,
  ultima.consulta_id,
  'peso'::meta_metrica,
  case
    when ultima.peso_actual is null then 'bajar'::meta_direccion
    when ultima.peso_objetivo < ultima.peso_actual then 'bajar'::meta_direccion
    when ultima.peso_objetivo > ultima.peso_actual then 'subir'::meta_direccion
    else 'mantener'::meta_direccion
  end,
  ultima.peso_objetivo,
  ultima.peso_actual,
  ultima.fecha_objetivo_peso,
  -- Ya estaban publicadas: la app del paciente las viene leyendo.
  'activa'::meta_estado
from (
  select distinct on (con.paciente_id)
         con.clinica_id,
         con.paciente_id,
         con.profesional_id,
         con.id as consulta_id,
         cv.peso_objetivo,
         cv.fecha_objetivo_peso,
         (select ma.peso_kg
            from medicion_antropometrica ma
           where ma.paciente_id = con.paciente_id
             and ma.clinica_id = con.clinica_id
             and ma.peso_kg is not null
             and ma.fecha_medicion <= con.fecha_consulta
           order by ma.fecha_medicion desc
           limit 1) as peso_actual
    from conclusion_valoracion cv
    join consulta con on con.id = cv.consulta_id
   where cv.peso_objetivo is not null
     and con.estado = 'finalizada'
   order by con.paciente_id, con.numero_consulta desc
) ultima
on conflict do nothing;
