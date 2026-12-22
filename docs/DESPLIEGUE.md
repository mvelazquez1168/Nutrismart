# Estado de despliegue

> Qué corre en producción **ahora mismo**. Se actualiza en el commit siguiente a
> cada despliegue, nunca antes: mientras no esté desplegado, no va aquí.

## Producción

| | |
|---|---|
| **Commit** | `2ea20bd` (`2ea20bd25db3fd8e5bbeeae9bac2cfc192cbd703`) |
| **Migraciones aplicadas** | hasta la **074** |
| **Lote** | R59 — ocho rebanadas, PR #13 a #20 |

Las tres imágenes corren con la etiqueta **`2ea20bd`**, y `latest` apunta a esa
misma etiqueta en los tres repositorios de ECR:

- `nutrismart-api:2ea20bd`
  `sha256:727993360277594ad0974a07df23e88ba305bac67aa8bf1a1b62966e821700ab`
- `nutrismart-web-professional:2ea20bd`
  `sha256:9fd8ebac749b5cbfd9ecc3811a6185c8e596107a921a673ad67e432e532b5ea9`
- `nutrismart-web-patient:2ea20bd`
  `sha256:73e0efaf09837d7bfafbc56fedc5eb0868636739491f59c30333f6c11882183e`

Las imágenes se construyeron desde un **clon limpio** de ese commit, no desde un
repo de trabajo. La verificación completa —migraciones desde cero, migración
sobre un estado parecido a producción, las 29 suites— está en `docs/PRUEBAS.md`,
sección «R59 · La integración del lote en `main`, verificada».

### Qué trajo este despliegue

Ocho rebanadas: el hotfix de los alimentos sin equivalencia, la invitación por
correo que no salía, las etiquetas de una palabra y los campos que se montaban
unos sobre otros en iPad, el tono del cabello del avatar, Monitoreo (la nota de
«Cómo estoy» y las tarjetas sin captura), la precarga del «Ejemplo de menú», la
vista visual de «Mi plan» y las metas del paciente.

La **073** traspasó la meta de peso al modelo nuevo: **4 metas creadas** sobre
datos reales. Las columnas `peso_objetivo` y `fecha_objetivo_peso` siguen donde
estaban y se siguen escribiendo; la tabla `meta_paciente` es la que manda.

## Cómo comprobarlo sin entrar al servidor

```
aws ecr describe-images --repository-name nutrismart-api --region us-east-1 \
  --image-ids imageTag=latest --query 'imageDetails[0].imageTags' --output json
```

Las etiquetas que devuelve incluyen el commit corto. Repetir con
`nutrismart-web-professional` y `nutrismart-web-patient`: los tres tienen que
coincidir, y coincidir con el commit de esta página.

## Historial

| Commit | Migraciones | Qué fue |
|---|---|---|
| `2ea20bd` | 074 | Lote R59 (PR #13–#20) |
| `bacc6eb` | 071 | Avatar Open Peeps (R58) |
| `1eedcc3` | — | Olas 1 y 2 de la app del paciente |

## Lo que NO está desplegado

- **PR #12** (`r59-seed-roto`), el arreglo de la semilla en una base desde cero.
  Sigue abierto a propósito. Por eso `npm run seed` falla desde vacío.
- Las **imágenes por rama** del lote R59 (`01f9fac`, `b1fc2d3`, `7d4fe6b`,
  `314b5e8`, `2f3f51d`, `fc700ce`, `93ae839`, `a5bc7ef`). Cada una contiene solo
  su rebanada, sin las otras siete. **No se despliegan**: quedan en ECR como
  rastro de cada PR.
