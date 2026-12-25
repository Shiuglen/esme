# Changelog

All notable public milestones for **Esme** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Monorepo versioning note:** Esme brings together independently versioned components in one monorepo: **Esme Studio & Platform** (`v5.1.0` milestone across `nueva/esme/` and `nueva/harness/`), the pure-`std` **Rust Core** (`nueva/nucleo-rust/Cargo.toml`, `esme-nucleo-rs` `3.35.0`), the **Tauri v2 Native Shell** (`nueva/carcasa-nativa/Cargo.toml`, `0.1.0`), the **Mobile Companion** (`nueva/movil/app/`, `esme-mando` `0.1.0`), the **Electron Desktop Workspace** (`app/package.json`, `daimon-app` `0.2.1`), the **Python Cognitive Mind** (`pyproject.toml`, `daimon-esme` `0.1.1`), and the optional **Faro Server** (`faro/package.json`, `esme-faro` `0.1.0`).

---

## [Unreleased]

### Planned
- Publish `daimon-esme` to PyPI via trusted OIDC publishing (`.github/workflows/publicar-pypi.yml`) and activate the official MCP Registry package entry (`io.github.Shiuglen/esme`).
- Signed & notarized macOS Developer ID and Windows Authenticode official binary releases ([`docs/FIRMA.md`](docs/FIRMA.md)).

---

## [5.1.0] — Esme v3–v5.1 Full Platform & Public Open-Source Launch

### Added
- **Esme Studio v3–v5.1 (`nueva/esme/`):**
  - React 19 + Vite 8 + Tailwind CSS v4 studio featuring progressive disclosure (`Simple Mode` ↔ `Full Cabin` + v4/v5.1 master interface, `30` Vitest suites).
  - Multi-thread concurrent streaming without aborting background runs, backed by a live **Activity Dock** (`DockActividadV4`).
  - **AZARK persistent server execution with live Steer:** monitor server-owned agent runs and inject mid-flight steering instructions via `/api/v4/ejecuciones/:id/steer`.
  - **Physical holographic Esme ID (`CredencialEsmeIdV4`)**, **Council ×2/×3** side-by-side comparison and synthesis, **Branch Map (`MapaRamasV4`)**, and monochrome **Spatial Roam Canvas (`LienzoEspacialRoamV4`)**.
  - Live visual artifacts (`HTML`/`SVG`/`Markdown`/code) with CSP-safe `postMessage` inspector, **0 ms surgical DOM/CSS patching** (`parche-quirurgico-artefacto.ts`), voice capsule with diff, mutable visual worlds, and swappable skins (`ModalSkinsYPlantillas`).
- **Core Agent Harness (`nueva/harness/`):**
  - End-to-end sandboxed agent platform (`158` Vitest test suites + unified architectural/security quality gate `scripts/puerta-calidad.mjs`).
  - Real multi-provider SSE/WS v4 agentic loop (`src/motor-real/`) with encrypted `AES-256-GCM` cloud key vault (`0600`, zero plaintext exposure), SQLite WAL conversation/project/artifact persistence, and AZARK persistent executor (`ejecutor-persistente-v4.ts`).
  - Real Linux `bubblewrap` isolation, `QuickJS-WASM` execution, capability tokens (`seL4`/`Capsicum` + WASI `WIT` anti-smuggling), Airbus-inspired **Flight Laws** (`Normal → Alternate → Direct`) + append-only SHA-256 **Flight Data Recorder (FDR)**, and `ESME-MHS+ v1.0` hardware interlocks (`bin/esme-mhs-mcp.mjs`).
  - 4-tier native CDP/WebMCP browser agent (`motor-cdp-real.ts`, `motor-avanzado.ts`, `perfil-y-absorbedor.ts`) with background tab isolation, AXTree diffs, Set-of-Mark, self-healing Ed25519 web skills, and shared 17-tool MCP server (`bin/esme-navegador-mcp.mjs`).
  - Passwordless Ed25519 team accounts, CRDT zero-knowledge `AES-256-GCM` sync, signed Store (`Install ≠ Authorize`, Wilson 95% `in-toto` reputation), and Ed25519-signed release publisher/updater with 1-click rollback (`bin/esme-publicar-release.mjs`, `bin/esme-actualizar.mjs`).
- **Pure-`std` Native Rust Core (`nueva/nucleo-rust/`, `esme-nucleo-rs` `3.35.0`):**
  - Zero-dependency pure-`std` Rust engine (`#![forbid(unsafe_code)]`, `0` external crates) supporting single-shot and persistent `--servidor` NDJSON modes with anti-DoS limits.
  - Implements 14 native modules: SHA-256, hybrid search, MCTS+Pareto evolution, Fruchterman-Reingold graph layout, Red-Team security auditor, AST cycle/code graph, patch verification, Elo tournament, APCA UI contrast telemetry, DAG CPM parallel planner, AST context compressor, Pareto cloud effort estimator, receipts/unlearning, and voice intent.
- **Native Tauri v2 Desktop Shell (`nueva/carcasa-nativa/` `0.1.0`):**
  - Lightweight system-WebView shell (`0` Electron dependencies, `MIT OR Apache-2.0`, `CmdOrCtrl+Shift+Space` global shortcut) plus pure-`std` `esme_nativo` loopback supervisor measured at `~2.5 MB VmRSS` and `< 1 ms` startup.
- **Expo Mobile Companion & E2EE LAN Bridge (`nueva/movil/`):**
  - `esme-mando` (`nueva/movil/app/`): Expo / React Native iOS & Web companion with haptic controls, QR pairing, and encrypted session handling.
  - `esme-movil` (`nueva/movil/puente/`): `tweetnacl` end-to-end encrypted WebSocket bridge with Bonjour mDNS discovery and terminal QR generation.
- **Signed Store UI, Capability Catalog, Design DNA & Built-in Skills:**
  - `nueva/tienda-app/`: React 19 + Vite 8 signed store frontend.
  - `nueva/catalogo/`: pure-stdlib Python SQLite FTS5 catalog indexing 75,000+ entries across open MCP, skill, plugin, `models.dev`, and OpenRouter feeds.
  - `nueva/adn/`: single-source `adn.json` design token & WCAG contrast generator (`tokens.css`, compact AI prompt fragment, verification checks).
  - `nueva/skills-propias/`: 5 audited workflow skills (Context Engineering 2026, Verified Harness, Adversarial Red-Team, 4-Tier Browser, Human-Centered Product Design).
- **Bi-Temporal Studio Bridge & Immune Governance (`daimon/`):**
  - Added `daimon/puente_estudio.py` and `daimon/gobernanza_rutas.py` linking the Python cognitive mind with Esme Studio and enforcing fail-closed path & immune exclusion governance.
- **Public Open-Source Community & Security Foundation:**
  - Bilingual flagship documentation (`README.md`, `README.es.md`), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `SUPPORT.md`, `NOTICE`, `CITATION.cff`, `CLAUDE.md`, GitHub Sponsors metadata (`.github/FUNDING.yml`), `CODEOWNERS`, structured Issue/PR templates, Gitleaks secret scanning, CodeQL analysis, and dual CI pipelines (`pruebas.yml` + `nueva-esme.yml`).

---

## [0.2.1] — Electron Desktop App & Faro Server Milestone

### Added
- **Multi-agent desktop workspace (`app/`):** Electron 44 + React 19 + TypeScript + Tailwind CSS v4 + Vercel AI SDK desktop app supporting Claude Code, Codex, Gemini CLI, Qwen Code, OpenCode, Cline, and Esme's built-in multi-provider engine.
- **Isolated workspace execution & full rollback:** Every task runs in an isolated copy (`git worktree` / sandboxed directory copy) with live diff inspection, one-click apply, and 100% undo — including undoing learned memories.
- **Automatic provider quota handoff (*relevo*):** Passes the real in-progress patch and task context to another configured provider when an active model hits rate or quota limits.
- **Living facts with provenance & temporal awareness (`daimon/hechos.py`):** Tracks which user or AI wrote every memory, lets newer facts supersede older ones while preserving history, automatically expires date-bound facts, and flags conflicts without letting AI inferences overwrite user-stated facts.
- **Self-hosted accounts & signed-releases server (`faro/` `0.1.0`):** Zero-build Node.js + `node:sqlite` + Hono server supporting passwordless Passkey/WebAuthn login, email codes, Google/GitHub/Apple OAuth, RFC 8628 device flow, EdDSA JWT rotation with reuse detection, staged release rollouts (1–100%) with crash-rate circuit breaker, and privacy-scrubbed crash reports.
- **Ed25519-signed cross-platform packaging (`docs/FIRMA.md`):** Offline Ed25519 release signing with pinned public keys and SHA-512 verification across Linux (AppImage/`.deb`), Windows (NSIS), and macOS builds.

### Changed
- Reduced idle desktop resource footprint (zero idle animations, minimal background CPU, lean initial JS bundle).
- Unified provider and subscription management across Settings and Usage views, with per-task token and cache-read visibility.

---

## [0.1.1] — Local Mind (`daimon-esme`) & Benchmarks Milestone

### Added
- **Default local ONNX CPU Lens (`daimon/lens.py`, `daimon/modelos.py`):** Switched default text encoding to quantized `EmbeddingGemma-300M` int8 via ONNX Runtime — removing any runtime dependency on Ollama or cloud embedding APIs.
- **Automatic one-time Lens bootstrap & `daimon init`:** Creates a ready-to-use local mind (`~/.esme/mente`) with measured `CONFIG_INIT` defaults and downloads the ~316 MB ONNX Lens automatically on first start.
- **Session protocol & multi-agent concurrency (`daimon/sesion.py`, `docs/TALLER-CONCURRENCY.md`):** Added the `sesion` MCP tool returning the mind's direction, relevant task context, and active sibling tasks.
- **Chat history importer (`daimon historial`) & CLI helpers:** Import existing ChatGPT / Claude.ai export archives into your local mind, plus direct CLI commands (`daimon remember`, `daimon recall`, `daimon ingest`, `daimon sueño`, `daimon modelos`).
- **Published reproducible benchmarks:**
  - Retrieval benchmark vs. `mem0ai` 2.2.1 ([`docs/resultados/2026-10-20-banco-memoria.md`](docs/resultados/2026-10-20-banco-memoria.md)): `0.929` vs. `0.857` literal hit rate with 25% fewer context tokens, and `0.900` vs. `0.757` paraphrased hit rate at 482 ms vs. 697 ms latency.
  - Economic equivalence report ([`docs/resultados/2026-10-20-equivalencia-economica.md`](docs/resultados/2026-10-20-equivalencia-economica.md)): `$0.4996 → $0.0000` across 74 real turns.
- **MCP Registry metadata (`mcp/server.json`)** for `io.github.Shiuglen/esme` and Windows cross-platform lock & UTF-8 pipe fixes (`daimon/cerrojo.py`, `daimon/cli.py`).

### Fixed
- Resolved startup failure when optional `model2vec` extra was not installed by making the ONNX Lens the out-of-the-box default.
- Prevented `stdout` progress messages from corrupting `stdio` MCP framing or `serve` JSON handshake lines.

---

## [0.1.0] — Initial Public Foundation

### Added
- **Core local cognitive mind (`daimon/`):**
  - `hippocampus.py`: Multi-hop associative memory store backed by SQLite + NumPy vectors, source sync, and cascading unlearning.
  - `thalamus.py`: Learned context ranker with cross-validated adaptive cutoff (`max_drop`), per-engine (`motor`) adaptation, feedback learning, and abstention.
  - `suenio.py`: Offline Dream consolidation distilling people, scenes, and recurring tasks.
  - `immune.py`: Built-in secret redaction and exclusion filter applied before storage.
  - `gate.py`: Model Context Protocol (`stdio`) server exposing `recall`, `remember`, and `feedback`.
  - `server.py`: Loopback-only (`127.0.0.1`) HTTP brain with per-launch token guard, SSE live event bus, and A2A Agent Card (`/.well-known/agent-card.json`).
- **Open-core platform split:** Separated portable `.mind` format, 24 formal specifications, deny-all extension host sandbox, and evaluation harness into [`Shiuglen/esme-platform`](https://github.com/Shiuglen/esme-platform).
