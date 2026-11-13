# Esme para las IAs: la puerta de fuera (13-nov-2026)

## La fila que gana
«Esme como servidor para otras IAs» y «A2A» estaban en pérdida: Esme solo servía su memoria por MCP. Ahora Claude Code,
Codex, Cursor, Gemini, VS Code o cualquier agente A2A le piden a Esme **«hazlo comprobado»** y reciben el resultado
**con su recibo** (`verificado`, `falla`, `sin-pruebas`, `texto`: lo que corrió de verdad, no lo que dijo la IA), los
ficheros, el diff, el coste y el tiempo. Claude, ChatGPT, Devin y Hermes no ofrecen su prueba a los rivales; Esme sí, y
sin atarse a un proveedor (la tarea la hace la IA con sitio, como cualquier tarea de Esme).

## Piezas (`app/src/main/puerta/`)
- `politica.ts` (puro): apagada de serie; un token por programa (`esme_` + 256 bits), guardado solo como SHA-256 y
  enseñado una vez; carpetas permitidas explícitas (sin carpeta: una nueva y vacía; enlaces resueltos); aplicar desde
  fuera `nunca` (serie) | `preguntar` | `siempre`; esfuerzo máximo (recorta y lo dice); 3 tareas de fuera a la vez.
- `nucleo.ts` (sin HTTP ni Electron; lo reutilizarán Telegram y el móvil): `hazlo`, `ver`, `esperar` (oye los cambios
  del Taller, no sondea), `aplicar`, `deshacer`, `parar`, `recientes`. Cada tarea lleva su origen (`puerta:<id>:<nombre>`)
  y cada programa solo ve las suyas. Estados: `trabajando`, `te-necesita` (un permiso que solo da la persona en Esme),
  `para-revisar`, `fallo`, `parada`.
- `servidor.ts`: `node:http` en 127.0.0.1; valida `Host` y `Origin` (DNS rebinding), `Authorization: Bearer`, 256 KB
  por cuerpo (también a trozos), solo JSON. Rutas: `POST /mcp`, `POST /a2a`, `GET /.well-known/agent-card.json`, `GET /salud`.
- `mcp.ts`: MCP **2026-07-28** (sin sesiones ni `initialize`; `server/discover`; `_meta` con versión y capacidades;
  cabeceras `MCP-Protocol-Version`/`Mcp-Method`/`Mcp-Name` casadas con el cuerpo, `-32020`/`-32022`/`-32021`;
  `resultType`; `ttlMs`/`cacheScope` en `tools/list`; extensión `io.modelcontextprotocol/tasks` con `tasks/get`,
  `tasks/cancel`, `tasks/update`) y a la vez 2025-11-25, 2025-06-18 y 2025-03-26 con `initialize`, sin sesión.
  Herramientas en orden fijo: `hazlo_comprobado`, `ver_tarea`, `aplicar_tarea`, `deshacer_tarea`, `parar_tarea`,
  `tareas_recientes`; resultados con `structuredContent` (la tarea entera con su recibo) y texto legible. Su esquema pesa
  ~2,7 KB (~770 fichas) y solo viaja en el programa que la persona conecta, no en la mochila de Esme.
- `a2a.ts`: A2A **1.0**, binding JSON-RPC (`SendMessage` con o sin `returnImmediately`, `GetTask`, `CancelTask`,
  `ListTasks`; el resto con su error de la especificación). La tarjeta con la habilidad «Cambios comprobados en una
  carpeta» y `securitySchemes` bearer. `te-necesita` → `TASK_STATE_INPUT_REQUIRED`. Artefactos: `recibo` (texto + JSON)
  y `diff` (`text/x-diff`).
- `instrucciones.ts`: la orden o el JSON/TOML exacto por programa (entrada `esme-puerta`, que no pisa la `esme` de la
  memoria) y `conectar`, que lo escribe con copia previa y permisos 0600.
- `servicio.ts` + `ipc.ts`: `puerta.json` en los datos de Esme (sin tokens), el servidor solo escucha encendido (puerto
  47331, Esme Dev 47332) y se cierra al salir; con `preguntar`, un diálogo de Electron.

## `window.daimon.puerta` (tipos en `puerta/tipos.ts`)
`estado()` · `ajustar({encendida, puerto, carpetas, aplicar, esfuerzoMax, maxALaVez})` · `clientes()` ·
`nuevoCliente(nombre)` → token (una vez) · `quitarCliente(id)` · `instrucciones(programa, token?)` ·
`conectar(programa)` (llave nueva para ese programa; la anterior con su nombre deja de valer) · `onCambio(fn)`.
`estado().tareas` trae las tareas pedidas desde fuera, con quién las pidió.

## Qué se comprueba
68 pruebas en 5 ficheros: política y núcleo puros con un Taller falso; de punta a punta en el puerto 0 (MCP 2026-07-28 y
2025-11-25 a mano con `fetch`, **un cliente MCP de verdad**, `createMCPClient` de `@ai-sdk/mcp`, que habla 2026-07-28 por
`server/discover` y recibe el recibo; A2A con JSON-RPC como en la especificación; Host, Origin, token, tamaño y tipo malos,
rechazados); `conectar` sobre ficheros reales en una carpeta temporal. 22 mutantes, todos atrapados.

## Qué falta
- La interfaz (otro hilo la pinta) y probarlo con Claude Code y Codex de verdad (sin binarios ni red aquí).
- Seguir una tarea desde fuera (A2A con `taskId`, MCP `tasks/update`): hoy lo que espera lo da la persona en Esme.
- Sin streaming SSE ni `notifications/tasks` ni push A2A; `SendMessage` bloqueante corta a los 120 s (la tarea sigue).
- La extensión de tareas de 2025-11-25 (la vieja, en el núcleo) no se habla: esos clientes esperan con `esperar_segundos`.
- El formato de `http_headers` de Codex y la orden de VS Code salen de su documentación conocida, no de una prueba real.
