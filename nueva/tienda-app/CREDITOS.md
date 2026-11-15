# Créditos: de dónde sale cada pieza

La Tienda no dibuja a mano lo que ya existe bien hecho. Cada necesidad tiene una sola pieza, la mejor que se encontró, y todas están reteñidas con las mismas variables (`src/index.css`) para que parezca un solo producto.

Las licencias se leyeron en el repositorio o en el registro de cada pieza el 15-nov-2026. Ninguna es de pago.

## Piezas que se ven

| Para qué | Pieza | De dónde sale | Licencia | Dónde está aquí |
|---|---|---|---|---|
| Hoja inferior que se arrastra con el dedo (detalle de una capacidad, «Ver las N», agentes, órdenes, conexiones) | Vaul, `Drawer` | https://github.com/emilkowalski/vaul (paquete npm `vaul`), envuelta por el `drawer` de shadcn/ui: https://ui.shadcn.com/r/styles/new-york-v4/drawer.json | MIT | `src/components/ui/drawer.tsx`, `src/components/Hoja.tsx` |
| Carrusel con gesto y bordes a sangre («Cuándo entra en acción», «Más apps»), y su evento `scroll` para que cada tarjeta sepa dónde está bajo el dedo (el patrón «tween» de sus ejemplos: escala, paralaje y brillo) | Embla Carousel, `embla-carousel-react` | https://github.com/davidjerleke/embla-carousel, envuelto por el `carousel` de shadcn/ui: https://ui.shadcn.com/r/styles/new-york-v4/carousel.json | MIT | `src/components/ui/carousel.tsx`, `src/hooks/useAvance.ts` |
| Cifras que ruedan al cambiar de app (franja de datos y los usos de cada tarjeta de capacidad) | NumberFlow, `@number-flow/react` | https://github.com/barvian/number-flow | MIT | `FranjaDatos` y `TarjetaCapacidad` en `src/components/Ficha.tsx` |
| El brillo que recorre cada tarjeta de capacidad según avanza bajo el dedo, y el filo que se enciende a su paso | React Bits, `GlareHover-TS-TW`, adaptado | https://reactbits.dev/r/GlareHover-TS-TW.json | MIT con Commons Clause: se puede usar dentro del producto, no revender la pieza suelta | `src/components/reactbits/GlareAvance.tsx` |
| Desenfoque progresivo bajo la barra de pestañas | React Bits, `GradualBlur-TS-TW` | https://reactbits.dev/r/GradualBlur-TS-TW.json | MIT con Commons Clause: se puede usar dentro del producto, no revender la pieza suelta | `src/components/reactbits/GradualBlur.tsx` |
| Aviso breve («Llega pronto»), que nace encima de la barra de pestañas | Sonner | https://github.com/emilkowalski/sonner, con el `sonner` de shadcn/ui como punto de partida: https://ui.shadcn.com/r/styles/new-york-v4/sonner.json | MIT | `src/components/ui/sonner.tsx` |
| Texto que se despliega («más» y «menos» en «Qué hace») | Radix UI, `Collapsible` | paquete npm `radix-ui`, envuelto por el `collapsible` de shadcn/ui: https://ui.shadcn.com/r/styles/new-york-v4/collapsible.json | MIT | `src/components/ui/collapsible.tsx` |
| Botones (el principal, volver, pestañas, flechas del carrusel) | shadcn/ui, `button` (sobre Radix `Slot` y `class-variance-authority`) | https://ui.shadcn.com/r/styles/new-york-v4/button.json | MIT | `src/components/ui/button.tsx` |
| Movimiento: el icono que viaja de la lista a la ficha (`layoutId`), los muelles al tocar, la barra que se condensa con el desplazamiento (`useScroll`) | Motion, `motion/react` | https://github.com/motiondivision/motion | MIT | `src/App.tsx`, `src/components/Ficha.tsx`, `IconoApp.tsx`, `Tuyo.tsx`, `BarraPestanas.tsx` |
| Iconos de interfaz | Lucide, `lucide-react` | https://github.com/lucide-icons/lucide | ISC | en todos los componentes |
| El botón «Obtener», que se sustituye en el mismo sitio: Obtener, la rueda mientras copia, «Copiada» con su marca y «Copiar otra vez» | Arc UI, `action-swap` (nivel gratuito) | https://uiarc.dev/r/action-swap.json | MIT (https://uiarc.dev/license, leída el 15-nov-2026: lo gratuito es MIT) | `src/components/arc/action-swap.tsx`, usado en `FichaCosa.tsx` |
| El campo grande de «Buscar», con su botón de borrar | Arc UI, `search-field` (gratuito) | https://uiarc.dev/r/search-field.json | MIT | `src/components/arc/search-field.tsx`, `Buscar.tsx` |
| El filtro por tipo de «Buscar» (Todo, Conectores, Paquetes, Skills, IAs), con la marca que viaja | Arc UI, `segmented-control` (gratuito) | https://uiarc.dev/r/segmented-control.json | MIT | `src/components/arc/segmented-control.tsx`, `Buscar.tsx` |
| Copiar al portapapeles dentro del toque, con salida de emergencia si el navegador no deja | Arc UI, `use-copy-feedback` (solo `writeClipboard`) | registro de Arc UI | MIT | `src/components/arc/use-copy-feedback.ts`, `CeldaCosa.tsx`, `FichaCosa.tsx`, `Historia.tsx` |
| El arte de la plantilla «Cielo»: un cielo de noche (vía láctea, estrellas, luna creciente y banco de nubes) pintado en la propia página (`firmamento()` en `Fondo.tsx`) e impreso con la trama de puntos; lupa al tocar. Desde el 15-nov ya no usa `dot-field` (se queda en el repositorio, sin uso) | KokonutUI, `halftone-background` | https://kokonutui.com/r/halftone-background.json | MIT (LICENSE del repositorio kokonut-labs/kokonutui) | `src/components/kokonutui/halftone-background.tsx`, `src/plantillas/Fondo.tsx` |
| El arte de «Seda»: una tela simulada que cuelga y cede al empujarla (WebGL) | KokonutUI, `drape-background` | https://kokonutui.com/r/drape-background.json | MIT | `src/components/kokonutui/drape-background.tsx`, `Fondo.tsx` |
| El arte de «Ocaso»: una trama de puntos de imprenta que imprime una imagen, con lupa bajo el dedo | KokonutUI, `halftone-background` | https://kokonutui.com/r/halftone-background.json | MIT | `src/components/kokonutui/halftone-background.tsx`, `Fondo.tsx` |
| El arte de «Grabado»: curvas de nivel a línea fina; se levanta una loma bajo el puntero | KokonutUI, `topo-background` | https://kokonutui.com/r/topo-background.json | MIT | `src/components/kokonutui/topo-background.tsx`, `Fondo.tsx` |
| Tipografías de las plantillas | Geist Mono, Instrument Serif, Bricolage Grotesque y Newsreader, servidas por Google Fonts | https://fonts.google.com | SIL Open Font License 1.1 | `index.html`, `src/plantillas/plantillas.css` |
| Tipografía | Geist (Vercel), servida por Google Fonts | https://fonts.google.com/specimen/Geist | SIL Open Font License 1.1 | `index.html`; si no carga, se ve la tipografía del sistema |

## Fontanería

| Para qué | Pieza | Licencia |
|---|---|---|
| Interfaz | React 19 (`react`, `react-dom`) | MIT |
| Estilos | Tailwind CSS 4 (`tailwindcss`, `@tailwindcss/vite`) | MIT |
| Unir clases | `clsx`, `tailwind-merge` | MIT |
| Empaquetado | Vite, `@vitejs/plugin-react`, `vite-plugin-singlefile` (todo en un solo HTML) | MIT |
| Tipos | TypeScript | Apache-2.0 |

## Lo que se cambió en las piezas traídas

Se copian como código (así funciona shadcn/ui), de modo que los cambios quedan a la vista:

- `ui/button.tsx`, `ui/carousel.tsx`, `ui/drawer.tsx`: solo las rutas de importación (`@/lib/utils`).
- `ui/carousel.tsx`: `CarouselContent` acepta `viewportClassName` para dejar ver las tarjetas que sobresalen; los textos para lectores de pantalla, en español.
- `ui/drawer.tsx`: el velo, el radio de las esquinas y el asa usan las variables de la tienda; se quitaron las clases de animación de `tw-animate-css` porque Vaul ya anima la hoja.
- `ui/sonner.tsx`: reescrito sin `next-themes`; el color lo dan las variables.
- `kokonutui/*.tsx` (los cuatro fondos): se quitaron del contenedor los colores fijos de Tailwind (`bg-white`, `text-zinc-…`, `dark:…`) y la altura mínima; la tinta sale de las variables de la plantilla (`--obra` en puntos, trama y líneas; `--obra-luz` y `--obra-sombra` en la tela). En `dot-field` y `topo-background` se quitó la máscara propia del lienzo: aquí la máscara la pone la página (`.lienzo`, que deshace el arte hacia abajo). En `drape-background` se añadió una parada: sin viento, a los 2,6 s del último toque el bucle se detiene (su medida de reposo no llegaba a cero y la tela seguía pintándose a 60 fotogramas por segundo sin que nadie la tocara; medido). Ninguna se mueve sola: la tela va sin viento (`wind={0}`), las curvas sin deriva (`speed={0}`) y sin cotas (`labels={false}`), y los puntos duermen hasta que algo los toca.
- `arc/*`: sin cambios de código. Leen sus nombres de variable (`--accent`, `--surface`, `--radius-control`…), que `src/index.css` enlaza con los de la tienda; `.campo-grande` (en `plantillas.css`) agranda el campo de búsqueda.
- `reactbits/GradualBlur.tsx`: sin cambios (se usa con franja corta, ocho capas y curva exponencial).
- `reactbits/GlareAvance.tsx`: sale de `GlareHover`. Se conservan el perfil del brillo (variante «sheen»), la geometría de la banda girada y el filo que se enciende a su paso. Se quitan el puntero y el bucle de fotogramas: la banda la mueve la posición de la tarjeta en el carrusel (variable `--a`, que escribe `useAvance` con el evento `scroll` de Embla), así que responde al dedo y en reposo no hace nada.

## Lo que se probó y no entró

- KokonutUI `smooth-tab` (https://kokonutui.com/r/smooth-tab.json, MIT): es un panel de pestañas con contenido que se desliza, no una barra de navegación inferior. La barra se compone con el `Button` de shadcn/ui, un muelle de Motion y el desenfoque de React Bits.
- Magic UI `magic-card` (https://magicui.design/r/magic-card.json, MIT): estuvo en las tarjetas de capacidad y se retiró. Solo reacciona al puntero, así que en el móvil no hacía nada.
- React Bits `TiltedCard`, `SpotlightCard` y `ReflectiveCard`: existen en el registro, pero también dependen del puntero (o de la cámara); para el móvil se eligió `GlareHover`, cuyo brillo se puede atar al desplazamiento.
- De los marcadores de operador se sondearon además los registros de ObsidianUI (obsidianui.dev), TuffUI (tuffui.com), UI Arc (uiarc.dev), Bencho, ClankerUI y beUI. Los tres primeros responden y tienen piezas de tarjeta (`card-stack`, `expandable-card`…), pero no se leyó ni su código ni su licencia, así que no entra ninguna; los otros tres no dan registro público (404 o 401).
- KokonutUI `apple-activity-card`, React Bits `CountUp`, `GlareHover` y `Magnet`, `react-useanimations`, Iconoir: su necesidad ya la cubre otra pieza de la lista (una sola por necesidad).

## Lo que es propio

- Las cuatro plantillas (`src/plantillas/plantillas.css`, `plantillas.tsx`): cada una es un juego de variables sobre `[data-plantilla]` (paleta en claro y en oscuro con `light-dark()`, tipografía, radios, densidad) y un muelle propio para los gestos. «Probar 10 s» y «Ponerla» viven en `ProveedorPlantilla`; la puesta se recuerda en `localStorage` (clave `esme-tienda-plantilla`) y el cambio es un fundido de la página entera (`document.startViewTransition`, donde existe). `scripts/contraste-plantillas.mjs` comprueba 4,5:1 en las ocho combinaciones.
- El motivo de «Ocaso» (`paisaje()` en `src/plantillas/Fondo.tsx`): una puesta de sol sobre el agua pintada en la propia página, a la medida de cada pantalla, que la trama de KokonutUI imprime. En claro se le da el negativo y lo impreso es el sol.
- Que el arte responda aunque esté detrás del contenido: `Fondo.tsx` escucha el puntero en la ventana y se lo hace llegar a la pieza. A la tela solo se la empuja (agarrarla se llevaría el dedo de la página).
- La rejilla de iconos de «Apps» (`RejillaIconos.tsx`): bajo el dedo o el puntero el icono se eleva, sale su nombre y los vecinos se apartan; al soltar, se abre. Con Motion.
- Las historias de la portada (`src/datos/historias.ts`, `Hoy.tsx`, `Historia.tsx`): nacen de su tarjeta (recorte animado desde su rectángulo) y sus cifras ruedan con NumberFlow.
- La voz (`src/datos/voz.ts`): titulares y relatos en español, escritos a partir de la descripción real de cada cosa; lo que no tiene texto propio enseña la descripción de su fuente.
- La búsqueda (`src/datos/catalogo.ts`): pide los fragmentos de `catalogo/` cuando hay algo que buscar, los incorpora a tandas, busca en una cadena por fila y pinta de treinta en treinta.
- `scripts/hoy.py`: prepara `src/datos/hoy.json` (llegadas, colecciones y plugins de Anthropic) y `tintes-catalogo.json`.

- El color de cada ficha: `scripts/tintes.py` lee hasta tres colores del icono real de cada paquete (con ImageMagick) y los guarda en `src/datos/tintes.json`. La cabecera, el botón y las tarjetas de capacidad toman esos colores; sus fórmulas están en `src/index.css` y `scripts/contraste.mjs` comprueba que todo texto pasa de 4,5:1 en cualquier matiz.
- La pieza de la app sin imagen (`IconoApp.tsx`, `.mono` en `src/index.css`): fondo profundo de un solo matiz, que sale del identificador del paquete, y la inicial tono sobre tono, grande y cortada por el borde. Igual en claro y en oscuro.
- El material de las tarjetas de capacidad (`.campo` en `src/index.css`): dos tonos del matiz principal del icono, luz interior y sombra teñida; entre tarjetas solo cambia la luminosidad.
- El color de la cabecera (`scripts/ambiente.py`): dos miniaturas del propio icono, difuminadas y con la luminosidad fijada en OKLCH sin salirse de la gama, en `src/datos/ambiente.json`.
- Los cortes de texto (`fraseCorta` en `src/lib/texto.ts`): por frases y pausas, nunca a media palabra.
- `scripts/traer.mjs`: trae piezas de los registros compatibles con shadcn cuando la CLI no se puede usar.
- `scripts/publicable.mjs`: convierte la compilación en el fragmento que se publica.
- `scripts/prueba.mjs`: el recorrido de la primera versión (lista, ficha, barra condensada, aviso, hoja, salto a otra app, volver). Está escrito para cuando la Tienda abría por una ficha y las pestañas avisaban «Llega pronto»: no se ha puesto al día con las cinco pestañas; hoy lo cubre `scripts/capturas.mjs`.
- `scripts/captura.sh`: las capturas de comprobación de la primera ficha.
- `scripts/capturas.mjs` y `scripts/capturas.json`: las capturas de la Tienda entera en tiempo real (por CDP, con un Chrome sin ventana propio). Tocan de verdad: abren una historia, copian una orden y leen el portapapeles, prueban una plantilla, escriben en el buscador. De cada toma dicen si algo se sale de lado, si queda una animación en marcha y si la consola dio un error.

## Cómo se rehace

```
python3 ../tienda/fichas.py && cp ../tienda/fichas.json src/datos/   # solo para releer los paquetes instalados
python3 scripts/tintes.py      # solo si cambia src/datos/fichas.json
python3 scripts/ambiente.py    # después de tintes.py
npm run build                  # tsc, vite y salida/ficha.html + salida/ficha.local.html
npm run contraste              # 4,5:1 en todos los matices, claro y oscuro
node scripts/contraste-plantillas.mjs   # 4,5:1 en las cuatro plantillas, claro y oscuro
python3 scripts/hoy.py         # solo si cambia salida/catalogo o destacados.json
python3 -m http.server 8765 --bind 127.0.0.1 --directory salida &   # y después:
node scripts/capturas.mjs      # las capturas de salida/capturas/tienda-*.png
```

La página acepta `?vista=hoy|apps|plantillas|buscar|tuyo`, `?app=<id>` (algo instalado), `?cosa=<id del catálogo>`, `?historia=<clave>`, `?q=`, `?tipo=` y `?col=` (en Buscar) y `?plantilla=<cielo|seda|ocaso|grabado>`. Para las capturas, además: `?ver=barra`, `?ver=hoja` y `?ver=todas` (ficha de lo instalado), `?ver=orden` (ficha del catálogo con la orden a la vista), `?ver=gesto` (rejilla con un icono elevado), `?cara=<n>` (vista de las tarjetas de plantilla) y `?prueba=<plantilla>` (arranca una prueba de 10 s).

La página busca el catálogo en `catalogo/<fichero>` junto a ella: hay que publicar `salida/catalogo/` a su lado. Sin esa carpeta todo funciona salvo la búsqueda en las 74.999, que se queda en lo destacado y lo dice.
