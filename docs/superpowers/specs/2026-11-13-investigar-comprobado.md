# Investigar comprobado (13-nov-2026)

**La fila:** «Investigación a fondo con fuentes». Claude Research, ChatGPT Deep research y Devin Search citan enlaces; ninguno mira si lo citado está en la página. Esme sí: **cada afirmación del informe lleva una cita literal que se buscó, letra a letra, en el texto descargado de su fuente**, y el informe guardado se puede volver a comprobar meses después.

## Cómo funciona (`app/src/main/investigar/`)
1. **Plan:** la IA parte la pregunta en sub-preguntas (2 a 5 según el esfuerzo).
2. **Fuentes:** busca por cada una, elige con variedad de sitios y preferencia por las primarias (`fuentes.ts`) y las lee con `leerFuente` (`leer.ts`): más texto que `leer_web`, nunca una dirección de tu ordenador o de tu red, y cada salto de una redirección se mira antes de pedirlo.
3. **Afirmaciones:** la IA devuelve `{ afirmacion, cita_literal, url }`.
4. **La comprobación mecánica** (`citas.ts`, pura): la cita, normalizada (NFKC, comillas y guiones tipográficos, espacios), tiene que aparecer en el texto de esa URL. Vale partirla por «…» si los trozos van en orden y a menos de 600 caracteres. No vale una cita de menos de 20 caracteres ni coser el principio con el final de una página. Lo que no aparece se descarta y se cuenta.
5. **Contraste** (A fondo y Máximo): una IA de otro proveedor dice si la afirmación se sigue de la cita (apoya, contradice, no basta). Si solo hay un proveedor, se salta y se dice.
6. **El informe** (`informe.ts`): Markdown solo con lo comprobado y citas numeradas; al final se comprueba que cada [n] apunta a una afirmación comprobada y las frases sin cita se marcan «sin fuente».
7. **El recibo** (`recibo.ts`): `verificado` solo si todas las citas del informe resuelven, pasó al menos el 60 % de lo que dio la IA y no más del 20 % de las frases van sin fuente. Con una cita rota, `falla`. Lleva las cifras, las fichas, el coste y el tiempo.
8. **Guardado y recomprobar** (`guardado.ts`): `informe.md` y `fuentes.json` (URL, fecha, sha256 del texto leído y las citas) en `<datos>/investigaciones/<id>/` o en la carpeta pedida. `recomprobar(id)` vuelve a descargar y dice qué citas siguen, cuáles cambiaron y qué enlaces murieron.

| Esfuerzo | Fuentes | Vueltas | Contraste con otro proveedor |
|---|---|---|---|
| Rápido | 3 | 1 | no |
| Normal | 6 | 1 | no |
| A fondo | 12 | 2 | sí |
| Máximo | 25 | 3 | sí |

## Cómo se usa
- `window.daimon.investigar`: `empezar({ pregunta, esfuerzo?, carpeta? })`, `estado(id)`, `lista()`, `parar(id)`, `recomprobar(id)`, `preferencias()`, `ajustar({ enConversacion?, enTareas? })`, `onProgreso(fn)`, `onFin(fn)`. Tipos en `investigar/tipos.ts` (`ApiInvestigar`).
- La herramienta `investigar` viaja en la conversación solo si la encendiste o tu mensaje pide investigar, y en las tareas solo si la encendiste: de serie no pesa nada.

## Qué se comprobó
10 ficheros de prueba y 76 pruebas con una web y una IA falsas: las citas inventadas se caen; las literales, con comillas tipográficas o partidas, pasan; el recibo en cada caso; recomprobar con una página cambiada y otra muerta; el esfuerzo; el contraste que no se hace con el mismo proveedor; la jaula de red con sus redirecciones. Mutantes en la normalización, la comprobación y la regla de red.

## Qué falta
- Sin probar con una búsqueda real ni con una IA real: desde la nube no hay claves ni webs. Lo primero que hay que hacer en el PC de operador es una investigación de verdad.
- La jaula de red mira el nombre escrito, no resuelve DNS: un dominio público que apunte a una IP privada pasaría.
- PDF y páginas que solo pintan con JavaScript no se leen.
- La interfaz (la pinta otro hilo).
