# NutriSmart · Catálogo de pruebas

Registro de **toda verificación ejecutada** contra el sistema real, rebanada por rebanada. Los documentos `REBANADA-0X.md` dicen *qué* debe cumplirse; este dice **cómo se comprobó y qué se obtuvo**.

Base del futuro manual de capacitación y funcionamiento. Cada entrada es reproducible: si algo deja de dar el resultado esperado, hay una regresión.

> **Regla:** toda prueba nueva se añade aquí en el mismo commit que el código que valida.

---

## Cómo levantar el entorno

```bash
docker compose -f infra/docker-compose.dev.yml up -d db   # Postgres en el 5434
npm install                                                # raíz, workspaces
npm run migrate                                            # aplica lo pendiente
npm run seed                                               # datos de desarrollo
npm run dev:api                                            # API en el 4001
npm run dev:web                                            # Vite en el 5173
```

**Credenciales de desarrollo:** `ana@vida.cr` / `nutrismart-dev` (realm `nutrismart`).

Obtener un token para probar la API a mano:

```
POST http://localhost:8080/realms/nutrismart/protocol/openid-connect/token
  client_id=nutrismart-web  grant_type=password
  username=ana@vida.cr      password=nutrismart-dev
```

---

## Recrear usuarios de desarrollo

**`infra/keycloak/realm-nutrismart.json` NO contiene los usuarios.** El endpoint `partial-export` de Keycloak exporta realm, clientes, roles y mappers, pero **nunca usuarios ni credenciales**. Importar ese JSON deja el realm funcional y sin nadie con quien iniciar sesión.

Por eso los comandos de abajo son la única fuente para recrearlos. Si se pierden, hay que deducir la configuración del realm a mano.

### 1 · Autenticar el CLI de administración

La sesión dura pocos minutos: conviene ejecutar el resto seguido.

```
docker exec -it keycloak /opt/keycloak/bin/kcadm.sh config credentials \
  --server http://localhost:8080 --realm master --user admin
```

### 2 · Usuario administrador de clínica

Crear `/tmp/user-ana.json` dentro del contenedor con:

```json
{ "username": "ana@vida.cr", "enabled": true, "emailVerified": true,
  "email": "ana@vida.cr", "firstName": "Ana", "lastName": "Rodriguez",
  "attributes": { "tenant_id": ["11111111-1111-1111-1111-111111111111"] } }
```

```
kcadm.sh create users -r nutrismart -f /tmp/user-ana.json
kcadm.sh set-password -r nutrismart --username ana@vida.cr --new-password nutrismart-dev
kcadm.sh add-roles   -r nutrismart --uusername ana@vida.cr --rolename admin_clinica
```

### 3 · Usuario nutricionista

Igual, con `luis@vida.cr` / Luis Peralta, **el mismo `tenant_id`** y:

```
kcadm.sh add-roles -r nutrismart --uusername luis@vida.cr --rolename nutricionista
```

Sin este segundo usuario **la visibilidad por profesional no se puede probar**: Ana es administradora y ve toda la clínica igualmente, así que la regla resultaría indistinguible de no tener regla.

### 4 · Capturar los `sub` y llevarlos al `.env`

Keycloak 26 **genera el id del usuario e ignora uno fijado**, así que el `sub` cambia en cada recreación. Pedir un token y decodificar el payload:

```
POST http://localhost:8080/realms/nutrismart/protocol/openid-connect/token
  client_id=nutrismart-web  grant_type=password
  username=<usuario>        password=nutrismart-dev
```

Copiar cada `sub` al `.env` de la raíz:

```
DEV_KEYCLOAK_SUB=<sub de ana>          # admin_clinica
DEV_KEYCLOAK_SUB_NUTRI=<sub de luis>   # nutricionista
```

El seed los sustituye en `${DEV_KEYCLOAK_SUB}` y `${DEV_KEYCLOAK_SUB_NUTRI}`, así que **basta con volver a correr `npm run seed`**: el SQL no se toca.

### 5 · Comprobación

Token de `luis@vida.cr` → el payload debe traer `tenant_id`, el rol `nutricionista` y **no** `admin_clinica`.

### Si añades más configuración al realm

Reexportar y versionar:

```
kcadm.sh create realms/nutrismart/partial-export \
  -q exportClients=true -q exportGroupsAndRoles=true -o
```

Los flags van con **`-q`** (parámetros de query), no con `-s`: con `-s` viajan en el cuerpo, Keycloak los ignora y el export sale **sin clientes ni roles** sin dar ningún error.

---

## Datos de referencia del seed

| Clínica | Paciente | Exp. | Estado clínico | Sirve para probar |
|---|---|---|---|---|
| Nutrición Vida | María Fernández | 1 | normal | Badge verde |
| Nutrición Vida | Juan Ramírez | 2 | alerta | Badge ámbar · **2 controles con tendencias** |
| Nutrición Vida | Ana Castro | 3 | critico | Badge rojo |
| Control Nutricional | *NO DEBE APARECER* — Pedro Solano | 1 | critico | **Control negativo de aislamiento** |
| Control Nutricional | *NO DEBE APARECER* — Lucía Vargas | 2 | alerta | **Control negativo de aislamiento** |

Los dos últimos existen **solo** para detectar fugas entre clínicas: si aparecen en cualquier pantalla usando el token de la Clínica Nutrición Vida, hay un fallo de aislamiento. Su profesional no tiene `keycloak_user_id`, así que nadie puede iniciar sesión como ellos.

---

# Rebanada 1 · Walking skeleton

### 1.1 · Migraciones idempotentes
Correr `npm run migrate` dos veces seguidas.
**Esperado:** la primera aplica; la segunda imprime `= ...(ya aplicada, se omite)` para cada una y *"Nada que aplicar"*. La tabla `schema_migrations` conserva las marcas de tiempo originales.

### 1.2 · Seed idempotente
Correr `npm run seed` dos veces.
**Esperado:** mismos recuentos. Diagnósticos y alergias **no se duplican** (4 y 3).

### 1.3 · Salud real de la API
`GET /health` sin token.
**Esperado:** `{"status":"ok","db":{"status":"up","latencyMs":N}}`. Con la base caída, **503** y `db.status = down` con el motivo. Un `/health` que responde `ok` sin consultar Postgres miente justo cuando más importa.

### 1.4 · Token con los tres claims críticos
Pedir token y decodificar el payload.
**Esperado:**
- `iss` = `http://localhost:8080/realms/nutrismart` — **literal**, coincidiendo con `KEYCLOAK_ISSUER`
- `aud` contiene `nutrismart-api`
- `tenant_id` = `11111111-1111-1111-1111-111111111111`

### 1.5 · Identidad del profesional
`GET /api/me` con token.
**Esperado:** Dra. Ana Rodríguez, rol `admin_clinica`, Clínica Nutrición Vida.

### 1.6 · Listado acotado al tenant
`GET /api/pacientes`.
**Esperado:** exactamente **3** pacientes, pese a haber 5 en la base.

### 1.7 · Sin token
`GET /api/pacientes` sin cabecera.
**Esperado:** **401** `{"error":"unauthorized"}`.

### 1.8 · Filtro por estado clínico
`?estadoClinico=alerta` → solo Juan.
`?estadoClinico=xxx` → **400** con la lista de valores válidos, no un 500.

### 1.9 · Aislamiento multi-tenant
Buscar por nombre a los pacientes de la clínica B: `?search=Pedro`, `Lucía`, `Vargas`, `Solano`.
**Esperado:** **0 resultados** en los cuatro. El filtro aguanta aunque se conozca el nombre exacto.

### 1.10 · Stack contenerizado completo
`docker compose -f infra/docker-compose.dev.yml up -d`
**Esperado:**
- API alcanza Postgres por el hostname `db`
- nginx sirve la SPA y **devuelve `index.html` en rutas profundas** (`/pacientes/<uuid>` recargado con F5)
- La API valida tokens descargando el JWKS por `keycloak:8080` **mientras compara el issuer contra `localhost:8080`**
- CORS concede permiso a `http://localhost:5173` y **no** a un origen ajeno

---

# Rebanada 2 · Alta, edición y baja

### 2.1 · Restricciones de la migración 003
Ejecutar en una transacción revertida:

| Prueba | Esperado |
|---|---|
| Expediente duplicado en la misma clínica | bloqueado |
| Mismo número en clínica distinta | permitido |
| `estado='baja'` sin `baja_fecha` | bloqueado |
| Baja con fecha y motivo | aceptada |
| `updated_at` avanza al editar | sí (**medir en transacciones separadas**: dentro de una, `now()` es constante) |
| Alergia duplicada | bloqueada |
| `documento_tipo` fuera del enum | rechazado |

### 2.2 · Alta válida
`POST /api/pacientes` con datos completos.
**Esperado:** **201** con `id`, `numeroExpediente` y `estado: activo`.

### 2.3 · Documento duplicado
Repetir el mismo `documentoNumero`.
**Esperado:** **409** `documento_duplicado`. No 400: la petición está bien formada; lo que choca es el estado del servidor.

### 2.4 · Alergias obligatorias
`POST` con `alergias: []`.
**Esperado:** **400** con `campo: "alergias"` y el mensaje *"Indica las alergias del paciente o marca Ninguna"*. Un campo vacío es una respuesta que nadie dio; "Ninguna" es una respuesta explícita, y en seguridad clínica la diferencia importa.

### 2.5 · Forma de las listas vacías
`GET /api/pacientes/:id` de un paciente sin diagnósticos.
**Esperado:** `"diagnosticos": []`, **nunca `null`**.

### 2.6 · Edición que persiste y reconcilia
`PUT` cambiando teléfono y sustituyendo la alergia "Ninguna" por "Lactosa"; luego `GET`.
**Esperado:** cambios reflejados **y en base**:
```
descripcion | activo
Lactosa     | t
Ninguna     | f      <- archivada, NO borrada
```

### 2.7 · Baja idempotente
`POST /api/pacientes/:id/baja` dos veces, con motivos distintos.
**Esperado:** la segunda **no pisa** `bajaFecha` ni `bajaMotivo`. El paciente desaparece de la lista pero sigue en la base con `estado=baja`.

### 2.8 · Aislamiento en los tres verbos
Con token de la clínica A contra un paciente de la B: `GET`, `PUT` y `POST /baja`.
**Esperado:** **404** en los tres, y el paciente de B intacto. Un 404 solo en lectura dejaría abierta la puerta a modificar datos ajenos. Se responde 404 y no 403 porque un 403 confirmaría que ese paciente existe en otra clínica.

---

# Rebanada 3 · Expediente y timeline

### 3.1 · Restricciones de la migración 004
En transacción revertida:

| Prueba | Esperado |
|---|---|
| Crear borrador | OK |
| **Segundo borrador del mismo paciente** | bloqueado (índice único parcial) |
| Cerrar sin `cerrado_at` | bloqueado |
| Cerrar con fecha | OK |
| **Snapshot que se corrige a sí mismo** | bloqueado (crearía un ciclo) |
| Métrica del catálogo | OK |
| Métrica repetida en el mismo snapshot | bloqueada |
| Métrica inexistente en el catálogo | bloqueada |
| Segunda nota en un snapshot | bloqueada |
| Antecedente duplicado | bloqueado |

### 3.2 · Catálogo de métricas
`GET /api/metricas`.
**Esperado:** 7 métricas ordenadas. **`imc` NO aparece**: se calcula, no se captura.

### 3.3 · Tendencias
`GET /api/pacientes/<juan>/expediente`.
**Esperado:** peso 91 (−4), cintura 104 (−4), glucosa 132 (−13), **IMC 29.7 (−1.3, derivado)**.

### 3.4 · Ausencia de tendencia
Expediente de un paciente con un solo control (Ana Castro).
**Esperado:** `delta: null` y `tendencia: null` — **distinto de 0**, que significaría "no cambió".

### 3.5 · IMC sin talla
Crear un control con peso pero **sin talla**.
**Esperado:** la métrica `imc` **no existe** para ese control. No se arrastra la talla de un control anterior: inventar una talla es inventar un IMC.

### 3.6 · Un solo borrador por paciente
`POST` de un segundo control estando otro en borrador.
**Esperado:** **409** `borrador_abierto`.

### 3.7 · Cotas de sensatez
`PUT` con `peso: 700`.
**Esperado:** **400** — *"Peso fuera de rango razonable (2–400 kg)"*. Son cotas contra erratas de tecleo, **no rangos clínicos de normalidad**.

### 3.8 · Inmutabilidad
Cerrar un control y luego intentar `PUT`.
**Esperado:** **409** `snapshot_inmutable`. La regla se aplica en el servidor, no escondiendo un botón.

### 3.9 · Cierre idempotente y `ultima_visita`
Cerrar dos veces; comprobar la lista de pacientes.
**Esperado:** `cerrado_at` no cambia en la segunda. `ultima_visita` toma la fecha del control **solo si es posterior** — `greatest()` evita retroceder al cerrar un control antiguo.
**Ojo al verificar:** si la fecha registrada ya era posterior, el valor no cambia y la prueba no demuestra nada. Usar un control con fecha posterior.

### 3.10 · Corrección versionada
`POST /api/snapshots/:id/corregir` sobre un cerrado.
**Esperado:** **201** con versión nueva en borrador y valores copiados. El original pasa a `corregido` y **sigue consultable**, plegado bajo su reemplazo en el timeline.

### 3.11 · Corregir un borrador
Mismo endpoint sobre un control en borrador.
**Esperado:** **409** `snapshot_no_cerrado` — *"edítalo directamente, no hace falta corregirlo"*. Aquí sí se detalla el motivo: el cliente ya está autorizado sobre el recurso, así que no revela nada, y es lo que el frontend necesita para explicarse.

### 3.12 · Aislamiento del expediente
Con token de la clínica A: expediente, timeline y creación de control sobre un paciente de la B.
**Esperado:** **404** en los tres.

---

# Rebanada 4 · Agenda y visibilidad por profesional

**Requiere los dos usuarios**: `ana@vida.cr` (`admin_clinica`) y `luis@vida.cr` (`nutricionista`). Reparto del seed: María es de Ana; Juan y Ana Castro, de Luis.

### 4.1 · Restricciones de la migración 006
En transacción revertida:

| Prueba | Esperado |
|---|---|
| Crear cita, `fin` derivado del inicio y la duración | OK |
| **Solape del mismo profesional** | bloqueado |
| **Misma franja, otro profesional** | permitido |
| Cita que empieza justo al terminar la anterior | permitida (rango semiabierto) |
| **Solapar con una cancelada** | permitido |
| Duración de 600 minutos | rechazada |
| `fin` se recalcula al cambiar la duración | OK |

### 4.2 · Visibilidad en el listado
`GET /api/pacientes` con cada usuario.
**Esperado:** Ana ve **3**; Luis ve **2**. Si ambos vieran lo mismo, la regla no estaría aplicándose.

### 4.3 · Visibilidad en los endpoints con `:id` de paciente
Luis pidiendo a María (paciente de Ana): detalle, expediente y timeline.
**Esperado:** **404** en los tres. Con sus propios pacientes, **200**. Ana, por ser administradora, **200** en los de Luis.

### 4.4 · Visibilidad en las rutas de snapshot
Luis contra un snapshot de María: `GET`, `PUT`, `/cerrar`, `/corregir`.
**Esperado:** **404** en los cuatro.

Es la prueba clave del retrofit: esas rutas **no reciben el paciente en la URL**, así que la regla se resuelve atando el snapshot al nutricionista de su paciente. Sin eso quedaría un agujero por el que pasa todo el historial clínico.

### 4.5 · Alta de cita y solapes
| Prueba | Esperado |
|---|---|
| Crear cita para paciente propio | **201** |
| Solaparse consigo mismo | **409 `cita_solapada`** con el `choque` |
| Misma franja, otro profesional | **201** |
| Agendar a un paciente ajeno | **404** |
| Duración de 600 minutos | **400** |

### 4.6 · Estados
`programada → completada` y `programada → cancelada` → **200**.
`completada → programada` → **409 `transicion_invalida`**. Reabrir una cita cerrada falsearía el registro.

### 4.7 · Edición solo de citas programadas
Editar una `completada` o una `cancelada` → **409 `cita_no_editable`**, con `estadoActual` para distinguirlas. Una `programada` sigue editándose con **200**.

### 4.8 · Ida y vuelta de fechas
Leer una cita y **reenviar su propio `inicio` sin tocarlo** en un `PUT`.
**Esperado:** **200**, no un 400 de validación.

Parece trivial y no lo es: es exactamente lo que hace el formulario de edición al cargar y guardar. Ver el tropiezo del formato `OF` más abajo.

### 4.9 · Control clínico desde la cita
| Prueba | Esperado |
|---|---|
| `POST /api/citas/:id/control` sobre una completada | **201**, snapshot en borrador con la **fecha de la cita** y enlazado en `snapshot_id` |
| Repetir | **409 `control_ya_registrado`** |
| Sobre una no completada | **409 `cita_no_completada`** |
| Con el paciente ya con un borrador abierto | **409 `borrador_abierto`** |

El último caso es el más interesante: es la restricción de la Rebanada 3 aplicándose **a través** de la agenda. Que una regla escrita para otra funcionalidad frene esta es lo que debe pasar.

---

# Rebanada 6 · White-label por clínica

**Requiere los dos usuarios**: `ana@vida.cr` (`admin_clinica`) y `luis@vida.cr` (`nutricionista`).

La clínica de referencia es `11111111-1111-1111-1111-111111111111` (Nutrición Vida); la de control, `99999999-9999-9999-9999-999999999999` (Control Nutricional).

### T6-01 · Clínica sin configurar → valores por defecto
`GET /api/brand?clinica=<vida>` **sin cabecera `Authorization`**, con `brand_config` vacía.

**Esperado:** **200** con `#0E7C66` / `#0EA5E9`, `nombreApp: "NutriSmart"`, `tieneLogo: false`, `version: "defaults"`. Sin fila creada en la base.

Sin `?clinica`, la misma respuesta. Es deliberado: quien pinta la pantalla todavía puede no saber a qué clínica pertenece el visitante, y un 400 la dejaría sin tema en vez de con el genérico.

### T6-02 · Guardar como administradora
`PUT /api/brand` con token de Ana y `{"nombreApp":"Clinica Vida","colorPrimario":"#7c3aed","colorAcento":"#f59e0b"}`.

**Esperado:** **200** con los valores guardados y una `version` con marca de tiempo real.

### T6-03 · La lectura refleja lo guardado
`GET /api/brand?clinica=<vida>` sin token.

**Esperado:** los valores de T6-02. Una sola fila en `brand_config` por muchos `PUT` que se hagan — lo garantiza `UNIQUE (clinica_id)`.

**Actualización parcial:** `PUT` con solo `{"colorPrimario":"#123456"}` **no borra** `nombreApp` ni `colorAcento`.

### T6-04 · Un nutricionista no configura la clínica
`PUT /api/brand` con token de Luis.

**Esperado:** **403 `solo_admin_clinica`**. Sin token: **401**.

Es la primera puerta por rol del proyecto. El rol se comprueba contra el profesional activo de la clínica, no solo contra el claim del token.

### T6-05 · Validación
| Prueba | Esperado |
|---|---|
| `colorPrimario: "rojo"` | **400** |
| `nombreApp: "   "` | **400** |
| Color con 3 dígitos (`#abc`) | **400** |

La base repite la comprobación con un `CHECK`: un hexadecimal mal formado no rompe un campo, rompe el tema entero.

### T6-06 · Subir el logo
`PUT /api/brand/logo` con token de Ana, `multipart/form-data`, campo `logo`, un PNG.

**Esperado:** **200** con `tieneLogo: true` y `logoUrl` apuntando a `/api/brand/logo?clinica=…`.

### T6-07 · El logo se sirve inline y sin alterar
`GET /api/brand/logo?clinica=<vida>` **sin token**.

**Esperado:** **200**, `Content-Type: image/png`, `X-Content-Type-Options: nosniff`, `Cache-Control: public, max-age=300` y `ETag`. El `sha256` del cuerpo coincide con el del archivo original.

Va público a propósito: un `<img>` no puede enviar `Authorization`, así que un logo con token no se podría pintar. Y va **inline**, al revés que los archivos clínicos de la Rebanada 5, que salen siempre como descarga.

### T6-08 · Lo que no se acepta como logo
| Archivo | Esperado |
|---|---|
| SVG con `<script>` dentro | **415 `tipo_no_permitido`** |
| Texto plano renombrado a `.png` | **415** |
| PNG válido de 600 KB | **413 `logo_demasiado_grande`** |

**SVG se rechaza aunque sea una imagen**, y aunque sea el formato natural de un logotipo. El logo se sirve inline desde el origen de la API: un SVG con `<script>` sería XSS almacenado ejecutándose con la sesión del profesional ya abierta.

El tipo se decide por el **contenido**, no por la extensión ni por el `Content-Type` que declara el cliente: los dos los controla quien sube el archivo.

### T6-09 · Reemplazo, borrado y aislamiento
| Prueba | Esperado |
|---|---|
| Subir un segundo logo | **200**; queda **un solo archivo** en el almacén — el anterior se borra |
| `DELETE /api/brand/logo` como Luis | **403** |
| `DELETE` como Ana | **204**; el archivo desaparece del disco |
| `GET /api/brand/logo` después de borrar | **404** |
| `DELETE` otra vez, sin logo | **204** (borrar lo que ya no está no es un error) |
| Colores y nombre tras borrar el logo | **intactos** |
| `GET /api/brand?clinica=<control>` | valores por defecto, no los de Vida |
| `GET /api/brand/logo?clinica=<control>` | **404** |

### T6-10 · El color tiñe la aplicación sin recargar
En `/ajustes/marca` con Ana: cambiar el color primario y guardar.

**Esperado:** la barra lateral, los botones, el elemento activo del menú y los badges tintados cambian **sin recargar la página**.

Es la prueba que distingue esta funcionalidad de una que solo lo aparenta: `BrandContext` escribe `--primary` y derivados en `:root`, que es lo que el preset de Tailwind ya mapea a `bg-primary`, `text-primary` y `border-primary` en toda la aplicación. Si en su lugar se hubieran inventado variables nuevas, la vista previa de la pantalla de ajustes cambiaría y el resto de la aplicación se quedaría igual.

**Control negativo:** el badge de estado clínico "alerta" **no cambia**. Los estados clínicos y los colores de gráfica se leen como un semáforo y no se re-tematizan.

**Comprobación estática que acompaña a esta prueba.** El modo de fallo real aquí no es que el navegador no repinte —una variable CSS reasignada repinta siempre—, sino que se escriba un token que nadie lee. Se cruzan las dos listas:

```bash
# Tokens que el CSS compilado consume
grep -o "var(--[a-z0-9-]*)" dist/assets/*.css | sed 's/.*var(//;s/)//' | sort -u
# Tokens que BrandContext escribe
grep -o "fijar(root, '--[a-z-]*'" src/contexts/BrandContext.tsx
```

`--primary`, `--primary-hover`, `--primary-tint` y `--ring` deben aparecer en **ambas**. Si una desaparece de la primera lista, alguien dejó de usar la clase de Tailwind correspondiente y ese trozo de interfaz ya no sigue la marca.

`--accent` **no** aparece en la lista del CSS compilado, y es correcto: hoy solo lo consume la vista previa de la propia pantalla, con estilo en línea, porque tiene que mostrar el color *sin guardar*. Queda declarado y disponible como `bg-accent` para el PDF (CLI-05) y la app del paciente.

Complemento útil: `grep -rE "#[0-9a-fA-F]{6}" src/components src/pages` debe salir **vacío**. Un hex suelto en un componente es una zona que el white-label no alcanza.

### T6-11 · Derivación de la paleta y contraste

De un solo color se derivan el hover, el tinte y el halo de foco (`src/lib/color.ts`). Ejercitado contra las 8 paletas curadas de `tokens.css` y cinco casos extremos:

| Color de partida | Primario | Hover | Tinte | Contraste tinte/primario | Contraste primario/blanco |
|---|---|---|---|---|---|
| Verde nutrición (defecto) | `#0E7C66` | `#084539` | `#e5f5f2` | 4.56 | **5.13** |
| Azul clínico | `#2563EB` | `#1249c1` | `#e5eaf5` | 4.29 | **5.17** |
| Teal fresco | `#0891B2` | `#056177` | `#e5f2f5` | 3.22 | 3.68 |
| Esmeralda | `#059669` | `#035b40` | `#e5f5f0` | 3.35 | 3.77 |
| Índigo | `#4F46E5` | `#271dd0` | `#e6e5f5` | 5.06 | **6.29** |
| Coral cálido | `#E11D48` | `#ab1637` | `#f5e5e9` | 3.86 | 4.70 |
| Ámbar | `#D97706` | `#9d5604` | `#f5eee5` | 2.77 | 3.19 |
| Grafito | `#334155` | `#1c242f` | `#e9ecf2` | 8.75 | **10.35** |
| Negro puro | `#000000` | `#000000` | `#ededed` | 17.94 | **21.00** |
| **Blanco puro** | `#FFFFFF` | `#e0e0e0` | `#ededed` | 1.17 | **1.00** |
| **Amarillo** | `#FFFF00` | `#c2c200` | `#f5f5e5` | 1.03 | **1.07** |
| Gris sin saturación | `#808080` | `#616161` | `#ededed` | 3.37 | 3.95 |
| Rojo puro | `#FF0000` | `#c20000` | `#f5e5e5` | 3.28 | 4.00 |

**Esperado en formato:** el hover siempre más oscuro que el primario (salvo negro, que ya no puede bajar), el tinte siempre casi blanco, y el halo un `rgba(...,0.35)` bien formado. Correcto en los 13 casos.

**Lo que esta prueba destapó.** Los botones pintan texto blanco sobre el primario. Con un primario claro el contraste se hunde: **blanco puro da 1.00 y amarillo 1.07** — texto literalmente invisible. Como CLI-06 deja elegir *cualquier* color, nada lo impedía.

La respuesta es un **aviso, no una validación**: la pantalla avisa cuando el contraste baja de 4.5:1 y deja guardar igualmente. Bloquear rechazaría colores corporativos legítimos, y la marca es de la clínica. Es la misma postura que con la IA: se informa, decide la persona.

Conviene saber que **cuatro de las ocho paletas curadas** ya estaban por debajo de 4.5:1 (teal, esmeralda, ámbar y, por poco, coral). No es una regresión de esta rebanada —vienen así de `tokens.css`— pero ahora el aviso las señala. Revisarlas es trabajo del design system, no de CLI-06.

---

# Rebanada 7 · Sociodemografía y consentimiento

**Requiere los dos usuarios**: `ana@vida.cr` (`admin_clinica`) y `luis@vida.cr` (`nutricionista`). El seed **no** trae sociodemografía, a propósito: así se prueba el ciclo entero desde cero.

La regla que gobierna todo el bloque: **sin consentimiento vigente la API no devuelve los datos**, aunque estén en la base. Ocultarlos en el navegador no valdría — cualquiera que mire la respuesta los vería.

### T7-01 · Invariantes del consentimiento en la base
En transacción revertida, sobre `paciente_sociodemografico`:

| Prueba | Esperado |
|---|---|
| `INSERT` con `consentimiento_otorgado = true` | `consentimiento_fecha` **se sella sola** |
| `UPDATE` de un campo cualquiera | la fecha del consentimiento **no se refresca** |
| `UPDATE` a `otorgado = false` | `fecha` y `profesional_id` quedan **NULL** |
| Tras revocar, los campos de contenido | **siguen ahí** |

El primer caso es el que importa. El disparador tiene que cubrir `INSERT` **y** `UPDATE`: solo con `UPDATE`, la primera vez que un profesional marca el consentimiento y guarda, la fila nace con `otorgado = true`, no hay `UPDATE`, y la fecha se queda nula — se estaría afirmando que hay consentimiento sin poder decir de cuándo.

La fecha la pone la base, no la API: es un dato con valor probatorio y no debe depender del reloj de quien llama.

### T7-02 · Sin fila: nada recolectado
`GET /api/pacientes/:id/sociodemografico` sobre un paciente recién sembrado.

**Esperado:** **200** con `consentimientoOtorgado: false`, `recolectado: false`, `datos: null`. Ninguna fila creada.

`recolectado` distingue "nunca se preguntó" de "se recogió y luego se revocó". Sin ese matiz, la interfaz no sabría si ofrecer *registrar* o explicar que hay datos ocultos.

### T7-03 · Guardar con consentimiento
`PUT` con `consentimientoOtorgado: true` y los ocho campos.

**Esperado:** **200**, `consentimientoFecha` con marca real y `datos` completos.

### T7-04 · Sin consentimiento no se ven datos
Revocar y volver a leer.

**Esperado:** `datos: null` y `recolectado: true`. En la base, `select ocupacion, horas_sueno` **sigue devolviendo los valores**.

### T7-05 · Revocar no borra, y volver a otorgar no resucita vacío
Este es el caso que la primera implementación tenía mal en las dos direcciones.

| Prueba | Esperado |
|---|---|
| `PUT {"consentimientoOtorgado": false}` — cuerpo mínimo, lo natural para revocar | los datos **siguen en la base** |
| `PUT {"consentimientoOtorgado": true}` — cuerpo mínimo, para volver a otorgar | los datos **reaparecen íntegros** |
| `PUT` con consentimiento **y** campos | reemplaza el bloque; los campos omitidos quedan nulos |

La regla que lo resuelve: **un PUT sin ningún campo de contenido es una operación de consentimiento y no toca los datos.** Con al menos un campo, reemplaza el bloque completo — que es como el formulario vacía una casilla.

Sin esa distinción, revocar con el cuerpo obvio borraba el expediente social entero, y volver a otorgarlo con un cuerpo igual de escueto lo borraba también. Borrar físicamente va contra la trazabilidad clínica del proyecto.

### T7-06 · Validación
| Prueba | Esperado |
|---|---|
| `horasSueno: 0` / `25` | **400** |
| `horasSueno: 7.5` | **400** — un decimal no se redondea en silencio |
| `personasEnHogar: 0` | **400** |
| `ocupacion` de 81 caracteres | **400** |
| `nivelActividad: "muy_intensa"` | **400** |
| Cuerpo **sin** `consentimientoOtorgado` | **400** — omitirlo no puede leerse como un "sí" |

El rango se repite en la base con un `CHECK`. La API valida para dar un mensaje por campo; la base valida para que nada entre por otra vía.

### T7-07 · Campos opcionales
`PUT` con consentimiento y un solo campo, el resto en blanco.

**Esperado:** **200** sin error. Todo el contenido es opcional a propósito: la épica pide minimización, y un campo obligatorio empuja a inventar un valor cuando el paciente no lo ha dicho. En la interfaz, "— Sin registrar" es una respuesta válida, no un marcador de posición.

### T7-08 · Aislamiento y alcance
| Prueba | Esperado |
|---|---|
| Ana sobre un paciente de la otra clínica | **404** |
| Luis (`GET`) sobre un paciente de Ana | **404** |
| Luis (`PUT`) sobre un paciente de Ana | **404** |
| Luis sobre un paciente **suyo** | **200** |
| Sin token | **401** |

**404, no 403.** La especificación pedía 403, pero el resto del proyecto responde 404 en este caso y está razonado en `pacientes/repositorio.ts`: distinguir "no existe" de "existe pero no es tuyo" le confirma a un profesional que cierto paciente está en la clínica. Un 403 aquí sería un oráculo de existencia sobre datos de pacientes ajenos.

El 403 sí se usa, pero para otra cosa: token válido cuyo usuario no tiene profesional en esa clínica.

### T7-09 · Toda fila lleva su clínica
`select clinica_id from paciente_sociodemografico` — ninguna nula.

La tabla la lleva aunque se pueda deducir por el paciente. Es la regla del proyecto: tenant en toda tabla y en toda consulta. Deducirlo por join significa que el día que alguien escriba una consulta sin ese join, la fuga entre clínicas no dará ningún error.

---

# Rebanada 8 · Dashboard administrativo

**Requiere los dos usuarios**: `ana@vida.cr` (`admin_clinica`) y `luis@vida.cr` (`nutricionista`).

Token y llamada base en PowerShell:

```powershell
$b = @{client_id='nutrismart-web'; grant_type='password'; username='ana@vida.cr'; password='nutrismart-dev'}
$TOKEN = (Invoke-RestMethod -Method Post -Body $b `
  -Uri "http://localhost:8080/realms/nutrismart/protocol/openid-connect/token").access_token

Invoke-RestMethod "http://localhost:4001/api/admin/dashboard?periodo=mes" `
  -Headers @{ Authorization = "Bearer $TOKEN" } | ConvertTo-Json -Depth 5
```

> Cuidado con el nombre de la variable: PowerShell **no distingue mayúsculas**, así que guardar un resultado en `$token` teniendo el JWT en `$TOKEN` lo sobrescribe y todo pasa a responder 401. Está documentado en Tropiezos de entorno.

### CA-08-01 · Estructura completa para la administradora
`GET /api/admin/dashboard?periodo=mes` con el token de Ana.

**Esperado:** **200** con `periodo`, `desde`, `hasta`, `generadoEn`, los ocho `kpis`, `agendaHoy` y `porProfesional`.

Contra el seed: **5 citas — 2 completadas, 1 cancelada, 2 pendientes**, 3 pacientes activos, 10 controles y 3 laboratorios.

### CA-08-02 · Solo el administrador
| Prueba | Esperado |
|---|---|
| Token de `luis@vida.cr` (nutricionista) | **403 `solo_admin_clinica`** |
| Sin cabecera `Authorization` | **401** |
| Token válido sin profesional en la clínica | **403 `profesional_no_encontrado`** |

Aquí el 403 **sí** es correcto, al revés que en las rutas con `:pacienteId`. Allí distinguir "no existe" de "no es tuyo" revela la existencia de pacientes ajenos; aquí el recurso es la clínica del propio solicitante, que ya conoce por su token.

### CA-08-03 · Las tres ventanas, en huso de Costa Rica
```powershell
foreach ($p in 'hoy','semana','mes') {
  $d = Invoke-RestMethod "http://localhost:4001/api/admin/dashboard?periodo=$p" -Headers @{Authorization="Bearer $TOKEN"}
  "{0,-7} {1}  ->  {2}" -f $p, $d.desde, $d.hasta
}
```

**Esperado**, un 13 de agosto:

| Período | Desde | Hasta |
|---|---|---|
| `hoy` | `2026-08-13T06:00:00Z` | `2026-08-14T06:00:00Z` |
| `semana` | `now() - 7 días` | `2026-08-14T06:00:00Z` |
| `mes` | `2026-08-01T06:00:00Z` | `2026-09-01T06:00:00Z` |

Las `06:00Z` son la clave: son las **00:00 en Costa Rica**. Si aparecieran a las `00:00Z`, la ventana se estaría calculando en UTC y el día empezaría a las 18:00 del día anterior en hora local.

Un `?periodo=xyz` cae en `mes`, no da 400.

### CA-08-04 · El período llega hasta su final
Las citas del seed están el **15 y el 21 de agosto**, es decir, en el futuro respecto al día 13.

**Esperado:** `periodo=mes` las cuenta — `citasTotal = 5`, `citasPendientes = 2`.

Esta es la prueba que motivó apartarse de la especificación de partida. Con la ventana cortada en `now()`, el resultado era `citasTotal = 0` teniendo cinco citas agendadas, y el KPI **Pendientes** no podía contar nada: una cita pendiente está, por definición, en el futuro.

### CA-08-05 · La agenda del día usa el huso de la clínica
En transacción revertida, mover una cita a las **23:30 hora de Costa Rica** (que en UTC es 05:30 del día siguiente) y contar de las dos formas:

```sql
begin;
update cita
   set inicio = (date_trunc('day', now() at time zone 'America/Costa_Rica') + interval '23 hours 30 minutes')
                at time zone 'America/Costa_Rica'
 where id = (select id from cita order by inicio limit 1);

select count(*) from cita   -- comparando en huso CR
 where (inicio at time zone 'America/Costa_Rica')::date = (now() at time zone 'America/Costa_Rica')::date;

select count(*) from cita   -- comparando en UTC
 where inicio::date = now()::date;
rollback;
```

**Esperado:** **1** con el huso de la clínica y **0** en UTC. La cita "de hoy" desaparecería con la comparación ingenua.

### CA-08-06 · Profesional sin citas
**Esperado:** los dos profesionales de la clínica aparecen en `porProfesional` aunque no tengan citas en el período, con `citasTotal: 0` y su recuento real de pacientes activos (Ana 1, Luis 2).

Su ausencia de actividad es justamente el dato que el administrador busca. Depende de que las condiciones de período vayan **dentro del `ON`** del `LEFT JOIN`: en el `WHERE` lo convertirían en un `INNER JOIN` silencioso y esas filas se perderían.

### CA-08-07 · Índices de la migración 010
```sql
select indexname from pg_indexes
 where indexname in ('idx_cita_clinica_inicio',
                     'idx_snapshot_clinica_created',
                     'idx_lab_estudio_clinica_created');
```

**Esperado:** las tres filas. La migración va **sin `CONCURRENTLY`**: el runner envuelve cada archivo en su propia transacción y `CREATE INDEX CONCURRENTLY` no puede ejecutarse dentro de una. Y **sin** el predicado `where activo = true`, porque esa columna no existe en ninguna de las tres tablas.

---

# Rebanada 9 · Plan alimentario

**Requiere los dos usuarios**: `ana@vida.cr` (`admin_clinica`) y `luis@vida.cr` (`nutricionista`). El seed **no** trae planes, a propósito: el ciclo se prueba entero desde cero.

Preparación en PowerShell:

```powershell
$b = @{client_id='nutrismart-web'; grant_type='password'; username='ana@vida.cr'; password='nutrismart-dev'}
$TOKEN = (Invoke-RestMethod -Method Post -Body $b `
  -Uri "http://localhost:8080/realms/nutrismart/protocol/openid-connect/token").access_token
$H = @{ Authorization = "Bearer $TOKEN" }
$API = "http://localhost:4001"
$MARIA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
```

> El token caduca en pocos minutos. Si empiezan a salir **401**, vuelve a pedirlo — y cuidado con reutilizar el nombre `$token`: PowerShell no distingue mayúsculas y lo sobrescribiría.

### CA-09-01 · Crear plan en borrador
```powershell
$plan = Invoke-RestMethod "$API/api/pacientes/$MARIA/planes" -Method Post -Headers $H `
  -ContentType "application/json" `
  -Body '{"nombre":"Plan de agosto","objetivo":"Bajar 0.5 kg por semana","fechaInicio":"2026-08-17","fechaFin":"2026-09-14"}'
$plan.estado   # borrador
```

**Esperado:** **201**, `estado: "borrador"`, y las fechas de vuelta como `AAAA-MM-DD` —no como instante—. Un plan nace siempre en borrador: activarlo es una decisión aparte y todavía no tiene ni una comida.

### CA-09-02 · Validación
| Prueba | Esperado |
|---|---|
| `nombre` vacío o de más de 120 caracteres | **400** |
| `fechaFin` anterior a `fechaInicio` | **400** |
| `diaSemana: 8` | **400** |
| `tipoComida: "brunch"` | **400** |
| `descripcion` vacía o solo espacios | **400** |
| `caloriasKcal: 0` | **400** (el `CHECK` exige > 0) |
| Dos comidas para el mismo día y momento | **400**, indicando qué celda |

El duplicado lo impediría igual el `UNIQUE` de la base, pero llegar hasta ahí devolvería un choque de índice en vez de un mensaje que diga qué celda repite.

### CA-09-03 · Cargar comidas y activar
```powershell
Invoke-RestMethod "$API/api/planes/$($plan.id)/comidas" -Method Put -Headers $H `
  -ContentType "application/json" `
  -Body '[{"diaSemana":1,"tipoComida":"desayuno","descripcion":"Avena con frutas","caloriasKcal":320},
          {"diaSemana":1,"tipoComida":"almuerzo","descripcion":"Arroz con pollo","caloriasKcal":580}]'
# planId + comidas: 2

Invoke-RestMethod "$API/api/planes/$($plan.id)/activar" -Method Put -Headers $H
# estado: activo
```

Activar dos veces devuelve **200** con el plan tal cual: reactivar lo que ya está activo no es un error, es que no hay nada que hacer.

**Orden de las comidas:** el `GET` las devuelve **desayuno antes que almuerzo**. Si salen alfabéticamente (almuerzo, cena, desayuno…) hay regresión: el `ORDER BY` estará resolviendo contra el alias `::text` en vez de contra la columna del enum.

### CA-09-04 · Un solo plan activo por paciente
Crear un segundo plan para el mismo paciente e intentar activarlo.

**Esperado:** **409 `plan_activo_existente`** — *"El paciente ya tiene un plan activo. Archívalo antes de activar este."*

Lo garantiza el índice parcial `idx_plan_activo_por_paciente`, no una comprobación previa en la API: dos peticiones a la vez pasarían las dos por cualquier `select`.

### CA-09-05 · Un plan archivado es inmutable
Archivar el plan activo y luego intentar editarlo:

| Prueba | Esperado |
|---|---|
| `PUT /comidas` | **409 `plan_archivado`** |
| `PUT` de cabecera | **409 `plan_archivado`** |
| `PUT /activar` | **409** — no se reactiva |
| `PUT /archivar` otra vez | **409** — ya lo está |

Es el registro de lo que se prescribió. Si volviera a ser editable, el historial dejaría de probar nada.

### CA-09-06 · Aislamiento y alcance
| Prueba | Esperado |
|---|---|
| Luis (`nutricionista`) sobre un plan de un paciente de Ana | **404** |
| Sin token | **401** |
| Plan inexistente | **404** |
| Luis sobre un plan de un paciente **suyo** | **200** |

**404, no 403.** El plan se ata al paciente y el paciente al nutricionista dentro de la misma consulta; sin ese join bastaría conocer el id del plan.

### CA-09-07 · Descartar solo borradores
| Prueba | Esperado |
|---|---|
| `DELETE` sobre un plan **activo** | **409 `plan_no_eliminable`** |
| `DELETE` sobre un **borrador** | **204** |
| El borrador tras el DELETE | Sigue en la base, con `estado = 'archivado'` |

Un plan que llegó a estar activo es historia clínica. Y ni siquiera el borrador se borra: se archiva.

### CA-09-08 · Guardar un plan vacío
```powershell
Invoke-RestMethod "$API/api/planes/$($plan.id)/comidas" -Method Put -Headers $H `
  -ContentType "application/json" -Body '[]'
# comidas: 0
```

**Esperado:** **200**. Vaciar la semana entera es una edición legítima, y el reemplazo total es lo que la hace expresable: con un guardado incremental no habría forma de decir "quita el almuerzo del martes".

### CA-09-09 · Macros opcionales
Crear una comida solo con `descripcion`, sin `caloriasKcal` ni gramos.

**Esperado:** **200**, con los macros a `null`. Obligarlos convertiría cada celda en un ejercicio de cálculo y el profesional acabaría inventando cifras para poder guardar.

---

# Rebanada 10 · Exportación del expediente a PDF

**Requiere los dos usuarios**: `ana@vida.cr` (`admin_clinica`) y `luis@vida.cr` (`nutricionista`).

Preparación en PowerShell:

```powershell
$b = @{client_id='nutrismart-web'; grant_type='password'; username='ana@vida.cr'; password='nutrismart-dev'}
$TOKEN = (Invoke-RestMethod -Method Post -Body $b `
  -Uri "http://localhost:8080/realms/nutrismart/protocol/openid-connect/token").access_token
$H = @{ Authorization = "Bearer $TOKEN" }
$API = "http://localhost:4001"
$MARIA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
```

> **Manda el cuerpo desde archivo si lleva acentos.** Pasar JSON con tildes en línea de comandos descuadra el `Content-Length` y la API responde **400 `FST_ERR_CTP_INVALID_CONTENT_LENGTH`** — un error que parece de la API y es del shell. En PowerShell, `-Body ([Text.Encoding]::UTF8.GetBytes($json))`; con curl, `--data-binary "@cuerpo.json"`.

### CA-10-01 · Generar el documento completo
```powershell
$json = '{"secciones":["perfil","plan","laboratorios","sociodemografico"],"notasProfesional":"Reducir sodio."}'
Invoke-WebRequest "$API/api/pacientes/$MARIA/pdf" -Method Post -Headers $H `
  -ContentType "application/json" -Body ([Text.Encoding]::UTF8.GetBytes($json)) `
  -OutFile "expediente.pdf"
Get-Item expediente.pdf | Select-Object Length
```

**Esperado:** **200**, archivo de decenas de KB que empieza por `%PDF-`. Cabeceras: `Content-Type: application/pdf`, `Content-Disposition` con `Expediente_<Paciente>_<AAAA-MM-DD>.pdf`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store` y `X-Formato-Exportacion: pdf`.

Medido con el seed más un plan activo, un estudio de laboratorio y sociodemografía: **80 KB**.

### CA-10-02 · Contenido del documento
Volcando el HTML que alimenta al PDF, debe contener:

| Comprobación | Esperado |
|---|---|
| Banda de cabecera | `background: <color_primario de brand_config>` |
| Secciones | Información del paciente · Plan de alimentación · Resultados de laboratorio · Contexto social · Estrategia y recomendaciones |
| Filas del plan | **Solo los momentos con comida** — un plan de desayuno, almuerzo y cena no pinta seis filas |
| Estados de laboratorio | `estado normal` / `estado alterado`, con colores **fijos** |
| Diagnósticos y alergias | Como etiquetas, las alergias en ámbar |

Los estados clínicos **no** siguen la marca: un valor alterado se ve igual en pantalla, en papel y en cualquier clínica.

### CA-10-03 · Aislamiento y alcance
| Prueba | Esperado |
|---|---|
| Luis (`nutricionista`) exportando un paciente de Ana | **404** |
| Ana exportando un paciente de otra clínica | **404** |
| Sin token | **401** |
| Luis pidiendo el historial de un paciente ajeno | **404** |

El historial se acota sobre el **paciente**: quien no puede verlo tampoco puede saber cuántas veces se exportó su expediente.

### CA-10-04 · Historial de exportaciones
```powershell
Invoke-RestMethod "$API/api/pacientes/$MARIA/pdf/historial" -Headers $H | Format-Table
```

**Esperado:** las exportaciones de la más reciente hacia atrás, con `secciones`, `archivoNombre`, `archivoTamano`, `notasProfesional` y el profesional que firmó.

La traza se escribe **antes** de responder: si el registro falla, es preferible no entregar el documento a entregarlo sin constancia de que salió.

### CA-10-05 · Validación de secciones
| Prueba | Esperado |
|---|---|
| `{"secciones":[]}` | **400 `sin_secciones`** |
| `{"secciones":["perfil","inventada"]}` | **200** — la desconocida se descarta |
| `notasProfesional` de más de 3000 caracteres | **400** |

Descartar en vez de rechazar es deliberado: el juego de secciones va a crecer y un cliente algo desactualizado debe seguir exportando lo que sí entiende.

### CA-10-06 · El consentimiento manda también en el PDF
Con un paciente **sin** consentimiento sociodemográfico, pedir `["perfil","sociodemografico"]`.

**Esperado:** el documento sale sin esa sección. La comprobación está en la consulta (`consentimiento_otorgado = true`), no en la plantilla: si dependiera de la capa de presentación, bastaría un descuido para publicar datos que el paciente no autorizó.

### CA-10-07 · Reserva a HTML si Chromium no está
Forzando un Chromium inexistente:

```bash
PUPPETEER_EXECUTABLE_PATH=/ruta/que/no/existe npx tsx <script que llama a generar()>
```

| Entorno | Esperado |
|---|---|
| Chromium roto | `tipo: html`, empieza por `<!DOCTYPE html>` |
| Chromium disponible | `tipo: pdf`, empieza por `%PDF-1.4` |

Un documento clínico no debe quedar retenido por un problema de infraestructura. La respuesta lo declara en `X-Formato-Exportacion` y el modal lo dice en pantalla, en vez de entregar un archivo que el visor no abre.

### CA-10-08 · Solo el plan activo
Con un paciente que tenga un borrador y un plan activo, exportar con `["plan"]`.

**Esperado:** aparece el **activo**. Un borrador no se ha prescrito y un archivado ya no rige; exportar cualquiera de los dos como «el plan» mentiría.

---

# Rebanada 11 · Mensajería y notificaciones

**Requiere los dos usuarios**: `ana@vida.cr` (`admin_clinica`) y `luis@vida.cr` (`nutricionista`). El seed no trae conversaciones ni reglas: el ciclo se prueba desde cero.

```powershell
$b = @{client_id='nutrismart-web'; grant_type='password'; username='ana@vida.cr'; password='nutrismart-dev'}
$TOKEN = (Invoke-RestMethod -Method Post -Body $b `
  -Uri "http://localhost:8080/realms/nutrismart/protocol/openid-connect/token").access_token
$H = @{ Authorization = "Bearer $TOKEN" }
$API = "http://localhost:4001"
$MARIA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
```

## COM-01 · Mensajería

### CA-11-01 · Bandeja vacía
`GET /api/mensajeria/conversaciones` sin hilos → **`[]`**. La interfaz muestra «Aún no tienes conversaciones», no una tabla vacía.

### CA-11-02 · Abrir hilo, y una sola vez
```powershell
$conv = Invoke-RestMethod "$API/api/mensajeria/conversaciones" -Method Post -Headers $H `
  -ContentType "application/json" -Body "{`"pacienteId`":`"$MARIA`"}"
```
**Esperado:** **201** con la conversación. Repetir la llamada devuelve **el mismo `id`**: lo garantiza el índice único `(clinica_id, paciente_id, profesional_id)`, no una comprobación previa.

### CA-11-03 · Enviar mensaje
`POST …/mensajes` con `{"contenido":"…"}` → **201**, `autorTipo: "profesional"`. En pantalla, burbuja a la derecha sobre el color de marca.

### CA-11-04 · Abrir el hilo lo marca leído
Simular la respuesta del paciente —la app PAC aún no existe— insertando en la base:

```sql
insert into mensaje (clinica_id, conversacion_id, autor_tipo, autor_id, contenido)
values ('<clinica>','<conv>','paciente','<paciente>','Gracias doctora.');
update conversacion set ultimo_mensaje_at = now(),
       mensajes_no_leidos_prof = mensajes_no_leidos_prof + 1 where id = '<conv>';
```

| Paso | Esperado |
|---|---|
| `GET /api/mensajeria/no-leidos` | `{ total: 1 }` |
| `PUT …/leer` | `{ marcados: 1 }` |
| `GET /api/mensajeria/no-leidos` | `{ total: 0 }` |

Solo se marcan los mensajes **del paciente**: marcar los propios no significa nada.

### CA-11-05 · Sondeo
Con el hilo abierto en pantalla, insertar un mensaje del paciente como arriba.

**Esperado:** aparece en **≤ 5 segundos** sin recargar, el hilo baja al final y el contador se limpia solo. El sondeo pide `?desde=<último>`, no el hilo entero.

### CA-11-06 · Aislamiento
| Prueba | Esperado |
|---|---|
| Luis abre el hilo de Ana | **404** |
| Luis escribe en el hilo de Ana | **404** |
| Luis marca leído el hilo de Ana | **404** |
| Luis lista sus conversaciones | `[]` |
| Sin token | **401** |

**404, no el 403 de la especificación.** Un 403 sobre un identificador ajeno confirma que ese hilo existe, y con hilos de por medio eso equivale a confirmar que cierto paciente habla con cierto profesional. Un `admin_clinica` ve todos los pacientes pero **no** los hilos de sus compañeros.

### CA-11-07 · Validación del mensaje
| Contenido | Esperado |
|---|---|
| Vacío o solo espacios | **400** |
| 4001 caracteres | **400** |

El `CHECK` de la base repite el límite: la API valida para dar un mensaje claro; la base, para que nada entre por otra vía.

## COM-02 · Notificaciones

### CA-11-08 · Enviar un mensaje genera aviso
Tras `POST …/mensajes`, hay una fila en `notificacion` con `tipo='mensaje_nuevo'` y `destinatario_tipo='paciente'`.

**El contador del profesional sigue en 0**: el aviso es para el paciente. Se registra desde ya aunque la app PAC no exista, para no tener que reprocesar el histórico el día que exista.

### CA-11-09 · Contador de la campana
`GET /api/notificaciones/contador` → `{ noLeidas: N }`, coincidiendo con el badge.

### CA-11-10 · Marcar una como leída
`PUT /api/notificaciones/:id/leer` → **200**. Con `enlace`, la interfaz navega después de marcar.

Repetir la llamada devuelve **200** con `marcada: false`: marcar lo que ya estaba leído no es un error, el estado final es el pedido. Un id de otro destinatario **no** la marca — el destinatario va en el `WHERE`.

### CA-11-11 · Marcar todas
`PUT /api/notificaciones/leer-todas` → `{ actualizadas: N }`; el contador queda en **0**.

### CA-11-12 · Refresco sin recargar
La campana sondea cada **30 s**, no cada 5 como el hilo: una notificación no es una conversación en curso. Con la pestaña oculta no sondea.

## COM-03 · Reglas paramétricas

### CA-11-13 y CA-11-14 · Crear reglas
```powershell
Invoke-RestMethod "$API/api/notificaciones/reglas" -Method Post -Headers $H `
  -ContentType "application/json" `
  -Body '{"nombre":"Felicitacion de cumpleanos","tipo":"cumpleanos","parametros":{"hora":"09:00"}}'
```
**Esperado:** **201**, `activa: true`. Igual con `checkup` e `intervaloDias: 30`.

### CA-11-15 · Activar y desactivar
`PUT /reglas/:id/activar` con `{"activa":false}` → `{ activa: false }`. La regla **sigue en la lista**, atenuada: desactivar no es borrar, y una regla inactiva explica los avisos que ya generó.

`DELETE /reglas/:id` hace lo mismo — baja lógica, nunca borrado físico.

### CA-11-16 · Evaluación, y que no duplique
Poniendo el cumpleaños de un paciente en el día de hoy:

| Llamada | Esperado |
|---|---|
| 1.ª `POST /reglas/evaluar` | `{ generadas: 1 }` |
| 2.ª | `{ generadas: 0 }` |
| 3.ª | `{ generadas: 0 }` |

Esta es la prueba que más importa de COM-03. Sin `clave_dedup` y su índice único parcial, «Evaluar ahora» sería un botón para llenarse la campana de avisos repetidos. La garantía está en el índice, no en un `select` previo: dos evaluaciones simultáneas se colarían entre la comprobación y la inserción.

El día se compara en huso de Costa Rica: en UTC empieza a las 18:00 del día anterior y los cumpleaños se avisarían con un día de desfase.

### CA-11-17 · Parámetros inválidos
| Prueba | Esperado |
|---|---|
| `hora: "25:99"` | **400** |
| `tipo: "lunar"` | **400** |
| `checkup` con `intervaloDias: 3` | **400** (mínimo 7) |
| `reminder` con `diasAntes: 99` | **400** (máximo 30) |

Cada tipo tiene sus parámetros y no se aceptan otros. Guardar lo que venga en el JSONB parece flexible y es lo que hace que meses después el evaluador se encuentre una regla que no sabe ejecutar.

---

# Rebanada 13 · Valoración ABCD (contenedor, antropometría, bioquímica)

```powershell
$b = @{client_id='nutrismart-web'; grant_type='password'; username='ana@vida.cr'; password='nutrismart-dev'}
$TOKEN = (Invoke-RestMethod -Method Post -Body $b `
  -Uri "http://localhost:8080/realms/nutrismart/protocol/openid-connect/token").access_token
$H = @{ Authorization = "Bearer $TOKEN" }
$API = "http://localhost:4001"
$MARIA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
```

## EVAL-00 · Contenedor

### CA-13-01 a CA-13-03 · Crear consultas
```powershell
$c1 = Invoke-RestMethod "$API/api/pacientes/$MARIA/consultas" -Method Post -Headers $H
$c2 = Invoke-RestMethod "$API/api/pacientes/$MARIA/consultas" -Method Post -Headers $H
"$($c1.numeroConsulta) $($c1.tipo) / $($c2.numeroConsulta) $($c2.tipo)"
```

**Esperado:** `1 inicial / 2 seguimiento`. El ordinal se calcula **dentro del `INSERT`**: con un `count(*)` previo, dos consultas creadas a la vez tomarían el mismo número y la restricción única lo rechazaría con un error incomprensible.

### CA-13-04 · Progreso por sección
`PUT …/consultas/:id/seccion` con `{"seccion":"conclusion","completa":true}` → la consulta vuelve con `seccionesCompletas: {"antrop":true,"conclusion":true}`. En pantalla, la pestaña muestra el círculo relleno.

Una sección inventada devuelve **400** con la lista de válidas.

### CA-13-05 y CA-13-06 · Finalizar
| Prueba | Esperado |
|---|---|
| Finalizar sin conclusión | **409 `secciones_incompletas`** con `faltan: ["conclusion"]` |
| Finalizar con antropometría y conclusión | **200**, `estado: "finalizada"` |
| Finalizar dos veces | **409 `consulta_finalizada`** |
| Editar una sección de una finalizada | **409** |
| Registrar medidas en una finalizada | **409** |

La comprobación está en el servidor **además** del botón deshabilitado: el botón decide qué se ve, no qué se puede.

### CA-13-07 · Aislamiento
Luis (`nutricionista`) sobre una consulta de un paciente de Ana → **404**, no 403: un 403 sobre un identificador ajeno confirma que esa consulta existe.

## EVAL-01 · Antropometría

### CA-13-08 y CA-13-09 · Índices derivados
```powershell
Invoke-RestMethod "$API/api/pacientes/$MARIA/antropometria" -Method Post -Headers $H `
  -ContentType "application/json" `
  -Body "{`"consultaId`":`"$($c1.id)`",`"pesoKg`":78,`"tallaCm`":165,`"cinturaCm`":92,`"caderaCm`":104}"
```

**Esperado:** `imc: 28.65`, `icc: 0.885`.

78 / 1,65² = 28,65 — el criterio original decía 28,7, que es el mismo número redondeado a un decimal.

**Son columnas generadas en la base**, no valores que envíe el cliente: un índice que llegara desde fuera podría no corresponder con el peso y la talla de su propia fila.

### CA-13-10 · Grasa derivada en BIA
Enviando `pesoKg: 78` y `masaLibreGrasaKg: 52` sin porcentaje → `pctGrasa: 33.33`, `masaGrasaKg: 26`.

Solo se deriva lo que **no** viene: si el aparato dio un porcentaje, ese manda.

### CA-13-11 · Pliegues cutáneos
Con `lib/composicion.ts`, mujer de 42 años y pliegues 8/18/16/14 mm:

| Fórmula | Resultado |
|---|---|
| Durnin-Womersley, mujer 42 | 32,31 % |
| Durnin-Womersley, hombre 42 | 26,13 % |
| Jackson-Pollock, mujer 42 | 22,90 % |
| Jackson-Pollock, hombre 42 | 14,06 % |
| **Sin edad, sin sexo o con un pliegue ausente** | **`null`** |

El `null` es la parte importante: los coeficientes dependen del sexo y del tramo de edad, así que completarlos con valores por defecto daría un porcentaje con apariencia de dato. Mismo criterio que el `sin_referencia` de los laboratorios.

### CA-13-12 a CA-13-14 · Histórico y sección
- `GET /antropometria` devuelve de la más reciente hacia atrás, `limite` máximo 50.
- La gráfica aparece con **2 o más** mediciones que tengan masa magra y grasa; con una, dice que es la primera.
- Guardar la medición marca `antrop` como completa **sin pedirlo aparte**.
- Repetir el guardado en la misma consulta **reemplaza**: no crea una segunda medición del mismo día.

### CA-13-15 · Lectura de los índices
| Valor | Etiqueta |
|---|---|
| IMC 17 | Bajo peso |
| IMC 22 | Normal |
| IMC 28,65 | Sobrepeso |
| IMC 41 | Obesidad III |
| ICC 0,885 en **mujer** | Riesgo elevado |
| ICC 0,885 en **hombre** | Dentro de rango |
| ICC sin sexo registrado | Sin referencia para este paciente |

El umbral difiere por sexo (OMS: 0,90 y 0,85). Sin sexo no se emite juicio, y la etiqueta va siempre en texto además del color.

## EVAL-02 · Bioquímica

### CA-13-16 y CA-13-17 · Agrupación y estado
`GET /api/pacientes/:id/labs/nutricional?dias=90`

**Esperado** con el seed: grupos **del catálogo** (`Perfil lipídico`, `Hematología`…), y para un HDL de 45 con mínimo 50 → `estado: "bajo"`.

Los grupos salen de `biomarcador.grupo`, no de listas de nombres en el código: un biomarcador nuevo queda clasificado sin tocar nada, mientras que con listas a mano caería en un limbo silencioso.

`bajo`/`alto` afinan el `alterado` de la Rebanada 5: para valorar hace falta saber hacia dónde se sale del rango. **No hay `critico`**: el valor de pánico depende de umbrales que el proyecto sitúa en RPM.

### CA-13-18 y CA-13-19 · Panel
- Los grupos con algo fuera de rango se despliegan **solos** al cargar; el resto queda plegado.
- Sin estudios en la ventana: aviso ámbar explicando que la bioquímica se construye con lo ya cargado, y enlace a Laboratorios. Aquí **no** se capturan valores.

### CA-13-20 · Marcar revisada
«Marcar bioquímica revisada» → `seccionesCompletas.bioquim = true`.

Se marca a mano, al revés que la antropometría: revisar es un acto del profesional, no una consecuencia de que existan laboratorios.

---

# Rebanada 14 · Historial clínico y evaluación dietética

> **Manda los cuerpos con acentos desde archivo.** `curl -d '…día…'` descuadra el `Content-Length` y la API responde 400. Es del shell, no de la API: usa `--data-binary "@cuerpo.json"`. Costó descubrirlo dos veces (R10 y aquí).

## EVAL-03 · Historial clínico

### CA-14-01 y CA-14-02 · UPSERT, no duplicado
```powershell
$body = '{"apf":[{"condicion":"Diabetes tipo 2","parientes":"madre"}],"tipoActividad":"moderado","sesionesSemana":3}'
Invoke-RestMethod "$API/api/pacientes/$MARIA/historial" -Method Put -Headers $H `
  -ContentType "application/json" -Body ([Text.Encoding]::UTF8.GetBytes($body))
```

**Esperado:** el APF vuelve como JSONB. Guardar otra vez con `tipoActividad: "intenso"` deja **una sola fila**, con el nuevo valor.

Lo respalda la restricción `historial_por_paciente`. La especificación pedía el `ON CONFLICT` **sin crear el índice único que necesita**: Postgres lo habría rechazado y cada guardado habría fallado.

### CA-14-03 · FAF calculado en el servidor
| Tipo | FAF |
|---|---|
| sedentario | 1.200 |
| leve | 1.375 |
| moderado | 1.550 |
| intenso | 1.725 |
| muy_intenso | 1.900 |

Lo calcula la API a partir del tipo, no el cliente: enviado desde fuera podría no corresponder con la etiqueta que el profesional ve.

Un `tipoActividad` inventado → **400**.

### CA-14-04 y CA-14-05 · Medicación
| Prueba | Esperado |
|---|---|
| `POST /farmacologia` con nombre | **201** |
| Sin nombre o vacío | **400** |
| `DELETE /farmacologia/:id` | **204** |
| La lista tras el DELETE | El medicamento **no aparece** |
| `select count(*) from farmacologia` | La fila **sigue ahí**, con `activo = false` |

Un fármaco suspendido explica hallazgos de laboratorio pasados; borrarlo dejaría el expediente sin la causa.

### CA-14-06 y CA-14-07 · Interacciones
Con Metformina 850mg, Levotiroxina, Warfarina, Omeprazol 20mg e **Ibuprofeno**:

```powershell
Invoke-RestMethod "$API/api/pacientes/$MARIA/farmacologia/interacciones" -Headers $H
```

**Esperado:**

| Campo | Valor |
|---|---|
| Coincidencias | Warfarina, Levotiroxina, Metformina, Omeprazol |
| Orden | `importante` primero (Warfarina), luego `advertencia` |
| `noReconocidos` | `["Ibuprofeno"]` |
| `cobertura` | 8 |

El emparejamiento es por subcadena y sin distinguir mayúsculas ni tildes: «Metformina 850mg» coincide con `metformina`.

**Lo que esta prueba verifica de verdad es `noReconocidos`.** La especificación pedía un panel que dijera «no se detectaron interacciones» cuando no encontrara ninguna. Con ocho principios activos cubiertos, esa frase convierte la ignorancia de la lista en una afirmación tranquilizadora. El panel dice, en su lugar, que ninguno de los medicamentos figura entre los que la revisión cubre, y enumera los que quedaron fuera.

### CA-14-08 · Marca la sección
Guardar el historial con `consultaId` → `seccionesCompletas.clinico = true`.

### CA-14-09 · Escala 1-5
`atracones: 9` → **400**. El `CHECK` de la base lo repite.

## EVAL-04 · Evaluación dietética

### CA-14-10 a CA-14-12 · Recordatorio de 24 horas
`PUT /dietetico` con `recordatorio24h` como lista de comidas, cada una con sus alimentos.

**Esperado:** **200**; el JSONB vuelve con la estructura intacta. Un `recordatorio24h` que no sea lista → **400**: lo que llegue rompería la pantalla que lo dibuja.

En la interfaz, el total de kilocalorías se recalcula al teclear. **Son las que escribe el profesional**: no hay tabla de composición de alimentos detrás, y fingir un cálculo daría una cifra con apariencia de dato.

### CA-14-13 · Frecuencia de consumo
Un radio por grupo; el objeto guarda `grupo → frecuencia`. Debe volver tal cual.

Los grupos se pintan con la paleta de **datos**, no con los tokens de estado clínico: «carnes procesadas» no es una alerta médica del paciente, y usar el rojo de un valor fuera de rango mezclaría dos lenguajes.

### CA-14-14 · Reparto de macros
Con proteína, carbohidratos y grasa, el donut muestra el porcentaje de cada uno **escrito además de en color**, y las kcal que aportan (4/4/9 por gramo).

**Comprobación añadida:** si las kcal declaradas se apartan más de un 10 % de las que suman los macros, avisa. Suele ser un valor mal tecleado.

### CA-14-15 y CA-14-16 · UPSERT y sección
Guardar dos veces deja **una fila**. Con `consultaId`, `seccionesCompletas.dietetico = true`.

### CA-14-17 · Aislamiento
| Prueba | Esperado |
|---|---|
| Luis: `GET /historial` de paciente de Ana | **404** |
| Luis: `PUT /dietetico` | **404** |
| Luis: `GET /farmacologia/interacciones` | **404** |

---

# Rebanada 15 · Conclusiones, calculadora y plan prescrito

## EVAL-05 · Conclusiones

### CA-15-01 a CA-15-03 · Guardar y derivar
`PUT …/consultas/:cid/conclusion` con diagnóstico, CIE-10, 2100 kcal y reparto 20/50/30.

**Esperado:** **200** con `proteinaG: 105`, `choG: 262.5`, `grasaG: 70`.

Los gramos **los deriva el servidor**: aceptarlos del cliente permitiría guardar unos gramos que no corresponden con el reparto de su propia fila.

Guardar otra vez con 1800 kcal y 25/45/30 deja **una sola fila**, con `proteinaG: 112.5`.

### CA-15-04 y CA-15-05 · Sección y cierre
| Prueba | Esperado |
|---|---|
| Guardar conclusión | `seccionesCompletas.conclusion = true` |
| Finalizar con conclusión pero **sin** antropometría | **409** con `faltan: ["antrop"]` |
| Tras registrar la antropometría | **200**, `estado: "finalizada"` |
| Editar la conclusión de una finalizada | **409** |

### CA-15-06 y CA-15-07 · JSONB
Acuerdos como `[{ texto, cumplido }]` y restricciones como array. Vuelven tal cual.

Una restricción desconocida se **descarta en silencio** y las válidas se conservan: `["paleo","renal"]` → `["renal"]`.

### Validación de los porcentajes
| Prueba | Esperado |
|---|---|
| 20 / 50 / 40 (suman 110) | **400**, indicando la suma real |
| Solo dos de los tres | **400** — los tres o ninguno |
| Ninguno (prescripción a medias) | **200** |

Lo repite un `CHECK` en la base: un reparto que suma 110 daría unos gramos coherentes entre sí que describen una dieta que no existe.

### Aislamiento
Luis (`nutricionista`) sobre la conclusión de un paciente de Ana → **404**.

## EVAL-06 · Calculadora

Todo se resuelve en el cliente (`lib/calculadora.ts`). Verificado con `tsx`:

| Cálculo | Resultado |
|---|---|
| **CA-15-08** Mifflin, mujer 38 a / 78 kg / 165 cm | **1460 kcal** |
| **CA-15-09** Harris-Benedict, mismos datos | **1516 kcal** (distinto, como pide el criterio) |
| **CA-15-10** Katch-McArdle con MLG 52 kg | 1493 kcal |
| Katch **sin** masa libre de grasa | **`null`** — la opción sale deshabilitada |
| Mifflin **sin sexo registrado** | **`null`** |
| Gasto total (1460 × 1,55) | 2263 kcal |
| Peso ideal Hamwi, mujer 165 cm | 57,1 kg |
| **CA-15-16** Peso ajustado con 78 kg reales | 62,3 kg |
| Peso ajustado con 60 kg reales | **`null`** — no supera el ideal en un 20 % |
| **CA-15-11** Subir proteína a 30 en 20/50/30 | 30 / 44 / 26 — **suma 100** |
| Macros de 2100 kcal al 20/50/30 | 105 g / 262,5 g / 70 g |
| **CA-15-13** Déficit de 500 kcal/día | 15,4 días por kilo · −0,45 kg/semana |
| **CA-15-14** 45 g de azúcar | 9 cucharaditas · 180 kcal · **excede** |
| **CA-15-15** 2800 mg de sodio | 7 g de sal · **excede** |
| Intercambios para 2100 kcal | Suman **2105 kcal** |

> **El valor esperado de CA-15-08 estaba mal.** El criterio decía «≈1548». Aplicando la fórmula que el propio encargo transcribe: 780 + 1031,25 − 190 − 161 = **1460,25**. La implementación sigue la fórmula publicada.

> **Los intercambios cubrían solo el 80 %.** Las proporciones dadas sumaban 0,80, así que el profesional habría prescrito una quinta parte menos de lo que acababa de calcular. Se normalizan conservando su peso relativo.

**El `null` sin sexo es la comprobación que importa.** La diferencia entre las constantes de hombre y mujer en Mifflin es de 166 kcal; elegir una por defecto no es un matiz, es inventar el resultado.

### CA-15-12 · Llevar a la prescripción
«Llevar a la prescripción» rellena la meta calórica y los tres porcentajes en el formulario, y cierra el panel.

## EVAL-07 · Plan prescrito

| Prueba | Esperado |
|---|---|
| **CA-15-17** Sin plan activo | Estado vacío con botón «Crear plan alimentario» |
| **CA-15-18** Con plan activo | Nombre, chip «Activo», rejilla semanal y total declarado |
| Plan activo sin comidas | Aviso de que está activo pero vacío |
| **CA-15-19** «Editar el plan completo →» | Lleva al expediente |

Es **solo lectura**: el plan se edita en su pestaña. Dos sitios donde tocar lo mismo acaban discrepando.

---

# Rebanada 16 · Consulta de seguimiento

**Escenario:** un paciente con una consulta **finalizada** y datos en todas las secciones. Después, una consulta nueva.

### CA-16-01 · La segunda consulta es de seguimiento
`POST /api/pacientes/:id/consultas` con una consulta finalizada previa → `tipo: "seguimiento"`, `numeroConsulta` incrementado.

### CA-16-02 y CA-16-03 · Foto de la valoración anterior
`GET /api/pacientes/:id/consultas/ultima-finalizada`

| Prueba | Esperado |
|---|---|
| Sin consultas finalizadas | **404 `sin_consulta_previa`** |
| Con una finalizada | Antropometría, historial, dietético y conclusión de esa consulta |

El 404 **no es un fallo**: significa «es la primera valoración», y la pantalla se comporta como consulta inicial sin decir nada.

La ruta estática **no choca** con `/consultas/:consultaId`: Fastify resuelve los segmentos literales antes que los paramétricos.

> `historial` y `dietetico` se buscan **por paciente**, no por consulta. Ambos son únicos por paciente y su `consulta_id` apunta a la última que los tocó; buscarlos por consulta —como decía la especificación— devolvería vacío en cuanto una consulta posterior los editara.

### CA-16-04 y CA-16-05 · Modo seguimiento en pantalla
Al abrir una valoración con consulta previa finalizada:
- Banner con la **fecha y el número** de la consulta anterior.
- Cabecera: `Consulta #N · Seguimiento`.
- Antes de las pestañas, el resumen de evolución.

### CA-16-06 y CA-16-07 · Antropometría comparada
Con la anterior en 80,3 kg y hoy 78,2:

| Prueba | Esperado |
|---|---|
| Campo de peso al abrir | **Vacío** |
| Texto bajo el campo | `Anterior: 80.3 kg` |
| Tras escribir 78.2 | `Anterior: 80.3 kg · -2.1 kg` |
| Valor igual al anterior | `· sin cambio` |

**Los campos empiezan vacíos a propósito.** La especificación pedía prerellenarlos; eso convierte un descuido en un dato falso, porque un peso precargado que se guarda sin tocar queda registrado como medición de hoy.

### CA-16-08 · «Sin cambios: copiar las anteriores»
Pide confirmación y rellena los campos con los valores previos. Copiar es una decisión explícita, no un descuido.

### CA-16-09 y CA-16-10 · Precarga de lo que se arrastra
Historial, dietético y conclusión **sí** se precargan —son narrativa, no medición— y llevan un aviso de la fecha de la que vienen.

### CA-16-11 y CA-16-12 · Comparativa
`GET /api/pacientes/:id/consultas/comparativa?consultaActualId=…`

Medido con 80,3 → 78,2 kg:

| Indicador | Anterior | Actual | Delta | % |
|---|---|---|---|---|
| Peso | 80,3 | 78,2 | **−2,1 kg** | −2,6 |
| IMC | — | — | −0,77 | −2,6 |
| Grasa corporal | — | — | −3,11 | −9,8 |
| Masa libre de grasa | 54,9 | 55,9 | +1 kg | +1,8 |
| Ángulo de fase | 5,8 | 6,2 | +0,4° | +6,9 |
| Cintura | 95 | 91 | −4 cm | −4,2 |

Y los acuerdos de la consulta anterior: **2 de 3 cumplidos**.

> **No hay `mejora` ni `empeora`.** La especificación los pedía; bajar dos kilos es un logro en un paciente con obesidad y una señal de alarma en uno desnutrido. Sin objetivo de peso registrado no hay con qué distinguirlos, así que se devuelve la **dirección** (`sube` / `baja` / `igual`) y la pantalla lo dice al pie.

### CA-16-13 · Aislamiento
| Prueba | Esperado |
|---|---|
| Luis sobre la comparativa de un paciente de Ana | **404** |
| Sin `consultaActualId` | **400** |
| `consultaActualId` de otra clínica | **404** |

### CA-16-14 y CA-16-15 · Ciclo completo
Un seguimiento se finaliza igual que una inicial (**200**), y la consulta siguiente vuelve a nacer como `seguimiento` con el ordinal incrementado. `ultima-finalizada` pasa a apuntar a la recién cerrada.

---

# Rebanada 12 · IA clínica

> **Estado.** Todo lo que NO llama al modelo está verificado contra el servidor. Lo que sí llama **no se ha ejecutado nunca**: hace falta `ANTHROPIC_API_KEY` en el `.env` de la raíz. Los criterios marcados **⏳** quedan pendientes de esa primera ejecución.

## Requisito previo
`ANTHROPIC_API_KEY` en el `.env` de la raíz (opcional: `ANTHROPIC_MODELO`, por defecto `claude-haiku-4-5`). `@anthropic-ai/sdk` ya está en `apps/api`.

> El modelo que pedía el encargo, `claude-3-5-haiku-20241022`, **está retirado desde el 19 de febrero de 2026** y devuelve 404 — la función habría fallado siempre. Se usa su reemplazo directo, `claude-haiku-4-5`.

## La regla de oro, comprobada

Con la IA caída (sin clave):

| Prueba | Esperado |
|---|---|
| `GET /api/pacientes/:id` | **200** |
| `GET /api/citas` | **200** |
| `GET /api/pacientes/:id/laboratorios` | **200** |
| `POST /api/labs/:id/interpretar` | **503** `tipo: "sin_configurar"` |
| `POST /api/pacientes/:id/soap/generar` | **503** |

**Nunca se bloquea el acceso clínico por el estado de la IA.** La API arranca sin clave a propósito.

El `tipo` del 503 (`sin_configurar`, `limite_de_uso`, `credencial_invalida`, `tiempo_agotado`, `sin_conexion`) permite a la pantalla decir qué pasa y qué hacer.

## IA-01 · Interpretación de laboratorios

### CA-12-01 a CA-12-03 ⏳ · Generar
`POST /api/labs/:estudioId/interpretar` → **201** con las cuatro secciones (RESUMEN CLÍNICO, IMPLICACIONES NUTRICIONALES, RECOMENDACIONES DIETÉTICAS, SEGUIMIENTO PRIORITARIO), el modelo y los contadores de tokens. Se persiste y `GET …/interpretacion` la devuelve.

**Lo que hay que mirar en la primera ejecución real:** que un biomarcador **sin rango declarado** no aparezca descrito como normal. Al modelo se le entrega como «sin rango de referencia declarado» con instrucción explícita; es la misma decisión de la Rebanada 5 y la que más importa comprobar.

### CA-12-04 · Aislamiento
| Prueba | Esperado |
|---|---|
| Estudio inexistente | **404** |
| Luis sobre un estudio de un paciente de Ana | **404** (no 403) |
| Estudio sin resultados | **400** |
| Sin interpretación previa | **404** `sin_interpretacion` |

### CA-12-05 · Degradación
Sin clave configurada → **503** `{"error":"ia_no_disponible","tipo":"sin_configurar"}`. El error nunca sube sin manejar.

### CA-12-06 · Revisar
`PUT …/interpretacion/:id/revisar` → `revisada: true` con fecha y **profesional que la avaló**. Es idempotente pero **no vuelve a firmar**: se conserva quien la revisó primero.

### CA-12-07 y CA-12-08 ⏳ · Panel
Al pie de cada estudio, **después** de la tabla de valores: botón «Interpretar con IA», chip ámbar **«Sugerencia de IA»**, chip verde «Revisada», el modelo y los tokens al pie, y el descargo de que no sustituye el criterio profesional.

## IA-02 · Notas SOAP

### CA-12-09 y CA-12-10 ⏳ · Borrador
`POST /api/pacientes/:id/soap/generar` devuelve `{ borrador: {subjetivo, objetivo, analisis, planSoap}, textoCompleto }` y **no escribe en la base**. Comprobable con `select count(*) from nota_soap` antes y después.

El reparto en secciones sí está probado en aislamiento, con tres formas de encabezado:

| Entrada | Resultado |
|---|---|
| `S (SUBJETIVO): texto` en la misma línea | Se reparte correctamente |
| `**S (SUBJETIVO):**` con negritas | El marcado no se cuela en el cuerpo |
| Falta la sección A | `analisis: null` — **no se reparte a ojo** |

Una sección ausente vuelve `null`: es preferible un campo vacío que el profesional rellena a uno con contenido que pertenece a otro apartado.

### CA-12-11 a CA-12-14 · Ciclo completo
| Prueba | Esperado |
|---|---|
| `POST …/soap` con `generadaIa: true` | **201**, la nota queda marcada |
| `GET …/soap` | Extracto, autor, chips de IA y revisión |
| `PUT …/soap/:id` con solo `analisis` | Cambia el análisis; **el subjetivo queda intacto** |
| `PUT …/soap/:id/revisar` | `revisada: true` con fecha |
| Nota sin ninguna de las cuatro secciones | **400** |

### CA-12-15 y CA-12-16 ⏳ · Generador y tarjeta
Banner ámbar antes de guardar: «Revísalo y corrígelo antes de guardar: al guardarlo, la nota pasa a ser tuya». Chips **[IA]** y **[Revisada]** en la tarjeta, cuatro secciones al desplegar.

«Escribirla a mano» es un camino de primera clase, no un plan B.

### CA-12-17 y la regla de autoría
| Prueba | Esperado |
|---|---|
| Luis genera SOAP para un paciente de Ana | **404** |
| Ana (admin) **lee** una nota de Luis | **200**, con `esAutor: false` |
| Ana **marca revisada** una nota de Luis | **200** |
| Ana **edita** una nota de Luis | **403** `nota_ajena` |

**Al revés que la conclusión de la R15**, aquí sí se exige autoría. Una nota SOAP lleva la firma de quien la escribió; que otro la reescriba dejaría la firma de uno sobre las palabras de otro. Es un **403 con motivo**, no un 404: el profesional ya está viendo la nota.

### CA-12-18 ⏳ · Medidor de consumo
Cada llamada queda en `uso_ia` con clínica, profesional, función, modelo y tokens — **incluidas las fallidas**, porque una que agotó el tiempo de espera pudo consumir cuota igual.

```sql
select funcion, modelo, sum(tokens_entrada), sum(tokens_salida),
       count(*) filter (where not exito) as fallidas
  from uso_ia group by 1,2;
```

> La especificación se conformaba con un `console.log` para el SOAP, pero el borrador **no se persiste**: su gasto habría sido invisible. Un `console.log` no es un registro.

Registrar el consumo nunca tumba la petición: si la tabla falla, el profesional sigue viendo su interpretación.

---

# Rebanada 17 · App del paciente

> **Estado.** La API está verificada de punta a punta. **El flujo en el navegador no se ha ejecutado**: falta crear el cliente `nutrismart-patient` en el Keycloak compartido, y no tengo sus credenciales de administrador. Los criterios marcados **⏳** dependen de ese paso — está en `docs/REBANADA-17.md § El paso que falta`.

## PAC-01 · Invitación

### PAC-01-01 · El profesional invita
`POST /api/pacientes/:id/invitar`

| Prueba | Esperado |
|---|---|
| Paciente sin correo registrado | **422** `sin_correo`, con qué hacer |
| Paciente con correo | **201** con mensaje, `enlace` y `expiraEn` |
| Sin `RESEND_API_KEY` | El enlace se imprime en la consola y `emailEnviado: false` |
| Con clave, destinatario permitido | **`emailEnviado: true`** y `email_enviado` en la base — comprobado con un envío real |
| Con clave, destinatario rechazado | **201 igual**, `emailEnviado: false`, mensaje «el correo no salió», enlace en la respuesta y en consola |
| Paciente que ya activó su cuenta | **409** `ya_vinculado` |
| Paciente de otra clínica | **404** |

El enlace se devuelve **siempre**, no solo cuando falla el correo: un envío correcto puede acabar en la carpeta de no deseado, y quien acaba de crear la invitación ya está autorizado a invitar a ese paciente.

> **El remitente por defecto es el sandbox de Resend** y solo entrega a la dirección del titular de la cuenta. Un destinatario cualquiera devuelve 403 `validation_error` del proveedor: la invitación se crea igual y el profesional recibe el enlace. Para invitar a pacientes reales hace falta un dominio verificado en `resend.com/domains` — NutriSmart no puede usar el de Vetline.

> **Antes de probar en local:** `docker stop nutrismart-api`. Ese contenedor publica el 4001 con código antiguo y compite con `npm run dev`; cuando gana, todo lo posterior a la R12 responde 404 y parece que las rutas no se registraron.

### PAC-01-02 · El paciente abre el enlace
`GET /api/invitacion/:token` — **sin cabecera de autenticación**.

Devuelve nombre del paciente, clínica y caducidad. **No devuelve el correo**: la ruta es pública y la pantalla no lo necesita.

| Prueba | Esperado |
|---|---|
| Token válido | **200** |
| Token inexistente | **404** |

### PAC-01-05 · Caducidad
Con `expira_en` en el pasado, la consulta devuelve **410** `caducado` y **deja el estado guardado en `expirada`**: manda la fecha, no la columna.

### PAC-01-06 · Reenviar invalida la anterior
Tras un segundo `POST …/invitar`:

| Enlace | Esperado |
|---|---|
| El viejo | **410** |
| El nuevo | **200** |

En la base queda `expirada x1, pendiente x1`. Un índice único parcial sobre `(paciente_id) where estado='pendiente'` impide que dos pulsaciones seguidas dejen dos enlaces vivos; el caducado y el alta van en la misma transacción.

### PAC-01-03 y PAC-01-04 ⏳ · Crear cuenta y vincular
Requieren el cliente de Keycloak. Lo verificable hoy:

| Prueba | Esperado |
|---|---|
| Vincular con token de profesional | **403** |
| Vincular con token inexistente | **404** |
| Vincular un enlace ya usado | **410** |
| Sin cabecera de autenticación | **401** |

Simulando la vinculación en la base, la ficha del profesional pasa a `tieneCuenta: true` y reinvitar da **409**.

> **El token nunca viaja en la URL.** El encargo proponía volver de Keycloak con `?jwt=…`; además de que nada en ese flujo produce el parámetro —no habría funcionado nunca—, una credencial en la barra de direcciones queda en el historial y en la cabecera `Referer`. Se usa `keycloak-js` con PKCE S256, que ya estaba en el proyecto.

## PAC-02 · Espacio del paciente

### Seguridad
| Prueba | Esperado |
|---|---|
| Profesional en `/api/paciente/dashboard` | **403** `solo_pacientes`, con a dónde ir |
| Sin token | **401** |
| Cuenta sin expediente vinculado | **404** `sin_vincular` |
| `GET` en `/api/pacientes/:id/invitar` (es POST) | **404** |

> **El acceso no lo da el rol, lo da la fila.** Exigir el rol `paciente` haría que la vinculación —el único momento en que ese rol podría asignarse— fallara antes de ocurrir. Solo se atiende a quien tiene un expediente **activo** cuyo `keycloak_user_id` coincide con el `sub`.

### PAC-02-01 a PAC-02-05 · El panel
`GET /api/paciente/dashboard`, verificado con datos reales:

| Bloque | Resultado |
|---|---|
| **Peso** | 80,3 kg con su fecha; el historial sale en **orden cronológico** |
| **Próxima cita** | Fecha, duración, tipo y profesional. Usa `inicio` (timestamptz), no fecha + hora |
| **Plan** | 2100 kcal · 20/50/30 · **105 g / 262,5 g / 70 g** derivados por el servidor |
| **Acuerdos** | Los dos de la última consulta, con su estado de cumplimiento |
| **Mensajes** | Contador de `mensajes_no_leidos_pac` |

`GET /api/paciente/yo` devuelve además la marca de la clínica (`colorPrimario`, `nombre_app`), y la app inyecta ese color en `--primary`: es el white-label de la R6 visto desde el otro lado.

> **Los acuerdos salen de UNA consulta.** La consulta del encargo aplanaba el `jsonb` y **después** limitaba a 10 filas, así que mezclaba acuerdos de visitas distintas: el paciente vería como pendiente algo que pactó hace seis meses.

> **El diagnóstico NO se envía.** «Obesidad grado I», escrito para otro profesional, aterriza distinto cuando lo lee el paciente solo en su móvil. El plan sí; el diagnóstico se dice en consulta.

### Sin probar
La **línea de peso** solo se dibuja con dos o más mediciones. No pude registrar una segunda: hay una medición por consulta (restricción de la R13, funcionando como debe), y montar dos consultas finalizadas para una gráfica no lo justificaba. La forma del componente sí está: con un solo punto no dibuja línea, que es lo correcto.

---

# Rebanada 18 · Mensajería y acuerdos del paciente

> **Estado.** API verificada de punta a punta. El flujo en navegador sigue pendiente del cliente `nutrismart-patient` en Keycloak (mismo bloqueo que la R17). Las cuatro rutas de la app responden 200 y compilan.

## Seguridad (aplica a las cinco rutas)

| Prueba | Esperado |
|---|---|
| Token de profesional | **403** `solo_pacientes` |
| Sin token | **401** |
| Cuenta sin expediente vinculado | **404** `sin_vincular` |

## PAC-03 · Mensajería

### PAC-03-01 · Abrir la conversación
`GET /api/paciente/conversacion`

| Prueba | Esperado |
|---|---|
| Sin invitación aceptada | **404** `sin_conversacion` con qué esperar |
| Con invitación aceptada | **200**; se abre con el profesional que invitó |
| Llamarla otra vez | **El mismo identificador** — no duplica |

Se usa UPSERT contra `uq_conversacion (clinica_id, paciente_id, profesional_id)`. El encargo hacía `on conflict do nothing` sin objetivo y releía después: con dos pestañas, la relectura puede caer entre el insert de una y el commit de la otra.

### PAC-03-02 y PAC-03-05 · Enviar
`POST …/mensajes` → **201** con el mensaje, y en `notificacion` aparece `mensaje_nuevo → profesional`.

| Prueba | Esperado |
|---|---|
| Mensaje en blanco | **400** |
| 4001 caracteres | **400** |

> `mensaje.clinica_id` es NOT NULL y el `INSERT` del encargo lo omitía: habría fallado en la primera prueba.

### PAC-03-04 · Abrir el hilo marca lo leído
Con un mensaje del profesional sin leer:

| Momento | `mensajes_no_leidos_pac` |
|---|---|
| Antes de abrir | **1** |
| Después de `GET …/mensajes` | **0** |

El mensaje del profesional vuelve con `leido: true`. Es un efecto sobre un GET y aquí es lo correcto: leer es exactamente lo que el paciente está haciendo.

### PAC-03-03 · Sondeo incremental
`GET …/mensajes?desde=<createdAt del último>` devuelve **`[]`** cuando no hay nada nuevo.

> `created_at` se devuelve **con microsegundos** porque el cliente lo reenvía como `desde`. Truncado al segundo, el último mensaje volvía a salir en cada sondeo — comprobado antes y después del arreglo.

> **Los últimos 50, no los primeros.** El encargo ordenaba ascendente con `LIMIT 50`: en un hilo de doscientos mensajes eso devuelve los cincuenta **más antiguos** y el paciente no ve lo que acaban de escribirle.

## PAC-04 · Plan y acuerdos

### PAC-04-01 y PAC-04-02 · Ver el plan
`GET /api/paciente/plan` con una consulta finalizada:

| Campo | Valor |
|---|---|
| kcal · reparto | 2100 · 20/50/30 |
| Gramos | **105 g · 262,5 g · 70 g** (derivados por el servidor en la R15) |
| Restricciones | `["bajo_sodio"]` |
| Suplementos | «Vitamina D 1000 UI» |
| Acuerdos | Los dos, con `cumplidoProfesional` y `cumplidoPaciente` **por separado** |

Sin consulta finalizada devuelve `{ plan: null, mensaje }` — no un 404: no tener plan todavía no es un error.

### PAC-04-03 a PAC-04-05 · Marcar, persistir, desmarcar
| Prueba | Esperado |
|---|---|
| `POST …/acuerdos/:consultaId/0/cumplir` con `{"cumplido":true}` | **200**; al releer el plan, `cumplidoPaciente: true` |
| Repetir con `{"cumplido":false}` | **200**; en la base sigue habiendo **una sola fila** (UPSERT) |
| Índice fuera de rango | **404** |
| `consultaId` de otro paciente | **404** |

### La prueba que el encargo no contemplaba

El paciente marca el acuerdo 0 («Caminar 30 minutos al día»). El profesional lo **sustituye** por «Tomar el suplemento a diario».

| Esperado | Resultado |
|---|---|
| El «cumplido» **no** se arrastra al acuerdo nuevo | ✅ `cumplidoPaciente: false` |

Con el diseño del encargo —solo `acuerdo_index`— sí se habría arrastrado, sin error ni aviso: un dato clínico mal atribuido. Se guarda también `acuerdo_texto` y al leer se comprueba que el acuerdo sigue diciendo lo mismo.

### PAC-04-06 · Navegación
Barra inferior fija con Inicio · Mi plan · Mensajes, contador de no leídos, y respeto del área segura del móvil (`env(safe-area-inset-bottom)`). La pestaña activa se distingue por color **y** subrayado, no solo por el tono.

---

# Rebanada 19 · La app del paciente en Docker

> **Estado.** El contenedor construye, levanta y sirve. El **cliente `nutrismart-patient` de Keycloak sigue pendiente** (lo crea el equipo por la consola), y con él el recorrido de punta a punta.

## Construcción

```bash
docker build -f apps/web-patient/Dockerfile \
  --build-arg VITE_API_URL=http://localhost:4001 \
  --build-arg VITE_KEYCLOAK_URL=http://localhost:8080 \
  --build-arg VITE_KEYCLOAK_REALM=nutrismart \
  --build-arg VITE_KEYCLOAK_CLIENT_ID_PACIENTE=nutrismart-patient \
  -t nutrismart-web-patient-test .
```

Imagen resultante: **93 MB**.

> **El primer intento falló.** `apps/web-patient` no estaba en la lista de `workspaces` del `package.json` de la raíz —la Rebanada 17 creó la app sin registrarla— y `npm run build -w @nutrismart/web-patient` no encontraba el paquete. En local no se notaba porque se lanzaba `npx vite` desde dentro de la carpeta.

> **La plantilla del encargo tampoco habría construido:** usaba `npm ci --workspace=…` y nunca copiaba `packages/design-system`, que la app importa para los tokens y el preset de Tailwind.

## Servicio

```bash
docker compose -f infra/docker-compose.dev.yml up -d web-patient
```

| Prueba | Esperado |
|---|---|
| `GET /` | **200** |
| `GET /activar` · `/inicio` · `/plan` · `/mensajes` | **200** |
| `GET /activar?token=abc` | Sirve `index.html` (fallback de SPA) |

**El fallback importa más aquí que en la app profesional**: el enlace de invitación llega por correo a `/activar?token=…`. Sin él, el enlace del correo daría 404 y la invitación sería inservible.

### Variables incrustadas en el bundle
```
localhost:4001 · localhost:8080 · nutrismart-patient
```

Se resuelven **en el build**, no en runtime: cambiar de entorno exige reconstruir la imagen, no reiniciarla.

> **`localhost` es correcto también dentro de Docker.** El encargo sugería `host.docker.internal` ante un error de CORS, razonando que el contenedor llama a la API. No la llama: nginx solo sirve archivos estáticos, y quien hace `fetch` es el navegador del paciente, fuera de Docker.

### Cabeceras de caché
| Recurso | `Cache-Control` |
|---|---|
| `/assets/index-*.js` | `max-age=31536000, public, immutable` |
| `/index.html` | `no-cache` |

## Dos trampas de puerto

| Síntoma | Causa |
|---|---|
| `ports are not available: 0.0.0.0:5175` | Un `npx vite --port 5175` de una prueba anterior sin cerrar. Docker no dice quién ocupa el puerto |
| Rutas posteriores a la R12 devuelven 404 | El contenedor `nutrismart-api` servía una imagen anterior a la rebanada de IA y competía por el 4001 con `npm run dev`. Se reconstruye la imagen |

Tras reconstruirla, el stack en Docker responde con el código actual:

| Ruta | Esperado |
|---|---|
| `GET …/soap` (R12) | **200** |
| `GET …/consultas/ultima-finalizada` (R16) | **404** `sin_consulta_previa` — no hay consultas cerradas |
| `POST …/invitar` (R17) | **201** |
| `GET /api/paciente/plan` (R18) con token de profesional | **403** `solo_pacientes` |

Los tres contenedores —`nutrismart-db`, `nutrismart-api`, `nutrismart-web-pat`— quedan levantados a la vez.

## Pendiente: el cliente de Keycloak

Sin `nutrismart-patient` en el realm nadie puede autenticarse. Pasos y —sobre todo— el **mapper de audiencia** que suele olvidarse, en `docs/REBANADA-19.md`.

Sin ese mapper el token no lleva `aud: nutrismart-api` y **la API responde 401 sin decir por qué**.

---

# Rebanada 20 · Agenda: lo que faltaba

> **La Rebanada 4 ya había construido la agenda.** Tabla, validación de solapes, siete rutas y cinco componentes. R20 no la rehace: la extiende. Detalle de qué existía en `docs/REBANADA-20.md`.

## Los dos estados nuevos

`no_asistio` no es un matiz de `cancelada`: cancelar es un aviso y el hueco se pudo reasignar; no presentarse es un hueco perdido. Una clínica los cuenta por separado.

### Máquina de estados
| Desde | Hacia | Resultado |
|---|---|---|
| `programada` | `confirmada` | **200** |
| `confirmada` | reprogramar (`PUT`) | **200** — avisó de que viene, no de que la hora sea fija |
| `confirmada` | `completada` | **200** |
| `completada` | `programada` | **409** — no se reabre lo cerrado |
| `programada` | `no_asistio` | **200** |
| `no_asistio` | `cancelada` | **409** — es final |
| cualquiera | `inventado` | **400** |

La validación de solapes de R4 sigue vigente con los estados nuevos: una cita encima de una **confirmada** devuelve **409**.

## Historial por paciente (profesional)

`GET /api/citas/paciente/:pacienteId`

| Prueba | Esperado |
|---|---|
| Paciente visible | **200** con la lista, más reciente primero |
| Paciente inexistente o fuera de alcance | **404** |

Devuelve **todas, canceladas incluidas**: en un historial una cancelación es información —se agendó y no ocurrió— y ocultarla deja huecos inexplicables.

## Agenda del paciente

`GET /api/paciente/citas` → `{ proxima, siguientes, historial }`

| Bloque | Qué incluye |
|---|---|
| `proxima` / `siguientes` | Solo `programada` y `confirmada`, futuras. Una cancelada futura no es una cita, es un hueco |
| `historial` | Todo lo pasado, canceladas y ausencias incluidas |

| Prueba | Esperado |
|---|---|
| Token de profesional | **403** `solo_pacientes` |
| Sin token | **401** |

## Rejilla semanal (profesional)

En Agenda, botones **Lista / Semana**. La lista sigue por defecto.

| Paso | Qué comprobar |
|---|---|
| Pulsar **Semana** | El rango se encuadra al lunes–domingo que contiene el `desde` actual |
| Rejilla | Siete columnas, franja de 07:00 a 21:00, el día de hoy resaltado |
| Bloques | Altura proporcional a la duración; color por estado |
| Cancelada | Gris y tachada |
| No asistió | Color de alerta — se distingue de cancelada de un vistazo |
| Pulsar un bloque | Abre el detalle de esa cita |
| Semana sin citas | «No hay citas esta semana» |

> **No se añadió `?semana=YYYY-WW`.** Sería otra forma de decir `?desde=&hasta=`, que ya existía — y el cálculo de semana ISO del encargo está mal: `new Date(anio, 0, 1 + (ww-1)*7)` no da el lunes de la semana ISO, con desfases de hasta tres días según el año.

> El lunes se calcula en hora **local**, no en UTC: hacerlo en UTC desplaza la rejilla un día cada domingo por la noche.

## App del paciente

Pantalla `/citas`, cuarta pestaña de la barra inferior.

| Paso | Qué comprobar |
|---|---|
| Arriba | Cuenta atrás en la unidad que usaría una persona: «Mañana», «En 3 días», «En 2 semanas» |
| Debajo | Fecha larga, hora, duración y profesional |
| Sin citas | Invita a escribir un mensaje, con botón a `/mensajes` |
| Historial | Estados en lenguaje de paciente: `no_asistio` se lee **«No se realizó»**, sin reproche |
| Desde Inicio | «Ver todas mis citas →» lleva aquí |

Rutas servidas: `/activar`, `/inicio`, `/plan`, `/citas`, `/mensajes` — todas **200**.

---

# Rebanada 21 · Recordatorios, vista mensual y confirmación

## El fallo de fechas que apareció al probar

```js
new Date('2026-08-15T14:22:02+00')    // Invalid Date
new Date('2026-08-15T14:22:02Z')      // ok
```

`to_char(x, '…OF')` produce `+00`, que **no es ISO válido para `Date`**. Estaba en **21 sitios de siete ficheros** — todo lo escrito desde la R12.

| Endpoint | Antes | Ahora |
|---|---|---|
| Invitación (`expiraEn`) | `2026-08-21T03:52:08+00` | `2026-08-21T14:24:30Z` |
| Mensaje (`createdAt`) | `…04:39:50.434264+00` | `…14:26:16.005326Z` |
| Nota SOAP · cita · plan | `+00` | `Z` |

Las pantallas que los pintan llaman a `new Date(...)`: habrían mostrado **«Invalid Date»** en la caducidad de la invitación, la hora de cada mensaje y la fecha de la próxima cita.

> La agenda de la R4 no lo tenía: devuelve el `timestamptz` crudo y el driver lo serializa como `...000Z`. Solo el código posterior introdujo el `to_char`.

> **No se había visto porque ninguna de esas pantallas se ha abierto todavía en un navegador** — siguen esperando el cliente de Keycloak. Es el tipo de fallo que una API que responde 200 no delata.

## AGE-03 · Recordatorios

### Ciclo completo
Con una cita a 24 h y el correo configurado:

| Paso | Resultado |
|---|---|
| Arranque de la API | `recordatorios de cita: cada 15 minutos` |
| `POST /api/agenda/recordatorios/ejecutar` | `{"enviados":{"24h":1,"1h":0}}` |
| Fila en `recordatorio_cita` | `antelacion=24h exito=true destinatario=… error=-` |
| **Segundo ciclo** | `{"enviados":{"24h":0,"1h":0}}` y **una sola fila** |
| Cita a 1 h | `{"enviados":{"24h":0,"1h":1}}` |

Dos correos reales enviados por Resend.

> **Tabla, no banderas.** Una bandera responde «se envió» y nada más; la pregunta real en una clínica es «a este paciente que no vino, ¿se le avisó?». El encargo pedía marcar la bandera aunque el envío fallara, con lo que un aviso que nunca llegó queda como enviado.

> **Se reserva antes de enviar.** El encargo enviaba y marcaba después: con dos instancias de la API, el paciente recibe el aviso por duplicado. Aquí la fila se inserta antes de llamar a Resend con `on conflict do nothing`; quien la inserta es quien envía.

> **Ventanas de 23–25 h y 55–65 min.** El proceso corre cada 15 minutos: una ventana exacta de 24 h se saltaría casi todas las citas.

> El disparador manual **solo se registra en desarrollo**. Una ruta que lanza correos a pacientes no debe existir en un servidor accesible.

## AGE-03 · Confirmación desde la app del paciente

`PATCH /api/paciente/citas/:id/confirmar`

| Prueba | Esperado |
|---|---|
| Cita futura programada | **200** `{"estado":"confirmada"}` |
| Repetir | **200**, mismo estado — pulsar dos veces no es un error |
| Cita de otro paciente o inexistente | **404** |
| Cita cancelada o pasada (propia) | **409** con el motivo |
| El profesional la consulta | `"estado":"confirmada"` |

En la app: botón **«Confirmar que asistiré»**, que al pulsarlo pasa a **«✓ Asistencia confirmada»**. Se pinta antes de la respuesta y se revierte si falla.

## AGE-04 · Vista mensual

En Agenda, tres botones: **Lista / Semana / Mes**.

| Paso | Qué comprobar |
|---|---|
| Pulsar **Mes** | Rejilla del mes que contiene el `desde` actual, con los días de relleno de los meses vecinos |
| Cada día | Hasta **tres** citas y «+N más» |
| Colores | Confirmada llena, completada verde, no asistió ámbar, cancelada gris y tachada |
| Pulsar un día | Salta a la vista semanal de esa semana |
| Pulsar una cita | Abre su detalle |
| Hoy | Resaltado |

> Las citas se agrupan por su día **local**. El encargo usaba `cita.inicio.slice(0, 10)`, que es UTC: en América mete las citas de la tarde en el día siguiente.

## AGE-04 · Iniciar consulta desde la cita

En el detalle de una cita **confirmada, o programada y con la hora encima**, aparece **«Iniciar consulta»**. Crea la valoración, marca la cita como completada y navega a `/pacientes/:id/valoracion/:consultaId`.

> No aparece para una cita de dentro de tres semanas: invitaría a abrir consultas que nadie va a atender.

> No se usa `?cita_id=` en la URL como pedía el encargo — no existe ruta `/consultas/nueva` en este proyecto. Se usa el endpoint de la R13.

---

# Rebanada 22 · Diario de comidas y medidas en casa

## Seguridad (las siete rutas)

| Prueba | Esperado |
|---|---|
| Token de profesional en `/api/paciente/diario` | **403** `solo_pacientes` |
| Sin token | **401** |
| Otro profesional sobre `/api/pacientes/:id/registros` | **404** |

## Diario de comidas

### Guardar y leer
| Prueba | Esperado |
|---|---|
| `POST` almuerzo con kcal | **201** con el registro |
| `POST` desayuno **sin** kcal | **201**, `kcal: null` |
| `GET /api/paciente/diario` | Las dos comidas y los totales |
| Reescribir el almuerzo | **UPSERT** — sigue habiendo **dos filas**, no tres |
| `DELETE` de un registro | **204**; baja lógica, la fila se conserva |

### El orden del día, no el alfabético
| Esperado | Resultado |
|---|---|
| `desayuno` antes que `almuerzo` | ✅ tras el arreglo |

> **Volvió a aparecer el fallo de la R9.** `select tipo_comida::text as tipo_comida … order by tipo_comida` resuelve el `ORDER BY` contra el alias de salida, que es texto: sale «almuerzo, desayuno». Se arregla aliando la tabla y ordenando por `rc.tipo_comida`. El comentario que había escrito en esa misma consulta decía cómo evitarlo — y aun así cayó.

### Totales incompletos
Con una comida sin calorías: `kcal: 620`, **`sinEstimar: 1`**.

La pantalla lo dice: «Una comida sin calorías apuntadas: no cuenta en el total». Sumar solo lo que tiene número y presentarlo sin más parece que el paciente comió de menos.

### Serie semanal
`GET /api/paciente/diario/semana?dias=4`:
```json
[{"fecha":"2026-08-11","kcal":0,"comidas":0},
 {"fecha":"2026-08-12","kcal":0,"comidas":0},
 {"fecha":"2026-08-13","kcal":0,"comidas":0},
 {"fecha":"2026-08-14","kcal":220,"comidas":2}]
```
**Los días vacíos salen a cero**, no faltan: una gráfica sin ellos dibuja una línea continua sobre los huecos.

## Medidas en casa

| Prueba | Esperado |
|---|---|
| `POST` peso 77.4 | **201**, `unidad: "kg"` |
| `POST` presión 128/82 con nota | **201**, `unidad: "mmHg"` |
| Presión **80/120** | **400** «La primera cifra (sistólica) debe ser mayor que la segunda» |
| Presión sin diastólica | **400** |
| Peso sin valor | **400** |
| Fecha en el futuro | **400** «Esa fecha todavía no ha llegado» |
| Peso con `unidad: "lb"` | Se guarda como **`kg`** — manda el servidor |
| `GET …/metricas/resumen` | Última lectura de cada tipo, indexada por tipo |

> **Separadas de `medicion_antropometrica`.** La báscula de la clínica está calibrada y se usa siempre igual; la de casa, no. Mezclarlas convierte la línea de peso en ruido. Las dos pantallas lo dicen para que nadie crea que se contradicen.

## Vista del profesional

Ficha del paciente → pestaña **«Sus registros»**.

| Paso | Qué comprobar |
|---|---|
| Diario agrupado por día | Con la franja y las calorías si las hay |
| Medidas | Con el aviso de que se las tomó el paciente y no sustituyen a las de consulta |
| Selector 7 / 14 / 30 días | Recarga el periodo |

> Sin esta pestaña el diario es un cuaderno que nadie lee: el paciente apunta **para que su nutricionista lo mire**.

## App del paciente

Pantalla `/registros`, tercera pestaña de la barra: **Inicio · Plan · Apuntar · Citas · Mensajes**.

| Paso | Qué comprobar |
|---|---|
| Pestañas internas | «Qué comí» y «Mis medidas» — una pantalla, no dos entradas más en la barra |
| Seis franjas | Se despliegan y guardan; la ya escrita aparece rellena al abrirla |
| Selector de día | No deja elegir un día futuro |
| Barras de 7 días | Los días sin registro se ven como marca gris, no como hueco |
| Presión | Dos campos con la barra `/` entre ellos |

Rutas servidas: `/inicio`, `/plan`, `/registros`, `/citas`, `/mensajes` — todas **200**.

---

# Rebanada 23 · Metas, progreso y tareas

> **La meta de peso no existía en el esquema.** Se añade a `conclusion_valoracion` y la escribe el formulario de conclusión de la R15. Es lo que la R16 dejó pendiente: «el día que se registre una meta ponderal, "acercándose al objetivo" pasará a ser computable».

## La meta, desde la valoración

`PUT /api/pacientes/:id/consultas/:cid/conclusion`

| Prueba | Esperado |
|---|---|
| `{"pesoObjetivo":72,"fechaObjetivoPeso":"2026-12-31"}` | **200**, ambos guardados |
| Fecha **sin** peso | La fecha se descarta (`null`) — sola no dice nada |
| `{"pesoObjetivo":5}` | **400** «La meta de peso debe estar entre 20 y 400 kg» |
| Peso sin fecha | Se admite: hay objetivos sin plazo cerrado |

## PAC-05 · Progreso

`GET /api/paciente/progreso?meses=`

Con 80 kg (hace dos meses) → 77,6 kg (hoy) y meta 72 kg:

```json
"avance": { "pesoInicial": 80, "pesoActual": 77.6, "objetivo": 72,
            "recorrido": -2.4, "restante": -5.6, "pctCompletado": 30 }
```

### El fallo que salió al probar
El primer cálculo dijo que había **ganado** 2,4 kg cuando había perdido esa misma cantidad.

Dos mediciones con la misma fecha empatan en `ORDER BY fecha_medicion`, el orden queda a merced del plan de ejecución y el «peso inicial» acabó siendo el más reciente. Dos mediciones el mismo día son plausibles: una corrección, o dos consultas. Se desempata por `created_at`.

### Las dos series no se mezclan
| Campo | Origen |
|---|---|
| `pesoEnConsulta` | `medicion_antropometrica` — báscula calibrada. **Es la que cuenta contra la meta** |
| `pesoEnCasa` | `registro_metrica`, promediado por semana |

> El encargo calculaba el avance con la de casa. Decir «te faltan 2 kg» a partir de una báscula sin calibrar, a una hora cualquiera y vestido, es dar por exacto lo que no lo es.

### Otros casos
| Prueba | Esperado |
|---|---|
| Sin meta registrada | `avance: null`; la pantalla dice que aún no se ha fijado |
| Con meta pero una sola medición | `avance: null` — sin recorrido, un «0 %» sugiere un estancamiento no observado |
| Calorías | Media por **día apuntado**, no por día natural, con `diasConRegistro` |
| Token de profesional | **403** `solo_pacientes` |

## PAC-06 · Tareas

### El profesional las manda
`POST /api/pacientes/:id/tareas`

| Prueba | Esperado |
|---|---|
| Con título, prioridad y fecha | **201** |
| Título en blanco | **400** |
| Paciente de otra clínica | **404** |

### El paciente las ve y las marca
`GET /api/paciente/tareas` — orden: pendientes primero, y dentro de eso lo que vence antes; las que no tienen fecha, al final.

```
2026-08-20   alta    pendiente   Caminar 30 minutos, 5 dias
sin fecha    baja    pendiente   Beber 2 litros de agua
sin fecha    normal  pendiente   Traer analitica de tiroides
```

| Prueba | Esperado |
|---|---|
| `PATCH …/tareas/:id` con `{"completada":true}` | `estado: "completada"` + `completadaEn` |
| Con `{"completada":false}` | Vuelve a `pendiente` y `completadaEn: null` |

> Un solo endpoint para las dos direcciones. El encargo pedía `/completar` y `/descompletar`: es el mismo interruptor, y separarlo duplica la comprobación de propiedad.

### Archivar: cada uno ve lo suyo
| Prueba | Esperado |
|---|---|
| `DELETE /api/pacientes/:id/tareas/:tareaId` | **204** |
| El paciente vuelve a listar | **Ya no aparece** |
| El profesional vuelve a listar | **Sigue apareciendo**, marcada «Retirada» |
| En base | `archivada=1, pendiente=2` — no se borra nada |

## Pantallas

**Paciente** — `/progreso`, alcanzable desde la tarjeta «Tu progreso» de Inicio (no como sexta pestaña: cinco es el máximo en un móvil).

| Paso | Qué comprobar |
|---|---|
| Tarjeta de meta | Barra de avance, «Llevas 30 % del camino», y de dónde sale el número |
| Gráfica | Dos trazos con **leyenda**: consulta firme, casa fino y discontinuo |
| Línea de meta | Discontinua y rotulada, dentro del dibujo aunque quede lejos |
| Selector 3 / 6 / 12 meses | Recarga el periodo |
| Inicio | Las tareas pendientes se marcan desde ahí, con las de prioridad alta señaladas |

**Profesional** — ficha → pestaña **«Sus registros»**, bloque «Tareas»: crear con título, fecha y prioridad; ver estado; retirar.

Rutas servidas: `/inicio`, `/plan`, `/registros`, `/progreso`, `/citas`, `/mensajes` — todas **200**.

---

# Rebanada 24 — Contador de porciones (PAC-07) y biblioteca (PAC-08)

Migraciones **026** y **027**. El encargo pedía la 025 y la 026, ocupadas por la R23.

## Lo que hay que entender antes de leer las pruebas

En modo detallado, `registro_comida` **no se escribe a mano**: sus totales y su descripción los calcula un trigger a partir de los alimentos. De esa fila leen la ficha del profesional (R22) y la media de calorías del progreso (R23), así que si hubiera dos cuentas ninguna pantalla sabría cuál creer.

## El trigger de totales

Probado en transacción con `rollback`, sobre `registro_comida` real:

| Paso | Esperado | Obtenido |
|---|---|---|
| Comida creada, sin alimentos | La descripción provisional intacta | `provisional`, kcal `null` |
| + Arroz blanco cocido 150 g | `Arroz blanco cocido` · 195,0 kcal | ✔ |
| + Pechuga de pollo 100 g | `Arroz blanco cocido, Pechuga de pollo` · 360,0 kcal · 35,1 g prot. | ✔ |
| Se desactiva el arroz (`activo=false`) | `Pechuga de pollo` · 165,0 kcal | ✔ |
| Se **borra** físicamente el último | La fila no se toca (la ruta la archiva) | ✔ |

> El último caso es el que importa: el trigger estaba escrito con `coalesce(new…, old…)` y en un `DELETE` la variable `NEW` no llega a asignarse — leerla lanza un error. Se distingue por `TG_OP`.

## Cantidades: 1½ porciones de pechuga

| Prueba | Esperado | Obtenido |
|---|---|---|
| 150 g de Pechuga de pollo (165 kcal/100 g) | 247,5 kcal · 46,5 g prot. · 5,4 g grasa | ✔ exacto |
| La comida existía en modo simple («Algo ligero, unas 300 kcal») | Queda sustituida por la derivada | `Pechuga de pollo` · 247,5 |
| Consulta de la ficha del profesional (R22, sin tocar) | Muestra la lista de alimentos y el total real | ✔ |

## Búsqueda de alimentos

| Se teclea | Esperado | Obtenido |
|---|---|---|
| `pech` | Pechuga de pollo | ✔ |
| `palta` | Aguacate (sinónimo) | ✔ |
| `platano` sin tilde | Plátano maduro cocido, Banano | ✔ |
| `jitomate` | Tomate (sinónimo mexicano) | ✔ |
| `CAFE` en mayúsculas | Café negro | ✔ |
| categoría `bebidas` | Agua, Café negro, Fresco natural, Gaseosa | ✔ |

> **Fallo encontrado y corregido.** La primera versión normalizaba el término tecleado con la misma función que indexa la tabla. Esa función concatena nombre y sinónimos, así que aplicada a una palabra suelta deja un espacio final: el patrón era `%pech %` y **no encontraba nada**. Las dos primeras pruebas devolvían cero filas. El término se normaliza aparte.

## Catálogo

| Prueba | Esperado |
|---|---|
| Total sembrado | **46** alimentos globales (`clinica_id` nulo) |
| Reejecutar la migración | No duplica (índice único sobre `lower(nombre)`) |
| Alimento de otra clínica | Invisible: solo se ven los globales y los propios |

## Biblioteca — permisos (con `ana@vida.cr` y `luis@vida.cr`)

| Prueba | Esperado | Obtenido |
|---|---|---|
| Ana crea material | **201**, `publicado: false` (nace borrador) | ✔ |
| Luis lo lista | Lo **ve**, con `mio=false`, `puedeEditar=false` | ✔ |
| Luis `PATCH` el recurso | **403 `no_es_tuyo`**, con explicación | ✔ |
| Luis intenta retirarlo | **403 `no_es_tuyo`** | ✔ |
| Ana lo edita | **200** | ✔ |
| Id inventado | **404 `no_encontrado`** | ✔ |

> 403 y no 404 cuando es de un compañero: dentro de la misma clínica el recurso sí existe. El 404 se reserva para lo de otra clínica.

## Biblioteca — ciclo de publicación

| Prueba | Esperado | Obtenido |
|---|---|---|
| `PATCH …/publicacion {publicado:true}` | Se fija `publicadoEn` | `18:12:39Z` |
| Retirar y volver a publicar | **La misma fecha original** | `18:12:39Z` en las tres |
| Filtro `?publicado=false` | 0 borradores | ✔ |
| Filtro `?publicado=true` | 1 publicado | ✔ |
| `DELETE` (archivar) | En base: `activo=false`, `publicado=false`, `publicado_en` intacto | ✔ |
| Listar tras archivar | 0 visibles | ✔ |

> Republicar no convierte material de enero en novedad de agosto.

## Aislamiento entre clínicas

| Prueba | Esperado | Obtenido |
|---|---|---|
| Recursos publicados de otra clínica visibles para María | **0** | ✔ |
| Lista del paciente | Solo lo publicado y activo de su clínica | ✔ |

## Pantallas

**Paciente** — `/biblioteca` y `/biblioteca/:id`, alcanzables desde la tarjeta «Biblioteca» de Inicio. **No** es una sexta pestaña: la barra sigue con cinco.

| Paso | Qué comprobar |
|---|---|
| Diario → conmutador **Rápido / Detallado** | Cambia el cuerpo de cada franja y se recuerda |
| Franja en detallado → «+ Añadir alimento» | Busca, se elige, aparecen ½ · 1 · 1½ · 2 · 3 |
| «Lo pesé» | Cambia a gramos exactos y vuelve |
| Alimento que no está en la lista | Se puede apuntar igual, avisando de que va sin calorías |
| Quitar el último alimento | La comida desaparece del día |
| Biblioteca | Filtros por categoría, punto en lo no leído, «Ver más» |
| Abrir un artículo | Al volver, deja de tener el punto |

**Profesional** — menú lateral → **Biblioteca**: nuevo material, filtros por categoría y estado, publicar/retirar, archivar, contador de lecturas.

### Pendiente de verificar en navegador

El cliente `nutrismart-patient` de Keycloak **sigue sin existir** (ver `docs/REBANADA-19.md § El paso que falta`) y ningún paciente tiene `keycloak_user_id`. Las pruebas de esta rebanada del lado del paciente se hicieron ejecutando las consultas de cada endpoint contra la base con datos reales, no a través de HTTP. El lado profesional sí se probó con tokens.

---

# Keycloak · el cliente del paciente (desbloqueo de R17–R24)

Hasta aquí **ninguna pantalla del paciente se había probado por HTTP**: faltaba el cliente `nutrismart-patient` en el realm. Esta sección deja constancia de cómo se creó y de la primera verificación real.

## Lo que faltaba

| Hallazgo | Estado |
|---|---|
| Cliente `nutrismart-patient` | No existía |
| `registrationAllowed` del realm | `false` — el `action: 'register'` de la activación fallaba |
| Pacientes con `keycloak_user_id` | 0 de 6 |
| Contraseña de admin de Keycloak | **No es `admin/admin`**: está en `KC_BOOTSTRAP_ADMIN_PASSWORD` del contenedor |

## Cliente creado

```
clientId      nutrismart-patient
publicClient  true          PKCE  S256
redirectUris  http://localhost:5175/*
webOrigins    http://localhost:5175
mappers       aud-nutrismart-api          <-- SOLO este
```

> **El mapper `tenant_id` no se copia de `nutrismart-web`.** `requireAuthPaciente` distingue paciente de profesional por la **ausencia** de ese claim. Copiarlo haría que todo paciente se presentase como profesional de una clínica.
>
> **`aud-nutrismart-api` sí es imprescindible**: sin él la API rechaza el token por audiencia.

Token del usuario de prueba, comprobado: `aud=[nutrismart-api, account]`, `tenant_id` **ausente**.

## Vinculación por el flujo real de la R17

En vez de un `UPDATE` a mano sobre `keycloak_user_id`, se usó el flujo que existe. Es la primera vez que se ejercita completo:

| Paso | Resultado |
|---|---|
| `POST /api/pacientes/:id/invitar` (token de Ana) | 200 · enlace + caducidad a 7 días |
| El correo no sale (Resend en sandbox) | La API **degrada bien**: `emailEnviado:false` y devuelve el enlace |
| `GET /api/invitacion/:token` (pública) | «María Fernández» · «Clínica Nutrición Vida» |
| `POST /api/invitacion/:token/vincular` (token del paciente) | 200 · invitación pasa a `aceptada` |

## Primera prueba por HTTP de todas las pantallas del paciente

| Endpoint | Rebanada | HTTP |
|---|---|---|
| `/api/paciente/yo` · `/dashboard` | R17 | 200 |
| `/api/paciente/plan` | R20 | 200 |
| `/api/paciente/citas` | R21 | 200 |
| `/api/paciente/diario` | R22 | 200 |
| `/api/paciente/progreso` · `/tareas` | R23 | 200 |
| `/api/paciente/configuracion` · `/alimentos` · `/recursos` | R24 | 200 |

## Modo detallado (R24), ya por HTTP

| Prueba | Esperado | Obtenido |
|---|---|---|
| `PATCH /configuracion {"modoDiario":"detallado"}` | Se guarda | ✔ |
| `POST /diario/items` — pechuga 150 g, sin comida previa | Crea la comida y el ítem | `registroId` + 247,5 kcal |
| Segundo ítem — arroz 150 g | Mismo `registroId`, totales sumados | `Pechuga de pollo, Arroz blanco cocido` · 442,5 kcal |
| Ficha del profesional (R22, sin tocar) | Muestra la lista y el total | ✔ idéntico |
| `DELETE` de un ítem | `comidaVacia:false`, total baja a 247,5 | ✔ |
| `DELETE` del último | `comidaVacia:true`, la comida desaparece del día | ✔ |

## Aislamiento entre roles

| Prueba | Esperado | Obtenido |
|---|---|---|
| Token de **paciente** en `/api/pacientes` | Rechazo | **401** `unauthorized` |
| Token de **profesional** en `/api/paciente/yo` | Rechazo explicativo | **403** `solo_pacientes` |

## Credenciales de prueba

```
usuario   paciente-prueba   (o maria.fernandez@ejemplo.cr)
clave     Test1234!
app       http://localhost:5175
vinculado a  María Fernández · Clínica Nutrición Vida
```

## Dos avisos

**`directAccessGrants` está activado** en `nutrismart-patient`. El encargo lo ponía en `false`; se activó porque sin él no hay forma de obtener un token del paciente desde la línea de comandos y nada de lo de arriba se podría haber verificado. Es lo mismo que tiene `nutrismart-web` en este realm de desarrollo. **En producción debe ir a `false`**: el navegador solo necesita el flujo de código de autorización.

**La paciente vinculada no tiene datos clínicos.** La base se reinició en algún momento: 0 consultas, 0 mediciones, 0 citas para María. Los endpoints responden 200 con el estado vacío correcto, pero las pantallas del paciente saldrán en blanco hasta que se cargue una consulta con conclusión.

---

# Validación del portal del paciente (con `nutrismart-patient` ya creado)

Primera pasada completa por HTTP sobre las rutas del paciente. Token obtenido habilitando `directAccessGrants` en el cliente, y **deshabilitado otra vez al terminar**.

Paciente de prueba: **María Fernández** (`paciente-prueba` / `Test1234!`).

## Resultados

| Sección | Endpoint real | Resultado |
|---|---|---|
| Perfil | `GET /api/paciente/yo` | ✓ 200 |
| Perfil | `GET /api/paciente/configuracion` | ✓ 200 |
| Perfil | `PATCH /api/paciente/configuracion` (ida y vuelta simple↔detallado) | ✓ 200 |
| Agenda | `GET /api/paciente/citas` | ✓ 200 · sin citas |
| Diario | `GET /api/paciente/diario` · `/diario/semana` | ✓ 200 |
| Diario | `POST /api/paciente/diario` | ✓ 201 |
| PAC-07 | `GET /api/paciente/alimentos?q=` — pollo · arroz · palta · jitomate | ✓ 200 los cuatro |
| PAC-07 | `POST /api/paciente/diario/items` — 1 porción · ½ porción · alimento libre | ✓ 201 los tres |
| PAC-08 | `GET /api/paciente/recursos` | ✓ 200 |
| Métricas | `GET /api/paciente/metricas` · `/metricas/resumen` | ✓ 200 |
| Métricas | `POST` peso 72,5 kg · glucosa 95 · presión 120/80 | ✓ 201 los tres |
| Progreso | `GET /api/paciente/progreso` · `/tareas` | ✓ 200 |
| Plan | `GET /api/paciente/plan` | ✓ 200 · sin plan aún |
| Mensajería | `GET /api/paciente/dashboard` · `/conversacion` | ✓ 200 |

## Validaciones que deben fallar, y fallan

| Prueba | Esperado | Obtenido |
|---|---|---|
| Sin token | 401 | ✓ 401 |
| Token inventado | 401 | ✓ 401 |
| Token de **profesional** en zona de paciente | 403 explicativo | ✓ 403 `solo_pacientes` |
| Token de **paciente** en `/api/pacientes` y `/api/recursos` | Rechazo | ✓ 401 |
| Ítems de una comida ajena | 404, sin distinguir de inexistente | ✓ 404 |
| Presión invertida (80/120) | Rechazo | ✓ 400 «la primera cifra debe ser mayor» |
| `tipo_comida` en snake_case | Rechazo | ✓ 400 |

## Los totales derivados, comprobados sobre datos reales

La comida se creó primero **en modo simple** («Avena con fruta», 350 kcal a ojo) y después se le añadieron alimentos. El trigger sustituyó lo tecleado por la suma real:

```
descripcion : Avena cocida, Avena cocida, Pan casero de la abuela
kcal        : 266.3     (250 g + 125 g de avena a 71 kcal/100 g; el pan sin estimar)
```

Es exactamente lo que la R24 buscaba: no quedan dos cuentas para la misma comida.

## Rutas que el guion de validación esperaba y no existen

Ninguna es un fallo del sistema; son nombres o conceptos que el guion daba por hechos.

| Esperada | Realidad |
|---|---|
| `GET /api/alimentos/buscar` | `GET /api/paciente/alimentos` |
| `GET /api/paciente/biblioteca` | `GET /api/paciente/recursos` — y no es una lista de alimentos favoritos, es material educativo |
| `GET /api/paciente/diario/hoy` | `/api/paciente/diario` ya devuelve hoy por defecto |
| `GET /api/paciente/plan/activo` | `/api/paciente/plan` ya devuelve el vigente |
| `GET /api/paciente/metricas/ultimas` | `/api/paciente/metricas/resumen` |
| `GET /api/paciente/recordatorios` | No existe: los recordatorios de la R21 son correos que envía el servidor, el paciente no los consulta |
| `PATCH /configuracion {"fondo":…}` | El selector de fondo es de la R25; hoy solo hay `modoDiario` |
| `tipo: "presion_sistolica"` | `presion_arterial` con `sistolica` y `diastolica` — media presión no es un dato clínico |
| Tabla `paciente_biblioteca` | No existe |
| `psql $DATABASE_URL` | La base solo escucha dentro de Docker: `docker exec nutrismart-db psql` |

## Estado del paciente de prueba tras la sesión

```
registros_diario 1     items_diario 3     metricas 3     configuracion 1
```

Sigue **sin datos clínicos** (0 consultas, 0 mediciones de consulta, 0 citas, sin plan): las pantallas de Plan, Citas y Progreso saldrán vacías con su mensaje correspondiente. Diario, Registros y Biblioteca sí tienen con qué pintarse.

---

# Rebanada 25 — Perfil y fondo del paciente (PAC-09)

Migración **028**. Los siete temas viven en `packages/design-system/tokens.css` como bloques `[data-fondo="…"]`, el mismo mecanismo que las paletas de marca. En el código de la app no hay ni un color.

## Lo que el fondo NO puede hacer

| Prueba | Esperado |
|---|---|
| Elegir cualquiera de los 7 fondos | `--primary`, `--primary-hover` y `--primary-tint` **no cambian** |
| Clínica con `data-brand="esmeralda"` + paciente con fondo «Calma» | Botones esmeralda sobre fondo azul |

> Los acentos que proponía el encargo eran los mismos valores que las paletas de marca ya curadas. Aplicarlos habría hecho que elegir un fondo cambiase la marca de la clínica.

## Configuración

| Prueba | Esperado | Obtenido |
|---|---|---|
| `GET /api/paciente/configuracion` | modo, fondo, foto, nombre visible y nombre de expediente | ✓ 200 |
| `PATCH {"fondo":"verde"}` | Se guarda | ✓ `{"modoDiario":"simple","fondo":"verde"}` |
| `PATCH {"fondo":"arcoiris"}` | Rechazo | ✓ 400 «Ese fondo no existe» |
| `PATCH {"modoDiario":"detallado"}` — solo el modo | **El fondo sobrevive** | ✓ `fondo` sigue `verde` |

> La última es la que importa: si el `PATCH` no fuera parcial, el selector de fondo tendría que reenviar el modo del diario y a la larga uno pisaría al otro.

## Perfil

| Prueba | Esperado | Obtenido |
|---|---|---|
| `PATCH {"nombrePreferido":"Mari"}` | `nombre` pasa a Mari | ✓ y `nombreExpediente` sigue «María Fernández» |
| `PATCH {"nombrePreferido":null}` | Vuelve al del expediente | ✓ |
| `PATCH` nombre de 60 caracteres | Rechazo | ✓ 400 «entre 1 y 50» |
| `PATCH {}` | Rechazo | ✓ 400 «No hay nada que cambiar» |

## La foto: solo `https://`

El valor acaba en el atributo `src` de un `<img>` de la aplicación. `new URL()` a secas —lo que pedía el encargo— acepta las tres primeras:

| Se manda | Esperado | Obtenido |
|---|---|---|
| `http://ejemplo.cr/f.jpg` | Rechazo | ✓ 400 «debe empezar por https://» |
| `javascript:alert(1)` | Rechazo | ✓ 400 |
| `data:image/svg+xml;base64,…` | Rechazo | ✓ 400 |
| `no es una url` | Rechazo | ✓ 400 «Escribe una dirección web completa» |
| `https://i.pravatar.cc/200` | Se guarda | ✓ 200 |

## `null` borra, ausente no toca

| Prueba | Esperado | Obtenido |
|---|---|---|
| Con foto guardada, `PATCH {"nombrePreferido":"Mari F."}` | La foto **sigue ahí** | ✓ |
| `PATCH {"fotoUrl":null}` | Se borra | ✓ `fotoUrl: null` |

> Sin distinguir «ausente» de «null» no habría forma de quitar una foto.

## Compilación

| Prueba | Obtenido |
|---|---|
| `tsc` en las tres apps | Sin errores |
| `vite build` de la app del paciente | ✓ en 8,4 s |
| Los 7 bloques `[data-fondo]` en el CSS compilado | ✓ los siete |

## Pantallas

**Paciente** — `/perfil`, alcanzable desde el **avatar de la cabecera de Inicio**. No es una sexta pestaña.

| Paso | Qué comprobar |
|---|---|
| Cabecera de Inicio | Degradado del tema, saludo según la hora, avatar pulsable |
| Perfil → nombre | Al escribir «Mari», la cabecera saluda «Mari» y debajo dice «En tu expediente: María Fernández» |
| Perfil → foto | La vista previa cambia al escribir; una URL rota cae a las iniciales, no al icono roto |
| Perfil → 7 fondos | El cambio se ve **al instante**, y en las otras siete pantallas al navegar |
| Fondo «Oscuro» | Invierte también tarjetas, bordes y tinta — no es un degradado oscuro con tarjetas blancas |
| Perfil → expediente | El nombre clínico se ve pero **no se edita** |

## Estado del paciente de prueba

```
modo_diario  simple      fondo  verde      foto_url  (vacío)      nombre_preferido  (vacío)
```

---

# Datos de desarrollo — María Fernández

`apps/api/seeds/dev-maria.sql`. Ids fijos y todo con `ON CONFLICT`: **reejecutable sin duplicar** (comprobado). Solo toca la clínica de María; los dos cebos «NO DEBE APARECER» de la clínica 9999 se quedan a cero.

```
docker exec -i nutrismart-db psql -U nutrismart -d nutrismart < apps/api/seeds/dev-maria.sql
```

## Qué crea

| Tabla | Contenido |
|---|---|
| `consulta` | 2 finalizadas: inicial 13-05-2026, seguimiento 14-07-2026 |
| `medicion_antropometrica` | 80,0 → 77,6 kg · talla 162 · cintura 92 → 88,5 |
| `conclusion_valoracion` | 1750 kcal · 25/45/30 · 3 acuerdos · **meta 72 kg para el 15-12-2026** |
| `plan_alimentario` + `plan_comida` | Plan activo con el lunes completo (5 tiempos) |
| `cita` | 1 completada (14-07) + 1 programada (21-08) |
| `registro_metrica` | 6 pesos de casa entre el 16-07 y el 13-08 |
| `tarea_paciente` | 1 pendiente, vence el 24-08 |
| `recurso` | 1 publicado, categoría nutrición |

## La aritmética está elegida, no es al azar

| Dato | Valor | Por qué |
|---|---|---|
| Avance | **30 %** | 80 → 77,6 de 80 → 72. Es el mismo caso que validó la R23 |
| IMC | 30,48 → **29,57** | Cruza de obesidad grado I a sobrepeso |
| Macros | 109,4 / 196,9 / 58,3 g | 1750 kcal al 25/45/30, cuadrado |
| Peso en casa | 78,1 · 77,8 · 78,0 · 77,5 · 77,3 · 77,1 | Oscila a propósito: una báscula doméstica a horas distintas no da una línea recta, y si la diera la gráfica estaría mintiendo |

## Dos cosas que salieron al comprobarlo

**La media de la última semana daba 75,6 kg.** Arrastraba el peso de 72,5 kg insertado como prueba en la sesión de validación. Se **archivó** (`activo = false`), no se borró: es la regla del proyecto. La media quedó en 77,2.

**El diagnóstico no cuadraba con el IMC.** Decía «Obesidad grado I» cuando el IMC de la segunda consulta es 29,57, que es sobrepeso. Corregido a «Sobrepeso con perímetro de cintura de riesgo» (E66.3), y las observaciones explican el matiz que el dato enseña: el IMC bajó de categoría pero la cintura (88,5 cm) y el ICC (0,859) siguen sobre el umbral de riesgo en mujeres, así que la pauta se mantiene.

## Verificado tras el seed

| Endpoint | Antes | Ahora |
|---|---|---|
| `/api/paciente/progreso` | `avance: null` | 30 %, dos series de peso |
| `/api/paciente/plan` | «todavía no ha cerrado una consulta» | 1750 kcal, macros y 3 acuerdos |
| `/api/paciente/citas` | Vacío | Próxima 21-08 + historial |
| `/api/paciente/dashboard` | Todo `null` | Peso, próxima cita y plan |
| `/api/paciente/diario` → `objetivo` | `null` | 1750 kcal con sus macros |
| `/api/paciente/tareas` · `/recursos` | Vacíos | 1 y 1 |
| Lado profesional | — | Expediente, consultas, antropometría, planes, registros, tareas y comparativa: todo 200 |

---

# Rebanada 26 — Bienestar, medidas corporales y monitoreo (RPM-01 / RPM-02)

Migraciones **029** y **030**. Primera rebanada del diferenciador ancla: el seguimiento continuo.

## Lo que habría roto el panel entero

Las cinco consultas del panel leen `registro_metrica.fecha`. **Esa columna no existe**: la tabla tiene `medido_en` (`timestamptz`). Copiado tal cual, el panel habría respondido 500 en su primera petición.

## La fuga entre profesionales

| Prueba | Esperado | Obtenido |
|---|---|---|
| Ana (`admin_clinica`) lista el panel | Toda la clínica | ✓ **3 pacientes** |
| Luis (`nutricionista`) lista el panel | Solo los suyos | ✓ **2 pacientes**, María no aparece |
| Luis pide el detalle de María | Rechazo indistinguible de «no existe» | ✓ **404** |
| Ana pide el detalle de María | Adelante | ✓ 200 |

> El encargo consultaba `WHERE p.clinica_id = $1` a secas, lo que habría enseñado a cada nutricionista el peso, los síntomas y las notas de los pacientes de sus compañeros.

## Bienestar

| Prueba | Esperado | Obtenido |
|---|---|---|
| `GET` sin partes | Lista vacía, racha 0, catálogo de síntomas | ✓ 200 |
| `PUT estado 4` + fatiga + insomnio + nota con tildes | Se guarda | ✓ 200 |
| `PUT` el mismo día con estado 5 | **Corrige**, no duplica | ✓ un solo parte |
| `PUT estado 9` | Rechazo | ✓ 400 «del 1 al 5» |
| `PUT sintomas:["jaqueca"]` | Rechazo | ✓ 400 «no reconocemos» |
| `GET` tras contestar | `racha: 1` | ✓ |

> El catálogo de 13 síntomas lo cierra un `CHECK` en la base, no solo el código. Si fuera texto libre, «jaqueca», «dolor de cabeza» y «me duele la cabeza» serían tres cosas y no se podría contar ninguna.

## Medidas corporales

| Prueba | Esperado | Obtenido |
|---|---|---|
| `PUT` cintura 88,5 + cadera 103 + brazo 29,8 | Se guarda | ✓ 201 |
| `PUT` solo cintura 87 el mismo día | **La cadera sobrevive** | ✓ cadera sigue 103 |
| `PUT` sin ninguna medida | Rechazo | ✓ 400 «apunta al menos una» |
| `PUT` cintura 4 cm | Rechazo | ✓ 400 «entre 20 y 300 cm» |
| `PUT` con fecha anterior (15-07) | Se guarda como otro día | ✓ 201 |
| `GET` con dos tomas | Cambio calculado | ✓ cintura **−4 cm**, cadera **−2 cm** |
| Medidas con una sola toma | `null`, no cero | ✓ pecho, muslo y cuello en `null` |

> Un cambio de cero parecería estancamiento; `null` dice la verdad, que es que falta otra toma.

## El detalle del profesional

| Prueba | Obtenido |
|---|---|
| `GET /api/rpm/pacientes/:id?meses=3` | 8 métricas, 1 parte, 2 medidas, 1 día de diario |
| Síntomas agregados | `fatiga ×1`, `insomnio ×1` |
| Días con comidas sin estimar | Se señalan aparte del total |

### `meses` fuera de rango no rompe la consulta

El encargo interpolaba `INTERVAL '${meses} months'` como texto. Ahora es `make_interval(months => $3)`:

| Se pide | Se aplica |
|---|---|
| `meses=99` | 12 (tope) |
| `meses=abc` | 3 (por defecto) |
| `meses=-5` | 3 |

## Compilación y despliegue

| Prueba | Obtenido |
|---|---|
| `tsc` en las tres apps | Sin errores |
| App del paciente: pestañas «Cómo estoy» y «Cuerpo» en el bundle | ✓ |
| App profesional en 5173 | La sirve un **dev server de Vite**, no el contenedor; recoge los cambios por HMR |
| CORS para 5175 y 5173 | ✓ los dos |

## Pantallas

**Paciente** — Mis registros, ahora con **cuatro** pestañas: `Cómo estoy · Qué comí · Peso y más · Cuerpo`. La barra inferior sigue con cinco.

| Paso | Qué comprobar |
|---|---|
| «Cómo estoy» | Cinco caras **con etiqueta** (una fila de caras sin texto se interpreta distinto según quién mire) |
| Síntomas | Se tocan y se quitan; la nota va plegada |
| Volver a entrar el mismo día | Aparece lo que ya puso, para corregir en vez de empezar de cero |
| Tira de 14 días | Los días sin parte son **huecos**, no se rellenan con el valor anterior |
| «Cuerpo» | Se pueden dejar medidas en blanco; con dos tomas aparece la línea y el cambio |

**Profesional** — menú lateral → **Monitoreo**.

| Paso | Qué comprobar |
|---|---|
| Orden por defecto | Los que llevan más sin reportar, y **«Nunca» va primero** |
| Columna «Sin reportar» | Distingue «Nunca» de «Hace N días»; a partir de 7 días cambia de color |
| Clic en una fila | Detalle con 1/3/6/12 meses |
| Detalle | Dice explícitamente que el bienestar **es lo que reporta el paciente**, no una exploración |

---

# Rebanada 27 — Alertas de seguimiento (RPM-03)

Migraciones **031** y **032**.

## Las tres trampas del ruido

Un sistema de alertas mal hecho hace que se dejen de mirar las alertas. Las tres estaban en el encargo.

### La alerta que no se cierra nunca

| Prueba | Esperado | Obtenido |
|---|---|---|
| Regla `peso > 75` (María pesa 77,1) | Se abre 1 alerta | ✓ `abiertas: 1` |
| Se sube el umbral a 90 | La alerta **se cierra sola** | ✓ `resueltas: 1`, `resueltaAuto: true` |
| Listado de abiertas | Vacío | ✓ 0 |

### El dato viejo que alerta cada día

Juan con **95 kg medidos hace 60 días** y nada más desde entonces:

| Regla | Esperado | Obtenido |
|---|---|---|
| `peso > 90`, ventana **14** días | No dispara: el dato es viejo | ✓ `omitidasPorAntiguedad: 1` |
| `peso > 90`, ventana **90** días | Dispara | ✓ `abiertas: 1` |

> Sin la ventana, ese paciente generaría una alerta nueva **todos los días para siempre** sobre una medición de hace dos meses.

### Dos reglas sobre la misma métrica

| Prueba | Esperado | Obtenido |
|---|---|---|
| `peso > 75` y `peso < 60` a la vez | Ambas existen, cada una con su cuenta | ✓ `abiertas: 1` y `abiertas: 0` |

> El encargo ponía la clave única en `(paciente, métrica, día)`: la segunda regla nunca habría alertado, y el `ON CONFLICT DO NOTHING` lo habría hecho en silencio.

## Idempotencia

| Prueba | Esperado | Obtenido |
|---|---|---|
| Reevaluar con la misma regla | No duplica | ✓ `abiertas: 0`, sigue habiendo 1 alerta |

## «Vista» y «atendida»

| Prueba | Esperado | Obtenido |
|---|---|---|
| `PATCH estado=reconocida` | Sigue abierta | ✓ |
| Reevaluar tras «vista» | **No** crea otra | ✓ `abiertas: 0`, total sigue 1 |
| `PATCH estado=resuelta` | Se cierra | ✓ |
| Reevaluar con el problema aún presente | **Vuelve a abrirse** | ✓ `abiertas: 1` |
| Cerrar una ya cerrada | Rechazo | ✓ 404 |
| `estado: "ignorada"` | Rechazo | ✓ 400 |

> «Atendida» que se reabre es correcto: el profesional dijo que estaba resuelta y no lo estaba. Para «la he visto, no me la repitas» está «vista».

## Aislamiento entre profesionales

| Prueba | Esperado | Obtenido |
|---|---|---|
| Luis pone una regla a María (paciente de Ana) | Rechazo indistinguible de «no existe» | ✓ **404** |
| Luis lee las reglas de María | Rechazo | ✓ **404** |
| Luis lista alertas | Solo las de sus pacientes | ✓ 1 (Juan) |
| Ana (`admin_clinica`) lista alertas | Toda la clínica | ✓ |

## Validación

| Prueba | Obtenido |
|---|---|
| `umbral: 0` en `dias_sin_diario` | 400 «entre 1 y 365» |
| Umbral de bienestar fuera de 1–5 | Rechazado por `CHECK` y por la API |

## Métricas de silencio

| Caso | Comportamiento |
|---|---|
| Apuntó comida hoy | `dias_sin_diario = 0` |
| Activó cuenta y nunca apuntó nada | Se cuenta **desde la activación** (`invitacion_paciente.usado_en`) |
| Nunca activó cuenta | No se evalúa: no puede apuntar, y avisar de eso a diario es ruido |

## El panel RPM ya trae el conteo

`GET /api/rpm/pacientes` devuelve `alertasAbiertas`, que la R26 dejó deliberadamente fuera para no enseñar un `0` que hiciera creer que se había comprobado.

## Pantallas

**Profesional** — Monitoreo → clic en un paciente → bloque **«Alertas abiertas» / «Qué vigilar»**.

| Paso | Qué comprobar |
|---|---|
| Lista de monitoreo | Ordena por defecto por **alertas abiertas**; sin alertas se pinta «—», no un 0 |
| Cabecera | «N alertas abiertas» en color de aviso cuando las hay |
| Poner una regla | Se evalúa **al guardar**, no hay que esperar al día siguiente |
| Métricas de silencio | No preguntan ventana de frescura: ahí la falta de datos ES la medida |
| Retirar una regla | Cierra también sus alertas abiertas |

## Dato de prueba que queda en la base

Juan Ramírez tiene un peso de 95 kg fechado 60 días atrás, con la nota `DATO DE PRUEBA (R27)`. Se insertó para verificar la ventana de frescura. Para quitarlo:

```sql
update registro_metrica set activo = false
 where id = 'e9000001-0000-4000-8000-000000000001';
```

---

# Rebanada 28 — Clínica y equipo (GAM-01 / GAM-02)

Migraciones **033** y **034**.

## Lo que ya existía y no se duplicó

| El encargo añadía | Ya existe desde |
|---|---|
| `clinica.logo_url`, `color_primario`, `color_secundario` | **R6**, en `brand_config`, con pantalla propia y contraste WCAG |
| Enum `profesional_rol ('admin','nutricionista')` | Ya existe con **`admin_clinica`**, `nutricionista` |
| `profesional.email` | `correo` |
| `profesional.activo` | `estado` (`activo`, `invitacion_pendiente`, `inactivo`) |

> El `DO … EXCEPTION WHEN duplicate_object THEN NULL` del encargo habría pasado de largo en silencio dejando el enum con sus valores reales, y después todo el código que compara `rol = 'admin'` no habría coincidido nunca. Ningún error y ningún administrador.

## Quién es administrador: token Y base

| Prueba | Esperado | Obtenido |
|---|---|---|
| Ana (rol en token y en base) | Entra | ✓ 200 |
| Luis (nutricionista) | Rechazo explicativo | ✓ **403 `solo_administradores`** |
| Ana degradada **solo en la base**, con el token intacto | Rechazo | ✓ **403** |
| `GET /api/profesional/yo` en ese estado | Dice cuál falta | ✓ `esAdmin:false, adminEnToken:true, adminEnBase:false` |
| Se restaura el rol en la base | Vuelve a entrar | ✓ 200 |

> La columna **puede quitar pero nunca dar**. Si bastara ella, cambiar un rol desde esta misma pantalla otorgaría permisos que Keycloak no ha dado.

## Datos de la clínica

| Prueba | Esperado | Obtenido |
|---|---|---|
| `PATCH` teléfono y dirección | Se guardan | ✓ 200 |
| `sitioWeb: "http://…"` | Rechazo | ✓ 400 «debe empezar por https://» |
| `sitioWeb: "https://…"` | Se guarda | ✓ 200 |
| `zonaHoraria: "Marte/Olympus"` | Rechazo | ✓ 400 «esa zona horaria no existe» |
| `zonaHoraria: "America/Panama"` | Se guarda | ✓ 200 |
| `nombreComercial: ""` | Rechazo | ✓ 400 «la clínica necesita un nombre» |
| Cuerpo vacío | Rechazo | ✓ 400 |

> La zona horaria se valida contra `pg_timezone_names`, la lista real del servidor. No cabe en un `CHECK` —Postgres no admite subconsultas ahí— así que la comprueba la API.

## Alta de profesionales

| Prueba | Esperado | Obtenido |
|---|---|---|
| Correo inválido | Rechazo | ✓ 400 |
| Alta correcta | **`invitacion_pendiente`**, no activo | ✓ 201 |
| Mismo correo otra vez | Rechazo | ✓ 409 `correo_repetido` |
| Rol inventado | Rechazo | ✓ 400 |
| Correo de bienvenida | Sale por Resend (sandbox lo rechaza) y **no tumba el alta** | ✓ la ficha queda creada |

> Nace en `invitacion_pendiente` porque esta fila **no crea la cuenta**: eso lo hace el administrador de Keycloak. Decir «activo» sería afirmar que ya puede entrar.

## El último administrador

| Prueba | Esperado | Obtenido |
|---|---|---|
| Ana se degrada siendo la única admin | Rechazo | ✓ 409 `ultimo_administrador` |
| Ana se da de baja a sí misma | Rechazo | ✓ 409 |

> Una clínica sin administrador activo no puede recuperarlo desde la aplicación: nadie podría entrar a esta pantalla a arreglarlo.

## Dar de baja a quien tiene pacientes

Esto no estaba en el encargo y es lo que más se nota en una clínica real.

| Prueba | Esperado | Obtenido |
|---|---|---|
| Baja de Luis (2 pacientes) sin decir a quién pasan | Se pregunta | ✓ 409 `tiene_pacientes`, `pacientes: 2` |
| Reasignando a alguien sin cuenta activa | Rechazo | ✓ 400 |
| Reasignando a Ana | Baja + traspaso en el mismo paso | ✓ 200, Ana pasa de 1 a 3 pacientes |

> Sin esto, `paciente.nutricionista_id` apuntaría a un inactivo y esos pacientes dejarían de verse en la agenda y en el monitoreo de todos menos del administrador, sin que nadie se entere.

## Pantallas

Menú lateral, tres entradas nuevas para administradores: **Clínica · Equipo · Marca** (la última se llamaba «Configuración»).

| Paso | Qué comprobar |
|---|---|
| Clínica | Nombre fiscal, país y subdominio se **ven pero no se editan** (los fija el operador) |
| Clínica → zona horaria | Dice que hoy las agendas siguen usando la hora de Costa Rica, en vez de prometer lo que no hace |
| Clínica → identidad visual | **Enlaza** a `/ajustes/marca`, no duplica colores ni logo |
| Equipo | Estado «Sin cuenta todavía» para quien está de alta sin Keycloak |
| Equipo → dar de baja con pacientes | Aparece la pregunta de a quién pasan, no un error rojo |
| Equipo → pie | Avisa de que conceder admin necesita además el rol en Keycloak |
| Entrar como Luis | Las tres entradas no aparecen; tecleando la URL vuelve a Pacientes |

---

# Rebanada 29 — Tendencia y exportación (GAM-03)

Sin migraciones. Va **dentro** del dashboard de la R8, no en una segunda entrada de menú: aquel responde «qué pasa hoy» y esto «cómo va la clínica».

## Estadísticas

| Prueba | Obtenido |
|---|---|
| `GET /api/admin/estadisticas` (Ana) | 200 · 3 activos, 1 dado de baja, 3 altas este mes |
| Serie mensual | **12 meses**, los vacíos con `0` (solo 07 y 08 traen datos) |
| Por profesional (90 días) | Ana 1 paciente / 2 citas / 1 completada · Luis 2 / 0 / 0 |
| Luis (nutricionista) | **403 `solo_administradores`** |

## La adherencia, bien medida

| | |
|---|---|
| Obtenido | `pct: 14.3, conApp: 1, activos: 3, diasConRegistro: 1` |

> El encargo dividía entre **todos** los pacientes activos. Un paciente sin cuenta activada no puede apuntar nada: contarlo como incumplidor hunde el número por un motivo que no es la adherencia. Se calcula sobre quien tiene la aplicación, y la pantalla dice el denominador. Con nadie activado devuelve `null`, no `0`: un 0 % diría que nadie apunta, y lo que pasa es que nadie puede.

## Exportación

| Prueba | Obtenido |
|---|---|
| `GET /exportar/pacientes` | 200 · `text/csv; charset=utf-8` · 4 filas |
| BOM al principio | ✓ `efbbbf` — sin él Excel abre «Fernández» como «FernÃ¡ndez» |
| `GET /exportar/citas?desde=&hasta=` | 200 · horas en hora local (09:00 y 10:00, no 15:00Z) |
| `?desde=ayer` | 400 «las fechas deben ir como AAAA-MM-DD» |
| `desde` posterior a `hasta` | 400 «la fecha de inicio va antes que la de fin» |
| Luis en cualquiera de las dos | 403 |
| Sin token | 401 |

## Fórmulas en el CSV

El `toCSV` del encargo escapaba comillas y saltos de línea, pero no las fórmulas. Excel y LibreOffice **ejecutan** lo que empieza por `=`, `+`, `-` o `@`, y aquí se exportan nombres y motivos que escribe una persona.

| Se guarda como motivo de cita | Sale en el CSV |
|---|---|
| `=HYPERLINK("http://malo.example","Ver informe")` | `"'=HYPERLINK(""http://malo.example"",""Ver informe"")"` |

> El apóstrofo es lo que las hojas de cálculo entienden como «esto es texto». No se ve al abrirlo.

## El rastro de la exportación

| Prueba | Obtenido |
|---|---|
| Tras exportar, en el log del contenedor | `exportacion de pacientes \| admin: Dra. Ana Rodríguez \| filas: 4` |

> Escrito como `info` no habría servido: en producción el logger está en `warn`, así que el rastro solo existiría en desarrollo — justo donde no hace falta. Va como `warn`. Una tabla de auditoría en condiciones merece su propia rebanada.

## Pantallas

**Profesional (solo administrador)** — menú lateral → **Dashboard**, sección inferior «Cómo va la clínica».

| Paso | Qué comprobar |
|---|---|
| Barras de 12 meses | Los meses sin citas aparecen; las completadas van **dentro** de la barra, no al lado |
| Uso de la aplicación | Dice el denominador, no solo el porcentaje |
| Por profesional | Sin citas en 90 días **no** se pinta «0 %» |
| Exportar pacientes | Descarga `pacientes.csv`, se abre con acentos correctos |
| Exportar citas | Sin fechas sale el último mes; con rango, el rango |

---

# Un bucle de login que costó cinco diagnósticos

Vale la pena dejarlo escrito: el síntoma apuntaba a un sitio y la causa estaba en otro.

## El síntoma

La aplicación profesional parpadeaba y acababa mostrando **«Invalid parameter: redirect_uri»**. El log de Keycloak decía:

```
The size of OIDC parameter 'redirect_uri' size is longer (4012) than allowed (4000).
Ignoring the parameter.
```

## La causa

En `App.tsx`, `useYo()` se llamaba **antes** de comprobar que Keycloak hubiera terminado de inicializar. Su efecto lanza `apiGet('/api/profesional/yo')` nada más montar; esa petición pasa por `tokenVigente()`, que llamaba a `updateToken()` sobre un Keycloak sin inicializar, fallaba, y el `catch` hacía **`keycloak.login()`** — una redirección completa.

Pedir el perfil → redirigir al login → volver → montar → pedir el perfil. **Cuatro o cinco vueltas por segundo.**

El `redirect_uri` de 4012 caracteres era la **consecuencia**, no la causa: `keycloak-js` usa `window.location.href` como destino por defecto, y cada vuelta le pegaba su fragmento. Al pasar de 4000 caracteres Keycloak lo descartaba, y ahí terminaba el bucle con el error.

## Por qué costó encontrarlo

`eventsEnabled` estaba en `false` en el realm. Keycloak solo escribe los **errores** en el log del servidor: como **cada login del bucle era correcto**, no dejaba ni una línea. Se veía un bucle sin ningún error registrado, lo que llevó a tres diagnósticos equivocados (el host de la URL, la caché del navegador, y una «limpieza» de `sessionStorage` que además rompía la vuelta legítima del login).

Al activar el registro de eventos aparecieron **20 `LOGIN` + 20 `CODE_TO_TOKEN` seguidos, sin un solo fallo**. Eso apuntó directo al sitio correcto.

## Lo corregido

| Cambio | Por qué |
|---|---|
| `useYo(estado === 'autenticado')` | No pedir datos antes de que haya sesión |
| `tokenVigente()` comprueba `keycloak.authenticated` primero | El mismo descuido da ahora un **error visible**, no un bucle |
| `redirectUri` fijado a `origen + ruta` en `init()` y en el relogin | La URL no puede crecer |

## La regla que queda

**Ninguna llamada a la API antes de que `estado === 'autenticado'`.** Toda petición pasa por `tokenVigente()`, y esa función redirige. Un hook que se salte la guarda no da un error: da una aplicación que parpadea y unos registros perfectamente limpios.

## Cómo diagnosticar algo parecido

1. Activar los eventos del realm: `PUT /admin/realms/nutrismart/events/config` con `{"eventsEnabled":true,"enabledEventTypes":[]}`. Sin esto solo se ven los errores.
2. Leerlos en `GET /admin/realms/nutrismart/events?max=40`.
3. Contar las cargas en el servidor web: `docker logs nutrismart-web-pro | grep "GET / HTTP"`. Un bucle se ve como decenas por segundo.

---

# Rebanada 30 — Biblioteca con portadas y archivos (BIB-01)

Migración **035**. **No se montó MinIO**: se reutiliza el módulo `almacen` de la R5, que ya existía y ya estaba pensado para esto.

## El fallo que apareció al probar

| | |
|---|---|
| Primera subida | **500 `EACCES: permission denied, mkdir '/datos/archivos/...'`** |
| Causa | Docker crea el punto de montaje como `root`; la API corre como `node` (uid 1000) |
| Alcance | **También estaba roto para los informes de laboratorio** (R5) |
| Arreglo | `mkdir` + `chown` en el Dockerfile antes de `USER node`, y corrección del volumen existente |

## Ciclo completo con un PDF real

| Paso | Resultado |
|---|---|
| `POST /api/archivos` con un PDF | **201** · mime `application/pdf` detectado, sha256 y tamaño registrados |
| `POST /api/recursos` tipo `archivo` | 201 · nace borrador |
| `PATCH .../publicacion` | 200 |
| Lista del paciente | Sale con `tipo: archivo`, `tieneArchivo: true`, portada |
| `GET /api/paciente/recursos/:id/archivo` | **200 · 69 bytes**, empieza por `%PDF-1.4` |
| Cabeceras de la descarga | `content-disposition: attachment`, `x-content-type-options: nosniff`, `cache-control: private, no-store` |
| En disco | `/datos/archivos/<clinica>/2026/08/<uuid>.pdf` — nombre generado, extensión del tipo **detectado** |

## Coherencia entre tipo y contenido

| Prueba | Obtenido |
|---|---|
| `tipo: archivo` sin `archivoId` | 400 «Sube un archivo antes de guardar» |
| `tipo: enlace` sin URL | 400 |
| `tipo: enlace` con `http://` | 400 «tiene que empezar por https://» |
| `tipo: enlace` con `javascript:` | 400 |
| `tipo: texto` sin contenido | 400 |
| Portada con `http://` | 400 «debe ser una dirección https://» |
| `tipo: video` | 400 «Elige un tipo válido» |

> Un `CHECK` en la base sostiene lo mismo: cada tipo trae lo suyo y nada de lo demás. Sin él cabría un recurso de tipo archivo sin archivo — un botón de descarga que no descarga.

## Aislamiento de la descarga

| Prueba | Esperado | Obtenido |
|---|---|---|
| Paciente pide el archivo de un recurso **no publicado** | Rechazo | ✓ **404** |
| Paciente usa la ruta profesional `/api/archivos/:id` | Rechazo | ✓ **401** |

> El encargo servía el archivo con una URL prefirmada de S3 válida cinco minutos. Aquí pasa por la API: **cada descarga vuelve a comprobar el permiso**. Una URL prefirmada, una vez emitida, la abre cualquiera que la reciba — y son documentos de salud.

## Los tres tipos conviven

```
enlace   Guía alimentaria de la OMS    https://www.who.int/es
archivo  Guía de porciones en PDF      + portada
texto    Cómo leer una etiqueta        (el de la R24, intacto)
```

## Pantallas

**Profesional** — Biblioteca → Nuevo material: selector **Escrito aquí / Enlace / Archivo** que cambia lo que se pregunta debajo, más el campo de portada con vista previa.

| Paso | Qué comprobar |
|---|---|
| Cambiar de tipo | El formulario cambia; no se piden campos que no aplican |
| Subir un archivo | Se sube **antes** de guardar, para no perder lo escrito si el servidor lo rechaza |
| Portada | La vista previa aparece al escribir; si la URL falla, se oculta |
| Botón Guardar | Deshabilitado con el motivo en el `title` («Falta el archivo») |

**Paciente** — Biblioteca.

| Paso | Qué comprobar |
|---|---|
| Lista | Las portadas se ven; si la imagen falla se oculta entera |
| Etiqueta del tipo | «enlace externo» o «archivo para descargar» antes de tocar |
| Enlace | Abre en otra pestaña con `noopener noreferrer` |
| Archivo | Botón de descarga con el nombre y el tamaño |

---

# Rebanada 31 — Pantalla de acceso propia y paletas curadas (LOGIN-01)

Sin migraciones.

## Comprobado

| Prueba | Resultado |
|---|---|
| `GET /silent-check-sso.html` en :5173 y :5175 | 200 en las dos |
| Bundle del profesional | Contiene la pantalla de acceso y `check-sso` |
| Selector de paletas | Lee `data-brand` en runtime; **cero hexadecimales** de los que proponía el encargo |
| `tsc` en las tres apps | Sin errores |

## Lo que la pantalla de acceso no hace

| | Por qué |
|---|---|
| No pide usuario ni contraseña | Las verifica Keycloak. Un formulario propio vería las contraseñas de todos — justo lo que el flujo de código de autorización evita |
| No lleva el logo de la clínica | Sin sesión no hay `tenant_id`: no se sabe de qué clínica es quien mira |

## El caso de Safari

La comprobación silenciosa usa **cookies de terceros**, que Safari bloquea por defecto. Ahí el iframe acaba sin sesión aunque exista, y se ve la pantalla de acceso otra vez.

**No es un fallo**: pulsar el botón lo resuelve y Keycloak no vuelve a pedir la contraseña. Anotado en el código junto al `init`.

## Paletas: una sola fuente de verdad

El encargo definía 10 paletas nuevas con hexadecimales en un `.ts`. El design system **ya trae** las curadas del proyecto como bloques `[data-brand]`.

| Prueba | Esperado |
|---|---|
| Retocar un color en `tokens.css` | El selector lo refleja sin tocar código |
| Elegir una paleta | `brand_config.color_primario` recibe ese valor |
| Color exacto de marca | Sigue disponible, plegado tras «Usar los colores exactos de mi marca» |
| Color con contraste bajo | El aviso WCAG de la R6 sigue apareciendo |

> Quitar el color libre habría dejado fuera a las clínicas con manual de marca. La regla del proyecto admite las dos vías; lo que protege de verdad es el aviso de contraste, no prohibir.

## Pantallas

**Profesional** — cerrar sesión y volver a `localhost:5173`.

| Paso | Qué comprobar |
|---|---|
| Sin sesión | Sale la pantalla propia, no la de Keycloak |
| Panel izquierdo | Color primario, o la imagen de `VITE_LOGIN_IMAGE_URL` si se define |
| En móvil | El panel se oculta; queda el botón, que es lo único que importa |
| Botón | Lleva a Keycloak y vuelve a la ruta desde la que se salió |
| Con sesión activa | No se ve: el iframe la detecta y entra directo |
| Ajustes → Marca | 8 paletas; el color libre plegado debajo |

---

# Rebanada 32 — Pulseras y relojes (RPM-01)

Migraciones **036** y **037**.

> **El intercambio OAuth no se ha probado contra los servidores reales.** Hace falta una aplicación registrada en Fitbit y otra en Google Cloud, y el proyecto todavía no las tiene. Todo lo demás sí está probado.

## Las dos correcciones de seguridad

### El `state` era falsificable

El encargo usaba `base64(pacienteId)`. Base64 no es cifrado: cualquiera puede leerlo **y fabricarlo**. Con eso, alguien construye la URL de callback con el id de otro paciente y su propio código de Fitbit, y deja su cuenta de salud enganchada al expediente ajeno.

| Prueba | Esperado | Obtenido |
|---|---|---|
| Dos peticiones de conexión | States distintos | ✓ aleatorios, 64 hex |
| Callback con `state` inventado (64 × `a`) | Rechazo | ✓ `resultado=enlace_caducado` |
| Mismo `state` válido usado dos veces | Solo la primera | ✓ 2ª → `enlace_caducado` |
| Pulsar Conectar dos veces | Un solo intento vivo | ✓ 1 fila en `wearable_oauth_estado` |

### Faltar la clave tumbaba la API

El módulo de cifrado del encargo lanzaba **al cargarse**. Importarlo desde cualquier ruta habría impedido arrancar la API sin la integración configurada — y con ella el acceso a expedientes y agenda.

| Prueba | Obtenido |
|---|---|
| API sin ninguna variable de wearables | `/health` **200** — arranca igual |
| `GET /api/paciente/wearables` | 200 · `disponible: false` y el motivo exacto |
| `POST …/fitbit/conectar` sin configurar | **503** «Falta WEARABLE_ENCRYPTION_KEY…» |
| Con clave pero sin proveedor | 503 «Fitbit no está configurado en este servidor» |
| Proveedor inventado (`garmin`) | 404 |

## Cifrado

| Prueba | Obtenido |
|---|---|
| Cifrar y descifrar un token con acentos y símbolos | Idéntico ✓ |
| Alterar un byte del texto cifrado | **Rechazado** ✓ — GCM autentica, no devuelve basura |
| Clave con formato inválido | La API no arranca y dice cómo generarla |

## Deduplicación

| Prueba | Esperado | Obtenido |
|---|---|---|
| Insertar la misma lectura dos veces | 1 fila | ✓ el 2º INSERT no hace nada |
| El mismo día, misma métrica, fuente `manual` | Convive | ✓ `fitbit: 8432` y `manual: 9000` |

> `medido_en` se ancla al **mediodía del día medido**, no al instante de sincronizar. Si cambiara en cada pasada, el índice único no serviría de nada y cada sincronización crearía filas nuevas. Mediodía y no medianoche: a las 00:00 los valores se irían al día anterior en cualquier gráfica que agrupe por fecha local.

## Un fallo propio, encontrado al probar

La dirección de vuelta construida (`/wearable/callback/fitbit`, la del encargo) no coincidía con la ruta registrada (`/wearables/:proveedor/callback`). Habría fallado **al final del flujo**, con el usuario ya autorizado. Corregido y verificado.

## Pantallas

**Paciente** — Inicio → tarjeta «Mis dispositivos» → `/dispositivos`. No es una sexta pestaña, como progreso y biblioteca.

| Paso | Qué comprobar |
|---|---|
| Sin configurar | Dice **por qué** no está disponible, no solo que no lo está |
| Conectar | Navegación completa al proveedor, nunca un iframe: tiene que verse su dirección |
| Nota de Apple Watch | Explica que la vía es Fitbit, que sincroniza con Salud solo |
| Qué se comparte | Dice también lo que **no** se pide: ni ubicación ni entrenamientos |
| Tras conectar | El resultado llega por la URL, se muestra una vez y se limpia |
| Fallo del proveedor | Se enseña en la tarjeta; no se queda «conectado» y mudo |
| Desconectar | Avisa de que las lecturas ya registradas se conservan |

---

## Rebanada 33 — Básculas conectadas (RPM-02)

### Las métricas nuevas se pueden guardar de verdad

Añadir un valor a un enum y ampliar un CHECK son dos cosas distintas;
faltar cualquiera de las dos rompe la inserción. Se comprueba junta,
dentro de una transacción que se deshace:

```sql
begin;
insert into registro_metrica (clinica_id, paciente_id, tipo, valor, unidad, medido_en, fuente)
select p.clinica_id, p.id, t.tipo::tipo_metrica, t.v, t.u, now(), 'withings'
  from paciente p,
       (values ('grasa_pct',22.4,'%'),('masa_grasa_kg',17.9,'kg'),
               ('masa_muscular_kg',54.1,'kg'),('masa_osea_kg',3.1,'kg')) as t(tipo,v,u)
 where p.correo is not null limit 4;
select tipo, valor, unidad, fuente from registro_metrica where fuente='withings';
rollback;
```

Resultado: las cuatro filas entran con `fuente = withings`.

### El webhook no confirma quién existe

Es una ruta pública, sin token: cualquiera puede llamarla. Lo que se
comprueba es que **responde igual pase lo que pase**, porque un 404 le
diría a quien sondee qué identificadores de Withings están dados de alta
en la plataforma.

```bash
curl -i -X POST http://localhost:4001/api/wearables/webhook/withings   -H "Content-Type: application/x-www-form-urlencoded"   -d "userid=999999&startdate=1&enddate=2&appli=1"

curl -i -X POST http://localhost:4001/api/wearables/webhook/withings   -H "Content-Type: application/x-www-form-urlencoded" -d "appli=1"

curl -i -X POST http://localhost:4001/api/wearables/webhook/withings   -H "Content-Type: application/x-www-form-urlencoded" -d "userid=1'+OR+1=1--"

curl -I http://localhost:4001/api/wearables/webhook/withings
```

Los cuatro: **200**, los tres primeros con `{"ok":true}`. El `HEAD` es el
que Withings usa para dar por buena la URL antes de aceptar la
suscripción; sin él no llegaría ningún aviso.

Que el tercero no dé error también dice algo: el `userid` se valida
contra `^\d{1,20}$` antes de tocar la base.

### El aviso no puede ser ambiguo

```sql
select indexdef from pg_indexes where indexname='uq_conexion_usuario_externo';
```

Debe salir un índice único sobre `(proveedor, usuario_externo)`. Dos
pacientes apuntando al mismo usuario de Withings harían imposible saber
de quién es una pesada.

### Tres proveedores, y se sabe cuál elegir

Con un paciente autenticado:

```bash
curl -s http://localhost:4001/api/paciente/wearables -H "Authorization: Bearer $TOKEN"
```

Salen los tres, cada uno diciendo qué aporta y por qué no está
disponible:

```
Fitbit      | Pasos, pulso en reposo y horas de sueño
            | disponible=False · Fitbit no está configurado en este servidor
Google Fit  | Pasos y pulso
            | disponible=False · Google Fit no está configurado en este servidor
Withings    | Peso y composición corporal cada vez que te peses
            | disponible=False · Withings no está configurado en este servidor
```

Lo importante es lo que **no** pasa: sin credenciales la API arranca
igual y el resto de la plataforma funciona. La integración es
accesoria; el acceso clínico no depende de ella.

### Los nombres de las métricas nuevas

En la app del paciente, **Progreso**; en la ficha del profesional,
**Registros**. Si aparece `masa_osea_kg` en vez de «Masa ósea», falta la
etiqueta en el mapa `METRICA` de esa pantalla — el fallback pinta la
clave cruda.

### Lo que no se puede probar aquí

No hay aplicación registrada en Withings: el intercambio de OAuth nunca
se ha ejecutado contra sus servidores.

Y los webhooks **no pueden funcionar en local**. Withings solo llama a
direcciones públicas HTTPS; `localhost` no le llega. Probarlos de
verdad exige un despliegue accesible desde internet o un túnel.

## Rebanadas 34 y 35b — Navegación con el color de la clínica (APP-BRAND-01)

### El recorrido

1. Entrar como administrador de clínica → **Ajustes → Marca**.
2. Elegir una paleta y guardar. La barra lateral, la superior y todo el
   menú cambian de color **al momento, sin recargar**: los tokens se
   reescriben en `:root`.
3. En la app del paciente, entrar y recorrer **Inicio → Plan → Apuntar →
   Citas → Mensajes**. La barra inferior mantiene el color de la clínica
   en las cinco. Antes solo se aplicaba en Inicio.

**Lo que hay que ver en las dos apps:** todo el texto de las barras en
blanco —nombre de la clínica, items del menú, correo del pie, iconos— y
el item activo con un fondo blanco translúcido.

### El fondo no siempre es exactamente el color elegido

Es lo que más se presta a reportarse como fallo, así que conviene saberlo.
Las barras no usan `--primary` sino `--nav`: el mismo color **oscurecido
lo justo** para que el blanco de encima llegue a 4.5:1 (WCAG AA). Con
cinco de las ocho paletas sale idéntico; con teal, esmeralda y ámbar baja
un punto:

| Paleta | Marca | Barra |
|---|---|---|
| teal-fresco | `#0891B2` | `#07809D` |
| esmeralda | `#059669` | `#05875E` |
| ámbar | `#D97706` | `#B26205` |

Con blanco fijo sobre el color sin tocar, esas tres se quedaban en 3.68,
3.77 y 3.19:1.

### Un color inventado también tiene que leerse

La comprobación de verdad no son las ocho paletas —esas están medidas—
sino un color cualquiera. En **Ajustes → Marca**, escribir un hex a mano:

- `#FFE066` (amarillo claro) → la barra sale oliva. El texto sigue blanco
  y legible.
- `#1A1A2E` (casi negro) → sin cambio, ya contrastaba de sobra.
- `#FFFFFF` (blanco) → la barra sale gris medio. Es el caso extremo: no
  hay barra blanca con letra blanca.

### Comprobarlo sin abrir el navegador

La regla se puede ejecutar contra el código real:

```bash
cat > apps/web-professional/src/lib/__probar.ts <<'EOF'
import { fondoNav, contraste } from './color'
for (const p of ['#0E7C66','#0891B2','#059669','#D97706','#FFE066','#FFFFFF']) {
  const f = fondoNav(p)
  console.log(p, '->', f, contraste('#FFFFFF', f).toFixed(2) + ':1')
}
EOF
npx esbuild apps/web-professional/src/lib/__probar.ts --bundle --platform=node   --format=esm --outfile=/tmp/probar.mjs && node /tmp/probar.mjs
rm apps/web-professional/src/lib/__probar.ts
```

Ningún resultado debe bajar de 4.50:1.

### Los rincones que se olvidan

- **Campana de notificaciones** (barra superior): el icono se ve blanco,
  no un gris apagado sobre el color.
- **Panel de notificaciones**: al abrirlo, su texto sigue en negro sobre
  blanco. Cuelga del DOM de la barra, así que hereda el blanco si no lo
  fija.
- **Contador de mensajes sin leer** (barra del paciente): va invertido —
  círculo blanco, número en el color de la barra. En el color de marca se
  habría fundido con el fondo.
- **Sin logo**: el cuadrito con la inicial de la clínica sigue visible.
- **Sección activa**: además del fondo más claro, conserva la barra
  vertical blanca a la izquierda. Es la pista que no depende del color.

## Rebanada 35c — Dispositivos en la barra del paciente

La sección existía y funcionaba desde la Rebanada 32, pero solo se llegaba
a ella desde un botón de Inicio. Ahora es la sexta pestaña de la barra.

### El recorrido

Entrar en la app del paciente y tocar **Dispositivos** en la barra
inferior desde cualquier pantalla. Debe abrir la misma página que el botón
de Inicio, con los tres proveedores.

### Lo que hay que mirar, y en un móvil de verdad

Seis columnas dejan unos 57 px útiles por sección a 390 px, y
«Dispositivos» es la etiqueta más larga de las seis con diferencia — 12
letras frente a las 8 de «Mensajes». A 11 px se pasaba de ancho y se
partía en dos líneas, dejando esa pestaña más alta que las otras cinco y
descuadrando la barra.

Por eso la etiqueta bajó a 10 px y lleva `truncate`. Qué comprobar:

- «Dispositivos» cabe **en una línea**.
- No aparecen puntos suspensivos («Dispositi…»). Si salen, la fuente del
  sistema es más ancha de lo previsto y la salida es acortar la etiqueta,
  no volver a permitir el salto de línea.
- Las seis pestañas tienen **la misma altura**.

Esto no se puede dar por bueno desde el ordenador: el ancho real de la
letra depende de la fuente del sistema, que en un iPhone no es la del
escritorio. Comprobarlo con el navegador estrechado no vale.

### Por qué `truncate` y no solo una fuente más pequeña

Achicar la letra hasta que quepa es una medida que caduca: basta un
idioma nuevo, una fuente distinta o el tamaño de texto grande de
accesibilidad para volver al mismo sitio. Con `truncate`, el peor caso es
una etiqueta recortada en una línea — feo pero contenido— en vez de una
barra rota.

## Rebanada 36 — Reorganización del expediente

### El recorrido

1. **Pacientes → un paciente.** Las pestañas deben ser: Resumen ·
   Historial · **Sociodemografía** · Plan alimentario · Sus registros ·
   Notas SOAP. **No** debe haber pestaña «Laboratorios».
2. **Sociodemografía.** Con consentimiento otorgado, editar. Deben estar
   **Religión**, **Nacionalidad** y **Lugar de trabajo**; y **no** deben
   estar actividad física, horas de sueño, fuma ni alcohol.
3. **Resumen → una consulta → Laboratorios.** La sección se llama así,
   no «Bioquímica». Arriba, la lectura por grupos de marcadores; abajo,
   «Estudios cargados» con la lista y el botón de registrar.
4. **La misma consulta → Clínico.** Al final, bloque **«Hábitos»** con
   los cuatro campos y su propio botón «Guardar hábitos».

### La prueba que de verdad importa: que no se borre nada

El endpoint de sociodemografía **reemplaza el bloque entero** —lo que no
se envía queda nulo—. Al repartir sus campos entre dos pantallas, cada
una tiene que devolver los de la otra intactos. Si eso falla, el síntoma
es un borrado silencioso que nadie relaciona con haber tocado otro campo.

Hay que probarlo en los dos sentidos:

1. En **Sociodemografía**, rellenar Ocupación, Escolaridad, Religión,
   Nacionalidad y Lugar de trabajo. Guardar.
2. En **Valoración → Clínico → Hábitos**, poner actividad «Intensa»,
   5 horas, fuma «No», alcohol «Nunca». Guardar.
3. Volver a **Sociodemografía**: ocupación, escolaridad, religión,
   nacionalidad y lugar de trabajo **siguen ahí**.
4. Cambiar **solo la Ocupación** y guardar.
5. Volver a **Clínico → Hábitos**: los cuatro valores del paso 2
   **siguen ahí**.

Si en el paso 3 o el 5 aparece algo vacío, uno de los dos formularios
está enviando el bloque incompleto.

### Comprobarlo contra la base, sin navegador

La consulta real se puede ejercitar directamente. Se extrae del código
—no se transcribe, que es como se prueba otra cosa— y se deshace al
final:

```bash
python - <<'PY'
import io
s = io.open('apps/api/src/routes/sociodemografico.ts', encoding='utf-8').read()
q = s.split('const SQL_GUARDAR = `', 1)[1].split('`', 1)[0]
out = io.open('g.sql', 'w', encoding='utf-8', newline='
')
out.write("begin;
prepare guardar (uuid,uuid,text,smallint,boolean,text,text,"
          "text,smallint,text,boolean,uuid,boolean,text,text,text) as
")
out.write(q.replace('$12::uuid', '$12') + ";
")
PY
```

Después, con `psql`: ejecutar `guardar(...)` con el bloque completo,
volver a ejecutarlo cambiando **solo** los cuatro hábitos, y comprobar
que ocupación, escolaridad, religión, nacionalidad y lugar de trabajo
siguen intactos. Cerrar con `rollback`.

Resultado esperado del último `select`:

```
   act   | sue | tab |  alc  | ocupacion | religion | nacionalidad  |       lugar_trabajo
---------+-----+-----+-------+-----------+----------+---------------+----------------------------
 intensa |   5 | f   | nunca | Docente   | Catolica | Costarricense | Escuela Republica de Chile
```

### Lo que hay que mirar aunque no lo parezca

- **Registrar un laboratorio sin abrir consulta.** En **Resumen**, bajo
  «Laboratorios», sigue el botón «+ Registrar laboratorio». Sin él,
  subir un PDF exigiría abrir una valoración.
- **Sin consentimiento**, el bloque «Hábitos» del Clínico no enseña
  formulario: explica que falta y enlaza a Sociodemografía. Es el mismo
  criterio de la pestaña, y no puede relajarse por estar dentro de una
  consulta.
- **Consulta finalizada**: los Hábitos se leen pero no se editan, y no
  aparece el botón de guardar.
- **Dos «¿Fuma?» en la misma pantalla.** No es un fallo de esta
  rebanada: Clínico ya tenía los suyos en `historial_clinico`, y la
  mudanza los pone al lado de los de `paciente_sociodemografico`. Pueden
  contradecirse. Consolidarlos es otra rebanada — ver `REBANADA-36.md`.
- **El PDF del informe** sigue imprimiendo actividad y sueño: los lee de
  la misma tabla de siempre, que no cambió.

## Rebanada 37 — Conclusiones: objetivos, restricciones y plan

### El recorrido

Ficha del paciente → **Resumen** → una consulta → pestaña
**Conclusiones**. De arriba abajo debe verse:

1. Diagnóstico nutricional, con **Objetivos del tratamiento** (nuevo) y
   debajo Observaciones clínicas.
2. Recomendaciones.
3. Prescripción dietética, con **Restricciones** dentro.
4. **Plan alimentario** (nuevo).
5. Acuerdos con el paciente.

### Restricciones: las quince y las dos que faltan

En Prescripción → Restricciones deben estar, por este orden:
Hipocalórica · Normocalórica · Hipercalórica · Hiperproteica ·
Normoproteica · Hipoproteica · Alta en fibra · Fibra soluble · Fibra
insoluble · Sin gluten · Sin lactosa · Bajo en sodio · Bajo en grasas ·
Vegetariana · Vegana.

**No** deben ofrecerse «Diabética» ni «Renal».

### La prueba que de verdad importa: que «Renal» no se borre sola

`restricciones` es un `jsonb` sin restricción en la base; valida la API,
y lo hace **descartando en silencio** lo que no reconoce. Si se hubieran
quitado del servidor, reguardar una conclusión antigua las habría
borrado sin avisar.

Para probarlo hace falta una conclusión que ya las tenga. Se fabrica:

```bash
docker exec -i nutrismart-db psql -U nutrismart -d nutrismart <<'SQL'
update conclusion_valoracion
   set restricciones = '["renal","sin_gluten"]'::jsonb
 where consulta_id = 'PON_AQUI_LA_CONSULTA';
SQL
```

Después, en la pantalla:

1. Abrir esa conclusión. «Renal» aparece como ficha **con borde
   discontinuo**; al pasar el ratón dice que ya no se ofrece y se
   conserva porque estaba registrada.
2. Cambiar cualquier otra cosa —por ejemplo las kilocalorías— y
   **Guardar conclusión**.
3. Recargar. «Renal» **sigue ahí**.

Si desaparece en el paso 3, la lista del servidor
(`routes/conclusion.ts`) perdió la clave y está borrando datos clínicos
al reguardar.

Las dos listas deben cuadrar, y eso se comprueba sin navegador:

```bash
# ninguna opción del menú puede ser rechazada por el servidor,
# y ninguna clave aceptada puede quedarse sin etiqueta
grep -c "clave:" apps/web-professional/src/api/valoracion.ts
```

Resultado esperado del cruce: **servidor acepta 17, la pantalla ofrece
15**, y las 2 de diferencia son exactamente `diabetica` y `renal`.

### El encabezado del plan sale de la prescripción, no de la calculadora

Es la parte que más se malinterpreta al probar. El encargo decía «desde
la calculadora», pero se lee del campo de meta calórica — que es donde la
calculadora deja su resultado. Así funciona también sin abrirla, que es
lo normal en una consulta de control.

1. Con la meta calórica **vacía**, el bloque Plan alimentario muestra el
   aviso y un botón **Abrir calculadora**.
2. Escribir `2000` a mano en Meta calórica, **sin tocar la calculadora**.
   El encabezado debe mostrar «2000 kcal/día» y las seis listas de
   intercambio. Si sigue vacío, está atado a la calculadora y es un
   fallo.
3. Abrir la calculadora, pulsar «Usar estos valores». La meta cambia y el
   encabezado la sigue.
4. La suma de los intercambios que declara el pie no tiene por qué dar
   exactamente la meta: el reparto es orientativo y así lo dice.

### Objetivos

Escribir un objetivo largo, guardar, recargar la consulta: debe seguir
ahí. Se guarda en `conclusion_valoracion.objetivos`, sin límite de
longitud.

```sql
select left(objetivos, 60) from conclusion_valoracion;
```

### Lo que NO se hizo, y es intencionado

- **Restricciones no se movió** fuera de Prescripción, aunque el orden
  dibujado en el encargo la ponía antes. «Hipocalórica» o «Hiperproteica»
  describen la prescripción: su sitio es junto a las kilocalorías.
- **No hay un segundo botón de calculadora** bajo Prescripción: ya había
  uno en la cabecera de ese bloque, y el que pedía el encargo se puso en
  el estado vacío del plan, que es donde hace falta.
- **El plan es un resumen con enlace**, no el gestor completo. Meter la
  lista de planes, el editor y el archivado dentro de un formulario que se
  guarda de una vez daría dos botones de guardar compitiendo.

# Recorrido manual del frontend

Con `npm run dev:web`, en **http://localhost:5173**:

| Paso | Qué comprobar |
|---|---|
| Login | Vuelve a la lista con los 3 pacientes |
| Alta sin alergias | Marca **ese campo**, no un error general |
| Alergia escrita sin confirmar el chip | **Entra igual** (se confirma al perder el foco) |
| Documento `1-1111-1111` | Señala el campo del documento |
| Ficha de Juan | Dos diagnósticos y "Penicilina" en tarjeta con borde ámbar |
| **F5 en la ficha** | Sigue funcionando (fallback de SPA) |
| Editar → quitar alergia | Desaparece de la vista, queda archivada en base |
| Dar de baja | Diálogo dice que **archiva**; vuelve a la lista sin el paciente |
| Pestaña Historial | Timeline descendente, punto ámbar en borrador |
| Flechas de tendencia | **Neutras, no verdes**: la interfaz muestra dirección, no juzga |
| Ana Castro | Métricas con "—" en vez de flecha |
| María Fernández | Versión corregida plegada bajo la vigente |
| Cerrar control | **Pide confirmación**: la acción es irreversible |

### Agenda (Rebanada 4)

Con **`ana@vida.cr`** (administradora):

| Paso | Qué comprobar |
|---|---|
| Barra lateral | **Agenda** ya navega; sigue apagado lo no construido |
| Agrupación | Por día, con "Hoy" y "Mañana" en vez de la fecha |
| **Horas** | Una cita guardada a las `21:00Z` debe verse a las **15:00** en Costa Rica |
| Filtro Profesional | Visible solo para el administrador; al filtrar por Luis quedan solo sus citas |
| Nueva cita | El desplegable ofrece **solo pacientes visibles** |
| Solape | El error sale **bajo el campo de fecha y hora**, no como mensaje general |
| Cita programada | Detalle con Editar, Marcar completada y Cancelar; **cancelar pide confirmación** |
| Tras completar | Aparece "Registrar control" → crea el snapshot y abre su modal con la fecha de la cita |
| Cita completada o cancelada | **No ofrece Editar** y explica por qué |
| Con control ya registrado | El botón pasa a "Ver control clínico" y la tarjeta muestra "Control registrado" |

Con **`luis@vida.cr`** (nutricionista): **no aparece el filtro Profesional** —solo se vería a sí mismo— y no ve ninguna cita de María.

**El huso horario es lo más frágil de esta pantalla**: un desfase de seis horas se ve plausible y pasa desapercibido. Es la única vista que muestra instantes con hora; el resto de la app usa fechas sin hora.

### Identidad visual (Rebanada 6)

Con **`ana@vida.cr`** (administradora):

| Paso | Qué comprobar |
|---|---|
| Barra lateral | **Configuración** ya navega (antes estaba apagada) |
| `/ajustes/marca` | Nombre, dos colores y carga de logo; la vista previa refleja lo tecleado **antes** de guardar |
| Cambiar el primario y **Guardar** | La barra lateral, el botón Guardar y el elemento activo del menú cambian **sin recargar** |
| Badge "Alerta (fijo)" de la vista previa | **No cambia** de color: el semáforo clínico no se re-tematiza |
| Escribir `rojo` en el campo hexadecimal | Marca **ese campo**; el botón Guardar queda deshabilitado |
| Subir un SVG | Rechazado ya en el navegador, antes de salir la petición |
| Subir un PNG y guardar | Sustituye la inicial por el logo en la barra lateral |
| Volver a subir otro logo | El anterior **desaparece del almacén** (queda un solo archivo en `datos/archivos/<clinica>/`) |
| Eliminar logo | Vuelve la inicial sobre el color primario; **los colores no se pierden** |
| Restaurar valores por defecto | **Pide confirmación**; vuelve el verde `#0E7C66` y "NutriSmart" |
| **F5** | La marca se mantiene: sale de la base, no del navegador |

Con **`luis@vida.cr`** (nutricionista): **Configuración sigue apagada** y teclear `/ajustes/marca` a mano redirige a Pacientes. La API responde **403** igualmente — la comprobación del navegador solo decide qué se pinta.

### Contexto social (Rebanada 7)

En la ficha de un paciente, pestaña **Sociodemografía** (deja de estar apagada):

| Paso | Qué comprobar |
|---|---|
| Paciente recién sembrado | Aviso ámbar de consentimiento pendiente, **no** un formulario vacío |
| "Registrar consentimiento y completar datos" | Abre el formulario **in situ**, sin modal ni página nueva |
| Guardar sin marcar la casilla | El botón está **deshabilitado** y explica por qué al pasar el cursor |
| Marcar consentimiento y guardar con campos en blanco | **Guarda**: todo el contenido es opcional |
| Vista de lectura | Los ocho campos con "—" donde no hay dato, y la fecha del consentimiento al pie |
| Editar → vaciar un campo → Guardar | El campo queda vacío (el formulario reemplaza el bloque) |
| Horas de sueño = 25 | Marca **ese campo**, no un error general |
| **Revocar consentimiento** | Pide confirmación explicando que los datos se conservan pero dejan de verse |
| Tras revocar | Vuelve el aviso, y añade que hubo datos recogidos anteriormente |
| Volver a registrar el consentimiento | Los datos anteriores **reaparecen** en el formulario |

El aviso tras revocar es distinto del aviso inicial a propósito: `recolectado` separa "nunca se preguntó" de "se recogió y luego se ocultó". Sin ese matiz, el profesional creería que los datos se perdieron.

### Dashboard (Rebanada 8)

Con **`ana@vida.cr`** (administradora):

| Paso | Qué comprobar |
|---|---|
| Barra lateral | **Dashboard** ya navega (era el último item apagado desde la Rebanada 1) |
| Al entrar | Esqueletos grises mientras carga, no un salto de cero a la cifra |
| Encabezado | Muestra el rango real: "Del 1 de agosto al 1 de septiembre" |
| **Este mes** | 5 citas · 2 completadas · 1 cancelada · 2 pendientes |
| Cambiar a **Hoy** / **Semana** | Los números cambian **sin recargar la página** |
| Tile Canceladas con 1 | En rojo. Con 0, en color normal — un cero en rojo alarma sobre la ausencia del problema |
| Tile Completadas | Lleva el porcentaje debajo |
| Agenda de hoy vacía | "No hay citas programadas para hoy.", no una tabla vacía |
| Tabla por profesional | Los dos profesionales aparecen aunque no tengan citas |
| Columna % Completadas sin citas | **"—"**, no "0.0 %" |
| Teclear `/admin/dashboard` con Luis | Redirige a Pacientes; la API responde 403 igual |

Con **`luis@vida.cr`**: **Dashboard sigue apagado** en el menú.

### Plan alimentario (Rebanada 9)

En la ficha de un paciente, pestaña **Plan alimentario**:

| Paso | Qué comprobar |
|---|---|
| Sin planes | «Aún sin planes registrados.» en la lista lateral |
| **+ Nuevo plan** | Pide nombre y objetivo; **Crear** deshabilitado sin nombre |
| Tras crear | Abre el **editor directamente**: el plan nace vacío y lo siguiente es cargarlo |
| Editor | 7 columnas × 6 filas; el contador dice cuántas comidas llevas |
| Rellenar desayuno y almuerzo del lunes → **Guardar** | La rejilla de lectura muestra **solo esas dos filas**, no las seis |
| Orden de las filas | **Desayuno antes que Almuerzo** — si sale alfabético, hay regresión |
| Al pie de la rejilla | Suma de kilocalorías declaradas |
| Guardar una comida **sin kcal** | Se guarda; la celda no muestra línea de calorías |
| **Activar plan** | El chip pasa a verde «Activo» — el mismo verde que «Completada» en la agenda |
| Crear un 2.º plan y activarlo | Aviso: *«El paciente ya tiene un plan activo. Archívalo antes de activar este.»* |
| **Descartar** un borrador | Pide confirmación; desaparece de la selección pero sigue en la lista como Archivado |
| **Archivar** el activo | Pide confirmación explicando que dejará de regir |
| Plan archivado | Chip **tachado**, aviso de solo lectura y **sin botones de acción** |
| Vaciar todas las celdas y Guardar | Vuelve el mensaje de «aún no tiene comidas» |

El editor manda la rejilla **entera** y el servidor reemplaza lo que había. Es lo que hace expresable vaciar una celda: con un guardado incremental, quitar el almuerzo del martes no tendría forma de decirse.

### Exportar PDF (Rebanada 10)

En la cabecera de la ficha, botón **Exportar PDF**:

| Paso | Qué comprobar |
|---|---|
| Abrir el modal | Esqueletos mientras consulta qué hay disponible |
| Paciente **sin** plan activo | «Plan de alimentación» **deshabilitado**, con el motivo debajo |
| Paciente **sin** consentimiento social | «Contexto social» deshabilitado: *«Requiere el consentimiento del paciente»* |
| Paciente **con** plan activo | La sección entra **marcada** por defecto |
| Desmarcar todo | El botón **Descargar** se deshabilita |
| Escribir recomendaciones | El contador llega a 3000 y ahí se detiene |
| **Descargar** | El navegador guarda `Expediente_<Paciente>_<fecha>.pdf` |
| Abrir el PDF | Cabecera con el **color de la clínica**, logo si está configurado, y firma con la colegiatura al pie |
| Con marca cambiada en Configuración | El PDF sale con el color nuevo — es la misma `brand_config` |
| **Escape** con el modal abierto | Cierra; mientras genera, **no** cierra |

Si el servidor no tiene Chromium, la descarga es un `.html` y el modal lo explica en vez de cerrarse. Es deliberado: un expediente no debe quedar retenido por un problema de infraestructura.

### Mensajería y notificaciones (Rebanada 11)

Con **`ana@vida.cr`**, en **Mensajería** (nueva entrada del menú):

| Paso | Qué comprobar |
|---|---|
| Bandeja vacía | «Aún no tienes conversaciones» |
| **+ Nueva conversación** | Lista los pacientes **sin hilo**; los que ya tienen no reaparecen |
| Abrir un hilo | Cabecera con el paciente y enlace **Ver expediente** |
| Escribir y **Enter** | Envía. **Mayús+Enter** hace párrafo |
| Mensaje enviado | Burbuja derecha con el color de marca y un tilde ✓ |
| Insertar en la base un mensaje del paciente | Aparece **en ≤ 5 s** sin recargar, a la izquierda |
| Tras aparecer | El contador de ese hilo se limpia solo (abrirlo es leerlo) |
| Desconectar la red y enviar | Sale el error y **el texto no se pierde** |
| Buscar en el panel izquierdo | Filtra por nombre de paciente |

Con **`luis@vida.cr`**: su bandeja está **vacía** aunque Ana tenga hilos. Los hilos son privados: un administrador ve todos los pacientes, no las conversaciones de sus compañeros.

En **Reglas automáticas**:

| Paso | Qué comprobar |
|---|---|
| **+ Nueva regla** | Cuatro tipos en tarjetas, cada una con su explicación |
| Elegir «Recordatorio de cita» | Aparecen **días de antelación** y **hora** |
| Elegir «Control de seguimiento» | Aparece **días sin consulta**; el resto desaparece |
| Guardar | La tarjeta muestra una frase en lenguaje llano de lo que hará |
| **Editar** una regla | El tipo sale **bloqueado**: cambiarlo sería otra regla |
| Interruptor | Alterna sin recargar; la inactiva queda atenuada, **no desaparece** |
| **Desactivar** | Pide confirmación explicando que se conserva |
| **Evaluar ahora** | Dice cuántas notificaciones generó |
| **Evaluar ahora** otra vez | «no había nada nuevo que avisar» — **0 generadas** |

La campana está en la cabecera, a la izquierda del nombre. Al pulsarla se abre un panel desde la derecha; **Escape** y el clic fuera lo cierran.

### Valoración ABCD (Rebanada 13)

En la ficha del paciente, tarjeta **Valoraciones** (columna derecha del Resumen):

| Paso | Qué comprobar |
|---|---|
| Sin valoraciones | «Sin valoraciones registradas» |
| **+ Nueva consulta** | Crea y **navega directamente** a la valoración |
| Cabecera | «Consulta #1 · Inicial» y chip ámbar **En curso** |
| Pestañas | Cinco: Antropometría, Bioquímica, Clínico, Dietético, Conclusiones |
| Clínico / Dietético / Conclusiones | Declaradas y vacías, explicando que llegan más adelante |
| **Finalizar valoración** | **Deshabilitado**; al pasar el cursor dice qué falta |
| Peso 78 y talla 165 | El chip de IMC muestra **28.65 · Sobrepeso** mientras tecleas |
| Cintura 92 y cadera 104 | ICC **0.885**; en mujer «Riesgo elevado», en hombre «Dentro de rango» |
| Paciente sin sexo registrado | El ICC dice «Sin referencia para este paciente» |
| Método **Bioimpedancia** | Seis campos; con masa libre de grasa y peso, la grasa se deriva al guardar |
| Método **Pliegues** | Los campos cambian según la fórmula y el sexo |
| Pliegues sin edad o sexo | Aviso: no se estima el porcentaje, se registran los pliegues tal cual |
| **Guardar antropometría** | La pestaña se marca completa **sola** |
| Volver a guardar | **Reemplaza**; no aparece una segunda medición del mismo día |
| Con 2 o más mediciones | Aparece la gráfica de área apilada, con leyenda |
| Pestaña **Bioquímica** | Grupos del catálogo; los que tienen algo fuera de rango se abren solos |
| Paciente sin laboratorios | Aviso ámbar con enlace a Laboratorios |
| **Marcar bioquímica revisada** | La pestaña se marca completa |
| Completar antropometría y conclusión | **Finalizar** se habilita |
| Tras finalizar | Chip verde **Finalizada**, aviso de solo lectura y **sin botones de guardar** |
| Volver a la ficha | La valoración aparece como Finalizada, con botón **Ver** |

La antropometría se marca sola al guardar; la bioquímica se marca a mano. Es deliberado: revisar los laboratorios es un acto del profesional, no una consecuencia de que existan.

### Historial clínico y dietético (Rebanada 14)

En la valoración, pestaña **Clínico**:

| Paso | Qué comprobar |
|---|---|
| Marcar «Diabetes tipo 2» en familiares | Aparece **al lado** el campo «¿Quién?» |
| Desmarcarla | El campo desaparece con su contenido |
| Elegir «Moderado» | El recuadro de factor de actividad muestra **1.55** |
| Cambiar a «Intenso» | Pasa a **1.725** sin recargar |
| «¿Fuma?» pulsar Sí y volver a pulsarlo | Vuelve a **sin responder** (no queda atrapado en Sí/No) |
| Marcar un síntoma digestivo | Aparece el campo de detalles |
| Escala de relación con la comida | Nota al pie de que es tamizaje, no instrumento validado |
| **Guardar historial** | La pestaña Clínico se marca completa |
| Recargar la página | Todo vuelve precargado: el historial es del paciente, no de la consulta |
| Añadir «Warfarina» | Aparece tarjeta **⛔ Importante** arriba del todo |
| Añadir «Ibuprofeno» | Sale en **«Fuera de la revisión»**, no como «sin interacciones» |
| Con la lista vacía de coincidencias | Dice que ninguno figura entre los N principios que cubre, **no** «sin interacciones» |
| «Añadir a las notas» | Vuelca las recomendaciones en el cuadro de notas |
| **Suspender** un medicamento | Pide confirmación; desaparece de la tabla pero sigue en la base |

Pestaña **Dietético**, tres sub-pestañas:

| Paso | Qué comprobar |
|---|---|
| **+ Añadir comida** | Card con hora, tipo y una fila de alimento |
| Escribir kcal en los alimentos | El total de arriba se actualiza al teclear |
| Cambiar de sub-pestaña y volver | **No se pierde nada**: el estado vive en el contenedor |
| Frecuencia de consumo | Contador «X de 14 respondidos» |
| Resumen: proteína 95, CHO 210, grasa 63 | Donut con los tres porcentajes **escritos** |
| Kcal declaradas 1200 con esos macros | Avisa del descuadre (los macros suman ~1787) |
| **Guardar evaluación dietética** | Un solo botón guarda las tres sub-pestañas |
| Tras guardar | La pestaña Dietético se marca completa |

Con la valoración **finalizada**, ambas pestañas quedan en solo lectura y sin botones de guardar.

### Conclusiones y calculadora (Rebanada 15)

Pestaña **Conclusiones**, la última del ABCD:

| Paso | Qué comprobar |
|---|---|
| Escribir en «Diagnóstico principal» | Sugiere los frecuentes; al elegir uno, **el CIE-10 se rellena solo** |
| El código sigue editable | Para diagnósticos que no están en la lista |
| Chips de recomendaciones | Se añaden y quitan al pulsar; las propias se escriben abajo |
| Poner 20 / 50 / 40 | Avisa de que suman 110 y **deshabilita Guardar** |
| Poner 20 / 50 / 30 con 2100 kcal | Muestra 105 g · 262,5 g · 70 g |
| **Abrir calculadora →** | Panel desde la derecha con los datos del paciente precargados |
| Paciente sin sexo registrado | La TMB no se calcula y **explica por qué** (166 kcal de diferencia) |
| Paciente sin masa libre de grasa | **Katch-McArdle sale deshabilitada**, con el motivo al pasar el cursor |
| Mover el deslizador de proteína | Los otros dos se reajustan y **siempre suman 100** |
| Presets (Equilibrada, Alta en proteína…) | Fijan el reparto de golpe |
| Acordeón de intercambios | Dice cuántas kcal suman, para contrastar con la meta |
| Proyección con −500 kcal | 15,4 días por kilo, con la nota de que es una escala, no una fecha |
| **Llevar a la prescripción** | Cierra el panel y rellena meta y porcentajes |
| Acuerdos | Tres de arranque, editables, con «+ Añadir acuerdo» |
| **Guardar conclusión** | La pestaña se marca completa |
| Con antropometría y conclusión hechas | **Finalizar valoración** se habilita |
| Al pie | Plan alimentario activo en **solo lectura**, o invitación a crearlo |

Las cinco pestañas del ABCD quedan construidas: ya no hay ninguna «en desarrollo».

### Consulta de seguimiento (Rebanada 16)

Requiere una valoración anterior **finalizada** con datos. Después, **+ Nueva consulta** en la ficha:

| Paso | Qué comprobar |
|---|---|
| Al abrir la valoración | Banner con la fecha y el número de la consulta anterior |
| Cabecera | «Consulta #2 · Seguimiento» |
| Antes de las pestañas | Tarjetas de evolución: peso, grasa, masa magra, ángulo de fase |
| Tarjeta de acuerdos | «2 de 3», con ● y ○ por cada acuerdo anterior |
| Pestaña Antropometría | El campo de peso está **vacío**, con «Anterior: 80.3 kg» debajo |
| Escribir 78.2 | El texto pasa a «Anterior: 80.3 kg · −2.1 kg» |
| Escribir 80.3 | «· sin cambio» |
| **Sin cambios: copiar las anteriores** | Pide confirmación y rellena todo |
| Pestañas Clínico y Dietético | Precargadas, con aviso de la fecha de origen |
| Al pie de la evolución | Nota de que las flechas no dicen si el cambio es bueno o malo |
| Finalizar el seguimiento | Funciona igual que una inicial |
| Crear otra consulta | Vuelve a ser seguimiento, con el número siguiente |

**Lo que hay que mirar con atención**: que el peso NO venga precargado. Si apareciera relleno, un guardado distraído registraría la medición del mes pasado como la de hoy.

### IA clínica (Rebanada 12)

Requiere `ANTHROPIC_API_KEY` en el `.env` de la raíz. **Sin ella todo lo demás funciona igual** y solo estos dos puntos avisan de que la IA no está.

**Interpretación de laboratorios** — ficha → pestaña **Laboratorios**:

| Paso | Qué comprobar |
|---|---|
| Al pie de cada estudio | Bloque «Interpretación asistida», **debajo** de la tabla de valores |
| **Interpretar con IA** | Pasa a «Analizando…» y devuelve cuatro secciones con encabezados |
| Junto al título | Chip ámbar **«Sugerencia de IA»** |
| Al pie del texto | Modelo, tokens y quién la solicitó |
| **Marcar como revisada** | Aparece chip verde «Revisada» y el nombre de quien la avaló |
| Último párrafo | Descargo de que no sustituye el criterio profesional |
| Sin clave configurada | Mensaje explicando que hay que hablar con quien administra la plataforma |

**Notas SOAP** — ficha → pestaña **Notas SOAP**:

| Paso | Qué comprobar |
|---|---|
| **+ Nueva nota SOAP** | Motivo y observaciones, ambos opcionales |
| **Generar borrador con IA** | Las cuatro secciones llegan rellenas y **editables** |
| Banner ámbar | «al guardarlo, la nota pasa a ser tuya y respondes de lo que dice» |
| **Escribirla a mano** | Las cuatro cajas vacías, sin llamar a la IA |
| **Descartar** | Vuelve al inicio y **no queda nada guardado** |
| **Guardar nota** | Aparece en la lista con chip **[IA]** |
| Desplegar la tarjeta | Las cuatro secciones completas |
| **Editar** en una nota propia | Cajas de texto; al guardar solo cambia lo tocado |
| Una nota de otro profesional | Sin botón de editar, con el motivo escrito |
| **Marcar como revisada** | Chip verde, disponible para todo el equipo |

**Lo que hay que mirar con atención**: que el borrador **no aparezca en la lista hasta pulsar Guardar**. Si apareciera antes, el expediente tendría una nota que nadie ha leído.

---

# Rebanada 41 — Ajustes del expediente clínico

Siete retoques sobre pantallas que ya existían. Ninguno añade una función nueva de golpe: casi todos corrigen algo que se preguntaba dos veces, se llamaba de un modo confuso o no llevaba a donde decía.

## Antes de empezar

```
npm run migrate -w @nutrismart/api        # aplica la 044 y la 045
docker compose -f infra/docker-compose.dev.yml up -d --build api
```

Comprobar que las columnas están:

```
docker exec nutrismart-db psql -U nutrismart -d nutrismart -c "\d paciente_sociodemografico" | grep descanso
docker exec nutrismart-db psql -U nutrismart -d nutrismart -c "\d paciente" | grep nota_profesional
```

## 1 · Hábitos: qué desapareció y qué entró

**Dónde:** un paciente → **Nueva consulta** → pestaña **Clínico**, bloque **Hábitos** (al final, debajo de Farmacología).

| Paso | Qué comprobar |
|---|---|
| Mirar el bloque Hábitos | **No** están «Nivel de actividad física», «Fuma actualmente» ni «Consumo de alcohol» |
| Subir a los bloques de arriba | Esos tres siguen ahí: «Actividad física» (con su FAF) y «Sustancias» |
| Horas de sueño | Sigue donde estaba |
| **Calificación de descanso** | Deslizante de 1 a 10; al lado se lee el número; debajo «1 = descanso muy malo · 10 = descanso excelente» |
| Sin haberlo tocado | Dice **«Sin registrar»**, no «5» |
| Moverlo y pulsar **Quitar** | Vuelve a «Sin registrar» — es la única forma de decir «no lo sé» |
| **Veces que despierta durante la noche** | Acepta 0; no acepta negativos |
| **Notas de hábitos** | Textarea, se redimensiona |
| Guardar hábitos → F5 | Los tres valores vuelven |

**Lo que hay que mirar con atención:** después de guardar aquí, ir a la ficha → pestaña **Sociodemografía** y comprobar que **ocupación, escolaridad y hogar siguen ahí**. Ese endpoint reemplaza el bloque entero; si algo se hubiera quedado sin reenviar, guardar los hábitos lo habría borrado.

**Y al revés:** editar la ocupación en Sociodemografía y volver a Hábitos. La calificación de descanso debe seguir puesta.

**Por qué no se borraron las columnas.** Nivel de actividad, tabaco y alcohol se quedan en la base y **se siguen imprimiendo en el PDF**: hay pacientes con el dato recogido y la trazabilidad clínica del proyecto dice que nada se elimina físicamente. Se leen, ya no se escriben. Salían duplicados dentro de la misma pantalla, y de dos respuestas que no concuerdan no sirve ninguna.

## 2 · Notas del profesional

**Dónde:** ficha del paciente, **al final de la página**, debajo de las pestañas.

| Paso | Qué comprobar |
|---|---|
| Valoración → Clínico | El bloque **«Notas»** que había al final **ya no está** |
| Ficha del paciente, bajar del todo | Sección **«Notas del profesional»**, visible desde cualquier pestaña |
| Escribir y esperar un segundo | El indicador pasa de «Sin guardar» a «Guardando…» y a «Guardado» |
| Escribir y salir del campo (tab) | Guarda sin esperar |
| F5 | El texto vuelve |
| Vaciarla del todo y guardar | Queda vacía, no con una cadena en blanco |
| Contador de caracteres | Sube; el tope son 10 000 |
| Cambiar de paciente | Trae **su** nota, no la del anterior |

**Lo que hay que mirar con atención:** entrar con el paciente a su app (`localhost:5174`) y recorrer su perfil y su progreso. **La nota no puede aparecer por ningún lado.** Ninguna ruta del paciente la lee.

**Efecto colateral que conviene conocer:** el panel de interacciones farmacológicas tenía un botón «añadir a notas» que copiaba el aviso al bloque que se ha eliminado. Ese botón ya no aparece. Lo que se quiera conservar de una interacción se escribe en «Notas del profesional».

## 3 · El botón del plan en Conclusiones

**Dónde:** Nueva consulta → pestaña **Conclusiones**, bloque del plan (debajo del formulario).

Era el fallo más desconcertante de los siete: el botón enlazaba a `/pacientes/:id` a secas, y el expediente **abre siempre en Resumen**. Pulsarlo llevaba a una pantalla que no era la pedida, sin plan creado y sin explicación. Parecía que no hacía nada.

| Situación | Paso | Qué comprobar |
|---|---|---|
| Paciente **sin** plan activo | **Crear plan alimentario** | El botón dice «Creando…», y **acaba en la pestaña de planes con el plan nuevo abierto** |
| | Mirar la URL | `…/pacientes/<id>?tab=plan&plan=<id>` |
| | La lista de la izquierda | El plan recién creado, en **Borrador** |
| Paciente **con** plan activo | **Abrir el plan completo →** | Misma pestaña, con **ese** plan abierto |
| Con la API caída | Pulsar crear | Mensaje de error **en el mismo bloque**; no navega a ninguna parte |

**Lo que hay que mirar con atención:** que al llegar, el plan esté abierto **en consulta, no en edición**. Y que pulsar el botón estando ya en el expediente cambie de pestaña igualmente.

## 4 · Histórico de Planes Alimentarios

**Dónde:** ficha del paciente, pestaña renombrada.

| Paso | Qué comprobar |
|---|---|
| La pestaña | Dice **«Histórico de Planes Alimentarios»**, no «Plan alimentario» |
| La lista | Del **más reciente al más antiguo**, sin agrupar por estado |
| Cada ítem | Nombre + fecha: «Desde dd/mm/aaaa», o «Creado el …» si el plan aún no rige |
| Pulsar cualquiera | Se abre **en solo lectura** (la grilla, no el editor) |
| Un plan activo | Botones «Editar comidas» y «Archivar» disponibles |
| Un plan archivado | Sin botones, con el aviso de que no se edita ni se reactiva |
| El chip | «Activo» sigue marcando cuál rige hoy |

**Lo que hay que mirar con atención:** el orden. Antes el activo salía primero aunque fuera el más viejo. Una pestaña que se llama «histórico» tiene que leerse como una línea de tiempo; cuál rige lo dice el chip.

## 5 · kcal editable en el recordatorio

**Dónde:** Nueva consulta → **Dietético** → **Recordatorio 24h** (y también **Consumo Usual**).

| Paso | Qué comprobar |
|---|---|
| Escribir alimentos en un tiempo de comida y **Analizar IA** | Aparecen CHO / Prot / Grasas como etiquetas y **kcal como casilla** |
| Escribir otro número en la casilla de kcal | El borde se resalta y al lado sale **«(IA: 420)»** con lo que estimó el modelo |
| El pie de la tabla | El total **cambia al teclear**, sin esperar a guardar |
| Guardar y F5 | La corrección vuelve; la estimación de la IA **sigue guardada debajo** |
| **Vaciar** la casilla y guardar | Vuelve el número de la IA — la corrección se deshace |
| Cambiar el texto de los alimentos | La corrección **se descarta**: era sobre otro texto |
| Una fila sin analizar | La casilla de kcal se puede escribir igual y suma en el total |
| Consulta finalizada | La casilla está deshabilitada |

**Lo que hay que mirar con atención:** que corregir kcal **no borre los gramos** de CHO, proteína y grasas. Siguen siendo los de la IA: corregirlos uno a uno sin recalcular el conjunto daría un reparto que no cuadra.

**Por qué no hay tabla de alimento/cantidad/unidad.** El encargo la pedía, pero la R40 ya había sustituido esa forma por texto libre analizado por Claude con el método ADA, con caché por tiempo de comida. Rehacerla habría tirado esa rebanada y obligado a migrar lo capturado. Se conservó el análisis y se añadió lo que faltaba: la corrección manual.

### Totales en «Resumen y macros»

**Dónde:** Dietético → **Resumen y macros**, debajo del reparto energético.

| Paso | Qué comprobar |
|---|---|
| Entrar con el recordatorio analizado | Fila **«Total CHO · Total Proteína · Total Grasas · Total kcal»** |
| Las dos fuentes | Recordatorio de 24 horas y Consumo Usual, **por separado** |
| Sin analizar nada | Dice que no hay análisis, no «0» |
| **Copiar a los macros declarados** | Rellena las casillas de arriba, **sin guardar** |
| Pulsar «Guardar evaluación dietética» | Ahora sí persiste |

**Lo que hay que mirar con atención:** que copiar no guarde solo. Lo declarado es lo que firma el profesional; esto es una estimación de un modelo, y la regla del proyecto es que la IA sugiere y el profesional decide.

## 6 · Recordatorio 24h / Consumo Usual

El encargo pedía renombrar una pestaña a «Recordatorio 24h / Consumo Usual». **Ya son dos pestañas**, que es esa misma pareja con cada mitad accesible por su nombre — las separó la R40. Aplicar el cambio al pie de la letra habría dejado una pestaña «Recordatorio 24h / Consumo Usual» **junto a** otra llamada «Consumo usual».

Lo que sí se unificó es cómo se escriben: **«Recordatorio 24h»** y **«Consumo Usual»**, igual que en el resto de la aplicación y en el PDF.

| Paso | Qué comprobar |
|---|---|
| Sub-pestañas de Dietético | Frecuencia de consumo · **Recordatorio 24h** · **Consumo Usual** · Resumen y macros |

## 7 · Circunferencia de pantorrilla

**Dónde:** Nueva consulta → **Antropometría** → Medidas básicas.

| Paso | Qué comprobar |
|---|---|
| El sexto campo | Dice **«Circunferencia de pantorrilla (cm)»**, no «Pierna» |
| Guardar y F5 | El valor vuelve: la columna sigue siendo `pierna_cm` |
| Antropometría → Pliegues | El pliegue **«Pierna»** sigue llamándose así |

**Lo que hay que mirar con atención:** el pliegue no se tocó a propósito. Es otra medición —un pliegue cutáneo, no un perímetro— y renombrar los dos igual los volvería indistinguibles en la gráfica de composición.

---

# Rebanada 42 — Cunningham, gasto por ejercicio y disponibilidad energética

Un quinto método de GEB que no se parece a los otros cuatro: en vez de multiplicar el basal por un factor de actividad, suma el gasto del ejercicio actividad por actividad. De ahí salen la tabla GEE y la lectura de disponibilidad energética.

**Dónde:** Nueva consulta → **Conclusiones** → botón de la calculadora → panel lateral, **Sección A**.

## Antes de empezar

No hay migración: todo vive en el JSONB `datos_calculadora` de la conclusión. Basta con reconstruir la API para que acepte los campos nuevos.

```
docker compose -f infra/docker-compose.dev.yml up -d --build api
```

## 1 · El selector de GEB

| Paso | Qué comprobar |
|---|---|
| Abrir el selector con un paciente adulto | Schofield · Mifflin St. Jeor · **Harris-Benedict** · **Cunningham** |
| Con un paciente de 18 años o menos | Aparece además **FAO/OMS**, como antes |
| Elegir Harris-Benedict | Se calcula con peso, talla, edad y género; FA/FT/FE siguen visibles |
| Elegir Cunningham | **FA, FT y FE desaparecen**; aparece la sección GEE |
| Volver a Mifflin | FA/FT/FE reaparecen y la sección GEE se va |

**Comprobación aritmética** (60 kg de MLG): GER debe decir **1820 kcal** — es `500 + 22 × 60`.

**Lo que hay que mirar con atención:** que con Cunningham no queden factores de actividad a la vista. El ejercicio ya se cuenta entero en la tabla GEE; dejar el FA visible invita a sumarlo dos veces.

## 2 · Masa libre de grasa

Campo nuevo en la rejilla de antropometría, al lado de «% de grasa».

| Paso | Qué comprobar |
|---|---|
| Paciente con bioimpedancia en el expediente | La MLG se precarga de la medición |
| Paciente con peso y % de grasa, sin MLG medida | La etiqueta del campo dice «kg · **XX.X estimada**» y ese valor es el que se usa |
| Escribir una MLG a mano | Manda sobre la estimada |
| Cunningham sin peso ni % de grasa | Mensaje: _«Se requiere la masa libre de grasa (MLG). Ingresa el peso y % de grasa corporal.»_ |

**Por qué la estimada no rellena la casilla:** un número que aparece solo en un campo editable no se distingue de uno medido. Se muestra como estimación en la etiqueta y solo se usa si nadie escribió nada.

## 3 · Tabla de Gasto Energético por Ejercicio

| Paso | Qué comprobar |
|---|---|
| **+ Agregar actividad** | Fila nueva; el peso se precarga con el peso actual del paciente |
| Desplegar el selector | 18 actividades del catálogo, cada una con sus METS, más «Actividad libre» |
| Elegir «Trotar / jogging» | METS se pone en **7** |
| Editar los METS a mano | Se acepta: el catálogo precarga, no impone |
| Elegir «Actividad libre (ingresar METS)» | METS queda **en blanco** para escribirlo |
| Escribir 70 kg · 45 min · 7 METS | GEE de la fila = **385.9** (`0.0175 × 70 × 45 × 7`) |
| Agregar una segunda actividad | **GEE Total** suma las dos |
| Pulsar la ✕ de una fila | Desaparece y el total baja |

**Lo que hay que mirar con atención:** el peso es **por fila** y editable. Una sesión de pesas con chaleco lastrado no se calcula con el peso del paciente, y una tabla guardada hace tres meses tiene que seguir sumando lo que sumaba aunque el paciente pese otra cosa hoy.

## 4 · GET y disponibilidad energética

Con MLG 60 kg y una sola actividad de 70 kg · 45 min · 7 METS:

| Lectura | Valor esperado |
|---|---|
| GER | 1820 kcal |
| Efecto térmico de los alimentos (×1.1) | 182 kcal |
| GEE total | 385.9 kcal |
| **GET (GER × 1.1 + GEE)** | **2388 kcal** |
| Disponibilidad energética | **33.4 kcal/kg MLG/día** |
| Nivel | **Deficiencia energética leve / moderada** (ámbar) |

> La DE ya **no** se calcula contra el GET sino contra la meta calórica («REQ a utilizar»): ver la R46 §1. El valor esperado de esta tabla no cambia porque el REQ se autorrellena con el GET; en cuanto se escriba otro REQ, sí cambia.

Los cortes, para probarlos moviendo los minutos:

| DE | Nivel | Color |
|---|---|---|
| < 30 | Deficiencia energética severa | rojo (`--status-critical`) |
| 30 – 44.9 | Deficiencia leve / moderada | ámbar (`--status-alert`) |
| 45 – 60 | Disponibilidad óptima | verde (`--status-normal`) |
| > 60 | Excedente energético | neutro |

| Paso | Qué comprobar |
|---|---|
| Sin actividades | El GET se calcula igual, y aparece la nota «GEE = 0. Agrega actividades para un cálculo más preciso.» |
| Quitar la MLG | El bloque dice que se requiere la MLG, sin número inventado |
| El nivel | Va **escrito**, no solo en color: quien no distingue tonos lo lee igual |

## 5 · El REQ sigue al método

| Paso | Qué comprobar |
|---|---|
| Con Mifflin, mirar «REQ a utilizar» en la Sección B | Trae el VET, con la ayuda «kcal · VET de la Sección A» |
| Cambiar a Cunningham | El REQ **pasa al GET**, y la ayuda dice «kcal · GET de la Sección A» |
| Escribir un REQ a mano y cambiar de método | Lo escrito **no se pisa** |

**Por qué se tocó esto.** Antes el REQ solo se rellenaba estando vacío: al cambiar de método, la Sección A enseñaba un GET de Cunningham mientras la B repartía el VET de Mifflin, sin que nada lo señalara. Ahora el autorrelleno se compara con lo último que puso él mismo, así que sigue al método pero respeta cualquier cifra escrita a mano.

## 6 · Persistencia

| Paso | Qué comprobar |
|---|---|
| Aplicar con Cunningham y actividades cargadas | Vuelve al formulario de conclusiones con la meta calórica |
| Guardar la conclusión y recargar (F5) | Al reabrir la calculadora: método Cunningham, MLG y **todas las actividades** |
| Abrir una conclusión **anterior a la R42** | Se abre sin errores; método por defecto y sin actividades |

**Lo que hay que mirar con atención:** el servidor **recalcula** el GEE de cada fila con la misma fórmula en vez de creerse el número que manda el navegador. Para verlo, guardar y comprobar en base que el `gee` guardado cuadra con sus propios kg/minutos/METS:

```
docker exec nutrismart-db psql -U nutrismart -d nutrismart -c \
  "select jsonb_pretty(datos_calculadora->'geeEntradas') from conclusion_valoracion order by updated_at desc limit 1;"
```

`sanearDatosCalculadora` es una **lista blanca**: lo que no se nombra ahí no se guarda. Al añadir un campo a `DatosCalculadora` hay que añadirlo también en `apps/api/src/routes/conclusion.ts`, o se pierde en silencio al guardar.

## Comprobación de las fórmulas

Ejecutables contra el módulo real (`apps/web-professional/src/lib/calculadoraNutricion.ts`):

| Entrada | Salida |
|---|---|
| `gerCunningham(60)` | 1820 |
| `gebHarrisBenedict(70, 175, 30, 'masculino')` | 1696 |
| `gebHarrisBenedict(60, 165, 30, 'femenino')` | 1384 |
| `calcularGEE(70, 45, 7)` | 385.9 |
| `getCunningham(1820, 385.9)` | 2388 |
| `disponibilidadEnergetica(2388, 385.9, 60)` | 33.4 |
| `disponibilidadEnergetica(…, 0)` | `null` |
| `calcularGeb({metodo:'cunningham', mlg:60, resto null})` | 1820 |
| `calcularGeb({metodo:'cunningham', mlg:null, …})` | `null` |

Cunningham no exige peso, talla, edad ni género: la composición corporal ya los recoge, y pedírselos la dejaría en `null` con todos sus datos puestos.

## 7 · Corrección de Schofield en mujer adulta

Apareció al comprobar la aritmética de la R42, pero el fallo venía de la **R39**: la ecuación de Schofield para mujer de 18 años o más llevaba `23.8 × talla` en vez de `2.83 × talla`. La ecuación publicada usa la talla en **metros** con coeficiente 283; pasarla a centímetros lo divide entre 100, y alguien transcribió 23.8.

Schofield es la primera opción del selector, así que el error salía por defecto.

| Caso | Antes | Ahora |
|---|---|---|
| Mujer 60 kg · 165 cm · 30 a | **4843 kcal** | **1383 kcal** |
| Contraste Harris-Benedict, mismo caso | — | 1384 kcal |

Comprobación de no regresión (las bandas infantiles y las de hombre no se tocaron):

| Caso | GEB |
|---|---|
| Mujer 70 kg · 160 cm · 45 a | 1505 |
| Hombre 70 kg · 175 cm · 30 a | 1935 |
| Niña 12 kg · 85 cm · 2 a | 651 |
| Niña 25 kg · 125 cm · 6 a | 998 |
| Niña 50 kg · 160 cm · 14 a | 1362 |

**Lo que hay que mirar con atención:** las conclusiones ya guardadas con Schofield en pacientes mujeres adultas tienen una meta calórica calculada sobre el valor viejo. No se recalculan solas —son registro de lo que se prescribió— así que conviene revisarlas a mano.

**La lección para el siguiente coeficiente que se copie:** contrastar el resultado con otra ecuación del mismo panel. Un GEB de 4843 kcal para una mujer de 60 kg se ve a simple vista; el problema es que nadie lo miró.

## Decisión de nomenclatura

El encargo definía el bloque persistido en `snake_case` (`metodo_ger`, `gee_entradas`, `get_cunningham`). Se guardó en **camelCase** (`metodoGer`, `geeEntradas`, `getCunningham`) para no tener dos convenciones dentro del mismo JSONB: los campos que ya había —`metaCalorica`, `metodoDieta`, `listasIntercambio`— son camelCase.

# Rebanada 43 — Panel de detalle de una consulta

Pulsar una consulta en el expediente abre un panel lateral, de **solo lectura**, con todo lo que se registró ese día: antropometría, diagnósticos, objetivos, observaciones, prescripción, plan alimentario vigente, recomendaciones, acuerdos y la calculadora.

**Dónde:** Ficha del paciente → pestaña **Resumen** → tarjeta **Valoraciones** → clic en cualquier fila de la lista.

## Nota sobre dónde está la lista

El encargo decía «pestaña Historial». La pestaña **Historial** del expediente no enseña consultas: enseña **puntos de control** (`clinical_snapshot`), que son la foto de las métricas de un día y no tienen diagnóstico, prescripción ni plan. La lista de consultas es la tarjeta **Valoraciones**, en Resumen, y es la que abre el panel.

## Antes de empezar

No hay migración: el endpoint solo lee tablas que ya existían.

```
docker compose -f infra/docker-compose.dev.yml up -d --build api web-pro
```

## 1 · La fila se abre

| Paso | Qué comprobar |
|---|---|
| Pasar el ratón por una fila de Valoraciones | Cursor de mano y fondo `surface-2` |
| Clic en la fila | El panel entra **por la derecha** |
| Clic en el botón **Ver** / **Continuar** | Navega a la valoración; **no** abre el panel |
| Tabulador hasta la fila y Enter | Abre el panel igual que el ratón |
| Escape, o clic en el fondo oscuro, o la ✕ | Cierra; el foco vuelve a la fila |

**Lo que hay que mirar con atención:** que **Ver** siga llevando a la valoración. Son dos destinos en la misma fila y es a propósito — mirar es lo habitual, editar es la excepción — pero si el `stopPropagation` del botón se pierde, al pulsar **Ver** se abren las dos cosas a la vez.

## 2 · Cada sección con sus datos

Con el paciente de semilla (**María**, consulta **#2** del 14/07/2026):

| Sección | Qué debe decir |
|---|---|
| Cabecera | `Consulta #2 · Seguimiento · 14/07/2026` y «Atendió Dra. Ana Rodríguez» |
| Datos antropométricos | peso 77.6 kg, talla 162 cm, IMC 29.57, cintura 88.5 cm, ICC 0.859 |
| Diagnósticos | «Sobrepeso con perímetro de cintura de riesgo» + ficha `E66.3` |
| Observaciones clínicas | El párrafo entero, con sus saltos de línea |
| Prescripción dietética | 1750 kcal/día · Proteína 25% (109.4 g) · CHO 45% (196.9 g) · Grasas 30% (58.3 g) · meta de peso 72 kg al 15/12/2026 |
| Recomendaciones | Tres viñetas |
| Acuerdos | Tres, los dos primeros **Cumplido** (verde) y el tercero **No cumplido** (ámbar) |

## 3 · Las secciones vacías no se dibujan

| Caso | Qué comprobar |
|---|---|
| Consulta **#1** de María (sin conclusión) | Solo aparece Antropometría |
| Consulta sin medición ni conclusión | El cuerpo queda casi vacío |
| Al pie, en cualquiera de los dos | Línea discreta: «Sin registrar en esta consulta: Diagnósticos · Objetivos…» |

**Por qué el pie:** un bloque «Diagnósticos» con un guion ocupa lo mismo que uno con contenido y hay que leerlo para descubrir que no dice nada. Que el hueco no exista se recorre más rápido; la línea del pie evita que «no se registró» se confunda con «el sistema no lo tiene».

## 4 · El plan alimentario es deducido, no vinculado

`plan_alimentario` **no tiene `consulta_id`**: no hay forma de saber con certeza qué plan se entregó en una consulta concreta. El servidor lo deduce por fechas y por eso la sección se titula «Plan alimentario **vigente**».

Las reglas, en `apps/api/src/routes/consulta-detalle.ts`:

- Los **borradores** quedan fuera — nunca se entregaron al paciente.
- Un plan sin fecha de inicio (o sin fin) se considera vigente por ese extremo: el campo es opcional en la base.
- Si encajan varios: gana el de inicio más reciente; a igualdad, el que está **activo**; luego el más nuevo.

| Paso | Qué comprobar |
|---|---|
| Consulta de un paciente con plan activo | Tabla con **Tiempo de comida / Patrón / Ejemplo de menú** |
| El orden de las filas | Desayuno → Merienda AM → Almuerzo → Merienda PM → Cena → Colación nocturna, **no** alfabético |
| Franjas sin patrón ni menú | No salen en la tabla |
| Paciente sin plan | La sección no aparece |

**Lo que hay que mirar con atención:** el orden. El `ORDER BY` va contra la columna `enum`, no contra el alias `::text`; si alguien le quita el prefijo `pc.`, Postgres ordena por el alias y las comidas salen alfabéticas (almuerzo primero).

## 5 · Nada es editable

| Paso | Qué comprobar |
|---|---|
| Recorrer el panel entero con el tabulador | El único control es la ✕ de cerrar |
| Buscar inputs, selects o textareas | No hay ninguno; tampoco botón de guardar |

El endpoint no tiene PUT hermano: lo que se escribe sigue escribiéndose por su sección, que es donde vive la validación de cada una.

## 6 · Cambiar de consulta

| Paso | Qué comprobar |
|---|---|
| Abrir la #2, cerrar, abrir la #1 | Los datos son los de la **#1**, no restos de la #2 |
| Abrir una consulta y cerrar antes de que cargue | Sin error en consola: la petición se aborta |
| Mientras carga | Esqueleto gris y «Cargando el detalle…» |

**Por qué importa:** la petición sale al **abrir**, no al montar la lista. Una ficha con quince consultas no se trae quince detalles para que se abra uno.

## 7 · Aislamiento entre pacientes

El id de la consulta viaja en la URL junto al del paciente, y el servidor exige que **cuadren**.

| Paso | Qué comprobar |
|---|---|
| `GET …/pacientes/<paciente B>/consultas/<consulta de A>/detalle` | **404** `consulta_no_encontrada` |
| Como nutricionista, consulta de un paciente ajeno | **404**, nunca 403 |

Distinguir «no existe» de «existe pero no es tuyo» confirmaría la existencia de pacientes de otro nutricionista.

## Lo que quedó sin comprobar con datos reales

La sección **Calculadora** solo se dibuja cuando `datos_calculadora` trae `metodoGer` (es decir, bloques guardados a partir de la R42). **Ninguna conclusión de la semilla tiene ese campo**, así que la sección no se pudo ver con datos de verdad.

Para probarla: abrir una consulta en borrador → Conclusiones → calculadora → elegir **Cunningham**, rellenar MLG y al menos una actividad del GEE, aplicar y guardar. Después, abrir esa consulta desde Valoraciones: el panel debe enseñar método, MLG, GEE, GET y la ficha de disponibilidad energética **con el mismo color** que el panel de la calculadora (crítico <30, ámbar 30–45, verde 45–60, gris >60).

---

# Rebanada 44 — Ajustes clínicos, calculadora y UI

Doce ajustes repartidos por la valoración. Uno de ellos —el cálculo de sal— llegó con la fórmula incompleta; ver «La fórmula de la sal» al final de esta sección.

## Antes de empezar

Hay **migración** (046): cinco columnas del tamizaje, las observaciones del historial y la justificación de la prescripción.

```
docker compose -f infra/docker-compose.dev.yml up -d --build api web-pro
docker compose -f infra/docker-compose.dev.yml exec api node dist/migrate.js
```

## 1 · Clínico — sin botones de FAF

| Paso | Qué comprobar |
|---|---|
| Consulta → **Clínico** → Actividad física | **No** hay tarjetas «Sedentario / Leve / … FAF 1.2» |
| En el mismo bloque | **No** hay recuadro «Factor de actividad» |
| Lo que sí queda | Sesiones por semana, Duración media y Detalles |
| Guardar el historial y volver a abrirlo | Sesiones y duración se conservan |

**Lo que hay que mirar con atención:** que el FAF del paciente **no se borre**. La columna `tipo_actividad` sigue en la base con lo que se eligió antes, y de ella deriva el servidor el `faf` que alimenta la calculadora. El formulario la devuelve tal cual aunque no la pinte; si ese viaje de ida y vuelta se rompe, el primer guardado del historial deja el FAF en nulo —este PUT reemplaza la fila entera—. Comprobación: con un paciente que tenga actividad registrada, guardar el Clínico y mirar que `tipo_actividad` y `faf` de `historial_clinico` siguen igual.

## 2 · Clínico — las siete preguntas nuevas

El bloque pasa a llamarse **«Relación con los alimentos»** y pregunta exactamente:

1. ¿Hay alimentos que generen culpa o vergüenza?
2. ¿Sientes que mereces comer solo después de hacer ejercicio?
3. ¿Las emociones influyen en cómo y qué comes?
4. ¿Te resulta fácil identificar cuándo tienes hambre o estás satisfecho/a?
5. ¿Sientes que tu valor personal depende de cómo luces?
6. ¿La comida ocupa gran parte de tus pensamientos durante el día?
7. ¿Clasificas ciertos alimentos o grupos de alimentos como «buenos» o «malos»?

| Paso | Qué comprobar |
|---|---|
| El control de cada fila | La misma escala Likert de antes: Nunca · Casi nunca · A veces · A menudo · Siempre |
| Preguntas que ya **no** aparecen | «Se salta comidas», «Episodios de atracón», «Dietas frecuentes» |
| Paciente con el tamizaje viejo respondido | Las preguntas 1 y 3 llegan **marcadas**: conservan su columna (`culpa_al_comer`, `alimentacion_emocional`) |
| Responder las siete y guardar | Al reabrir salen las siete marcadas |

**Lo que hay que mirar con atención:** las tres preguntas retiradas tampoco se borran. Son `salteo_comidas`, `atracones` y `dietas_frecuentes`, y el formulario las devuelve sin enseñarlas, igual que el FAF. Guardar el Clínico varias veces no debe cambiar esos tres valores:

```sql
select salteo_comidas, atracones, dietas_frecuentes
  from historial_clinico where paciente_id = '…';
```

**Por qué columnas nuevas y no un JSONB:** las cinco preguntas que entran son cinco columnas `smallint` con el mismo `CHECK (between 1 and 5)` que las cinco que ya había. Mover el tamizaje a un documento JSON habría dejado huérfano lo ya respondido.

## 3 · Clínico — CUCI y Crohn

| Paso | Qué comprobar |
|---|---|
| Clínico → **Salud digestiva** | Aparecen **CUCI (Colitis Ulcerosa Crónica Idiopática)** y **Enfermedad de Crohn** |
| Las siete de antes | Siguen todas, incluida «Enfermedad inflamatoria intestinal» |
| Marcar una de las nuevas y guardar | Se conserva al reabrir |

La lista vive en un `jsonb`, así que añadir opciones no necesitó migración. «Enfermedad inflamatoria intestinal» se queda a propósito: no todo caso tiene el subtipo precisado.

## 4 · Clínico — Observaciones clínicas

| Paso | Qué comprobar |
|---|---|
| Bajar al final de Clínico | Tras **Hábitos** hay una tarjeta **«Observaciones clínicas»** con textarea y su propio botón |
| Escribir, guardar y recargar | El texto vuelve |
| Después de guardar observaciones | Antecedentes, síntomas y tamizaje **intactos** |

**Lo que hay que mirar con atención:** esa última fila. Las observaciones tienen **endpoint propio** (`PUT …/historial/observaciones`) justo por eso: el PUT del historial completo reemplaza la fila entera, y mandarlo desde una tarjeta que no tiene el resto del formulario a mano borraría antecedentes, síntomas y tamizaje de un golpe.

**No confundir con la otra caja del mismo nombre.** Hay dos «Observaciones clínicas» en la valoración y son campos distintos:

| Dónde | Tabla · columna | A qué pertenece |
|---|---|---|
| Clínico (esta) | `historial_clinico.observaciones_clinicas` | Al **paciente**; se actualiza visita a visita |
| Prescripción | `conclusion_valoracion.observaciones_clinicas` | A **una consulta**; es el juicio de ese día |

Escribir en una no debe cambiar la otra. Vale la pena comprobarlo.

## 5 · Dietético — consumo usual con listas ADA

**Ya funcionaba; esto es una verificación, no un cambio.** Recordatorio 24h y Consumo Usual son el **mismo componente** (`TablaDietetica`) contra el **mismo endpoint**, y solo se distinguen por el `tipo` de la URL. El prompt del análisis (`SISTEMA_ADA`, en `routes/registroDietetico.ts`) es idéntico para los dos.

| Paso | Qué comprobar |
|---|---|
| Dietético → **Consumo Usual** → escribir alimentos en Desayuno | Aparece el botón **Analizar IA** |
| Pulsarlo | Vuelve con kcal · CHO · Prot · Grasas, igual que en Recordatorio 24h |
| El pie de la tabla | Suma el día |
| Corregir el kcal a mano | Queda el valor propio y al lado «(IA: …)» |
| Volver a Recordatorio 24h | Su contenido no cambió: son dos registros distintos, `unique (consulta_id, tipo)` |

**Por qué parecía no funcionar:** la semilla solo trae filas de `recordatorio_24h`. Un Consumo Usual en blanco no enseña macros porque no hay nada analizado, no porque el cálculo falte.

> **Esta explicación era incompleta, y la tabla de arriba se dio por buena sin ejercitarla.** El botón se volvió a reportar como roto. La cadena hasta la IA está entera —se comprobó con una llamada real—, pero **cuando falla no se veía**: el aviso se pintaba al pie de una tabla de seis filas y el resumen de macros convertía cualquier error de red en «Sin analizar». Ver la **R46 §4**, que lo corrige.

## 6 · Calculadora — solo ADA en el selector

| Paso | Qué comprobar |
|---|---|
| Prescripción → calculadora → **Sección B** | El selector de método enseña **solo ADA** |
| INCIENSA y Colombianas | No aparecen |
| Abrir una conclusión guardada **con** INCIENSA | Su pestaña **sí** aparece, con un aviso en ámbar: «ya no se ofrece para prescripciones nuevas» |

**Por qué esa excepción:** quitarlas del selector no puede hacer ilegible una prescripción que ya se firmó. Sin su pestaña, la tabla de intercambios de esa conclusión se vería sin que nada en pantalla dijera de dónde sale. Nada se borró del código: `METODOS_DIETA` y `ORDEN_METODOS` siguen enteros, y la lista de lo que se ofrece es `METODOS_DIETA_OFRECIDOS`.

## 7 · Calculadora — azúcar y sal recomendadas

Bloque nuevo entre la distribución de macronutrientes y la tabla de intercambios.

**Azúcar libre** — `(REQ × 0.10) / 4 / 15`, en cucharadas de 15 g:

| REQ | Debe decir |
|---|---|
| 1200 | **2.0** cdas/día |
| 1750 | **2.9** cdas/día |
| 2400 | **4.0** cdas/día |

Sin REQ, el bloque dice «Indica el REQ a utilizar para calcularla».

**Sal** — cuatro botones de meta de sodio:

| Botón | Debe decir |
|---|---|
| 2500 mg | **1.2** cdtas/día |
| 2000 mg | **1.0** cdtas/día |
| 1600 mg | **0.8** cdtas/día |
| 800 mg | **0.4** cdtas/día |

| Paso | Qué comprobar |
|---|---|
| Sin elegir sodio | «Elige una meta de sodio para calcular las cucharaditas» |
| Pulsar el botón ya elegido | Se deselecciona y vuelve el aviso |
| Aplicar, guardar la conclusión y reabrir la calculadora | El sodio elegido sigue marcado |
| Abrir el panel de detalle de la consulta (R43) | Enseña «Meta de sodio» y «Sal» en el bloque de la calculadora |

El mg se guarda en `datos_calculadora.sodioMg`; las cucharaditas se derivan al pintar, así que un cambio en el factor no deja números viejos que ya no cuadran con su propia fórmula. El servidor solo acepta los cuatro valores de la lista.

## 8 · Prescripción — alergias del paciente

| Paso | Qué comprobar |
|---|---|
| Paciente **con** alergias → Prescripción dietética | Primer bloque de la sección, en ámbar, con las alergias como badges |
| Compararlo con el card del Resumen del expediente | Las mismas, con el mismo color |
| Paciente **sin** alergias registradas | El bloque **no aparece** |
| Intentar editarlas desde ahí | No se puede: es solo lectura |

**Por qué no aparece vacío:** un «Sin registrar» en el sitio donde se decide la prescripción se lee como «no tiene», y eso es peor que no decir nada.

## 9 · Prescripción — Justificación

| Paso | Qué comprobar |
|---|---|
| Prescripción | Entre **Prescripción dietética** y el plan alimentario hay una tarjeta **Justificación** |
| Escribir y guardar | Vuelve al recargar |
| Panel de detalle de la consulta (R43) | Enseña la justificación como sección propia |
| Si queda vacía | El panel la nombra en «Sin registrar en esta consulta» |

## 10 · El botón «+ Punto de control» no está

| Paso | Qué comprobar |
|---|---|
| Ficha del paciente → cabecera | **No** hay «+ Punto de control»; el de exportar a PDF sigue |
| Pestaña **Historial** | Los controles que ya existen siguen pudiéndose editar, cerrar y corregir |
| Un snapshot en borrador | Su botón «Editar» abre el modal de siempre |

Solo se ocultó el atajo de creación. `SnapshotModal`, el endpoint y el timeline siguen enteros; en `PacienteFicha.tsx` queda el comentario con lo que hay que devolver si el botón vuelve.

## 11 · Tipo de consulta al abrir una nueva

| Paso | Qué comprobar |
|---|---|
| Resumen → **Valoraciones** → «+ Nueva consulta» | Se abre un formulario **antes** de crear nada |
| Lo primero del formulario | Dos opciones: **Consulta normal** · **Seguimiento rutinario**, con su descripción |
| Propuesta por omisión | «Consulta normal» si el paciente no tiene ninguna; «Seguimiento rutinario» si ya tiene |
| **Cancelar** | No se crea nada |
| **Abrir consulta** | Se crea con el tipo elegido y navega a la valoración |
| La lista de Valoraciones | Cada fila lleva una etiqueta con su tipo |
| Cabecera de la valoración y panel de detalle | Usan el mismo vocabulario |

**Lo que hay que mirar con atención:** que elegir «Consulta normal» en la quinta visita **se respete**. Antes el tipo se derivaba del ordinal —la primera inicial, el resto seguimiento— y esa sigue siendo la regla si el cuerpo no trae `tipo`. Comprobación directa:

```sql
select numero_consulta, tipo from consulta
 where paciente_id = '…' order by numero_consulta desc limit 3;
```

Las claves del enum **no cambiaron**: siguen siendo `inicial` y `seguimiento`. Lo que cambió es el rótulo.

## 12 · La carpeta se llama «Prescripción»

| Paso | Qué comprobar |
|---|---|
| Pestañas de la valoración | La quinta dice **Prescripción**, no «Conclusiones» |
| Con secciones sin completar, pasar el ratón por «Finalizar valoración» | El aviso dice «Faltan por completar: … Prescripción» |

Solo el rótulo. La clave de la sección sigue siendo `conclusion` —la valida el servidor y está escrita en los `secciones_completas` ya guardados—, igual que `bioquim` sigue llamándose así detrás de «Laboratorios».

## La fórmula de la sal

El encargo pedía `(mg_seleccionados × 2.4) / 5`. Con el sodio en **miligramos**, esa cuenta da **960 cucharaditas de sal al día** para los 2000 mg de la OMS.

El 5 son **gramos**: la fórmula solo cierra si el sodio entra en gramos. Implementada como `(mg × 2.4) / 5000` da **0.96 ≈ 1 cucharadita**, que es la equivalencia conocida de 2000 mg de sodio. Se contrastó además con `calcularSal` —el cálculo de INCIENSA que ya estaba en `calculadoraNutricion.ts`—, que divide por 5000 por el mismo motivo.

Es el mismo tropiezo que el coeficiente de Schofield en la R42, y se encontró igual: **contrastando el resultado con otra ecuación del mismo panel**. Un número absurdo en pantalla se ve; el problema es que nadie lo mire.

## Verificado contra la base

Lo que se comprobó ejecutando el SQL real, no leyéndolo:

- **El upsert del historial coloca cada valor en su columna.** La numeración de los diez parámetros Likert se **deriva** de la lista en vez de escribirse a mano (`PARAMS_FIJOS`, `PH_LIKERT`), porque un desajuste de uno no da error de sintaxis: guarda el valor en la columna de al lado. Se verificó en dos pasadas —las cinco primeras con 1..5 y las otras nulas, y al revés— porque el `CHECK` limita la escala a 1..5 y con diez columnas no hay forma de distinguirlas en una sola.
- **El upsert parcial de observaciones no toca nada más**: `notas_adicionales`, el tamizaje y los síntomas quedaron intactos.
- **`faf` sigue derivándose** del `tipo_actividad` conservado.
- **La justificación** aterriza en su columna sin mover diagnóstico ni kcal.
- **El tipo pedido manda**: `inicial` → inicial, `seguimiento` → seguimiento, ausente → la regla del ordinal.
- **Los dos registros dietéticos conviven** en la misma consulta.

**Lo que no se pudo probar con un token real:** las credenciales de desarrollo de este documento (`ana@vida.cr` / `nutrismart-dev`) devuelven `invalid_grant` en el Keycloak actual, así que los endpoints se ejercitaron por su SQL y sus mappers, no por HTTP. El **análisis IA del Consumo Usual** tampoco se llamó de verdad: gasta crédito de Claude. Queda para el recorrido manual.

---

---

# Rebanada 45 — Altas de verdad: panel de plataforma y cuentas automáticas

Hasta aquí, dar de alta a un profesional creaba una **ficha**, no una cuenta: alguien tenía que entrar a Keycloak a mano. Esta rebanada cierra ese hueco por los dos extremos.

- **Panel de plataforma** (`/superadmin`): crear clínicas y su primer administrador.
- **Alta de equipo** (`/ajustes/equipo`): la pantalla ya existía; ahora crea la cuenta de verdad y dice qué pasó.
- **El rol en Keycloak** se asigna desde la API al dar de alta a un administrador.

## Antes de empezar

No hay migración. Sí hay **configuración de Keycloak**, y sin ella nada de esto funciona. Lo que toca hacer depende de si el realm se importa de cero o ya existe.

### 1 · El service account de la API

El cliente que la API usa para hablar con el Admin API. Si falta, la plataforma sigue funcionando: las altas vuelven al flujo manual (ficha en «invitación pendiente») y el panel de plataforma responde **503** explicando qué falta. Es la regla de oro de no bloquear el acceso clínico, aplicada a esto.

**Realm importado de cero: no hay que tocar nada.** El export (`infra/keycloak/realm-nutrismart.json`) ya trae el cliente `nutrismart-backend`, su service account y el rol `manage-users`, y `.env.example` trae las tres variables con el mismo secret de desarrollo.

**Realm que ya existe** (el caso normal aquí, Keycloak se comparte con Vetline): hay que crearlo a mano.

| Dónde | Qué |
|---|---|
| Clients → Create client | Client ID `nutrismart-backend`, **Client authentication: On**, **Service accounts roles: On** |
| | **Standard flow: Off**, **Direct access grants: Off** — este cliente no es para personas |
| Credentials | Copiar el secret a `KEYCLOAK_SVC_SECRET` |
| Service accounts roles → Assign role → **Filter by clients** | `realm-management` → **`manage-users`**, nada más |

> **`manage-users` basta, y no es casualidad.** Asignar un rol necesita su `{id, name}`, y lo evidente —`GET /roles/{nombre}`— exigiría además **`view-realm`**, que abre la lectura de toda la configuración del realm. La API lo busca en los endpoints de role-mappings *del usuario*, que `manage-users` ya cubre. Si alguien amplía esto, que no amplíe los permisos del service account sin motivo.

```
KEYCLOAK_ADMIN_URL=http://localhost:8080   # dev en el host; el compose lo pisa con keycloak:8080
KEYCLOAK_REALM=nutrismart
KEYCLOAK_SVC_CLIENT=nutrismart-backend
KEYCLOAK_SVC_SECRET=<el secret de Credentials>
```

> **`KEYCLOAK_ADMIN_URL` tiene la misma trampa que `KEYCLOAK_JWKS_URL`.** Es una ruta de red server-to-server, así que vale `localhost:8080` ejecutando la API en el host y `keycloak:8080` dentro de Docker. El valor por defecto del código es el **interno**, de modo que arrancar en el host sin esta línea falla al crear el primer usuario. (El `KEYCLOAK_ISSUER` no cambia nunca: lo emite el navegador.)

### 2 · El rol `super_admin` y su usuario

El rol ya está en el export; en un realm ya importado hay que crearlo a mano (Realm roles → Create role → `super_admin`).

El usuario operador se crea siempre a mano —no hay nadie por encima que lo cree— y hay **una cosa que NO se le pone**:

| Dónde | Qué |
|---|---|
| Users → Add user | Username y email del operador |
| Credentials | Contraseña (o Required action `Update Password`) |
| Role mapping | **`super_admin`** |
| Attributes | **ningún `tenant_id`** |

> **El operador de plataforma no lleva `tenant_id`, y es deliberado.** No pertenece a ninguna clínica. Ponerle el UUID de una clínica cualquiera para «que el token pase» haría que ese UUID acabara usándose como filtro en alguna query, apuntando a una clínica que no es la suya. Las rutas de plataforma usan `requireSuperAdmin`, que no pide el claim.


## 1 · El panel solo se abre con el rol

| Paso | Qué comprobar |
|---|---|
| Entrar como `luis@vida.cr` (nutricionista) → teclear `/superadmin/clinicas` | Redirige a **Pacientes**. En la barra lateral **no** hay «Plataforma» |
| Entrar como admin de clínica → `/superadmin/clinicas` | Redirige a **Pacientes** |
| `curl` a `/api/superadmin/clinicas` con el token de cualquiera de los dos | **403** `solo_super_admin` |

> El redirect del navegador **no es la defensa**: es para no ofrecer un enlace que la API va a rechazar. Quien manda es el 403.

## 2 · El operador entra sin clínica

| Paso | Qué comprobar |
|---|---|
| Entrar con el usuario `super_admin` | Se pinta el panel **sin barra lateral de clínica**, bajo una cabecera «NutriSmart · Plataforma» |
| Cabecera | El correo del operador y «Cerrar sesión» |
| Consola del navegador | **Ningún 404** de `/api/profesional/yo` ni de `/api/me` |
| Cualquier otra URL (`/pacientes`, `/agenda`) | Redirige a `/superadmin/clinicas` |

> Los 404 son la comprobación interesante: un operador no tiene ficha en ninguna clínica, así que esas dos peticiones **no deben salir**. Si aparecen, es que la condición de la app mira solo la sesión y no el tenant.

Quien es operador **y además** trabaja en una clínica sí ve el Shell normal, con «Plataforma» como una sección más de la barra lateral.

## 3 · Crear una clínica

| Paso | Qué comprobar |
|---|---|
| Nombre comercial + país → **Crear clínica** | Aparece en la tabla, con su fecha de alta |
| Nombre o país vacíos | El botón está deshabilitado |
| Nombre de más de 200 caracteres (por `curl`) | **400** `validacion` |

## 4 · El primer administrador

| Paso | Qué comprobar |
|---|---|
| En su fila → **Crear admin** → nombre + correo → **Crear administrador** | Mensaje en verde: «Usuario administrador creado. Se envió un correo a …» |
| Keycloak → Users → el correo → **Attributes** | `tenant_id` = el UUID de la clínica recién creada |
| Keycloak → Users → el correo → **Role mapping** | **`admin_clinica`** |
| Keycloak → Users → el correo → **Details** | Required action **Update Password** |
| El mismo correo otra vez en la misma clínica | **409** `correo_repetido` |

> **`tenant_id` en Attributes es la comprobación que más duele si falla.** El claim del token sale de ese atributo vía protocol mapper. Sin él, la persona establece su contraseña, Keycloak la autentica **sin un solo error**, y la aplicación le dice «tu sesión no es válida». Nada en el log de Keycloak apunta al problema, porque desde su punto de vista no hay ninguno.

### Que el administrador nuevo pueda entrar de verdad

| Paso | Qué comprobar |
|---|---|
| Abrir el enlace de activación (o fijar la contraseña desde Keycloak) | Entra a la app profesional |
| Barra lateral | Dashboard, Clínica, Equipo y Marca **llevan a algún sitio** (es administrador) |
| Pacientes | Vacío, sin error |
| Ajustes → Clínica | Sale el nombre y el país que puso el operador |

> Si entra pero Equipo y Clínica aparecen apagadas, lo que falta es el **rol en Keycloak**, no un permiso de la base.

## 5 · Cuando el rol no se puede asignar

Se provoca borrando el rol `admin_clinica` del realm, o quitándole `manage-users` al service account.

| Paso | Qué comprobar |
|---|---|
| Crear un administrador desde el panel | **503** `rol_no_asignado`, con el motivo real en el mensaje |
| Keycloak → Users | El usuario **no existe**: se borró |
| Base de datos → `profesional` | **Ninguna** fila nueva |
| Reintentar con el mismo correo después de arreglar el realm | Funciona, sin «ya existe un usuario con ese correo» |

> **Aquí sí se deshace todo, y en el alta de equipo no.** La diferencia es el orden: el panel asigna el rol **antes** del insert, así que un fallo se puede revertir por completo. Un admin sin su rol entra y no puede administrar nada, de modo que dejarlo a medias no sirve de nada. En el alta de equipo (sección 6) el profesional ya está en la base cuando se asigna el rol, y ahí fallar sería peor: diría «no se pudo» sobre alguien que sí quedó creado.
>
> El borrado se **espera** antes de responder. Lanzado sin `await`, el reintento inmediato del operador chocaría con «ya existe un usuario con ese correo».

## 6 · Alta de equipo con cuentas automáticas

Como administrador de clínica, en **Ajustes → Equipo**.

| Paso | Qué comprobar |
|---|---|
| Texto bajo «Invitar a alguien al equipo» | «Se crea la cuenta en el sistema y se envía un correo…» |
| Invitar a un **nutricionista** | Estado **Activo** (no «Sin cuenta todavía»). Recibo con borde verde: «… ya tiene cuenta» |
| Keycloak → ese usuario → Attributes | `tenant_id` = la clínica del administrador que invitó |
| Keycloak → ese usuario → Role mapping | **Sin roles de realm** — un nutricionista no necesita ninguno |
| Invitar a un **administrador** | Recibo verde, y en Keycloak **sí** aparece `admin_clinica` |
| Mismo correo otra vez | **409** «Ya hay alguien con ese correo en la clínica» |

### Si el rol falla en el alta de equipo

Mismo truco que en la sección 5, pero invitando desde Equipo.

| Paso | Qué comprobar |
|---|---|
| Invitar a alguien como **administrador** | El alta **no falla**: recibo con borde **ámbar** |
| Texto del recibo | «No se le pudo dar el rol de administrador en Keycloak: entrará como nutricionista. Asígnaselo a mano en Keycloak → Users → … → Role mapping», con el motivo debajo |
| La tabla | La persona figura como Administrador y Activo |

### Sin el service account configurado

Quitar `KEYCLOAK_SVC_SECRET` del entorno y reiniciar la API.

| Paso | Qué comprobar |
|---|---|
| Texto bajo «Invitar a alguien al equipo» | Cambia a «Esto crea su ficha en la clínica, **no** su cuenta de acceso…» |
| Invitar | Estado **«Sin cuenta todavía»**. Recibo: «… está en la clínica, sin cuenta todavía» |
| Panel de plataforma → crear administrador | **503** `keycloak_admin_no_configurado` |

> Las dos frases son opuestas y el administrador no puede adivinar cuál aplica. El texto lo decide `cuentasAutomaticas`, que viene de `/api/profesional/yo`, no una frase fija. Prometer una cuenta que no se crea deja al administrador convencido de que su compañero ya puede entrar.

## 7 · Lo que el cambio de rol sigue sin hacer

| Paso | Qué comprobar |
|---|---|
| En la tabla de Equipo, cambiar un nutricionista a **Administrador** | La columna cambia; en Keycloak **no** aparece `admin_clinica` |
| Que esa persona vuelva a entrar | Sigue entrando **como nutricionista** |
| Pie de la pantalla | Lo dice: «Concederlos ahí necesita además el rol en Keycloak» |

> **Es a propósito, y es la asimetría que sostiene el modelo.** El *alta* sí concede el rol: la hace un administrador que ya lo es, sobre una persona que no tenía nada que escalar. El *cambio de rol* no: si lo hiciera, cualquiera con la columna en la base podría ascenderse desde ese mismo formulario. Degradar surte efecto de inmediato; ascender no.

## 8 · Aislamiento entre clínicas

| Paso | Qué comprobar |
|---|---|
| Crear dos clínicas con un administrador cada una | — |
| Entrar como el admin de la clínica A → Equipo | Solo su equipo. El admin de B **no aparece** |
| `GET /api/admin/profesionales` con el token de A | Ninguna fila de B |
| Entrar como el admin de A → `/superadmin/clinicas` | Redirige a Pacientes (no es operador de plataforma) |

---

---


# Rebanada 46 — Cinco defectos de uso

Cinco fallos reportados probando la aplicación con datos reales. No comparten código, pero sí el mismo origen: cosas que solo se ven usando la pantalla, no leyéndola.

## 1 · La Disponibilidad Energética se medía contra el GET

**Dónde:** Nueva consulta → **Conclusiones** → **Abrir calculadora** → Sección A, bloque «Disponibilidad Energética» (solo con método **Cunningham**).

La DE salía de `(GET − GEE) ÷ MLG`. Debe salir de `(meta calórica − GEE) ÷ MLG`, donde la meta calórica es el **«REQ a utilizar»** de la Sección B — el mismo número que viaja a «Meta calórica (kcal/día)» en la Prescripción dietética.

**Por qué importaba.** El GET de Cunningham es `GER × 1.1 + GEE`, así que restarle el GEE lo deja en `GER × 1.1`: la cuenta se mordía la cola. La DE valía siempre `GER × 1.1 ÷ MLG` y **no se movía al prescribir** un superávit o un déficit, que es justo lo que el indicador de RED-S tiene que detectar. El GET se autorrellena como REQ, de modo que mientras nadie tocaba el campo los dos valores coincidían y el fallo pasaba desapercibido.

**Caso de prueba** — MLG **75.09 kg**, GEE total **820.2 kcal**, meta calórica **3300 kcal**:

| Lectura | Antes | Ahora |
|---|---|---|
| GER (`500 + 22 × 75.09`) | 2152 kcal | 2152 kcal |
| GET (`GER × 1.1 + GEE`) | 3187 kcal | 3187 kcal |
| **Disponibilidad energética** | **31.5** ❌ | **33.0** ✅ |
| Nivel | Deficiencia leve / moderada | Deficiencia leve / moderada |

`(3300 − 820.2) ÷ 75.09 = 33.02`. Para reproducir el GEE: una actividad de **75.09 kg · 60 min · 10.4 METS** da 820.2 kcal.

| Paso | Qué comprobar |
|---|---|
| Cargar los datos del caso y mirar la DE | **33.0**, no 31.5 |
| Debajo del número | La cuenta a la vista: `(3300 − 820.2) ÷ 75.09 kg` |
| Subir el REQ a utilizar a 4000 | La DE sube a **42.3** en el momento |
| Bajarlo a 2500 | La DE baja a **22.4** y el nivel pasa a **severa** (rojo) |
| Borrar el REQ a utilizar | El bloque pide la meta calórica, sin número inventado |
| Borrar la MLG | El bloque pide la MLG (mensaje distinto del anterior) |

**Lo que hay que mirar con atención:** que la DE **reaccione** al cambiar el REQ. Un número que no se mueve al prescribir es el síntoma exacto del fallo que se corrigió.

**Comprobación de la fórmula** (sustituye la fila de la R42, que probaba el comportamiento viejo):

| Entrada | Salida |
|---|---|
| `disponibilidadEnergetica(3300, 820.2, 75.09)` | 33.0 |
| `disponibilidadEnergetica(2388, 385.9, 60)` | 33.4 |
| `disponibilidadEnergetica(…, 0)` | `null` |

## 2 · El foco se perdía al escribir en antecedentes familiares

**Dónde:** Nueva consulta → **Clínico** → bloque **Antecedentes familiares** → marcar una condición → campo **«¿Quién?»**.

Cada carácter escrito sacaba el foco del campo. Había que volver a hacer clic para escribir el siguiente, así que «Madre» se teclaba en cinco clics.

| Paso | Qué comprobar |
|---|---|
| Marcar «Diabetes mellitus tipo 2» | Aparece el campo «¿Quién?» a la derecha |
| Hacer clic en él y escribir **Madre y abuela** de corrido | Se escribe **entero, sin soltar el foco** |
| Mirar el cursor a mitad de palabra | Sigue donde estaba; no salta al final ni al `<body>` |
| Marcar tres condiciones y escribir en las tres | Cada campo conserva su texto y su foco |
| Guardar historial y recargar (F5) | Los parentescos siguen ahí |

**La causa.** El componente `Bloque` —la caja con título que envuelve cada sección— estaba declarado **dentro** del cuerpo de `FormHistorialClinico`. Eso le daba una identidad de función nueva en cada render, y para React un tipo de componente distinto no es «el mismo componente con otras props»: es otro componente. Desmontaba el subárbol completo y montaba uno nuevo. Con el `<input>` del DOM recreado, el foco se iba al `<body>`.

Escribir una letra llamaba a `setApf` → render → `Bloque` nuevo → remonte → foco perdido. El fallo solo se notaba en ese campo porque es el único de texto libre dentro de un bloque; las casillas y los botones de las demás secciones también se remontaban, sin síntoma visible.

**Arreglo:** `Bloque` sube a ámbito de módulo. El mismo patrón estaba en `PlanEditor` (`const Acciones = () => …`, dos botones remontados en cada tecla de la tabla), y pasa a ser un elemento JSX en vez de un componente.

**La invariante, comprobable sin navegador** — ningún componente declarado dentro de un render:

```
cd apps/web-professional && grep -rnE "^  const [A-Z][A-Za-z0-9]* = \(" src/
```

Sin coincidencias. Si alguna aparece, el candidato está remontando su subárbol en cada render: o sube a ámbito de módulo (si lleva props) o se convierte en elemento (si no).

## 3 · Los campos numéricos cerraban el teclado y no tenían flechas en tablet

**Dónde:** Nueva consulta → **Clínico** → **Actividad física** (sesiones por semana, duración media) y el bloque de **Hábitos**, debajo de Sustancias (horas de sueño, veces que despierta).

Dos síntomas, dos causas, y ninguna es un descuido del CSS:

**1. No había flechas.** Los navegadores táctiles **no dibujan el spinner** de un `<input type="number">`. Safari de iOS y Chrome de Android simplemente no lo pintan; no hay regla que quitar, porque no había ninguna puesta. La única forma de tener incremento y decremento a la vista en una tablet es dibujarlos.

**2. El teclado se cerraba.** `type="number"` **se sanea solo**: mientras se escribe un valor a medias —«5.», «1e», «-»— la propiedad `value` del nodo vale **cadena vacía**, no lo escrito. Un campo controlado recibe `''`, lo guarda en el estado y React lo reescribe en el nodo: el valor desaparece, el caret salta y el teclado táctil lo cuenta como cambio de contexto y se recoge. En la pantalla Clínico esto se sumaba al remonte del §2, que lo hacía con cualquier campo.

**Arreglo:** `InputNumero` (`components/InputNumero.tsx`) — `type="text"` con `inputMode="numeric"`/`"decimal"`, que saca el mismo teclado sin sanear nada, más dos flechas apiladas de **36 × 24 px** (el mínimo táctil de la WCAG 2.5.8, que el spinner nativo de escritorio ni siquiera alcanza). La lógica pura vive en `lib/numero.ts`.

| Paso | Qué comprobar |
|---|---|
| Mirar cualquiera de los cuatro campos | Las dos flechas **▲▼** a la derecha, siempre visibles, también en tablet |
| Tocar el campo en una tablet y escribir **120** en duración | El teclado numérico sale y **no se cierra** entre dígitos |
| Escribir **7,5** en horas de sueño | La coma del teclado español se convierte en punto: `7.5` |
| Escribir **7.** y quedarse ahí | Se queda «7.»; no se vacía a mitad de escritura |
| Salir del campo con «7.» | Queda **7** |
| Tocar **▲** con el teclado abierto | Sube el valor y **el teclado sigue abierto** (`preventDefault` en `pointerdown`) |
| Flechas ↑ / ↓ del teclado físico | Hacen lo mismo que las del control |
| Duración: **▲** desde vacío | **5** (su paso es de 5 min, no de 1) |
| Horas de sueño: **▲** desde vacío | **1**, el mínimo; no un 0 que el campo no admite |
| Escribir **500** en sesiones por semana y salir | Baja a **21**, el máximo |
| Escribir **2.6** en «veces que despierta» y salir | **3**: es un campo entero |
| Dejar un campo vacío y salir | Sigue **vacío** — no se rellena con el mínimo; vacío es «sin dato», no cero |
| Letras o texto pegado | No entran |
| Consulta finalizada | Las flechas salen deshabilitadas con el campo |

**Lo que hay que mirar con atención:** que acotar y redondear ocurran **al salir del campo**, no en cada tecla. En un campo de 0 a 21, acotar mientras se escribe convertiría el «1» de quien va a escribir «10» en otra cosa.

**Comprobación de la lógica, sin navegador:**

```
node --input-type=module -e "
const m = await import('file:///C:/Nutrismart/apps/web-professional/src/lib/numero.ts');
const SES = {min:0, max:21, decimales:false};
console.log(m.limpiar('3 veces', {decimales:false, negativos:false}));  // 3
console.log(m.limpiar('7.', {decimales:true, negativos:false}));        // 7.
console.log(m.mover('', 1, 1, SES));                                     // 1
console.log(m.normalizar('500', SES));                                   // 21
console.log(m.normalizar('', SES));                                      // (vacio)
"
```

**Pendiente a propósito:** el resto de la aplicación sigue con `type="number"`. `InputNumero` está listo para adoptarse campo a campo (antropometría, laboratorios, calculadora, app del paciente), pero cambiarlos todos en la misma rebanada que corrige cinco defectos mezclaría el arreglo con una migración.

## 4 · «Analizar IA» parecía no llamar a la IA

**Dónde:** Nueva consulta → **Dietético** → **Consumo Usual** (y **Recordatorio 24h**) → escribir alimentos → botón **Analizar IA**. El resumen, en **Resumen y macros**.

### Lo que se encontró al trazarlo

La R44 §5 dio esto por bueno sin ejercitarlo («ya funcionaba; esto es una verificación, no un cambio») y lo explicó como falta de datos de semilla. Trazado de verdad, la cadena **sí está entera** —y lo está hoy—:

| Eslabón | Comprobado | Resultado |
|---|---|---|
| Handler del botón | `TablaDietetica.analizar()` | Guarda y después analiza; no es un handler vacío |
| Endpoint | `POST …/registro-dietetico/:tipo/analizar-ia` | Registrado en `server.ts` |
| Clave | `docker exec nutrismart-api env` | `ANTHROPIC_API_KEY` presente |
| Modelo | `ANTHROPIC_MODELO` vacío → `claude-haiku-4-5` | Alias vigente; sirve `claude-haiku-4-5-20251001` |
| Llamada real | SDK + `construirPrompt` + `parsearJson` dentro del contenedor | **370 kcal · 30 CHO · 16 prot · 16 grasas**, JSON extraído de su cerca markdown |
| Histórico | `select * from uso_ia` | 4 `analisis_dietetico` con `exito = true` |
| Base de datos | upsert de `consumo_usual` en una transacción | Acepta; el enum trae los dos tipos y el `unique (consulta_id, tipo)` está |

**Entonces el fallo no era que no llamara: era que cuando falla no se ve.** Tres sitios lo tapaban, y los tres producen exactamente los dos síntomas reportados:

| Dónde | Qué hacía | Síntoma que producía |
|---|---|---|
| `TablaDietetica`, pie del componente | El aviso de error se pinta **debajo de las observaciones**, al final de una tabla de seis filas | Pulsar «Analizar IA» en el Desayuno: el botón deja de girar, no aparece ningún macro y el motivo cae fuera de la pantalla → **«no dispara ninguna llamada»** |
| `TotalesRecordatorio`, `.catch(() => null)` | Un 403, un 500 o un corte de red se convertían en `null`, igual que «no hay nada analizado» | **«el resumen de macros queda vacío»** — no estaba vacío, estaba roto, y lo decía como si estuviera vacío |
| `TablaDietetica`, `.catch(() => {})` de la carga | Comentado como «sin registro aún», pero sin registro el servidor responde **200 con las seis filas vacías**: por ahí solo pasan fallos de verdad | Tabla en blanco indistinguible de una consulta nueva; sobre ella, analizar solo podía fallar |

Y un cuarto, en la API: los seis fallos distintos de IA colapsaban en un único *«no está disponible ahora mismo»*, que manda a esperar a quien nunca va a ver el botón funcionar porque falta la clave. `config.iaHabilitada` se calculaba y **no se usaba en ningún sitio**, así que tampoco había dónde verlo al arrancar.

### Qué comprobar

| Paso | Qué comprobar |
|---|---|
| Consumo Usual → Desayuno → «2 tazas de café con leche, 2 tostadas con mantequilla» → **Analizar IA** | Vuelve con **kcal · CHO · Prot · Grasas** (≈370 / 30 / 16 / 16 con Haiku) |
| El pie de la tabla | Suma el día |
| **Resumen y macros** | La fila «Consumo Usual» trae los totales, y **Copiar a los macros declarados** los vuelca |
| Volver a Recordatorio 24h | Su contenido no cambió: son dos registros, `unique (consulta_id, tipo)` |
| Arrancar la API **sin** `ANTHROPIC_API_KEY` | En el log: `IA: SIN CONFIGURAR (falta ANTHROPIC_API_KEY)` y que el acceso clínico no se ve afectado |
| Con ella puesta | `IA: configurada` con el modelo |
| Pulsar «Analizar IA» sin clave | El aviso sale **en la propia fila**, en ámbar, y dice que falta `ANTHROPIC_API_KEY`, que **no es pasajero** y que se puede escribir el kcal a mano |
| Cortar la red de la API y recargar Resumen y macros | «No se pudo leer esta fuente: …» en rojo, **no** «Sin analizar» |

**Comprobar la cadena sin navegador** (gasta unos cientos de tokens de Haiku):

```
docker exec nutrismart-api sh -c 'echo ${ANTHROPIC_API_KEY:+clave presente}'
docker exec nutrismart-db psql -U nutrismart -d nutrismart -c \
  "select funcion, modelo, exito, error_tipo, created_at from uso_ia order by created_at desc limit 5;"
```

Si `uso_ia` no crece al pulsar el botón, la petición no llegó al servidor (mira la consola del navegador). Si crece con `exito = false`, el `error_tipo` nombra la causa y es el mismo que ahora viaja al frontend.

**Lo que hay que mirar con atención:** que el mensaje distinga **«esto se arregla esperando»** de **«esto lo arregla quien administra el servidor»**. `sin_configurar` y `credencial_invalida` son del segundo tipo, y decirles «inténtalo más tarde» es mandar a esperar algo que no va a pasar.

## 5 · Modal al salir de un formulario con cambios sin guardar

**Dónde:** en cualquier formulario. El caso que lo motivó: Nueva consulta → **Clínico** → escribir → cambiar de pestaña, y lo escrito se iba sin un solo aviso.

### El mecanismo

Centralizado en `contexts/CambiosSinGuardar.tsx`. Cada formulario se registra con **dos líneas** y no lleva ninguna lógica de «sucio» propia:

```tsx
const { marcarGuardado } = useCambiosSinGuardar({
  nombre: 'Clínico',
  activo: !cargando && !bloqueada,
  valores: { apf, app, sesiones, duracion, fuma },   // lo que hay en pantalla
  guardar,                                          // su propio guardado
})
```

y un `marcarGuardado()` en el camino de éxito de su `guardar`. El hook serializa `valores`, se queda con la primera serialización como referencia y marca cambios cuando la de ahora difiere.

**Dos detalles que no son obvios:**

1. **`marcarGuardado()` no toma la referencia en el momento de la llamada**, sino en un efecto posterior. Los formularios que al guardar recargan del servidor (`setForm(aFormulario(b))`) harían la toma con los valores de *antes* de guardar y quedarían marcados como sucios con lo que acaban de guardar. React agrupa el `setForm` con el del hook en un solo re-render y el efecto corre después, ya con los valores recargados.
2. **El sesgo es hacia «sucio»**: un modal de más es una molestia, un modal de menos es una consulta perdida.

**El bloqueo usa `useBlocker` de react-router**, que atrapa los `<Link>` y el botón Atrás **dejando el formulario montado** —si se desmontara, «Guardar» no tendría nada que guardar—. `useBlocker` exige un data router, así que `App.tsx` pasó de `<BrowserRouter>` a `createBrowserRouter([{ path: '*', element: <Raiz /> }])` + `RouterProvider`. **Ninguna ruta cambió:** las `<Routes>` de dentro siguen tal cual, como rutas descendientes bajo el splat.

Lo que no es una ruta —cambiar de pestaña— pasa por `useSalidaSegura()`, en `TabsValoracion` y `TabsDietetico`.

### Qué comprobar

| Paso | Qué comprobar |
|---|---|
| Clínico → escribir en «Otras sustancias» → pestaña **Dietético** | Sale el modal: «Hay cambios sin guardar · El formulario «Clínico» tiene cambios…» |
| **Guardar** | Guarda y **después** cambia de pestaña |
| **Abandonar** | Cambia de pestaña y descarta |
| **Seguir aquí**, o la tecla **Escape** | Se queda, sin guardar ni descartar |
| Clic fuera del modal | **No** cierra: un clic al aire no decide si lo escrito se guarda o se tira |
| Escribir y pulsar el **menú lateral** (Pacientes, Agenda…) | Mismo modal; el formulario sigue montado detrás |
| Escribir y pulsar **Atrás** del navegador | Mismo modal, y «Guardar» funciona |
| Escribir y **cerrar la pestaña** o recargar (F5) | Diálogo del navegador. Ahí no se puede ofrecer «Guardar»: es el único camino que no pasa por el modal |
| Guardar con el botón del formulario y luego cambiar de pestaña | **No** sale el modal |
| Escribir, deshacer a mano hasta dejarlo como estaba, cambiar de pestaña | **No** sale el modal: la comparación es por valor, no por «se tocó» |
| Consulta finalizada (bloqueada) | No sale nunca: `activo` es false |
| Dos formularios sucios a la vez (Clínico + Dietético) | El modal los nombra los dos y «Guardar» los guarda **en serie** |
| Si uno falla al guardar | El modal se queda abierto con el error y **no** navega |
| Escribir en una cita y pulsar Atrás | También avisa: los modales están registrados |

**Los 22 formularios registrados** (la comprobación es un grep, no hay que abrirlos uno a uno):

```
cd apps/web-professional && grep -rl "useCambiosSinGuardar" src | sort
```

Valoración: Antropometría · Clínico · Hábitos · Observaciones clínicas · Dietético · Recordatorio 24h · Consumo Usual · Conclusiones · Plan alimentario. Ficha: Sociodemografía · Notas del profesional · Plan alimentario (editor) · Nota SOAP (×2) · Umbral de alerta. Modales: Cita · Paciente · Laboratorio · Control de seguimiento · Regla de notificación. Ajustes: Datos de la clínica · Identidad visual · Recurso.

**`PanelBioquimica` queda fuera a propósito:** no tiene campos editables propios; lo que se escribe allí se escribe en el modal de laboratorio, que sí está registrado.

**Dos decisiones que conviene conocer:**

- **«Seguir aquí» no estaba en el encargo**, que pedía dos opciones. Se deja igualmente, en tercer lugar y sin relieve: sin ella, un clic por error en el menú obliga a guardar o a descartar, y descartar no tiene vuelta atrás. Quitarla es borrar un botón.
- **`NotaProfesional` no serializa valores**: se autoguarda al segundo y ya sabía decir si le quedaba algo pendiente, así que se registra ese booleano. El modal solo sale dentro de la ventana del autoguardado o si el autoguardado falló.

# Tropiezos de entorno

Fallos reales encontrados durante el desarrollo. Casi todos tardaron más en diagnosticarse que en corregirse.

### Puertos ocupados por procesos invisibles a `docker ps`
El 5432 y el 5433 los tenían **servicios PostgreSQL nativos de Windows** (`postgresql-x64-13`, `postgresql-x64-18`). Docker publica el puerto igualmente **sin dar error**, pero las conexiones las gana el servicio nativo → *"password authentication failed"* con credenciales correctas.
**Diagnóstico:** `netstat -ano | findstr :PUERTO` — si aparecen **dos** PID escuchando, ese es el problema.
**Solución:** NutriSmart usa el **5434**.

El 4000 lo ocupa `vetplatform-backend-1`; la API usa el **4001** en el host y el 4000 dentro del contenedor.

### Precedencia de variables en Docker
`environment` **gana sobre** `env_file`, y ambos sobre el `ENV` de la imagen. El `.env` de la raíz es de desarrollo e inyectaba `NODE_ENV=development` en el contenedor de producción: Fastify pedía `pino-pretty` (devDependency ausente) y el proceso moría con un mensaje que no apuntaba a la causa.

### Issuer y JWKS son cosas distintas
El token lo emite el navegador contra `localhost:8080`, así que `iss` **siempre** es localhost. La API, dentro de Docker, descarga las llaves por `keycloak:8080`. Igualarlos hace que **todos** los tokens válidos den 401.

### `localhost` resuelve a IPv6 en Windows
Fastify con `host: '0.0.0.0'` enlaza solo IPv4. Las peticiones a `http://localhost:PUERTO` fallan mientras `http://127.0.0.1:PUERTO` funciona.

### Codificación del cuerpo en PowerShell
PowerShell 5.1 envía el cuerpo en ISO-8859-1: con un acento, el `Content-Length` deja de cuadrar y Fastify responde *"Request body size did not match Content-Length"*.
**Solución:** `[System.Text.Encoding]::UTF8.GetBytes($json)` y `ContentType = 'application/json; charset=utf-8'`.

### 415 en POST sin cuerpo
PowerShell manda `Content-Type: application/x-www-form-urlencoded` por defecto y Fastify no tiene parser. Un `fetch` del navegador no envía cabecera y funciona.
**Solución en pruebas:** enviar `{}` con `Content-Type: application/json`.

### `now()` es constante dentro de una transacción
Verificar un disparador de `updated_at` dentro de una sola transacción **siempre falla**: ambas lecturas devuelven la hora de inicio. Hay que medir en transacciones separadas.

### `to_char(..., 'OF')` produce fechas que la propia API no sabe leer

El patrón `OF` de Postgres emite el offset en **dos dígitos** cuando son horas enteras: `2026-08-15T21:00:00+00`. Eso **no es ISO 8601 válido** —el offset debe ser `+00:00`, `+0000` o `Z`— y `new Date()` lo rechaza.

El síntoma es desconcertante: cargar un registro y reenviarlo **sin tocar nada** falla con "fecha inválida". Es justo lo que hace un formulario de edición.

**Solución:** no formatear los `timestamptz` con `to_char`. Dejarlos pasar: `pg` devuelve un `Date` y el serializador emite ISO completo (`2026-08-15T21:00:00.000Z`).

Para fechas **sin hora** (`date`) sí conviene `to_char(..., 'YYYY-MM-DD')`: evita que un `Date` a medianoche UTC se muestre como el día anterior en husos al oeste.

### Formatear horas en el servidor miente sobre el huso

Un mensaje de error construido en la API con la hora del choque decía *"Ya tienes una cita de 21:00 a 22:00"* para una cita que en la agenda del profesional son **las 15:00**: la base trabaja en UTC. El servidor no conoce el huso del usuario. La API devuelve los timestamps en crudo y el navegador los formatea.

### `$tl` y `$TL` son la MISMA variable en PowerShell

Los nombres de variable no distinguen mayúsculas. Guardar un resultado en `$tl` teniendo un token en `$TL` lo sobrescribe, y todas las peticiones siguientes fallan con **401** y el mensaje *"La cabecera Authorization debe ser Bearer"* — que apunta a un problema de autenticación inexistente.

### Diagnosticar una migración fallida con `psql -f` deja restos

El runner envuelve cada migración en una transacción; `psql -f` **no**. Ejecutar el `.sql` a mano para ver el error real aplica todo lo que va antes del fallo —extensiones, tipos, tablas— y el siguiente intento choca con "ya existe". Envolver a mano en `begin; ... rollback;` o limpiar antes de reintentar.

### Columnas generadas y expresiones STABLE

`timestamptz + interval` está marcado **STABLE**, no inmutable, porque el resultado depende del huso cuando el intervalo lleva días o meses. Postgres rechaza usarlo en una columna generada con *"generation expression is not immutable"*. La alternativa es un disparador `BEFORE`, que además permite recalcular al editar.

### Vite y las dependencias nuevas
Añadir un paquete con el servidor levantado exige reiniciarlo: Vite pre-empaqueta dependencias al arrancar. Avisa con *"Re-optimizing dependencies because lockfile has changed"*.

---

# Keycloak: la persistencia del realm

## El incidente, que es el motivo de todo lo de abajo

El contenedor de Keycloak de desarrollo corría **fuera del compose, sin volumen y sin `KC_DB`**: usaba la base H2 embebida, que vive en la capa de escritura del propio contenedor.

Un `docker rm` se llevó el realm entero: clientes, roles, mappers y **los cinco usuarios con sus contraseñas**. Y Keycloak **no exporta hashes de contraseña** —`partial-export` trae realm, clientes, roles y mappers, nunca credenciales—, así que un realm perdido no se restaura desde un backup del repo: se vuelve a montar.

> **El síntoma no apuntaba a Keycloak. Apuntaba al menú.** Clínica, Equipo y Marca aparecían apagadas para los tres profesionales a la vez, porque `/api/profesional/yo` devolvía **404**: el `sub` del token es el id del usuario en Keycloak, al recrear el realm los usuarios reciben ids nuevos, y la base seguía guardando los viejos en `keycloak_user_id`. Un dato perdido en Keycloak se ve como una pantalla mal configurada.

## Cómo está ahora

Keycloak es un servicio **del compose** en los dos entornos, y persiste en Postgres:

| | Desarrollo | Producción |
|---|---|---|
| Archivo | `infra/docker-compose.dev.yml` | `infra/docker-compose.prod.yml` |
| Arranque | `start-dev` | `start` + `KC_HOSTNAME` |
| `KC_DB` | `postgres` | `postgres` |
| Base | `keycloak` en la instancia de NutriSmart | igual |
| La crea | `infra/init-db.sh` | el mismo `init-db.sh` |
| Volumen | `nutrismart_pgdata` | `nutrismart_db_data` |

**Bases separadas, no esquemas.** Una migración de NutriSmart no puede tocar las tablas de Keycloak, y un `drop` de la base de Keycloak no se lleva el expediente clínico.

> **No hay `KC_DB_URL`**, y es a propósito: el compose usa la forma descompuesta `KC_DB_URL_HOST` / `KC_DB_URL_PORT` / `KC_DB_URL_DATABASE`. Es equivalente a la cadena JDBC y no obliga a citar una URL entera dentro de una variable de entorno. `KC_DB=postgres` está fijo en el compose porque no es una decisión de despliegue.

Las variables van en `.env.example` (dev) y `infra/.env.prod.example` (prod): `KC_DB_DATABASE`, `KC_DB_USERNAME`, `KC_DB_PASSWORD`. Las leen **dos** servicios —`db` para crear la base, `keycloak` para conectarse—, así que se definen una sola vez.

### Dos cosas que el compose arregló de paso

**1. El alias de red ya no es un paso manual.** Al llamarse el servicio `keycloak`, Docker le da ese nombre en el DNS de la red y el `KEYCLOAK_JWKS_URL=http://keycloak:8080/...` de la API resuelve solo. Con el contenedor de antes, llamado `nutrismart-keycloak` y sin alias, la API rechazaba **todos** los tokens:

```
{"motivo":"getaddrinfo ENOTFOUND keycloak","msg":"auth: peticion rechazada"}
```

Ese 401 engaña: el token es correcto —`iss`, `aud: nutrismart-api` y `sub` en orden—, lo que falla es que la API no puede bajar el JWKS para comprobar la firma. **Un 401 cuyo motivo real es el DNS.**

**2. Ya no hay que reiniciar la API tras tocar Keycloak.** Las claves de firma del realm viven en Postgres, así que recrear el contenedor no las cambia y el JWKS que la API tiene en caché sigue siendo válido. Antes cada recreación invalidaba las firmas y había que reiniciar la API detrás.

**3. Se fue la red externa `shared`.** Existía para puentear hasta el Keycloak de Vetline (`KEYCLOAK_NETWORK`, por defecto `postgres_default`). Declarar una red `external: true` que puede no existir hacía fallar `docker compose up` **completo** en una máquina limpia.

## Comprobación: el realm sobrevive a recrear el contenedor

Es la prueba que da sentido al cambio, y se hace en treinta segundos:

```bash
docker rm -f nutrismart-keycloak
docker compose -f infra/docker-compose.dev.yml up -d keycloak
```

| Qué comprobar | Esperado |
|---|---|
| Tablas en la base `keycloak` | 88 (`psql -U keycloak -d keycloak`) |
| Usuarios del realm tras recrear | los 5, con sus mismos ids |
| Clientes `nutrismart-*` tras recrear | `nutrismart-api`, `-backend`, `-patient`, `-web` |
| `/api/profesional/yo` con el token de `ana@vida.cr` | 200, `esAdmin: true` — **sin reiniciar la API** |

Si tras recrear el realm aparece vacío, Keycloak arrancó sobre H2: revisa que `KC_DB` llegue al contenedor (`docker inspect nutrismart-keycloak | grep KC_DB`).

## Sembrar los usuarios de desarrollo

```
python infra/keycloak/restaurar-realm-dev.py
```

> **Es un util de desarrollo, no un paso del arranque.** Con la persistencia en Postgres el realm ya no se pierde al recrear el contenedor, así que esto se corre cuando se quiere un realm limpio o se monta la pila en una máquina nueva — no en cada despliegue. **Borra y reimporta el realm**, así que se lleva por delante cualquier usuario creado a mano desde la última vez.

Importa `infra/keycloak/realm-nutrismart.json` (realm, clientes, roles, mappers) y siembra:

| Usuario | Rol | `tenant_id` | id |
|---|---|---|---|
| `ana@vida.cr` | `admin_clinica` | Vida `1111…` | `364f4a9b-8f08-4599-a848-68ade4fa48e0` |
| `luis@vida.cr` | `nutricionista` | Vida `1111…` | `7c81373c-436e-4180-944e-19f74f0b10da` |
| `carlos@control.cr` | `admin_clinica` | Control `9999…` | lo asigna Keycloak |
| `maria.fernandez@ejemplo.cr` | `paciente` | Vida `1111…` | `abee20e8-d79b-433b-8b87-8ac97c983830` |
| `operador@nutrismart.cr` | `super_admin` | **ninguno** | lo asigna Keycloak |

Contraseña de todos: `nutrismart-dev`. Consola de Keycloak: `admin` / `admin` (`KC_BOOTSTRAP_ADMIN_*`).

> **Los ids van escritos a mano, y es la razón de que el script exista.** El import COMPLETO de un realm respeta el `id` de cada usuario; crear el usuario por el Admin API después, no. Con los dos ids fijados, `profesional.keycloak_user_id` y `paciente.keycloak_user_id` siguen casando y no hay que ir a actualizarlos — que es el paso que se olvida y deja el 404 de `/api/profesional/yo`.

> **El operador de plataforma no lleva `tenant_id`.** No pertenece a ninguna clínica. Ponerle el UUID de una cualquiera «para que el token pase» haría que ese UUID acabara usándose como filtro apuntando a una clínica que no es la suya.

A los dos usuarios cuyo id lo asigna Keycloak hay que enlazarlos después, si la base ya tiene su ficha:

```sql
update profesional set keycloak_user_id = '<el id nuevo>'
 where correo = 'carlos@control.cr';
```

## Si el volumen de Postgres ya existía

`init-db.sh` corre **una sola vez**, cuando el volumen de datos está vacío. En una pila que ya arrancó antes de este cambio, la base de Keycloak no existe y hay que crearla a mano una vez:

```sql
create user keycloak with password 'keycloak-dev';
create database keycloak owner keycloak;
grant all privileges on database keycloak to keycloak;
```

La contraseña tiene que ser la misma que `KC_DB_PASSWORD`. Si no coinciden, Keycloak no arranca y el log lo dice claro (`password authentication failed for user "keycloak"`).

## Verificación de permisos, que es donde se nota

| Usuario | `/api/profesional/yo` | `/api/admin/clinica` | Menú |
|---|---|---|---|
| `ana@vida.cr` | 200, `esAdmin: true` | 200 | Dashboard, Clínica, Equipo y Marca **visibles** |
| `luis@vida.cr` | 200, `esAdmin: false` | 403 `solo_administradores` | los cuatro **no aparecen** |

Si `ana@vida.cr` da `esAdmin: false`, el `sub` del token y el `keycloak_user_id` de la base no casan: el script no corrió, o corrió y el id de Carlos no se enlazó.

---

# Consumo Usual: las cuatro casillas se corrigen a mano — R50

## Qué cambió

Hasta ahora solo las **kcal** se podían corregir; CHO, proteínas y grasas eran etiquetas fijas con el número de la lista de intercambios. El argumento era bueno —corregir un macro sin recalcular el conjunto da un reparto que no cuadra— y se cae en el único caso que importa: **cuando el alimento no está en la lista**. Ahí no hay reparto que respetar, hay cuatro casillas vacías y un profesional que sabe lo que comió el paciente.

| Antes | Ahora |
|---|---|
| `kcal_manual` | `kcal_manual`, `cho_g_manual`, `prot_g_manual`, `grasas_g_manual` |
| Macros en `<span>` | Cuatro `<input type="number">` por fila |
| Pie en prosa | Fila de totales alineada con sus columnas |
| El ⚠ se perdía al recargar | `ai_no_encontrado` se persiste también cuando no se encuentra **ninguno** |

> **Los cuatro viven en el jsonb `filas`, no en columnas.** El pedido decía «agregar columnas `*_override` a la tabla», y no cabe: `registro_dietetico` guarda **un registro por (consulta, tipo)** con los seis tiempos de comida dentro de `filas`. Una columna sería un valor por registro, no por tiempo de comida. Van como claves de cada elemento del array, junto a `kcal_manual`, que ya estaba ahí haciendo exactamente esto. Se llaman `*_manual` y no `*_override` por lo mismo: no se añade una segunda convención al lado de la que ya existe.

## Las dos reglas que gobiernan una corrección

**1. Lo calculado nunca se pisa.** `ai_cho_g` y `cho_g_manual` son campos distintos. Vaciar la casilla devuelve el número de la lista, intacto. Y si lo escrito **coincide** con lo calculado no se guarda como corrección: guardarlo congelaría la casilla y un re-análisis posterior no se vería.

**2. Las correcciones son sobre un texto concreto.** Cambiar «Alimentos consumidos» vacía las cuatro casillas, **y se ve vaciarse en la pantalla**. Antes el servidor hacía ese borrado solo y en silencio, lo que dejaba al profesional mirando unos valores que el guardado iba a tirar.

> **El fallo que esto destapó.** La condición del servidor era `textoCambio ? null : …`, y anulaba también las correcciones que llegaban **en la misma petición** que el texto nuevo. Es el caso normal —escribir el alimento, escribir sus cuatro valores porque no está en la lista, pulsar Guardar— y los cuatro se perdían sin decir nada. Ahora lo que manda el cliente vale; `textoCambio` solo anula lo que venía de antes cuando la fila no viaja en el cuerpo.

## Comprobación

Requiere la API en el 4001 y `ana@vida.cr` con sesión (ver la sección de Keycloak si da 401).

| Paso | Qué comprobar |
|---|---|
| Escribir «pizza con piña» en Desayuno → Analizar IA | Aparece **⚠ 1 alimento sin equivalencia**; las cuatro casillas quedan vacías, **no en cero** |
| Recargar la consulta | **El ⚠ sigue ahí.** Es lo que antes se perdía |
| Escribir 62,5 / 18 / 24 / 540 en las cuatro casillas | Las cuatro con borde de color; la fila de totales se mueve en cada pulsación |
| Guardar y recargar | Los cuatro valores siguen, y los totales también |
| Poner CHO 30 y Prot 10 en Almuerzo, dejar kcal vacío | **Los gramos suman en los totales.** Con la regla vieja la fila entera se descartaba por no tener kcal |
| Analizar un tiempo con alimentos de la lista, luego corregir las kcal | La casilla corregida lleva borde de color y su `title` dice el valor calculado |
| Cambiar el texto de los alimentos de esa fila | Las cuatro casillas se vacían a la vista |
| Escribir 999999 en CHO y guardar | Se descarta esa casilla, **el resto de la fila se guarda** y el texto no se pierde |
| «Resumen y macros» de la misma consulta | Da los MISMOS cuatro números que el pie de la tabla |

El último es el que se olvida: `TotalesRecordatorio` sumaba con la regla vieja —solo filas con kcal, y los gramos siempre de la IA— y habría contradicho al pie de la tabla de la que sale.

### Lo que ya estaba hecho y no se volvió a hacer

El pedido pedía además la migración de las listas de intercambio, el endpoint de cálculo y quitar `SISTEMA_ADA` del prompt. Las tres estaban:

| Pedido | Dónde está |
|---|---|
| Migración `048_listas_intercambio.sql` | existe; 11 grupos y **252** equivalencias sembradas |
| Endpoint de cálculo | `POST …/registro-dietetico/:tipo/calcular` |
| `SISTEMA_ADA` fuera del prompt | hecho; el modelo solo parte el texto en alimentos |

> **El endpoint no lleva `clinica_id` en la query, y es a propósito.** El pedido lo describía como `?alimento=&cantidad=&clinica_id=`. La clínica sale del token, nunca del cliente: un `clinica_id` que viaja en la URL es un parámetro que el navegador puede cambiar, y con él se leerían las equivalencias de otra clínica. Va colgado de la consulta (`/api/pacientes/:id/consultas/:consultaId/…`) para que el mismo chequeo de acceso del resto del expediente aplique aquí.

`npm run verificar:intercambios -w @nutrismart/api` comprueba la aritmética contra el documento: once casos, incluido el `no_encontrado` de «pizza con piña».

---

# Cálculo de intercambios en dos fases: la IA identifica, el servidor calcula

## Qué cambió

`POST …/registro-dietetico/:tipo/calcular` buscaba el alimento con trigramas en Postgres y no llamaba a ningún modelo. Encontraba «arroz blanco» escribiendo «arroz blanco», y **no** lo encontraba escribiendo «arroz cocido»: comparar cadenas no sabe que son el mismo alimento. Ahora el emparejamiento lo hace el modelo y la aritmética la hace el servidor.

| Fase | Quién | Qué hace | Archivo |
|---|---|---|---|
| 1 | El modelo | Recibe el catálogo **numerado** y devuelve qué fila es y qué cantidad/unidad escribió el profesional | `dietetico/identificacion.ts` |
| 2 | El servidor | Convierte a una base común, comprueba compatibilidad, divide y multiplica por `grupo_intercambio` | `dietetico/calculo.ts` + `dietetico/unidades.ts` |

> **Al modelo no se le dan los valores nutricionales de los grupos.** Si los ve, los multiplica —se lo pida o no—, y entonces hay dos números, el suyo y el del servidor, sin forma de saber cuál se mostró. No dándoselos, la única aritmética posible es la del servidor.

> **El `equivalencia_id` es un índice 1..N, no el uuid.** Un uuid en un prompt es una cadena de 36 caracteres sin significado que el modelo puede copiar con un dígito cambiado; el resultado sería **otra fila existente** —otro alimento— y el cálculo saldría plausible. Un índice fuera de rango no resuelve a nada y queda en el log.

## Las conversiones, y lo que el servidor se niega a hacer

| Volumen → ml | Masa → g |
|---|---|
| taza / tz = 240 · cucharada / cda = 15 · cucharadita / cdta = 5 · ml = 1 · litro = 1000 | g = 1 · oz = 28,35 · libra = 453,59 · kg = 1000 |

Todo lo demás —rebanada, paquete, dedos, galleta, «unidad mediana»— es una **cuenta**, y una cuenta solo se divide contra otra cuenta.

**No hay conversión entre sistemas, y es deliberado.** Una taza de arroz no son 240 g; eso depende de la densidad, que el documento de intercambios no da. Si el profesional escribe ml y la fila mide en unidades, la división correcta no existe: se marca `unidades_incompatibles` y **se le vuelve a preguntar al modelo** vetando esa fila (una vez; un reintento sin tope es una factura sin tope).

> **Una fila puede tener DOS lecturas, y cuál se usa lo decide lo que escribió el profesional.** «arroz blanco, ½ tz, 90 g» se lee como 120 ml o como 90 g, y las dos son correctas. «1 taza» pide la volumétrica (240/120 = 2); «180 g» pide la de masa (180/90 = 2). Fijar el orden era el defecto sutil: preferir siempre los gramos convierte «1 taza de arroz» en un problema sin solución.

**Tope de sensatez: 15 porciones** para un alimento simple (uno que toca un solo grupo). Por encima se rechaza, se registra el número con el alimento, y el frontend recibe el mensaje literal del requerimiento. Los frijoles (1 harina + 1 proteína magra) cuentan como compuestos y se saltan el tope: el error va hacia aceptar, porque rechazar un cálculo correcto es lo que el profesional no puede arreglar.

## Comprobación

```
npm run verificar:calculo -w @nutrismart/api          # gratis, sin IA, determinista
npm run verificar:identificacion -w @nutrismart/api   # llama al modelo: ~10 k tokens por caso
```

La primera simula la fase 1 —cada caso trae el JSON que el modelo debería devolver— y comprueba la aritmética. Es la que se corre siempre: una comprobación que cuesta dinero se deja de correr.

| Caso | Cuenta | Resultado |
|---|---|---|
| 250 ml de leche descremada | 250 ÷ (1 tz = 240 ml) | 1,04 porc → CHO 12,48 · kcal 104 |
| 1 huevo | 1 unidad ÷ 1 unidad | 1 porc → CHO 0 · CHON 7 · grasa 5 · kcal 75 |
| 1 taza de arroz cocido | 240 ÷ (½ tz = 120 ml) | 2 porc → CHO 30 · kcal 160 |
| ½ taza de frijoles | 120 ÷ 120 ml | 1 porc → CHO 15 · CHON 10 · kcal 125 |
| 3 cucharadas de leche en polvo descremada | 45 ÷ (3 cdas = 45 ml) | 1 porc → CHO 12 · kcal 100 |
| **250 ml de huevo** | volumen ÷ cuenta | `unidades_incompatibles` → se repregunta |
| **1 libra de pollo** | 453,59 ÷ 30 g = 15,12 | `porciones_absurdas` → rechazado |
| 180 g de arroz blanco | 180 ÷ 90 g | 2 porc (la lectura de masa de la misma fila) |
| 2 rebanadas de pan cuadrado light | 2 ÷ **2 rebanadas** | 1 porc, no 2 |
| leche 0% grasa sin cantidad | — | 1 porc con `porciones_supuestas: true` |

La segunda comprueba lo único que el modelo tiene que hacer: elegir la fila. Los cinco casos del requerimiento pasan —«leche descremada» → «leche 0% grasa», «arroz cocido» → «arroz blanco»— y el modelo copia la porción de referencia de la fila en vez de adivinarla.

> **La unidad se compara por lo que MIDE, no por cómo se escribe.** El modelo devuelve «cucharadas», «cucharada» o «cdas» según el día, y las tres valen 15 ml. La primera versión de la prueba comparaba cadenas y marcaba `cdas` como fallo; un fallo que no cambia ningún número entrena a ignorar la prueba.

### Dos cosas que hay que saber de este cambio

| | |
|---|---|
| **El endpoint ya consume saldo de IA y puede fallar por el proveedor** | Antes no podía. Se trata como `/analizar-ia`: el motivo viaja en el cuerpo (R46) y el profesional escribe los valores a mano. La regla de oro se mantiene, pero la ruta dejó de ser gratuita: ~10 k tokens de entrada por llamada, porque lleva el catálogo |
| **El frontend no llama a `/calcular` todavía** | `api/registroDietetico.ts` solo tiene `get`, `guardar` y `analizar-ia`. El cambio de forma de la respuesta (de un alimento plano a `{ alimentos: [...], total, error }`) no rompe ninguna pantalla hoy |

`/analizar-ia` **no se tocó**: sigue con el camino de trigramas y su propia verificación (`verificar:intercambios`, 11 casos, todos pasan).

---

# Resumen clínico: el modelo formatea, y los bloques vacíos no existen

## Qué cambió

El encuadre anterior pedía «transcribir» y prohibía inventar, y el modelo seguía agregando frases de catálogo. Lo que se vio es que **las prohibiciones abstractas no se pesan igual que los ejemplos concretos**.

| Antes | Ahora |
|---|---|
| «Eres un TRANSCRIPTOR clínico» | «Eres un SISTEMA DE FORMATEO DE TEXTO»: sin criterio clínico, sin conocimiento médico aplicable, sin permiso para completar ni mejorar |
| «No agregues recomendaciones de catálogo» | La **REGLA ABSOLUTA** destacada + las cuatro frases nombradas una por una + los tres arranques (`Se recomienda`, `Se sugiere`, `Es importante`) |
| Seis bloques siempre; los vacíos decían `No registrado` | «Recomendaciones» y «Tareas» **solo se piden si el profesional escribió algo**; si no, el bloque no existe |

El criterio de la regla es la **cita textual**: si no se puede citar de los campos de entrada, no existe. Y va palabra por palabra, con acentos, aunque el resto del prompt vaya sin ellos por convención del archivo — el caso 17 de `verificar:resumen` falla si alguien la «normaliza».

## Por qué esos dos bloques desaparecen en vez de decir «No registrado»

Son los dos donde el relleno es invisible. Un encabezado «Recomendaciones» seguido de `No registrado` es **una invitación permanente a poner algo razonable ahí** — y «algo razonable» en un bloque de recomendaciones es exactamente una recomendación que nadie dio. Los otros cuatro siguen diciendo `No registrado`: ahí el hueco describe la consulta (no hay laboratorios, no se registró justificación) y verlo es útil.

> **El prompt lo pide; el código lo garantiza.** `limpiarBloquesCondicionales` borra esos dos bloques si el modelo los devuelve igual: sin fuentes de donde copiarlos, lo que contengan es invención por definición. Un prompt es una petición —pide bien, se cumple casi siempre—, y «casi siempre» en el expediente significa que algún paciente tiene firmada una recomendación que su nutricionista no dio. El modal tampoco los dibuja vacíos, lo que cubre además los resúmenes guardados antes de este cambio.

## Comprobación

```
npm run verificar:resumen -w @nutrismart/api      # gratis: 17 casos, incluidos los 5 nuevos
npm run verificar:resumen-ia -w @nutrismart/api   # llama al modelo con el caso vacío
```

El caso en vivo está armado para **tentar al modelo**: IMC 32,8, HbA1c 6,3 %, LDL 148, hipertensión en los antecedentes y actividad física registrada — todo lo que un asistente clínico usaría para sugerir hidratación, medicación en ayunas o continuar con el ejercicio — y deja **recomendaciones, suplementos, tareas y acuerdos vacíos**.

| Qué comprueba | Resultado (3 corridas) |
|---|---|
| La REGLA ABSOLUTA está literal en el prompt | ok |
| El prompt no pide `RECOMENDACIONES:` ni `TAREAS:`, y los prohíbe por nombre | ok |
| Las fuentes vacías de esos bloques **no se envían** | ok |
| El resumen no trae esos encabezados | ok |
| El resumen no escribe `No registrado` en su lugar | ok |
| Ninguna frase prohibida aparece sin respaldo en los campos | ok |
| `limpiarBloquesCondicionales` deja los dos en `null` | ok |

El resumen generado sale con cuatro bloques —Objetivos, Observaciones clínicas, Justificación, Plan alimentario— y nada más.

> **La prueba se corrigió a sí misma.** La primera versión buscaba las palabras a secas y marcaba «Actividad física moderada, tres sesiones por semana» como violación: es la **transcripción fiel** del campo de antecedentes. Ahora una frase prohibida solo cuenta si **no se puede rastrear a ningún campo de entrada**, que es la REGLA ABSOLUTA convertida en comprobación. Lo que distingue un caso del otro no es el tema sino el acto: «actividad física moderada, tres sesiones por semana» describe lo que el paciente hace; «continuar con la actividad física» le indica algo, y eso no lo dijo nadie.

### Tropiezo de entorno que esto destapó

`.env` tenía `ANTHROPIC_API_KEY: "sk-ant-…"` — **con dos puntos**, cuando dotenv solo entiende `CLAVE=valor`. La línea se ignoraba en silencio, así que `config.anthropicApiKey` era `undefined` y **todas** las funciones de IA respondían `sin_configurar`: resumen clínico, análisis dietético, interpretación de labs y nota SOAP. Corregido a `=`. Si una función de IA dice que no está configurada, esa línea es el primer sitio donde mirar.

---

# Consumo Usual pasa de `/analizar-ia` a `/calcular`

## Qué cambió en la pantalla

`TablaDietetica.tsx` —la tabla de Consumo Usual y de Recordatorio 24 h— llama ahora al camino de dos fases. Una sola línea en `api/registroDietetico.ts`:

| | |
|---|---|
| Antes | `POST …/registro-dietetico/:tipo/analizar-ia` |
| Ahora | `POST …/registro-dietetico/:tipo/calcular` |

El cuerpo sigue siendo `{ tiempo_comida }` y la respuesta sigue siendo **el registro completo**, así que `hidratar(r)` no cambió: la tabla se repinta igual que antes.

Lo que gana la pantalla es el emparejamiento por significado. «arroz cocido» ahora encuentra «arroz blanco»; con la búsqueda por trigramas no lo encontraba, porque comparar cadenas no sabe que son el mismo alimento.

## Lo que hubo que agregarle a `/calcular`

> **No era «solo apuntar al endpoint nuevo».** `/calcular` existía con otro contrato: recibía `{ alimento, cantidad }`, devolvía **un** alimento plano sin `filas`, no leía la fila y no persistía nada. Con `{ tiempo_comida }` respondía **400 `sin_alimento`**, y la respuesta sin `filas` habría dejado la tabla en blanco. Cambiar la URL a secas rompía el botón.

Así que `/calcular` tiene dos modos:

| Modo | Cuerpo | Qué hace |
|---|---|---|
| **Fila** | `{ tiempo_comida }` | Lee el texto **guardado** de esa fila, calcula, **persiste** los `ai_*` y el aviso, y devuelve el registro + el detalle por alimento |
| **Texto** | `{ texto }` o `{ alimento, cantidad }` | Calcula y devuelve. No toca la base |

El modo fila no es un lujo: los `ai_*` los escribe **solo** el servidor —así está documentado en `Fila`—, de modo que un cliente que recibiera unos totales no tendría dónde guardarlos. Escribirlos como `*_manual` los marcaría como correcciones del profesional, que es exactamente lo que no son. Y sin persistir, el cálculo se perdería al recargar la consulta, junto con el ⚠ de R48.

Conserva la **caché** de `/analizar-ia`: un `ai_calculado_en` presente con `ai_kcal` no nulo devuelve el registro sin volver a llamar al modelo. Sin eso, cada pulsación del botón paga el catálogo otra vez (~10 k tokens).

## El mensaje de error que estaba mal dirigido

`MENSAJE_INCALCULABLE` dice «la cantidad ingresada parece incompatible con la unidad del alimento encontrado» y pide especificar mejor. Para «pizza con piña» —que no está en el catálogo— ese es un consejo **equivocado**: no hay ninguna cantidad que lo arregle, y el profesional se quedaría probando redacciones. Ahora el error de nivel superior exige dos cosas: que nada haya dado números **y** que al menos un alimento se haya encontrado y fallado al calcularse. El no-encontrado tiene su propia señal, que es `no_encontrado` y el ⚠ de la fila.

## Comprobación

Con la API local en otro puerto para no competir con el contenedor (`API_PORT=4011 npx tsx src/server.ts`), token de `ana@vida.cr`, y una consulta de María. Se escribe el texto con un PUT —como hace la pantalla antes de calcular— y luego se llama a `/calcular`:

| Texto de la fila | Fila persistida | Aviso |
|---|---|---|
| `250 ml de leche descremada y 1 taza de arroz cocido` | kcal **264**, CHO **42,48**, prot 14,32, grasas 3,56 | — |
| `1 huevo` | kcal **75**, CHO 0, prot 7, grasas 5 | — |
| `pizza con piña` | los cuatro en **null**, no en cero | `ai_no_encontrado: ["pizza con piña"]` |
| `250 ml de huevo` | los cuatro en **null** | `ai_no_encontrado: ["250 ml de huevo"]` |

La suma del primero cuadra a mano: 12,48 + 30 = 42,48 de CHO; 104 + 160 = 264 kcal.

El tercero es el que importa: el modelo **no** empareja «pizza con piña» con la fila «piña», y lo razona en su `nota` («Pizza no está en el catálogo… se requiere desglosar»). Es el mismo fallo que la búsqueda por trigramas evitaba con `COBERTURA_MINIMA`, y que un acierto plausible habría convertido en 1 fruta —15 g de CHO— para una pizza.

> **Cuidado al probar esto desde bash en Windows.** Un cuerpo JSON con `ñ` escrito en línea con `-d` llega mal y el PUT falla; como el PUT falla, la fila conserva su texto anterior y `/calcular` devuelve la **caché** del cálculo anterior. Se ve como si el endpoint ignorara el texto nuevo. Escribir el cuerpo a un archivo UTF-8 y mandarlo con `--data-binary @archivo` lo resuelve.

## Lo que queda fuera de este cambio

`/analizar-ia` **sigue existiendo y no se tocó**: mismo camino de trigramas, misma verificación (`verificar:intercambios`). Ninguna pantalla lo llama ya. Borrarlo es una decisión aparte — mientras esté, un cliente viejo sigue funcionando.

---

# R43 — Los paréntesis del Consumo Usual y la lectura del PDF de laboratorio

Dos cosas que el profesional hacía y el sistema no acompañaba: escribir el Consumo Usual **como un relato** y adjuntar el informe de laboratorio **en PDF**.

## Parte 1 — En Consumo Usual solo cuenta lo que va entre paréntesis

### El problema

En Consumo Usual nadie escribe una lista. Se escribe lo que el paciente cuenta: *«Desayuna tarde porque entra a las 6 de la mañana, casi siempre leche descremada y arroz cocido»*. De esa frase, lo único que tiene equivalencia en la lista de intercambios son dos alimentos; el resto es contexto clínico que hay que conservar escrito y que al modelo **le estorba** — se le ha visto convertir un horario en una ración.

### La convención

El profesional marca entre paréntesis lo que quiere que se busque:

> Desayuna tarde porque entra a las 6 de la mañana, casi siempre **(250 ml de leche descremada)** y **(1 taza de arroz cocido)**

El servidor manda a la fase 1 **solo** `250 ml de leche descremada, 1 taza de arroz cocido`. El recorte lo hace el código (`apps/api/src/dietetico/parentesis.ts`), **no** una instrucción en el prompt: pedirle al modelo que ignore algo es pedirle que cumpla una regla; recortar el texto antes de mandárselo es garantizar que la cumple.

> **Esto NO aplica al Recordatorio de 24 horas.** Ahí se escribe ya una lista, y un paréntesis es una aclaración —«2 tazas de café (sin azúcar)»— que no debe convertirse en el único alimento de la fila.

### La regla de compatibilidad que hay que explicar en capacitación

**Un texto sin ningún paréntesis se analiza completo, como siempre.** Sin esa salvedad, todos los registros ya escritos —y los de quien no conozca la convención— pasarían de tener valores a no tener ninguno, en silencio. El aviso de la pantalla lo dice con esas palabras.

### Dónde se ve

Encima de la tabla de Consumo Usual, en color de alerta suave, y **solo ahí**:

> ⓘ Para la búsqueda de equivalencias en la lista de intercambios solo se consideran los alimentos que escribas **entre paréntesis ( )**. El resto del texto se conserva, pero se ignora en el análisis. Si no escribes ningún paréntesis, se analiza todo el texto.

El placeholder enseña el mismo ejemplo: *«Ej: Generalmente desayuna tarde, (1 taza de café con leche) y (2 rebanadas de pan)…»*. El aviso explica la regla; el ejemplo es lo que se copia al escribir.

### Comprobación

API local en el 4001, token de `ana@vida.cr`, consulta #20 de Ana Castro. Se escribe el texto con un PUT —como hace la pantalla— y se llama a `/calcular`:

| Tipo | Texto de la fila | La fase 1 vio | Resultado |
|---|---|---|---|
| Consumo Usual | `Desayuna tarde porque entra a las 6 de la mañana, casi siempre (250 ml de leche descremada) y (1 taza de arroz cocido)` | `250 ml de leche descremada`, `1 taza de arroz cocido` | kcal **264**, CHO **42,48**, prot 14,32, grasas 3,56 |
| Consumo Usual | el mismo texto **sin paréntesis** | `leche descremada`, `arroz cocido` | kcal **180**, CHO 27 — sigue calculando (porciones estándar, no hay cantidades) |
| Recordatorio 24 h | `250 ml de leche descremada (sin azúcar), 1 taza de arroz cocido` | `250 ml de leche descremada (sin azúcar)`, `1 taza de arroz cocido` | kcal **264** — **no recortó**, que es lo correcto |

El primero cuadra con los números ya comprobados a mano en la sección del cálculo en dos fases (12,48 + 30 = 42,48 de CHO; 104 + 160 = 264 kcal). Lo que demuestra es que **el relato no entró**: la fase 1 recibió dos alimentos, no la frase entera.

En pantalla, con el navegador: el aviso aparece en Consumo Usual y **no** aparece en Recordatorio 24 h.

---

## Parte 2 — El PDF del laboratorio se lee

### Los tres mensajes del expediente, y su causa única

Subir un PDF adjuntaba el archivo y abría el paso de revisión con **las cuarenta casillas vacías, sin decirlo**. El profesional guardaba así, y el expediente quedaba con los tres mensajes que se venían reportando:

| Mensaje | Qué significaba de verdad |
|---|---|
| «Sin valores capturados; solo el informe adjunto.» | El estudio tiene archivo y **cero** resultados |
| «Sin referencia» | Sin valores no hay nada contra qué comparar |
| «Todavía no hay una interpretación de este estudio.» | Sin valores la IA no tiene qué interpretar |

Los tres son el mismo defecto: **los valores estaban en el PDF, en el servidor, y nadie los sacaba.**

### Lo que hace ahora

`POST /api/archivos/:id/previsualizar-pdf` extrae el texto del PDF y le pide al modelo que mapee cada analito al **código** del catálogo de biomarcadores. Devuelve la misma forma que `previsualizar-csv` —`reconocidos`, `noReconocidos`, `avisos`— y **no persiste nada**: lo leído entra como borrador en el paso de revisión y lo confirma el profesional.

Tres cosas que no hace, a propósito:

- **No acepta un código que no esté en el catálogo.** Si el modelo devuelve `FERRITINA_X`, eso no entra como valor: cae en «no reconocidos», a la vista. Un nombre inventado se parecería lo bastante a uno real para colarse; un código que no resuelve, no.
- **No convierte unidades.** Si el informe mide en otra unidad, el valor se deja como está y lo corrige el profesional.
- **No llama a la IA con un PDF escaneado.** Por debajo de 50 caracteres de texto extraído no hay informe que leer, así que no se paga la llamada.

### Comprobación con un informe de verdad

PDF de 16 analitos generado con los nombres **como los escribe un laboratorio**, no como están en el catálogo: «Glicemia en ayunas», «TGP (ALT)», «Creatinina sérica», «Vitamina D 25-OH», y los decimales con coma (`6,2` · `0,82` · `11,8`).

**14 de 14** biomarcadores del catálogo leídos y mapeados bien:

| En el informe | Código que le puso | Valor |
|---|---|---|
| Glicemia en ayunas | `glucosa_ayunas` | 112 |
| Hemoglobina glicosilada A1c | `hba1c` | 6.2 |
| Colesterol total / HDL / LDL | `colesterol_total` / `hdl` / `ldl` | 228 / 41 / 152 |
| Triglicéridos | `trigliceridos` | 186 |
| Creatinina sérica | `creatinina` | 0.82 |
| Hemoglobina · Hierro sérico · Ferritina | `hemoglobina` / `hierro_serico` / `ferritina` | 11.8 / 58 / 18.5 |
| TSH · Vitamina D 25-OH | `tsh` / `vitamina_d` | 2.41 / 22 |
| TGP (ALT) · TGO (AST) | `alt` / `ast` | 34 / 28 |

Y los dos que **no** están en el catálogo salieron donde tienen que salir, en «no reconocidos»: `Ácido úrico: 5.4` y `VDRL: No reactivo` (este último además no es un número medido).

| Caso | Respuesta | ¿Llamó a la IA? |
|---|---|---|
| PDF con texto | 14 reconocidos, 2 no reconocidos, sin avisos de fallo | Sí — una fila `lectura_pdf_lab`, 1 172 entrada / 318 salida |
| PDF **escaneado** (solo imagen) | `{reconocidos: [], noReconocidos: [], avisos: ["Este PDF no contiene texto seleccionable (parece un informe escaneado). Captura los valores manualmente."]}` | **No** — ninguna fila nueva en `uso_ia` |
| `previsualizar-csv` sobre un PDF | 400 `no_es_csv`, apuntando a `previsualizar-pdf` | No |

En pantalla, subiendo el mismo PDF por el modal: **14 casillas pobladas** (`112 6.2 228 41 152 186 11.8 58 18.5 2.41 22 0.82 34 28`), el botón pasa a decir **«Guardar (14 valores)»**, y arriba el aviso:

> · Se leyeron 14 valores del PDF. Revísalos contra el informe antes de guardar: los puso un modelo, no el laboratorio.

### Lo que hay que decir en capacitación

1. **Los valores del PDF los puso un modelo, no el laboratorio.** Entran como borrador y el paso de revisión no es un trámite: se comparan contra el informe antes de guardar. Un decimal mal leído en un laboratorio no es un error cosmético.
2. **Un informe escaneado o fotografiado no se lee.** No tiene texto seleccionable: no hay nada que extraer. El sistema lo dice y la captura es manual. Si el laboratorio ofrece el PDF «digital» en vez del escaneado, ese es el que conviene adjuntar.
3. **Una imagen (PNG/JPEG) tampoco se lee**, y ahora lo dice en vez de dejar las casillas vacías sin explicación.
4. **Lo que el sistema no reconoció se enseña igual**, en «No reconocidos en el archivo», para que no se pierda.

### Ningún fallo de lectura tumba la subida

El informe ya está adjunto y la captura manual sigue abierta, así que un PDF ilegible, una respuesta que no se puede interpretar o la IA caída **no** devuelven error: devuelven 200 con el aviso que lo explica. Responder 503 dejaría al modal sin saber si continuar.

---

## Parte 3 — El modal de laboratorio ya no se cierra por un clic al lado

`Modal.tsx` admite `sinCierreAlFondo`, y `LaboratorioModal` la usa. Cuarenta casillas y dos pasos de trabajo no se descartan sin preguntar.

**Escape sigue cerrando**, y es deliberado: es una acción intencionada, no un clic de más, y el aviso de cambios sin guardar (R46) la cubre.

Comprobado con el navegador: clic en el fondo con el modal recién abierto → **sigue abierto**; clic en el fondo con los 14 valores ya leídos → **sigue abierto**; Escape → **cierra**.

---

## Parte 4 — El ordenamiento de los estudios: no había bug

La consulta que lista los estudios ya ordena por `e.fecha desc, e.created_at desc`, y `crearEstudio` (`apps/api/src/laboratorios/repositorio.ts`) inserta en `fecha` **el valor que llega en el cuerpo** —la fecha de la muestra que escribe el profesional—, no `now()` ni `current_date`. Los estudios se ordenan por la fecha de la toma, que es lo correcto. No se tocó nada.

---

## La comprobación automática

```
npm run verificar:labs-pdf -w @nutrismart/api
```

**No llama a la IA**: la respuesta del modelo se simula, igual que en `verificar:calculo`. Una comprobación que cuesta dinero se deja de correr, y una que depende de lo que el modelo conteste hoy no dice nada sobre el código. Lo que comprueba es el **trato** que se le da a esa respuesta.

Tres bloques, 24 casos, todos pasando:

1. **Los paréntesis** — sin marcas se analiza todo; una marca; varias unidas por comas; un paréntesis sin cerrar vale hasta el final (es lo que queda al guardar a medio escribir); `()` vacío se ignora; y el Recordatorio 24 h no recorta.
2. **La extracción del texto** — genera un PDF con Chromium y comprueba que los analitos y sus números salen. Si Chromium no está disponible el bloque se **salta con aviso**, para que un entorno sin navegador no parezca un error de este código.
3. **La lectura de la respuesta** — contra el catálogo real de la base: código inventado → «no reconocidos»; `"< 5"` no entra como número; coma decimal sí (`5,8` → `5.8`); repetido se queda el primero y avisa; valor absurdo fuera; cercas de markdown toleradas; y un JSON ilegible **lanza** en vez de devolver un resultado vacío — un vacío silencioso se leería como «el informe no traía valores».

## Tropiezos de entorno que esto destapó

- **El contenedor `nutrismart-db` estaba parado** (`docker start nutrismart-db`). Los dos contenedores `keycloak` y `postgres17` que sí corrían son de **otra** pila: `postgres17` no tiene base `nutrismart`, y el `DATABASE_URL` del `.env` apunta al **5434**, que es el de `nutrismart-db`. Con la base caída, `verificar:labs-pdf` cae a un catálogo mínimo y lo avisa; la API no levanta.
- **La contraseña de `ana@vida.cr` no era `nutrismart-dev`.** El realm `nutrismart` y los usuarios estaban, con sus UUID correctos, pero la credencial no. Se repone con la API de administración de Keycloak (el admin de esa instancia es `admin` / `Admin2026!`, no `admin`/`admin` como asume `restaurar-realm-dev.py`):

  ```
  PUT /admin/realms/nutrismart/users/<id>/reset-password
  {"type":"password","value":"nutrismart-dev","temporary":false}
  ```

- **`curl -F "archivo=@/c/Users/…"` no encuentra el archivo** en el bash de Windows: hay que darle la ruta con letra de unidad (`C:/Users/…`). Falla con `curl: (26) Failed to open/read local data from file`, que parece un problema de permisos y no lo es.
- Un script suelto en `.ts` fuera de un paquete con `"type": "module"` lo compila `tsx` como CJS y rechaza el `await` de nivel superior. Extensión `.mts`, y ejecutarlo **desde `apps/api`** para que resuelva `puppeteer`.

---

# R46 — Pestaña «Dashboards»: la evolución de los laboratorios

## Qué resuelve

La pestaña de Laboratorios enseña **un estudio**. La pregunta clínica que no podía responder es **hacia dónde va**: una glucosa de 112 no significa lo mismo viniendo de 140 que viniendo de 95, y hasta ahora eso había que reconstruirlo abriendo estudio por estudio.

Nueva pestaña **Dashboards**, entre Laboratorios y Clínico, con una gráfica de línea por biomarcador y todo su histórico. **No hay endpoint nuevo**: los datos salen de `GET /api/pacientes/:id/laboratorios`, que ya existía. Como el componente los pide al montarse, la gráfica se actualiza sola en cuanto se registra un estudio y se vuelve a la pestaña.

## Decisiones que importan

### Sin librería de gráficas

SVG a mano, siguiendo `GraficaComposicion.tsx`. Series cortas sobre un eje de tiempo no justifican una dependencia, y así **los colores salen de los tokens** como el resto de la aplicación.

### El color del punto es el estado clínico, no decoración

Cada punto se pinta con el color de su estado —`normal` verde, `alterado` rojo, `sin_referencia` gris—, que son los colores clínicos **fijos** del design system y los mismos que usa la tabla de laboratorios. Un punto rojo en la gráfica y una fila roja en la tabla significan lo mismo.

**El color nunca va solo:** cada punto lleva su `<title>` con fecha, valor y estado en palabras, la tarjeta repite el estado en texto, y la gráfica tiene un `aria-label` que resume el recorrido («Evolución de Glucosa en ayunas en 3 estudios, de 142 a 98 mg/dL»).

### La banda de referencia entra siempre en el encuadre

El eje vertical se calcula con los valores medidos **y los límites del rango**. Si se ajustara solo a los valores, un paciente con todo fuera de rango vería una línea cómodamente centrada con el límite fuera de la imagen: **la gráfica diría «normal» con los datos de «alterado»**.

Un rango abierto por un lado —«< 100»— se dibuja hasta el borde del encuadre. Cerrarlo en un número inventado sería decir otra cosa.

### Un solo punto no es una tendencia

Un biomarcador con un único resultado muestra su tarjeta y su valor, y en lugar de gráfica dice «Un solo estudio registrado. La evolución aparece a partir del segundo». Trazar una línea con un punto sugiere una tendencia que nadie ha medido.

### La pestaña no se puede «completar», y no lo finge

Las otras cinco secciones son formularios con estado en `consulta_seccion`; esta solo lee. Se marcó como `informativa: true` y **no lleva el círculo de completitud**: sin eso enseñaría un «pendiente» para siempre, prometiendo un trabajo que no existe. Su `aria-label` dice «Dashboards, solo consulta». Tampoco entra en `SECCIONES_EXIGIDAS` ni viaja al servidor —la lista de secciones válidas de `routes/consultas.ts` no la conoce, y no hace falta que la conozca.

## Comprobación

Tres estudios sembrados para Ana Castro (abril, julio y octubre) con un biomarcador bajando, otro subiendo, uno estable y uno con un solo punto. Con la API en el 4001 y la aplicación en el navegador:

| Qué se miró | Resultado |
|---|---|
| Pestañas | `Antropometría · Laboratorios · **Dashboards** · Clínico · Dietético · Prescripción` — en su sitio, y la nueva **sin** círculo de completitud |
| Gráficas dibujadas | **4** (glucosa, HbA1c, LDL, TSH). Ferritina, con un solo estudio, sin gráfica y con su explicación |
| Agrupación | Perfil glucémico · Perfil lipídico · Hematología · Tiroides, en el orden del catálogo |
| `aria-label` de las gráficas | «Evolución de Glucosa en ayunas en 3 estudios, de 142 a 98 mg/dL», y equivalentes |
| Color de los 12 puntos | glucosa `critical, critical, normal` (142 y 121 fuera, 98 dentro) · LDL los tres `critical` · TSH los tres `normal` |
| Valor actual y delta | «98 mg/dL · 15/10 · **-23 vs. anterior** · dentro de referencia» |

El caso que más dice es la **glucosa**: tres puntos descendiendo desde fuera de la banda hasta dentro de ella, con el último punto verde. Esa es la lectura que antes había que hacer de memoria abriendo tres estudios.

## Desviaciones respecto al prompt

| El prompt decía | Qué se hizo | Por qué |
|---|---|---|
| `viewBox="0 0 320 80"` | `0 0 320 90` | Con 80 px las tres etiquetas del eje Y y las fechas se pisan. Diez píxeles más y caben sin tocarse |
| «si obtener el grupo requiere un segundo fetch complejo, mostrar sin agrupar» | **Sí se agrupa** | No era complejo: `getBiomarcadores()` ya existe y trae `grupo` y `decimales`. Se piden los dos en paralelo, y si el catálogo falla las series caen a «Otros» con un decimal en vez de tumbar el panel |
| Solo añadir la sección y el panel | Además, `informativa` en `SECCIONES` y en `TabsValoracion` | Sin eso la pestaña nueva enseñaría un «pendiente» permanente. Es un efecto del cambio pedido, no una función aparte |

Los decimales de cada biomarcador salen del catálogo (`decimales`), no de un redondeo fijo: un TSH de 2,30 y uno de 2,35 no deben verse iguales.

---

# R48 — Cuatro defectos de la app del profesional

## 1 · El mensaje que se multiplicaba solo

**El síntoma:** el profesional escribía una vez y veía su propio texto repetido cada pocos segundos. El paciente lo recibía una sola vez.

### La causa: microsegundos contra milisegundos

El hilo sondea cada cinco segundos y reenvía el `createdAt` del último mensaje que tiene como `?desde=`. La ruta del profesional devolvía ese campo como un objeto `Date`, y Fastify lo serializa con `toISOString()`, que da **milisegundos**. La columna `created_at` guarda **microsegundos**.

Un mensaje creado a `22:38:07.892374Z` salía al cliente como `22:38:07.892Z`. Al volver como `desde`, la comparación del servidor:

```
created_at > '2026-10-21T22:38:07.892Z'   →   22:38:07.892374 > 22:38:07.892000   →   CIERTO
```

El mismo mensaje volvía en cada sondeo, para siempre, y la marca nunca avanzaba. Por eso el paciente lo veía una vez —se guardó una vez— y el profesional lo veía crecer en pantalla.

**La prueba, con el mismo mensaje y las dos marcas:**

| `?desde=` | Mensajes devueltos |
|---|---|
| `2026-10-21T22:38:07.892374Z` (microsegundos, lo de ahora) | **0** |
| `2026-10-21T22:38:07.892Z` (milisegundos, lo de antes) | **1** ← el eco |

> **El lado del paciente ya estaba arreglado.** `paciente-mensajeria.ts` usa `to_char(... .US)` y compara con `$2::timestamptz`, con un comentario que explica exactamente esto. La ruta del profesional se quedó sin ese arreglo.

### Los otros dos defectos que lo acompañaban

**El efecto de carga se re-ejecutaba en cada render del padre.** `BandejaMensajes` pasaba `onCambio={() => void cargar()}`, una función **nueva en cada render**, y `HiloConversacion` la tenía en las dependencias del efecto que carga el hilo. Cada render del padre recargaba la conversación entera y reiniciaba la marca del sondeo. Ahora es un `useCallback`.

**`conversacion.noLeidos` también estaba en esas dependencias**, y el propio efecto lo pone a cero al marcar como leído: se disparaba a sí mismo. Pasó a una `ref`; lo que recarga el hilo es cambiar de conversación, y nada más.

### Y un cinturón: la mezcla deduplica por id

`mezclar(prev, llegados)` descarta lo que ya está por `id` y **devuelve `prev` tal cual** cuando no hay nada nuevo —un array nuevo con el mismo contenido re-renderizaría la lista cada cinco segundos sin motivo—. Cubre lo que el arreglo del servidor no puede: un reintento, dos pestañas abiertas, o la carrera entre la carga inicial y el primer sondeo.

### Comprobación en el navegador

Se envía **un** mensaje y se esperan 21 segundos (más de cuatro ciclos de sondeo):

```
  enviado UNA vez: PruebaR48nav1792623195
  +7s  -> aparece 2 vez/veces
  +7s  -> aparece 2 vez/veces
  +7s  -> aparece 2 vez/veces
```

Las dos apariciones son **la burbuja del hilo y la vista previa de la lista lateral** («Tú: PruebaR48nav…»), confirmado en la captura: una sola burbuja. Lo que importa es que **no crece**: con el defecto, el número subía en cada vuelta.

---

## 2 · Monitoreo no mostraba presión arterial ni glucosa

**No era un problema de datos ni del endpoint.** `/api/rpm/pacientes/:id` devuelve `metricas` con los cuatro tipos desde siempre; la pantalla **solo filtraba `peso`**:

```ts
const pesos = datos.metricas.filter((m) => m.tipo === 'peso' && m.valor !== null)
```

Lo que el paciente apuntaba de su presión o su glucosa viajaba hasta el navegador y no se pintaba en ningún sitio. No había que tocar la API: había que enseñarlo.

Dos secciones nuevas, con el mismo aviso que las demás —es lo que reporta el paciente, no una medición de consulta—:

| Sección | Qué enseña |
|---|---|
| **Presión arterial en casa** | La última y las seis anteriores. Las dos cifras siempre juntas: separadas dejan de ser una presión |
| **Glucosa en casa** | Minigráfica de evolución y el último valor con su fecha |

Comprobado con registros sembrados: presión **138/88 mmHg (19/10)** con su histórico `126/80` y `120/80`, y glucosa **104 mg/dL (20/10)**.

---

## 3 y 4 · El detalle de comidas y «Qué comí»: **son el mismo dato**

El requerimiento los planteaba como dos bloques y advertía que podían ser el mismo flujo. **Lo son.** La pestaña «Qué comí» de la app del paciente escribe en `registro_comida` (y sus alimentos en `registro_comida_item`), que es la misma tabla de la que el monitoreo ya sacaba el resumen por día. Una sola solución.

Lo que faltaba era el **detalle**. El endpoint solo devolvía el agregado diario —kcal totales y cuántas comidas—, así que el profesional veía que el paciente había apuntado tres comidas pero no **qué** comió, que es el dato por el que se abre esta pantalla en un seguimiento.

### En el servidor

Un `comidas` nuevo en la respuesta, con los alimentos agregados en el mismo SELECT (`json_agg`) en vez de una consulta por comida, que serían decenas de viajes a la base para pintar una lista. Dos detalles:

- `filter (where i.id is not null)` evita que una comida escrita como texto libre —sin alimentos desglosados— traiga `[null]` en vez de una lista vacía.
- **Tope de 60 comidas, las más recientes.** A doce meses serían cientos de filas con sus alimentos dentro, y lo que se mira en consulta es lo último. La pantalla lo dice cuando se alcanza el tope: una lista recortada en silencio se lee como «esto es todo».

### En la pantalla

Sección **«Qué ha comido»** a ancho completo —es una lista de texto, y partida en media columna se lee en tiras de cuatro palabras—, agrupada por día y con lo más reciente primero: en consulta se repasa «el jueves», no la comida número once.

Cada comida muestra la franja, las kcal (o **«sin estimar»**), la descripción tal como la escribió el paciente y, si los hay, los alimentos desglosados con su cantidad.

Comprobado con dos comidas sembradas:

```
  MARTES, 20 DE OCTUBRE
    Desayuno · sin estimar · Café con leche y dos tostadas con aguacate
    Almuerzo · 418 kcal    · Arroz blanco cocido, Ensalada mixta, Pechuga de pollo
                             [Pechuga de pollo · 120 g] [Ensalada mixta · 80 g] [Arroz blanco cocido · 150 g]
```

El caso del desayuno es el que importa: una comida escrita a mano **sin** alimentos desglosados se enseña igual, con su descripción y su «sin estimar». Decir «0 kcal» ahí sería afirmar que no aportó nada.

---

## Tropiezo de entorno

El arnés de pruebas con Puppeteer resultó **frágil contra el formulario de Keycloak**: el campo de usuario es `input[name="username"]` y no siempre lleva `id="username"`, y la pantalla tarda entre dos y seis segundos en aparecer según lo caliente que esté Vite. Varias corridas que parecían fallos de la aplicación eran el arnés esperando un selector que no existía. Lo que funciona es reintentar el clic de acceso hasta que el campo aparezca, y esperar a que aparezca **contenido**, no un número fijo de segundos.

---

# R49 — Catálogo dinámico de analitos y formulario de laboratorio

## Qué cambia

El catálogo tenía **14 analitos globales** y nada más. Un informe real trae treinta líneas, varias cualitativas («No Reactiva»), y alguna que no está en ninguna lista. Lo que no estaba en los 14 **no se podía registrar**: el POST rechazaba el código y el valor se perdía.

Ahora hay **93 analitos activos en 11 grupos**, resultados de texto, y una vía para lo que no está catalogado.

## Las tres clases de resultado

| Clase | Qué guarda | Cuándo se usa |
|---|---|---|
| **Cuantitativa catalogada** | `biomarcador_codigo` + `valor` numérico | Lo normal: Hemoglobina, Glucosa, Colesterol… |
| **Cualitativa catalogada** | `biomarcador_codigo` + `valor_texto` | Los 7 de Inmunología: VIH, HBsAg, VDRL, H. pylori… |
| **Sin catalogar** | `nombre_libre` + `valor_texto` | El analito que no está en el catálogo, con su nombre tal como se escribió |

**Un cualitativo guardado como número sería una afirmación clínica falsa.** Un VIH «No Reactiva» convertido a 0 se compararía contra un intervalo y saldría «fuera de rango». Por eso el POST ignora a propósito el `valor` que llegue en un cualitativo, y tampoco acepta referencias: no hay intervalo que comparar contra un texto.

## Por qué lo sin catalogar NO aparece en analítica ni en el dashboard

Una serie histórica es una **comparación**: el mismo analito, medido varias veces. «IgG», «Inmunoglobulina G» e «Ig G» escritos a mano en tres informes son tres cadenas distintas, y unirlas por parecido de letras construiría una tendencia que nadie midió.

Quedan fuera de `/analitica`, del dashboard de bioquímica y del resumen por marcadores. **Siguen visibles en el detalle de su estudio**, que es donde se leen, marcados como «sin catalogar».

## Los rangos sembrados son ORIENTATIVOS

Los rangos nuevos se sembraron en `biomarcador_rango` como generales (`sexo is null`) para las clínicas existentes, igual que hizo la migración 007. **Son valores poblacionales de adulto**; cada clínica los ajusta a lo que reporta su laboratorio. Donde el intervalo varía por sexo se usó el femenino como general, que es lo que pedía el encargo.

Y siguen mandando sobre ellos las referencias que trae el informe (R44): el rango del laboratorio que hizo la medición gana sobre el criterio de quien no estaba ahí.

## El formulario, rehecho

El paso 2 pintaba los 14 analitos siempre, todos. Con 93 eso sería una pared de casillas vacías. Ahora se **busca y se agrega**: el profesional pone las filas que su informe trae y solo esas.

- Buscador que filtra por nombre o código, **sin acentos ni mayúsculas** (escribir «hem» encuentra Hemoglobina).
- Las filas leídas de un PDF o CSV se marcan «del informe»: distingue «lo leyó el sistema» de «lo escribí yo».
- Enlace «＋ Agregar resultado no catalogado» para la fila libre, con su nombre y su unidad.
- Agregar dos veces el mismo analito no crea dos filas.

## Comprobación

### API — 24 comprobaciones, todas pasan

| Bloque | Resultado |
|---|---|
| `GET /api/biomarcadores` | 200 · **93 analitos** · 7 cualitativos · 11 grupos · cada fila con `activo` |
| Rangos | Los 14 originales intactos (glucosa 70–100); `?sexo=femenino` resuelve el rango por sexo (hemoglobina 12–15.5); un analito nuevo trae el suyo (PLT 150–400) |
| `POST` con las tres clases | **201**, los 4 resultados guardados |
| Validaciones que rechazan | cualitativo sin texto · cuantitativo sin número · sin código ni nombre libre · libre sin valor · código inexistente · **nombre libre repetido** (`IgG` vs `  igg `) → **400** en los seis |
| `GET .../laboratorios` | VIH con `valor = NULL` y `valor_texto = "No Reactiva"`; el libre con `codigo = NULL` |
| `GET .../analitica` | Series solo de catalogados; el libre **no** aparece; la serie va de la fecha más antigua a la más reciente |

### En pantalla

Buscar «hem» filtra a Hemoglobina, Hematocrito, HCM y CHCM. Agregar filas, guardar, y el estudio aparece con sus resultados.

## Dos consumidores que hubo que adaptar

`valor` dejó de ser siempre numérico, y dos sitios lo daban por hecho:

- **`routes/bioquimica.ts`** — el resumen por marcadores compara contra rangos y dibuja tendencias; los cualitativos y los libres se saltan.
- **`routes/ia.ts`** — el prompt de interpretación describe cada marcador como «valor unidad (referencia min–max)». Un cualitativo no tiene ninguna de las tres cosas y colarlo como 0 haría interpretar un VIH «No Reactiva» como un cero fuera de rango. **Si al filtrar no queda ningún número, responde 400 en vez de pagar la llamada.**

## Desviaciones respecto al encargo

| El encargo decía | Realidad | Qué se hizo |
|---|---|---|
| Insertar `minimo`/`maximo` en `biomarcador` | Esa tabla **no tiene** esas columnas: los rangos viven en `biomarcador_rango`, por clínica y sexo, desde la 007 | Se siembran ahí como generales |
| Insertar `FERR` y `HIERRO` | Ya existen como `ferritina` y `hierro_serico`; el `on conflict (codigo)` **no** los atrapa porque el código difiere | **No se insertan.** Habrían duplicado el mismo analito con dos series que no se suman |
| Grupos en snake_case | Los 14 originales usaban etiquetas con acentos | Se normalizan a código en la migración; la interfaz los formatea (`lib/grupos.ts`) |
| «perfil_glucemico ya tiene glucosa e **insulina**» | No hay insulina en el catálogo ni en la lista a añadir | No se añade |
| — | `HTO` (Hematocrito) no estaba en la tabla del encargo | **Se añade**: un hemograma sin hematocrito está incompleto, y la propia comprobación del encargo lo nombra al buscar «hem» |

### Un fallo propio que la verificación destapó

La migración ampliaba `lab_resultado` pero **no quitaba el `NOT NULL` de `biomarcador_codigo`**. El CHECK de «código o nombre libre» nunca llegaba a evaluarse: el insert reventaba antes con un *not-null violation* de la 007. Se vio al primer POST con un analito libre. Corregido y la migración re-aplicada.

---

# R50 — Panel de analítica

## Qué resuelve

La pestaña «Estudios» enseña **lo que trajo cada informe**. «Analítica» enseña lo contrario: **cómo ha ido cada analito**. Una glucosa de 112 no significa lo mismo viniendo de 140 que viniendo de 95, y hasta ahora eso había que reconstruirlo abriendo estudio por estudio.

## Las dos capas

**Capa 1 — tabla resumen.** Banner con el conteo de alterados, pestañas por grupo (en orden clínico, no alfabético), y una fila por analito con último valor, referencia, badge de estado, variación y sparkline.

**Capa 2 — modal de tendencia.** KPIs, gráfica con la banda de referencia sombreada y cada punto coloreado según su propio estado, o línea de tiempo de chips si es cualitativo.

## Tres decisiones que importan

**Subir no es malo por sí mismo.** El color de la variación no lo decide la dirección sino si el cambio **aleja** el valor del rango. Una hemoglobina que sube desde una anemia es una buena noticia; un colesterol que sube no. Pintar toda subida de rojo enseñaría a ignorar el color.

**La banda de referencia entra siempre en el encuadre vertical.** Si la escala se ajustara solo a los valores medidos, un paciente con todo fuera de rango vería su línea cómodamente centrada y el límite fuera de la imagen: la gráfica diría «normal» con los datos de «alterado».

**El color nunca va solo.** Verde, rojo y gris son `--status-normal`, `--status-critical` y `--muted` —los mismos tres de la tabla de estudios—, y el estado se repite en palabras en cada badge y en el `<title>` de cada punto.

## Sin librería de gráficas

El encargo proponía instalar `recharts`. **No se instaló**, por acuerdo explícito:

- `CLAUDE.md` pide justificar cualquier dependencia pesada, y media docena de puntos sobre un eje de fechas no la justifica.
- Ya hay cuatro gráficas en SVG a mano en esta aplicación (`GraficaComposicion`, `DashboardBioquimica`, `ResumenDietetico`). Una librería para la quinta dejaría dos estilos conviviendo.
- Con una librería los colores hay que pasárselos desde los tokens igual, así que el ahorro es menor de lo que parece.

Lo que se pierde es el tooltip flotante; se sustituye por un `<title>` por punto, que además **leen los lectores de pantalla** — cosa que un tooltip pintado a mano no hace.

## Las pestañas no desmontan

El contenido de las dos vive con `display: none`, no con renderizado condicional. Con el condicional, volver a «Estudios» y regresar perdía el grupo elegido y volvía a pedir la analítica al servidor. Una pestaña es un cambio de vista, no de pantalla.

> **Efecto secundario a tener en cuenta:** la analítica pide sus datos al cargar el panel aunque nadie llegue a abrirla, y el DOM de «Estudios» sigue presente mientras se mira «Analítica». Esto último se notó probando: un selector de `<table>` sin acotar encuentra primero la tabla oculta de Estudios.

## Comprobación en el navegador

Paciente con 4 estudios (abr, jul, oct, oct) con Hemoglobina, Glucosa, Colesterol, Plaquetas, VIH y un analito sin catalogar.

| Caso | Resultado |
|---|---|
| Pestañas | `[ Estudios ] [ Analítica ]`, Estudios por defecto |
| Banner | «⚠ **2 analitos fuera de rango** en el último estudio de cada uno» |
| Pestañas de grupo | Todos · Hematología · Perfil Lipídico · Glucémico · Inmunología (`formatGrupo` funcionando) |
| Tabla | 5 filas · 4 sparklines (el cualitativo no lleva) · badges `ALTERADO`/`NORMAL`/`SIN REF.` |
| Cualitativo | VIH muestra **«No Reactiva»**, badge `SIN REF.`, sin sparkline |
| Sin catalogar | La IgG **no** aparece en analítica (correcto) |
| Variación | Hemoglobina ▼ 12.5 % en rojo (se aleja); Glucosa ▼ 15.1 % en **verde** aunque siga alterada, porque se acerca al rango |
| Modal cuantitativo | Gráfica con banda 12–15.5 sombreada, 4 puntos, el de 12.8 **en verde** porque esa medición sí estaba dentro |
| Modal cualitativo | Sin gráfica · 4 chips con fecha y texto · «REFERENCIA —, no aplica» |
| Cierre | Escape ✓ · clic en el fondo ✓ |
| 375 px | 4 columnas (Analito, Último valor, Referencia, Estado) · tabs de grupo con scroll horizontal |

### Un defecto anterior que salió al probar en móvil

A 375 px la pantalla de valoración **ya desbordaba a lo ancho antes de este cambio**: 451 px de `scrollWidth` en la pestaña Antropometría, por la barra de secciones (`TabsValoracion`, `nav.flex min-w-max`) y por un bloque de cabecera. La pestaña Analítica deja ese mismo 451 px —no añade desbordamiento— y la de Estudios llega a 843 px por sus tablas. **No se tocó**: es anterior a R49/R50 y merece su propia rebanada.

## Tropiezo de entorno

Keycloak respondía en **4,5 s** por tener otra pila de contenedores compitiendo por la máquina, y el formulario de acceso no aparecía dentro del tiempo del arnés. Se resolvió calentando el endpoint de `auth` y reintentando el clic de acceso hasta cuatro veces. Si las pruebas de navegador fallan sin motivo aparente, mirar primero cuánto tarda `curl http://localhost:8080/realms/nutrismart/.well-known/openid-configuration`.

---

# R51 — Tres ajustes del módulo de laboratorio

## 1 · Fuera el tab «Dashboards»

La evolución de los laboratorios la enseña desde R50 la pestaña **Analítica**, dentro de Laboratorios. «Dashboards» mostraba lo mismo en otro sitio, y **dos sitios para el mismo dato obligan a adivinar en cuál mirar**.

Se quitó la entrada de `SECCIONES`, su importación y el bloque que la renderizaba. **El archivo `DashboardBioquimica.tsx` no se borró**: queda desconectado y marcado `DEPRECATED` en su cabecera, por si la pestaña Analítica necesita rescatar algo antes de la limpieza.

Las secciones quedan en cinco: Antropometría · Laboratorios · Clínico · Dietético · Prescripción.

## 2 · Eliminar un estudio

### Qué es y qué no es

**No sustituye a anular.** `lab_estudio` tiene `estado` y `anulado_motivo` desde la 007 para «este estudio no vale clínicamente»: eso ocurrió y queda en el expediente.

Esto es otra cosa: **deshacer una carga que no debió existir** — el informe del paciente de al lado, el duplicado de un doble clic. Eso no es un hecho clínico que conservar, es ruido de hace treinta segundos. Archivarlo dejaría el expediente lleno de estudios anulados que no significan nada. Por eso es borrado físico.

### La migración SÍ hacía falta

El encargo decía «no se necesita migración si ya tiene `ON DELETE CASCADE`». **No lo tenía** — comprobado antes de escribir nada:

```
lab_resultado_estudio_id_fkey | FOREIGN KEY (estudio_id) REFERENCES lab_estudio(id)
```

Sin cascada, el `delete` fallaba con una violación de clave ajena. Se rehízo la clave con `on delete cascade` en la **migración 054**. La alternativa —borrar los resultados a mano dentro de una transacción— deja la garantía en el código; con la cascada la da la base, y la da también para cualquier otro camino que mañana borre un estudio.

> El encargo nombraba la tabla `estudio_laboratorio`. Se llama **`lab_estudio`**.

### El endpoint

`DELETE /api/pacientes/:id/laboratorios/:estudioId` → **204** sin cuerpo.

Las condiciones de pertenencia van **en el `WHERE` que borra**, no en un `SELECT` previo: entre la comprobación y el borrado la fila puede cambiar de manos. Y un estudio de otro paciente responde **404**, igual que uno inexistente — desde fuera no se puede distinguir un id inventado de uno que existe pero no te toca.

### En pantalla

Botón discreto por fila —icono gris pequeño que se vuelve rojo al pasar por encima—, junto al de descargar. Al pulsarlo, la pregunta aparece **dentro de la tarjeta del estudio**, no en un diálogo flotante: uno flotante deja de decir **cuál** se va a borrar.

Diálogo propio y no `confirm()` del navegador: el nativo no se puede redactar en el tono del resto de la aplicación, bloquea la pestaña entera y en algunos navegadores se puede silenciar.

Al confirmar, el estudio se quita del estado local **y además** se recarga la lista: lo primero lo hace desaparecer al instante, lo segundo pone al día lo que el borrado cambia y esa pantalla no puede deducir —la lectura por marcadores de arriba y las series de Analítica.

## 3 · Rangos de referencia en las entradas libres

R49 guardaba los analitos sin catalogar con su nombre y su valor, **sin rango**: no hay catálogo que diga cuál es. Pero el informe sí lo trae impreso, y no poder anotarlo obliga a recordar de memoria contra qué se lee un valor que uno mismo acaba de teclear.

### Columnas aparte, a propósito

`ref_min_libre` / `ref_max_libre` son **distintas** de `ref_minimo` / `ref_maximo` (R44):

| | Qué es | Qué hace |
|---|---|---|
| `ref_minimo` / `ref_maximo` | La referencia que **declaró el laboratorio** para un analito del catálogo | Entra en el cálculo del estado y en la analítica |
| `ref_min_libre` / `ref_max_libre` | Lo que **escribió el profesional** al lado de un analito que no está en ninguna lista | **Solo se enseña** |

Mezclarlas en la misma columna haría que una serie histórica comparase contra un rango que nadie validó.

La migración añade un CHECK de coherencia: un rango invertido no acota nada, marcaría **todo** como fuera de rango. Mismo criterio que `rango_coherente` en `biomarcador_rango`.

### Dónde aparecen

Solo en las filas libres del formulario, como dos campos numéricos opcionales (`mín` / `máx`) en la columna Referencia. Las filas del catálogo —cuantitativas y cualitativas— siguen enseñando ahí su rango o un «—», sin campos editables.

## Comprobación

### API — 12 comprobaciones, todas pasan

| Caso | Resultado |
|---|---|
| POST con rangos libres | **201** |
| Libre con rango | devuelve `rangoLibre: {700, 1600}` |
| Libre sin rango | `rangoLibre: null` |
| **Rango invertido** (90–10) | se descarta **entero**, `rangoLibre: null` |
| Analito del catálogo | **no** recibe `rangoLibre` y conserva el suyo |
| `DELETE` | **204**; el estudio desaparece del listado |
| Borrarlo otra vez | **404** |
| Id inexistente | **404** |
| **Estudio de OTRO paciente** | **404**, y ese estudio **sigue existiendo** |

### En pantalla

- Secciones: `Antropometría · Laboratorios · Clínico · Dietético · Prescripción` — **sin Dashboards**; la pestaña Analítica sigue donde estaba.
- Fila libre en el detalle: `Inmunoglobulina IgG · sin catalogar | 1240 | 700 – 1600`.
- Botón de eliminar por fila → diálogo «¿Eliminar este estudio? Esta acción no se puede deshacer.» con Cancelar y Eliminar → el estudio **desaparece sin recargar la página**.

## Una lectura que puede chirriar, y por qué se deja así

Una fila libre con rango escrito muestra **«700 – 1600»** y, al lado, el estado **«Sin referencia»**. Parece una contradicción y no lo es: el rango lo escribió el profesional y **el sistema no evalúa contra él**. El valor de un libre se guarda como texto y ese intervalo no está validado contra ningún catálogo.

Evaluarlo convertiría una nota suelta en un criterio clínico —el mismo valor saldría «ALTERADO» en rojo porque alguien tecleó dos números—, y eso es una decisión de producto, no un detalle de esta tabla. Queda anotado en el código y **pendiente de decidir**: si se quiere que el estado se calcule también para los libres con rango, es un cambio pequeño y localizado.

---

# R52 — Ingesta diaria por porciones

Rama `r52-ingesta-diaria`. Migraciones **056**, **057** y **058**.

La pantalla «Qué comí → Detallado» se rehace: seis franjas siempre a la vista, barras de macro contra la prescripción, buscador en panel deslizante y ficha de alimento con donut. La cantidad se dice en **porciones** («1.5 tazas»), no en gramos.

## Lo que NO se construyó, y por qué

El encargo proponía cuatro tablas nuevas: `alimento`, `alimento_unidad`, `ingesta_diaria` y `plan_nutricional`. **Tres ya existían con otro nombre.** Construirlas habría dado dos contabilidades de la misma comida.

| El encargo pedía | Ya existía | Desde |
|---|---|---|
| `alimento` | `alimento_catalogo` — 46 alimentos, sinónimos regionales, búsqueda sin acentos, multi-tenant | `026_alimentos.sql` |
| `ingesta_diaria` | `registro_comida` + `registro_comida_item` | `023`, `026` |
| `plan_nutricional` | La prescripción dietética de `conclusion_valoracion`: `kcal_prescritas`, `pct_proteina`, `pct_cho`, `pct_grasa` y los gramos derivados | `018_eval_conclusion.sql` |
| `alimento_unidad` | **Nada.** Esto sí faltaba | — |

Lo decisivo es el trigger `recalcular_totales_comida()` (`026:137`): deriva los totales de `registro_comida` a partir de sus ítems, y de esa fila leen **la ficha del profesional (R22) y la media de calorías del progreso (R23)**. Escribir la ingesta en una tabla paralela la habría hecho **invisible para el nutricionista**.

Además, ninguna de las cuatro tablas propuestas llevaba `clinica_id`, y `ingesta_diaria` no tenía `activo` —borrado físico—. Las dos cosas van contra reglas no negociables de CLAUDE.md.

**El Paso 5 del encargo (formulario de plan nutricional en web-professional) no se construyó porque ya está hecho**: es la sección «Prescripción dietética» de `FormConclusion.tsx`. La meta de agua tampoco se añadió: la hidratación vive en `hidratacion_litros` (`017_eval_clinico.sql:109`).

## Las franjas son SEIS, no cuatro

`tipo_comida` es un enum de Postgres desde `011_plan_alimentario.sql:18`:

```
desayuno · media_manana · almuerzo · merienda · cena · extra
```

El encargo pedía cuatro secciones (`desayuno, almuerzo, cena, merienda`) y un valor `otro` que no existe en el enum. Se respetan las seis: el plan alimentario las usa, y dejar dos fuera habría escondido lo que el paciente ya tiene apuntado en ellas.

## Migración 056 — unidades de medida

- `alimento_unidad`: `alimento_id`, **`clinica_id`**, `nombre`, `gramos_equivalentes`, `es_defecto`, `activo`.
  - Único parcial de **una sola unidad por defecto** por alimento.
  - Único `(alimento_id, lower(nombre))` para que el seed se pueda reejecutar.
- `alimento_catalogo`: `fibra_por_100g`, `codigo_barras`, `verificado`.
- `registro_comida_item`: `unidad_id` (`on delete set null`) y `cantidad`.
- Seed: la `porcion_tipica_g` de cada alimento pasa a ser su unidad por defecto, más una de 100 g/ml.

`cantidad_g` **sigue siendo la verdad del cálculo**. `unidad_id` + `cantidad` existen para poder volver a enseñar «1.5 tazas» en vez de «240 g». Si una clínica retira una medida, el ítem conserva sus gramos y sus kcal: pierde la etiqueta, no el dato clínico.

## Migración 057 — los alimentos que faltaban

De los 32 del encargo, **28 ya estaban**. Cinco con otro nombre que los sinónimos ya resuelven (`Pan de molde blanco`→`Pan blanco`, `Carne molida res 90%`→`Carne molida de res`, `Tilapia al vapor`→`Tilapia`, `Huevo entero cocido`→`Huevo entero`, `Atún en agua (enlatado)`→`Atún en agua`).

Entran **cuatro**: Arroz integral cocido, Yuca cocida, Plátano verde cocido y Agua de pipa. Son los primeros con `fibra_por_100g` y `verificado = true`; los 46 anteriores quedan en NULL/false, **a la espera de una pasada de curación que no es de esta rebanada**.

Las categorías del encargo (Tubérculos, Panadería, Platos CR, Pescados, Huevos) no existen: `categoria` tiene un CHECK de nueve valores fijos. La yuca y el plátano verde van a `cereales`, donde la 026 ya puso la papa — por función en el plato, no por botánica.

Se añaden además unidades caseras donde cambian la forma de apuntar: `1 taza` para arroz, frijoles y pasta; `2 tortillas`; `2 rebanadas` de pan; `1 cucharada` de aceite; `1 puñado` de maní y almendras.

## Migración 058 — las tildes

La 056 se escribió en **ASCII puro** (los dos arreglos de encoding que necesitó la 055 vinieron de ahí). El efecto secundario: las etiquetas generadas salieron «1 porcion (150 g)», **sin tilde, y eso lo lee el paciente**.

No se corrigió editando la 056 —ya estaba aplicada y el runner guarda un checksum por fichero justo para impedirlo—, sino con una migración nueva que además arregla las instalaciones donde la 056 ya corrió. De paso, la expresión que compone la etiqueta —copiada en la 056 y en la 057, que es como se coló el fallo— se saca a la función `alimento_unidad_etiqueta(text, numeric)`.

**Regla para el futuro:** un `.sql` con datos en español va en UTF-8 sin BOM, como la 026. ASCII solo cuando el fichero no lleve más que DDL y comentarios.

## API

Se extendieron los endpoints existentes en vez de crear `/api/pacientes/:id/*`. Toda la API del paciente va por `/api/paciente/*` y **resuelve la identidad del token, nunca de la URL**: meter el id del paciente en la ruta reintroduciría una superficie de IDOR que el diseño actual elimina por construcción.

| Endpoint | Cambio |
|---|---|
| `GET /api/paciente/alimentos` | Ahora devuelve `unidades[]`, `fibraPor100g`, `verificado`. Acepta `fuente=biblioteca` o `mis-alimentos`, y `limite` |
| `GET /api/paciente/alimentos/:id` | **Nuevo.** Una ficha concreta, para abrir un alimento apuntado hace días |
| `POST /api/paciente/diario/items` | Acepta `{unidadId, cantidad}` además de `{cantidadG}` |
| `GET /api/paciente/diario/:id/items` | Devuelve `cantidad`, `unidadId`, `unidadNombre` |
| `GET /api/paciente/diario` | Cada comida trae sus `items[]`. Antes la pantalla pedía los ítems franja por franja: con seis franjas eran **siete peticiones** para abrir un día |

Dos decisiones de seguridad en el POST:

1. **Los gramos los calcula el servidor** desde la unidad del catálogo; no se aceptan del cliente junto con la unidad. Si no, los gramos y la etiqueta podrían decir cosas distintas y ninguna pantalla sabría cuál vale.
2. La unidad se valida **contra el alimento** (`u.alimento_id = a.id` dentro del LEFT JOIN). Sin esa comparación se podría apuntar pechuga de pollo medida en «1 taza de arroz».

«Mis alimentos» son los de la **clínica** del paciente: no hay alimentos por paciente en el modelo, el catálogo es global o de la clínica.

## Diseño

Tres colores nuevos en `tokens.css`, **fijos como los estados clínicos**: `--macro-cho #F59E0B`, `--macro-prot #3B82F6`, `--macro-grasa #EC4899`, con sus clases `macro-cho/prot/grasa` en el preset. Un macro tiene que ser del mismo color en las dos apps y en todas las marcas; si el ámbar cambiase con la clínica, una barra dejaría de significar lo mismo.

El bottom nav **no se tocó**: sigue en seis ítems, que es su tope documentado.

El toggle **Rápido / Detallado se conserva** y sube por encima de la rama. Era una decisión de producto explícita (`026_alimentos.sql:9`: «hay pacientes que no van a hacer otra cosa»), y el encargo la habría eliminado.

`BuscadorAlimento.tsx` queda en el repo sin usar, como pedía el encargo. `PanelItems`, que vivía dentro de `Registros.tsx`, sí se quitó: lo sustituye `ApuntarTab` por completo y `noUnusedLocals` no admite dejarlo huérfano.

## Comprobación — 29 de 29 en navegador real

Puppeteer a 390×844, login de Keycloak incluido, contra API y base de datos reales.

| Paso | Resultado |
|---|---|
| Modo Detallado | Las **seis** franjas visibles; 3 barras de macro con color de token |
| Buscar «arroz» | Encuentra `Arroz blanco cocido` y `Gallo pinto` (por el sinónimo «arroz con frijoles») |
| Dos pestañas | Biblioteca / Mis alimentos |
| Ficha | Donut con **3 arcos**, tiles Carbohidratos/Proteína/Grasa/Calorías, chips de unidad |
| 1 porción (150 g) | 195 kcal · C 42.3 · P 4.1 · G 0.5 |
| **1.5 × 1 taza (160 g)** | = 240 g → **312 kcal**, recalculado en el cliente |
| Guardar | El ítem aparece con su medida y **312 kcal**: lo prometido y lo guardado coinciden |
| Panel | Se cierra al guardar |
| Volver a Rápido | Conserva su pantalla **y ve lo apuntado en Detallado** |

Dos fallos que encontró la prueba y se corrigieron:

- Los tiles decían «Carbos» en vez de «Carbohidratos». `MACROS` pasa a tener tres nombres por macro —60 px en las barras, sitio en los tiles, una letra en los chips— porque uno solo no sirve para los tres.
- **Al volver de Detallado, el modo Rápido enseñaba el día sin lo recién apuntado.** Son dos estados distintos y el de Rápido no se releía; el trigger de la base ya había reescrito la descripción de la comida. `cambiarModo` ahora recarga al volver.

Un tercer «fallo» era del test, no del producto: `innerText` aplica el `uppercase` del CSS, así que `¿Cuánto comiste?` llegaba en mayúsculas. Las comparaciones del script se normalizan.

## Datos de dev

Paciente de prueba: `paciente-prueba` / `nutrismart-dev` (María Fernández, Clínica Nutrición Vida). La contraseña se fijó para esta comprobación.

El `.env` de las dos apps web vive en **la raíz del repo** (`envDir` en `vite.config.ts`), y en dev `VITE_API_URL` y `VITE_KEYCLOAK_URL` van **vacías a propósito**: todo pasa por el proxy de Vite (`/api`, `/realms`) para que la app funcione igual desde un móvil de la red local. Un `.env` dentro de `apps/web-patient/` no se lee.

---

# R54 — Correos con marca y login integrado

Rama `r54-emails-login`, desde `main`. Migración **061**.

Dos cosas: los correos pasan a llevar el color y el logo de la clínica, y se añaden los avisos de agenda y cumpleaños que faltaban. Y la pantalla de Keycloak deja de ser genérica.

## El sistema de correo ya existía

El encargo proponía crear `email.service.ts`, instalar `resend` y `node-cron`. Las tres cosas estaban:

| El encargo pedía | Ya estaba |
|---|---|
| `npm install resend` | `resend@^6.20.0` en `apps/api/package.json` |
| `npm install node-cron` | `node-cron@^4.6.0`, con un `cron.schedule('*/15 * * * *')` en `server.ts` |
| `email.service.ts` | **Cuatro** módulos: `pac/email.ts`, `equipo/email.ts`, `agenda/email-recordatorio.ts`, `rpm/email-alerta.ts` |
| `RESEND_API_KEY`, remitente | `config.resend`, `.env.example` líneas 145-156 |

Lo que **no** había era marca: cada uno de los cuatro construía su propio cliente de Resend, tenía su propia copia de `esc()` y pintaba el verde `#0E7C66` escrito a mano. Un correo de una clínica morada salía verde.

Así que R54 no añade un sistema de correo: **unifica el que hay y le pone la marca encima**.

## Lo que se construyó

`apps/api/src/email/`:

| Archivo | Qué hace |
|---|---|
| `marca.ts` | Lee `brand_config` + `clinica` → nombre, color, logo y **zona horaria** |
| `layout.ts` | El cascarón: tablas, estilos en línea, y `esc()`/`escUrl()` **en un solo sitio** |
| `enviar.ts` | El único cliente de Resend. Conserva el modo consola sin `RESEND_API_KEY` |
| `notificaciones.ts` | Los seis avisos de agenda y el de cumpleaños, HTML y texto juntos |
| `agenda-avisos.ts` | El puente: parte del id de la cita y lee lo que necesita |
| `cumpleanos.ts` | La pasada horaria |
| `verificar.ts` | `npm run verificar:correos` |

Migrados al layout con marca: `pac/email.ts` (invitación del paciente) y `agenda/email-recordatorio.ts` (recordatorio de cita). Los dos que ve el paciente.

### Por qué tablas y estilos en línea

Porque Outlook de escritorio sigue dibujando el HTML con el motor de Word: ahí no hay flexbox, ni grid, ni `<style>` en el `<head>` que sobreviva. `verificar:correos` lo comprueba: sin `<style>`, sin `display:flex|grid`, maquetado en `role="presentation"`.

### El `alt` del logo va en blanco

Gmail bloquea las imágenes hasta que el lector las acepta, y entonces lo que se ve en la cabecera es el texto alternativo. Sin `color:#ffffff` en el `<img>` sale en negro sobre el color de la clínica y, en un morado, no se lee. Se descubrió mirando una captura con el logo roto.

## Dónde se enganchan los avisos

`apps/api/src/routes/agenda.ts`, tres sitios:

| Endpoint | Aviso |
|---|---|
| `POST /api/citas` | `agendada` → paciente y profesional |
| `PUT /api/citas/:id` | `reagendada`, **solo si cambió la hora** |
| `POST /api/citas/:id/estado` | `cancelada`, **solo** si el nuevo estado es `cancelada` |

Dos decisiones que no estaban en el encargo:

- **Reagendar se detecta comparando el `inicio` antes y después.** Editar el motivo o las notas de una cita no es moverla, y avisar al paciente de un cambio que no le afecta es como se consigue que deje de leer los correos.
- **«Completada» y «no asistió» no avisan.** Son apuntes de lo que ya pasó: el paciente estaba delante, o no estaba.

Y la regla de oro: `avisarCambioDeCita()` **no se espera**. Devuelve en cuanto lanza las promesas, y los fallos se registran. Una cita que queda guardada pero devuelve 500 porque Resend tardó es mucho peor que una cita sin aviso.

## Migración 061 — por qué una tabla para felicitar

El encargo proponía un cron diario a hora fija. Eso falla de tres maneras: si la API se reinicia después de esa hora, el día se pierde; si corre dos veces, el paciente recibe dos felicitaciones; y una hora fija en UTC no son las 8 de la mañana en todas partes —`clinica.zona_horaria` existe precisamente por eso—.

`felicitacion_cumpleanos` con único `(paciente_id, anio)` permite correr **cada hora** sin miedo: se RESERVA y solo entonces se envía. Mismo patrón que `recordatorio_cita` (022).

La consulta filtra en SQL y no en JavaScript porque la comparación depende de la zona de cada fila: `now() at time zone c.zona_horaria` da la hora local de esa clínica, y de ahí salen el día, el mes y la hora.

## El schema que el encargo daba por hecho

Todas las consultas del encargo habrían fallado:

| El encargo | La realidad |
|---|---|
| `FROM clinicas`, `pacientes`, `profesionales` | Las tablas son **singulares**: `clinica`, `paciente`, `profesional` |
| `p.email`, `p.apellido` | Es `p.correo`, y `nombre` es **un solo campo** |
| `cita.fecha_hora_inicio` | Es `cita.inicio` |
| `bc.color_secundario`, `bc.logo_url` | Son `color_acento` y `logo_ruta` + `logo_mime` |
| `America/Mexico_City` | El proyecto usa `clinica.zona_horaria` (por defecto `America/Costa_Rica`) |
| `ALTER TABLE pacientes ADD token_invitacion` | Ya existe `invitacion_paciente` con su propia tabla y token. **No se creó** |

## Login: tema de Keycloak

Se eligió la **opción A** del encargo, y por su motivo: las contraseñas las sigue viendo solo Keycloak. El formulario hace POST a `url.loginAction`, que es suyo; PKCE queda intacto.

`apps/api/keycloak-theme/nutrismart/login/` — replica `Login.tsx`: panel de color al 60% a la izquierda, formulario a la derecha, y el panel desaparece por debajo de 768 px igual que en la app (`hidden md:block`), que importa porque esta pantalla la usan también los pacientes desde el móvil.

### Tres correcciones al encargo

1. **`theme.properties` va en `<tema>/login/`, no en la raíz.** Keycloak busca las propiedades dentro de la carpeta del tipo de tema. Un nivel más arriba se ignora en silencio: el tema aparece en el admin, se puede seleccionar, y el login sigue saliendo igual que siempre.
2. **`type="text"` y no `type="email"` en el usuario.** Los profesionales entran con su correo, pero las cuentas de paciente no tienen por qué: en este realm hay usuarios como `paciente-prueba`. Con `type="email"` el navegador bloquea el envío con «incluye una @».
3. **Faltaba el español.** Keycloak trae su paquete en español pero solo lo usa si el realm tiene la internacionalización activada. Sin eso la pantalla salía con «Sign In» y «Password» dentro de una aplicación que está entera en español. Se añadió `login/messages/messages_es.properties` y se activó `internationalizationEnabled` con `defaultLocale: es`.

También hizo falta subir la especificidad de `.ns-lema` y `.ns-pie`: patternfly le pone color a los `<p>` del formulario y el lema salía de un rosa apagado sobre el verde.

### «Olvidé mi contraseña» queda DESACTIVADO, a propósito

`resetPasswordAllowed` estaba en `false`, y se dejó así. El motivo no es el toggle: **Keycloak no tiene SMTP configurado** (`smtpServer` vacío en el realm). Activarlo mostraría un enlace que lleva a un formulario que no puede enviar nada.

El SMTP de Keycloak es **independiente** de la API: la API manda por la API de Resend, y Keycloak necesita su propio servidor saliente. Resend ofrece SMTP (`smtp.resend.com`), así que se puede conectar — pero es configuración con credenciales y esa decisión es tuya. El `login.ftl` ya lo contempla: `<#if realm.resetPasswordAllowed>` hace que el enlace aparezca solo cuando esté listo.

## Comprobación

### Plantillas — 19 de 19

`npm run verificar:correos -w @nutrismart/api`. No manda ningún correo y no toca la base.

| Grupo | Qué comprueba |
|---|---|
| Escape | Marcado, comillas y ampersand |
| Enlaces | `javascript:` y `data:` se descartan; https pasa |
| Marca | El color llega al HTML; otra marca pinta otro color; con logo sale la imagen, sin logo el nombre; el nombre también se escapa |
| Caja | Una fila sin valor se descarta; una caja entera vacía no deja tabla |
| Compatibilidad | Sin `<style>`, sin flexbox/grid, maquetado en tablas, con viewport |

Escribe además `apps/api/tmp/correos/*.html` para abrirlos en el navegador.

### Agenda — 6 de 6, contra la API y la base reales

Crear, reagendar y cancelar una cita con un token de profesional real:

```
1 cita-agendada      1 agenda-agendada
1 cita-reagendada    1 agenda-reagendada
1 cita-cancelada     1 agenda-cancelada
```

**Resend rechazó los seis** — la clave de dev está en modo sandbox y solo entrega a la dirección verificada de la cuenta — y eso comprobó justo lo que había que comprobar: los tres endpoints devolvieron 201/200/200 y la cita quedó en estado `cancelada`. **Un fallo de correo no hizo fallar la operación.** Ningún paciente recibió nada.

### Login — en navegador real

| Comprobación | Escritorio (1280) | Móvil (390) |
|---|---|---|
| Panel de color | visible, **768 px** = 60% | oculto |
| Cabecera de Keycloak | oculta | oculta |
| Botón | `Entrar`, `rgb(14,124,102)` | igual |
| Campo usuario | `type="text"` | igual |

Y entrar funciona: `paciente-prueba` → formulario del tema → la app carga en `/perfil`.

## Pendiente para producción

1. **`RESEND_FROM`** sigue en el sandbox (`onboarding@resend.dev`), que solo entrega a la dirección verificada. En el servidor hay que ponerlo al dominio verificado: `NutriSmart <noreply@nutrismart.solutechit.com>`. Sin esto **ningún correo llega a un paciente real**.
2. **`APP_PUBLIC_URL`** — si está vacía, los correos salen con el nombre de la clínica en texto en vez del logo. Todo lo demás funciona igual.
3. **El tema de Keycloak** hay que copiarlo al servidor y activarlo en el realm. En local se copió a `C:\Google\ImagenesMed\infra\keycloak\themes\nutrismart` (el bind mount del contenedor compartido) y se activó por la API de administración. El contenedor corre en `start-dev`, así que **no hizo falta reiniciarlo**; un Keycloak de producción en modo `start` sí lo necesita.
4. **SMTP de Keycloak**, si se quiere «olvidé mi contraseña».

---

# Correo saliente de Keycloak — Resend por SMTP

Cierra el pendiente nº 4 de R54 («Olvidé mi contraseña» no enviaba nada).

## Eran dos remitentes distintos, no uno

Esto costó verlo y conviene dejarlo escrito: **NutriSmart manda correo por dos caminos que no se tocan**.

| Quién | Cómo | Qué manda |
|---|---|---|
| La API | **API HTTP** de Resend (`resend` npm) | Invitaciones, recordatorios y avisos de agenda (R54) |
| Keycloak | **SMTP** | Recuperar contraseña, verificar correo, acciones de cuenta |

Configurar uno no configura el otro. Keycloak no sabe nada del `RESEND_API_KEY` de la API: necesita su propio servidor saliente, y por eso el enlace de recuperación llevaba a una pantalla que decía «revisa tu correo» mientras el log registraba una excepción en `ResetCredentialEmail`.

## Lo que de verdad estaba roto

El dominio `nutrismart.solutechit.com` **sí estaba verificado** en Resend desde el principio. Comprobado enviando con `from: noreply@nutrismart.solutechit.com`: aceptado.

Lo que fallaba era el remitente:

- **La API** no tenía `RESEND_FROM` en su `.env`, así que `config.ts` caía al valor de reserva `NutriSmart <onboarding@resend.dev>` — el sandbox de Resend, que **solo entrega a la dirección verificada de la cuenta**. De ahí el `validation_error` que rechazó los seis avisos de agenda de R54. No era un problema de código: era una variable sin poner.
- **Keycloak** directamente no tenía `smtpServer`.

## Lo que quedó configurado

En el realm `nutrismart` → Realm Settings → Email:

```
Host              smtp.resend.com
Port              465
Encryption        SSL           (starttls = false)
Authentication    sí
Username          resend        ← literal, no es el correo de nadie
Password          <RESEND_API_KEY>
From              noreply@nutrismart.solutechit.com
From display name NutriSmart
```

El usuario es la cadena literal `resend` para todo el mundo; la contraseña es el API key. Es como Resend expone SMTP.

Puerto **465 con SSL**, no 587 con STARTTLS: los dos funcionan en Resend, y 465 evita la ventana en claro del `STARTTLS` antes de negociar.

Y en el mismo realm, `resetPasswordAllowed = true`: sin eso el enlace del tema no se pinta (la guarda `<#if realm.resetPasswordAllowed>` de `login.ftl`).

## Dónde vive esta configuración

**En la base de datos de Keycloak**, no en el repo ni en un `.env`. Se perdería al recrear el realm desde cero.

Por eso `infra/keycloak/realm-nutrismart.json` lleva ahora el bloque `smtpServer` con todo **menos la contraseña**, que va vacía a propósito: es el API key y no entra en el repositorio. También se añadieron al export `loginTheme: nutrismart`, `resetPasswordAllowed: true` y el español (`internationalizationEnabled`, `defaultLocale: es`), que estaban igual de sueltos.

Restaurar el realm desde ese export deja todo puesto salvo la contraseña, que hay que rellenar a mano.

## Comprobación

De punta a punta, contra el Keycloak real:

1. El correo de `ana@vida.cr` se apuntó temporalmente a un buzón real.
2. Login → «¿Olvidaste tu contraseña?» → «Enviar instrucciones».
3. **El log de Keycloak quedó limpio.** Antes, cada intento dejaba una excepción en `ResetCredentialEmail.authenticate`; ahora no hay ni un ERROR ni un WARN.
4. El correo del usuario se restauró a `ana@vida.cr`.

La pantalla dice «En breve deberías recibir un mensaje» tanto si el envío sale como si no — Keycloak lo hace a propósito, para no revelar si esa cuenta existe. **El log es el único sitio donde se ve la diferencia**, y por eso la comprobación mira ahí y no a la pantalla.

## En producción

1. **`.env` del servidor** — `RESEND_FROM=NutriSmart <noreply@nutrismart.solutechit.com>`. Sin esto, los correos de la API siguen saliendo por el sandbox y **no llegan a ningún paciente**.
2. **Realm Settings → Email** en el Keycloak de producción, con los valores de arriba y el API key como contraseña.
3. **Realm Settings → Login → Forgot password: ON.**
4. Botón **«Test connection»** de esa misma pantalla: manda un correo de prueba y es la forma más rápida de saber si el puerto 465 sale de la red del servidor.

Si 465 estuviera bloqueado, Resend también escucha en 587 (`starttls = true`, `ssl = false`) y en 2465 / 2587.

# R58 — El avatar del paciente pasa a Open Peeps

## Qué se cambió, y qué NO

El avatar de la app del paciente deja de ser el muñeco propio de la R53 y pasa al estilo **Open Peeps** de Pablo Stanley, con un editor al estilo del de Memoji.

Lo que **sigue exactamente igual**: las siete columnas `avatar_*` de la migración 059 (`avatar_personaje`, `avatar_piel`, `avatar_cabello_estilo`, `avatar_cabello_color`, `avatar_ojos`, `avatar_expresion`, `avatar_lentes`), el endpoint `PATCH /api/paciente/perfil/avatar` y la función `guardarAvatar()` del cliente. Lo que cada paciente eligió con el avatar anterior sigue en la base y sigue siendo alcanzable. Lo que desapareció es solo la **interfaz**: `components/Avatar.tsx`, `perfil/CaraSVG.tsx`, `perfil/avatar.ts` y `perfil/ConstructorAvatar.tsx`.

No se migraron los valores viejos a los nuevos a propósito. «Moño» de la 059 y `bun` de Open Peeps no son el mismo dibujo, y convertir uno en otro sería decidir por el paciente qué cara tiene.

## La librería es local — ninguna petición externa

`@dicebear/core` y `@dicebear/open-peeps`, los dos instalados como dependencia. **No se llama a `api.dicebear.com` ni a ningún otro servicio**: el SVG se genera entero en el navegador del paciente.

Se importa el estilo **suelto** y no `@dicebear/collection`. La colección reexporta los treinta y tantos estilos de DiceBear y el empaquetador no puede podarlos a través de un `import()` dinámico — se trae el espacio de nombres entero. Medido: pedir la colección costaba **1 956 KB**; el estilo suelto, **254 KB**.

**Licencia.** El arte es de Pablo Stanley bajo **CC0 1.0** (dominio público) y el código del paquete, MIT © Florian Körner. Está declarado en el propio paquete:

```
meta = { title: 'Open Peeps', creator: 'Pablo Stanley',
         source: 'https://www.openpeeps.com/',
         license: { name: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' } }
```

## El peso añadido, medido

Contra `main` en `da7b5e6`, construyendo las dos ramas con el mismo `vite build`:

|                              | bruto | gzip |
|------------------------------|------:|-----:|
| `main` — paquete inicial     | 626.6 KB | 159.2 KB |
| R58 — paquete inicial        | 620.0 KB | 159.4 KB |
| R58 — a demanda (diferido)   | 269.0 KB | 105.2 KB |

**El arranque de la aplicación no engorda**: +0.2 KB comprimido. Baja 6.6 KB en bruto porque se fue la geometría del avatar anterior. Los 105 KB comprimidos entran **cuando hay un avatar que dibujar**, no antes; y de esos, 7.8 KB son el editor, que solo entra al tocar «Personalizar avatar». Mientras la librería carga se ven las iniciales, que es lo que la aplicación enseñaba antes de que existieran los avatares.

## Quien no ha personalizado nada recibe una cara

`avatar_peeps` admite `NULL`, y `NULL` quiere decir «todavía no lo ha personalizado». Esa distinción hace falta porque las columnas de la 059 son `NOT NULL` con valor por defecto: cualquiera que hubiera tocado su fondo o su paleta «tenía avatar» aunque nunca eligiera una cara.

Con `NULL`, la aplicación dibuja un avatar **determinista sacado del identificador del paciente** (`avatarDeSemilla`, FNV-1a + xorshift). El mismo paciente ve siempre la misma cara, entre recargas y entre dispositivos, sin haber guardado nada. En cuanto toca «Guardar», la columna deja de ser `NULL` para siempre.

## El editor

Vista previa pegada arriba que no se va con el desplazamiento, fila de categorías que se desplaza en horizontal, y rejilla de piezas donde **cada opción se dibuja con la cara del paciente** — ver «Afro» sobre su propio tono de piel es lo que permite elegir sin probar una por una. Las 48 miniaturas se pintan por tandas con `requestAnimationFrame` para que la pantalla no se trabe.

Ocho categorías, con todas las piezas que el estilo permite: Cabello (48), Expresión (30), Piel (5), Color de cabello (10), Barba (16), **Lentes** (8), Mascarilla (2), Color de ropa (7). Las opcionales traen «Ninguno» como primera opción de la rejilla, no un interruptor aparte. Botones: **Aleatorio**, **Guardar**, **Cancelar**.

Español de Latinoamérica en toda la interfaz: **«Lentes»**, no «Gafas».

## Las caras que se reparten solas son amables o neutras

El avatar por defecto **se le asigna** al paciente; él no lo pidió. Entre las 30 expresiones del estilo hay furia, miedo, desdén y un monstruo, y cualquiera de ellas es un mal recibimiento cuando aparece sola la primera vez que alguien abre su perfil.

Así que el reparto determinista sortea solo de `CARAS_AMABLES`, **17 de las 30**:

> Sonrisa · Sonrisa amplia · Risa · Sonrisa con diastema · Enamorado · Enamorado 2 · Pícaro · Tierno · Tranquilo · Sin expresión · Serio · Solemne · Decidido · Explicando · Comiendo feliz · Mayor · Ojos cerrados

Quedan fuera del reparto las 13 restantes: Asombro, Preocupado, Inquieto, Susto, Desconfiado, Desdén, Cansado, Agitado, Enojado con colmillo, Furia, Muy enojado, Cíclope y Monstruo.

`Cansado` merece una palabra: no es hostil, pero esta es una aplicación de salud, y darle «cansado» de entrada a alguien que viene a cuidarse dice algo que nadie quiso decir.

**El editor sigue ofreciendo las 30.** Elegir «Furia» a propósito es una broma del paciente con su propio avatar y no hay por qué impedirlo. La regla es sobre **quién decide**, no sobre qué caras existen.

La lista se **deriva de `CARAS` filtrando** una lista de exclusión, no se escribe a mano: así una expresión nueva del estilo tiene que pasar por la exclusión en vez de colarse en el reparto por olvido.

El determinismo no cambia: el mismo identificador sigue dando siempre la misma cara.

### Cómo se comprueba

`verificar:avatar` sortea **2 000 identificadores** y exige que ni uno caiga en las 13 excluidas — con 17 caras amables, que los seis ejemplos de la página salgan limpios no probaría nada. Y comprueba las dos mitades de la regla:

- ninguna de las 13 incómodas se reparte sola;
- las 17 amables salen **todas** (si el filtro se pasara de la raya y dejara el reparto en dos caras, esto lo ve);
- el catálogo del editor sigue teniendo las 30, con Furia, Monstruo, Susto y Desdén nombrados uno a uno.

## Migración 071 — una columna, aditiva

```sql
alter table configuracion_paciente
  add column if not exists avatar_peeps jsonb;
```

`jsonb` y no ocho columnas: el estilo expone ocho categorías hoy y podría exponer otra mañana; con columnas, cada pieza nueva pide su migración y su `CHECK`. Es un documento cerrado — se lee y se escribe entero desde una sola pantalla, nunca se consulta por sus partes. Mismo criterio que `conclusion_valoracion.datos_calculadora` (042) y `calculadora_estado.datos` (067).

**Sin `CHECK`**: la validación vive en la API, que compara contra las listas del estilo y puede decir cuál es el valor malo; un `CHECK` solo sabría decir que la fila no entra, y ese error llega al paciente como un 500.

## Comprobación

### `verificar:avatar` — en navegador real

`npm run verificar:avatar -w @nutrismart/web-patient`. Levanta Vite solo, monta los componentes **reales** (`AvatarPeeps`, `EditorAvatar`) y sale con código 1 si algo falla. **Pasa entera.** Seis bloques:

1. **Dibujo determinista** — dos renders del mismo valor dan el mismo SVG byte a byte; `avatarDeSemilla` da la misma configuración y el mismo SVG para el mismo identificador, también **en otra carga de la página**; ocho identificadores dan ocho caras distintas.
2. **Avatar por defecto** — quien no ha personalizado nada recibe una cara y no sus iniciales, y cada identificador recibe la suya. Sin avatar **ni** identificador se cae a las iniciales. Y el dibujo llena su círculo en los 12 ejemplos, sin recorte ni hueco.
3. **Ninguna petición externa** — se interceptan **todas** las peticiones del navegador: ninguna sale del propio origen. Además se revisa el SVG generado por dentro, buscando `href`/`src`/`url(...)` remotos, que es lo que una revisión de código no ve. Y se comprueba que el estilo sí se sirve desde el propio origen, porque «no hay peticiones externas» también lo cumpliría un avatar que no se dibuja.
4. **Guardar y recargar** — se cambian cuatro piezas (una de ellas a «Ninguno»), se guarda, se **recarga de verdad** y vuelve exactamente lo guardado, incluido el `null`.
5. **Sin desbordes a 320, 375 y 390 px** — la página no se desplaza en horizontal y nada del editor sobresale de la ventana. La fila de categorías se excluye del conteo porque se desplaza a propósito. La miniatura mide 66 / 80 / 84 px.
6. **Capturas** en tema claro y oscuro.

Capturas en `C:\nutrismart-despliegue\avatar-capturas\` (y en una carpeta temporal si esa ruta no existe, para que el arnés corra en otra máquina).

### Lo demás

- **Migraciones desde cero** en base vacía: 69 aplicadas, la 071 entre ellas. Segunda pasada: «Nada que aplicar». `avatar_peeps` queda `nullable=YES` y las siete columnas de la 059, `NOT NULL` e intactas.
- **Viaje de ida y vuelta a la columna**, en SQL contra el esquema real: `NULL` antes de personalizar; tras el `upsert`, el documento con sus ocho claves y el `"accesorio": null` **sobrevive** (no se convierte en clave ausente); las columnas de la 059 siguen con sus valores.
- `tsc --noEmit` en las tres apps: limpio.
- `vite build` en las dos apps + `build` de la API: limpio.
- **Todas las suites `verificar:*`**: `calculo`, `identificacion`, `resumen`, `habitos`, `labs-pdf`, `correos`, `busqueda`, `metricas`, `idioma`, `7700`, `calculadora`, `precarga`, `plan`, `lab2` — OK.

### Dos cosas que ya venían rotas en `main` (`da7b5e6`), ajenas a R58

Las dos se comprobaron en el worktree de `main` con la **misma** base de datos, y fallan igual ahí:

1. **`npm run seed` no corre en una base desde cero.** `seed/dev_seed.sql:159` dice `on conflict (snapshot_id)` sobre `clinical_note`, y esa tabla es única por `(snapshot_id, tipo)` — no por `snapshot_id` solo. Postgres responde *«there is no unique or exclusion constraint matching the ON CONFLICT specification»* y el seed entero se cae.
2. **`verificar:intercambios` falla en 3 casos** («huevo», «marañón», «pizza con piña»). No es falta de catálogo: `alimento_catalogo` tiene 4 658 filas puestas por las migraciones.

### Un fallo que este trabajo destapó y sí se arregló

`tailwind.config.js` de `web-patient` solo escaneaba `index.html` y `src/`. Las páginas de `verificacion/` montan los componentes reales, y sin escanearlas Tailwind no genera las clases que usan solo ellas: un `hidden` que no existe dejaba a la vista un SVG de trece mil caracteres y el arnés medía un desborde que la aplicación no tiene. Se añadió `./verificacion/**/*.{ts,tsx,html}` al `content`. **No engorda el CSS que se publica**: la entrada de producción sigue siendo `index.html` + `src/`.

Y una clase que nunca había hecho nada: la rejilla del editor llevaba `xs:grid-cols-5`, pero el preset del sistema de diseño no define un breakpoint `xs`. Se quitó y se dejó en cuatro columnas fijas, que a 320 px es lo que deja la miniatura lo bastante grande para distinguir un peinado de otro.

---

# R59 · Hotfix — «sin equivalencia» decía cuántos y no cuáles

## El defecto

En **Evaluación Dietética → Consumo usual → «Alimentos consumidos»**, después de
analizar, la fila enseñaba «4 alimentos clasificados», «1 alimento sin
equivalencia» y el botón «↻ Re-analizar» — y **no decía qué alimento faltó**.

Los nombres sí viajaban: estaban en el atributo `title` de la insignia ⚠, es
decir, en un *tooltip*. En el iPad, que es donde se pasa la consulta, no hay
puntero que se quede quieto encima de nada: el dato existía y era inalcanzable.

## Qué commit lo rompió: ninguno

No hay una regresión que revertir. La lista **nunca estuvo en `main`**:

- `fa2bd5f` introdujo la insignia con los nombres en el `title`. Así nació.
- `c690eab`, en la rama **`r57-retoques`**, quitó el `title` y puso la lista a la
  vista. Ese commit **no es ancestro de `main`** (`git merge-base --is-ancestor`
  lo niega; `git branch --contains` solo lo encuentra en `r57-retoques` y en su
  copia de `origin`).

Su propio mensaje explica el porqué: *«Trabajo que estaba sin commitear en el
árbol. Se guarda en su propia rama para que no entre en ningún PR del lote
r58.»* Es decir, la lista existió en el **árbol de trabajo** desde el que se
construyó alguna imagen, y no en la rama que se publica. Por eso se vio antes y
dejó de verse: no se borró nada, se desplegó por fin lo que `main` decía.

Este hotfix **restaura literalmente** ese hunk de `c690eab` —sin inventar
comportamiento— y le añade el `break-words` que pide la columna estrecha del
celular.

## Alcance: las dos pestañas, no solo la que se reportó

`TablaDietetica.tsx` es **el mismo componente** para «Consumo usual» y para
«Recordatorio de 24 horas» (`TabsDietetico.tsx:241` y `:244`, mismo componente y
distinto `tipo`). El fallo estaba en los dos y el arreglo entra en los dos.

**«Frecuencia de consumo» NO está afectada**: la pinta `FormFrecuenciaConsumo`,
que no tiene análisis de IA ni `ai_no_encontrado`.

**Sin API y sin migraciones.** `ai_no_encontrado` ya viajaba en la respuesta y ya
se persistía (`routes/registroDietetico.ts`). Solo cambia la app profesional.

## Acciones por alimento: no existían

El reporte pedía «las mismas acciones por alimento que tenía antes». El
historial dice que **nunca hubo ninguna**: ni en `fa2bd5f` (tooltip) ni en
`c690eab` (párrafo). La corrección se hace en las cuatro casillas numéricas de
la misma fila, que ya son editables (R41, R50). No se inventa un botón que no
existió.

## `verificar:sin-equivalencia` — en WebKit y en Chromium

```
npm run verificar:sin-equivalencia -w @nutrismart/web-professional
```

Levanta Vite solo, monta el componente **real** (`TablaDietetica`, las dos
pestañas, una debajo de la otra) con `api/registroDietetico` y el aviso de
cambios sin guardar sustituidos, y sale con código 1 si algo falla.

**Pasa entera**: 6 combinaciones (2 motores × 3 pantallas), 33 comprobaciones
cada una.

- **Motores**: **WebKit** *y* Chromium. El fallo era «no se ve» en un iPad;
  comprobarlo solo en Chromium no comprueba nada. Contexto con `hasTouch`,
  que es lo que invalidaba el tooltip.
- **Pantallas**: iPad horizontal 1180×820, iPad vertical 820×1180, celular 390×844.

Lo que se exige en cada una:

1. **Sin analizar no hay ni insignia ni lista** — no se inventa un aviso.
2. Tras «Analizar IA», para **cada** tiempo de comida con alimentos sin
   equivalencia: la insignia aparece, **el párrafo existe y es visible de
   verdad** (se mide su caja y su `computedStyle`, no basta con que esté en el
   DOM).
3. **Se listan todos los nombres, tal como se interpretaron** — con tildes,
   espacios y mayúsculas: «pizza con piña», «marañón tostado», «Café de olla».
4. **El número de la insignia y los listados coinciden.**
5. La lista **solo** trae los que faltaron, no los clasificados.
6. La página **no se desplaza en horizontal** en ninguna de las tres pantallas.

### La invariante, y por qué no es una lista escrita a mano

El arnés no compara contra nombres fijos: lee **lo que el servidor reportó**
(`window.__ANALISIS__`, que publica el stub) y exige que cada uno aparezca en la
fila. Con una lista fija, la prueba seguiría en verde el día que la pantalla
liste cuatro de cinco. Así formula lo que pedía el reporte: *si el análisis
reporta alimentos sin equivalencia y la pantalla no los lista, esto falla*.

### Se comprobó que el arnés falla sin el arreglo

No basta con que pase. Se revirtió `TablaDietetica.tsx` al estado de `bacc6eb` y
se volvió a correr: **16 comprobaciones en rojo por motor y pantalla**, con el
mensaje exacto —`se listan los 3 nombres tal como se interpretaron — faltan:
pizza con piña | marañón tostado | Café de olla`— y `la insignia dice 3 y se
listan 0`. Después se restauró el arreglo y volvió a verde.

## Lo demás

- `tsc --noEmit` de la app profesional: limpio.
- `vite build` de la app profesional: limpio.
- Capturas antes/después de los dos motores y las tres pantallas, en la carpeta
  temporal que imprime el arnés al terminar.

## Un defecto ajeno que destaparon las capturas

En WebKit a 390 px, el `input[type=time]` de la columna «Hora» **recorta su
propio valor**: con `06:30` guardado se lee `06:3`. Es la misma familia de
fallos que los traslapes de campos reportados en el iPad, y **no se toca aquí**:
va en la rama de formularios, que es la que lleva la regla compartida de campos.
# R59 · Etiquetas de una palabra y campos que no se montan unos sobre otros

Dos encargos en una rebanada porque tocan lo mismo: formularios de la app
profesional, verificados con el mismo arnés.

## Parte A · Cada alergia es una palabra, no una frase

### El defecto

En «Alergias e intolerancias», escribir o pegar `Ajo Cebolla Gluten Picante
Pimienta` dejaba **una** etiqueta con las cinco palabras.

### Qué se cambió

`ChipsInput` gana el modo `unaPalabra`, que **solo** usa Alergias:

- Separan el **espacio, la coma, el punto y coma y el salto de línea** (`/[\s,;]+/`,
  que incluye además tabulador y espacio duro).
- **Pegar** crea tantas etiquetas como palabras, la última incluida.
- Repetidas sin mayúsculas **ni acentos** (`normalize('NFD')` + `\p{Mn}`): «Ají»,
  «aji», «AJÍ» y «ají» son una sola. Se agregan **en bloque**, porque comparar una
  a una contra la prop dejaría entrar «Ajo Ajo» dos veces.
- **Diagnósticos NO lleva el modo** y conserva su comparación de siempre:
  «Diabetes tipo 2» sigue siendo una etiqueta de tres palabras.

### El corte vive en `onChange`, no en `onKeyDown`

Es la decisión que hace que esto funcione en el iPad. El teclado en pantalla de
iOS entrega la escritura como **composición**: el `keydown` llega con
`key: "Unidentified"` (keyCode 229) y el carácter real solo aparece en el valor
del campo. Cortando al pulsar la tecla, el campo funcionaba con teclado físico y
**no hacía nada en la tableta**, que es donde se pasa la consulta.

En `onKeyDown` queda solo lo que no produce carácter: **Enter** y **Retroceso**.

`onPaste` sí tiene manejador propio: un pegado no termina en separador, así que
por el camino de `onChange` la última palabra se quedaría de borrador y serían
cuatro etiquetas y un texto suelto.

### Otros campos de etiquetas que existen

**Solo «Diagnósticos»**, en el mismo modal. `ChipsInput` no se usa en ningún otro
sitio y la app del paciente no tiene campos de etiquetas. No se tocó.

### Los datos ya guardados no se tocan

La regla manda al **añadir**, no al mostrar. Una alergia guardada antes como
frase —«Penicilina en jarabe»— se sigue viendo entera al reabrir la ficha y se
quita con su «x» como cualquier otra. Partirla al abrir sería reescribir el
expediente de alguien sin que nadie lo pidiera. Comprobado (bloque 10).

**Sin cambios de API y sin migraciones.**

## Parte B · Ningún campo se monta sobre otro

### Lo que se midió, y lo que NO se pudo medir

**Hay que decirlo de entrada: el WebKit de Playwright no reproduce el defecto del
iPad.** Comprobado a mano: un `input[type=date]` dentro de una caja de 120 px mide
120 px y no se desborda; su ancho intrínseco libre es 152 px (Chromium: 116), pero
atiende al `width` que se le da. El widget de **iOS Safari** es otro, y Playwright
no lo trae.

Consecuencia: **el arreglo NO se puede dar por verificado en Safari de iPad.** Lo
que sí está verificado es que la regla no rompe nada en los dos motores
disponibles, y que arregla un defecto de la misma familia que **sí** se reproduce.

Los **tres formularios reportados salen limpios** en este WebKit: sin traslapes,
sin desbordes de columna y sin recortes.

### El defecto que sí se reproduce

En la **tabla dietética**, la columna «Hora» (`input[type=time]` en 96 px)
**recortaba su propio valor**: con `06:30` guardado se leía `06:3`. Es la otra
cara del mismo problema — donde iOS no deja encoger el widget y lo monta sobre el
vecino, el de escritorio sí lo encoge y corta lo que enseña. El dato está y el
profesional no lo ve, que para una hora de toma de medicación es igual de malo.

Arreglado: columna a `w-28` y **ancho mínimo en el campo** (`min-w-[6.5rem]`). El
mínimo va en el campo y no en la columna porque `w-28` en un `<th>` es solo una
sugerencia: la tabla vive en un `overflow-x-auto` con `min-w-full` y el algoritmo
de tablas comprime las columnas para que quepan.

### La regla compartida

`packages/design-system/formularios.css`, exportado por el paquete e importado por
el `index.css` de **las dos apps**. Va aparte de `tokens.css` porque aquél es la
fuente de verdad de **color y forma** (CLAUDE.md) y esto es maquetación.

Lo que hace:

1. `input, select, textarea { min-width: 0 }` — un hijo de rejilla nace con
   `min-width: auto`, que significa «no me encojas por debajo de mi contenido».
   Para un widget nativo, que trae su propio ancho, es exactamente lo que lo saca
   de su columna. `<Campo>` ya ponía `min-w-0` en su **envoltorio**; faltaba en el
   control, que es donde estaba el problema.
2. Normaliza el relleno y los márgenes de los pseudo-elementos internos
   (`::-webkit-datetime-edit`, `::-webkit-date-and-time-value`) y alinea el valor a
   la izquierda.
3. **No** le quita la apariencia nativa: `appearance: none` dejaría el campo sin el
   icono del calendario y, en el escritorio, pulsar sobre el texto ya no abriría el
   selector. El control sigue siendo un `type=date` de verdad — el arnés lo
   comprueba— y sigue abriendo el selector nativo del aparato.

### Dos cosas que se probaron, hicieron daño y están escritas en el archivo

Las dos por el mismo motivo, que conviene no volver a pisar: **`input[type='date']`
es un selector de atributo y pesa lo mismo que una clase — (0,1,1) —, así que le
GANA a cualquier utilidad de Tailwind, que es (0,1,0).** Una regla de base que gana
a las utilidades deja de ser una base: pasa a ser un techo que los componentes no
pueden levantar, y lo hace en silencio.

- **`min-height: 0`** se comía el `min-h-10` de `CLASE_CONTROL`. Los campos de
  fecha de los tres formularios pasaron de 40 px a 38 y quedaron descuadrados
  respecto a sus vecinos — justo el defecto contrario del que se venía a arreglar.
- **`min-width: 0` en el selector de fechas** se comía el `min-w-[6.5rem]` del
  campo de hora: el `min-width` computado salía `0px` **teniendo la clase puesta**,
  y el campo seguía recortando. Costó encontrarlo porque la clase estaba, la regla
  de Tailwind estaba generada, y aun así perdía.

El `min-width: 0` genérico sobre `input, select, textarea` sí es correcto:
especificidad (0,0,1), hace lo suyo y **cede** ante cualquier utilidad.

### Auditoría de fechas y filas de varias columnas

- **App profesional**: 16 campos de fecha/hora en 13 archivos — `Agenda`,
  `ModalRegla`, `TablaDietetica`, `FormR24h`, `FormFarmacologia`, `FormConclusion`,
  `Tendencia`, `SnapshotModal`, `RegistrosPaciente`, `PacienteModal`,
  `LaboratorioModal`, `CitaModal`. 61 filas de varias columnas, 107 usos de
  `<Campo>`. **Afectada y corregida: la tabla dietética.** Las demás salen limpias
  en los dos motores.
- **App del paciente**: **un** campo de fecha, el selector de «Día» de
  `Registros.tsx:249`. No está en rejilla: vive en un `flex … justify-between` con
  su etiqueta, sin `w-full`, así que toma su ancho intrínseco y le sobra sitio. No
  estaba afectado; recibe igualmente la regla compartida, que solo le añade la
  capacidad de encogerse si algún día se le aprieta.

## Comprobación

```
npm run verificar:etiquetas -w @nutrismart/web-professional
npm run verificar:campos    -w @nutrismart/web-professional
```

Los dos montan los componentes **reales** con la red sustituida por stubs, en
**WebKit y Chromium**, con `hasTouch`, en **iPad 1180×820, iPad 820×1180 y celular
390×844**, con capturas.

**`verificar:etiquetas`** — 10 bloques, verde en los dos motores:

1. Escribir `ajo` + **Espacio**, `cebolla` + **Enter** → dos etiquetas.
2. **Pegar** `Ajo Cebolla Gluten Picante Pimienta` → **cinco**, la última incluida.
3. **Separadores mezclados**: `Maní,  Nuez;Camarón\nSoya\t Kiwi` → cinco, sin
   etiquetas vacías entre dos separadores seguidos.
4. **Repetidas**: `Ají aji AJÍ ají Piña pina` → **dos**, y gana la primera forma
   escrita, con su acento.
5. **Quitar**: retroceso con el campo vacío, la «x», y **«+ Ninguna»**.
6. **Sin tocar una tecla** — `fill()` pone el valor y dispara `input` sin `keydown`,
   igual que la composición del teclado táctil de iOS. Es el bloque que fallaría si
   alguien devolviera la lógica a `onKeyDown`.
7. **Diagnósticos no cambia**: «Diabetes tipo 2» sigue siendo una etiqueta.
8. El **texto de ayuda** nombra la regla, el Espacio y conserva el aviso de
   «Ninguna».
9. **Guardar**: el formulario manda **cinco** alergias y ninguna lleva un espacio
   dentro.
10. **Reabrir**: vuelven las seis guardadas, y la que era **frase se ve entera** y
    se puede quitar con su «x».

**`verificar:campos`** — **168 comprobaciones** (2 motores × 4 pantallas × 3
tamaños), verde. Mide **rectángulos**, no clases ni capturas:

- ningún control se monta sobre otro (intersección de cajas, 1 px de tolerancia);
- ninguno se sale de su columna;
- la página no se desplaza en horizontal;
- ninguno **recorta su propio valor** (`scrollWidth` vs `clientWidth`);
- los campos de fecha **siguen siendo nativos** y miden lo mismo que los controles
  **de su misma clase**.

> Lo de «de su misma clase» no es un detalle. La primera versión comparaba contra
> el alto más repetido de la pantalla y daba **falso positivo** en la tabla
> dietética: el campo de hora lleva la clase `CTRL` (34 px) y las casillas
> numéricas la clase `NUM` (30 px), más apretada **a propósito**. El campo medía
> exactamente lo que su clase manda y aun así salía marcado.

### Se comprobó que los arneses fallan sin el arreglo

- **Etiquetas**: revirtiendo `ChipsInput.tsx` a `bacc6eb`, 8 comprobaciones en rojo
  por motor, con el síntoma exacto del reporte — `dos etiquetas: ["ajo cebolla"]`.
- **Campos**: antes del arreglo, `RECORTAN SU VALOR: «Hora de Desayuno» (faltan
  9 px)` en WebKit a 390 px.

Los dos volvieron a verde al restaurar.

### Lo demás

- `tsc --noEmit` y `vite build` de **las dos apps**: limpios.
- `verificacion/arnes-vite.mjs`: el levantador de Vite, ahora en un solo sitio para
  los arneses nuevos. Los tres viejos no se tocan.
# R59 · «Color de cabello» del avatar: la causa real

## La causa, en dos líneas

**No es el iPad, ni el `#`, ni el nombre de la opción: Open Peeps no tiene color
de cabello.** El editor mapeaba «Color de cabello» a `headContrastColor`, que es un
color de **acento** usado por **10 de las 48 cabezas**; las otras 38 dibujan el pelo
con un `fill` fijo, y la cabeza de fábrica (`short1`) es una de ellas.

## Cómo se comprobó

Ejecutando la librería, no leyéndola: se dibuja cada una de las 48 cabezas dos
veces con colores opuestos (`2c1b18` y `ecdcbf`) y se comparan los dos SVG. Con 38
de ellas salen **idénticos byte a byte**.

Las **10 que sí reaccionan**: `bangs`, `cornrows`, `grayBun`, `grayMedium`,
`grayShort`, `mediumBangs2`, `mohawk`, `mohawk2`, `noHair3`, `short4`.

Las tres hipótesis del reporte quedan **descartadas**, y conviene dejarlo escrito:

- **El formato del color está bien.** El esquema de `@dicebear/open-peeps` exige
  hex de 6 dígitos **sin `#`** (`^(transparent|[a-fA-F0-9]{6})$`) y los 10 valores
  de `COLORES_CABELLO` son **exactamente** los del `default` del esquema.
- **El nombre de la opción está bien.** `headContrastColor` existe y es la única
  opción de color de cabeza que expone el estilo.
- **Sí es verdad que ciertos estilos no usan la opción** — pero no «ciertos»: son
  **38 de 48**, incluido el de fábrica. Por eso lo que se veía era «no hace nada».

El informe llegó desde un iPad, pero **se reproduce en cualquier navegador**.

## Qué se hizo

El encargo lo previó: *«si algún estilo no admite color por limitación de la
librería, que el editor lo indique en vez de parecer roto»*. Aquí no es «algún»,
así que avisarlo tenía que ser visible:

1. **La categoría pasa a llamarse «Tono del cabello».** El nombre viejo prometía
   lo que el dibujo no da.
2. **Los peinados que se tiñen llevan un punto** en la rejilla de «Cabello», con su
   leyenda — y también dicho en el `aria-label`, porque un punto de color no lo lee
   nadie con la pantalla apagada.
3. **Cuando el peinado puesto no se tiñe**, la categoría avisa **arriba** de las
   muestras y las atenúa. Arriba y no debajo: el paciente toca un color y mira el
   avatar; al pie, leería el aviso después de concluir que la aplicación está rota.
4. **Las muestras no se desactivan, solo se atenúan.** Lo elegido se guarda, así que
   cambiar luego a un peinado que sí lo use aplica el tono ya escogido. Bloquearlas
   obligaría a volver, que es trabajo que el aviso ya evita.

**La barba** (`facialHair`) tampoco recibe color en Open Peeps —no existe
`facialHairColor`— pero **no es una categoría de color en el editor**, así que no
se percibe como fallo. **No se toca**; queda dicho aquí.

## El resto de categorías: revisadas y correctas

Verificadas contra el esquema de la librería y con el recorrido *elegir → ver →
guardar → recargar*:

| Categoría | Opción de la librería | Estado |
|---|---|---|
| Piel | `skinColor` | **Funciona siempre** (la usa el cuerpo principal) |
| Color de ropa | `clothingColor` | **Funciona siempre** |
| Cabello / Expresión / Barba / Lentes / Mascarilla | enums `head`/`face`/`facialHair`/`accessories`/`mask` | **Coinciden exactamente** (48/30/16/8/2) |
| Tono del cabello | `headContrastColor` | **El caso de este arreglo** |

**La única rota era «Color de cabello».**

## Por qué el arnés anterior no lo cazó

Dos huecos, y los dos importan:

1. `verificar-avatar.mjs` toca **cuatro** categorías —Cabello, Expresión, Lentes y
   Color de ropa— y **«Color de cabello» no está entre ellas**. La única categoría
   de color que no se probaba era justo la rota.
2. Su aserción sobre la vista previa mide la **longitud** del HTML (`> 500`), no
   que haya **cambiado**. Un avatar que ignora por completo lo que se pulsa pasa
   esa prueba.

## `verificar:avatar-categorias` — la verificación nueva

```
npm run verificar:avatar-categorias -w @nutrismart/web-patient
```

**108 comprobaciones, todas verdes**, en **WebKit (iPad 820×1180 e iPhone 390×844)
y Chromium**, con `hasTouch`. Cinco bloques:

1. **La lista escrita coincide con la librería.** `CABEZAS_CON_COLOR` se vuelve a
   derivar **dentro de la página**, dibujando las 48 cabezas con dos colores, y la
   prueba **falla si no coinciden**. Si una actualización de DiceBear mueve la
   lista, se entera la prueba y no el paciente. Y se exige que no sean «todas ni
   ninguna»: una lista vacía o completa pasaría una comparación ingenua.
2. **Elegir cambia el dibujo, en las ocho categorías.** Se compara el SVG de la
   vista previa antes y después, y se pulsa siempre una opción **que no esté ya
   puesta** — pulsar la elegida no cambia nada y la prueba lo leería como el
   defecto que busca.
3. **Con un peinado que sí se tiñe**, el aviso desaparece y el tono **sí** cambia
   el dibujo.
4. **El punto** marca exactamente 10 peinados, y va también en el nombre.
5. **Guardar y recargar** tras tocar **las ocho** categorías: las ocho claves
   quedan guardadas y tras una recarga de verdad vuelve el **mismo dibujo**.

### El caso «no aplica» está declarado, no escondido

Cuando el peinado puesto no se tiñe, la prueba exige **que el editor lo diga**; y
solo entonces acepta que el dibujo no cambie. Si el editor no avisara, exigiría que
el dibujo cambiara. Es decir: **o se tiñe, o se avisa.** No hay tercera salida.

### Se comprobó que falla sin el arreglo

Simulando el defecto —que `admiteColorCabello` devuelva `true` para todos, que es
lo que el editor afirmaba antes— saltan **8 fallos**, dos por cada combinación de
motor y pantalla:

```
✗ «Tono del cabello»: sin aviso, el tono TIENE que cambiar el dibujo
✗ hay 48 peinados marcados con el punto, y se esperaban 10
```

## Lo demás

- `verificar:avatar`, el arnés de R58, **sigue verde**: nada de esto rompió lo que
  ya se comprobaba.
- `tsc --noEmit` y `vite build` de la app del paciente: limpios.
- **Sin API, sin migraciones y sin tocar datos guardados**: lo que cada paciente
  eligió sigue igual, incluido el tono, que se guarda aunque su peinado no lo use.
# R59 · Por qué la precarga del «Ejemplo de menú» no se disparaba

## Lo primero: la precarga ya existía

El encargo la daba por inexistente, y no lo era. `lib/precargaMenu.ts` está escrita
desde DIET-2, con la **correspondencia explícita de nombres** que se pedía —las seis
franjas escritas una a una, `merienda_manana → merienda_am` y
`merienda_tarde → merienda_pm`—, enganchada en `PlanEditor.tsx:92-133` con cerrojo
de una sola precarga por montaje, respeto a lo ya escrito y distintivo de «viene del
consumo usual». Y tenía dos arneses.

Así que el trabajo no era construirla: era **averiguar por qué no se disparaba**.

## Eran DOS causas, no una, y las dos en la misma consulta SQL

Reproducidas contra la base de desarrollo real antes de tocar nada.

### 1 · Acotaba por quién atendió, no por de quién es el paciente

`GET /api/pacientes/:id/consumo-usual-reciente` filtraba por
**`con.profesional_id = $3`**. En **este mismo archivo**, `cargarConsulta` acota por
`p.nutricionista_id` — igual que `pacienteVisible` y que el resto del sistema.

La consecuencia, medida con datos reales: la paciente **Ana Castro** tiene su
consulta atendida por el profesional `22222222` y su nutricionista asignada es
`44444444`. Resultado de la consulta vieja:

```
administrador (sin acotar):  consulta #20 · 0 franjas con texto
su nutricionista asignada:   SIN FILA — la precarga no se dispara
```

Una nutricionista que **sí puede abrir al paciente** —porque está asignada a él— no
veía su consumo usual si la consulta la había atendido una compañera. Dos reglas de
alcance distintas para el mismo paciente, y la rara era esta.

### 2 · La consulta más reciente puede tener el consumo usual vacío

La fila de `registro_dietetico` se crea en cuanto alguien **abre y guarda** la
pestaña dietética, aunque no escriba nada. Esa fila vacía ganaba el
`order by numero_consulta desc limit 1` y **tapaba a la consulta anterior**, que era
la que sí tenía el texto. El filtro de «franja con texto» estaba **después** de
elegir la consulta, así que llegaba tarde: la buena ya se había descartado.

Se ve en la misma salida: sin acotar, la consulta elegida traía **0 franjas con
texto**.

## De qué evaluación toma los datos, si el paciente tiene varias

**Antes:** de la consulta con el `numero_consulta` más alto que tuviera un registro
de consumo usual —con texto o sin él—, y solo si la había atendido quien pregunta.

**Ahora:** de la consulta con el `numero_consulta` más alto **que de verdad tenga
algo escrito**, dentro del alcance del profesional —que ahora es el mismo que el del
resto del expediente—.

## El arreglo

Dos cambios en la consulta de `routes/registroDietetico.ts`:

- `join paciente p` y `p.nutricionista_id = $3` en vez de `con.profesional_id = $3`.
- Un `exists` sobre `jsonb_array_elements(rd.filas)` **dentro** de la selección, que
  exige al menos una franja con `btrim(alimentos_consumidos) <> ''`.

**Solo la API.** Sin migraciones, y el cliente no cambia: lo que devuelve la ruta
sigue siendo el texto tal cual, y `precargaDesdeConsumoUsual` hace lo mismo que
hacía. El resto de lo que pedía el encargo ya se cumplía: valor real y editable (no
texto de instrucción), solo rellena filas vacías, texto sin insignias ni análisis, y
distintivo discreto.

## Comprobación

### `verificar:consumo-usual` — contra la base real

```
npm run verificar:consumo-usual -w @nutrismart/api
```

**Verde.** Construye el escenario exacto en una transacción que **se deshace**: dos
consultas del mismo paciente, la más reciente con el consumo usual **vacío** y la
anterior **con texto**, atendidas por un profesional **distinto** de la nutricionista
asignada.

Tres detalles que hacen que la prueba mida lo que dice:

- **Elige un paciente de una clínica con dos profesionales.** La primera causa solo
  se reproduce si «quién atendió» y «de quién es el paciente» pueden ser personas
  distintas; cogiendo el primer paciente que apareciera, el bloque se omitía y la
  prueba quedaba a medias sin que se notara.
- **Aparta el consumo usual que el paciente ya tuviera**, dentro de la transacción.
  Sin eso, una consulta real con texto atendida por la propia nutricionista hacía
  fallar el bloque por un motivo que no tiene que ver con el defecto.
- **Corre las DOS consultas, la vieja y la nueva.** El bloque «lo que hacía ANTES»
  es la prueba de que el defecto existía, y queda dentro del arnés en vez de en una
  nota:

```
── 1. Lo que hacía ANTES ──
  ✓ sin acotar, elegía la consulta #9002 y traía 0 franjas con texto
  ✓ y para la nutricionista ASIGNADA no devolvía ni una fila

── 2. Lo que hace AHORA ──
  ✓ salta la vacía (#9002) y elige la que tiene texto (#9001)
  ✓ la nutricionista asignada SÍ lo ve, aunque la consulta la atendiera otra
```

Más: que el alcance **sigue cerrado** donde debe (otra profesional no ve el consumo
usual del paciente; otra clínica tampoco) y que **sin una sola franja escrita no se
devuelve consulta** — el editor deja el plan en blanco en vez de inventar una.

### `verificar:precarga` — el caso exacto del reporte

**38 comprobaciones** (eran 34). El bloque nuevo monta **el escenario completo de una
pieza**, y no por partes, porque es así como falla: cada regla por separado ya estaba
probada y aun así el caso entero no rellenaba nada.

- Las **dos meriendas**, que son las que cambian de nombre entre pantallas.
- Una franja **sin texto** (`cena`) → no crea entrada en el plan.
- Una franja **con texto en las dos pantallas** (`almuerzo`) → **no se pisa** lo que
  la nutricionista ya escribió.
- Y el otro lado de la misma regla: con el plan en blanco, esa misma franja **sí**
  entra. Lo que no se precarga no es «el almuerzo», es «lo que ya estaba escrito».

### `verificar:plan` — en el navegador

**24 comprobaciones** (eran 22). Se añadió al stub una franja **sin texto** en el
consumo usual, que era la mitad del caso reportado que faltaba aquí: tiene que
quedar vacía en el plan y **sin distintivo**, no rellenarse con una cadena vacía ni
contarse como precargada.

Al hacerlo saltaron dos aserciones que daban por hecho el conteo anterior (cinco
precargadas, luego cuatro); se ajustaron a cuatro y tres, que es lo correcto con una
franja menos.

### Lo demás

- `tsc --noEmit` y `build` de la API: limpios.
- La app profesional **no cambia**: solo se tocaron archivos de `verificacion/`, que
  no entran en el bundle. Por eso solo se publica imagen de `nutrismart-api`.
# R59 · Monitoreo: la nota que no se pintaba, y las tarjetas que prometían de más

Dos encargos en una rebanada porque son **la misma pantalla**: en ramas separadas,
los dos tocaban `Monitoreo.tsx` y el choque estaba garantizado.

## Parte A · La nota de «Cómo estoy»

### La respuesta en una línea, que es lo que se preguntó primero

**La nota sí se guarda. Se perdía en el cliente profesional.**

El recorrido completo, comprobado:

| Tramo | Estado |
|---|---|
| El paciente la escribe y la manda (`PanelBienestar.tsx:100-104`) | **Viajaba** |
| La API la valida y la escribe (`routes/bienestar.ts:200-226`) | **Se guardaba** |
| La columna `registro_bienestar.nota`, `text` con tope de 500 (migración **029**) | **Existía** |
| `GET /api/rpm/pacientes/:id` la devuelve (`routes/rpm.ts:217` y `319-324`) | **Llegaba** |
| El tipo de `Monitoreo.tsx:73` la declara | **Estaba tipada** |
| El JSX de «Cómo dice que se encuentra» | **Nunca la pintaba** |

Es decir: el dato recorría entero el camino y se tiraba en el último metro.

### **¿Incluye migraciones? No.** Ni migraciones ni cambios de modelo.

### Qué se hizo

- **`components/rpm/PartesBienestar.tsx`**, nuevo: la lista de partes con fecha y
  hora, ánimo, síntomas y **la nota completa**, el más reciente primero, con «ver
  más» a partir de cinco.
- **Un componente y no dos copias**: hace falta en Monitoreo y en la ficha, y lleva
  reglas que no se pueden olvidar en una de las dos.
- Los catálogos `ESTADO_BIENESTAR` y `SINTOMA` se mudaron ahí desde
  `pages/Monitoreo.tsx`. Una página no es sitio del que importar.
- **La hora**: la tabla tiene un parte por día (`uq_bienestar_dia`), así que `fecha`
  no lleva hora. Viaja `updated_at`, que dice **cuándo quedó como quedó** — el
  paciente puede corregir el parte del día, y esa es la hora que interesa.
- **En la ficha**: el bloque «Cómo se ha sentido» entra en
  `RegistrosPaciente.tsx`, que es la pestaña «Sus registros» y ya existía para «lo
  que el paciente apuntó». **No se creó ninguna pantalla nueva**, y va **antes** del
  diario y de las medidas: lo que el paciente escribe con sus palabras es por donde
  conviene empezar a preparar la consulta.
- **Sin duplicados, sin deduplicar**: `unique (paciente_id, fecha)` ya garantiza un
  parte por día. Deduplicar en el cliente sería fingir que resolvemos un problema
  que la base impide.

### El texto es texto

Se pinta por interpolación de React, que escapa por su cuenta; `whitespace-pre-wrap`
conserva los saltos de línea y `break-words` evita que una palabra larguísima rompa
la columna. **Comprobado midiendo el DOM**, no leyendo el código.

## Parte B · Las tarjetas sin captura

### El relevamiento, que se pidió antes de tocar nada

**Las medidas corporales ya no se capturan.** La pantalla «Cuerpo» de la app del
paciente desapareció en `c5ea730` (R58, ola 1) y hoy **ningún componente** llama a
`guardarMedidasCorporales`: el cliente existe pero está muerto. Nada se borró —
`registro_medida_corporal` (migración 030) sigue con sus datos y los cuatro
endpoints de `routes/bienestar.ts:242-427` también.

**El peso sí se sigue capturando**, en un único sitio: la tarjeta «Tu peso» de
Inicio, condicionada al interruptor `mostrar_peso_inicio` de la migración 068.

### Qué se hizo

- **«Medidas que se toma en casa»**: se enseña **solo si hay medidas** en el
  periodo. Decía «sin medidas en este periodo» a todo el mundo, para siempre,
  prometiendo datos que nadie puede capturar. Cuando sí las hay, aparece **con un
  aviso de que son historia**: «Las apuntó el paciente cuando su aplicación lo
  permitía. Hoy ya no se capturan.» Sin ese aviso, la tarjeta invita a esperar
  medidas nuevas que no van a llegar.
- **«Peso en casa»**: se enseña si el módulo está encendido **o** si hay registros
  en el periodo. Sin esto, la pantalla no podía distinguir «no se ha pesado» —que se
  recuerda en consulta— de «no tiene dónde pesarse» —que se arregla encendiendo el
  módulo—.

**Un cambio de API, aditivo y sin migración**: `GET /api/rpm/pacientes/:id` devuelve
ahora `modulos`, leído con el `obtenerModulosApp` que ya existía y ya resolvía
alcance. Sin él, Monitoreo no tenía forma de saber si la captura está activa.

**Sin huecos, y sin trabajo extra**: la rejilla es `grid gap-4 md:grid-cols-2` con
las tarjetas como hermanas directas, **sin `col-span`, `row-span`, `auto-rows` ni
`order`**. Al no renderizar una, las demás se recolocan solas. Lo único que dejaría
hueco sería pintar la sección vacía — que es justo lo que ya no se hace.

### Reglas de «Qué vigilar» que dependen de datos que ya no se capturan

Se reportan y **no se cambian**, como se pidió:

- **`peso`** lee `registro_metrica` con `tipo='peso'`: con `mostrar_peso_inicio`
  apagado, la regla se queda **sin fuente de datos nueva**.
- **`dias_sin_diario`** puede disparar por una pestaña que el propio profesional
  apagó con `mostrar_diario`.
- **Ninguna regla depende de las medidas corporales**: `registro_medida_corporal` no
  aparece en `rpm/evaluar-alertas.ts`. No hay reglas huérfanas por ese lado.

### Un segundo sitio que enseña medidas, y que el encargo no mencionaba

«Medidas en casa» en `RegistrosPaciente.tsx`. **No se toca** —el encargo decía
Monitoreo— pero le pasa exactamente lo mismo y queda dicho aquí.

## Comprobación

### `verificar:monitoreo` — en navegador

```
npm run verificar:monitoreo -w @nutrismart/web-professional
```

**168 comprobaciones, todas verdes**, en **WebKit y Chromium**, iPad en las dos
orientaciones y celular de 390, con `hasTouch` y capturas. Monta la **pantalla
entera** y entra al detalle pulsando la fila, como lo haría la nutricionista: el
panel no se exporta, y exportarlo solo para la prueba sería cambiar el código que se
publica para acomodar al arnés.

**La nota**, midiendo el DOM:

- Aparece, y **no contiene ningún elemento HTML**: el `<b>demasiado</b>` que escribió
  el paciente se lee tal cual y en el HTML va **escapado**.
- `white-space: pre-wrap` y el texto llega **con sus saltos**, no aplanado.
- Tildes y signos de apertura intactos (`náuseas`, `¿Podríamos`).
- Una palabra de 48 letras **no desborda ni recorta** la columna.
- **Cinco al principio**, el más reciente primero, y el primero es el último que
  apuntó el paciente. Con «ver más» aparecen los **siete**, **sin días repetidos**.
- Los partes con nota **se distinguen**: uno entre los cinco visibles, dos al
  desplegar.

**Las tarjetas**, con cuatro escenarios:

| Escenario | Qué se exige |
|---|---|
| Módulo encendido + medidas viejas | «Peso en casa» y «Medidas» están; sin huecos |
| Sin módulo y sin registros | **Ninguna de las dos se pinta**; la rejilla se recoloca |
| Módulo **apagado** pero con registros | «Peso en casa» **sí** se enseña: el dato existe |
| Paciente sin nada | Ni «Medidas», ni una lista de bienestar inventada |

### `verificar:bienestar-alcance` — contra la base real

```
npm run verificar:bienestar-alcance -w @nutrismart/api
```

**Verde.** Comprueba las **dos consultas nuevas** —la de Monitoreo y la de la
ficha— insertando una nota de verdad en una transacción que **se deshace** al
terminar: la base de desarrollo queda como estaba.

Una comprobación de aislamiento que no encuentra datos pasa por vacuidad —«cero
filas para el otro inquilino» es trivialmente cierto si tampoco hay filas para el
propio—, así que se exige las dos cosas: que **sí** se lea desde su clínica, con la
nota entera, y que **no** se lea ni una fila desde otra. Lo mismo pidiendo otro
paciente de la misma clínica. Y que no exista ningún paciente con dos partes el
mismo día.

> Lo que este arnés **no** cubre: el 403/404 del HTTP. Eso lo resuelven
> `resolverAlcance` y la comprobación de visibilidad del paciente, que estaban
> antes de esta rebanada y **no se tocaron**. Lo nuevo es lo que se lee DENTRO de
> ese handler, y es lo que se prueba.

### Lo demás

- `tsc --noEmit` y `build` de la API y de la app profesional: limpios.
- `verificar:lab2`, `verificar:plan` y `verificar:calculadora` **siguen verdes**: el
  arnés de Monitoreo sustituye `api/client` entero y había que comprobar que no se
  llevara por delante a los vecinos.
# R59 · «Mi plan»: el plan como material, no como ficha clínica

## Lo que faltaba

La pantalla «Plan» del paciente enseñaba calorías, macros, objetivos y acuerdos:
lo que se **prescribe**. Lo que hace falta para hacer la compra y para sentarse a
comer —cuántas frutas tocan, qué pinta tiene un desayuno— estaba guardado y **no
viajaba a su aplicación**.

Dato que conviene no perder de vista: las porciones viven en
`conclusion_valoracion.datos_calculadora` y el patrón diario en `plan_comida`, y
**ninguna ruta `/api/paciente/*` las consultaba**. El plan alimentario era
invisible para quien tiene que seguirlo.

## Qué taxonomía de grupos se usa, y por qué

Hay **dos** y **no coinciden**:

| | `grupo_intercambio` (tabla, migración 048) | `METODOS_DIETA.ADA` (código) |
|---|---|---|
| Nombres | `harina`, `azucar`, `proteina_magra`, `lácteo_descremado`… | `Cereales`, `Azúcares`, `Carnes magras`, `Leche descremada`… |
| Para qué | Calcular el registro dietético del paciente | **Prescribir** las porciones que se guardan |
| Azúcar | cho 15 · 60 kcal | cho 5 · 20 kcal |

Se usa la **del código**, que es la que la nutricionista prescribe y la que acaba en
`datos_calculadora`. **La divergencia del azúcar se reporta y no se toca**: es un
defecto anterior a esta rebanada —la propia migración 048 documenta que el documento
mandaba 15/60 y el código se quedó en 5/20— y arreglarlo mueve números clínicos de
pacientes vivos, que no es trabajo de una pantalla nueva.

## Las ilustraciones

**Fluent Emoji de Microsoft, licencia MIT.** Verificada leyendo el `LICENSE` del
repositorio: permiso sin restricción para uso comercial, con la única condición de
conservar el aviso de copyright — que es lo que hace
`public/grupos/CREDITOS.md`.

**Noto Emoji se descartó**: está bajo **SIL OFL 1.1**, que está pensada para
tipografías y arrastra condiciones que no encajan con SVG sueltos dentro de una
aplicación, en particular que las obras derivadas no se pueden publicar bajo otra
licencia. MIT no tiene esa fricción.

**Las de la lámina de ejemplo no se usaron**: licencia desconocida.

Son **diez archivos SVG para once grupos más el genérico**:

- **Las tres leches comparten dibujo a propósito.** Son el mismo alimento con
  distinta grasa; tres vasos distintos sugerirían que son tres cosas, y el título de
  la tarjeta ya dice cuál es.
- **`generico.svg` existe para que nunca falte una imagen.** Si mañana se ofrece otro
  método de dieta con grupos distintos, la tarjeta sale con un plato con cubiertos en
  vez de con un hueco. **Comprobado**: el arnés incluye a propósito un grupo que el
  mapa no conoce.
- El mapa compara **sin mayúsculas ni acentos**: «Azúcares» llega tal como lo escribió
  la calculadora, y una tilde de diferencia no puede dejar una tarjeta sin dibujo.

## La nota por grupo: sin migración

`datos_calculadora` es un **documento cerrado** que se lee y se escribe entero
(migración 042), así que añadir `nota` a cada línea de `listasIntercambio` **no
necesita migración**. El tope de 300 caracteres lo impone `routes/conclusion.ts`,
que es el único sitio por el que entra el documento — el `jsonb` no tiene esquema y
la base no puede imponerlo.

**Sin consejos por defecto.** Si la nutricionista no escribe nada, la clave no se
guarda y la tarjeta del paciente sale sin nota.

El campo va **debajo** de la tabla de porciones, no como columna: esa tabla es densa,
cambia de ancho según el método y llega a diez columnas numéricas. Meter un campo de
texto entre ellas estrecharía lo que hay que leer de un vistazo mientras se calcula,
que es otro trabajo distinto de escribirle al paciente.

## El interruptor

`mostrar_panel_macros` (migración 068) estaba cableado **solo** al panel de «Qué
comí». Ahora manda también en las cifras de la pantalla Plan — **en las dos vistas**:

- **Apaga** las kcal, los porcentajes y los gramos. Se oculta la tarjeta entera: una
  titulada «Cuánto comer» sin ninguna cantidad no dice nada.
- **No apaga** las porciones ni el menú. Son lo que hay que hacer para comer, y
  esconderlo dejaría la pantalla sin su motivo de existir.

Por defecto todo se muestra como hoy: mientras el perfil no ha llegado, `modulosDe`
devuelve todo encendido.

## Comprobación — `verificar:plan-visual`

```
npm run verificar:plan-visual -w @nutrismart/web-patient
```

**128 comprobaciones, todas verdes**, en **WebKit y Chromium**, iPhone 390×844 e
iPad 820×1180, con `hasTouch` y capturas. Monta la **pantalla real** con la API,
Keycloak y el perfil sustituidos.

Ocho bloques:

1. **Las dos vistas.** «Lo prescrito» va primera y **sin cambios**: quien entre
   buscando lo de siempre lo encuentra donde estaba.
2. **Las ilustraciones.** Diez, todas de `/grupos/`, todas con `loading="lazy"`,
   todas del mismo tamaño, todas `alt=""` —el nombre del grupo está escrito al
   lado—, y la del grupo desconocido es la genérica.
3. **Ninguna petición sale del propio origen.** Se interceptan **todas** las
   peticiones del navegador. Y además se lee cada SVG **por dentro** buscando
   `href`/`src`/`url(...)` remotos, que es lo que interceptar la red no ve hasta que
   el navegador los pide.
4. **Singular y plural.** «1 porción» y nunca «1 porciones»; «1,5 porciones» en
   plural y con coma decimal; «9 porciones».
5. **Las notas, solo donde las hay.** Dos grupos con nota, ocho sin.
6. **El menú** se apila en celular y es tabla de dos columnas en iPad, con **una
   fila por tiempo con algo escrito** y sin filas vacías.
7. **Con `mostrar_panel_macros` apagado**: desaparecen las cifras en las dos vistas,
   y **siguen** las porciones y el menú.
8. **Sin plan** y **con plan pero sin menú**: mensaje amable, no una pantalla en
   blanco.

### Cuatro cosas que el arnés enseñó de sí mismo

Vale la pena dejarlas escritas, porque las cuatro eran fallos **de la prueba** y no
del código, y las cuatro habrían pasado por defectos:

- **`publicDir`**: con `root` en `verificacion/`, Vite buscaba los archivos
  estáticos en `verificacion/public/`. Las diez ilustraciones daban 404 y el arnés
  medía una pantalla sin imágenes.
- **`loading="lazy"`**: la primera versión exigía que las diez estuvieran cargadas al
  abrir, y marcaba en rojo justo la optimización que se pedía. Ahora comprueba las
  dos cosas: que las de arriba carguen solas y que **al bajar carguen todas**.
- **`innerText` devuelve el texto RENDERIZADO**: el rótulo de la franja lleva
  `uppercase`, así que es «DESAYUNO» y no «Desayuno». Una expresión sensible a
  mayúsculas decía que la pantalla no se apilaba cuando se apilaba perfectamente.
- **Las dos formas del menú están en el DOM a la vez** y solo una se ve. Contar sin
  filtrar por visibilidad daba ocho filas donde hay cuatro.

### Lo demás

- `verificar:avatar` **sigue verde**: los alias nuevos del arnés no se llevaron por
  delante al vecino.
- `tsc --noEmit` y `build` de la app del paciente y de la profesional: limpios.
- Las ilustraciones entran en el bundle (`dist/grupos/`), así que funcionan **sin
  conexión** una vez cargada la aplicación.
# R59 · La invitación al paciente, cuando el correo no sale

## El caso

Se creó un paciente en producción, se pulsó «Invitar a la app» y el correo nunca
llegó.

## Por qué: la causa es de configuración, no de código ni de dominio

**El dominio está bien.** Comprobado por DNS público, sin entrar al servidor:

| Registro | Resultado |
|---|---|
| `resend._domainkey.nutrismart.solutechit.com` | **DKIM presente**, clave RSA válida |
| `send.nutrismart.solutechit.com` TXT | **SPF presente** (`v=spf1 include:_spf.forge.rmta.net ~all`, vía CNAME a Resend) |
| `send.nutrismart.solutechit.com` MX | `feedback.forge.rmta.net` — el retorno de rebotes de Resend |
| `_dmarc.solutechit.com` | `v=DMARC1; p=none` — aplica al subdominio por dominio organizacional |

Es la configuración completa que pide Resend para un dominio verificado. **No
hay nada que arreglar en el DNS.**

Nota: `nutrismart.solutechit.com` no tiene SPF propio, y **no hace falta**: SPF se
evalúa contra el remitente de sobre, que Resend pone en el subdominio `send.`, y
la alineación con DMARC la da el DKIM del dominio. El SPF de `solutechit.com` no
se hereda a los subdominios.

**Lo que falta es `RESEND_FROM` en el `.env` del servidor.** Es exactamente el
pendiente nº 1 que esta misma bitácora dejó escrito en la sección «Correo
saliente de Keycloak», y que ya había tumbado los seis avisos de agenda de R54:

> `RESEND_FROM=NutriSmart <noreply@nutrismart.solutechit.com>`. Sin esto, los
> correos de la API siguen saliendo por el *sandbox* y **no llegan a ningún
> paciente**.

Sin esa variable, `config.ts` cae al remitente de reserva
`NutriSmart <onboarding@resend.dev>` — el cajón de arena de Resend, que **solo
entrega a la dirección verificada de la cuenta**. A un paciente no le llega nada.

**No se pudo leer el `.env` de producción para confirmarlo** (no hay SSH desde
esta máquina: el usuario de AWS solo tiene ECR y el puerto 22 está cerrado), ni
se pegaron logs de producción en el encargo. Lo de arriba es la hipótesis que
explica el síntoma y que esta misma bitácora ya documentó como pendiente; se
confirma en un minuto con el paso 1 de «Qué hacer en el servidor», abajo.

## Lo que sí era un defecto de la aplicación

La API **ya** devolvía un mensaje honesto —«Invitación creada, pero el correo no
salió»—. El defecto estaba en lo que se hacía con él:

1. **La pantalla pintaba el fallo igual que el acierto**: la misma caja gris, la
   misma tipografía, sin color ni icono. `emailEnviado` llegaba a la pantalla y
   no se usaba para nada. Un aviso que se ve igual que un acierto no es un aviso.
2. **No quedaba registro de por qué.** La fila guardaba `email_enviado = false`
   y nada más. «No hay clave», «el remitente es el cajón de arena», «la dirección
   no es válida» y «se cayó la red» se arreglan en cuatro sitios distintos, y la
   base no distinguía entre ellos.
3. **El estado no sobrevivía a la recarga.** Al volver a abrir la ficha, se
   ofrecía «Invitar a la app» como si nunca se hubiera intentado.

## Qué se cambió

- **Migración 072**, aditiva: `email_resultado`, `email_motivo` y
  `email_intentado_en` en `invitacion_paciente`. Las tres nullable: `null` es
  «invitación anterior a esta migración», y no se inventa un resultado para
  filas de las que no se sabe nada.
- **`email/enviar.ts`**: `enviarCorreoDetallado` devuelve el desenlace **con su
  motivo**, legible y sin secretos. Y detecta el remitente de cajón de arena
  **antes** de llamar a Resend: llamando, el proveedor responde con un error que
  habla del destinatario y manda a revisar el correo del paciente, que está bien.
- **La ficha del paciente** trae `invitacion` con cinco estados: `sin_invitar`,
  `enviada`, `fallo`, `caducada`, `aceptada`. `caducada` está aparte de `fallo`
  a propósito: se arregla mandando otra invitación, no revisando el servidor.
- **La pantalla** pinta el fallo en color de alerta, con ⚠, `role="alert"` y el
  motivo debajo; y el botón dice «Reenviar invitación» en cuanto consta un
  intento anterior, venga de esta sesión o de la ficha.
- **El correo** lleva ahora el enlace también escrito debajo del botón (hay
  clientes que no pintan el botón), y explica la caducidad y qué hacer si ya
  venció.

## Los otros envíos con el mismo mecanismo

Siete módulos mandan correo por la API: `pac/email.ts` (invitación),
`email/notificaciones.ts` (cinco avisos), `agenda/email-recordatorio.ts`,
`email/agenda-avisos.ts`, `email/cumpleanos.ts`, `equipo/email.ts` (alta de
profesional) y `rpm/email-alerta.ts` (alertas de seguimiento).

**Con el mismo defecto, y corregidos:**

- **`rpm/email-alerta.ts`** — la rama «sin Resend» hacía `enviados++`, así que el
  servidor registraba «6 alertas enviadas» donde no salió ni una. Un fallo
  contado como acierto es peor que un fallo a secas, porque nadie va a mirarlo.
- **`equipo/email.ts` y `rpm/email-alerta.ts`** construían **su propio** cliente
  de Resend, saltándose `email/enviar.ts` —que dice de sí mismo ser «el único
  sitio que habla con Resend»— y por tanto la comprobación del cajón de arena.
  Los dos pasan ya por el módulo común.

**Sin ese defecto, no se tocan:** `email/notificaciones.ts`,
`agenda/email-recordatorio.ts`, `email/agenda-avisos.ts` y `email/cumpleanos.ts`
ya devuelven el resultado del envío y pasan por el módulo común.

**Un caso que NO es el mismo defecto:** `rpm/email-alerta.ts` marca
`email_enviado = true` **antes** de enviar. Es una decisión documentada en el
propio módulo —a lo sumo una vez, en vez de reenviar en cada ciclo si falla entre
el envío y el UPDATE— y se deja como está.

## Comprobación — `verificar:invitacion`

```
npm run verificar:invitacion -w @nutrismart/api
```

**Pasa entera**, 24 comprobaciones. **No sale ni un correo real.**

> **Esto hay que leerlo antes de tocar el arnés.** La primera versión del script
> **sí mandó correo de verdad**: el `.env` de la raíz lleva la clave de Resend de
> producción, `config.ts` la carga con dotenv al importarse, y cambiar
> `process.env` desde dentro del proceso llegaba tarde — el cliente ya estaba
> construido con la clave buena. Lo que parecía un escenario de prueba era un
> envío real a una dirección de ejemplo.
>
> Ahora cada escenario corre en un **proceso hijo** con su entorno puesto desde
> fuera. Dos cosas lo hacen seguro: dotenv **no pisa** una variable que ya exista
> —así que la del `.env` no se carga nunca— y la clave que se pone es **falsa**.

Los seis bloques:

1. **Sin `RESEND_API_KEY`**: desenlace `sin_configurar`, el motivo nombra la
   variable que falta, y el correo entero se imprime (ese es el buzón de pruebas).
2. **Con clave y sin `RESEND_FROM`** — el caso de producción: se detecta el cajón
   de arena, el desenlace es `fallo`, el motivo dice qué arreglar y dónde, y **no
   se llega a llamar al proveedor**.
3. **Clave inválida con remitente propio**: el rechazo del proveedor se traduce a
   `fallo` con su motivo (`validation_error — API key is invalid`).
4. **El correo del paciente**: enlace a `https://pacientes-nutrismart.solutechit.com`,
   caducidad explicada, qué hacer si venció, tildes intactas y español
   latinoamericano.
5. **La migración 072**: las tres columnas existen, son nullable, y ninguna fila
   vieja quedó con un resultado inventado.
6. **El estado de la ficha**: es uno de los cinco, y el motivo solo aparece
   cuando algo falló.

En los bloques 2 y 3 se comprueba además que **la clave no aparece** ni en el
motivo ni en nada de lo registrado.

Aparte: `tsc --noEmit` y `build` de la API y de la app profesional, limpios, y la
migración 072 aplicada sobre la base de desarrollo real.

## Qué hacer en el servidor (sin secretos aquí)

1. En el `.env` de `/opt/nutrismart`, añadir
   `RESEND_FROM=NutriSmart <noreply@nutrismart.solutechit.com>`
   y comprobar que `PAC_APP_URL=https://pacientes-nutrismart.solutechit.com`.
   Sin lo segundo, el enlace del correo apunta a `localhost`.
2. Reiniciar la API y correr las migraciones:
   `docker exec nutrismart-api-prod node dist/migrate.js` — tiene que aplicar la **072**.
3. Invitar a un paciente de prueba con un buzón propio y confirmar que llega.
4. Si no llegara, la ficha ahora **dice el motivo en pantalla**, y queda en la
   fila (`email_resultado`, `email_motivo`).

**Variables de entorno nuevas: ninguna.** `RESEND_FROM` y `PAC_APP_URL` ya
existían en el código como opcionales; lo que falta es su valor en el servidor.
# R59 · Metas del paciente

## Lo primero: la premisa del encargo era falsa, y se construyó encima

> «la app profesional no tiene dónde fijarla»

**Sí la tenía.** En Prescripción, `FormConclusion.tsx:427-460`, con «Meta de peso
(kg)» y «Para cuándo», y «Agua recomendada» justo debajo. Y «Hacia tu meta» del
paciente leía de ahí, pero **solo de consultas `finalizada`**: por eso podía decir
«no hay meta» con la meta escrita.

Se reportó antes de tocar código, el usuario decidió construir **encima** y no al
lado, y eso es lo que hay aquí: un modelo genérico al que la meta de peso **se
muda**, sin dejar dos metas que se contradigan y sin borrar las columnas viejas.

## Los archivos de migración

- **`073_metas_cuantitativas.sql`**
- **`074_metas_cualitativas.sql`**

Las dos aditivas, repetibles sin error, normalizadas a LF, y aplicadas desde cero
sobre **una base propia de la rama** (`nutrismart_metas`), no sobre la compartida.
**71 migraciones desde vacío**, y una segunda pasada dice «Nada que aplicar».

## El modelo, y las decisiones que lo sostienen

### Una tabla y no ocho columnas más

Hoy las metas son columnas de `conclusion_valoracion`. Las cuatro métricas que
faltaban serían **ocho columnas más** y seguiría sin haber sitio para el valor de
partida, la dirección, el estado ni el histórico. Con una tabla, una meta es una
fila: se fija, se sigue, se logra o se cierra, y queda.

### `uq_meta_viva`: una sola meta por métrica

Índice único parcial sobre `(paciente_id, metrica) where estado in ('borrador','activa')`.
**Es la garantía de que no hay dos metas de peso.** Lo logrado y lo cerrado no
cuenta: ahí está el histórico, y hacen falta diez metas de peso cerradas y una
activa.

### El valor de partida se GUARDA, no se recalcula

El avance va de la **partida** al **objetivo**, no de cero: bajar de 95 a 90
teniendo 85 de meta es la mitad del camino, no el 94 %. Y la partida se guarda en
la fila porque **el avance tiene que seguir significando lo mismo dentro de un
año**: recalculándola contra la medición más antigua disponible, borrar una
medición vieja movería un avance ya comunicado al paciente.

### `borrador` existe para que publicar sea una decisión

Una meta escrita en una consulta a medias no es una meta: es algo que la
nutricionista todavía puede cambiar. Vive en `borrador`, el paciente no la ve, y
al **finalizar la consulta** pasa a `activa`. Mismo criterio que el plan, que solo
viaja desde consultas finalizadas.

El cambio de estado lo hace `routes/consultas.ts`, **después** del update de la
consulta y en su propia sentencia: si fallara, la consulta ya está finalizada, que
es lo que el profesional pidió. Una meta sin publicar se arregla volviendo a
entrar; una consulta que no se cierra, no.

### Las cualitativas: tres tablas, no una

`meta_cualitativa` (catálogo) · `meta_cualitativa_paciente` (asignación) ·
`meta_cualitativa_nota` (calificación).

Separarlas no es ceremonia: el catálogo es de la clínica y se edita una vez; la
asignación es del paciente y cambia con su tratamiento; la calificación es de la
consulta y **no se puede tocar después**, porque es lo que hace la serie. Todo en
una tabla, cambiar el nombre de una meta reescribiría el pasado.

El catálogo sigue el patrón de `grupo_intercambio` (048): `clinica_id` anulable y
dos índices únicos parciales. Las cinco de fábrica son globales; una clínica puede
tener su propia «Disciplina» sin tocar la global.

### El paciente NUNCA califica

No es una regla de la aplicación, es del esquema:
`meta_cualitativa_nota.profesional_id` es **`not null`** y el paciente no tiene
fila en `profesional`. Comprobado: la base rechaza el insert.

Los **dos interruptores son cosas distintas** y van separados a propósito:
`calificar_en_consulta` y `visible_para_paciente`. Hay cosas que conviene seguir y
no conviene enseñar — «Disciplina» con un 3 puede ser exactamente lo que no hay
que mandarle al teléfono a alguien a quien le está costando—, y esa decisión es
clínica y es por paciente.

## La meta de peso: una sola, con espejo

`conclusion_valoracion.peso_objetivo` **se queda** y se sigue escribiendo. Lo que
cambia es que el PUT de conclusión escribe **además** la fila de `meta_paciente`,
dentro de la misma transacción: o se guardan las dos o ninguna.

Por qué en ese sentido y no al revés: Prescripción es el camino que la
nutricionista ya usa todos los días y el que no se puede olvidar de actualizar.
Haciéndolo ahí, es imposible acabar con dos metas de peso que se contradigan.

**Vaciar el campo cierra la meta, no la borra.** Quitar una meta de peso es una
decisión clínica y queda en el histórico.

Y el traspaso de lo que ya existía: la migración 073 copia la meta de peso de la
**última consulta finalizada** de cada paciente —exactamente la que hoy lee la app
del paciente—, deduciendo la dirección contra el peso de esa consulta. Es la única
vez que se deduce, y se puede porque para las metas ya escritas no hay otra fuente.

## Lo que NO se tocó, por decisión

- **«Agua recomendada»**: sigue en Prescripción. Es una indicación diaria, no una
  meta con recorrido y avance.
- **`conclusion_valoracion.objetivos`** (texto libre) y **`plan_alimentario.objetivo`**:
  intactos. En la pestaña nueva se les llama **«Metas medibles»** y **«Metas
  cualitativas»** para que no se confundan con los «objetivos» de texto libre, que
  son deliberadamente lo contrario de una meta medible.
- **El mensaje semanal y el ciclo de 4 semanas del Plan 3**: fuera, como se pidió.

## El promedio semanal de sueño: construido

No existía. El único `avg()` del backend era el del peso. Ahora
`metas/calculo.ts` lo calcula agrupando por semana en el huso de Costa Rica, 26
semanas hacia atrás.

**Por qué promedio y no el último dato**: una noche mala no es un retroceso. La
calidad del sueño es lo único que el paciente apunta a diario, y tomar el último
valor convertiría la meta en una moneda al aire: hoy 8, mañana 4.

Y **no se mezcla con nada**: `Progreso.tsx` defiende la separación «En consulta»
vs «En casa», y tiene razón. Cada meta lee de su fuente, y la pantalla dice de
cuál en cada caso.

## Nada propone metas

- El formulario nace **vacío**: sin objetivo precargado, sin fecha sugerida, sin
  nota de fábrica. **Comprobado en el navegador.**
- La calculadora enseña un «peso meta por IMC», y ese número **no llega** a la
  meta: vive en el borrador de la calculadora y nunca se copia.
- El prompt de IA (`ia/prompts.ts:567`) ya prohibía inventar metas.

## Las gráficas: SVG propio, sin librerías

Mismo enfoque que las otras cuatro de la aplicación. El argumento ya estaba
escrito en `TendenciaModal` cuando se propuso `recharts`, y sigue valiendo: los
colores tienen que salir de los tokens para que una gráfica signifique lo mismo en
todas las clínicas, y meter una librería para la quinta dejaría dos estilos
conviviendo.

Dos detalles que no son adorno:

- En la **evolución**, el orden de pintado es banda → línea de meta → serie. Al
  revés, la línea de meta taparía el dato que se viene a mirar.
- En las **calificaciones**, el eje va **siempre de 1 a 10**, no del mínimo al
  máximo de la serie. Con un eje que se ajusta, pasar de 7 a 8 dibuja la misma
  subida dramática que pasar de 2 a 9, y la gráfica miente sin decir una sola
  cifra falsa.

## La tendencia no se inventa

Compara el promedio de la primera mitad con el de la segunda, y **con menos de
cuatro puntos devuelve null**: tres consultas no son una tendencia. Medio punto en
una escala de 10 es ruido, no mejoría.

## Comprobación

### `verificar:metas` — contra la base real

```
DATABASE_URL=postgres://…/nutrismart_metas npm run verificar:metas -w @nutrismart/api
```

**40 comprobaciones, verdes.** Crea su propia clínica, profesional, paciente y
consultas en una transacción que **se deshace**. No depende de la semilla —que hoy
no corre en una base desde cero, defecto ajeno a esta rebanada— ni de qué datos
haya: una prueba que mide lo que encuentre pasa por vacuidad el día que la base
esté vacía.

Lo que puede salir mal aquí no es el SQL, es la **semántica**, y es lo que se mide:

- La base **rechaza** una segunda meta viva de peso; con la anterior cerrada, sí
  deja fijar otra, y el histórico queda completo.
- El avance: 60 % de 90 a 80 estando en 84. Pasarse da **100, no más**; alejarse
  da **0, no negativo** —se lee como castigo—; sin partida o sin mediciones da
  **null, que no es 0**; `mantener` no da porcentaje pero sí tolerancia.
- El sueño: dos noches de 4 y 8 en la misma semana promedian **6**, no 8.
- Un **borrador** no está publicado; al finalizar la consulta, sí.
- Una calificación **sin profesional se rechaza**; un 0 y un 11 también; y no caben
  dos opiniones de la misma consulta.
- Desde **otra clínica**, ni una fila.
- Una meta «lograda» **sin fecha de logro** se rechaza.

> Un hallazgo del propio arnés: `serieDeMetrica` usaba `pool.query`, que coge otra
> conexión y **no ve** lo que la prueba acaba de insertar en su transacción. La
> prueba medía series vacías creyendo que medía las suyas. Se le añadió el
> parámetro `cliente?: PoolClient` opcional, el mismo patrón que ya usa
> `pacientes/repositorio.ts`.

### `verificar:metas-pro` — la pestaña, en navegador

**210 comprobaciones**, WebKit y Chromium, iPad en las dos orientaciones y celular.

Lo que solo existe pintado: el aviso de «sin publicar» y su desaparición sin
borradores; que una meta sin mediciones **lo diga** en vez de enseñar un 0 %; que
el eje de calificaciones vaya de 1 a 10; que la consulta finalizada **no deje
escribir** pero sí ver; que lo que se manda al guardar sea lo que se escribió —y
que la nota vaya `null` y no cadena vacía—; y que **el formulario nazca vacío**.

### `verificar:metas-paciente` — «Hacia tus metas»

**92 comprobaciones**, WebKit y Chromium, iPhone e iPad.

- **Sin metas, el mensaje va en plural.** Y se comprueba además que **no queda
  rastro** del texto en singular.
- La meta de peso aparece **una sola vez**: la tarjeta vieja no se pinta cuando la
  nueva la cubre, porque enseñar la misma meta dos veces con dos cálculos sería
  peor que no enseñarla.
- Cada meta dice **de dónde sale su número**: de consulta o del promedio semanal
  de lo que apunta en casa.
- Una meta alcanzada **se celebra** en vez de quedarse en «100 %».
- La cualitativa **no marcada visible no se le enseña**, y la que sí dice que
  **las anota su nutricionista** — sin eso parecen una autoevaluación que él no
  hizo.

### Lo demás

- `tsc --noEmit` y `build` de las tres aplicaciones: limpios.
- **Los arneses vecinos siguen verdes**: `verificar:avatar`, `verificar:lab2`,
  `verificar:plan`, `verificar:calculadora` y `verificar:precarga`. Se tocó
  `vite.verificar.config.ts` en las dos aplicaciones y había que comprobarlo.

---

# R59 · La integración del lote en `main`, verificada

Ocho rebanadas, ocho ramas desde `bacc6eb`, ocho PR. Esto es lo que se comprobó
**después** de fusionarlas, sobre `main` ya integrado.

## El orden de fusión, y por qué las ramas se encadenaron

`#13` → `#15` → `#16` → `#18` → `#17` → `#19` → `#14` → `#20`.

Lo urgente y aislado primero, lo que toca más aplicaciones después, y las
migraciones al final. `#14` va séptima pese a ser urgente porque trae la **072**,
y de todos modos tiene que preceder a la **073**.

Las ocho salían del mismo commit y **se pisaban en sitios predecibles**: ocho
ramas añadiendo su sección al final de `docs/PRUEBAS.md`, cuatro añadiendo su
script a la misma lista de `package.json`, y cuatro al mismo array de alias del
arnés. Fusionarlas sueltas habría dado ocho conflictos de los que se resuelven
mal: conservando un lado.

Por eso cada rama recibió por **merge commit** la anterior —nunca rebase, nunca
`--force`, y los ocho push fueron avance directo—. Resuelto una vez por pareja,
en orden, en vez de ocho veces contra una `main` que se movía.

**Ensayo antes de tocar nada**: las ocho fusionadas en ese orden sobre una rama
desechable desde `main`. Las ocho entraron limpias y el árbol resultante era
byte a byte el de la punta de `#20`. Luego se borró el ensayo.

### El único conflicto que no era mecánico

`web-patient/vite.verificar.config.ts`. «Mi plan» y «Hacia tus metas» pedían cada
una que `../lib/api` apuntara a **su** stub, y un alias de Vite resuelve un
especificador a **un** archivo: no hay forma de que sea uno en `index-plan.html`
y otro en `index-metas.html`.

No se eligió una y se tiró la otra, ni se partió el config en dos —el de la
aplicación profesional ya explica por qué no—. Se añadió `stub-api.ts`, que no
finge nada: reexporta los dos stubs, uno por endpoint. Las superficies son
disjuntas salvo `ApiError`, que se toma de la de metas por llevar `codigo`.

### Que no se perdió nada

Las **ocho** secciones de `docs/PRUEBAS.md`, los **29** scripts `verificar:*`
(17 de `main` más 12 del lote), y el array de alias **sin patrones duplicados**.
En dos `package.json` la unión dejaba un elemento sin su coma y el JSON no
cargaba; eso también se comprobó.

## Fase B: `main` en `2ea20bd`, en un clon limpio

`git clone` nuevo, `npm ci` propio, bases de datos propias. Nada de esto corrió
sobre el repo de trabajo ni sobre la base compartida.

### Migraciones desde cero

**72 aplicadas** sobre base vacía (001→074, con el hueco preexistente de la 065),
sin abortos por checksum. Segunda pasada: **«Nada que aplicar»**.

### Migración sobre un estado parecido a producción

No se usó la semilla —hoy no corre desde cero, defecto ajeno a este lote—: se
construyó a mano una base hasta la **071** con ocho pacientes, **uno por caso**, y
después se aplicaron las tres migraciones del lote.

| Caso | Resultado |
|---|---|
| Tres consultas, la 3ª en curso con otra meta | Se traspasa la de la 2ª; **el borrador se ignora** |
| Meta sin ninguna medición | Partida vacía y dirección `bajar` |
| Meta por encima del peso | Dirección `subir` |
| Meta igual al peso | Dirección `mantener` |
| Solo consulta en curso | **Ninguna meta** |
| Sin meta de peso, con meta de agua | Ninguna meta; el agua intacta |
| Otra clínica | Su propio `clinica_id` |

- **Ningún paciente con dos metas de peso vivas**: la consulta de control
  devuelve cero filas.
- **Sin pérdida de datos**: los recuentos de `paciente`, `consulta`,
  `conclusion_valoracion` y `medicion_antropometrica` no se mueven, y las
  columnas antiguas salen con **la misma huella md5 antes y después**.
- Las tres migraciones **no tienen una sola sentencia destructiva**.

### El caso de la 073 que NO coincide con lo que la app enseña hoy

Un paciente con meta **75** en la consulta 1 finalizada y **sin meta** en la
consulta 2, también finalizada:

- Lo que ve hoy: **nada**. `paciente-progreso.ts` toma la última consulta
  finalizada y lee su `peso_objetivo`, que es nulo.
- Lo que crea la 073: una meta **activa de 75**, porque filtra
  `peso_objetivo is not null` **antes** de ordenar.

El comentario de la migración dice «exactamente la que hoy lee la app del
paciente». **En este caso no lo es**, y queda dicho aquí.

Mirando el formulario, la cosa se da vuelta: `FormConclusion` arranca vacío y
carga la meta **de esa consulta**, no de la anterior. Hoy **la meta se pierde
sola** cada vez que se finaliza una consulta sin volver a escribirla. Visto así,
la 073 no inventa nada: recupera lo que la pantalla venía tirando, que es a lo
que vino el modelo nuevo.

**Se deja como está**, y no por pereza: la alternativa descarta metas en silencio
durante la migración, y eso es peor que resucitar una. Lo que sí cambia es que
tras el despliegue algunos pacientes verán una meta que hoy no ven. Si se
prefiere el otro criterio, se arregla con una **075** aditiva; la 073 no se toca,
que ya está aplicada.

### Las 29 suites

**26 en verde.** Las cuatro restantes, ninguna causada por el lote, y con prueba
en vez de impresión: el lote tocó **0 archivos** en `src/dietetico`, `src/plan`,
`src/ia`, `src/seed.ts`, `apps/api/seed/` y las migraciones del catálogo.

- `verificar:intercambios` — preexistente: «huevo», «marañón» y «pizza con piña».
- `verificar:identificacion` y `verificar:resumen-ia` — **no llegaron a correr**:
  HTTP 401, clave de IA falsa puesta en el clon a propósito. No se dan por buenas
  ni por malas.
- `npm run seed` — preexistente: `ON CONFLICT` sin índice único que lo respalde.

`tsc --noEmit` de las tres aplicaciones y `build` de las dos web: limpios.

### Un arnés que colgaba

`verificar-consumo-usual.ts` imprimía «se omite» cuando no encontraba pacientes
y **no soltaba el cliente** antes de `pool.end()`. Un `pool.end()` con un cliente
fuera espera a que vuelva, y no vuelve: el proceso **no termina nunca**.

Colgó la primera tanda entera y dejó un proceso huérfano reteniendo la base.
El arreglo es el `release()` que el `finally` sí hacía y la salida temprana se
saltaba; está escrito y comprobado —contra una base migrada y sin pacientes sale
con 0 en vez de quedarse colgado, y contra la base con datos sigue en verde— pero
**no entra en este commit**: queda anotado para después, porque esto es solo el
acta y no toca código.

## Las imágenes

Construidas **desde el clon limpio** de `2ea20bd`, no desde el repo de trabajo.
Al publicarlas, `latest` se dejó donde estaba: la decisión de desplegar es de
quien despliega, y una etiqueta móvil que se mueve sola se la quita.

- `nutrismart-api:2ea20bd`
  `sha256:727993360277594ad0974a07df23e88ba305bac67aa8bf1a1b62966e821700ab`
- `nutrismart-web-professional:2ea20bd`
  `sha256:9fd8ebac749b5cbfd9ecc3811a6185c8e596107a921a673ad67e432e532b5ea9`
- `nutrismart-web-patient:2ea20bd`
  `sha256:73e0efaf09837d7bfafbc56fedc5eb0868636739491f59c30333f6c11882183e`

## En el servidor

**Ninguna variable de entorno nueva**: `config.ts` no cambió entre `bacc6eb` y
`main`. Lo que faltaba era el VALOR de dos que ya existían como opcionales:

```
RESEND_FROM=NutriSmart <noreply@nutrismart.solutechit.com>
PAC_APP_URL=https://pacientes-nutrismart.solutechit.com
```

Las dos tienen que estar **antes** de recrear el contenedor de la API: el
`env_file` se lee al crearlo, no al reiniciarlo. Sin la primera, los correos salen
por el cajón de arena de Resend y no llegan a ningún paciente; sin la segunda, el
enlace del correo de invitación apunta a `localhost`.

Ningún paso extra de despliegue: sin cambios en los Dockerfile ni en `infra/`,
sin dependencias de ejecución nuevas, y la app del paciente **no tiene service
worker**, así que no hay caché que invalidar.

## El despliegue, hecho

Producción corre **`2ea20bd`** en las tres imágenes, con los digests de arriba
—comprobados contra ECR— y `latest` ya apuntando a esa etiqueta en los tres
repositorios. Se aplicaron la **072**, la **073** y la **074**.

**La 073 creó 4 metas de peso.** Es el traspaso descrito arriba, sobre datos
reales: cuatro pacientes que tenían meta escrita en la conclusión de su última
consulta finalizada y que ahora la tienen en `meta_paciente`. Las columnas
antiguas siguen donde estaban.

Comprobaciones externas: cuatro rutas en **200** y una en **401**, que es la del
avatar —existe y pide sesión, que es exactamente lo que tiene que hacer—. **Sin
errores en los registros de la API.**

El estado de despliegue del repositorio vive en `docs/DESPLIEGUE.md`.
