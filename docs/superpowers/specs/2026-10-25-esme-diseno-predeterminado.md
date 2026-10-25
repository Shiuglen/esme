# Noctiluca: el diseño predeterminado de Esme (propuesta, 2026-10-25)

> **Estado:** propuesta para el creador. **No toca la interfaz de producción.** El prototipo vive en el laboratorio:
> `http://localhost:5173/laboratorio.html?pieza=noctiluca` (`&tema=dia`, `&piel=arroz`, `&piel=ambar`, `&reposo=1`).
> Código: `app/src/renderer/laboratorio/noctiluca/` (tokens, membrete y pieza, con sus pruebas). Capturas: `docs/resultados/2026-10-25-noctiluca/`.
> **Sustituiría a** la piel de casa actual (`PIEL_BASE` en `tinta/piel.ts`), y es compatible con ella: habla los mismos roles.

## 0. En una frase
**Esme no es un panel de control con un fondo bonito: es una página que se lee, donde la luz solo está donde la mente
vive, la letra dice cuánto se sabe y la cabecera es tu propia mente.** Es «Tinta y Luz» (aprobada el 11-oct) en su segunda
tirada: lo que aquella spec decidía en materiales, aquí se vuelve un sistema de tokens que cualquier piel de la Tienda
puede reescribir sin romper nada.

## 1. El diagnóstico (con honestidad)
La portada de hoy (aurora verde que ondula, cristal, píldoras y un dock abajo) está bien hecha, pero es **la estética por
defecto de las apps de IA de 2025-26**: Linear, Raycast, el vidrio líquido de Apple y cien plantillas de shadcn. Nadie la
confundiría con algo feo, y nadie diría tampoco «esto solo puede ser Esme». Tiene además dos problemas que chocan con
reglas del creador:
- **El fondo se mueve aunque no pase nada**, y la regla del 12-oct es que en reposo Esme no hace trabajo. Un fondo vivo
  sin motivo es consumo y es ruido: cuando algo trabaja de verdad, ya no se distingue.
- **Toda la letra dice lo mismo.** Una respuesta de Esme pinta igual lo que recordó de tu mente, lo que leyó en la web y lo
  que se inventa. Es el defecto de todos los chats del mundo, y Esme tiene los datos para no tenerlo.

La propia spec de «Tinta y Luz» ya lo avisó: *«el cristal con malla de gradiente es una tendencia, no una identidad»*.

## 2. Las leyes de Noctiluca
Cada ley está en el prototipo y se puede comprobar.

1. **La luz solo donde la mente vive.** El fondo es papel quieto (tinta de noche, algodón de día) con una fibra estática.
   Lo único emisivo es lo vivo: el filo de luz que recorre la hoja de un agente que trabaja, la gota del cursor y la luz de
   lo que se acaba de recordar. **Medido:** con `?reposo=1` (nadie trabaja), `document.getAnimations()` está vacío: cero
   animaciones. Con un agente trabajando hay tres, las tres en lo que trabaja.
2. **La letra dice cuánto se sabe** (la idea más nueva, y la que nadie tiene). En una respuesta de Esme:
   - **tinta**: lo verificado (está en tu mente o lo comprobó una herramienta);
   - **luz**: lo que recordó ahora mismo, con un halo;
   - **sello**: lo que aprobaste tú, con una aguada bermellón y tu sello en miniatura;
   - **grafito**: lo que supone, en cursiva con un subrayado de puntos;
   - **trazo**: lo leído fuera (la web), con un subrayado discontinuo.

   Al pasar el ratón, cada trozo dice de dónde viene. El grafito sigue cumpliendo AA: más tenue no es ilegible.
3. **Lo que pasa se lee en frases, con su marea.** Lo que trabaja ahora no es una tabla de estados: es «Leyó 3 ficheros del
   reloj · 2,1 s». Bajo cada frase, una marea fina cuyo ancho es el tiempo que tomó dentro del turno, la misma idea que la
   cascada del Desglose (25-oct), en miniatura. La frase en curso llega húmeda (en luz) y se seca: **la tinta se asienta en
   `--n-secado` ms, una sola vez**.
4. **Tu mente es el membrete.** La cabecera dibuja, una vez y estática, los puntos reales de tu atlas: tinta fresca lo de
   estos días y vieja lo de hace meses (la escala logarítmica de la Mente), y en luz el tema en el que piensa ahora,
   rotulado. Nadie puede copiarlo sin copiar tu mente, y **no hay dos Esmes iguales**, que es lo que pedía «Tinta y Luz».
5. **Una página, no un panel.** Tres columnas de libro:
   - **el lomo**: la navegación como el índice en versalitas, con un punto de luz donde algo vive;
   - **la carta**: conversar es leer, con una medida de 68 caracteres y la voz de Esme en serif;
   - **la orilla**: lo que trabaja ahora y lo que espera tu permiso.

   En móvil el lomo pasa a ser una fila y la orilla va debajo, sin desbordar (medido a 375 px).

## 3. El sistema de tokens: cuatro capas, todo datos
Una piel no es CSS ni código: es un documento con unas pocas **semillas**. De ellas sale todo, en este orden:

| Capa | Qué es | Quién la decide | Ejemplo |
|---|---|---|---|
| **Semillas** | 4 números de color en OKLCH (`tono`, `croma`, `papelTono`, `papelCroma`) y 6 de carácter | la piel (la persona, la Tienda o Esme) | `tono: 178, croma: 0.13` |
| **Referencia** | rampas de 12 pasos de luz percibida (neutra, teñida por el papel; y de acento, con el croma en campana) | `rampa()`, determinista | `n[0]…n[11]` |
| **Sistema** | los roles que ya usa toda la app y los roles nuevos del saber y del carácter | `vestir()`, con corrección de contraste | `--texto`, `--saber-grafito` |
| **Pieza** | lo de cada componente (`--hoja`, el radio, la píldora) | el componente, a partir del sistema | `--forma-pildora` |

- **Compatibilidad total**: `vestir()` emite los roles de hoy (`--fondo`, `--superficie-1..3`, `--texto`, `--texto-2`,
  `--texto-3`, `--acento`, `--sobre-acento`, `--luz`, `--sello`, `--peligro`, `--forma-r1..4`…). Por eso el sello, el ser y
  cualquier pieza de `ui/` ya visten Noctiluca sin tocarlos (en el prototipo, el `Sello` y el `SerCasa` son los de casa).
- **Los roles del saber** son nuevos y semánticos: `--saber-tinta`, `--saber-grafito`, `--saber-sello` y `--saber-luz`. Un
  componente nunca dice «gris»: dice «esto se supone».
- **Los roles del carácter**: `--n-titulos`, `--n-lectura`, `--n-interfaz` (las tres voces), `--n-ancho` (eje `wdth`),
  `--n-suavidad` (eje `SOFT`), `--n-secado` (ms) y `--n-fibra` (el grano del papel).
- **Los tonos con significado no cambian de piel en piel**: el sello es bermellón (32°), la atención ámbar, el peligro
  rojo y el éxito verde en todas. Una piel cambia el carácter de Esme, nunca lo que sus colores significan (hay prueba).

### El examen de contraste no se puede saltar
Cada color de texto sale de `legible()`: se mueve solo la luz L, en pasos de 0,005, hasta que se lee sobre todos sus
fondos. El tono y el croma se quedan, y se para en cuanto se lee (el cambio mínimo). Después `revisar()` pasa 13 pares:
texto a 7:1 (AAA), secundario, grafito y estados a 4,5:1 y lo gráfico (luz y sello) a 3:1. **Las tres pieles de muestra
pasan en los dos temas, y una semilla mala a propósito también** (se corrige sola). Una piel de la Tienda que no pase no
se instala.

### Compatible con el estándar
El formato de las semillas se puede exportar e importar como **Design Tokens 2025.10** (DTCG, primera versión estable,
28-oct-2025, con OKLCH y temas). Figma ya importa y exporta variables en ese formato: una piel hecha en Figma podría
entrar en la Tienda tal cual, y una de Esme salir a Figma.

## 4. Tipografía: tres voces y ejes que significan
| Voz | Letra | Para qué | Eje que manda |
|---|---|---|---|
| **Títulos y cifras** | Fraunces (variable: `opsz`, `wght`, `SOFT`, `WONK`) | el saludo, las cifras tabulares | `SOFT` = `--n-suavidad`: **la tinta que siente** (blanda en calma, firme cuando trabaja) |
| **La voz de Esme** | Newsreader (`opsz`) | las respuestas: se leen como una carta | `opsz` 18: hecha para leer en largo |
| **La máquina** | Instrument Sans (`wdth`) | etiquetas, botones, frases del trabajo | `wdth` = `--n-ancho`: **la densidad también se lee en la letra**, no solo en el espacio |
| **Código y hechos** | JetBrains Mono | rutas, órdenes, la piel Ámbar entera | — |

- Las versalitas reales (`font-variant-caps: all-small-caps`) hacen de rótulo: «lo que trabaja ahora», el lomo.
- Las cifras van en Fraunces tabular (`tabular-nums lining-nums`): «6.591 recuerdos» y «0,00 €» se leen como un balance.
- Las cuatro familias ya están instaladas (`@fontsource-variable`); se cargan con todos sus ejes solo si la piel las pide.

## 5. Color
- **OKLCH primero**, porque su luz se percibe igual en todos los tonos: una rampa en azul y otra en ámbar tienen el mismo
  contraste en el mismo paso, y por eso una IA puede proponer una piel moviendo un solo número sin romper la lectura.
- **Mapeo de gama honesto**: lo que no cabe en sRGB baja de croma y conserva la luz y el tono (probado: error de L
  < 0,01 y de tono < 3° en cromas imposibles), en vez de recortar canales y cambiar de color.
- **Noctiluca**: noche de tinta azul honda (papel 255°) con luz de *Noctiluca scintillans* (178°); el día es papel de
  algodón frío con la misma luz, más profunda. Electron 44 tiene `oklch()`, `color-mix()` y el color relativo
  (`oklch(from …)`), así que en producción las mezclas pueden vivir en CSS y no solo precalculadas.

## 6. Movimiento
- **Por causa, nunca por adorno.** Hay cuatro movimientos y ninguno ocurre en reposo:
  1. el **secado**: la tinta nueva llega en luz, algo borrosa, y se asienta en `--n-secado` ms;
  2. el **filo de luz**: un gradiente cónico que recorre el borde de la hoja de lo que trabaja (`@property --n-giro`; solo
     compone, no recalcula el layout);
  3. la **gota**: el punto que respira junto a lo vivo y el cursor del tintero;
  4. el **sello**: se estampa al aprobar, el mismo `Sello` de casa.
- `prefers-reduced-motion` lo apaga todo. El carácter (`tinta/caracter.ts`: preciso, pesado, magnético, elástico,
  lanzado) sigue mandando sobre los muelles. Cambiar de piel usa **View Transitions** del navegador: es un fundido sin
  código de animación propio.

## 7. Componentes clave
- **Lomo**: índice en versalitas con una regla de tinta en lo activo y un punto de luz donde algo vive. Al pie, el balance
  (recuerdos y gasto del día).
- **Membrete**: la mente como cabecera (`membrete.ts`, puro: muestreo estable de hasta 1.400 puntos y escala única sin
  deformar). Se dibuja una vez.
- **Carta**: margen con «tú» y el ser de la casa, y la voz de Esme marcada con el saber (`.s-tinta`, `.s-luz`, `.s-tuyo`,
  `.s-grafito`, `.s-web`), con su leyenda debajo.
- **Tintero**: la caja donde se escribe. El cursor es una gota de luz y debajo, en grafito, lo que Esme recordará («tu regla
  del 12-oct»): la memoria se ve antes de enviar.
- **Hoja**: la superficie (papel sobre papel, borde de 1 px, sin desenfoque). Si está viva, lleva el filo de luz.
- **Frase con marea**: una línea del trabajo con su tiempo.
- **Sello**: la aprobación.
- **Píldora y cantos**: salen de `--forma-pildora` y `--forma-r*`, así Ámbar puede tener cantos vivos en todo.

## 8. La Tienda de pieles: sin fin y sin riesgo
- **Una piel son ~10 números y 3 nombres de letra.** En el prototipo, Noctiluca, Papel de arroz (cálida, editorial,
  bermellón) y Ámbar (terminal de fósforo, todo en monoespaciada, cantos vivos, secado de 250 ms) usan **los mismos
  componentes**; cambia solo el documento.
- **«Pídesela a Esme» se vuelve fácil y seguro**: la IA ya no tiene que inventar 40 colores que luego fallan el contraste
  (lo que pasó con P2). Propone semillas, y `vestir()` garantiza que se lea. Es mucho más difícil de romper y mucho más
  barato en tokens.
- **Validación**: el esquema (`validarPiel`) más el examen de contraste. Las pieles de la Tienda llegarían **juzgadas y
  firmadas** como las skills (el juez Ed25519 del 20-oct): la firma cubre el documento exacto.
- **Capas abiertas a la comunidad**, de lo seguro a lo profundo:
  - semillas de color y carácter;
  - letras de la lista de casa;
  - fondo (de la lista segura de Paper Shaders: `PaperTexture`, `GrainGradient`, `Dithering`, `HalftoneDots`…, nunca
    animado en reposo);
  - la forma de la mente;
  - la composición (lomo, riel o muelle).
- **Ingreso**: pieles gratis y de pago; Esme se queda una parte (ya decidido en la spec de pieles).

## 9. Cómo encaja con lo que hay, y el plan (si el creador dice sí)
- **N1, el motor**: `tokens.ts` pasa a `tinta/` como Piel v2 (`semilla`, `letra.lectura`, `ancho`, `suavidad`, `secado`).
  `vestir()` sustituye a `derivarPaleta()` (mismos roles, más los del saber). `validarPiel` acepta v1 y v2: **ninguna piel
  instalada se rompe**.
- **N2, la superficie**: `Hoja` sustituye al vidrio y el fondo deja de animarse en reposo (medido antes y después con
  `scripts/medir_reposo.py`).
- **N3, la carta y el saber**: es la pieza difícil y la más valiosa. Para marcar el saber hace falta saber de dónde sale
  cada frase:
  - lo **recordado** viene de los ids que la mente devolvió y el motor citó (ya existen);
  - lo **leído fuera**, de los resultados de las herramientas de la web;
  - lo **aprobado**, del sello;
  - y lo **supuesto**, de todo lo que no tiene fuente.

  El primer paso no necesita a ningún modelo: atribuir por similitud cada frase con los recuerdos citados, con la Lente
  local. Se mide con el mismo tipo de examen que la memoria; si no acierta, no se enseña.
- **N4, el lomo y la orilla**: la navegación como piel (ya lo es: `shell/Leyenda.tsx` y `marcos.ts`), con el lomo como
  cuarto modo.
- **N5, la Tienda de pieles** con DTCG y el juez.

## 10. Lo que Noctiluca no hace
Nada de fondos que se mueven sin motivo, desenfoques de cristal, degradados arcoíris ni brillos de decoración. No se copia
Linear ni nadie: se toma la idea (la contención) y se hace con lo que solo Esme tiene, la mente del usuario.

## 11. Decisiones que son del creador
1. ¿Noctiluca como piel de casa? (las de hoy quedan como pieles a elegir).
2. ¿El lomo sustituye al muelle de abajo, o es una opción más?
3. ¿La voz de Esme en serif (Newsreader)? Es lo que hace que se lea como una carta, y también lo más distinto.
4. ¿Seguimos con N3 (el saber en la letra), que es lo más nuevo y lo más difícil?

## 12. Verificado
- `tokens.test.ts` (15 pruebas):
  - conversión OKLCH contra puntos conocidos y su inversa;
  - rampas monótonas;
  - AA de las 3 pieles × 2 temas y de una semilla mala;
  - `legible` mínima;
  - `revisar` caza pares rotos;
  - el sello es bermellón en todas.
- Mutantes en `tokens.ts`: mueren 6 de 9. Los 3 que sobreviven, y por qué:
  - la finura del paso de `legible`: no cambia si el resultado se lee;
  - los umbrales de texto (7:1) y de grafito dentro de `vestir`: son equivalentes por construcción, porque las rampas fijan
    la luz del fondo y el punto de partida ya cumple con cualquier semilla. `revisar()` los vigila igual.
- `membrete.test.ts` (5): cabe sin deformar (también una mente más alta que ancha), es determinista, la edad va de 0 a 1 y
  una mente en blanco no se rompe. Mueren los 3 mutantes.
- En un Chrome sin interfaz propio (CDP, puerto 9444), con capturas de noche, día, Papel de arroz y Ámbar en escritorio,
  y Noctiluca y Ámbar a 375 px:
  - 0 animaciones en reposo;
  - el secado acaba (700 ms en Noctiluca, 250 en Ámbar);
  - las cuatro familias cargan;
  - sin desborde horizontal.

## Fuentes
- Design Tokens Community Group, primera versión estable 2025.10: https://www.designtokens.org/tr/2025.10/ y
  https://www.w3.org/community/design-tokens/2025/10/28/design-tokens-specification-reaches-first-stable-version/
- Paper Shaders (los shaders del fondo, ya instalados): https://shaders.paper.design/grain-gradient
- OKLab/OKLCH, Björn Ottosson: https://bottosson.github.io/posts/oklab/
- Color relativo en CSS (`oklch(from …)`): https://blog.openreplay.com/css-relative-color-syntax/
- Lo ya absorbido: `docs/superpowers/specs/2026-10-12-tinta-y-luz.md`, `2026-10-17-pieles.md`,
  `docs/investigacion/fyp-2026-10-12-biblioteca.md` (lo impreso vence a lo brillante; la cascada de Rex/Charm y
  @sergiorocaa; los registros que se leen como frases).
