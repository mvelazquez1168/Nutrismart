# Ilustraciones de los grupos de alimentos

## De dónde salen

**Fluent Emoji**, de Microsoft — <https://github.com/microsoft/fluentui-emoji>

Estilo **Flat**: ilustración plana a color, que es lo que pedía el encargo. Se
descargaron los SVG de ese repositorio tal cual, **sin modificarlos**.

## Licencia

**MIT License** · Copyright (c) Microsoft Corporation

> Permission is hereby granted, free of charge, to any person obtaining a copy of
> this software and associated documentation files (the "Software"), to deal in the
> Software without restriction, including without limitation the rights to use,
> copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the
> Software […] subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.

Texto completo: <https://github.com/microsoft/fluentui-emoji/blob/main/LICENSE>

**Apta para uso comercial.** La única condición es conservar el aviso de copyright,
que es lo que hace este archivo.

## Por qué Fluent Emoji y no otro conjunto

- **Noto Emoji** (Google) está bajo **SIL OFL 1.1**. Es libre, pero la OFL está
  pensada para tipografías y arrastra condiciones que no encajan con SVG sueltos
  dentro de una aplicación —en particular, que las obras derivadas no se pueden
  publicar bajo otra licencia—. MIT no tiene esa fricción.
- **Las ilustraciones de la lámina de ejemplo NO se usaron**: no se conoce su
  licencia, y una ilustración de origen dudoso dentro de un producto que se vende
  es un problema que aparece tarde y caro.

## Qué archivo usa cada grupo

Los grupos son los del método **ADA** que se prescribe en la calculadora
(`lib/calculadoraNutricion.ts`), no los de la tabla `grupo_intercambio`. Ver la
nota de `GRUPOS.ts` sobre por qué.

| Grupo prescrito | Archivo | Emoji de origen |
|---|---|---|
| Leche descremada | `leche.svg` | Glass of milk |
| Leche semidescremada | `leche.svg` | Glass of milk |
| Leche entera | `leche.svg` | Glass of milk |
| Vegetales | `vegetales.svg` | Broccoli |
| Frutas | `frutas.svg` | Red apple |
| Azúcares | `azucares.svg` | Candy |
| Cereales | `cereales.svg` | Bread |
| Carnes magras | `carne-magra.svg` | Poultry leg |
| Carnes semimagras | `carne-semimagra.svg` | Cut of meat |
| Carnes alta grasa | `carne-alta-grasa.svg` | Bacon |
| Grasas | `grasas.svg` | Avocado |
| *(cualquier otro)* | `generico.svg` | Fork and knife with plate |

**Las tres leches comparten dibujo a propósito.** Son el mismo alimento con
distinta grasa: dibujar tres vasos distintos sugeriría que son tres cosas, y el
título de la tarjeta ya dice cuál es.

**`generico.svg` existe para que nunca falte una imagen.** Si mañana se ofrece otro
método de dieta con grupos distintos, la tarjeta sale con el dibujo genérico en vez
de con un hueco.

## Cómo se sirven

Desde esta misma carpeta (`public/grupos/`), es decir, **desde el propio origen de
la aplicación**. Ninguna petición sale a un servidor ajeno: ni a GitHub, ni a un
CDN, ni a la API de ningún proveedor de emoji. Comprobado en
`verificar:plan-visual`, que intercepta todas las peticiones del navegador.

Se cargan con `loading="lazy"`, y cada tarjeta lleva su texto alternativo.
