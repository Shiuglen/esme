# Cliente MCP: todas las versiones, tareas largas y la ficha medida de cada servidor

**La fila:** «MCP cliente». Claude: «Sí, 2026-07-28». Esme, antes: «Sí, con OAuth». MCP 2026-07-28 quitó las sesiones
y el `initialize`, añadió `server/discover`, `resultType`, `ttlMs`/`cacheScope`, las tareas y las Apps como
extensiones, y cambió la autorización (`iss`, `application_type`, credenciales por emisor).
**La apuesta:** Esme habla la nueva y las viejas con cualquier servidor, y además **mide cada servidor y lo dice**
(versión, extensiones, cuántas fichas pesan sus esquemas, latencia, fiabilidad) y **aparta la herramienta que cambia
a escondidas** (el «rug pull» de MCP) hasta que la vuelvas a aprobar. Ningún cliente hace lo segundo.

## Lo medido antes de tocar nada (@ai-sdk/mcp 2.0.80, contra el servidor falso)
| Caso | La librería sola | Con Esme |
|---|---|---|
| 2026-07-28 por HTTP | va; `ttlMs` llega | igual, y un solo `server/discover` (no dos) |
| 2026-07-28 en frío (1,5 s) por HTTP | sondeo de 1 s fijo → cae a `initialize` → **falla** | sondea con calma (20 s) → va |
| `tools/call` que devuelve una tarea | **«Failed to parse server response»** | sigue la tarea y devuelve el resultado |
| 2026-07-28 por stdio | nunca sondea → `initialize` → **falla** | sondea y habla la nueva |
| 2025-11-25 y 2025-06-18 (HTTP y stdio) | va | va (y por stdio un viejo mudo cae a `initialize` al acabar el plazo) |

**No se sube a 2.0.99.** Arregla el frío por HTTP (2.0.81), el sondeo por stdio y las `input_required` (2.0.88), pero
sigue sin tareas, exige `@ai-sdk/provider-utils` 5.0.81 (la app usa 5.0.64 con `ai` 7.0.147: dos copias o subir `ai`
y todos los proveedores) y desde 2.0.98 el OAuth de servidores ajenos pide un `fetch` con DNS fijado
(`guarded-fetch`). Lo que hace falta va en Esme, sin tocar la librería; cuando se suba `ai`, el intermediario
sigue valiendo (contesta lo que la librería pregunte).

## Cómo está hecho (`app/src/main/herramientas/mcp/`)
- **La era se recuerda** por servidor (en la ficha): por stdio, si la última vez fue viejo, directo a `initialize`
  (un viejo que calla ante `server/discover` no cuesta 20 s en cada conexión); si `initialize` falla con un error
  JSON-RPC o no contesta, se sondea con calma y se apunta la era nueva. El aviso de lo apartado sale una vez y otra
  si cambia lo apartado (no hay id de conversación en el proceso principal; no en cada turno).
- `version.ts` (puro): lee el sondeo. Moderno si `supportedVersions` trae 2026-07-28; un error -32022 con versiones
  viejas en común → `initialize`; sin versión común o -32020/-32021 → se dice, no se cae a ciegas.
- `intermediario.ts`: `TransporteIntermediario` (envuelve el de stdio: sondea al arrancar, contesta él el
  `server/discover` de la librería, sigue las tareas) y `fetchIntermediario` + `sondearHttp` (lo mismo por HTTP, por
  el `fetch` del transporte de la librería; `Mcp-Name` = `taskId` en `tasks/*`; JSON o SSE).
- `tareas.ts` (puro): `tasks/get` al ritmo de `pollIntervalMs` (entre 0,1 y 30 s), `tasks/cancel` si paras, nunca más
  de su `ttlMs` ni de 30 min; `input_required` se cancela y se dice (Esme aún no contesta `tasks/update`).
- `cache-lista.ts` (puro): la lista vale `ttlMs`; la `private` solo con la misma autorización (huella de claves y
  token); sin `ttlMs`, se pide cada vez. Si el servidor no contesta, sirve la vieja; un -32601/-32602 la tira.
- `ficha.ts` (puro): sha256 por herramienta (descripción, entrada, salida, anotaciones, JSON canónico); la primera
  conexión queda aprobada (como `known_hosts`); lo nuevo o cambiado **no viaja** a la IA y la conversación lo dice.
  Fichas de los esquemas que viajan (4 caracteres ≈ 1 ficha, como `medios/` e `investigar/`), latencias (mediana y
  p95 de las últimas 50), fiabilidad de Wilson (la de `capacidades/fiabilidad.ts`) y fallos por clase. Solo números
  y huellas. Se guarda en `mcp-medidas.json` (escritura diferida, nunca rompe nada).
- `apps.ts` (puro): las herramientas solo-de-la-interfaz no viajan a la IA; política del marco: `allow-scripts
  allow-forms`, **nunca** `allow-same-origin`; CSP `default-src 'none'` con solo los dominios `https://` que pide;
  permisos pedidos, denegados de serie. La extensión de Apps solo se declara con `apps: true` (quien la pinte).
- `oauth.ts`: `application_type: "native"` y el `iss` de la vuelta llega a la librería (`callbackIssuer`), que lo
  compara con el emisor antes de canjear el código. Conectar a mano = aprobar lo que trae en ese momento.

## Uso desde la ventana: `window.daimon.herramientas` (amplía el puente, no rompe nada)
- `ficha(slug)` → `FichaServidor`: `version`, `era`, `extensiones`, `herramientas`, `apartadas`, `fichasEsquemas`,
  `conexiones`, `llamadas` (`fiabilidad`, `msMediana`, `msP95`, `fallos`, `seEstropea`), `lista` (`pedidas`,
  `ahorradas`, `ttlMs`, `ambito`), `tareas`.
- `cambios(slug)` → `nuevas`, `quitadas`, `cambiadas: [{ nombre, partes }]`, `apps`, `desde`, `hayCambios`.
- `aprobar(slug)`; `apps(slug)` → `[{ herramienta, uri, soloParaLaApp }]`; `recursoApp(slug, uri)` → `{ html,
  politica: { sandbox, csp, permisosPedidos, borde }, huella, cambio }`. Tipos en `mcp/tipos.ts`.

## Qué se comprueba
`conformidad.test.ts` (21): las tres versiones por HTTP, en memoria y por **stdio de verdad** (Node con el servidor
falso quitándole los tipos); arranque en frío; viejo mudo; tareas por HTTP (JSON y SSE) y stdio; cancelar por las
dos vías; caché con `ttlMs` y sin él; ficha y `isError`; cambio de descripción apartado y reaprobado; Apps. Más
`tareas.test.ts`, `ficha.test.ts`, `apps.test.ts`, `almacen.test.ts` y los de siempre (`lanzar-mcp`, `oauth`,
`registro-mcp`). 23 mutantes (una regla rota a mano cada uno: intervalo, cancelar, ttl, caché privada, huella, apartar, CSP, `allow-same-origin`, `Mcp-Name`, sondeo por HTTP y stdio, `iss`…): caen los 23; y 5 más de la era recordada y el aviso único, que también caen.

## Qué falta
- Probado solo contra el servidor falso: ningún servidor 2026-07-28 público ni una tarea real.
- `tasks/update` y `input_required` (MRTR): se cancela y se dice. `subscriptions/listen` y `notifications/tasks`: no.
- OAuth: Client ID Metadata Documents (necesita un dominio con el documento); rechazar un `iss` ausente cuando el
  servidor anuncia `authorization_response_iss_parameter_supported` (la librería solo compara el presente).
- Los agentes de fuera (Claude Code y compañía) hablan MCP por su cuenta: la huella no los cubre aún.
- La interfaz (la ficha, el aviso de cambios y el marco de las Apps) la pinta otro hilo.
