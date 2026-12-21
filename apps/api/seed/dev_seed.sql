-- ============================================================
-- NutriSmart · Seed de DESARROLLO (no producción)
-- Asume base fresca + migraciones 001 y 002 aplicadas.
-- Una clínica, un profesional y tres pacientes (con motivo, diagnósticos
-- y alergias) que coinciden con los mockups de diseño.
--
-- ${DEV_KEYCLOAK_SUB} lo sustituye el comando de seed leyendo el .env.
-- Debe ser el 'sub' del usuario del realm "nutrismart" de Keycloak.
-- ============================================================

insert into clinica (id, nombre_comercial, nombre_fiscal, pais, subdominio)
values ('11111111-1111-1111-1111-111111111111','Clínica Nutrición Vida','Nutrición Vida S.A.','CR','vida')
on conflict do nothing;

-- keycloak_user_id debe coincidir con el 'sub' del usuario del realm "nutrismart".
insert into profesional (id, clinica_id, keycloak_user_id, nombre, correo, colegiatura, rol)
values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','${DEV_KEYCLOAK_SUB}','Dra. Ana Rodríguez','ana@vida.cr','CR-12345','admin_clinica')
on conflict do nothing;

-- Segundo profesional, con rol NUTRICIONISTA. Existe para que la
-- visibilidad de CLI-02 sea comprobable: Ana es administradora y ve toda
-- la clínica, así que con ella sola la regla no se puede distinguir de
-- no tener regla.
insert into profesional (id, clinica_id, keycloak_user_id, nombre, correo, colegiatura, rol)
values ('44444444-4444-4444-4444-444444444444','11111111-1111-1111-1111-111111111111','${DEV_KEYCLOAK_SUB_NUTRI}','Dr. Luis Peralta','luis@vida.cr','CR-67890','nutricionista')
on conflict do nothing;

-- Pacientes (ids fijos para poder enlazar diagnósticos y alergias)
insert into paciente (id, clinica_id, nutricionista_id, numero_expediente, nombre, documento_numero, fecha_nacimiento, sexo_biologico, estado_clinico, ultima_visita, motivo_consulta)
values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222',1,'María Fernández','1-1111-1111','1984-03-10','femenino','normal',  now() - interval '3 days','Bajar de peso'),
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222',2,'Juan Ramírez',  '2-2222-2222','1968-06-02','masculino','alerta',  now() - interval '20 days','Control de diabetes'),
 ('cccccccc-cccc-cccc-cccc-cccccccccccc','11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222',3,'Ana Castro',    '3-3333-3333','1991-11-20','femenino','critico', now() - interval '1 day','Control glucémico')
on conflict do nothing;

-- Reparto de pacientes entre los dos profesionales.
--
-- Va como UPDATE y no en el insert de arriba porque los pacientes usan
-- "on conflict do nothing": en una base ya sembrada, el insert no haría
-- nada y el reparto no llegaría a aplicarse nunca.
--
-- Resultado esperado:
--   Dra. Ana Rodríguez (admin_clinica) ve los 3 — por ser administradora
--   Dr. Luis Peralta   (nutricionista) ve 2      — solo los suyos
update paciente set nutricionista_id = '22222222-2222-2222-2222-222222222222'
where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

update paciente set nutricionista_id = '44444444-4444-4444-4444-444444444444'
where id in ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','cccccccc-cccc-cccc-cccc-cccccccccccc');

-- Diagnósticos activos.
-- Se borran antes de insertar, acotado por clinica_id: estas tablas no
-- tienen restricción única, así que su "on conflict do nothing" no evita
-- nada y correr el seed dos veces duplicaría las filas.
delete from paciente_diagnostico where clinica_id = '11111111-1111-1111-1111-111111111111';

insert into paciente_diagnostico (clinica_id, paciente_id, descripcion) values
 ('11111111-1111-1111-1111-111111111111','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Sobrepeso'),
 ('11111111-1111-1111-1111-111111111111','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','Diabetes tipo 2'),
 ('11111111-1111-1111-1111-111111111111','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','Hipertensión'),
 ('11111111-1111-1111-1111-111111111111','cccccccc-cccc-cccc-cccc-cccccccccccc','Diabetes tipo 2')
on conflict do nothing;

-- Alergias / intolerancias (permitir "Ninguna").
-- Mismo motivo que arriba: sin unique, el borrado acotado por tenant es
-- lo que hace el seed repetible.
delete from paciente_alergia where clinica_id = '11111111-1111-1111-1111-111111111111';

insert into paciente_alergia (clinica_id, paciente_id, descripcion) values
 ('11111111-1111-1111-1111-111111111111','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Ninguna'),
 ('11111111-1111-1111-1111-111111111111','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','Penicilina'),
 ('11111111-1111-1111-1111-111111111111','cccccccc-cccc-cccc-cccc-cccccccccccc','Lactosa')
on conflict do nothing;

-- ============================================================
-- CLÍNICA B — existe SOLO para probar el aislamiento entre inquilinos.
--
-- Con una sola clínica, "el profesional ve solo los suyos" no demuestra
-- nada: cualquier query, con filtro o sin él, devolvería lo mismo. Estos
-- pacientes son el control negativo — si aparecen en /api/pacientes con
-- el token de la clínica A, hay una fuga entre tenants.
--
-- Su profesional no tiene keycloak_user_id: nadie inicia sesión como B.
-- ============================================================

insert into clinica (id, nombre_comercial, nombre_fiscal, pais, subdominio)
values ('99999999-9999-9999-9999-999999999999','Clínica Control Nutricional','Control Nutricional S.A.','CR','control')
on conflict do nothing;

insert into profesional (id, clinica_id, keycloak_user_id, nombre, correo, rol)
values ('88888888-8888-8888-8888-888888888888','99999999-9999-9999-9999-999999999999',null,'Dr. Carlos Méndez','carlos@control.cr','nutricionista')
on conflict do nothing;

insert into paciente (id, clinica_id, nutricionista_id, numero_expediente, nombre, documento_numero, fecha_nacimiento, sexo_biologico, estado_clinico, ultima_visita, motivo_consulta)
values
 ('dddddddd-dddd-dddd-dddd-dddddddddddd','99999999-9999-9999-9999-999999999999','88888888-8888-8888-8888-888888888888',1,'NO DEBE APARECER — Pedro Solano','9-9999-9999','1979-01-15','masculino','critico', now() - interval '2 days','Paciente de otra clínica'),
 ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','99999999-9999-9999-9999-999999999999','88888888-8888-8888-8888-888888888888',2,'NO DEBE APARECER — Lucía Vargas','8-8888-8888','1995-07-30','femenino','alerta',  now() - interval '5 days','Paciente de otra clínica')
on conflict do nothing;

-- ============================================================
-- SNAPSHOTS CLÍNICOS (Rebanada 3)
--
-- Juan lleva dos controles con peso descendente, para que las flechas
-- de tendencia del timeline tengan datos reales desde el primer GET.
-- María tiene uno solo: su tendencia debe salir nula, que es el otro
-- caso que hay que poder ver.
--
-- Ambos van CERRADOS: el borrador se prueba creándolo desde la API, y
-- además el índice único parcial solo permite uno por paciente.
-- Los ids son fijos para que el seed siga siendo idempotente.
-- ============================================================

insert into clinical_snapshot (id, clinica_id, paciente_id, profesional_id, fecha, estado, cerrado_at)
values
 -- Juan · control inicial
 ('10000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','22222222-2222-2222-2222-222222222222',
  (now() - interval '60 days')::date,'cerrado', now() - interval '60 days'),
 -- Juan · control de seguimiento; su fecha coincide con paciente.ultima_visita
 ('10000000-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','22222222-2222-2222-2222-222222222222',
  (now() - interval '20 days')::date,'cerrado', now() - interval '20 days'),
 -- María · control único
 ('10000000-0000-0000-0000-000000000003','11111111-1111-1111-1111-111111111111','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','22222222-2222-2222-2222-222222222222',
  (now() - interval '3 days')::date,'cerrado', now() - interval '3 days')
on conflict (id) do nothing;

-- Métricas. La talla va en TODOS los snapshots: sin ella el IMC de ese
-- punto sería null, y aquí queremos que la serie de IMC sea continua.
--   Juan:  95 kg -> 91 kg con 1.75 m  =>  IMC 31.0 -> 29.7
--   María: 72 kg con 1.62 m           =>  IMC 27.4
insert into snapshot_metrica (clinica_id, snapshot_id, metrica_codigo, valor) values
 -- Juan, control inicial
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000001','peso',                95.0),
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000001','talla',             175.0),
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000001','cintura',           108.0),
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000001','glucosa_ayunas',    145.0),
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000001','presion_sistolica', 140.0),
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000001','presion_diastolica', 90.0),
 -- Juan, seguimiento: todo mejora
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000002','peso',                91.0),
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000002','talla',             175.0),
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000002','cintura',           104.0),
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000002','glucosa_ayunas',    132.0),
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000002','presion_sistolica', 135.0),
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000002','presion_diastolica', 85.0),
 -- María
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000003','peso',                72.0),
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000003','talla',             162.0),
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000003','cintura',            84.0),
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000003','glucosa_ayunas',     92.0)
on conflict (snapshot_id, metrica_codigo) do nothing;

insert into clinical_note (clinica_id, snapshot_id, profesional_id, texto) values
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222222',
  'Primera valoración. Glucemia elevada y perímetro abdominal de riesgo. Se acuerda plan hipocalórico con control de carbohidratos y caminata diaria de 30 minutos.'),
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000002','22222222-2222-2222-2222-222222222222',
  'Buena adherencia al plan. Pierde 4 kg y 4 cm de cintura. Glucemia en descenso pero aún alterada. Se mantiene el plan y se refuerza la actividad física.'),
 ('11111111-1111-1111-1111-111111111111','10000000-0000-0000-0000-000000000003','22222222-2222-2222-2222-222222222222',
  'Valoración inicial. Sin alteraciones metabólicas. Objetivo de pérdida de peso gradual.')
-- El unique de clinical_note es (snapshot_id, tipo), no (snapshot_id).
--
-- Lo cambio la migracion 043 al partir la nota en dos tipos, «clinica» y
-- «consulta»; estas tres son de consulta, que es el valor por defecto de la
-- columna. El seed se quedo con el destino antiguo, y Postgres no avisa de
-- que el objetivo del on conflict no exista hasta que se ejecuta: respondia
-- «there is no unique or exclusion constraint matching the ON CONFLICT
-- specification» y tumbaba el seed ENTERO, no solo este insert. Es decir,
-- `npm run seed` no funcionaba en una base desde cero.
on conflict (snapshot_id, tipo) do nothing;
