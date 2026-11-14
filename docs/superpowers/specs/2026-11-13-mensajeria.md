# Mensajería: Esme en tu móvil por Telegram (y ntfy)

**Fila de la matriz:** «Mensajería y avisos al móvil». Antes, Esme solo avisaba en el escritorio. Hermes y OpenClaw viven
en Telegram y WhatsApp; ChatGPT y Claude tienen app de móvil (para su propia IA); Devin avisa por Slack.

**La apuesta:** desde Telegram pides una tarea a la IA que tengas, apruebas lo que te pide con un botón y recibes el
resultado **con su recibo**. Sin abrir un puerto ni montar un servidor, solo para los chats que tú vinculaste, y con el
rastro de quién aprobó qué y desde dónde.

## Qué se construyó (`app/src/main/mensajeria/`)

| Fichero | Qué hace |
|---|---|
| `telegram.ts` | Cliente mínimo de la Bot API con `fetch` inyectado: `getMe`, `getUpdates` (sondeo largo de 50 s con `offset`), `sendMessage` con botones, `editMessageText`, `answerCallbackQuery`, `getFile` y la descarga. Cola por chat: 1 mensaje/s y reintento con `retry_after`. `tapar()` quita el token de todo error. `canalTelegram()` lo da con la forma común `Canal` (escuchar, enviar, editar, botones, descargar). Sin paquetes nuevos. |
| `vincular.ts` | Puro. Código de un solo uso (6 cifras, 10 min, muere a los 5 fallos). Solo los chats vinculados existen: lo demás se ignora y se cuenta. Se desvincula por la huella. |
| `ordenes.ts` | Puro. Texto libre o `/tarea` → tarea (última carpeta, `en <nombre>:` entre las recientes o `en nueva:`). `/estado`, `/ver n`, `/parar n`, `/aplicar n` (con confirmar), `/deshacer n`. Las respuestas, cortas y con el recibo delante. |
| `permisos.ts` | Puro. Un botón por permiso, ligado a la tarea y a la huella de lo que pide: vale una vez, solo en su chat, y caduca si se contestó en la ventana o la tarea siguió. «Permitir una vez», nunca «siempre». |
| `preferencias.ts` | Puro. Apagado de serie; avisos `urgentes`/`todos`/`nada`; permisos `mias`/`todas`; ntfy apagado y sin detalles. |
| `ntfy.ts` | POST a `<servidor>/<tema>`; tema al azar de 128 bits; de serie solo «Esme te necesita». |
| `rastro.ts` | Quién (huella de quien escribió), desde qué chat (su huella), qué acción y qué tarea, cuándo. Nunca el texto ni el número del chat. Va a `registro/mensajeria.jsonl` y, con organización, al registro encadenado de `empresa/` (hecho `fuera`). |
| `servicio.ts` | Lo junta. **Un chat vinculado es otro «de fuera» del núcleo de la puerta** (`puerta/nucleo.ts`): identidad `Telegram` + huella del chat, carpetas = tus recientes, aplicar = con tu botón. |
| `ipc.ts`, `tipos.ts` | `window.daimon.mensajeria` y sus tipos. El token en el llavero (`keys.ts`, id `telegram`). El oído de las notas de voz: el más barato de tus proveedores (OpenAI o Google) por `medios/`. |

Fuera de la carpeta, lo mínimo: `empresa/` gana el hecho `fuera` y `hechoDeFuera()`; `fondo/servicio.ts` gana `fuera(a)`
(cada aviso sale también al móvil, con su propio filtro); `red-de-errores.ts` tapa la forma de un token de bot;
`index.ts` registra, pasa los avisos de fondo, se queda junto al reloj mientras escucha y para al salir.

## Cómo se usa (`window.daimon.mensajeria`)

```ts
estado()                    // { conectado, escuchando, bot, chats: [{ huella, nombre, desde }], ignorados, ultimoError, codigo: { caduca } | null, preferencias }
conectarTelegram(token)     // getMe antes de guardar; lo rechazado no se guarda. Conectar enciende el sondeo.
desconectarTelegram()       // borra el token del llavero y para
codigo()                    // { codigo: '123456', caduca, bot: '@tubot' }: mándale «/vincular 123456» al bot
desvincular(huella)
preferencias() / ajustar({ encendido, avisos, permisos, ntfy: { encendido, servidor, tema, detalles } })
probar()                    // un mensaje de prueba a cada chat y a ntfy
onCambio(fn)
```

## Qué se comprueba (71 pruebas propias, sin red: un servidor falso de la Bot API en el puerto 0)

- Sondeo largo de verdad y `offset` guardado (al volver no se repite nada); apagado, deja de preguntar; un 401 lo para.
- Ritmo: 1 mensaje/s por chat con reloj inyectado; 429 espera `retry_after` y reintenta; lo demás no.
- Vincular con código bueno, malo, caducado, reutilizado y a los 5 fallos.
- **Un chat ajeno no puede pedir ni aprobar** (ni se le contesta); un botón tampoco vale desde otro chat tuyo. **En un grupo, otra persona tampoco** (mutante): solo quien vinculó.
- Un permiso aprobado con botón llega a la tarea (opción «una vez») y el mensaje queda «Permitido desde Telegram a las
  10:42»; el mismo botón otra vez ya no vale; contestado en la ventana, caduca y lo dice.
- Al acabar: recibo, ficheros y botones «Aplicar» (pide confirmar) y «Ver diff» (recortado a un mensaje).
- Nota de voz con un transcriptor falso: se enseña lo entendido y solo «Empezar» crea la tarea (una vez).
- ntfy sin detalles por defecto (ni título ni permiso en lo que sale).
- El token falso no aparece en el fichero, el rastro, el registro, el estado ni los errores (aunque `fetch` falle con la URL).
- Mutantes (rotos a mano, la prueba cae): caducado aceptado, código malo aceptado, código reutilizable, sin tope de
  fallos, botón que vale dos veces, sin mirar el permiso actual, contestar en la ventana sin caducar, chat ajeno tomado
  por vinculado, botón desde otro chat, aplicar sin confirmar, sin la espera de la cola, reintentar lo que no es 429,
  error con el token, ntfy con detalles, rastro con texto, offset sin guardar.

## Qué falta

- **Sin probar con un bot real ni con una nota de voz real** (aquí no llega `api.telegram.org`); el oído usa OGG con
  OpenAI/Google por AI SDK, sin estrenar.
- **La interfaz** (Ajustes → Móvil): la pinta otro hilo sobre `window.daimon.mensajeria`.
- En un **grupo** vinculado solo manda **la persona que lo vinculó** (la huella de su `from.id`): lo de los demás se ignora y se cuenta, y sus botones contestan «Solo quien vinculó este chat puede usarlo». Añadir más personas a un chat, a propósito, queda para más adelante.
- Con Telegram encendido Esme se queda junto al reloj al cerrar la ventana, pero **no arranca sola con el ordenador**
  por esto (sigue la regla de `fondo/arranque.ts`).
- WhatsApp (API de pago o no oficial), Slack y Discord: fuera de este bloque. Entran con su adaptador de `Canal`.
