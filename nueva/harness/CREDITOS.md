# Créditos

Paquetes de terceros usados. Versiones exactas fijadas en `package.json`; licencias leídas del `package.json` de cada paquete instalado.

## Directos
| Paquete | Versión | Licencia | Uso |
|---|---|---|---|
| @earendil-works/pi-ai | 1.5.2 | MIT | proveedores y catálogo |
| @earendil-works/pi-agent-core | 1.5.2 | MIT | bucle del agente |
| @earendil-works/pi-coding-agent | 1.5.2 | MIT | herramientas leer/escribir/editar/ejecutar |
| @earendil-works/pi-mcp | 1.5.2 | MIT | instalado, sin usar todavía |
| typescript (desarrollo) | 7.0.2 | Apache-2.0 | tipado |
| vitest (desarrollo) | 5.1.0 | MIT | pruebas |
| tsx (desarrollo) | 4.23.15 | MIT | ejecutar TypeScript |
| @types/node (desarrollo) | 26.6.6 | MIT | tipos |

También entran de pi (transitivos directos): @earendil-works/pi-schema 1.5.2, pi-telemetry 1.5.2, pi-codemode 1.5.2 y pi-tui 1.5.2 (MIT).

## Transitivos (recuento hecho con `npm ls --all` y leyendo cada package.json)
- Instalados en total: 162 paquetes. De producción (sin desarrollo): 122 únicos.
- Producción por licencia: MIT 60, Apache-2.0 37, BSD-3-Clause 13, ISC 6, BlueOak-1.0.0 4, Unlicense 1, 0BSD 1.
- Total instalado por licencia: MIT 92, Apache-2.0 41, BSD-3-Clause 14, ISC 7, BlueOak-1.0.0 4, MPL-2.0 2, Unlicense 1, 0BSD 1.
- MPL-2.0 (lightningcss y su binario de plataforma) solo aparece en desarrollo (vía vitest/vite), no en producción.
- Fuera de lo habitual en producción: BlueOak-1.0.0 (graceful-fs, lru-cache, minimatch, @isaacs/nonrecursive-glob-match) y Unlicense (fast-sha256).

## Paso 3 (sesiones y copias)
- Sin dependencias nuevas. Usa el binario `git` del sistema (GPL-2.0, se ejecuta como proceso, no se enlaza ni se redistribuye).
- Idea tomada de pi (MIT): el formato de árbol de sesión JSONL con id/padre y ramas en el mismo fichero; el código es propio. De pi siguen usándose solo las herramientas del paso 2.
- Referencias consultadas, sin copiar código: puntos de guardado de T3 Code (MIT) y `session/revert.ts` de OpenCode.

## Paso 4 (permisos, aprobaciones y aislamiento)
- Sin dependencias nuevas de npm.
- **bubblewrap** (`/usr/bin/bwrap`, 0.11.1 de Ubuntu, LGPL-2.0-or-later): se ejecuta como proceso externo del sistema; no se enlaza ni se redistribuye. Si se empaqueta con Esme habrá que cumplir su licencia.
- Ideas, con código propio: reglas por prefijo de orden (`execpolicy` de Codex, Apache-2.0); aislamiento con bwrap y secretos tapados (`sandbox-local` del harness de DeepSeek, MIT); aprobaciones por prefijo recordadas en la sesión (permisos de OpenCode, MIT); el gancho `beforeToolCall` y `BashToolOptions.operations` de pi (MIT), que se usan tal cual. En este paso no se leyó ni se copió código de Codex, del harness de DeepSeek ni de OpenCode: solo se tomó la idea descrita en `mapa-de-piezas-harness-15-nov.md`.
- Para saber cómo resuelve pi las rutas se leyó el código de `pi-coding-agent` 1.5.2 instalado (`utils/paths.js`, `core/tools/path-utils.js`); `rutasComoPi` es una reimplementación propia de esa lógica.
- git 2.53 (GPL-2.0, como proceso): `GIT_ATTR_SOURCE`, `core.fsmonitor=false`, `--no-ext-diff` y `--no-textconv` para ejecutarlo sobre una copia en la que la tarea pudo escribir.

## Cierre de fugas del equipo rojo (15-nov-2026)
- Sin dependencias nuevas. Código propio.
- Se usa la opción `operations` de las herramientas `read`, `write` y `edit` de pi-coding-agent 1.5.2 (MIT), ya prevista por pi para delegar los ficheros a otros sistemas; y `detectSupportedImageMimeTypeFromFile`, exportada por pi. Las comprobaciones (recorrido sin enlaces, `O_NOFOLLOW`, ruta real del descriptor por `/proc/self/fd`, `nlink`) son técnicas generales de POSIX/Linux (páginas `open(2)` y `proc(5)`); no se copió código de ningún proyecto. No se leyó código de Codex ni del harness de DeepSeek en este paso.
- Idea, sin código: la lista de ficheros de credenciales a tapar se contrastó con la que usan los sandbox de Codex (Apache-2.0) y del harness de DeepSeek (MIT), tal como las describe `mapa-de-piezas-harness-15-nov.md`; las rutas añadidas son nombres públicos de ficheros de configuración de herramientas comunes (git, gh, pip, npm, cargo…).

## Paso 5 (servidor, protocolo, cliente y verificación)
- **Dependencias directas nuevas en `package.json`, ya presentes en `node_modules` (llegaban de pi) y en el lockfile; no se instaló nada nuevo:**

| Paquete | Versión | Licencia | Uso |
|---|---|---|---|
| typebox | 1.3.27 | MIT | definiciones del protocolo: tipos, validadores y JSON Schema |
| ws | 8.23.0 | MIT | servidor y cliente WebSocket (el cliente nativo de Node no deja poner cabeceras de acceso; `ws` no trae tipos: `src/tipos/ws.d.ts` es propio) |

- Idea, sin código, de los servidores que se miraron como vara: el saludo con versión y capacidades de LSP y ACP; la forma de mensajes por línea del modo RPC de pi (MIT); la idea de un registro de eventos reenviable de los servidores de Codex y OpenCode. No se leyó ni se copió código de Codex (Apache-2.0) ni de OpenCode (MIT). El resto (ficha y comprobación de `Origin`/`Host`, cerrojo con dueño, secuencia por sesión, verificación en copia desechable con la configuración congelada) es diseño y código propios.
- `bwrap` (LGPL-2.0-or-later, como proceso) con `--ro-bind` para las dependencias en solo lectura; `npm`, `sh`, `make`, `pytest`, `cargo` y `go` solo se ejecutan como procesos de la persona dentro del aislamiento: no se enlazan ni se redistribuyen.
- **ACP**: ver «Paso 5b» (superado).

## Pendiente
- Los paquetes de pi no incluyen fichero de licencia en npm: para redistribuir hay que tomar el aviso de copyright del repositorio (earendil-works/pi). Sin comprobar.
- Generar un `THIRD_PARTY_NOTICES` automático en el build antes de distribuir.

## Paso 5b (rumbo, bifurcar, compactar, ACP, reintentos, modelo en caliente)
- Sin dependencias nuevas de npm. Código propio.
- **ACP (Agent Client Protocol)**, especificación abierta (Apache-2.0, repositorio agentclientprotocol/agent-client-protocol): se implementó el puente a mano desde la documentación (`initialize`, `session/new`, `session/prompt`, `session/update`, `session/request_permission`, `session/cancel`, `session/set_config_option`). No se copió código ni se añadió su SDK; la licencia se leyó solo como referencia, no se verificó con `npm view`.
- Ideas, sin código: `steer`/`follow_up`/`clear_queue`, `compact`, `set_auto_retry`, `set_model` y `set_thinking_level` de pi RPC (MIT); `turn/steer` con `expectedTurnId`, `thread/fork` y `thread/compact/start` de Codex app-server (Apache-2.0); `prompt_async`, `fork` y `summarize` de OpenCode (MIT); `forkSession` del SDK de Claude Agent (la idea de bifurcar; de productos cerrados solo la idea). `getSteeringMessages` de `pi-agent-core` 1.5.2 (MIT) se usa como API, ya instalada.

## Pasos 6 y 7 (MCP, skills, ganchos y Tienda)
- **Dependencias nuevas:** ninguna. Se usan `node:sqlite` (incluido en Node 26) para leer el catálogo, `typebox` y `ws` (ya presentes) y `bwrap` del sistema (LGPL-2.0-or-later, como proceso). `@earendil-works/pi-mcp` 1.5.2 (MIT) sigue instalado y sin usar: se miró antes y se descartó porque lanza los procesos con `cross-spawn` y aquí cada servidor debe nacer dentro de bwrap; el cliente MCP (JSON-RPC por stdio y HTTP) es propio, escrito desde la especificación pública de MCP (revisión 2025-06-18).
- **Ideas, sin copiar código** (de `matriz-de-harness-15-nov.md`, pasos 6C, 6D y 7):
  - herramientas MCP diferidas y estado «excluir»: Kimi Code (MIT), Goose v1.59 (Apache-2.0), Continue (Apache-2.0); salidas enormes fuera del historial con vista previa y desglose del gasto del contexto: Qwen Code (Apache-2.0) y visor de contexto de Goose. La mochila justa aplicada a MCP y las fichas ahorradas en el recibo son de Esme.
  - formato SKILL.md y carga por necesidad: especificación abierta de las Agent Skills (`anthropics/skills`) y documentación pública de Claude Code, Cursor, Kiro y Devin (productos cerrados: solo la idea). Medir la skill con y sin ella y el juez determinista: idea propia apoyada en Library Drift (arXiv 2605.22148, +0,0 puntos para skills escritas por un modelo frente a +16,2 humanas); retirada por falta de aporte inspirada en Hermes `skill_manage` (MIT), el curador de Qwen (Apache-2.0) y Memento-Skills.
  - ganchos del ciclo de vida: eventos y respuestas de Claude Code (documentación pública, idea), Cline (falla abierto: aquí al revés), Gemini CLI y Kimi (Apache-2.0); filtro con la sintaxis de las reglas, como el `if` de Claude Code.
  - fichero de bloqueo con origen, versión y hash: Gemini CLI v0.68 (Apache-2.0) y Hermes (MIT); «crear y probar antes de instalar»: Cursor Agent SDK (cerrado, idea); presets/recetas con permisos: recetas de Goose (Apache-2.0), paquetes de pi (MIT).
  - Nada de código de esos proyectos se leyó ni se copió en este paso: todo se escribió desde las descripciones de la matriz.
- **Catálogo de la Tienda:** `catalogo/catalogo.db` (generado por `catalogo/importar.py` desde el registro oficial de MCP, el marketplace de Anthropic, `anthropics/skills`, models.dev y OpenRouter). Cada fila conserva la licencia de su fuente; aquí solo se leen metadatos.
- **git** y **npm** se ejecutan como procesos (la instalación de un paquete dentro de bwrap, con `--ignore-scripts`); no se enlazan ni se redistribuyen.
