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

## Rondas 1–3: Absorción quirúrgica de prácticas y estándares abiertos (28-nov-2026)
- **Dependencias nuevas de npm:** ninguna. Todo el código de estas rondas es implementación limpia propia en Esme (no se copió código de terceros); se adoptaron únicamente invariantes, formatos abiertos y diseños descritos en `nueva/absorcion/radar-2026-11-26/RADAR.md` y especificaciones públicas.

| Proyecto / Estándar | Licencia | URL | Idea o estándar absorbido en Esme | Módulo en Esme |
|---|---|---|---|---|
| 0xOPER/operator | Apache-2.0 | https://github.com/0xOPER/operator | Guardián inmutable de configuración de corredores/tests + sello HMAC-SHA256 con invariante `ejecutadas >= base` y `saltadas <= baseSaltadas` | `src/verificacion/guardian-inmutable.ts`, `src/dirigir/bucle.ts` |
| mizchi/mutator | MIT | https://github.com/mizchi/mutator | Caché incremental de mutación por huella determinista SHA-256 de código, mutante y pruebas directas + clave por ámbito inmune a desplazamientos de línea | `src/fuerza/cache.ts`, `src/fuerza/medir.ts`, `src/ensayo/huella-hushrun.ts` |
| yulongwu-x/BriefCheck | MIT | https://github.com/yulongwu-x/BriefCheck | Verificación determinista de citas `archivo:línea` en objeciones del lector independiente contra disco y diff | `src/dirigir/citas.ts` |
| microsoft/TokenEconomizer | MIT | https://github.com/microsoft/TokenEconomizer | Regla de aprendizaje empírico y cadencia solo desde recibos verificados en verde + vigilancia de bucles estériles y explosión de caché | `src/memoria/enrutador-empirico.ts`, `src/ensayo/economizador.ts` |
| hushrun/hushrun | MIT | https://github.com/hushrun/hushrun | Manifiestos canónicos ordenados (NFC) y huellas SHA-256 reproducibles sobre árboles, configuración y certificaciones | `src/verificacion/guardian-inmutable.ts`, `src/fuerza/cache.ts`, `src/ensayo/huella-hushrun.ts` |
| shvma/coding-agent-sandbox-matrix | Apache-2.0 | https://github.com/shvma/coding-agent-sandbox-matrix | Auditoría de aislamiento con canarios sintéticos (archivos, entorno, red loopback, escritura) frente a control sin aislar | `src/aislamiento/canarios.ts` |
| RKKatakam/veil | Apache-2.0 | https://github.com/RKKatakam/veil | Registro estructurado de callejones sin salida por archivo, modelo y motivo para evitar repetir fallos | `src/memoria/gobernanza-y-callejones.ts` |
| Sheernox/cedr | Apache-2.0 | https://github.com/Sheernox/cedr | Fijación SHA-256 de definiciones MCP, esquemas y skills contra alteración silenciosa (rug-pull) | `src/remoto/guardia-suministro.ts` |
| okf-memory/okf-agent-memory | MIT | https://github.com/okf-memory/okf-agent-memory | Memoria gobernada por rutas (`code_refs`), precedencia `hold > constraint > context` y cadena `superseded_by` | `daimon/gobernanza_rutas.py`, `src/memoria/gobernanza-y-callejones.ts` |
| yetone/magpie | MIT | https://github.com/yetone/magpie | Enfriamiento fino distinguiendo fallos de proveedor frente a fallos de petición y redactado preventivo de secretos | `src/remoto/guardia-suministro.ts` |
| erkamyaman/rust-anything | Apache-2.0 | https://github.com/erkamyaman/rust-anything | Oráculo diferencial de equivalencia usando la ejecución «antes» como referencia en proyectos sin suite de pruebas | `src/remoto/oraculo-diferencial.ts` |
| SARIF 2.1.0 | OASIS Standard (especificación abierta) | https://docs.oasis-open.org/sarif/sarif/v2.1.0/ | Exportación de hallazgos y objeciones del recibo en formato estándar SARIF 2.1.0 (`recibo.sarif.json`) | `src/dirigir/estandares.ts` |
| in-toto Attestation Framework v1 | Apache-2.0 | https://github.com/in-toto/attestation | Atestación verificable `Statement v1` sobre sujeto, predicado y huella del cambio (`recibo.intoto.json`) | `src/dirigir/estandares.ts` |
| A2UI (Agent-to-User Interface) | Apache-2.0 | https://github.com/google/A2UI | Superficie declarativa JSON de catálogo cerrado y visor seguro sin scripts arbitrarios (`recibo.a2ui.json`) | `src/ensayo/catalogo-a2ui.ts`, `src/ensayo/visor-a2ui.ts` |

## Rondas 4 y 5: Escalada Sin Techo y Asimilación Total (28-nov-2026)
- **Dependencias nuevas de npm en producción:** ninguna (`0` paquetes añadidos a `package.json`). Se activan paquetes MIT de `@earendil-works/pi-*` v1.5.2 ya presentes en `node_modules` y se absorben exclusivamente estándares abiertos e invariantes limpias verificadas en `nueva/absorcion/radar-2026-11-28/MAPA-ESCALADA.md`.

| Proyecto / Estándar | Licencia | URL | Uso o invariante absorbida en Esme | Módulo en Esme |
|---|---|---|---|---|
| `@earendil-works/pi-codemode` (1.5.2) | MIT | https://www.npmjs.com/package/@earendil-works/pi-codemode | Ejecución programática de herramientas en QuickJS-WASI (`CodemodeSandbox`, `renderDeclarations`, límites de memoria/tiempo) | `src/adaptadores/pi/` (Code Mode) |
| `@earendil-works/pi-schema` (1.5.2) | MIT | https://www.npmjs.com/package/@earendil-works/pi-schema | Validación JSON Schema Draft 2020-12 / Draft 7 compilada a cierres puros sin `eval`/`new Function` + coerción inmutable | `src/ecosistema/validador-pi-schema.ts` |
| `@earendil-works/pi-telemetry` (1.5.2) | MIT | https://www.npmjs.com/package/@earendil-works/pi-telemetry | Trazas y métricas locales en memoria (`InMemoryTelemetryContext`, `telemetryNow`, 0 red externa) | `src/nucleo/telemetria-local.ts` |
| `@earendil-works/pi-tui` (1.5.2) | MIT | https://www.npmjs.com/package/@earendil-works/pi-tui | Motor TUI diferencial ligero (`TuiMainScreen`, `Box`, `Text`, `VStack`, saneamiento de secuencias de terminal) | `src/cli/cabina-tui.ts` |
| `@earendil-works/pi-coding-agent` (1.5.2) | MIT | https://www.npmjs.com/package/@earendil-works/pi-coding-agent | Patrones `CacheWarmer`, `cache-stats`, `NestedToolCallRunner` y descubrimiento BM25 (`tool-search`) | `src/adaptadores/pi/codemode-esme.ts`, `src/flota/cache-auditor.ts` |
| `@earendil-works/pi-ai` (1.5.2) | MIT | https://www.npmjs.com/package/@earendil-works/pi-ai | Referencia de clasificación local (`llama-cpp-classify`) y muestreo restringido (`constrained-sampling`) | `src/politica/asesor-local.ts` |
| `anomalyco/opencode` (v2.2.5) | MIT | https://github.com/anomalyco/opencode | Capacidades ACP v1 (`session/fork`, `resume`, `child-session-updates`), revert en 2 fases (`stage`/`commit`), PTY persistente con snapshot/handoff y métricas por herramienta (`stats --tools`) | `src/motores/acp/`, `src/copias/revert-dos-fases.ts`, `src/servidor/pty-persistente.ts`, `src/nucleo/telemetria-local.ts` |
| `google-gemini/gemini-cli` (v0.65.0) | Apache-2.0 | https://github.com/google-gemini/gemini-cli | Motor oficial `--acp` + archivo declarativo `--policy` derivado de `politica-real` y referencia de enrutado local Gemma | `src/motores/acp/gemini.ts`, `src/servidor/fabrica.ts` |
| `QwenLM/qwen-code` (v0.26.1) | Apache-2.0 (repo upstream; paquete npm sin `LICENSE`, invocado solo como binario externo) | https://github.com/QwenLM/qwen-code | Motor oficial `--acp` envuelto en `AislamientoBwrap`, código de corte `55`, canal dual `--json-fd`/`--json-file`/`--input-file`, e ideas de verificación `revert-hunk`, `test-efficacy`, `resolve-anchors` y `check-coverage` | `src/motores/acp/qwen.ts`, `src/fuerza/sonda-hunk.ts`, `src/dirigir/citas.ts`, `src/cli/cabina-tui.ts` |
| MCP Tasks (`SEP-1686`) y Elicitation | MIT (especificación abierta) | https://github.com/modelcontextprotocol/modelcontextprotocol | Primitivas asíncronas `tasks/*` y formularios `elicitation/create` validados con JSON Schema | `src/ecosistema/mcp-tasks-elicitation.ts`, `src/ecosistema/servidor-mcp-esme.ts` |
| MCP Apps (`SEP-1865`) | MIT / Apache-2.0 | https://github.com/modelcontextprotocol/ext-apps | Puente dual seguro `A2UI ↔ ui://` en iframe doblemente aislado sin `allow-same-origin` | `src/ecosistema/puente-mcp-apps.ts` |
| `dubzzz/fast-check` y `HypothesisWorks/hypothesis` | MIT (`fast-check`) / MPL-2.0 (`Hypothesis`, solo referencia de diseño, 0 código copiado) | https://github.com/dubzzz/fast-check · https://github.com/HypothesisWorks/hypothesis | Diseño clean-room de Property-Based Testing determinista por semilla y *shrinking* automático | `src/ensayo/oraculo-pbt.ts` |
| `letta-ai/letta`, `getzep/graphiti` y `OSU-NLP-Group/HippoRAG` | Apache-2.0 (`letta`, `graphiti`) / MIT (`HippoRAG`) | https://github.com/letta-ai/letta · https://github.com/getzep/graphiti · https://github.com/OSU-NLP-Group/HippoRAG | Ideas de consolidación offline (*Sleep-Time Compute*), temporalidad bi-temporal (`valid_from`/`valid_until`) y decaimiento con linaje | `daimon/suenio.py` |
| `google-ai-edge/LiteRT-LM` y `guidance-ai/llguidance` | Apache-2.0 (`LiteRT-LM`) / MIT (`llguidance`) | https://github.com/google-ai-edge/LiteRT-LM · https://github.com/guidance-ai/llguidance | Referencia de clasificación local a $0 subordinada a política determinista | `src/politica/asesor-local.ts` |
| A2A (Agent2Agent Protocol v1) | Apache-2.0 | https://github.com/a2aproject/A2A | Tarjeta estándar `/.well-known/agent.json` con capacidades verificables y sin fugas internas | `src/ecosistema/agent-card-a2a.ts` |
| Claude Code CLI (v2.1.319) | Producto cerrado (solo invocación de flags públicos documentados en `--help`; 0 código copiado) | https://docs.anthropic.com/en/docs/claude-code/cli-reference | Flags públicos `--exclude-dynamic-system-prompt-sections`, `--system-prompt-snapshot`, `--restricted` y `--json-schema` | `src/motores/claude-code/argumentos.ts` |

## Rondas 6 y 7: Portal Universal, Empresa Lista en 60 s, Tri-SO, Tienda App-Store, Deep Research y Puente PC/Navegador (28-nov-2026)
- **Dependencias nuevas de npm en producción:** ninguna (`0` paquetes añadidos a `package.json`). Todo el código de Rondas 6 y 7 es implementación clean-room propia en Esme apoyada en los patrones públicos, licencias abiertas auditadas y matriz de `nueva/absorcion/radar-universal-2026-11-28/MATRIZ-TOTAL-IA.md`.

| Proyecto / Estándar | Licencia | URL | Idea o invariante clean-room absorbida en Esme | Módulo en Esme |
|---|---|---|---|---|
| `google-agentic-commerce/AP2` | Apache-2.0 | https://github.com/google-agentic-commerce/AP2 | Mandatos firmados (Ed25519) con tope de gasto, lista blanca de destinatarios, TTL y nonce de un solo uso para acciones irreversibles | `src/organismo/revisor-ciego-y-mandatos.ts` |
| `vercel-labs/agent-desktop` | Apache-2.0 | https://github.com/vercel-labs/agent-desktop | Operación de escritorio por árbol de accesibilidad AT-SPI/AX en texto primero (en vez de píxeles) con referencias estables | `src/investigacion/puente-navegador-pc.ts` |
| `OpenCode Browse` (`anomalyco/opencode`) | MIT | https://github.com/anomalyco/opencode | Patrón de navegador ligero estructurado sin dependencia pesada de Playwright | `src/investigacion/puente-navegador-pc.ts` |
| `OpenAdaptAI/OpenAdapt` | MIT | https://github.com/OpenAdaptAI/OpenAdapt | Compilación de trazas verificadas a planes deterministas sin LLM ni `eval`, sellados con SHA-256 | `src/investigacion/puente-navegador-pc.ts` |
| `supermemoryai/supermemory` | MIT | https://github.com/supermemoryai/supermemory | Referencia de calibración estilo LongMemEval y caducidad automática de hechos temporales | `src/tienda-v2/benchmark-calibrador.ts` |
| `D4Vinci/Scrapling` | BSD-3-Clause | https://github.com/D4Vinci/Scrapling | Patrón de recolección web estructurada (adoptado con cabecera honesta `Agent/Esme`, anti-SSRF estricto y **sin** evasión de CAPTCHA) | `src/investigacion/deep-research.ts` |
| `oblien/openship` | Apache-2.0 | https://github.com/oblien/openship | Referencia de despliegue autoalojado 24/7 (Faro con systemd endurecido, Caddy loopback y backups cifrados) | `src/equipo/faro-despliegue.ts` |
| `deepseek-ai/deepseek-harness` | MIT | https://github.com/deepseek-ai/deepseek-harness | Ciclo «probar en memoria antes de instalar/autorizar» para paquetes y conectores | `src/tienda-v2/tienda-app-store.ts` |
| `T3 Code` (`pingdotgg/t3code`) | MIT | https://github.com/pingdotgg/t3code | Patrones de mutabilidad estética por pieles verificadas, cambio ágil de modelo y experiencia multi-arnés | `src/servidor/portal-universal.ts`, `src/tienda-v2/tienda-app-store.ts` |
| `flohoeller/affectui` | MIT (componentes base libres) | https://github.com/flohoeller/affectui | Patrones de interfaz para Decision Inbox, Change Summary y Progress Tracker | `src/rutinas/bandeja-decisiones.ts`, `src/servidor/portal-universal.ts` |
| `benjitaylor/liveline` | MIT | https://github.com/benjitaylor/liveline | Referencia visual de telemetría viva únicamente durante ejecución activa (0 movimiento en reposo) | `src/servidor/portal-universal.ts` |
| `Jakubantalik/transitions.dev` | CSS libre para uso comercial (referencia de diseño, 0 código propietario copiado) | https://github.com/Jakubantalik/transitions.dev | Disciplina de movimiento cero en reposo y respeto estricto de `prefers-reduced-motion` | `src/artefactos/verificador-dominios.ts`, `src/servidor/portal-universal.ts` |
| `CopilotKit/OpenDuet` | MIT | https://github.com/CopilotKit/OpenDuet | Explicación `porque` en 1 línea y 3 botones explícitos en bandeja de decisiones + auditoría | `src/rutinas/bandeja-decisiones.ts` |
| `Microsoft MXC` / macOS Seatbelt | MIT (`MXC`) / SO nativo (`sandbox-exec`) | https://github.com/microsoft | Especificación clean-room de aislamiento Tri-SO (Linux `bwrap`, macOS SBPL, Windows AppContainer/JobObject) con puerta fail-closed | `src/aislamiento/tri-so.ts` |

## Rondas 8 y 9: Inmunidad Colectiva, CRDT Local-First, Aviónica, Capacidades WIT/seL4, 10 Dominios Físicos y Carcasa Nativa (28-nov-2026)
- **Dependencias nuevas de npm en producción:** ninguna (`0` paquetes añadidos a `package.json`). Todo el código de Rondas 8 y 9 es implementación clean-room propia en Esme basada en las referencias científicas y estándares abiertos auditados en `nueva/absorcion/horizonte-sin-techo-2026-11-28/HORIZONTE-SIN-TECHO.md`.

| Proyecto / Estándar / Literatura | Licencia | URL | Idea o invariante clean-room absorbida en Esme | Módulo en Esme |
|---|---|---|---|---|
| `loro-dev/loro` y `automerge/automerge` | MIT | https://github.com/loro-dev/loro · https://github.com/automerge/automerge | Semántica CRDT local-first conmutativa/asociativa/idempotente, lápidas irreversibles (*tombstones*) y Merkle DAG para sincronización sin nube cautiva | `src/inmunidad/sincronizacion-crdt.ts` |
| WASI Component Model (`WIT` 0.2/0.3) y `bytecodealliance/wasmtime` | Apache-2.0 | https://github.com/WebAssembly/component-model · https://github.com/bytecodealliance/wasmtime | Contratos `WIT` tipados sin autoridad ambiental, lista blanca cerrada de imports WASI y auditoría de manifiestos `.wasm` fijados en `GuardiaSuministro` | `src/capacidades-wit/contrato-wit-wasi.ts` |
| `seL4` y FreeBSD `Capsicum` | Referencia conceptual únicamente (`seL4` GPL-2.0 / `Capsicum` BSD-2-Clause; 0 código copiado ni enlazado) | https://sel4.systems · https://man.freebsd.org/cgi/man.cgi?capsicum | *Object-Capability Security* sin autoridad ambiental, atenuación monótona estricta al delegar y revocación en cascada | `src/capacidades-wit/motor-capacidades.ts` |
| `tigerbeetle/tigerbeetle` (VOPR) | Apache-2.0 (referencia de diseño DST) | https://github.com/tigerbeetle/tigerbeetle | Simulación determinista de caos por semilla (`relojVirtualMs` e inyección reproducible de fallos distribuidos) | `src/evolucion/simulador-caos.ts` |
| DO-178C, Leyes *Fly-by-Wire* Airbus, *N-Version Programming* (Avižienis) y CRM | Literatura abierta de ingeniería aeronáutica | https://en.wikipedia.org/wiki/DO-178C | Leyes de vuelo agénticas (`Normal → Alternate → Direct`) con histéresis, Caja Negra FDR encadenada SHA-256, chequeo pre-vuelo y veto duro CRM | `src/avionica/leyes-vuelo.ts`, `src/avionica/caja-negra-y-crm.ts` |
| *Synaptic Homeostasis Hypothesis* (Tononi & Cirelli), *Active Inference* (Friston) y Selección Negativa Tímica | Literatura neurocientífica e inmunológica abierta | https://pubmed.ncbi.nlm.nih.gov/24411730/ | Reescalado homeostático nocturno SHY preservando `hold`/`constraint`, presupuesto de atención por energía libre y Timo Digital anti-autoinmunidad | `daimon/suenio.py`, `src/inmunidad/timo-y-atencion.ts`, `src/inmunidad/sistema-inmune.ts` |
| `tauri-apps/tauri` (Tauri v2) | MIT OR Apache-2.0 | https://github.com/tauri-apps/tauri | Esqueleto de carcasa de escritorio nativa `<80 MB RSS` sin Electron ni crates `GPL-3.0`, con CSP loopback estricta y atajo global | `nueva/carcasa-nativa/`, `src/servidor/contrato-carcasa-nativa.ts` |
| `xtool-org/xtool` | MIT (herramienta comunitaria, sin soporte oficial de Apple) | https://github.com/xtool-org/xtool | Flujo de desarrollo/compilación SwiftPM iOS desde Linux para `nueva/movil/` (distribución App Store exige firma oficial Apple) | `nueva/carcasa-nativa/LEEME.md` |
| `kicad-cli` (`GPL-3.0-or-later`), `Blender` (`GPL-2.0-or-later`), `FreeCAD` (`LGPL-2.1-or-later`), `ffmpeg` (`LGPL-2.1-or-later` / `GPL`) | Subprocesos CLI externos opcionales (**0 enlazado, 0 redistribución**) | https://www.kicad.org · https://www.freecad.org · https://www.blender.org · https://ffmpeg.org | Oráculos físicos/geométricos/audiovisuales headless (ERC/DRC, manifold B-rep, EBU R128 LUFS) degradando limpiamente a `sin-binario` si no están instalados | `src/fisico/verificador-10-dominios.ts` |

## Ronda 10 y Auditoría Final de Trazabilidad Rondas 1–10 (28-nov-2026)
- **Dependencias nuevas de npm en producción o desarrollo (Rondas 1–10 acumuladas):** **`0`**. `package.json` conserva exclusivamente las 6 dependencias directas de producción con licencia **MIT** (`@earendil-works/pi-agent-core`, `@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent`, `@earendil-works/pi-mcp`, `typebox`, `ws`) y 4 herramientas de desarrollo (`typescript` Apache-2.0, `vitest` MIT, `tsx` MIT, `@types/node` MIT).
- **Licencias copyleft enlazadas (`GPL`/`AGPL`/`LGPL`/`SSPL`) y modelos `CC-BY-NC` en producción:** **`0`**.
- **Higiene verificada en documentación y código:** `0` secretos, `0` contraseñas en texto claro y `0` rutas privadas locales.

| Estándar / Primitiva (Ronda 10) | Licencia | Referencia | Uso clean-room en Esme v3 | Módulo / Carpeta verificada en disco |
|---|---|---|---|---|
| `AES-256-GCM` (NIST SP 800-38D) + `HKDF-SHA256` (RFC 5869) + `Ed25519` (`node:crypto`) | MIT (runtime Node.js nativo, `0` deps) | https://nodejs.org/api/crypto.html | Cifrado autenticado E2E Zero-Knowledge con AAD vinculante y rotación de época de clave para sincronización CRDT de equipo y móvil | `src/equipo/puente-sincro-cifrado.ts`, `src/equipo/index.ts`, `src/equipo/mente-equipo.ts`, `src/inmunidad/sincronizacion-crdt.ts` |
| Rust `std` (edición 2021, `rustc -O`, sin crates externos) | MIT OR Apache-2.0 | https://www.rust-lang.org/policies/licenses | Guardián y lanzador nativo loopback ultraligero (`<80 MB RSS`, `<400 ms` arranque, `0 Electron`, `0 GPL-3.0`) compatible con la carcasa `Tauri v2` | `nueva/carcasa-nativa/src/bin/esme_nativo.rs`, `nueva/carcasa-nativa/Cargo.toml`, `nueva/carcasa-nativa/src/main.rs`, `nueva/carcasa-nativa/LEEME.md`, `src/servidor/contrato-carcasa-nativa.ts` |
| Simulación Determinista de Caos (`VOPR` multi-órgano) + Wilson 95 % / McNemar exacto | Implementación propia (referencia conceptual DST Apache-2.0) | https://github.com/tigerbeetle/tigerbeetle | Corridas deterministas multi-semilla sobre invariantes globales del organismo y evaluación estadística sellada de los 10 dominios | `src/evolucion/index.ts`, `src/evolucion/simulador-caos.ts`, `src/evolucion/darwin-godel.ts`, `src/fisico/verificador-10-dominios.ts`, `nueva/absorcion/horizonte-sin-techo-2026-11-28/` |
| Síntesis del Organismo Total v3 y Manual Maestro Empresa → Público | Implementación propia de Esme | `nueva/ESME-V3-MAESTRO.md` | Unificación viva de órganos R1–R9, guía operativa de Primer Día (Fase 1) y hoja de ruta ejecutable al público (Fase 2) | `src/organismo/organismo-unificado.ts`, `src/organismo/index.ts`, `nueva/ESME-V3-MAESTRO.md` |

### Inventario Verificado de Módulos Propios (Rondas 1–10)
- **Harness TypeScript (`nueva/harness/src/`):** `src/absorcion/`, `src/acp/`, `src/adaptadores/pi/`, `src/aislamiento/`, `src/artefactos/`, `src/avionica/`, `src/capacidades-wit/`, `src/cli/`, `src/cliente/`, `src/contratos/`, `src/copias/`, `src/crece/`, `src/dirigir/`, `src/ecosistema/`, `src/ensayo/`, `src/equipo/`, `src/espacio/`, `src/evolucion/`, `src/fisico/`, `src/flota/`, `src/forja/`, `src/fuerza/`, `src/ganchos/`, `src/inmunidad/`, `src/investigacion/`, `src/mcp/`, `src/memoria/`, `src/motores/`, `src/nucleo/`, `src/organismo/`, `src/politica/`, `src/protocolo/`, `src/remoto/`, `src/rutinas/`, `src/servidor/`, `src/sesiones/`, `src/skills/`, `src/tienda/`, `src/tienda-v2/`, `src/verificacion/`.
- **Mente Viva Python (`daimon/`):** `daimon/home.py`, `daimon/gate.py`, `daimon/gobernanza_rutas.py`, `daimon/suenio.py`, `daimon/cli.py`, `daimon/server.py`.
- **Carcasa Nativa, Móvil, Catálogo y Documentación Maestra:** `nueva/carcasa-nativa/`, `nueva/movil/`, `nueva/catalogo/catalogo.db`, `nueva/ESME-V3-MAESTRO.md`, `nueva/absorcion/radar-2026-11-26/RADAR.md`, `nueva/absorcion/radar-2026-11-28/MAPA-ESCALADA.md`, `nueva/absorcion/radar-universal-2026-11-28/MATRIZ-TOTAL-IA.md`, `nueva/absorcion/horizonte-sin-techo-2026-11-28/HORIZONTE-SIN-TECHO.md`, `nueva/absorcion/navegador-y-adn-2026-11-29/ESTUDIO-NAVEGADOR-Y-ADN.md`, `nueva/absorcion/navegador-y-adn-2026-11-29/estudio.json`.

## Ronda 11: Navegador Agéntico 4-Peldaños y ADN Visual React 19 «Atmósfera + Instrumento» (29-nov-2026)
- **Dependencias nuevas de npm en producción o desarrollo:** **`0`** (tanto en `nueva/harness/package.json` como en `nueva/esme/package.json`, reutilizando React 19.3, Tailwind v4, `motion`, `cmdk`, `vaul`, `lucide-react`, `@lobehub/icons-static-svg` y `@fontsource-variable/{bricolage-grotesque,geist,geist-mono}` ya instalados).
- **Licencias copyleft fuertes enlazadas (`AGPL-3.0`/`GPL`):** **`0`**. Se documentan explícitamente las alertas **`AGPL-3.0`** de `BrowserOS` y `Lightpanda` (solo ideas o conexión CDP externa opcional del usuario, 0 código copiado ni enlazado).

| Proyecto / Estándar (Ronda 11) | Licencia | URL | Uso o invariante clean-room en Esme v3 | Módulo / Carpeta verificada en disco |
|---|---|---|---|---|
| **WebMCP** (W3C Web Machine Learning CG) | Especificación comunitaria abierta W3C | https://github.com/webmachinelearning/webmcp | Contrato clean-room Peldaño 0 (`document.modelContext.registerTool`) validado con `validador-pi-schema.ts` (0 `eval`), capacidades `WIT`/`seL4` y `RevisorCiego` + Mandato Ed25519 | `nueva/absorcion/navegador-y-adn-2026-11-29/ESTUDIO-NAVEGADOR-Y-ADN.md`, `src/ecosistema/validador-pi-schema.ts`, `src/capacidades-wit/motor-capacidades.ts`, `src/organismo/revisor-ciego-y-mandatos.ts` |
| `vercel-labs/agent-browser` | Apache-2.0 | https://github.com/vercel-labs/agent-browser | Patrón Peldaño 1 de destilación de árbol de accesibilidad a referencias `@e1..@eN` con alta compresión (implementación propia reforzada contra nodos ocultos e inyección) | `nueva/absorcion/navegador-y-adn-2026-11-29/ESTUDIO-NAVEGADOR-Y-ADN.md`, `src/investigacion/puente-navegador-pc.ts` |
| `pinchtab/pinchtab` | MIT | https://github.com/pinchtab/pinchtab | Referencia de presupuesto compacto (~800–1200 tokens/página) en snapshots AX/legibilidad (descartando modos *stealth* / evasión anti-bot) | `nueva/absorcion/navegador-y-adn-2026-11-29/ESTUDIO-NAVEGADOR-Y-ADN.md` |
| `lightpanda-io/browser` (`Lightpanda`) | **AGPL-3.0** (solo endpoint CDP externo opcional; **0 código copiado ni enlazado**) | https://github.com/lightpanda-io/browser | Referencia de motor headless sin Chromium invocable únicamente como servidor CDP externo opcional instalado aparte por el usuario | `nueva/absorcion/navegador-y-adn-2026-11-29/ESTUDIO-NAVEGADOR-Y-ADN.md` |
| `servo/servo` y `DioxusLabs/blitz` | MPL-2.0 (`Servo`) / MIT OR Apache-2.0 (`Blitz`) | https://github.com/servo/servo · https://github.com/DioxusLabs/blitz | Referencia de motores web en Rust ligeros opcionales para lectura/extracción sin peso Chromium | `nueva/absorcion/navegador-y-adn-2026-11-29/ESTUDIO-NAVEGADOR-Y-ADN.md` |
| `anomalyco/browse` (`@opencode/browse`) | MIT | https://github.com/anomalyco/browse | Patrón de puente local CDP/MCP sobre navegador real del usuario reforzado con `GrupoPestanasAgente`, capacidades y `traspasarAHumano` | `nueva/absorcion/navegador-y-adn-2026-11-29/ESTUDIO-NAVEGADOR-Y-ADN.md`, `src/rutinas/bandeja-decisiones.ts` |
| `bytedance/UI-TARS` y `web-infra-dev/midscene` | Apache-2.0 (`UI-TARS`) / MIT (`Midscene`) | https://github.com/bytedance/UI-TARS · https://github.com/web-infra-dev/midscene | Contrato clean-room Peldaño 3 de fallback multimodal acotado al viewport (solo `<canvas>`/WebGL) con compilación determinista 0 `eval` | `nueva/absorcion/navegador-y-adn-2026-11-29/ESTUDIO-NAVEGADOR-Y-ADN.md` |
| `FellouAI/eko` y `microsoft/magentic-ui` + `Fara-7B` | MIT | https://github.com/FellouAI/eko · https://github.com/microsoft/magentic-ui | Referencias de co-planificación humana, guardas de acción y flujos declarativos multi-paso (sin copiar código cerrado de la app `Fellou`) | `nueva/absorcion/navegador-y-adn-2026-11-29/ESTUDIO-NAVEGADOR-Y-ADN.md` |
| **Dither Orb** (`@aadixc0de`) | MIT | `nueva/exploracion/ia-distinta/dither-orb.png` | Inspiración clean-room para esfera de presencia tramada en puntos con 8 estados semánticos y 0 % CPU en reposo | `nueva/exploracion/ia-distinta/dither-orb.png`, `nueva/esme/package.json` |
| `yt-dlp` (`/usr/bin/yt-dlp` `2026.03.17`) | **Unlicense / Public Domain** upstream (subproceso CLI externo opcional, **0 enlazado, 0 redistribución**) | https://github.com/yt-dlp/yt-dlp | Extracción solo de subtítulos (`--skip-download --write-sub --write-auto-sub`, `execFile` sin shell, `--`, solo `https://` anti-SSRF) para absorber vídeos/charlas con citas `[MM:SS]` | `nueva/absorcion/navegador-y-adn-2026-11-29/ESTUDIO-NAVEGADOR-Y-ADN.md` |

## Rechazos Documentados (Seguridad, Licencias y Obsolescencia)
Para garantizar trazabilidad legal y de seguridad, los siguientes mecanismos evaluados en la auditoría limpia fueron **rechazados explícitamente**:

| Patrón / Proyecto rechazado | Categoría | Motivo del rechazo en Esme |
|---|---|---|
| **Enlazado o copia de `BrowserOS`/`neo` (`AGPL-3.0`) o `Lightpanda` (`AGPL-3.0`)** | Licencia (Copyleft fuerte en red) | Tanto `browseros-ai/BrowserOS` como `lightpanda-io/browser` están licenciados bajo **GNU AGPL-3.0**; copiar o enlazar su código contaminaría Esme en despliegues de red/Faro. De `BrowserOS` solo se toman ideas clean-room y `Lightpanda` únicamente se contempla como endpoint CDP externo opcional del usuario. |
| **Evasión anti-detect / anti-bot (`Camoufox` anti-detect, modos *stealth* de `Pinchtab`)** | Seguridad / Cumplimiento | Prohibido falsificar huellas para burlar CAPTCHAs, desafíos Turnstile o controles anti-bot; Esme opera con identidad honesta y transfiere control al humano (`traspasarAHumano`) ante cualquier muro de autenticación, passkey o desafío. |
| **Enlazado o copia de código copyleft (`seL4` GPL-2.0, `KiCad` GPL-3.0, `Blender` GPL-2.0+, `FreeCAD` LGPL-2.1+)** | Licencia (Copyleft) | Para mantener el núcleo de Esme libre de contagio GPL/LGPL, `seL4` se usa exclusivamente como referencia teórica de capacidades y `kicad-cli`/`Blender`/`FreeCAD`/`ffmpeg` solo se invocan como subprocesos CLI externos opcionales del usuario. |
| **Imports WASI de autoridad ambiental (`wasi:sockets/*`, `wasi:cli/environment`, `wasi:filesystem/preopens`, `include` de worlds ajenos)** | Seguridad (Escape / SSRF) | Conceden acceso global a red, variables de entorno o sistema de archivos al componente `.wasm`. `contrato-wit-wasi.ts` los bloquea en modo default-deny. |
| **MCP `sampling/createMessage` (`SEP-2577`)** | Obsolescencia / Seguridad | Oficialmente deprecado en MCP `2026-07-28`; inversión de control insegura que expone cuota del usuario a servidores MCP de terceros. `servidor-mcp-esme.ts` lo rechaza de forma explícita. |
| **Crates de workspace/UI de `zed-industries/zed` (`GPL-3.0`)** | Licencia (Copyleft) | Aunque el crate base `gpui` es Apache-2.0, las capas superiores de aplicación/workspace del monorepo Zed son `GPL-3.0`; se evita cualquier copia o enlace para prevenir contagio de licencia. |
| **`CherryHQ/cherry-studio` (`GNU AGPL-3.0`)** | Licencia (Copyleft fuerte) | Exige licencia comercial aparte a partir de >10 usuarios u obliga a liberar derivados en red; se rechaza cualquier copia de código para mantener Esme libre de contagio AGPL. |
| **Modelos preentrenados de `dscripka/openWakeWord` (`CC BY-NC-SA 4.0`)** | Licencia (No Comercial) | Aunque el código es Apache-2.0, los pesos preentrenados llevan cláusula no comercial (`NC`); se descartan de la distribución comercial de Esme (alternativa limpia: `sherpa-onnx` Apache-2.0 o modelos propios). |
| **Captura de cookies y credenciales de sesión web (`Orcus`, OAuth de terceros en Gemini CLI / Claude.ai)** | Cumplimiento / Seguridad | Viola las condiciones de los proveedores (riesgo de suspensión de cuentas) y expone credenciales de sesión. Esme solo invoca binarios oficiales sin tocar tokens ni falsear `User-Agent`. |
| **Evasión de CAPTCHAs, desafíos anti-bot o muros de login** | Seguridad / Cumplimiento | Prohibido intentar resolver o eludir reCAPTCHA, hCaptcha, Turnstile, Altcha o HTTP 401/403. `deep-research.ts` y `puente-navegador-pc.ts` se detienen limpiamente y registran el bloqueo. |
| **`claude --bare` en modo suscripción personal** | Compatibilidad / Seguridad | Deshabilita la lectura de sesión OAuth/keychain y exige `ANTHROPIC_API_KEY`; se mantiene prohibido en `ARGUMENTOS_PROHIBIDOS` para proteger el flujo de suscripción de la persona. |
| **`node:vm` como sandbox de Code Mode** | Seguridad (Escape) | `node:vm` no es una frontera de seguridad en Node.js; toda ejecución de scripts generados por LLMs usa exclusivamente QuickJS compilado a WebAssembly (`@earendil-works/pi-codemode`). |
| **Auto-aprobación LLM sin suelo determinista** | Seguridad (Prompt Injection) | Permitir que un clasificador LLM apruebe acciones por sí solo es vulnerable a *prompt injection* en código/salidas. En Esme `asesor-local.ts` cumple un **invariante estrictamente monótono**: solo puede escalar restricción o degradar perfil, jamás debilitar un `denegar` ni desactivar `bwrap`. |
| **Exposición remota pública (`opencode pair --remote`) y GUIs de plugins en el mismo origen** | Seguridad (Red / XSS) | Abrir túneles públicos hacia el servidor local o montar JS de terceros en el mismo origen de `cabina` expondría el token Bearer. Toda UI externa (MCP Apps) exige `GuardiaSuministro` y aislamiento en iframe sin `allow-same-origin`. |
| **Confiar en sandbox por defecto de CLIs externos (`qwen sandbox: none`)** | Seguridad (Aislamiento) | Verificado localmente que `qwen sandbox` arranca en `none` por defecto; todo CLI externo se ejecuta dentro de `AislamientoBwrap` verificado por canarios. |
