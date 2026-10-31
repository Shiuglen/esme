# Lienzos infinitos open source para la vista «Lienzo» de Esme

Consulta: 2026-10-31. Para qué: elegir qué tomar (dependencia o idea) para un espacio infinito con zoom fluido, piezas (nota, documento, enlace, tarea, imagen, grupo), conexiones con etiqueta y guardado en JSON Canvas.

**Convenciones.** «Verificado» = leído hoy en npm/GitHub (comandos `curl` al registro de npm y `gh api`). «Idea» = técnica conocida de la librería; el patrón es general, pero no he leído su código línea a línea, así que se indica como inferencia. Tamaño = `unpackedSize` de npm (lo que ocupa en `node_modules`), NO el peso minificado+gzip del bundle: sirve solo para comparar.

## 1. Recomendación corta

1. **Cámara propia, cero dependencias** (≈150 líneas): `{x, y, z}` + transformación CSS `translate/scale` sobre una capa de piezas HTML y un `<svg>` para las conexiones. Es lo que hacen tldraw y React Flow y encaja con piezas ricas (Markdown, tareas, imágenes) que en canvas 2D serían un infierno.
2. **JSON Canvas como formato de guardado**, con campos propios prefijados (sección 4). Cero dependencias: el validador cabe en 60 líneas.
3. **No usar tldraw** (licencia no libre, exige clave en producción). **No usar Excalidraw ni Konva** como base: son lienzos de dibujo, no de piezas HTML.
4. **Única dependencia opcional razonable:** `perfect-freehand` (MIT, 112 kB) solo si se añade dibujo a mano alzada. `@xyflow/react` (MIT) es la alternativa seria si se prefiere no escribir cámara, arrastre y conexiones, a costa de ~1,2 MB en disco y su modelo de nodos; ver trade-offs.
5. WebXR y gestos: **nada ahora**; guardar el modelo de datos independiente de la pantalla y revisar `@mediapipe/tasks-vision` (Apache-2.0) y three.js/`@react-three/xr` (MIT) cuando toque.

## 2. Candidatos de lienzo infinito

| Proyecto | Licencia (verificada) | Paquete (unpacked) | Última versión (npm) | Veredicto |
|---|---|---|---|---|
| tldraw | Licencia propia tldraw, NO OSI | 15,6 MB (`tldraw`) | 5.6.0, 2026-10-28 | Solo ideas. NO dependencia |
| Excalidraw | MIT | 46,8 MB (`@excalidraw/excalidraw`) | 0.18.1, 2026-04-20 | Solo ideas |
| React Flow / xyflow | MIT | 1,2 MB (`@xyflow/react`) | 12.12.0, 2026-09-24 | Mejor dependencia candidata si no se quiere escribir la cámara |
| Konva / react-konva | MIT | 1,9 MB + 0,1 MB | 10.9.0 (2026-10-15) / 19.3.2 | Solo si se pasa a canvas 2D |
| perfect-freehand | MIT | 112 kB | 1.2.3, 2026-02-01 | Dependencia opcional (dibujo) |
| d3-zoom | ISC | 87 kB | 3.0.0 (2024) | Idea; se puede usar suelto |
| @panzoom/panzoom | MIT | 162 kB | 4.6.2 | Alternativa a cámara propia |
| panzoom (anvaka) | MIT | 719 kB (incluye demos) | 9.4.4 | Idea de inercia |
| @use-gesture/react | MIT | 37 kB | 10.3.1, 2024-03 | Pinch/rueda/arrastre unificados; sin mantenimiento reciente |
| PixiJS | MIT | 76 MB | 8.22.0 | Excesivo salvo miles de piezas |
| rbush / flatbush | MIT / ISC | 49 kB / 59 kB | 4.0.1 / 4.7.0 | Índice espacial para culling |
| Penpot | MPL-2.0 | n/d | n/d | Solo referencia (aplicación entera, no librería) |
| Obsidian Canvas | Aplicación cerrada | n/d | n/d | Solo su formato abierto (JSON Canvas) |

Fuentes: <https://github.com/tldraw/tldraw>, <https://github.com/excalidraw/excalidraw>, <https://github.com/xyflow/xyflow>, <https://github.com/konvajs/konva>, <https://github.com/steveruizok/perfect-freehand>, <https://github.com/d3/d3-zoom>, <https://github.com/anvaka/panzoom>, <https://github.com/pmndrs/use-gesture>, <https://github.com/pixijs/pixijs>, <https://github.com/mourner/rbush>, <https://github.com/mourner/flatbush>, <https://github.com/penpot/penpot>; registro npm `https://registry.npmjs.org/<paquete>/latest` (consultado hoy).

### 2.1 tldraw (alerta de licencia: confirmada)
- **Licencia verificada** en <https://raw.githubusercontent.com/tldraw/tldraw/main/LICENSE.md> (hoy): licencia propia de tldraw, Inc. Permite desarrollo, pruebas y staging; **«Not to use the Software in Production Environments»** salvo licencia de prueba o comercial con **License Key**. Prohíbe tocar la comprobación de la clave, quitar avisos, y exige respetar su política de marca; el software lleva «technical measures» y puede enviar datos de uso a tldraw. GitHub la clasifica `NOASSERTION`; npm dice «SEE LICENSE IN LICENSE.md». No es MIT/Apache.
- **Veredicto: no usarlo ni copiar su código.** Incompatible con la regla (solo licencias compatibles) para producción sin pagar.
- **Ideas que valen (conceptos, escritos de nuevo por nosotros):**
  - Cámara como `{x, y, z}` aparte del documento; el estado de la cámara no entra en el historial de deshacer.
  - Zoom alrededor del cursor: al hacer zoom, el punto bajo el cursor no se mueve (fórmula en 3.2).
  - Separar documento persistente (piezas, conexiones) de estado de instancia (selección, cámara, herramienta).
  - Herramientas como máquina de estados (inactivo, apuntando, arrastrando, redimensionando).
  - Piezas como componentes HTML posicionados con transformaciones CSS, no pintadas en canvas (esto permite texto, enlaces e imágenes reales).
  - Cálculo de visibilidad (culling) por rectángulo de la ventana en coordenadas de página.

### 2.2 Excalidraw (MIT)
- Lienzo de dibujo en `<canvas>` 2D con aspecto de boceto; paquete de 46,8 MB en disco por fuentes y librerías de dibujo. Es un editor de pizarra, no de piezas con contenido.
- **Ideas:** enrutado de flecha enlazada que se «pega» a la forma al acercarse (binding con zona de captura); arrastrar con *snap* a guías alineadas con otras piezas; formato propio `.excalidraw` (JSON) con campos de versión (`version`, `versionNonce`) para fusionar cambios; cifrado extremo a extremo para colaboración. Todo en MIT, pero para Esme solo se toman conceptos.

### 2.3 React Flow / xyflow (MIT) — la dependencia candidata
- `@xyflow/react` 12.12.0 (2026-09-24), MIT, 1,2 MB en disco. Nodos como componentes React, aristas SVG, mini-mapa, controles, nodos agrupables (`parentId`), `NodeResizer`, snap a rejilla, `onlyRenderVisibleElements` (culling), `fitView`, viewport controlado `{x,y,zoom}` y utilidades puras (`getBezierPath`, `getSmoothStepPath`, `getStraightPath`, `getViewportForBounds`).
- **Pros:** resuelve cámara, selección múltiple, conexiones con asas, etiquetas de arista (`EdgeLabelRenderer`) y accesibilidad por teclado. Licencia limpia.
- **Contras:** una dependencia más y su modelo (nodos con `data`, tipos registrados); los nodos de JSON Canvas necesitan un traductor ida/vuelta; no hay noción de lados `top/right/bottom/left` como JSON Canvas, hay que mapear a `Handle` por posición; el estilo debe pelear con Tailwind 4.
- **Cuándo sí:** si el equipo prefiere ganar tiempo en la primera versión. **Cuándo no:** si se quiere el control total de la sensación de zoom/inercia (mi inferencia: un componente propio de 400–600 líneas cubre el alcance descrito).
- **Ideas aprovechables sin usarlo:** `getBezierPath` con curvatura proporcional a la distancia; la arista conecta con el *borde* de la pieza hacia el punto medio del lado, no con el centro; `onlyRenderVisibleElements`.

### 2.4 Konva / react-konva (MIT)
- Canvas 2D con grafo de escena, eventos por forma, capas y caché de formas. GitHub marca `NOASSERTION` pero el LICENSE leído hoy es MIT (Anton Lavrenov, desde 2014; KineticJS de Eric Rowell antes).
- **Idea:** capas separadas (fondo/rejilla, piezas, selección) para repintar solo la que cambia; `hitGraph` para detección de golpes en canvas. Útil solo si las piezas fueran formas dibujadas; con Markdown y tareas HTML no compensa.

### 2.5 perfect-freehand (MIT)
- `perfect-freehand` 1.2.3 (2026-02-01), 112 kB. Convierte puntos de puntero con presión en un contorno de polígono suave (se pinta con `Path2D` o SVG). Es la técnica de trazo de tldraw y Excalidraw.
- **Recomendación:** dependencia aceptable (pequeña, MIT, sin dependencias transitivas conocidas) **solo** si el lienzo tendrá tinta a mano alzada. Guardar el trazo como lista de puntos en un campo propio (sección 4), no en el formato oficial.

### 2.6 Cámara y gestos
- **d3-zoom (ISC):** modelo canónico `transform = {k, x, y}` y `transform.invert`; filtra eventos de rueda/táctil; dobla la pinza con dos dedos. Se puede usar suelto con una referencia a un `div`, pero hace falta D3 selection; mejor copiar la idea (la matemática está en 3.2).
- **@use-gesture/react (MIT):** `useWheel`, `usePinch`, `useDrag` con inercia (`velocity`, `direction`) y rebote; sin releases desde marzo 2024, repo con último push 2024-07. Opción si no se quiere gestionar pinza y trackpad (en macOS, `ctrlKey` con `wheel` significa pinza).
- **panzoom (anvaka, MIT):** buena inercia (velocidad de soltado + fricción) y zoom hacia el cursor; usado en proyectos grandes. Código pequeño y legible para estudiar.
- **@panzoom/panzoom (MIT):** pan/zoom de un elemento con eventos; menos adecuado a un documento con muchos objetos.
- **PixiJS (MIT) + pixi-viewport:** para miles de elementos en WebGL; 76 MB en disco, mucha complejidad. No procede para el alcance actual.
- **rbush / flatbush (MIT / ISC):** índice R-tree para encontrar piezas dentro del rectángulo visible en O(log n). Con unos cientos de piezas basta filtrar en un bucle; solo vale la pena a partir de varios miles.

## 3. Ideas concretas para el «Lienzo» de Esme

### 3.1 Arquitectura
- Capa `div` con `transform: translate3d(x px, y px, 0) scale(z)` y `transform-origin: 0 0`; cada pieza `position:absolute; left/top` en coordenadas de página. Conexiones en un `<svg>` hermano con la misma transformación. Mantener `will-change: transform` solo durante gestos y quitarlo en reposo (la regla de Esme: 0 animaciones/trabajo en reposo).
- Estado de cámara en una `ref` y escritura imperativa en el estilo durante el gesto (sin re-render de React por fotograma); solo al terminar el gesto se guarda en estado/disco. Inferencia de buenas prácticas, no medida aquí: hay que probarlo con la prueba de rendimiento de Esme antes de dar por válido.
- Texto nítido al hacer zoom: con `scale` CSS el texto se rasteriza borroso en algunos navegadores; alternativa: dividir en dos capas o cambiar `font-size` a niveles de zoom (nivel de detalle), y por debajo de ~0,3 pintar una tarjeta simplificada (solo título) en vez de Markdown completo.

### 3.2 Zoom alrededor del cursor (fórmula estándar)
Con cámara `{x, y, z}` y pantalla→página `p = (s - c) / z` (c = desplazamiento de la cámara):
```
zNuevo = clamp(z * exp(-deltaY * 0.0015), 0.1, 4)   // exponencial: igual de rápido al acercar y alejar
c' = s - (s - c) * (zNuevo / z)                      // s = posición del cursor en pantalla
```
Trackpad: `ctrlKey` + `wheel` = pinza (zoom); `wheel` sin `ctrlKey` = desplazamiento (pan). Rueda de ratón físico: `deltaMode` lineal y pasos grandes; suavizar con interpolación exponencial hacia el zoom objetivo (`z += (obj - z) * 0.25` por fotograma, solo mientras haya diferencia).

### 3.3 Arrastre con inercia
Guardar las últimas posiciones del puntero (≈100 ms), calcular velocidad al soltar y animar con `v *= 0.92` por fotograma hasta `|v| < 0.05`; cancelar al primer `pointerdown`. Es el comportamiento de panzoom (idea) y de `use-gesture` (`velocity`). Respetar `prefers-reduced-motion`: sin inercia.

### 3.4 Enrutado de conexiones
- Curva Bézier cúbica entre el punto medio del lado de salida y el de entrada, con puntos de control desplazados en la dirección normal del lado (distancia ≈ 0,25–0.5 de la separación, mínimo ~40 px). Etiqueta en el punto medio de la curva (t=0,5) con fondo de la pieza para legibilidad.
- Si el usuario no fija el lado (JSON Canvas lo deja opcional), elegir el lado más cercano según la posición relativa de los centros (|dx| > |dy| → izquierda/derecha, si no arriba/abajo).
- Punta de flecha como `<marker>` SVG; `toEnd` por defecto `arrow`, `fromEnd` por defecto `none` (así lo define la spec).

### 3.5 Culling y rendimiento
- Calcular el rectángulo visible en coordenadas de página y no montar piezas fuera de él con un margen (≈ una pantalla). Las conexiones se pintan si cualquiera de sus extremos está visible.
- Mantener los datos de las piezas en un `Map<id, pieza>` y las posiciones en estructuras separadas del contenido para que mover una pieza no re-renderice las demás (`React.memo` + selectores).
- Mini-mapa opcional: un `<canvas>` con rectángulos de colores; barato.

### 3.6 Snapping
- Guías a bordes y centros de otras piezas cercanas (umbral de ≈6 px de pantalla, es decir `6 / z` en coordenadas de página); mostrar líneas de guía mientras dura el arrastre. Con `Alt` desactivar. Rejilla opcional de 8/16 px.
- Los valores de JSON Canvas son enteros: **redondear al guardar** (`Math.round`).

### 3.7 Agrupación y orden
- JSON Canvas no tiene jerarquía explícita: un grupo «contiene» las piezas cuyo rectángulo cae dentro del suyo. Al mover el grupo, mover las piezas que contenía al empezar el arrastre. El orden del array es el z-order (último arriba); para «traer al frente» mover al final.

## 4. JSON Canvas 1.0 (resumen)

Fuente: <https://github.com/obsidianmd/jsoncanvas/blob/main/spec/1.0.md> (versión 1.0, 2024-03-11) y <https://jsoncanvas.org/>. Licencia del repositorio de la spec: MIT (verificada). Abierto y usado por Obsidian (`.canvas`). Consulta: 2026-10-31.

**Nivel superior:** objeto con dos arrays opcionales, `nodes` y `edges`. Los nodos van en orden ascendente de z-index (el primero queda debajo).

**Nodo genérico (todos los tipos):**
- `id` string, obligatorio, único.
- `type` string, obligatorio: `text` | `file` | `link` | `group`.
- `x`, `y`, `width`, `height`: enteros, obligatorios, en píxeles.
- `color`: opcional, `canvasColor`.

**Por tipo:**
- `text`: `text` (obligatorio, texto plano con sintaxis Markdown).
- `file`: `file` (obligatorio, ruta del fichero en el sistema); `subpath` opcional, siempre empieza por `#` (encabezado o bloque).
- `link`: `url` (obligatorio).
- `group`: `label` opcional; `background` opcional (ruta a imagen); `backgroundStyle` opcional: `cover` | `ratio` | `repeat`.

**Aristas (`edges`):**
- `id` obligatorio; `fromNode` y `toNode` obligatorios (ids de nodo).
- `fromSide` / `toSide` opcionales: `top` | `right` | `bottom` | `left`.
- `fromEnd` opcional: `none` | `arrow`, por defecto `none`. `toEnd` opcional: `none` | `arrow`, por defecto `arrow`.
- `color` opcional (`canvasColor`); `label` opcional (texto).

**Color (`canvasColor`):** string. Hex `"#FF0000"` o preset `"1"` rojo, `"2"` naranja, `"3"` amarillo, `"4"` verde, `"5"` cian, `"6"` púrpura. La spec deja a propósito sin definir los valores de los presets, para que la aplicación use su paleta (en Esme: tokens de la piel activa).

**Qué NO define la spec (lo que hay que decidir en Esme):** viewport/cámara, selección, versión del fichero, metadatos de autor, tipos de pieza propios (tarea, imagen como tipo, documento enriquecido), ni puntos de control de curvas. Una imagen se modela como `file` con ruta a la imagen (así lo hace Obsidian).

**Cómo añadir campos propios sin romper la spec** (inferencia razonada, la spec no lo prohíbe ni lo regula; hay que probarlo con un lector tercero real como Obsidian antes de prometer compatibilidad):
1. La spec no declara `additionalProperties: false`; los lectores deben ignorar lo que no conocen. Por tanto, añadir claves nuevas en nodos/aristas y en el objeto raíz es la vía natural. Hay que comprobar empíricamente que Obsidian las conserva o descarta: **si un editor externo reescribe el fichero puede perderlas**.
2. **Prefijo propio y un solo contenedor** para evitar choques con campos futuros de la spec: usar una única clave `"esme": { ... }` por nodo/arista (no claves sueltas), p. ej. `"esme": {"kind": "task", "done": false, "doc": "..."}`; y en la raíz `"esme": {"version": 1, "camera": {"x": 0, "y": 0, "z": 1}}`.
3. **Degradación elegante:** cada pieza debe ser legible como nodo estándar sin el campo propio. Mapa sugerido a tipos estándar: nota → `text`; documento → `file` (ruta + `subpath`); enlace → `link`; imagen → `file` (ruta a la imagen); grupo → `group`; **tarea → `text`** con `"esme": {"kind":"task", ...}` y, como respaldo legible, una línea Markdown `- [ ] título` en `text`.
4. Conservar lo desconocido: al leer, guardar el objeto completo de cada nodo y al escribir volver a emitir las claves no reconocidas intactas (ida y vuelta sin pérdida). Orden estable de claves y de nodos para que los diffs de Git sean legibles.
5. Validar al cargar (tipos, enteros, ids únicos, `fromNode/toNode` existentes) y **degradar con aviso**, no fallar: una arista con extremo huérfano se omite y se informa.
6. Ids: cadenas aleatorias de 16 hex (Obsidian usa ese estilo); estables, nunca reutilizadas.
7. Enteros: redondear coordenadas al guardar; si se necesita precisión (zoom alto) guardar la sub-posición en `esme` y no en `x/y`.

## 5. Sección breve: WebXR y control por gestos (futuro)

| Proyecto | Licencia | Paquete (unpacked) | Última versión (npm) | Nota |
|---|---|---|---|---|
| three.js (incluye WebXR) | MIT | 21 MB | 0.187.0, 2026-10-30 | Base de la mayoría de experiencias WebXR |
| @react-three/fiber | MIT | 2,4 MB | 9.8.2 | Three en React |
| @react-three/xr / @pmndrs/xr | MIT (texto del LICENSE leído en el repo; npm indica «SEE LICENSE») | 185 kB | 6.6.32, 2026-10-13 | VR/AR, manos y controladores en React/three |
| @babylonjs/core | Apache-2.0 | 73 MB | 9.33.1 | Motor completo con soporte WebXR; muy pesado |
| @iwer/devui | MIT | 6,5 MB | 2.7.0 | Emulación de dispositivos XR para desarrollar sin casco |
| @mediapipe/tasks-vision | Apache-2.0 | 44 MB (incluye WASM) | 1.2.0, 2026-10-27 | Reconocimiento de manos y gestos en el navegador |
| @mediapipe/hands (antigua) | Apache-2.0 | 24 MB | 0.4.x | Heredada; usar `tasks-vision` |
| @tensorflow-models/hand-pose-detection | Apache-2.0 | 0,9 MB (más el runtime) | 2.0.1 | Alternativa; menos activa |

Fuentes: <https://github.com/pmndrs/xr>, <https://github.com/google-ai-edge/mediapipe> (Apache-2.0, 37 k estrellas, push de hoy), <https://github.com/BabylonJS/Babylon.js>, <https://github.com/mrdoob/three.js>, <https://immersive-web.github.io/webxr/> (norma W3C del Immersive Web WG), <https://ai.google.dev/edge/mediapipe/solutions/vision/gesture_recognizer> (Gesture Recognizer).

- **Gestos con cámara:** `@mediapipe/tasks-vision` ofrece `HandLandmarker` (21 puntos por mano) y `GestureRecognizer` (gestos predefinidos como puño, palma, pinza se obtiene de la distancia pulgar–índice). Se ejecuta en local con WASM y GPU; en Electron la cámara es una decisión de permisos del usuario y el vídeo no debe salir del equipo. Mapeo natural al lienzo: pinza = agarrar y mover, dos manos separándose = zoom, palma abierta desplazándose = pan. El modelo `.task` de manos pesa unos pocos MB y se descarga aparte; el paquete es grande (44 MB en disco), por eso conviene cargarlo de forma diferida solo si el usuario activa los gestos.
- **WebXR:** la API exige contexto seguro y un dispositivo; en Electron/Chromium de escritorio depende del soporte de OpenXR del sistema y no está garantizado. Antes de comprometer trabajo, hay que probarlo con un casco real o el emulador de Immersive Web (<https://github.com/meta-quest/immersive-web-emulation-runtime>, el que alimenta `@iwer/devui`). Un «Lienzo» en XR sería otra vista 3D que lee el mismo JSON Canvas (el z-order se vuelve profundidad).
- **Decisión:** no añadir nada ahora. Mantener el modelo de cámara y de piezas desacoplado del DOM (datos puros) para poder cargar el mismo documento en una vista 3D o dirigirlo con gestos más adelante.

## 6. Trade-offs y plan sugerido

1. **Cámara propia + SVG + JSON Canvas:** control total, 0 dependencias, encaja en reglas de licencia y en el consumo en reposo; coste: escribir y probar zoom/inercia/snap/enrutado (estimación mía: del orden de 800–1.200 líneas con pruebas). Riesgo: pulir la sensación de trackpad y la nitidez del texto con `scale`.
2. **@xyflow/react:** más rápido de arrancar, mantenido (push de hoy, 12.12.0), MIT; coste: dependencia, mapeo JSON Canvas↔nodos, y límites de personalización del rendimiento en reposo.
3. **tldraw:** descartado por licencia (producción exige clave comercial o de prueba). Si algún día se quisiera, habría que contratar su licencia; no es el caso.
4. **Orden propuesto:** (a) lector/escritor/validador de JSON Canvas con pruebas de ida y vuelta (incluido «conservar lo desconocido»); (b) cámara y zoom al cursor con pruebas de la fórmula; (c) piezas HTML y culling; (d) conexiones con etiqueta; (e) snapping y agrupación; (f) opcionales: `perfect-freehand`, mini-mapa; (g) gestos/XR más adelante.
5. **Medir antes de afirmar:** rendimiento con 200/1.000/5.000 piezas, CPU en reposo (debe ser 0), y prueba de apertura del `.canvas` generado en Obsidian para confirmar que los campos `esme` no rompen nada.

## 7. Lo que NO he verificado
- Peso minificado+gzip real de cada paquete (solo `unpackedSize`).
- Que Obsidian conserve campos desconocidos al reescribir un `.canvas`.
- Detalles internos de cada librería (las «ideas» salen de conocimiento general de sus técnicas, no de lectura de su código hoy).
- Soporte de WebXR dentro de Electron en Linux/Windows/macOS.
- La licencia exacta de `@react-three/xr` en npm (el campo dice «SEE LICENSE»; el fichero LICENSE del repo `pmndrs/xr` leído hoy es MIT).
