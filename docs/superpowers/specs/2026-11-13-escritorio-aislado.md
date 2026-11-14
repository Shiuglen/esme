# El escritorio aislado: otra pantalla que maneja la IA de cualquier proveedor, con permiso y rastro (14-nov-2026)

## La fila
«Controlar el ordenador»: Esme decía «No (la Mini, aparcada)». Cowork lo tiene en prueba, Codex y Work lo hacen, Devin
2.2 trae escritorio; todos con **su** modelo y, en local, sobre **tu** sesión de verdad (tu ratón, tus ventanas, tus
cuentas abiertas). Esme da **un escritorio aislado (otra pantalla, otra carpeta de usuario, sin tus credenciales) que
maneja la IA con visión de cualquier proveedor, donde nada toca tu sesión, lo que tiene consecuencias pide permiso y
cada paso deja un rastro comprobable**, con un recibo que juzga una IA de **otra** empresa (o tesseract) y que no dice
«verificado» si nadie lo comprobó.

## Accesibilidad primero, píxeles de reserva: la decisión con datos
agent-desktop (Vercel Labs, Apache-2.0) lee el árbol de accesibilidad (AT-SPI en Linux) y actúa por referencias, con
servidor MCP. Leído en `/home/user/vercel-labs/agent-desktop`: es Rust (edición 2024, rust 1.89) con binarios por npm;
en Linux necesita el bus de AT-SPI (`at-spi-bus-launcher`, que aquí no está) y su propia guía dice «Sandboxes are not
available on Linux yet». Por eso: **los píxeles son la base** (valen con cualquier modelo con visión y se prueban
aquí), y de agent-desktop se **copia el patrón** (refs por elemento, su lista de combinaciones bloqueadas, el estado
`secure` de las contraseñas) y se **lee su JSON** (`snapshot -i --compact --include-bounds`) cuando está instalado,
con un bus de D-Bus propio del escritorio. Como la pantalla es aislada, actuar por ref es un clic de verdad en el
centro del elemento: no le quita el ratón a nadie. El árbol se prueba con una muestra fija
(`escritorio/muestras/arbol-agent-desktop.json`), no con uno vivo.

## Qué hay (`app/src/main/escritorio/`)
- `acciones.ts` (puro, zod): captura (y zona), mover, clic (botón, doble, triple, con modificadores), arrastrar,
  escribir, tecla o combinación, desplazar, esperar, abrir. Traducción desde y hacia `computer_20251124` /
  `computer_toolset_20260801` de Anthropic y `computer_use` de OpenAI (lo que no tiene equivalente seguro, como pulsar
  sin soltar, se dice); `leerAccionCualquiera` acepta los tres. Escalado captura ↔ pantalla por el centro del píxel;
  lo que cae fuera de lo que vio la IA se le dice.
- `pantalla.ts`: `Xvfb -displayfd` (pantalla libre), 1280×800, galleta MIT-MAGIC-COOKIE-1 propia, sin TCP, carpeta
  temporal con `home/` y `run/` (0700). El entorno de cada programa: la jaula (`motores/jaula.ts`) más fuera todo lo
  que apunta a tu sesión (Wayland, D-Bus, agente de SSH, llavero, XDG_RUNTIME_DIR) y los kits gráficos a X11. Ratón y
  teclado por **XTEST** y captura por **GetImage** con el paquete `x11` (4.3.3, MIT, JS puro, sin dependencias), sin
  xdotool; lo que no está en el teclado se teclea reasignando un keycode libre (`teclado.ts`). PNG a mano (`png.ts`).
  `disponible()`: en macOS y Windows dice por qué no (no se finge con tu pantalla); en Linux sin Xvfb, cómo instalarlo.
- `permiso.ts` (puro): sin declarar el escritorio, la primera acción pregunta (una vez); después, escribir en una
  contraseña (si el árbol lo sabe) o enviarla con Intro, pulsar por ref un botón que no se deshace, las teclas
  peligrosas (las de agent-desktop y shift+Supr, ctrl+Intro, ctrl+q) y abrir un programa fuera de la lista. Nunca:
  teclear una clave del llavero (o con forma de clave) ni abrir sudo, su, pkexec…
- `rastro.ts` (puro): sha256 de la captura de antes y de después, la acción, lo que tardó, encadenado. «No pasó nada»
  (misma huella tras un clic, una tecla, un texto…) se cuenta. El recibo: acciones, cuántas cambiaron algo, cuántas
  no hicieron nada, objetivos y quién los juzgó. `juez.ts`: una IA con visión de otra empresa, esquema zod de tres
  salidas (se cumple, no, no se sabe); lo que no se entiende es «no se sabe».
- `bucle.ts` + `propuesta.ts`: captura → la IA propone UNA acción en JSON → permiso → se hace → captura. Cada paso es
  una llamada con **una sola imagen** (la de ahora, reducida a 1024×640) y lo hecho en texto («·» si no cambió nada).
  Para al cumplirse, al tope, al rendirse, con la señal o sin tu sí. Con fichas, coste y tiempo.
- `servicio.ts` + `ipc.ts`: un escritorio por tarea o por ventana, abierto al usarlo y cerrado a los 10 minutos sin
  uso (guardando su rastro); capturas por su huella en `userData/escritorio/capturas` (7 días).
- `herramienta.ts`: `usar_escritorio` para el motor propio, por `herramientasExtra`. **214 fichas** su esquema; solo
  viaja si la tarea lo pide (`pideEscritorio`) o la persona lo enciende.

## Cómo se usa (`window.daimon.escritorio`)
`disponible()`, `abrir({ programa?, args?, confirmado? })` → `{ id, ancho, alto }`, `captura(id)` (PNG en base64 y su
sha256), `accion(id, a, { confirmado })` (coordenadas de la pantalla; sin `confirmado`, lo que tiene consecuencias
vuelve «te necesita»), `usar({ objetivo, texto?, id?, maxPasos?, modelo?, programa?, permitir? })`, `rastro(id)`,
`cerrar(id)`, `onPaso(fn)` (cada paso con su captura, para pintarlo en vivo), `preferencias()` / `ajustar()`
(`enTareas`, `programas` que se abren sin preguntar).

## Medido en esta máquina
Abrir el escritorio: 46 ms. Captura entera 14 ms (15 KB); reducida para la IA 27 ms (10 KB, unas 870 fichas de
imagen frente a 1.365 a tamaño entero). Un clic: 1 ms. Xvfb en reposo: 19 MB y 0 ticks de CPU en 3 s. Sin nada
abierto, no hay ningún proceso.

## Qué se comprueba
84 pruebas en 11 ficheros (acciones y traducciones, escalado, teclas, permisos, rastro y recibo con una pantalla
falsa, juez, árbol de muestra, PNG, teclado, bucle con un modelo falso de `ai/test`, servicio, herramienta) y 62
mutantes que caen. La prueba real (se salta sola sin Xvfb): abre su Xvfb, lanza `sh` (comprueba que no ve
`*_API_KEY` ni `WAYLAND_DISPLAY` y que su HOME es el temporal) y `xterm`, teclea en él, pulsa una ventana hecha con
`x11` (fuera no cambia la huella; dentro, sí), arrastra, desplaza, teclea `ñ€` reasignando un keycode, y corre el
bucle entero con la IA viendo 1024×640.

## Qué falta
- Sin probar con una IA de verdad ni con un juez de verdad (solo modelos falsos).
- El árbol vivo (agent-desktop + AT-SPI con el bus propio) no se pudo probar aquí; solo la muestra fija.
- No es una máquina virtual: los programas corren con tu usuario y ven tu disco (por eso abrir y lo que no se deshace
  piden permiso). Sin gestor de ventanas: el foco sigue al puntero.
- macOS y Windows: no hay escritorio aislado todavía (se dice). Las herramientas nativas de ordenador de Anthropic y
  OpenAI no se usan aún como herramienta: su formato se acepta en el JSON.
- Si Esme muere de golpe, un Xvfb abierto queda huérfano hasta reiniciar (al salir normal se cierra).
