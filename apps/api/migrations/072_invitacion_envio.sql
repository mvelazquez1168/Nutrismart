-- 072_invitacion_envio.sql
--
-- R59: por qué no llegó el correo de invitación queda escrito en la fila.
--
-- ## El caso que lo motiva
--
-- Se creó un paciente en producción, se pulsó «Invitar a la app» y el
-- correo nunca llegó. La invitación estaba en la base y `email_enviado`
-- en `false`, que es lo único que decía la fila: *no salió*. No decía
-- **por qué**, y sin eso no se puede distinguir entre «no hay correo
-- configurado», «Resend rechazó el remitente», «la dirección del paciente
-- no es válida» y «se cayó la red». Cada una se arregla en otro sitio.
--
-- Son tres columnas y no una tabla de intentos aparte: cada pulsación del
-- botón ya crea SU PROPIA fila —la anterior pasa a 'expirada' en la misma
-- transacción—, así que la fila ES el intento. Una tabla de bitácora
-- añadiría una segunda fuente de verdad para contar lo mismo.
--
-- ## Aditiva y sin tocar nada existente
--
-- Las tres son nullable y sin valor por defecto. `null` significa «esta
-- invitación es anterior a esta migración»: no se inventa un resultado
-- para las filas viejas, porque no se sabe cuál fue.
--
-- `email_enviado` NO se retira. Sigue siendo el booleano que ya consulta
-- el código, y `email_resultado` lo explica. Quitarlo obligaría a tocar
-- consultas que no van de esto.

alter table invitacion_paciente
  -- 'enviado' | 'sin_configurar' | 'fallo'. Texto y no un enum nuevo: los
  -- desenlaces del envío los define la capa de correo (`email/enviar.ts`),
  -- no el esquema, y un enum obligaría a una migración cada vez que ahí
  -- se distinga un caso más.
  add column email_resultado   text,
  -- El motivo, legible y SIN SECRETOS: el nombre y el mensaje del error
  -- del proveedor, nunca la clave ni la respuesta cruda.
  add column email_motivo      text,
  add column email_intentado_en timestamptz;

comment on column invitacion_paciente.email_resultado is
  'Desenlace del envio: enviado | sin_configurar | fallo. null = invitacion anterior a la 072.';
comment on column invitacion_paciente.email_motivo is
  'Por que no salio, legible y sin secretos. null cuando salio bien.';
comment on column invitacion_paciente.email_intentado_en is
  'Cuando se intento el envio. null = invitacion anterior a la 072.';
