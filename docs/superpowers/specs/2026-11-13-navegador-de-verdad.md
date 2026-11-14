# El navegador de verdad: por referencias, aislado, con permiso y con rastro (13-nov-2026)

## La fila
«Navegador que la IA usa»: Esme tenía una ventana oculta básica (leer, clic por texto, escribir). Claude en Chrome, el
navegador de ChatGPT, Devin en su máquina y Browser Use en la nube van mucho más lejos, pero cada uno con su modelo, en
tu navegador o en su nube, y sin una prueba de lo que hizo. Esme da **un navegador que maneja la IA de cualquier
proveedor por referencias estables, aislado de tus sesiones, que pide permiso antes de lo que tiene consecuencias y
que deja un rastro comprobable de cada paso**, con un recibo que no dice «verificado» si nadie comprobó el objetivo.

## Qué hay (`app/src/main/navegador/`)
- `guiones.ts`: el guion de la foto corre en un **mundo aislado** (la página no lo ve) y lee de una vez el árbol tipo
  accesibilidad: rol, nombre (aria-labelledby, aria-label, label, placeholder…), valor (el de una contraseña, nunca),
  estados (desactivado, marcado, abierto, con foco, fuera de vista…), tipo, autocomplete y formulario. Una llamada al
  navegador por foto, y a cada elemento un número vivo (la lección de jev-ultrafast). También los guiones de apuntar
  (centro, ¿lo tapa algo?, ¿llegó el clic?), enfocar, leer el valor, elegir y desplazar.
- `foto.ts` (puro): del árbol al texto compacto con `e1`, `e2`… La página de muestra (tres formularios, 13 controles)
  ocupa 667 caracteres, unas 190 fichas. Las referencias son **estables**: el mismo nodo vivo conserva la suya; si la
  página lo rehace (React), la recupera por su firma; una referencia nunca pasa a otra cosa. Texto lejos de la vista y
  elementos de más se callan y se dice.
- `permisos.ts` (puro, con mutantes): **te necesita** pulsar lo que compra, paga, envía, borra, publica, confirma…;
  enviar (con el botón o con Intro) un formulario con contraseña o con pago; escribir en una contraseña o en una
  tarjeta; descargar. **Nunca**, ni con permiso: teclear una clave del llavero o algo con forma de clave.
- `acciones.ts` (puro): validar, la línea del rastro (lo tecleado en un campo sensible no se apunta), teclas para
  Electron, cuándo se para una tanda y el nombre seguro de una descarga.
- `rastro.ts` (puro): cada paso con su línea, su URL y el sha256 de la captura de antes y de después, **encadenado**
  (cada paso lleva la huella del anterior: quitar o retocar uno se nota). `comprobarObjetivo` mira a máquina
  `{ contiene | url | elemento }`. El recibo: N acciones, M comprobadas, objetivos que pasaron (cada uno por su última
  comprobación), llamadas al decisor, al modelo grande y al navegador, y la cadena.
- `sesion.ts`: las acciones por referencia (clic, escribir/rellenar, elegir, marcar, encima, tecla, desplazar,
  esperar texto/elemento/URL/carga con plazo, atrás/adelante, pestañas, descargar), una o varias por llamada. Cada una
  se **comprueba leyendo la página** (el valor escrito, el marcado, que el clic llegó al elemento); antes de tocar se
  mira que el elemento siga siendo el de la foto y que nada lo tape. La tanda se para si la página cambió de dirección o
  de pestaña y lo que sigue usa una referencia.
- `decisor.ts`: **pocas llamadas, a la manera de jev-ultrafast** (MIT): tabla numerada, un `Decisor` elige operación y
  fila, el modelo grande solo escribe los textos (una llamada por tanda) o decide si el decisor duda (`seguro` < 0,6).
  El de serie es el más barato con sitio (los ligeros por nombre, como la escalera, y entre ellos el de menos precio);
  la interfaz deja la costura para un decisor local con probabilidades de verdad.
- `pestana-electron.ts`: fino. Ventanas ocultas en la partición de su sesión, clics y teclas de confianza
  (`sendInputEvent`), texto con `insertText`, ventanas nuevas de la página como pestañas nuestras, permisos web
  denegados y descargas canceladas salvo la armada. Cada tarea, partición en memoria (`esme-nav-<id>`): sin tus cookies.
- `herramientas.ts`, `ipc.ts`: las herramientas y `window.daimon.navegador`. La ventana vieja (`navegador.ts`,
  `navegar`, `clic_en_la_pagina`, `escribir_en_la_pagina`, la puerta de la mente) sigue igual.

## Cómo se usa
`window.daimon.navegador` (sesión `ventana` si no se nombra otra):
- `abrir({ url, nueva? })`, `foto({ todo?, captura? })` → `{ ok, texto, url, titulo, pestana, captura? }`.
- `actuar({ acciones: [{ op: 'escribir', ref: 'e3', texto: 'ana@…' }, { op: 'clic', ref: 'e6' }], confirmado? })` →
  hechas, `parada`, `teNecesita` y la foto nueva. Sin `confirmado`, lo que tiene consecuencias no se hace.
- `comprobar({ objetivo })`, `recibo()`, `rastro()`, `sesiones()`, `cerrar()`.
- `preferencias()` / `ajustar({ enConversacion, enTareas, usarMiSesion })`. De serie, todo apagado: las herramientas
  solo viajan si el mensaje o la tarea navegan, y la IA nunca usa tu sesión guardada salvo que la enciendas.

Para la IA: `navegador_abrir`, `navegador_foto` (con `captura`, la imagen viaja como fichero), `navegador_actuar`
(1 a 10 acciones), `navegador_comprobar` y `navegador_hacer { meta, contiene?, url? }` (el decisor). Pesan **~700
fichas** por llamada (~830 con `navegador_hacer`). En las tareas del motor propio, cada una navega en su sesión, descarga
en su copia y pregunta por el permiso de la tarea; en la conversación, el guardián de siempre (la foto y la comprobación
no preguntan: solo leen la página abierta) y cada consecuencia se pregunta aparte, cada vez.

## Qué se comprueba
- 72 pruebas nuevas en `navegador/` (71 puras o con la web falsa, 1 en Electron de verdad); las 18 de antes siguen en
  verde. Más vocabulario, sin-node, las vecinas que cargan lo tocado (chat, propias, documentos, medios) y typecheck.
- **En el Electron de la app bajo xvfb** (`real.test.ts`, ~3 s): foto y referencias iguales en la segunda; un lote de
  tres acciones leído de vuelta; un botón que se rehace conserva `e12`; un div con `onclick` se pulsa; «Entrar» con
  contraseña da «te necesita»; buscar con Intro y el objetivo pasa; atrás; `target=_blank` como pestaña p2; descarga
  solo armada y con permiso (el fichero llega); la galleta de una sesión no la ve otra; las huellas cambian cuando la
  página cambia. Ahí salió un fallo de verdad: se capturaba antes de pintar (huella igual); ahora espera dos fotogramas.
- Mutantes (rompí la regla, la prueba cayó, la repuse): referencias (número vivo, firma, documento, texto lejano);
  permisos (11: verbo, botones, formularios, contraseña, autocomplete, descarga, formas de clave, secretos cortos,
  límite de palabra, Intro); rastro (7: previa, huella, último resultado, sin objetivos, objetivo vacío, todos los
  criterios, cadena rota); sesión (8: permiso, secretos, identidad, tapado, tanda, lectura de vuelta, clic sintético,
  carpeta); decisor (6: duda, pasos sin sentido, una acción por llamada, texto inventado, objetivo, ligeros).
- **El ahorro**, con el modelo falso de `ai/test` y la web falsa: rellenar 4 campos, marcar, elegir y enviar →
  **3 llamadas al modelo (1 grande) y 39 al navegador**, frente a **8 grandes y 57** yendo paso a paso.

## Qué falta
- Sin probar con una clave real: el decisor de serie (Haiku o un flash-lite) contra páginas de verdad.
- El «modelo grande» de `navegador_hacer` es la primera IA con sitio que no es el decisor, no el modelo de la
  conversación o de la tarea.
- Marcos (iframes) y shadow DOM cerrado no se leen; ficheros para subir, tampoco. Captchas y 2FA: te necesitan.
- La tarjeta de permiso de la conversación muestra el nombre `navegador_consecuencia` con su motivo: falta su texto en
  la interfaz (otro hilo). Tampoco hay aún una vista del rastro.
- El decisor local (GLiNER2.5-Decide o Laya) sin medir ni bajar: la costura (`Decisor`) está.
- El rastro de las sesiones que siguen abiertas al cerrar la app no se guarda (solo al cerrarse por desuso o a mano).
