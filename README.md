<!-- mcp-name: io.github.Shiuglen/esme -->

<div align="right">

**English** | [Español](README.es.md)

</div>

<div align="center">

<img src="app/resources/esme.png" width="128" height="128" alt="Esme logo" />

# Esme

### All your AI agents, one local-first mind — Desktop Studio, Rust Core, Agent Harness, Mobile Companion & Persistent MCP Memory.

**Goodbye scattered `.md` memory files.** Esme is a complete local-first AI platform: a persistent cognitive memory brain over MCP, a multi-thread **Esme Studio** (v3–v5.1), a sandboxed **Core Agent Harness**, a zero-dependency pure-`std` **Rust Core**, a native **Tauri v2** shell, an **Electron** multi-agent workspace, an **Expo** mobile companion with E2EE LAN sync, and an optional self-hosted **Faro** accounts & releases server — all running under your control on your machine.

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT" /></a>
  <a href="https://github.com/Shiuglen/esme/actions/workflows/pruebas.yml"><img src="https://github.com/Shiuglen/esme/actions/workflows/pruebas.yml/badge.svg?branch=main" alt="CI (pruebas.yml)" /></a>
  <a href="https://github.com/Shiuglen/esme/actions/workflows/nueva-esme.yml"><img src="https://github.com/Shiuglen/esme/actions/workflows/nueva-esme.yml/badge.svg?branch=main" alt="CI (nueva-esme.yml)" /></a>
  <a href="https://github.com/Shiuglen/esme/actions/workflows/codeql.yml"><img src="https://github.com/Shiuglen/esme/actions/workflows/codeql.yml/badge.svg?branch=main" alt="CodeQL" /></a>
  <a href="https://github.com/Shiuglen/esme/actions/workflows/secretos.yml"><img src="https://github.com/Shiuglen/esme/actions/workflows/secretos.yml/badge.svg?branch=main" alt="Secret Scanning" /></a>
  <a href="https://github.com/Shiuglen/esme/discussions"><img src="https://img.shields.io/github/discussions/Shiuglen/esme?logo=github&label=Discussions" alt="GitHub Discussions" /></a>
  <a href="https://github.com/sponsors/Shiuglen"><img src="https://img.shields.io/badge/Sponsor-Shiuglen-ea4aaa?logo=githubsponsors&logoColor=white" alt="Sponsor Shiuglen" /></a>
</p>
<p>
  <a href="#connect-any-mcp-client"><img src="https://img.shields.io/badge/MCP-Compatible-5ef0d4?labelColor=11141b" alt="MCP Compatible" /></a>
  <a href="pyproject.toml"><img src="https://img.shields.io/badge/Python-3.12%2B-3776AB?logo=python&logoColor=white" alt="Python 3.12+" /></a>
  <a href="app/package.json"><img src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22+" /></a>
  <a href="nueva/nucleo-rust/Cargo.toml"><img src="https://img.shields.io/badge/Rust-2021%20std-DEA584?logo=rust&logoColor=11141b" alt="Rust" /></a>
</p>

[Quick Start](#quick-start) · [Why Esme?](#why-esme) · [Benchmarks](#measured-benchmarks) · [Architecture](#architecture) · [Documentation](docs/README.md) · [Sponsor](#sponsor-esme)

</div>

---

## Why Esme?

Most AI tooling forces a bad trade-off: maintain static Markdown memory files by hand across every assistant, or ship your private work context to a cloud memory API. Esme brings the entire stack local-first:

- **Persistent local MCP Memory Brain (`daimon/`):** One living mind exposed via standard Model Context Protocol (`daimon serve-mcp`) or loopback HTTP (`daimon serve`). Every connected client — Claude Code, Codex, Gemini CLI, Qwen Code, OpenCode, Cline, Cursor, Goose, or your own agent — reads from and learns into the same local SQLite + hybrid vector/BM25 mind powered by a CPU-only quantized `EmbeddingGemma-300M` ONNX Lens. A learned ranker (**Thalamus**) decides *what* context to give each model and *how much*, adapting from `feedback`, while `immune.py` enforces configurable immune exclusions and automatic secret redaction before anything is persisted.
- **Esme Studio v3–v5.1 (`nueva/esme/`):** Next-generation React 19 + Vite 8 + Tailwind v4 studio with progressive disclosure (`Simple Mode` ↔ `Full Cabin` + v4/v5.1 interface), multi-thread concurrent streams with a live **Activity Dock**, **AZARK** persistent server execution with live **Steer**, physical holographic **Esme ID**, **Council ×2/×3** side-by-side comparison and synthesis, **Branch Map** & **Spatial Roam Canvas**, live visual artifacts with a CSP-safe inspector and 0 ms surgical patching, voice capsule, and swappable skins/mutable visual worlds.
- **Core Agent Harness (`nueva/harness/`):** Sandboxed TypeScript execution engine (`158` Vitest test suites) with real Linux `bubblewrap` isolation, `QuickJS-WASM` execution, SSE/WS API & v4 multi-provider streaming backed by an `AES-256-GCM` key vault, a 4-tier CDP/WebMCP browser agent + MCP server, CRDT zero-knowledge team sync, Ed25519-signed store & one-click rollback updates, Airbus-inspired Flight Laws (`Normal → Alternate → Direct`) + SHA-256 Flight Data Recorder, and `ESME-MHS+` hardware interlocks.
- **Pure-`std` Rust Core (`nueva/nucleo-rust/`) & Native Tauri v2 Shell (`nueva/carcasa-nativa/`):** `esme-nucleo-rs` (`v3.35.0`, `#![forbid(unsafe_code)]`, **zero external crates**) accelerates SHA-256, hybrid search, MCTS+Pareto evolution, Fruchterman-Reingold layout, Red-Team security auditing, AST cycle graphs, patch verification, Elo tournaments, APCA contrast, DAG critical-path planning, AST context compression, Pareto effort estimation, receipts, and voice intent. `carcasa-nativa` pairs a Tauri v2 system-WebView shell (`0` Electron dependencies) with a pure-`std` Rust guardian measured at **~2.5 MB VmRSS** and **< 1 ms startup**.
- **Mobile Companion (`nueva/movil/`) & Electron Workspace (`app/`):** Control and approve live runs from your phone with the Expo / React Native companion (`esme-mando`) over an end-to-end encrypted `tweetnacl` + Bonjour LAN bridge (`esme-movil`), or run the Electron 44 + React 19 desktop workspace (`app/`) with isolated `git worktree` copies, live diff inspection, 100% rollback (including learned memories), and automatic provider quota handoff ([concurrency contract](docs/TALLER-CONCURRENCY.md)).
- **Optional Self-Hosted Server (`faro/`) & Modular Open Core:** Deploy passwordless Passkey/WebAuthn accounts, RFC 8628 device auth, and Ed25519-signed staged rollouts on a single Node.js + `node:sqlite` + Hono process with zero memory inference ([`docs/FIRMA.md`](docs/FIRMA.md)). Shared open specifications (24 formal specs), portable `.mind` format, and deny-all extension host live in the MIT-licensed companion repository [`Shiuglen/esme-platform`](https://github.com/Shiuglen/esme-platform).

---

## Measured Benchmarks

Esme follows a strict engineering rule: *changes ship only when measured against real tasks*. Below are reproducible measurements from the repository benchmark reports.

### Memory Retrieval Quality & Latency (Esme vs. mem0)

Measured on the same corpus (**5,768 live memories**), the same **35 held-out questions** (both literal and paraphrased), the same **1,500-token context budget**, the same word-boundary packer, and the **same local ONNX encoder** (`EmbeddingGemma-300M` int8) so the test isolates retrieval and context selection rather than encoder differences.

| System | Literal Hit Rate | Literal Tokens | Paraphrased Hit Rate | Paraphrased Tokens | Latency / Query |
|---|---:|---:|---:|---:|---:|
| **Esme (Thalamus)** | **0.929** | **1,124** | **0.900** | **1,246** | **482 ms** |
| Dense RAG (Esme baseline) | 0.900 | 1,498 | 0.871 | 1,498 | — |
| **mem0** (`mem0ai` 2.2.1, Qdrant + BM25) | 0.857 | 1,499 | 0.757 | 1,499 | 697 ms |
| BM25 baseline | 0.857 | 1,498 | 0.729 | 1,498 | — |
| Raw context truncation (first 1,500 tokens) | 0.000 | 1,500 | — | — | — |

- **+7.2 points** on literal queries (`0.929` vs. `0.857`) using **25% fewer context tokens** (`1,124` vs. `1,499`).
- **+14.3 points** on paraphrased queries (`0.900` vs. `0.757`) using **17% fewer context tokens** (`1,246` vs. `1,499`), where exact keyword matching breaks down.
- **~31% lower latency** (`482 ms` vs. `697 ms`, including query encoding on CPU).
- *Scope note:* This benchmark measures pure local retrieval (`infer=False`, default config without LLM reranking). mem0's LLM-driven consolidation pipeline was intentionally excluded and is documented as a separate dimension in the full report.

Full methodology, per-question breakdown, and reproduction script: [`docs/resultados/2026-10-20-banco-memoria.md`](docs/resultados/2026-10-20-banco-memoria.md).

### Economic Equivalence (Local-First vs. Cloud APIs)

Measured across **74 real agent turns** (2.06M input tokens, 0.47M output tokens) using public `models.dev` API pricing and published cloud memory pricing (reads only, at 1,157 tokens/task):

| Cost Component (per 1,000 equivalent tasks) | Paid APIs + Cloud Memory | Esme (Local-First) |
|---|---:|---:|
| Model inference (equivalent weight class) | $6.75 | $0.00 |
| Memory retrieval (Hindsight Cloud / Mem0 Starter–Pro) | $0.87 – $4.98 | $0.00 |
| Local electricity (measured 9B GPU load: 19 W idle, 43 W peak) | — | ~€0.05 |
| **Total per 1,000 tasks** | **$7.62 – $11.73** | **~€0.05** |

For the 74 recorded turns directly: **$0.4996** on paid APIs vs. **$0.0000** locally. Full breakdown and reproduction script: [`docs/resultados/2026-10-20-equivalencia-economica.md`](docs/resultados/2026-10-20-equivalencia-economica.md).

### Native Rust Guardian Footprint (`nueva/carcasa-nativa/`)

Compiled directly with `rustc --edition 2021 -O` (`0` external crates) and measured on Linux x86_64 via `/proc/self/status` and monotonic `Instant::now()` ([`nueva/carcasa-nativa/LEEME.md`](nueva/carcasa-nativa/LEEME.md)):

- **Memory (`VmRSS`):** `~2.5 MB` (contract budget: `< 80 MB`)
- **Startup latency:** `< 1 ms` (contract budget: `< 400 ms`)
- **Local thread switch:** `< 0.01 ms` (contract budget: `< 1 ms`)

---

## Architecture

```mermaid
flowchart TB
    subgraph Clients["Connected AI Agents & Clients"]
        MCPClients["Claude Code · Codex · Gemini CLI · Qwen Code · OpenCode · Cline · Cursor"]
    end

    subgraph Surfaces["User Surfaces & Companion Clients"]
        Studio["Esme Studio v3-v5.1 (nueva/esme/) — Multi-thread, AZARK Steer, Council x3, Branch Map, Esme ID, Skins"]
        Tauri["Native Shell (nueva/carcasa-nativa/) — Tauri v2 System WebView & Rust Guardian"]
        Electron["Desktop Workspace (app/) — Electron 44, Isolated git worktrees, Rollback & Quota Handoff"]
        Mobile["Mobile Companion (nueva/movil/) — Expo App (esme-mando) + E2EE tweetnacl/Bonjour Bridge"]
        StoreUI["Store & Design DNA (nueva/tienda-app/, nueva/adn/, nueva/catalogo/, nueva/skills-propias/)"]
        Tauri --> Studio
    end

    subgraph Harness["Core Agent Harness & Native Engine"]
        Core["Agent Harness (nueva/harness/) — SSE/WS API, bwrap, QuickJS-WASM, CDP/WebMCP, CRDT, Ed25519, Flight Laws"]
        RustCore["Pure-std Rust Core (nueva/nucleo-rust/) — SHA-256, Search, MCTS, AST Graph, DAG, APCA, Voice"]
        Core <-->|"NDJSON / stdio"| RustCore
    end

    subgraph Mind["Local Cognitive Mind (daimon/)"]
        Gate["MCP Gate (gate.py) — stdio / HTTP"]
        HTTP["Loopback Brain (server.py) — 127.0.0.1, Token Guard, SSE, Agent Card"]
        Immune["Immune Filter (immune.py) — Configurable Exclusions & Secret Redaction"]
        Lens["Local ONNX Lens (lens.py) — EmbeddingGemma-300M int8 on CPU"]
        Hippo["Hippocampus & Facts (hippocampus.py, hechos.py, SQLite + BM25)"]
        Thalamus["Thalamus & Dream (thalamus.py, suenio.py)"]

        Gate --> Immune
        HTTP --> Immune
        Immune --> Lens
        Lens --> Hippo
        Hippo <--> Thalamus
        Thalamus --> Gate
        Thalamus --> HTTP
    end

    subgraph Ecosystem["Optional Self-Hosting & Open Core"]
        Faro["Faro Server (faro/) — Hono + WebAuthn Passkeys + Ed25519 Releases"]
        MCPReg["MCP Registry Manifests (mcp/)"]
        Platform["Shiuglen/esme-platform — 24 Formal Specs, .mind Format, Deny-All Extension Host"]
    end

    MCPClients <-->|"MCP (stdio / HTTP)"| Gate
    MCPClients <-->|"Browser / MHS+ MCP"| Core
    Studio <-->|"Loopback SSE / WS"| Core
    Mobile <-->|"E2EE LAN Bridge"| Core
    StoreUI -.->|"Signed Catalog & Tokens"| Core
    Core <-->|"Bi-temporal Bridge"| Mind
    Electron <-->|"Loopback HTTP + SSE"| HTTP
    Electron -.->|"Optional auth & signed updates"| Faro
    Core -.->|"Optional signed updates & relay"| Faro
    MCPReg -.->|"Discovery metadata"| Gate
    Electron --- Platform
    Core --- Platform
```

### Monorepo Map

| Path | Stack | Responsibility |
|---|---|---|
| `daimon/` | Python 3.12+, ONNX Runtime, Starlette, MCP SDK | Persistent local MCP Memory Brain: hybrid vector + BM25 + `EmbeddingGemma-300M` ONNX Lens, Hippocampus, living facts (`hechos.py`), learned Thalamus ranker, Dream consolidation, configurable immune exclusions & secret redaction (`immune.py`), MCP Gate (`gate.py`), loopback HTTP brain & A2A Agent Card (`server.py`), and TS/Python bi-temporal bridge (`puente_estudio.py`). |
| `nueva/esme/` | React 19, Vite 8, TypeScript, Tailwind CSS v4 | **Esme Studio v3–v5.1**: multi-thread concurrent workspace with live Activity Dock, AZARK persistent executor with live Steer, holographic Esme ID, Council ×2/×3 + synthesis, Spatial Roam Canvas, Branch Map, CSP-safe live visual artifacts with 0 ms surgical patching, voice capsule, skins & mutable visual worlds (`30` test suites). |
| `nueva/harness/` | Node.js 22+/24 LTS, TypeScript, `node:sqlite`, QuickJS-WASM | **Core Agent Harness**: `bubblewrap` Linux isolation, QuickJS-WASM sandbox, SSE/WS API & v4 multi-provider streaming (`AES-256-GCM` key vault), 4-tier CDP/WebMCP browser agent + MCP server, CRDT zero-knowledge sync, Ed25519 signed store/updates, avionics Flight Laws + SHA-256 FDR black box, `ESME-MHS+`, and quality gate (`158` test suites). |
| `nueva/nucleo-rust/` | Rust 2021 (pure `std`, `0` crates, `#![forbid(unsafe_code)]`) | **`esme-nucleo-rs` (`v3.35.0`)**: zero-dependency native engine for SHA-256, hybrid search, MCTS+Pareto, Fruchterman-Reingold layout, Red-Team audit, AST cycle graph, patch verification, Elo tournament, APCA contrast, DAG CPM, AST context compressor, Pareto effort, receipts, and voice intent. |
| `nueva/carcasa-nativa/` | Rust 2021, Tauri v2 (`MIT OR Apache-2.0`) | **Native Desktop Shell**: system-WebView Tauri v2 shell (`0` Electron dependencies, `CmdOrCtrl+Shift+Space` hotkey) plus pure-`std` `esme_nativo` loopback supervisor (`~2.5 MB VmRSS`, `< 1 ms` startup). |
| `nueva/movil/` | Expo / React Native (`app/`) · Node.js, `tweetnacl`, Bonjour (`puente/`) | **Mobile Companion**: `esme-mando` iOS/Web companion app (`nueva/movil/app/`) paired via QR code over the E2EE `tweetnacl` + Bonjour LAN bridge `esme-movil` (`nueva/movil/puente/`). |
| `app/` | Electron 44, React 19, TypeScript, Tailwind v4, Vercel AI SDK | **Electron Multi-Agent Workspace**: isolated `git worktree` / directory copies ([concurrency contract](docs/TALLER-CONCURRENCY.md)), live diff review, 100% rollback (files + learned memories), provider quota handoff, and Ed25519-verified auto-updates. |
| `faro/` | Node.js 22.18+/24 LTS, Hono, `node:sqlite`, SimpleWebAuthn | **Optional Self-Hosted Server**: zero-build server for passwordless Passkey/WebAuthn accounts, OAuth, RFC 8628 device auth, EdDSA JWT rotation, and Ed25519-signed staged rollouts (zero memory inference). |
| `nueva/tienda-app/` | React 19, Vite 8, Tailwind CSS v4 | **Signed Store UI**: web frontend for browsing verified capabilities, skins, templates, and signed packages (`Install ≠ Authorize`). |
| `nueva/catalogo/` | Python 3 (stdlib), SQLite FTS5 | **Capability Catalog**: local FTS5 metadata indexer across open registries (MCP Registry, skills, plugins, `models.dev`, OpenRouter — 75,000+ indexed entries). |
| `nueva/adn/` | TypeScript, `culori`, `js-tiktoken` | **Design DNA**: single-source `adn.json` generator producing WCAG-verified CSS tokens, compact AI system prompt fragments, verification rules, and documentation. |
| `nueva/skills-propias/` | Markdown (`SKILL.md`) | **Built-in Workflow Skills**: audited workflow skills for Context Engineering 2026, Verified Harness, Adversarial Red-Team, 4-Tier Browser, and Human-Centered Product Design. |
| `mcp/`, `docs/`, `tests/`, `scripts/` | JSON, Markdown, pytest, Python / Node | MCP Registry manifests (`io.github.Shiuglen/esme`), architecture & benchmark docs (`67` documents in `docs/` + `nueva/ESME-V3-MAESTRO.md`), Python test suite, and reproducible benchmark/signing scripts. |

### Inside the Local Mind (`daimon/`)

| Piece | Module | What it does |
|---|---|---|
| **Lens** | `daimon/lens.py` | Local CPU text encoder (quantized ONNX Runtime) — zero external embedding services. |
| **Hippocampus** | `daimon/hippocampus.py` | Multi-hop associative memory store, hybrid vector + BM25 search, source sync, and cascading unlearning with certificates. |
| **Living Facts** | `daimon/hechos.py` | Scoped fact tracking with provenance, superseding history, temporal expiry, and conflict detection. |
| **Thalamus** | `daimon/thalamus.py` | Learned context ranker with adaptive cutoff (`max_drop`), per-model tuning, and abstention. |
| **Dream** | `daimon/suenio.py` | Offline consolidation that distills people, scenes, and recurring tasks from lived history. |
| **Immune System** | `daimon/immune.py` | Configurable immune exclusions plus automatic redaction of keys, tokens, JWTs, and passwords before storage. |
| **MCP Gate** | `daimon/gate.py` | Exposes `sesion`, `recall`, `remember`, `feedback` (plus optional browser & inspection tools) over MCP. |
| **HTTP Brain & Bridge** | `daimon/server.py`, `daimon/puente_estudio.py` | Loopback-only (`127.0.0.1`) API, SSE event stream, A2A Agent Card, optional team mode, and bi-temporal TS/Python studio bridge. |

---

## Quick Start

> **Note on PyPI availability:** `daimon-esme` is not yet published to PyPI (trusted OIDC publishing is configured and planned for an upcoming release). Until then, install directly from Git or a local clone as shown below.

### 1. Local Mind & MCP Brain (`daimon/`)

Requires **Python 3.12+**.

**Option A — Direct install from GitHub:**

```bash
pip install "git+https://github.com/Shiuglen/esme.git"
daimon init                      # creates ~/.esme/mente and downloads the ONNX Lens once (~316 MB)
daimon serve-mcp --home ~/.esme/mente
```

**Option B — Editable local checkout (recommended for development):**

```bash
git clone https://github.com/Shiuglen/esme.git
cd esme
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -e .
daimon init
```

Try it from your terminal:

```bash
daimon remember "Prefer pnpm for frontend packages and pytest for Python tests"
daimon recall "Which package manager should I use?"
```

#### Connect Any MCP Client

Add Esme to your MCP client configuration (Claude Code, Codex, Gemini CLI, Qwen Code, OpenCode, Cline, Cursor, Goose, etc.):

```json
{
  "mcpServers": {
    "esme": {
      "command": "daimon",
      "args": ["serve-mcp", "--home", "/path/to/your/mind"]
    }
  }
}
```

Core MCP tools exposed to every agent:

| Tool | Purpose |
|---|---|
| `sesion(tarea, motor=None, proyecto=None)` | Opens a work session with the mind's direction, relevant task context (with IDs), and active concurrent tasks. |
| `recall(query, budget=0, motor=None)` | Returns the highest-value context for `query` with cited memory IDs; adapts formatting and selection per `motor`. |
| `remember(text, kind="note", tema="", proyecto="", vence="")` | Stores a fact, decision, or preference with provenance, optional topic slot, project scope, and expiry date. |
| `feedback(ids, useful, query, motor=None)` | Tells the Thalamus whether recalled memories helped so future retrieval adapts for each model. |

### 2. Esme Studio (`nueva/esme/`) & Core Agent Harness (`nueva/harness/`)

Requires **Node.js 22.18+** (**Node.js 24 LTS** recommended). On Linux, install `bubblewrap` (`sudo apt install bubblewrap`) for full OS sandbox isolation (`Normal Law`).

```bash
# Build Esme Studio UI (React 19 + Vite 8)
cd nueva/esme
npm install
npm run build                    # or `npm run dev` for Vite hot reload

# Start Core Agent Harness & Studio portal on loopback 127.0.0.1:3840
cd ../harness
npm ci
npm run arrancar -- --solo-diagnostico --datos ~/.local/share/esme-portal
npm run arrancar -- --puerto 3840 --datos ~/.local/share/esme-portal
```

Optional standalone MCP servers bundled in `nueva/harness/bin/`:
- Browser agent MCP (`17` tools): `node nueva/harness/bin/esme-navegador-mcp.mjs`
- Hardware interlock MCP (`ESME-MHS+`): `node nueva/harness/bin/esme-mhs-mcp.mjs`

### 3. Native Rust Core (`nueva/nucleo-rust/`) & Tauri v2 Shell (`nueva/carcasa-nativa/`)

Requires **Rust (edition 2021)**.

```bash
# Pure-std Rust native core (zero external crates)
cd nueva/nucleo-rust
cargo test
cargo build --release

# Native Tauri v2 shell (tests + build)
cd ../carcasa-nativa
cargo test
# For full native desktop bundle (requires Tauri CLI v2 & OS WebView dev headers):
# cargo tauri build
```

### 4. Electron Desktop Workspace (`app/`)

Requires **Node.js 22.22+** (Node 24 LTS recommended) and Python 3.12+ for the local mind.

```bash
cd app
npm ci
npm run dev
```

To build production bundles locally, run `npm run build` (or `npm run version:linux`, `npm run version:win`, `npm run version:mac`).

### 5. Mobile Companion & E2EE LAN Bridge (`nueva/movil/`)

```bash
# Start the E2EE tweetnacl + Bonjour LAN bridge (displays pairing QR)
cd nueva/movil/puente
npm ci
npm run puente

# Launch the Expo / React Native companion app (iOS / Web)
cd ../app
npm ci
npm start                        # or `npm run web` for a static web export
```

### 6. Optional Self-Hosted Server (`faro/`)

Requires **Node.js 22.18+** (or Node 24 LTS — runs native TypeScript directly with `node:sqlite`, no build step):

```bash
cd faro
npm ci
npm run faro -- crear-creador --correo you@example.com
npm start                        # starts on http://127.0.0.1:8787
```

### 7. Run Tests Across the Monorepo

```bash
# Local Mind (Python)
pip install -e ".[model2vec]" pytest
pytest -q

# Core Agent Harness (158 test suites + quality gate)
cd nueva/harness && npm run tipos && node scripts/puerta-calidad.mjs && npm test

# Esme Studio UI (30 test suites)
cd nueva/esme && npm run tipos && npm test

# Pure-std Rust Core & Native Shell
cd nueva/nucleo-rust && cargo test
cd nueva/carcasa-nativa && cargo test

# Mobile Companion & LAN Bridge
cd nueva/movil/puente && npm run tipos && npm test
cd nueva/movil/app && npm run tipos && npm test

# Electron Desktop Workspace & Faro Server
cd app && npm run typecheck && npm test
cd faro && npm run typecheck && npm test
```

---

## Sponsor Esme

Esme is an independent, local-first open-source project built without venture lock-in, telemetry monetization, or cloud memory fees.

Sponsorships directly fund:

- **Cross-platform CI & official code-signing certificates** — Apple Developer Program notarization and Windows Artifact Signing so installers run cleanly without Gatekeeper or SmartScreen warnings ([`docs/FIRMA.md`](docs/FIRMA.md)).
- **Hardware & open benchmarks** — maintaining reproducible retrieval, latency, Rust core, and local-model energy benchmarks across Linux, macOS, and Windows.
- **Full-time independent maintenance** — keeping the cognitive mind, Esme Studio, Agent Harness, Rust core, and open-core platform MIT-licensed and free of cloud lock-in.

<div align="center">

[![Sponsor Shiuglen on GitHub](https://img.shields.io/badge/Sponsor%20Esme%20on%20GitHub-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/Shiuglen)
[![Join GitHub Discussions](https://img.shields.io/badge/Join%20the%20Discussion-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Shiuglen/esme/discussions)

</div>

---

## Ecosystem & Community

| Repository | License | Description |
|---|---|---|
| **[`Shiuglen/esme`](https://github.com/Shiuglen/esme)** | MIT | Complete monorepo: local MCP mind (`daimon/`), Esme Studio v3–v5.1 (`nueva/esme/`), Core Agent Harness (`nueva/harness/`), pure-`std` Rust core (`nueva/nucleo-rust/`), Tauri v2 shell (`nueva/carcasa-nativa/`), Expo mobile companion (`nueva/movil/`), Electron workspace (`app/`), self-hosted Faro (`faro/`), Store/Catalog/DNA/Skills, and MCP manifests (`mcp/`). |
| **[`Shiuglen/esme-platform`](https://github.com/Shiuglen/esme-platform)** | MIT | Open-core SDK and specifications: 24 formal specs, portable `.mind` format, module contracts, deny-all extension host sandbox, store verification, and evaluation harness. |

### Documentation & Project Links

- **Documentation Index:** [`docs/README.md`](docs/README.md)
- **Product Vision & Architecture:** [`docs/ESME.md`](docs/ESME.md) · [`nueva/ESME-V3-MAESTRO.md`](nueva/ESME-V3-MAESTRO.md)
- **Memory Benchmark Report:** [`docs/resultados/2026-10-20-banco-memoria.md`](docs/resultados/2026-10-20-banco-memoria.md)
- **Economic Equivalence Report:** [`docs/resultados/2026-10-20-equivalencia-economica.md`](docs/resultados/2026-10-20-equivalencia-economica.md)
- **Multi-Agent Concurrency Contract:** [`docs/TALLER-CONCURRENCY.md`](docs/TALLER-CONCURRENCY.md)
- **Installer Signing & Verification:** [`docs/FIRMA.md`](docs/FIRMA.md)
- **Community:** [Discussions](https://github.com/Shiuglen/esme/discussions) · [Q&A](https://github.com/Shiuglen/esme/discussions/categories/q-a) · [Ideas](https://github.com/Shiuglen/esme/discussions/categories/ideas) · [Contributing](CONTRIBUTING.md) · [Support](SUPPORT.md) · [Security](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Changelog](CHANGELOG.md)

---

## License & Third-Party Notice

- **Source code:** Licensed under the **MIT License** — see [`LICENSE`](LICENSE) (`nueva/carcasa-nativa/` is dual-licensed `MIT OR Apache-2.0`).
- **Optional ONNX Lens weights:** The default local encoder (`EmbeddingGemma-300M` ONNX) is not bundled in this repository; it is downloaded separately at setup time (`daimon init`) and is governed by Google's Gemma Terms of Use — see [`NOTICE`](NOTICE) for full attribution and details.

Your memory belongs to you and stays on your machine.
