# Esme (`daimon-esme`) — Guía de desarrollo

Esme es una plataforma cognitiva *local-first* completa que une una mente MCP persistente, **Esme Studio** (v3–v5.1), un **Harness Agéntico** aislado, un **Núcleo Rust** puro `std`, una carcasa nativa **Tauri v2**, un escritorio multiagente **Electron**, una app móvil **Expo** con puente LAN cifrado y el servidor opcional **Faro**. Consulta [`docs/README.md`](docs/README.md) para el índice de documentación, [`docs/ESME.md`](docs/ESME.md) para la visión del producto y [`nueva/ESME-V3-MAESTRO.md`](nueva/ESME-V3-MAESTRO.md) para la arquitectura detallada de `nueva/`.

## Estructura del repositorio

| Ruta | Lenguaje / Stack | Qué hace |
|---|---|---|
| `daimon/` | Python ≥ 3.12 | Mente cognitiva local: Lente ONNX (`lens.py`), Hipocampo (`hippocampus.py`), hechos vivos (`hechos.py`), Tálamo (`thalamus.py`), Sueño (`suenio.py`), sistema inmune (`immune.py`), puerta MCP (`gate.py`), servidor HTTP + Agent Card (`server.py`, `agent_card.py`), gobernanza (`gobernanza_rutas.py`), puente de Studio (`puente_estudio.py`) y CLI (`cli.py`). |
| `nueva/esme/` | React 19 · Vite 8 · TypeScript · Tailwind v4 | **Esme Studio v3–v5.1**: espacio multi-hilo con Dock de actividad, ejecutor persistente AZARK con Steer en vuelo, credencial holográfica Esme ID, Consejo ×2/×3 + síntesis, Mapa de Ramas, Esme Roam espacial, artefactos vivos con inspector CSP y parches de 0 ms, cápsula de voz y pieles/mundos visuales (`30` suites). |
| `nueva/harness/` | Node ≥ 22.18 (24 LTS) · TypeScript · `node:sqlite` · QuickJS-WASM | **Harness Agéntico**: aislamiento `bubblewrap`, sandbox `QuickJS-WASM`, motor real v4 SSE/WS con bóveda `AES-256-GCM`, navegador CDP/WebMCP de 4 peldaños + MCP (`esme-navegador-mcp`), sincronización CRDT cifrada, tienda y actualizaciones Ed25519, aviónica (Leyes de Vuelo + caja negra FDR) y `ESME-MHS+` (`158` suites). |
| `nueva/nucleo-rust/` | Rust 2021 (`std` puro, `0` crates, `#![forbid(unsafe_code)]`) | **`esme-nucleo-rs` (`v3.35.0`)**: motor nativo sin dependencias para SHA-256, búsqueda híbrida, MCTS+Pareto, grafos de fuerzas, auditoría Red-Team, grafo AST de ciclos, verificación de parches, torneo Elo, contraste APCA, DAG CPM, compresor AST, esfuerzo Pareto, recibos e intención de voz. |
| `nueva/carcasa-nativa/` | Rust 2021 · Tauri v2 (`MIT OR Apache-2.0`) | Carcasa nativa ultraligera con WebView del sistema (`0` Electron) y guardián puro `std` `esme_nativo` (`~2,5 MB VmRSS`, `< 1 ms` arranque). |
| `nueva/movil/` | Expo / React Native (`app/`) · Node / `tweetnacl` / Bonjour (`puente/`) | App móvil `esme-mando` (`app/`) y puente LAN cifrado de extremo a extremo `esme-movil` (`puente/`) con emparejamiento QR. |
| `nueva/tienda-app/` | React 19 · Vite 8 · Tailwind v4 | Interfaz web de la Tienda firmada de capacidades, plantillas y pieles. |
| `nueva/catalogo/` | Python 3 (stdlib) · SQLite FTS5 | Indexador local de metadatos abiertos (Registro MCP, skills, plugins, `models.dev`, OpenRouter). |
| `nueva/adn/` | TypeScript · `culori` · `js-tiktoken` | Generador de tokens WCAG, fragmento de sistema para IAs y comprobaciones a partir de `adn.json`. |
| `nueva/skills-propias/` | Markdown (`SKILL.md`) | Skills propias auditadas (Context Engineering 2026, Harness Verificado, Red-Team, Navegador 4 Peldaños, Diseño Humano). |
| `app/` | Electron 44 · React 19 · TypeScript · Vite | Escritorio multiagente (Linux, Windows, macOS): Taller con copias aisladas (`git worktree`), motores ACP/CLI/propio, relevo por cuota/contexto, escalera de modelos, panel de Uso y pieles. |
| `faro/` | Node ≥ 22.18 · TypeScript · Hono · `node:sqlite` | Servidor opcional autoalojado para cuentas sin contraseña (Passkeys/WebAuthn), dispositivos (RFC 8628), canales y distribución de versiones firmadas con Ed25519. |
| `mcp/` | JSON / Node | Manifiestos y utilidades de publicación para el Registro oficial de MCP. |
| `scripts/` | Python / Node | Bancos de evaluación reproducibles (memoria, equivalencia económica, voz, consumo en reposo, sesiones) y utilidades de empaquetado/firma. |
| `tests/` | Python (`pytest`) | Suite de pruebas unitarias y de integración del núcleo `daimon/`. |
| `docs/` | Markdown | Especificaciones (`superpowers/specs/`), investigación técnica (`investigacion/`), bancos de pruebas (`resultados/`) y guías operativas (`FIRMA.md`, `TALLER-CONCURRENCY.md`). |

## Comandos de desarrollo y verificación

### Núcleo cognitivo (`daimon/`)
```bash
python3 -m venv .venv
.venv/bin/pip install -e ".[model2vec]" pytest
.venv/bin/pytest -q
```
Con `uv`:
```bash
uv run -q --with pytest pytest
```

### Harness Agéntico (`nueva/harness/`)
```bash
cd nueva/harness
npm ci
npm run tipos                     # tsc --noEmit
node scripts/puerta-calidad.mjs   # puerta unificada de calidad arquitectónica y seguridad
npm test                          # Vitest (158 suites)
npm run arrancar -- --puerto 3840 --datos ~/.local/share/esme-portal
```

### Esme Studio (`nueva/esme/`)
```bash
cd nueva/esme
npm ci
npm run tipos                     # tsc --noEmit
npm test                          # Vitest (30 suites)
npm run build                     # tsc --noEmit && vite build
npm run dev                       # desarrollo con Vite
```

### Núcleo Rust puro (`nueva/nucleo-rust/`) y Carcasa Nativa (`nueva/carcasa-nativa/`)
```bash
cd nueva/nucleo-rust
cargo test
cargo build --release

cd ../carcasa-nativa
cargo test
# cargo tauri build               # requiere Tauri CLI v2 y cabeceras WebView del SO
```

### App Móvil y Puente LAN (`nueva/movil/`)
```bash
cd nueva/movil/puente
npm ci
npm run tipos && npm test
npm run puente                    # lanza puente E2EE + Bonjour + QR

cd ../app
npm ci
npm run tipos && npm test
npm start                         # Expo dev (o `npm run web`)
```

### ADN de Diseño (`nueva/adn/`) y Tienda (`nueva/tienda-app/`)
```bash
cd nueva/adn
npm ci && npm run generar && npm run tipos && npm test

cd ../tienda-app
npm ci && npm run typecheck && npm run build
```

### App de escritorio Electron (`app/`)
```bash
cd app
npm ci
npm test                          # Vitest (suite completa)
npx vitest run <fichero>          # Pruebas específicas
npm run typecheck                 # tsc --noEmit
npm run dev                       # Desarrollo (Electron + Vite)
```
Para verificar una compilación sin sobrescribir `app/out`, usa `--outDir` hacia un directorio temporal.

### Servidor Faro (`faro/`)
```bash
cd faro
npm ci
npm test
npm run typecheck
```

## Convenciones del repositorio

- **Rama principal:** `main`. Usa pull requests pequeños y enfocados en un solo cambio, con `pytest`, `vitest`, `cargo test`, `puerta-calidad.mjs` y `typecheck` en verde antes de fusionar.
- **Pruebas y verificación:** prioriza TDD para lógica pura y reglas críticas; comprueba que las pruebas fallen cuando rompes la invariante que protegen.
- **Rust puro sin dependencias (`nueva/nucleo-rust/`):** mantén `0` crates externos y `#![forbid(unsafe_code)]`; toda entrada externa debe respetar los límites anti-DoS sin `panic!`.
- **Consumo mínimo en reposo:** no añadas bucles activos, temporizadores innecesarios ni animaciones en reposo (`0` animaciones y `~0 %` de CPU cuando no hay tareas en marcha). Los recursos pesados (modelos, ventanas auxiliares) se cargan bajo demanda y se liberan por inactividad.
- **Compatibilidad de nombres en macOS/Windows:** nunca coloques dos archivos que solo difieran en mayúsculas/minúsculas en el mismo directorio (por ejemplo, `foo.ts` junto a `Foo.tsx`).
- **Seguridad y privacidad:** nunca incluyas secretos, tokens, claves privadas, IPs internas ni rutas locales personales en el código, pruebas o documentación. Los tests que necesiten claves o respuestas de API deben usar fixtures sintéticos o dobles en memoria.
- **Verificación visual de animaciones/lienzos:** si necesitas capturar o medir vistas de laboratorio en headless, usa un Chromium headless dedicado (`--headless=new`), ya que las ventanas ocultas o sin foco en escritorio pueden estrangular `requestAnimationFrame`.
