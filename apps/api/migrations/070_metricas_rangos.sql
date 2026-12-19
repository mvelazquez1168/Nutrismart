-- 070_metricas_rangos.sql
--
-- R58 / ola 2: los limites de las dos metricas que agrego la 069.
--
-- Va aparte de la 069 porque `ALTER TYPE ... ADD VALUE` deja el valor nuevo
-- invisible para el resto de su propia transaccion: nombrar 'sueno' en un
-- CHECK alli falla con «unsafe use of new value». Esta migracion corre en
-- otra transaccion y ya los ve.
--
-- ## Dos metricas que se comportan distinto, a proposito
--
-- **Sueño** es UNA calificacion por dia. El paciente dice como durmio
-- anoche, del 1 al 10, y si vuelve a calificar el mismo dia esta
-- corrigiendose, no apuntando una segunda noche. Por eso la API lo ancla al
-- MEDIODIA del dia medido: asi dos envios del mismo dia caen en el mismo
-- instante y el indice `uq_metrica_dedup` los trata como la misma fila.
--
-- **Ejercicio** es una SESION. El valor son los minutos que duro, y un dia
-- puede tener dos: correr en la mañana y nadar en la tarde. Por eso NO se
-- ancla al mediodia — con la hora real, las dos sesiones son dos filas, se
-- pueden contar y sus minutos se pueden sumar. Anclarlas las haria chocar
-- en `uq_metrica_dedup` y la segunda se perderia.
--
-- Esa diferencia es la razon de que el rango de ejercicio llegue hasta
-- 1440: el tope no es «lo que alguien entrena al dia», es lo que cabe en un
-- dia. Un numero mayor es un error de dedo, no una proeza.
--
-- Aditiva: solo agrega restricciones. No toca ninguna fila existente, y las
-- dos metricas son nuevas, asi que no hay nada que pueda incumplirlas.

/* ------------------------------------------------------------------ */
/* Rangos                                                              */
/* ------------------------------------------------------------------ */

alter table registro_metrica
  drop constraint if exists chk_sueno_rango;
alter table registro_metrica
  add constraint chk_sueno_rango check (
    tipo <> 'sueno'
    or (valor is not null and valor >= 1 and valor <= 10)
  );

alter table registro_metrica
  drop constraint if exists chk_ejercicio_rango;
alter table registro_metrica
  add constraint chk_ejercicio_rango check (
    tipo <> 'ejercicio'
    or (valor is not null and valor > 0 and valor <= 1440)
  );

comment on constraint chk_sueno_rango on registro_metrica is
  'R58: la calidad del sueño es una escala de 1 a 10.';
comment on constraint chk_ejercicio_rango on registro_metrica is
  'R58: cada registro de ejercicio es una sesion y su valor son los minutos que duro. El tope es lo que cabe en un dia.';
