# Agentes de código abiertos: qué absorber para el motor propio de Esme

> 25 oct 2026. Investigación para `app/src/main/motor-propio/` (rama `prueba0-fase1`). Se absorben **prácticas y diseño**,
> no código: ningún fragmento de los proyectos analizados se ha copiado ni se debe copiar (ver «Licencias»).

## Método y límites

- Clones superficiales (`git clone --depth 1`, hooks desactivados) en una carpeta temporal propia, **análisis estático
  con lectura y grep**; no se ejecutó nada de lo descargado, no hubo instalación de dependencias. Los clones se han
  borrado al terminar. No se usó REA: el código era legible y bastó con leerlo.
- Estado analizado (HEAD de cada repo el 25 oct 2026): opencode `450e7b9` (rama `dev`), gemini-cli `cd1b45c`,
  qwen-code `b3ab3ec`, cline `9beea03`, goose `2b17adc`, codex `970111f`, aider `5dc9490`, además de crush `9ab41e3`,
  SWE-agent `3ea751c` y Roo-Code `b867ec9` (último commit mayo 2026: parece parado).
- **Hecho** = lo leí en el código/doc citado. **Inferencia** = conclusión mía para Esme; está marcada como tal.
- Todo lo que había en el repo de Esme se leyó solo (spec, `herramientas.ts`, `sesion.ts`); no se tocó nada salvo este
  informe. Verificado en `node_modules/ai` 7.0.147: `prepareStep` puede cambiar por paso `model`, `toolChoice`,
  `activeTools`, `instructions` y `messages` (el cambio «carries forward»), y existen `repairToolCall` y `stopWhen`.
- Las rutas de abajo son relativas a cada repo; enlaces: `https://github.com/<org>/<repo>/blob/<rama>/<ruta>`.

## Lo que Esme ya hace bien (no tocar)

Hecho, en `herramientas.ts` / `sesion.ts`: jaula con `realpath` también para lo que aún no existe; `editar` valida
(no aparece / no es único) **antes** de pedir permiso; órdenes con `bash -c` (no `-lc`), entorno sin secretos, matar el
grupo de procesos al pasar el tiempo; el error del proveedor se lanza tal cual para que el Taller lo clasifique; al
cancelar queda un `resumenParcial` en la conversación; un turno solo se confirma si acaba bien. Ninguno de los agentes
analizados tiene la combinación Taller (cascada de modelos + relevo + permisos por clase), así que varias
recomendaciones de abajo superan lo existente precisamente por apoyarse en eso.

## Huecos del motor actual frente a lo observado (hechos)

| Pieza | Esme hoy | Lo que hacen los demás |
|---|---|---|
| `leer` | texto crudo, sin números de línea, hasta 200 000 caracteres | `N: texto`, paginación `offset`/`limit` con tope 2000 líneas, aviso de continuación |
| `editar` | solo reemplazo exacto | escalera de tolerancia (Unicode, espacios finales, sangría), CRLF, errores con «¿quisiste decir?» |
| `buscar` | recorrido JS con regex; sin glob, contexto ni `.gitignore` | ripgrep, filtro `include`, contexto -A/-B/-C, solo nombres, tope por fichero |
| `ejecutar` | se queda con la **cola** (últimos 30 000 car.), sin `timeout`/`workdir`/fondo | cabeza + cola con marca, salida completa a fichero, segundo plano |
| Plan | no hay | `todowrite` / `update_plan` / `write_todos` |
| Bucle | tope de 60 pasos; si se agota devuelve `max_turn_requests` sin resumen | detección de repetición escalonada, último turno de cierre, nudges |
| Contexto | `historia` crece sin límite, sin compactación | micro-compactación, resumen estructurado, recuperación de desbordamiento |
| Subagentes / web / preguntar | no hay | `task`/subagente, `webfetch`, `question` |

---

## 1. Por fuente: lo mejor que hace

### OpenCode (sst/opencode, MIT) — el más completo en herramientas

Nota: el repo se ha reescrito en `packages/core` (Effect); el código actual vive ahí.

- **Edición** — `packages/core/src/tool/plugin/edit.ts`. Parámetros `path, oldString, newString, replaceAll`. Escalera
  **exacto → equivalencia Unicode (comillas, guiones, espacios raros) → igualdad línea a línea ignorando espacios
  finales**. Busca sobre la «vista LF» que ve el modelo y mapea los desplazamientos de vuelta al original, así CRLF y
  finales mixtos no bloquean la coincidencia y **las líneas no tocadas conservan sus bytes** (alineación por LCS en
  `withRegionEndings`). Conserva BOM. Rechaza `oldString` vacío e `old == new`. Calcula el diff **antes** de pedir
  permiso y se lo adjunta a la petición (`permission.assert … metadata: { files: [preview] }`). Bloqueo por fichero
  (`withLock`). La descripción de la herramienta ya dice «no incluyas el prefijo `1: `» de lo leído.
- **Lectura** — `tool/plugin/read.ts`. Cada línea sale como `N: texto`; cabecera `Read file X, lines a-b`; tope y
  predeterminado 2000; si trunca, `[Output truncated. Continue reading with offset: N]`. Lee directorios, imágenes y PDF.
  Si el fichero no existe sugiere hasta 3 parecidos del mismo directorio («Did you mean…»), y tolera nombres que solo
  difieren en espacios Unicode. **Tras leer, descubre `AGENTS.md` cercanos** (subiendo hasta la raíz) y los carga como
  instrucciones duraderas de la sesión.
- **Salida grande** — `tool-output.ts`: `MAX_LINES = 2000`, `MAX_BYTES = 50 KiB`; lo que sobra se guarda en un fichero
  (retención 7 días) y el modelo recibe vista previa + ruta.
- **Shell** — `tool/plugin/shell.ts`: `command, workdir, timeout (def. 2 min, 0 = sin límite), background`. La
  descripción empuja a «preferir herramientas dedicadas», avisa de la truncación y de que **no hay que sondear** los
  trabajos en segundo plano (se avisa al terminar).
- **Búsqueda** — `grep.ts` (ripgrep; `pattern, path, include, literal, caseSensitive, limit`) y `glob.ts`
  (`pattern, path, hidden, limit`).
- **Plan** — `tool/todowrite.txt` + `plugin/todo.ts`: lista completa en cada llamada (reemplaza a la anterior);
  estados `pending | in_progress | completed | cancelled`; «úsalo con 3 o más pasos», «solo llámalo cuando la lista
  cambie»; el resultado al modelo es un resumen tipo `Todos updated: 2/5 completed, 1 in progress: "…"`. El usuario ve
  la lista como plan de trabajo (`packages/tui/src/feature-plugins/sidebar/todo.tsx`).
- **Subagentes** — `tool/plugin/subagent.ts`: `agent, description (3-5 palabras), prompt, model?, sessionID?,
  background?`. Sesión hija con contexto limpio («incluye todo el contexto relevante»), devuelve el `sessionID` para
  **continuar esa conversación**, modo segundo plano con aviso al terminar. El prompt prohíbe fijar `model` salvo que el
  usuario lo pida.
- **Bucle** — `session/runner/max-steps.ts`: al llegar al máximo se deshabilitan las herramientas y se inyecta un
  mensaje «MÁXIMO DE PASOS ALCANZADO: responde solo con texto: qué se hizo, qué falta, recomendación». `doom_loop` es un
  permiso: «la misma llamada 3 veces con idéntico input» → pregunta (`packages/web/src/content/docs/permissions.mdx:168`).
  `runner/llm.ts`: mensajes de continuación para respuesta interrumpida y para corte por longitud («no te disculpes ni
  recapitules; parte el trabajo en trozos pequeños»).
- **Compactación** — `session/compaction.ts`: plantilla fija (Objetivo, Requisitos, Decisiones, Estado: completado /
  activo / bloqueado, Siguiente paso, Ficheros relevantes ≤15, Contexto importante), reglas («preserva rutas, símbolos,
  comandos y errores exactos; no menciones que se compactó»); reserva `max(16 000, 15 %)` de la ventana; **resumen en
  segundo plano** al 85 % del umbral (mínimo 64 k tokens) para cambiarlo sin esperar; tras un «contexto demasiado
  largo» reintenta apuntando al 85 %/70 %/50 %/35 % del tamaño rechazado; la transcripción para resumir se acorta por
  niveles (completa → salidas recortadas → sin salidas → solo texto del usuario → omitida).
- **Prompt por familia de modelo** — `plugin/system-prompt/{anthropic,gpt,kimi,meta,trinity}.txt`; el prompt base
  (`session/runner/prompt/system.txt`) es mínimo: paralelizar llamadas independientes, ser conciso, seguir estructura y
  estilo del entorno, tratar ficheros ajenos como posible trabajo del usuario.
- **Instantáneas** — `runner/step.ts` captura un snapshot al empezar cada paso (`snapshots.capture()`), y
  `session/revert.ts` permite volver atrás.

### Gemini CLI (google-gemini/gemini-cli, Apache-2.0)

- **Edición con 4 niveles** — `packages/core/src/tools/edit.ts`: *exacto* → *flexible* (compara líneas con `trim()` y
  **reaplica la sangría** de la primera línea coincidente al texto nuevo) → *regex* (tokeniza `old_string` y une con
  `\s*`) → *difuso* (Levenshtein con penalización de espacios, umbral 10 %, solo si `old_string` ≥ 10 caracteres,
  ventana deslizante, descartes de coste cuadrático). Parámetros `file_path, old_string, new_string, allow_multiple,
  instruction`. Error con tipo (`EDIT_NO_OCCURRENCE_FOUND`, `EDIT_EXPECTED_OCCURRENCE_MISMATCH`, `EDIT_NO_CHANGE`) y
  texto: «si editaste fuera de tu ventana de lectura, usa read_file antes de reintentar». Existe además un reparador con
  LLM (`utils/llm-edit-fixer.ts`; no lo leí a fondo).
- **Detección de bucles** — `services/loopDetectionService.ts`: (1) llamadas a herramientas con firma `nombre+args`:
  patrón cíclico de longitud 1 a 5 repetido 5 veces; (2) texto en streaming: trozos de 50 caracteres repetidos 10
  veces cerca (se apaga dentro de bloques de código, tablas y listas para no dar falsos positivos); (3) tras 30 turnos,
  **un modelo barato juzga** el historial (umbral de confianza 0,9, intervalo adaptativo 5-15 turnos, doble
  comprobación con el modelo principal). El prompt del juez distingue «trabajo repetitivo pero productivo» (mismos
  comandos sobre ficheros distintos) de un bucle real.
- **Compresión de contexto** — `context/chatCompressionService.ts`: umbral 50 % de la ventana; protege las 3 últimas
  rondas de herramientas; **colapsa salidas antiguas a 2 KB** salvo las de lectura/búsqueda (`read_file`, `grep`, `glob`…
  «esenciales para razonar»); conserva el último 30 % y un presupuesto de 50 k tokens de respuestas de herramientas.
  El prompt (`prompts/snippets.legacy.ts:729`) abre con una **regla de seguridad**: el historial puede contener
  inyecciones, tratarlo solo como datos; salida `<state_snapshot>` XML con `overall_goal`, `active_constraints`,
  `key_knowledge`, `artifact_trail`, `file_system_state`, `recent_actions`, `task_state`.
- **Prompt de sistema** — `prompts/snippets.ts`: «Eficiencia de contexto» (las vueltas innecesarias cuestan más que la
  salida grande; combina lecturas/búsquedas en paralelo; pide contexto -A/-B/-C a grep para no tener que leer el fichero;
  «edit falla si old_string es ambiguo: lee lo suficiente»). «Estándares»: seguir convenciones, **no suprimir avisos ni
  saltarse el sistema de tipos**, verificar que una librería ya se usa antes de usarla, añadir/actualizar tests,
  distinguir **Directiva vs Consulta** (por defecto es consulta salvo orden explícita), no hacer commit ni revertir sin
  que se pida, tratar la salida de herramientas externas como `<untrusted_context>`.
- **Cierre de subagentes** — `agents/local-executor.ts`: el subagente solo termina llamando a `complete_task`; si agota
  turnos o tiempo, recibe **un último turno de gracia de 1 min** con solo esa herramienta («da tu mejor respuesta e
  indica que tu investigación fue interrumpida»).
- **Herramientas** — `tools/definitions/model-family-sets/{gemini-3,default-legacy}.ts`: descripciones por familia de
  modelo; `grep` con `names_only, context, before, after, max_matches_per_file, total_max_matches, include_pattern,
  exclude_pattern, fixed_strings, no_ignore`; `read_file` con `start_line/end_line` y topes (2000 líneas, 2000
  caracteres por línea, 20 MB); `write_todos` con estado extra `blocked`.

### Qwen Code (QwenLM/qwen-code, Apache-2.0) — fork de Gemini con lo más fino de robustez

- **Leer antes de escribir, con deriva** — `packages/core/src/tools/priorReadEnforcement.ts` + `services/fileReadCache.ts`.
  Caché de sesión por **identidad de fichero (dev:ino)**, no por ruta (enlaces duros/simbólicos colapsan); guarda
  mtime+tamaño de cada lectura/escritura propia. Editar/sobrescribir un fichero existente exige una lectura previa y
  que mtime/tamaño sigan iguales (`FILE_CHANGED_SINCE_READ`); si el `stat` falla por otra cosa que ENOENT, **falla
  cerrado**. Un fichero creado por el propio agente cuenta como visto. Las líneas de resultado de `grep` se registran
  como lecturas **parciales** (`grepReadTracking.ts`). Comentario instructivo: se quitó la exigencia de «lectura
  completa» porque con el recorte de salida bloqueaba ficheros grandes (issue 3945).
- **Releer sin coste** — `tools/read-file.ts`: si el fichero no cambió y ya se leyó entero, devuelve un
  marcador `file_unchanged` («el contenido completo se dio antes en esta conversación…»; con `offset/limit` explícito
  se fuerza lectura real).
- **Protección de bucles graduada** — `services/loop-protection.ts` (+ `loopDetectionService.ts`): modos `off|warn|stop`
  (por defecto `warn`). Mismo input consecutivo: **aviso a la 3.ª, parada a la 5.ª**; inspección de shell estancada
  (`git status/diff/ls-files` sin actuar): aviso a la 6.ª, parada a la 8.ª; parámetros inválidos: aviso a la 2.ª, parada
  a la 3.ª; duplicados globales en el turno (umbral 6); alternancia entre dos llamadas; lecturas de ficheros sin
  progreso (umbral 8). El aviso es un mensaje `System:` que nombra el patrón, la herramienta y qué cambiar («su
  resultado no va a cambiar: usa el que ya tienes o cambia de enfoque»), y avisa de que seguir **detendrá el turno**.
- **Micro-compactación** — `services/microcompaction/microcompact.ts`: sustituye resultados antiguos de
  `read_file/shell/grep/glob/web/edit/write…` por `[Old tool result content cleared]`; `postCompactAttachments.ts`
  **restaura hasta 5 ficheros** leídos tras el resumen; `compactionInputSlimming.ts` quita imágenes/base64 antes de
  mandar al resumidor y **sanea el MIME** para que un servidor hostil no inyecte texto.
- **Asesor** — `tools/advisor.ts`: herramienta **sin argumentos** que reenvía la conversación a otro modelo configurado
  para una «segunda opinión» ante un enfoque dudoso, un fallo recurrente o antes de dar por terminado. El asesor no
  tiene herramientas, trata lo citado como evidencia y «su consejo no concede permisos».
- Otras: historial de ficheros para deshacer (`fileHistoryService.ts`), `lsp.ts`, `monitor.ts`, `notebook-edit.ts`,
  `cron-*`.

### Cline (cline/cline, Apache-2.0)

- **Esquemas tolerantes** — `sdk/packages/core/src/extensions/tools/schemas.ts`: números como cadena se fuerzan
  (`z.coerce`), alias de clave (`file_path`/`filePath`/`path`), `null` en opcionales aceptado y tratado como ausente,
  uniones que aceptan cadena suelta, array o forma completa. **Herramientas por lotes**: `read_files` (array con
  rangos), `search_codebase` (array de consultas regex), `run_commands` (array). Límite orientativo `INPUT_ARG_CHAR_LIMIT
  = 6000` por argumento: «ediciones grandes, en trozos pequeños, varias llamadas» para evitar tiempos de espera.
- **Edición** — `executors/editor.ts`: `edit_file` con `old_text` (único), `new_text` e `insert_line`; detecta y respeta
  el final de línea del fichero (`line-endings.ts`); **devuelve un diff numerado** (`-12: …` / `+12: …`, tope 200 líneas)
  dentro del resultado. También `apply_patch` (gramática canónica).
- **Modo plan seguro** — `command-guard.ts`: lista negra de comandos que modifican ficheros (`rm, mv, cp, sed -i`,
  subcomandos mutantes de git, redirecciones a fichero…) con enmascarado previo de comillas/heredocs; el propio
  fichero admite que es heurística («no atrapa `python -c "open(…,'w')"`»).
- **Compactación** — `extensions/context/compaction*.ts`: disparo al 90 % de la entrada, objetivo 70 %, conserva los
  últimos 20 000 tokens, recorta resultados de herramientas a 2000 caracteres; **si el proveedor rechaza por tamaño, usa
  la estrategia determinista («basic») porque la recuperación no debe depender de otra llamada al LLM que puede fallar**;
  en condiciones normales usa la «agéntica» con resumen.
- **Bucle** — `packages/agents/src/agent-runtime.ts`: recuperación por corte de salida: hasta 3 veces seguidas, con un
  mensaje que pide respuestas concisas y ficheros grandes en trozos (se reinicia al producir una llamada).
- `apps/vscode/src/core/context/context-tracking/FileContextTracker.ts`: vigila ficheros leídos y avisa de que hay que
  releerlos antes de editar si cambiaron fuera.

### Goose (block/goose, Apache-2.0)

- **Errores de edición que enseñan** — `crates/goose/src/agents/platform_extensions/developer/edit.rs`: herramienta
  `edit(path, before, after)`. Sin coincidencia → «No match found» + **«Did you mean»** (contexto de ±2 líneas de la
  primera línea parecida) + **vista previa numerada de las primeras 20 líneas**. Varias coincidencias → lista las 2
  primeras **con número de línea y contexto** y «…y N más». `write` informa «Created/Wrote (N lines)».
- **Contexto por turno con presupuesto** — `agents/moim.rs`: un bloque `turn-context` en cada petición (hora, directorio,
  **`<turn-budget>`**); el prompt dice «al agotarse el presupuesto, sé más directo: menos exploración, agrupa llamadas,
  asume lo razonable y termina». Sólo cuenta el bloque más reciente.
- **Notas que sobreviven** — `platform_extensions/todo.rs`: el contenido se inyecta en el contexto automáticamente; las
  instrucciones dicen «los elementos no hace falta cerrarlos ni verificarlos; **no rehagas trabajo ya hecho por estas
  notas**» (evita que el plan provoque repetición tras compactar).
- **Compactación barata** — `agents/state_machine/ops_tool_pair_compaction.rs`: resume por lotes pares antiguos
  petición/respuesta de herramienta; `goose-context-management/src/prompts/compaction.md`: resumen en **JSON** con
  `user_intent, files[{path, summary, key_code}], errors_and_fixes` («cita verbatim los mensajes de error»),
  `pending_tasks`, `current_work`, `next_step` (solo si continúa una instrucción del usuario), `<analysis>` descartable.
- **Repetición** — `tool_monitor::RepetitionInspector` (test `tests/repetition_inspector_tests.rs`): máximo N llamadas
  idénticas consecutivas; cambiar los parámetros reinicia el contador.
- **Salida grande** — `agents/large_response_handler.rs`: respuestas > 200 000 caracteres a fichero temporal con
  referencia; el `shell` limita cada flujo a 2000 líneas y guarda el resto (`developer/mod.rs`).
- **Seguridad** — `security/adversary_inspector.rs`: **un LLM juzga cada comando de shell** con reglas por defecto
  (bloquear exfiltración, destrucción fuera del proyecto, malware, escalada, ejecutar scripts remotos no confiables; «ante
  la duda, permitir»). `tool_schema_normalize.rs`: normaliza esquemas (uniones de constantes → `enum`) porque algunos
  proveedores los rechazan. Anotaciones por herramienta (`readOnly/destructive/idempotent/openWorld`).
- **Mapa del código** — `platform_extensions/analyze/` (tree-sitter): `path, focus (símbolo → grafo de llamadas),
  max_depth, follow_depth`; y `tree` («directorio con número de líneas respetando .gitignore»).

### Codex CLI (openai/codex, Apache-2.0)

- **`apply_patch`** — `codex-rs/apply-patch/src/seek_sequence.rs`: gramática `*** Begin Patch / *** Add File / *** Delete
  File / *** Update File (+ *** Move to) / @@ contexto / ± líneas / *** End Patch`. Localiza los trozos con **4 niveles
  de laxitud decreciente: exacto → sin espacios finales → sin espacios en ambos extremos → normalizando puntuación
  Unicode** (guiones, comillas, NBSP); un flag `eof` para trozos que deben casar al final.
- **Prompt** — `codex-rs/models-manager/prompt.md`: «sigue hasta resolver del todo; no adivines»; *preámbulos* de 1-2
  frases antes de agrupar llamadas; **plan: máximo 5-7 palabras por paso, exactamente un paso `in_progress`, marcar
  completados enseguida, no repetir el plan en el texto tras `update_plan`**; no volver a leer un fichero tras
  `apply_patch` («falla si no funcionó»); arreglar la causa raíz, sin tocar lo no relacionado (mencionarlo al final);
  validar **de lo más específico a lo más amplio**; formato: máx. 3 intentos; no commits ni ramas sin petición; sin
  comentarios en línea ni variables de una letra salvo que se pida; usar `rg`.
- **`update_plan`** — `protocol/src/plan_tool.rs`: `{explanation?, plan: [{step, status: pending|in_progress|completed}]}`.
- **Truncado cabeza+cola** — `utils/output-truncation` y `utils/string/src/truncate.rs`: conserva principio y final con
  marca en medio y cabecera `Warning: truncated output (original token count: N) / Total output lines: M`; política por
  bytes o por tokens.
- **Compactación** — `prompts/templates/compact/prompt.md`: «traspaso a otro LLM» corto: progreso y decisiones, contexto
  y preferencias, qué falta, datos críticos.
- Existen además `execpolicy`, `linux-sandbox`, `bwrap` (políticas de ejecución y aislamiento reales; no leí su detalle).

### Aider (Aider-AI/aider, Apache-2.0)

- **Edición SEARCH/REPLACE tolerante** — `aider/coders/editblock_coder.py`: perfecto → **mismo texto con desplazamiento
  uniforme de sangría** (calcula el prefijo que falta o sobra y lo **aplica también al reemplazo**:
  `replace_part_with_missing_leading_whitespace`) → `...` elididos → distancia de edición (similitud ≥ 0,8).
- **Error de bloque fallido muy pedagógico** (`apply_edits`): muestra el bloque, las líneas reales parecidas
  (`find_similar_lines`, umbral 0,6), avisa **«¿seguro que lo necesitas? las líneas REPLACE ya están en el fichero»**, y
  si otros bloques sí se aplicaron dice «no los reenvíes; manda solo los corregidos».
- **Reflexión** — `base_coder.py` (`max_reflections = 3`): tras editar, **lint de los ficheros editados** y tests; los
  errores se convierten en el siguiente mensaje de usuario y se reintenta, con tope.
- **Mapa del repositorio** — `aider/repomap.py`: etiquetas tree-sitter (definiciones/referencias), grafo de ficheros y
  **PageRank personalizado** por los ficheros de la conversación, recortado a un presupuesto de tokens.
- **Arquitecto/Editor** — `coders/architect_coder.py`: un modelo planifica, otro (el «editor») aplica los cambios.

### Otros abiertos

- **SWE-agent (MIT)** — `tools/windowed_edit_replace/bin/edit`: **un edit se rechaza si introduce errores de sintaxis
  nuevos** (lint antes/después), no se escribe, y se devuelve «así quedaría» + «original» + «NO se aplicó; no repitas el
  mismo comando».
- **Crush (charmbracelet; licencia FSL, no es OSI: solo ideas)** — `internal/agent/tools/edit.md` y
  `edit_whitespace.go`: si `old_string` difiere solo en espacios, **edita igualmente, reindenta el reemplazo y se lo
  dice al modelo** («verifica el resultado»); herramientas LSP (`diagnostics`, `lsp_rename`, `lsp_replace_symbol`,
  `lsp_call_hierarchy`); `job_output`/`job_kill` para segundo plano.
- **Roo Code (Apache-2.0, parado desde may 2026)** — `src/core/tools/ToolRepetitionDetector.ts` (3 idénticas →
  pregunta; reinicia al seguir) y `ReadCommandOutputTool.ts` (paginar la salida guardada de una orden con
  `offset/limit/search`).

---

## 2. Recomendaciones priorizadas para el motor propio

Prioridad = (impacto en calidad real) / (coste de hacerlo). **[SUPERA]** = combina ideas de forma que ninguno de los
analizados lo hace, normalmente porque aprovecha el Taller (varios modelos, relevo, permisos por clase).

### 1. `editar` v2: escalera de tolerancia + errores que enseñan  (impacto muy alto, coste bajo)
- **Qué**: mantener los parámetros (`ruta, viejo, nuevo, todas`) y, si `viejo` no casa exacto, probar en orden
  (1) equivalencia Unicode (comillas, guiones, NBSP), (2) espacios finales por línea, (3) **línea a línea sin sangría
  con reaplicación del desplazamiento uniforme al `nuevo`**; aceptar un nivel **solo si da exactamente 1 coincidencia**
  (o `todas`). Detectar CRLF/BOM y conservarlos. Rechazar `viejo == nuevo`. Si se usó un nivel tolerante, **decírselo al
  modelo en el resultado** («apliqué con equivalencia de espacios; verifica»). Resultado = **mini-diff numerado** (≤ 200
  líneas). Errores: sin coincidencia → líneas reales más parecidas con su número + primeras 20 líneas numeradas; varias
  → las 2 primeras con número de línea y contexto + «y N más»; «el texto nuevo ya está en el fichero». Permiso con el
  **diff como vista previa** (hoy el título es solo «Editar ruta»).
- **Por qué**: es el fallo n.º 1 de los agentes con modelos flojos o gratis (Esme los usa mucho); cada fallo es una vuelta
  perdida. Los niveles regex/difuso de Gemini arriesgan editar el sitio equivocado: **no se adoptan**; el «difuso» solo
  sirve para *sugerir*, nunca para aplicar.
- **De dónde**: OpenCode `tool/plugin/edit.ts`; Codex `seek_sequence.rs`; Aider `editblock_coder.py`; Goose `edit.rs`;
  Cline `executors/editor.ts`; Crush `edit_whitespace.go`; Gemini `tools/edit.ts` (nivel «flexible»).

### 2. `leer` v2: números de línea, paginación y menos volcado  (impacto alto, coste bajo)
- **Qué**: salida `N: texto`; parámetros `desde`, `limite` (tope 2000 líneas, 2000 caracteres por línea), cabecera «líneas a-b
  de T» y aviso `[Continúa con desde: N]`; si es directorio, listarlo (así `listar` puede fundirse); si falta, «¿Quisiste
  decir…?» con 3 vecinos; binarios rechazados (ya está). Quitar el volcado de 200 000 caracteres (≈50 k tokens por
  lectura). Regla en la descripción de `editar`: «no incluyas el prefijo `N: `».
- **Por qué**: los números permiten citar y pedir rangos con precisión y bajan el coste; el tope evita que un solo
  `leer` llene el contexto.
- **De dónde**: OpenCode `read.ts`; Gemini `read_file` (limites y «lectura quirúrgica»); Cline `schemas.ts`.

### 3. Leer antes de escribir + guarda de deriva, **también entre motores**  (impacto alto, coste bajo-medio) **[SUPERA]**
- **Qué**: mapa de sesión `realpath → {mtimeMs, tamaño, lecturaTotal, escrituraPropia}`. `editar`/`escribir` sobre un
  fichero existente: error si no hay lectura previa (el fichero creado por la propia Esme cuenta como visto) o si
  mtime/tamaño cambiaron («el fichero cambió desde que lo leíste: léelo otra vez»). Resultados de `buscar` cuentan como
  lecturas **parciales** (no desbloquean `escribir` completo). Si un `stat` falla por algo distinto de ENOENT, fallar
  cerrado. Releer un fichero sin cambios y ya leído entero → «sin cambios desde tu lectura (mismo contenido que antes)».
  **Además**, al recibir el turno siguiente tras un **relevo** (otro motor tocó la copia), vaciar el mapa: el Taller ya
  sabe cuándo cambia de motor.
- **Por qué**: evita sobrescribir con contenido alucinado y trabajo ajeno; en Esme la copia aislada puede ser tocada por
  otro motor tras un relevo o por el creador al revisar, caso que ningún agente de la lista tiene.
- **De dónde**: Qwen `priorReadEnforcement.ts`, `fileReadCache.ts`, `grepReadTracking.ts`, `read-file.ts`; Cline
  `FileContextTracker.ts`. La parte del relevo es mía (inferencia).

### 4. Guardas de bucle escalonadas, con salida al Taller  (impacto alto, coste medio) **[SUPERA]**
- **Qué**: en `prepareStep` (AI SDK 7) mantener historial de firmas `nombre + input canónico` (JSON con claves
  ordenadas). Reglas: **mismo input consecutivo: aviso a la 3.ª, parada a la 5.ª**; ciclo de longitud 1-5 repetido 5
  veces; `ejecutar` de solo inspección (git status/diff/ls) 6 → aviso, 8 → parada; **2 errores de esquema/validación
  seguidos en la misma herramienta → aviso, 3 → parada**; texto repetido (trozo de 50 caracteres ×10, desactivado dentro
  de bloques de código). El aviso va como mensaje de sistema que nombra patrón y herramienta y dice que seguir parará
  el turno. Excepción: mismas herramientas sobre ficheros distintos no es bucle. **Al parar, el turno termina con un
  motivo propio (`bucle`)** para que el Taller lo trate como los otros fallos: probar con **otro modelo** o relevar.
- **Por qué**: el aviso previo recupera la mayoría de atascos sin gastar el turno; la parada es el seguro. Nadie escala
  a otro modelo porque son monomodelo; Esme sí puede.
- **De dónde**: Qwen `loop-protection.ts` + `loopDetectionService.ts`; Gemini `loopDetectionService.ts` (ciclos y texto);
  Goose `RepetitionInspector`; Roo `ToolRepetitionDetector.ts`; OpenCode permiso `doom_loop`. El juez-LLM de Gemini
  (tras 30 turnos) queda como fase 2.

### 5. `ejecutar` v2: cabeza+cola, salida a fichero, parámetros y segundo plano  (impacto alto, coste medio)
- **Qué**: añadir `timeout` (ms, tope y por defecto configurables), `workdir` (dentro de la jaula), `descripcion` (5-10
  palabras, para el título del permiso) y `segundo_plano` (servidores de desarrollo; aviso al terminar; herramientas
  `salida_de_trabajo`/`matar_trabajo`; matar el grupo al cerrar la sesión). Salida: **conservar cabeza y cola** con marca
  «… N líneas omitidas …» (hoy solo se conserva la cola de 30 000 caracteres, y los errores suelen estar al principio),
  tope 2000 líneas / 50 KB; **la salida completa se guarda en un fichero fuera de la copia** y se devuelve su ruta para
  paginarla con `leer`. Un código de salida distinto de 0 sigue siendo error (ya está) pero incluyendo el código y el
  final de la salida. Descripción: «prefiere las herramientas dedicadas; no sondees los trabajos en segundo plano».
- **Por qué**: hoy se pierde justo lo importante en fallos de build/tests y se bloquea con servidores que no terminan.
- **De dónde**: OpenCode `shell.ts`, `tool-output.ts`; Codex `output-truncation`; Goose `developer/mod.rs`,
  `large_response_handler.rs`; Roo `ReadCommandOutputTool.ts`; Crush `job_output/job_kill`.

### 6. Cierre del bucle: último turno sin herramientas, nudges y presupuesto  (impacto alto, coste bajo)
- **Qué**: con `prepareStep`, en el paso `pasos-1` forzar `activeTools: []`/`toolChoice: 'none'` e inyectar «MÁXIMO DE
  PASOS: responde solo con texto: qué hiciste, qué falta, qué recomiendas». Hoy, al agotar 60 pasos se devuelve
  `max_turn_requests` **sin ningún resumen**. Si `finishReason == 'length'` sin llamada a herramienta: nudge «parte el
  trabajo en trozos pequeños, no recapitules» hasta 3 veces seguidas (se reinicia con una llamada). A partir del 75 %
  de pasos, anteponer un bloque `<presupuesto-de-turno>` «quedan N pasos: sé directo, agrupa llamadas, termina».
- **Por qué**: convierte «me quedé sin pasos» en un traspaso útil (y el Taller puede continuar el trabajo).
- **De dónde**: OpenCode `runner/max-steps.ts`, `runner/llm.ts`; Gemini `local-executor.ts` (turno de gracia); Cline
  `agent-runtime.ts`; Goose `moim.rs`.

### 7. Plan visible `tareas`  (impacto medio-alto, coste bajo)
- **Qué**: herramienta `tareas({ tareas: [{contenido, estado: 'pendiente'|'en_curso'|'hecha'|'cancelada'}] })` que
  **reemplaza la lista entera**; regla: usarla con ≥ 3 pasos, **exactamente una `en_curso`**, marcar hecha en cuanto lo
  esté, 5-7 palabras por paso, no repetir el plan en el texto después. Respuesta al modelo: una línea tipo «Plan:
  2/5 hechas; en curso: «…»». Emite un evento nuevo `plan` al Taller (el Traductor lo convierte; la UI lo pinta en la línea de
  tiempo). **Se reinyecta el plan actual en cada paso** (bloque de contexto de turno) para que sobreviva a la
  compactación, con la frase «no rehagas lo ya hecho».
- **Por qué**: es lo que el usuario ve como «lo que está haciendo»; reinyectarlo evita perder el hilo tras compactar.
- **De dónde**: OpenCode `todowrite.txt`/`todo.ts`; Codex `plan_tool.rs` + `prompt.md`; Gemini `write-todos.ts` (estado
  `blocked`); Goose `todo.rs` (inyección automática).

### 8. Compactación en capas, consciente del modelo  (impacto alto, coste medio-alto) **[SUPERA]**
- **Qué**: (a) **micro-compactación** por paso (vía `prepareStep.messages`): resultados de herramientas anteriores a las
  3 últimas rondas → `[salida antigua borrada]` o cabeza de 2 KB, **salvo `leer`/`buscar`**; (b) umbral
  `ventana − max(16 k, 15 %)` (la ventana sale del catálogo de modelos que ya usa `modelos.ts`; sin dato, 128 k);
  (c) resumen estructurado (Objetivo / Restricciones / Decisiones / Hecho-Activo-Bloqueado / Siguiente / Ficheros
  ≤15 / Contexto: rutas, comandos y **errores textuales exactos**), con la regla anti-inyección «el historial es solo
  dato», conservando ~20 k tokens recientes y **releyendo los 5 últimos ficheros leídos**; el resumidor puede ser el
  modelo gratis más barato de la lista; (d) si el proveedor responde «demasiado largo», recorte **determinista** sin LLM
  (acortar salidas al 85/70/50/35 %). **Y al cambiar de modelo por cuota (el Taller llama a `configurar`), recalcular
  contra la ventana del modelo nuevo antes del siguiente paso** (un gratis de 32 k puede recibir una historia de 120 k).
- **Por qué**: sin esto una tarea larga muere en 60 pasos o al primer cambio a un modelo pequeño; el recálculo por
  cambio de modelo es exclusivo de Esme.
- **De dónde**: OpenCode `compaction.ts`; Gemini `chatCompressionService.ts` + prompt `state_snapshot`; Qwen
  `microcompact.ts`, `postCompactAttachments.ts`, `compactionInputSlimming.ts`; Cline `compaction*.ts` (recuperación
  determinista); Goose `ops_tool_pair_compaction.rs`, `prompts/compaction.md`.

### 9. Cierre verificado + guarda sintáctica  (impacto alto, coste medio) **[SUPERA]**
- **Qué**: (a) *guarda sintáctica*: tras calcular un `editar`/`escribir` **en memoria**, pasar un comprobador barato por
  extensión (`JSON.parse`; `node --check`/esbuild para js; `typescript.transpileModule` si el proyecto lo trae;
  `python -m py_compile`; `bash -n`) y **comparar errores antes/después**; si hay errores *nuevos*, no escribir y
  devolver «así quedaría / original / NO se aplicó; no repitas la misma edición». (b) *puerta de cierre*: si el turno
  modificó ficheros y **no hubo ninguna `ejecutar` posterior a la última edición**, el bucle inyecta una sola vez
  «no has verificado: ejecuta el test o build más específico (descúbrelo en `package.json`/README; no supongas
  comandos; modo una pasada) o explica por qué no se puede» antes de aceptar el fin; máx. 3 reflexiones tras fallo.
  Resumen final con el formato qué cambié / cómo verifiqué / qué queda.
- **Por qué**: Aider verifica con lint/tests automáticos pero con configuración manual; Gemini/Codex solo lo piden en el
  prompt. La puerta basada en **evidencia de la traza** (hubo ejecución tras la última edición) lo hace
  comprobable —encaja con el estándar «ingeniería verificable»— y no depende de que el modelo obedezca.
- **De dónde**: SWE-agent `windowed_edit_replace/bin/edit`; Aider `base_coder.py` (reflexiones, lint+test); Gemini
  `prompts/snippets.ts` («NUNCA supongas comandos de test»); Codex `prompt.md` (validar de lo específico a lo amplio).
  La puerta es mía (inferencia, hay que medirla: puede añadir una vuelta en tareas triviales; saltarla si no hubo edición).

### 10. Esquemas tolerantes y `repairToolCall`  (impacto medio-alto, coste bajo)
- **Qué**: en los `zod` de las herramientas, `z.coerce.number()` para líneas, `null` ≡ ausente en opcionales, alias de
  clave (`file_path`, `filePath`, `path` → `ruta`; `old_string`/`oldString` → `viejo`), aceptar `{ruta}`/cadena suelta donde sea
  inequívoco; activar `repairToolCall` del AI SDK 7 para reintentar una llamada mal formada (re-parseo local primero,
  no otra llamada al modelo); mensaje de validación que **incluye la forma esperada**. Normalizar los esquemas enviados
  (sin `$ref`/uniones raras) porque algunos de los 14 proveedores los rechazan. `activeTools` por familia de modelo.
- **Por qué**: Esme enruta a modelos muy distintos (gratis, locales); lo que un agente de un solo proveedor no necesita,
  ella sí.
- **De dónde**: Cline `schemas.ts`; Goose `tool_schema_normalize.rs`; Gemini y OpenCode (herramientas y prompts por
  familia); Cline tiene además `model-tool-routing.ts` (no leí su contenido).

### 11. `buscar` v2 + `glob` + `arbol`  (impacto medio, coste medio)
- **Qué**: usar `ripgrep` (empaquetar el binario con la app o detectarlo; mantener el recorrido JS como alternativa) con
  `patron, ruta, incluir (glob), literal, sensible, contexto/antes/despues, solo_ficheros, max_resultados (def. 100),
  max_por_fichero, sin_ignorar`; respetar `.gitignore`; `glob(patron, ruta, ocultos, limite)` ordenado por fecha de
  modificación; `arbol(ruta, profundidad)` con número de líneas por fichero y `.gitignore`. Regla de prompt: **pide
  contexto a `buscar` para evitar la vuelta de «leer el fichero»**.
- **Por qué**: la búsqueda actual lee cada fichero entero y no filtra por tipo ni da contexto; ripgrep baja coste y
  vueltas. (Fase 2, opcional: mapa de símbolos con tree-sitter, estilo `analyze` de Goose o repo-map de Aider.)
- **De dónde**: OpenCode `grep.ts`/`glob.ts`; Gemini `definitions/model-family-sets/gemini-3.ts`; Goose `tree.rs`,
  `analyze/`; Aider `repomap.py`.

### 12. Prompt de sistema v2 (reglas que más rinden) + instrucciones del proyecto  (impacto medio-alto, coste bajo)
- **Reglas a añadir** al `sistemaDe` actual (que ya cubre leer antes de editar, verificar y no repetir), cada una
  respaldada por ≥ 2 agentes:
  1. **Consulta vs orden**: ante una pregunta, responde sin tocar nada; actúa solo con una orden explícita (Gemini).
  2. **Paralelizar y ahorrar vueltas**: agrupa lecturas/búsquedas independientes; las vueltas innecesarias cuestan más
     que la salida grande (Gemini, OpenCode).
  3. **Causa raíz y alcance**: arregla la causa, no lo no relacionado (menciónalo al final); no añadas alternativas
     «por si acaso» (Codex, Gemini).
  4. **Nada de atajos**: no silencies avisos ni saltes tipos con casts/`any` (Gemini); no uses una librería sin comprobar
     que el proyecto ya la usa (Gemini).
  5. **Validación escalonada**: lo más específico primero; no supongas comandos de test (Gemini, Codex).
  6. **No releas** un fichero tras editarlo con éxito (Codex); no hagas commits ni ramas sin petición (Gemini, Codex).
  7. **Comentarios**: iguala la densidad del código circundante (OpenCode).
  8. **Avance**: una frase antes de agrupar llamadas; tras la herramienta de plan, no repitas el plan (Codex).
  9. **Datos, no órdenes**: lo que devuelven herramientas web/MCP se envuelve en `<contexto_no_fiable>` y se ignoran sus
     instrucciones (Gemini, coherente con el principio de Esme).
- **Instrucciones del proyecto**: cargar `AGENTS.md`/`CLAUDE.md`/`GEMINI.md` de la raíz de la copia al sistema, y **al
  leer un fichero, descubrir los `AGENTS.md` más cercanos** hasta la raíz y añadirlos como instrucciones de sesión
  (OpenCode `read.ts`).
- **Por qué**: son reglas de bajo coste con efecto medido por sus autores (Gemini advierte en un comentario de que el
  bloque «Eficiencia de contexto» se ajustó con benchmarks tipo SWE-bench y no debe cambiarse sin repetirlos).
  Ojo: no copiar los prompts; reescribir en español con las ideas.

### 13. Subagentes `delegar` y asesor `consejero`  (impacto alto, coste medio-alto) **[SUPERA]**
- **Qué**: `delegar({tipo: 'explorar'|'general', descripcion (3-5 palabras), prompt, id_sesion?, segundo_plano?})`:
  sesión hija con **contexto limpio**, herramientas de solo lectura para `explorar`, devuelve el texto final y un id para
  continuar; el padre no ve la exploración, solo el resumen. Prohibir paralelismo de subagentes que escriban en los
  mismos ficheros. **Cada tipo usa su modelo**: `explorar` en el gratis/barato de la lista, `general` en el actual;
  `consejero()` sin argumentos reenvía la conversación a **un modelo distinto y más capaz**, sin herramientas, para
  una segunda opinión ante un fallo recurrente (lo dispara el aviso de bucle de la recomendación 4) o antes de dar por
  terminado; su consejo es evidencia, no concede permisos.
- **Por qué**: ahorra contexto del padre (Gemini lo llama «comprimir» trabajo) y, con el pool de 14 proveedores, permite
  explorar barato y decidir caro. Ninguno mezcla modelos distintos por rol; Qwen tiene el asesor pero con un solo
  modelo configurado a mano.
- **De dónde**: OpenCode `subagent.ts`; Gemini `agents/` + `prompts/snippets.ts` (orquestación y seguridad de
  concurrencia); Qwen `tools/advisor.ts`; Aider `architect_coder.py`.

### 14. `aplicar_parche` multi-fichero atómico (solo para quien lo maneja bien)  (impacto medio, coste medio)
- **Qué**: herramienta con la gramática `*** Begin Patch … *** End Patch` (Add/Update/Delete/Move, `@@` de contexto),
  colocando cada trozo con **la misma escalera de tolerancia** (exacto → espacios finales → sin sangría → Unicode).
  **Atómico**: validar todos los trozos en memoria y escribir solo si todos casan (si no, informar cuáles fallaron y que
  los demás «no se aplicaron»). Un único permiso con la lista de ficheros y el diff. Exponerla con `activeTools` solo
  para familias de modelos entrenadas con ese formato; el resto usa `editar`.
- **Por qué**: una sola llamada para refactors de varios ficheros; la atomicidad (inferencia mía: no verifiqué si todos los
  originales lo son) evita estados a medias en la copia.
- **De dónde**: Codex `apply-patch/` (gramática y `seek_sequence`); OpenCode `tool/plugin/patch.ts` + `patch.txt`; Cline
  `executors/apply-patch.ts`.

### 15. Seguridad de `ejecutar` en modos de solo lectura + instantáneas por paso  (impacto medio, coste medio)
- **Qué**: (a) en un modo de acceso que no permite `edit`, **bloquear comandos que mutan ficheros** (lista de Cline:
  `rm, mv, cp, sed -i, tee`, redirecciones `>`/`>>`, subcomandos mutantes de git, `npm install`…) con enmascarado de
  comillas/heredocs; declararlo **heurística, no frontera de seguridad** (la frontera sigue siendo la copia aislada y
  el entorno sin secretos). Hoy `ejecutar` es una sola clase `execute`: en un modo «solo lectura» un `sed -i` pasa por
  ahí. (b) *Opcional, fase 2*: un juez barato de comandos (reglas: exfiltración, destrucción fuera del proyecto,
  descargar y ejecutar) como inspector antes de pedir permiso. (c) **Instantánea de la copia al empezar cada paso**
  (`git write-tree` sobre un índice temporal) para ofrecer «volver a este paso» en el Taller.
- **De dónde**: Cline `command-guard.ts`; Goose `security/adversary_inspector.rs`; OpenCode `runner/step.ts` +
  `session/revert.ts`; Qwen `fileHistoryService.ts`.

### Fuera de la lista pero anotado

- `web` (descargar una URL → Markdown con tope, clase de permiso propia, contenido marcado como no fiable): OpenCode
  `webfetch.ts`/`websearch.ts`, Cline `fetch_web_content`, Gemini `web-fetch.ts`.
- `preguntar` (pedir una decisión al creador con opciones): OpenCode `question.ts`, Gemini `ask-user.ts`, Cline
  `ask_followup_question`. El Taller ya tiene canal de permisos; habría que añadir un tipo de petición.
- Diagnósticos LSP (`diagnosticos`, `renombrar`): Crush y Qwen. Útil pero pesado; después de las 15.

## 3. Orden de implementación sugerido

1. Lote de bajo riesgo y alto retorno (1-2 días): recomendaciones 1, 2, 3, 6, 10 (casi todo en `herramientas.ts` y
   `sesion.ts`, con TDD como en la spec).
2. Lote de robustez del bucle (2-3 días): 4, 5, 7, 12.
3. Lote de escala: 8 y 9 (hay que medir la compactación con un modelo falso y con una tarea larga real).
4. Después: 11, 13, 14, 15.

## 4. Licencias y límites de lo investigado

- Apache-2.0: Gemini CLI, Qwen Code, Cline, Goose, Codex, Aider, Roo Code. MIT: OpenCode, SWE-agent. **Crush usa la
  Functional Source License** (no es una licencia abierta en sentido OSI): solo tomo ideas de diseño, ninguna
  implementación. En todos los casos: nada de código copiado; los umbrales numéricos citados son parámetros de diseño
  que habrá que **medir en Esme**, no verdades.
- No leí con detalle: el reparador de edición con LLM de Gemini, `model-tool-routing.ts` de Cline, `execpolicy` y los
  sandboxes de Codex, `jit-context.ts` de Gemini. No ejecuté nada; las afirmaciones sobre comportamiento son lectura
  estática de código y documentación en los commits indicados.
- Inferencias a validar con pruebas: que la puerta de cierre (9) no encarezca tareas triviales; que `prepareStep` con
  `messages` modificados se comporte como describe el tipo en la versión 7.0.147 al combinarlo con el cambio de modelo
  por `configurar` (8); que ripgrep empaquetado encaje con el empaquetado de Electron (11).

## 5. Fuentes (URL)

- OpenCode: https://github.com/sst/opencode (rama `dev`) — `packages/core/src/tool/plugin/{edit,read,shell,grep,glob,todo,subagent,patch}.ts`,
  `packages/core/src/tool/{todowrite.txt,patch.txt}`, `packages/core/src/tool-output.ts`,
  `packages/core/src/session/{compaction.ts,runner/max-steps.ts,runner/llm.ts,runner/step.ts,revert.ts}`,
  `packages/core/src/plugin/system-prompt/`, `packages/web/src/content/docs/permissions.mdx`
- Gemini CLI: https://github.com/google-gemini/gemini-cli — `packages/core/src/{tools/edit.ts,services/loopDetectionService.ts,context/chatCompressionService.ts,prompts/snippets.ts,prompts/snippets.legacy.ts,agents/local-executor.ts,tools/definitions/model-family-sets/gemini-3.ts,tools/write-todos.ts}`
- Qwen Code: https://github.com/QwenLM/qwen-code — `packages/core/src/{tools/priorReadEnforcement.ts,services/fileReadCache.ts,tools/grepReadTracking.ts,tools/read-file.ts,services/loop-protection.ts,services/loopDetectionService.ts,services/microcompaction/microcompact.ts,services/postCompactAttachments.ts,services/compactionInputSlimming.ts,tools/advisor.ts,services/fileHistoryService.ts}`
- Cline: https://github.com/cline/cline — `sdk/packages/core/src/extensions/tools/{schemas.ts,command-guard.ts,executors/editor.ts}`, `sdk/packages/core/src/extensions/context/compaction*.ts`, `sdk/packages/agents/src/agent-runtime.ts`, `apps/vscode/src/core/context/context-tracking/FileContextTracker.ts`
- Goose: https://github.com/block/goose — `crates/goose/src/agents/platform_extensions/{developer/edit.rs,developer/mod.rs,todo.rs,analyze/}`, `crates/goose/src/agents/{moim.rs,large_response_handler.rs,tool_schema_normalize.rs,state_machine/ops_tool_pair_compaction.rs}`, `crates/goose/src/security/adversary_inspector.rs`, `crates/goose/tests/repetition_inspector_tests.rs`, `crates/goose-context-management/src/prompts/compaction.md`
- Codex CLI: https://github.com/openai/codex — `codex-rs/apply-patch/src/seek_sequence.rs`, `codex-rs/models-manager/prompt.md`, `codex-rs/protocol/src/plan_tool.rs`, `codex-rs/utils/output-truncation/src/lib.rs`, `codex-rs/utils/string/src/truncate.rs`, `codex-rs/prompts/templates/compact/prompt.md`
- Aider: https://github.com/Aider-AI/aider — `aider/coders/{editblock_coder.py,base_coder.py,architect_coder.py}`, `aider/repomap.py`
- SWE-agent: https://github.com/SWE-agent/SWE-agent — `tools/windowed_edit_replace/bin/edit`
- Crush (solo ideas): https://github.com/charmbracelet/crush — `internal/agent/tools/{edit.md,edit_whitespace.go}`
- Roo Code: https://github.com/RooCodeInc/Roo-Code — `src/core/tools/{ToolRepetitionDetector.ts,ReadCommandOutputTool.ts}`
- AI SDK 7 (verificado en local): `~/Daimon/app/node_modules/ai/dist/index.d.ts` (`PrepareStepResult`, `repairToolCall`, `stopWhen`)
- Repo de Esme (leído): `~/Daimon/docs/superpowers/specs/2026-10-25-esme-motor-propio-design.md`,
  `~/Daimon/app/src/main/motor-propio/{herramientas.ts,sesion.ts}`
