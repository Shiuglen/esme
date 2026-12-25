# Changelog

All notable public milestones for **Esme** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Monorepo versioning note:** Esme contains three independently versioned components in one repository: the Desktop Application (`app/package.json`, currently `0.2.1`), the Python cognitive mind (`pyproject.toml`, `daimon-esme`, currently `0.1.1`), and the optional self-hosted Faro server (`faro/package.json`, `esme-faro`, currently `0.1.0`).

---

## [Unreleased]

### Planned
- Publish `daimon-esme` to PyPI via trusted OIDC publishing (`.github/workflows/publicar-pypi.yml`) and activate the official MCP Registry package entry (`io.github.Shiuglen/esme`).
- Signed & notarized macOS Developer ID and Windows Authenticode official binary releases ([`docs/FIRMA.md`](docs/FIRMA.md)).

---

## [0.2.1] — Desktop App & Public Open-Source Milestone

### Added
- **Multi-agent desktop workspace (`app/`):** Electron 44 + React 19 + TypeScript + Tailwind CSS v4 + Vercel AI SDK desktop app supporting Claude Code, Codex, Gemini CLI, Qwen Code, OpenCode, Cline, and Esme's built-in multi-provider engine.
- **Isolated workspace execution & full rollback:** Every task runs in an isolated copy (`git worktree` / sandboxed directory copy) with live diff inspection, one-click apply, and 100% undo — including undoing learned memories.
- **Automatic provider quota handoff (*relevo*):** Passes the real in-progress patch and task context to another configured provider when an active model hits rate or quota limits.
- **Living facts with provenance & temporal awareness (`daimon/hechos.py`):** Tracks which user or AI wrote every memory, lets newer facts supersede older ones while preserving history, automatically expires date-bound facts, and flags conflicts without letting AI inferences overwrite user-stated facts.
- **Self-hosted accounts & signed-releases server (`faro/` `0.1.0`):** Zero-build Node.js + `node:sqlite` + Hono server supporting passwordless Passkey/WebAuthn login, email codes, Google/GitHub/Apple OAuth, RFC 8628 device flow, EdDSA JWT rotation with reuse detection, staged release rollouts (1–100%) with crash-rate circuit breaker, and privacy-scrubbed crash reports.
- **Ed25519-signed cross-platform packaging (`docs/FIRMA.md`):** Offline Ed25519 release signing with pinned public keys and SHA-512 verification across Linux (AppImage/`.deb`), Windows (NSIS), and macOS builds.
- **Open-source community & security foundation:** Bilingual flagship documentation (`README.md` / `README.es.md`), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `SUPPORT.md`, `NOTICE`, `CITATION.cff`, GitHub Issue/PR templates, Gitleaks secret scanning, and CodeQL static analysis.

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
- **Open-core platform split:** Separated portable `.mind` format, specifications, extension host sandbox, and evaluation harness into [`Shiuglen/esme-platform`](https://github.com/Shiuglen/esme-platform).
