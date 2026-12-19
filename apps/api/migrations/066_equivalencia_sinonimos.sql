-- 066_equivalencia_sinonimos.sql
--
-- DIET-1: la lista de intercambios gana sinonimos.
--
-- ## El problema
--
-- `equivalencia_intercambio` se busca por UN solo campo, `alimento`. La
-- funcion de busqueda recibe `'{}'::text[]` donde `alimento_catalogo` recibe
-- sus sinonimos, porque esta tabla no los tenia. Resultado:
--
--   «galletas oreo»     no encuentra «Oreo» -- y por parecido de letras
--                       devuelve «galletas Tosh», que es otra galleta.
--   «yogurt descremado» no encuentra nada. No existe esa fila: el alimento se
--                       llama «yogurt sin azucar» y vive en el grupo
--                       `lacteo_descremado`, con subtipo «descremados».
--
-- El segundo caso explica por que una columna de sinonimos hace falta aunque
-- la busqueda mire tambien el subtipo y el grupo: «descremado» es como la
-- gente llama al alimento, no como lo llama el documento.
--
-- ## Por que un arreglo y no una tabla
--
-- Mismo criterio que `alimento_catalogo.sinonimos` (026): son pocos por fila,
-- se leen siempre con el alimento y nunca por si solos. Una tabla aparte
-- obligaria a un join en cada busqueda para traer tres palabras.
--
-- Aditiva: ADD COLUMN IF NOT EXISTS y UPDATE sobre filas concretas. No borra
-- ni reescribe el seed de la 048.

alter table equivalencia_intercambio
  add column if not exists sinonimos text[] not null default '{}';

comment on column equivalencia_intercambio.sinonimos is
  'DIET-1: como llama la gente a este alimento. La busqueda los trata igual que al nombre.';

/* ------------------------------------------------------------------ */
/* El indice, ahora con los sinonimos dentro                           */
/* ------------------------------------------------------------------ */
--
-- `alimento_texto_busqueda(alimento, sinonimos)` es la MISMA funcion que ya
-- usa `alimento_catalogo`: concatena nombre y sinonimos, pasa a minusculas y
-- quita tildes. Hasta ahora esta tabla la llamaba con un arreglo vacio.
--
-- El indice viejo se deja caer y se rehace: un indice sobre una expresion
-- distinta no sirve para la nueva consulta, y mantener los dos costaria
-- escritura sin que nadie use el primero.

drop index if exists idx_equivalencia_busqueda;

create index if not exists idx_equivalencia_busqueda on equivalencia_intercambio
  using gin (alimento_texto_busqueda(alimento, sinonimos) gin_trgm_ops)
  where activo = true;

/* ------------------------------------------------------------------ */
/* Sinonimos conocidos                                                 */
/* ------------------------------------------------------------------ */
--
-- Solo los dos casos que el relevamiento documento con nombre y apellido. No
-- se inventan mas: un sinonimo equivocado en una lista de intercambios manda
-- un alimento al grupo de otro, y eso no se ve en pantalla -- sale un numero
-- plausible.
--
-- Se usa `array(select distinct unnest(...))` para que reaplicar la migracion
-- no acumule repetidos. Es idempotente aunque la tabla de control ya lo
-- garantice: una migracion que solo es correcta la primera vez es una trampa
-- para el dia que alguien la corra a mano.

/*
 * ⚠ PENDIENTE DE VALIDACION DE LA NUTRICIONISTA.
 *
 * «yogurt descremado» se mapea a «yogurt sin azucar», que esta en el grupo
 * `lacteo_descremado`. El razonamiento es que en el documento el unico yogurt
 * descremado ES el que no lleva azucar, y que un paciente que dice «yogurt
 * descremado» se refiere a ese.
 *
 * Pero no son lo mismo dicho con todas las letras: «descremado» habla de la
 * grasa y «sin azucar» del azucar, y existe en el mercado yogurt descremado
 * CON azucar -- que en el documento caeria en «yogurt regular azucarado»,
 * otro grupo y otros valores. Si la nutricionista decide que son distintos,
 * este sinonimo se quita con otra migracion y la busqueda vuelve a no
 * encontrarlo, que es el estado de hoy.
 */
update equivalencia_intercambio
   set sinonimos = array(select distinct unnest(sinonimos || array['yogurt descremado', 'yogur descremado']))
 where clinica_id is null
   and lower(alimento) = 'yogurt sin azúcar';

/*
 * «galletas oreo» y «galleta oreo» para «Oreo». Este no tiene duda: es la
 * misma galleta, y lo unico que sobra en lo que escribe el profesional es la
 * palabra generica que el documento pone como subtipo.
 */
update equivalencia_intercambio
   set sinonimos = array(select distinct unnest(sinonimos || array['galletas oreo', 'galleta oreo']))
 where clinica_id is null
   and lower(alimento) = 'oreo';
