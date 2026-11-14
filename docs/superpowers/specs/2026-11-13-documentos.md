# Documentos, hojas y diapositivas con recibo (13-nov-2026)

## La fila
«Documentos, hojas y diapositivas»: Esme no tenía nada. Cowork y ChatGPT Work crean ficheros, pero ninguno demuestra
que las cifras de la hoja están bien ni que el documento contiene lo pedido. Esme crea .docx, .xlsx y .pptx de verdad y
**cada entrega trae su recibo**: cada fórmula recalculada por Esme, cada fichero vuelto a abrir desde el disco y
contrastado con lo pedido. Sin atarse a un proveedor: lo usa cualquier IA del motor propio.

## Qué hay (`app/src/main/documentos/`)
- `formulas.ts`: evaluador propio (sin HyperFormula, que es GPL). Aritmética con la precedencia de Excel (-2^2 = 4),
  comparaciones, `&`, `%`, referencias, rangos, columnas enteras, entre hojas (con y sin comillas), SUM, AVERAGE, MIN,
  MAX, COUNT, COUNTA, IF, AND, OR, NOT, ROUND (la mitad lejos del cero, sin el ruido de la coma flotante), ABS, SUMIF,
  COUNTIF (con comodines), IFERROR, CONCAT. Detecta #DIV/0!, #REF!, #NAME?, #VALUE! y circulares. Las funciones reales
  que no calcula (VLOOKUP, SUMPRODUCT…) salen «sin comprobar», y con ellas todo lo que dependa de ellas.
- `xlsx.ts`: escribe SpreadsheetML a mano (hojas, valores, fórmulas con `_xlfn.` donde Excel lo exige, formatos de
  número, anchos, filas y columnas fijas, negritas) y guarda junto a cada fórmula el valor que Esme recalculó. Lee
  cualquier .xlsx: textos compartidos y fórmulas compartidas (desplazadas como las copia Excel).
- `hoja-recibo.ts`: recalcula el fichero escrito; falla con errores, circulares, un valor guardado que no cuadra con su
  fórmula o un valor esperado que no sale.
- `docx.ts` (librería `docx`) y `pptx.ts` (`pptxgenjs`): crear, y volver a abrir el zip para mirar secciones o
  diapositivas pedidas y su orden, títulos vacíos, diapositivas vacías, marcadores sin rellenar (`{{…}}`, `[Insertar…]`,
  lorem ipsum, TODO), imágenes incrustadas de verdad, imágenes que se salen del margen, formas fuera de la diapositiva,
  notas y texto que no cabe en su caja (heurística por tamaño de letra; la misma cuenta elige el tamaño al crear).
- `libreoffice.ts`: si `soffice` está, recalcula la hoja sin los valores guardados y la cruza celda a celda, y maqueta a
  PDF para contar páginas. Perfil propio en una carpeta temporal. Si no está, el recibo lo dice.
- `leer.ts`: texto y tablas de .docx, .xlsx, .pptx y .csv/.tsv.
- `servicio.ts`, `herramientas.ts`, `ipc.ts`.

## Cómo se usa
`window.daimon.documentos`:
- `crear({ tipo: 'docx'|'xlsx'|'pptx', spec, ruta, esperado? })` → `{ ok, ruta, bytes, recibo }`. Lo pedido sale de la
  propia especificación (títulos, imágenes, número de diapositivas, notas, `esperado` de cada celda) y se suma a `esperado`.
- `leer(ruta)` → `{ ok, lectura: { tipo, texto, tablas, hojas?, diapositivas? } }`.
- `comprobar(ruta, esperado?)` → `{ ok, recibo }` para cualquier fichero (también los de fuera).
- `libreoffice()`, `preferencias()`, `ajustar({ enTareas })`.

El recibo: `{ estado: 'verificado'|'falla'|'sin-pruebas', frase, comprobado[], fallos[], sinComprobar[], libreoffice }`.
`verificado` solo si se comprobó algo, todo pasó y no quedó nada pedido sin comprobar.

Motor propio: `crear_documento`, `crear_hoja`, `crear_presentacion` y `leer_documento`, dentro de la copia (jaula
`dentro()`, también para las imágenes) y con permiso de escritura. No van en la mochila de serie: viajan solo las del
tipo que pide la tarea (o todas si la persona las enciende). Peso medido de sus esquemas: hoja ~820 fichas, presentación
~720, documento ~1.040, todas ~2.400 (incluye `leer_documento`).

## Qué se comprueba
77 pruebas en `documentos/` (cada tipo generado de verdad en una carpeta temporal y vuelto a abrir; una hoja con un
total mal puesto; un .pptx al que le falta una diapositiva pedida; el evaluador con precedencia, rangos, entre hojas,
división por cero y circulares). Mutantes: 24, todos muertos (dos vivieron al principio y reforzaron las pruebas). Con el LibreOffice de esta máquina, una hoja con fórmulas
entre hojas, CONCAT, ROUND e IF da lo mismo que Esme, y un .docx con un salto da 2 páginas (esas dos pruebas se saltan
donde no hay LibreOffice).

## Qué falta
- Sin interfaz (otro hilo). Sin probar con una IA real rellenando las especificaciones.
- La comprobación visual por otra IA (opción apagada) no está hecha.
- El desborde es una estimación por tamaño de letra, no una maqueta; contar páginas necesita LibreOffice.
- El evaluador no cubre fechas, búsquedas (VLOOKUP, INDEX/MATCH), texto (LEFT, TEXT…) ni rangos con nombre: salen
  «sin comprobar», nunca inventados.
- Las herramientas no entran en la conversación, solo en las tareas del motor propio.
