-- 069_metricas_ejercicio_sueno.sql
--
-- R58 / ola 2: el paciente puede apuntar el ejercicio del dia y como
-- durmio.
--
-- ## Solo los valores del enum
--
-- Esta migracion no hace nada mas, y el motivo es de Postgres, no de
-- diseño: `ALTER TYPE ... ADD VALUE` deja el valor nuevo invisible para el
-- resto de la MISMA transaccion. El ejecutor envuelve cada migracion en la
-- suya, asi que cualquier CHECK que nombre 'ejercicio' o 'sueno' aqui
-- fallaria con «unsafe use of new value». Por eso las restricciones van en
-- la 070, que corre en otra transaccion.
--
-- ## Por que son metricas y no una tabla nueva
--
-- Porque son exactamente lo mismo que el peso o la glucosa: un numero que
-- el paciente apunta con una fecha. `registro_metrica` ya trae la serie
-- historica, el filtro por tipo, la deduplicacion y la pantalla del
-- profesional. Una tabla aparte obligaria a duplicar las cuatro cosas para
-- no ganar nada.
--
-- Aditiva: solo agrega valores al enum. No toca ninguna fila.

alter type tipo_metrica add value if not exists 'ejercicio';
alter type tipo_metrica add value if not exists 'sueno';
