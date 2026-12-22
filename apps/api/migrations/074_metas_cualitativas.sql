-- 074_metas_cualitativas.sql
--
-- R59: lo que no se pesa pero se sigue — actitud, motivación, disciplina,
-- ejercicio y energía—, calificado por la nutricionista en cada consulta.
--
-- ## Tres tablas, no una
--
--   `meta_cualitativa`            el CATÁLOGO: qué se puede seguir
--   `meta_cualitativa_paciente`   la ASOCIACIÓN: qué se sigue de este paciente
--   `meta_cualitativa_nota`       la CALIFICACIÓN: cómo fue en esta consulta
--
-- Separarlas no es ceremonia. El catálogo es de la clínica y se edita una
-- vez; la asociación es del paciente y cambia cuando cambia su tratamiento;
-- la calificación es de la consulta y **no se puede tocar después**, porque
-- es lo que hace la serie. Metiéndolo todo en una tabla, cambiar el nombre de
-- una meta reescribiría el pasado.
--
-- ## El catálogo sigue el patrón de `grupo_intercambio` (048)
--
-- `clinica_id` anulable y dos índices únicos parciales: con `null` la fila es
-- global —la siembra que trae esta migración—, y con valor es de una clínica.
-- Así una clínica puede añadir las suyas sin tocar las de nadie, y las cinco
-- de fábrica están para todas sin copiarlas cinco mil veces.
--
-- ## Califica la nutricionista. El paciente NUNCA.
--
-- No hay columna para una autoevaluación y no la va a haber por accidente:
-- la tabla de calificaciones exige `profesional_id`. El paciente puede VER su
-- gráfica si la meta está marcada como visible, y eso es todo.

/* ------------------------------------------------------------------ */
/* Catálogo                                                            */
/* ------------------------------------------------------------------ */

create table if not exists meta_cualitativa (
  id          uuid        primary key default gen_random_uuid(),
  -- null = de fábrica, para todas las clínicas. Con valor = propia.
  clinica_id  uuid        references clinica(id),
  nombre      text        not null check (char_length(btrim(nombre)) between 1 and 80),
  -- Qué significa un 10, dicho para quien califica. Sin esto, dos
  -- profesionales de la misma clínica puntúan escalas distintas.
  descripcion text        check (descripcion is null or char_length(descripcion) <= 300),
  activo      boolean     not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index if not exists uq_meta_cualitativa_global
  on meta_cualitativa (lower(nombre)) where clinica_id is null;
create unique index if not exists uq_meta_cualitativa_clinica
  on meta_cualitativa (clinica_id, lower(nombre)) where clinica_id is not null;

/* ------------------------------------------------------------------ */
/* Qué se le sigue a cada paciente                                     */
/* ------------------------------------------------------------------ */

create table if not exists meta_cualitativa_paciente (
  id             uuid        primary key default gen_random_uuid(),
  clinica_id     uuid        not null references clinica(id),
  paciente_id    uuid        not null references paciente(id),
  meta_id        uuid        not null references meta_cualitativa(id),

  -- Los dos interruptores que pide el encargo, y son cosas distintas:
  --
  --   `calificar_en_consulta`  sale en la lista de lo que hay que puntuar hoy
  --   `visible_para_paciente`  el paciente ve su gráfica en «Hacia tu meta»
  --
  -- Separados a propósito: hay cosas que conviene seguir y no conviene
  -- enseñar. «Disciplina» con un 3 puesto por su nutricionista puede ser
  -- exactamente lo que no hay que mandarle al teléfono a alguien que está
  -- costándole, y esa decisión es clínica y es por paciente.
  calificar_en_consulta boolean not null default true,
  visible_para_paciente boolean not null default false,

  activo         boolean     not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  constraint uq_meta_cual_paciente unique (paciente_id, meta_id)
);

create index if not exists idx_meta_cual_paciente
  on meta_cualitativa_paciente (clinica_id, paciente_id)
  where activo = true;

/* ------------------------------------------------------------------ */
/* La calificación de una consulta                                     */
/* ------------------------------------------------------------------ */

create table if not exists meta_cualitativa_nota (
  id          uuid        primary key default gen_random_uuid(),
  clinica_id  uuid        not null references clinica(id),
  -- A qué meta del paciente. En cascada: si se deja de seguir una meta de un
  -- paciente, sus calificaciones dejan de tener a qué referirse.
  asignacion_id uuid      not null references meta_cualitativa_paciente(id) on delete cascade,
  consulta_id uuid        not null references consulta(id),
  -- QUIÉN calificó. Obligatorio, y es lo que hace imposible que una
  -- calificación venga del paciente: él no tiene fila en `profesional`.
  profesional_id uuid     not null references profesional(id),

  -- 1 a 10, como pide el encargo. Entero: medio punto en una escala
  -- subjetiva es precisión inventada.
  valor       smallint    not null check (valor between 1 and 10),
  nota        text        check (nota is null or char_length(nota) <= 500),

  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  -- Una calificación por meta y consulta. Corregirla el mismo día es
  -- corregir, no acumular dos opiniones de la misma consulta.
  constraint uq_meta_cual_nota unique (asignacion_id, consulta_id)
);

create index if not exists idx_meta_cual_nota_serie
  on meta_cualitativa_nota (asignacion_id, created_at);

/* ------------------------------------------------------------------ */
/* Siembra: las cinco de fábrica                                       */
/* ------------------------------------------------------------------ */

-- Globales (`clinica_id is null`): valen para todas las clínicas y cada una
-- puede desactivarlas o añadir las suyas sin tocar estas.
--
-- `on conflict do nothing` contra el índice único parcial, para que repetir
-- la migración no duplique.
insert into meta_cualitativa (clinica_id, nombre, descripcion) values
  (null, 'Actitud del paciente',
   'Cómo llega a la consulta y cómo recibe los cambios. 10 = abierto y participativo.'),
  (null, 'Motivación',
   'Cuánto empuje propio trae para sostener el plan. 10 = se mueve sin que haya que empujarlo.'),
  (null, 'Disciplina',
   'Qué tanto se ajusta a lo acordado entre consultas. 10 = cumple lo pactado casi siempre.'),
  (null, 'Frecuencia de ejercicio',
   'Qué tan seguido se mueve, según lo que reporta. 10 = la frecuencia que se le indicó, o más.'),
  (null, 'Nivel de energía',
   'Cómo dice que se siente de energía en el día a día. 10 = con energía para lo que hace.')
on conflict do nothing;

comment on table meta_cualitativa is
  'Catalogo de metas cualitativas (R59). clinica_id null = de fabrica, para todas.';
comment on table meta_cualitativa_nota is
  'Calificacion 1-10 de una meta cualitativa en una consulta. La pone el PROFESIONAL, nunca el paciente.';
