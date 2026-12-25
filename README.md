<!-- mcp-name: io.github.Shiuglen/esme -->

<div align="right">

**English** | [Español](README.es.md)

</div>

<div align="center">

<img src="app/resources/esme.png" width="128" height="128" alt="Esme logo" />

# Esme

### All your AI agents, one local-first mind.

**Goodbye scattered `.md` memory files.** Esme is a local-first cognitive memory engine and multi-agent desktop workspace that gives *every* AI agent — Claude Code, Codex, Gemini CLI, Qwen Code, OpenCode, Cline, Cursor, and custom MCP clients — one shared, adaptive mind that lives on your machine.

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT" /></a>
  <a href="https://github.com/Shiuglen/esme/actions/workflows/pruebas.yml"><img src="https://github.com/Shiuglen/esme/actions/workflows/pruebas.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="https://github.com/Shiuglen/esme/actions/workflows/codeql.yml"><img src="https://github.com/Shiuglen/esme/actions/workflows/codeql.yml/badge.svg?branch=main" alt="CodeQL" /></a>
  <a href="https://github.com/Shiuglen/esme/actions/workflows/secretos.yml"><img src="https://github.com/Shiuglen/esme/actions/workflows/secretos.yml/badge.svg?branch=main" alt="Secret Scanning" /></a>
  <a href="https://github.com/Shiuglen/esme/discussions"><img src="https://img.shields.io/github/discussions/Shiuglen/esme?logo=github&label=Discussions" alt="GitHub Discussions" /></a>
  <a href="https://github.com/sponsors/Shiuglen"><img src="https://img.shields.io/badge/Sponsor-Shiuglen-ea4aaa?logo=githubsponsors&logoColor=white" alt="Sponsor Shiuglen" /></a>
</p>
<p>
  <a href="#connect-any-mcp-client"><img src="https://img.shields.io/badge/MCP-Compatible-5ef0d4?labelColor=11141b" alt="MCP Compatible" /></a>
  <a href="pyproject.toml"><img src="https://img.shields.io/badge/Python-3.12%2B-3776AB?logo=python&logoColor=white" alt="Python 3.12+" /></a>
  <a href="app/package.json"><img src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22+" /></a>
</p>

[Quick Start](#quick-start) · [Why Esme?](#why-esme) · [Benchmarks](#measured-benchmarks) · [Architecture](#architecture) · [Documentation](docs/README.md) · [Sponsor](#sponsor-esme)

</div>

---

## Why Esme?

Most AI memory setups force a bad trade-off: either manually maintain static Markdown files for each tool, or send your private work context to a cloud memory API. Esme takes a different path:

- **One local-first persistent brain over MCP (`daimon/`):** Expose a single living mind via standard Model Context Protocol (`daimon serve-mcp`) or loopback HTTP (`daimon serve`). Every connected client — Claude Code, Codex, Gemini CLI, Qwen Code, OpenCode, Cline, Cursor, Goose, or your own agent — reads from and learns into the same local SQLite + vector mind. A learned ranker (**Thalamus**) decides *what* context to give each model and *how much*, adapting from explicit `feedback` signals.
- **Multi-agent desktop workspace (`app/`):** Built with Electron, React 19, TypeScript, Tailwind CSS v4, and the Vercel AI SDK. Launch agents inside isolated workspace copies (`git worktree` / sandboxed directory copies) so concurrent tasks never overwrite each other ([concurrency contract](docs/TALLER-CONCURRENCY.md)). Inspect live diffs, apply or roll back 100% of changes (and learned memories), and automatically hand off an in-progress patch to another configured provider when one hits a quota limit.
- **Zero cloud lock-in & security by design:**
  - **100% local embeddings on CPU:** Powered by a quantized `EmbeddingGemma-300M` ONNX Lens via ONNX Runtime — no Ollama daemon, no cloud vector database, and no subscription required.
  - **Built-in immune filter (`daimon/immune.py`):** Automatically redacts API keys, private keys, JWTs, bearer tokens, connection credentials, and passwords before anything enters memory.
  - **Fact provenance & temporal awareness (`daimon/hechos.py`):** Tracks who wrote every memory, lets newer facts supersede old ones without losing history, expires time-bound facts, and ensures AI inferences never silently override user-stated facts.
  - **Ed25519-signed releases & optional self-hosted accounts (`faro/`):** Installers and updates are verified with pinned Ed25519 keys and SHA-512 checksums ([`docs/FIRMA.md`](docs/FIRMA.md)). If you want passwordless Passkey/WebAuthn accounts, team channels, or staged update rollouts, `faro/` runs on a single Node.js + SQLite process with zero memory inference.
- **Modular open-core foundation:** Shared contracts, portable `.mind` schemas, extension host sandbox, and benchmark harness live in the MIT-licensed companion repository [`Shiuglen/esme-platform`](https://github.com/Shiuglen/esme-platform).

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

---

## Architecture

```mermaid
flowchart TB
    subgraph Clients["Connected AI Agents & Clients"]
        MCPClients["Claude Code · Codex · Gemini CLI · OpenCode · Cline · Cursor"]
    end

    subgraph Desktop["Desktop Workspace (app/)"]
        UI["React 19 + Tailwind v4 UI — Diffs, Undo, Usage, Memory"]
        Taller["Multi-Agent Workshop — Isolated Worktrees & Quota Handoff"]
        Platform["esme-platform (MIT Open Core) — Contracts, .mind, Extension Host"]
        UI <--> Taller
        Taller --- Platform
    end

    subgraph Mind["Local Cognitive Mind (daimon/)"]
        Gate["MCP Gate (gate.py) — stdio / HTTP"]
        HTTP["Loopback Brain (server.py) — 127.0.0.1, Token Guard, SSE, Agent Card"]
        Immune["Immune Filter (immune.py) — Secret Redaction & Exclusion"]
        Lens["Local ONNX Lens (lens.py) — EmbeddingGemma-300M int8 on CPU"]
        Hippo["Hippocampus & Facts (hippocampus.py, hechos.py, SQLite)"]
        Thalamus["Thalamus & Dream (thalamus.py, suenio.py)"]

        Gate --> Immune
        HTTP --> Immune
        Immune --> Lens
        Lens --> Hippo
        Hippo <--> Thalamus
        Thalamus --> Gate
        Thalamus --> HTTP
    end

    subgraph Optional["Optional Distribution & Self-Hosting"]
        MCPReg["MCP Registry Manifests (mcp/)"]
        Faro["Faro Server (faro/) — Passkeys, RFC 8628, Ed25519 Releases (no memory inference)"]
    end

    MCPClients <-->|"MCP (stdio / HTTP)"| Gate
    Taller <-->|"Loopback HTTP + SSE"| HTTP
    Desktop -.->|"Optional auth & signed updates"| Faro
    MCPReg -.->|"Discovery metadata"| Gate
```

### Inside the Repository

| Path | Stack | Responsibility |
|---|---|---|
| `daimon/` | Python 3.12+, ONNX Runtime, Starlette, MCP SDK | The local mind: ONNX Lens, Hippocampus, living facts, learned Thalamus ranker, Dream consolidation, immune filter, MCP server, and loopback HTTP brain. |
| `app/` | Electron 44, React 19, TypeScript, Tailwind v4, AI SDK | Multi-agent desktop workspace with isolated copies, diff review, instant undo, provider quota handoff, and Ed25519-verified auto-updates. |
| `faro/` | Node.js 22.18+ / 24 LTS, Hono, `node:sqlite`, WebAuthn | Optional self-hosted server for passwordless accounts (Passkeys, OAuth, email codes), device authorization, and Ed25519-signed staged release rollouts. |
| `mcp/` | JSON / Node.js | Model Context Protocol Registry manifests (`io.github.Shiuglen/esme`) and validation scripts. |
| `docs/` | Markdown | Architecture notes, benchmark reports, concurrency contract, and installer signing documentation. |
| `tests/` | pytest | Python test suite covering retrieval, memory lifecycle, immune redaction, MCP protocol, and cross-platform locks. |

### Inside the Local Mind (`daimon/`)

| Piece | Module | What it does |
|---|---|---|
| **Lens** | `daimon/lens.py` | Local CPU text encoder (quantized ONNX Runtime) — zero external embedding services. |
| **Hippocampus** | `daimon/hippocampus.py` | Multi-hop associative memory store, source sync, and cascading unlearning with certificates. |
| **Living Facts** | `daimon/hechos.py` | Scoped fact tracking with provenance, superseding history, temporal expiry, and conflict detection. |
| **Thalamus** | `daimon/thalamus.py` | Learned context ranker with adaptive cutoff (`max_drop`), per-model tuning, and abstention. |
| **Dream** | `daimon/suenio.py` | Offline consolidation that distills people, scenes, and recurring tasks from lived history. |
| **Immune System** | `daimon/immune.py` | Redacts keys, tokens, JWTs, and passwords before memories are stored. |
| **MCP Gate** | `daimon/gate.py` | Exposes `sesion`, `recall`, `remember`, `feedback` (plus optional browser & program-inspection tools) over MCP. |
| **HTTP Brain** | `daimon/server.py` | Loopback-only (`127.0.0.1`) API for the desktop app, live SSE event stream, A2A Agent Card, and optional team mode. |

---

## Quick Start

> **Note on PyPI availability:** `daimon-esme` is not yet published to PyPI (trusted OIDC publishing is configured and planned for an upcoming release). Until then, install directly from Git or a local clone as shown below.

### 1. Install & Run the Local Mind (MCP Brain)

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

Try it directly from your terminal:

```bash
daimon remember "Prefer pnpm for frontend packages and pytest for Python tests"
daimon recall "Which package manager should I use?"
```

#### Connect Any MCP Client

Add Esme to your MCP client configuration (Claude Code, Codex, Gemini CLI, OpenCode, Cline, Cursor, Goose, etc.):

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

### 2. Run the Desktop App (`app/`)

Requires **Node.js 22.22+** (Node 24 LTS recommended) and Python 3.12+ for the local mind.

```bash
cd app
npm install
npm run dev
```

To build production artifacts locally, run `npm run build` (or platform packaging scripts `npm run version:linux`, `npm run version:win`, `npm run version:mac`). On Linux setups where dependencies are already installed, `./launch-esme.sh` can also be used as a desktop launcher entrypoint.

### 3. Run the Optional Self-Hosted Server (`faro/`)

Requires **Node.js 22.18+** (or Node 24 LTS — runs native TypeScript directly with `node:sqlite`, no build step):

```bash
cd faro
npm ci
npm run faro -- crear-creador --correo you@example.com
npm start                        # starts on http://127.0.0.1:8787
```

### 4. Run Tests

```bash
# Python mind tests
pip install -e ".[model2vec]" pytest
pytest -q

# Desktop app typecheck & tests
cd app && npm run typecheck && npm test

# Faro server typecheck & tests
cd faro && npm run typecheck && npm test
```

---

## Sponsor Esme

Esme is an independent, local-first open-source project built without venture lock-in, telemetry monetization, or cloud memory fees.

Sponsorships directly fund:

- **Cross-platform CI & official code-signing certificates** — Apple Developer Program notarization and Windows Artifact Signing so installers run cleanly without Gatekeeper or SmartScreen warnings ([`docs/FIRMA.md`](docs/FIRMA.md)).
- **Hardware & open benchmarks** — maintaining reproducible retrieval, latency, and local-model energy benchmarks across Linux, macOS, and Windows.
- **Full-time independent maintenance** — keeping the core cognitive engine, MCP server, and open-core platform MIT-licensed and free of cloud lock-in.

<div align="center">

[![Sponsor Shiuglen on GitHub](https://img.shields.io/badge/Sponsor%20Esme%20on%20GitHub-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/Shiuglen)
[![Join GitHub Discussions](https://img.shields.io/badge/Join%20the%20Discussion-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Shiuglen/esme/discussions)

</div>

---

## Ecosystem & Community

| Repository | License | Description |
|---|---|---|
| **[`Shiuglen/esme`](https://github.com/Shiuglen/esme)** | MIT | Main monorepo: local cognitive mind (`daimon/`), multi-agent desktop app (`app/`), self-hosted Faro server (`faro/`), and MCP manifests (`mcp/`). |
| **[`Shiuglen/esme-platform`](https://github.com/Shiuglen/esme-platform)** | MIT | Open-core SDK and specifications: `.mind` portable format, module contracts, extension host sandbox, store verification, and evaluation harness. |

### Documentation & Project Links

- **Documentation Index:** [`docs/README.md`](docs/README.md)
- **Memory Benchmark Report:** [`docs/resultados/2026-10-20-banco-memoria.md`](docs/resultados/2026-10-20-banco-memoria.md)
- **Economic Equivalence Report:** [`docs/resultados/2026-10-20-equivalencia-economica.md`](docs/resultados/2026-10-20-equivalencia-economica.md)
- **Multi-Agent Concurrency Contract:** [`docs/TALLER-CONCURRENCY.md`](docs/TALLER-CONCURRENCY.md)
- **Installer Signing & Verification:** [`docs/FIRMA.md`](docs/FIRMA.md)
- **Community:** [Discussions](https://github.com/Shiuglen/esme/discussions) · [Q&A](https://github.com/Shiuglen/esme/discussions/categories/q-a) · [Ideas](https://github.com/Shiuglen/esme/discussions/categories/ideas) · [Contributing](CONTRIBUTING.md) · [Support](SUPPORT.md) · [Security](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Changelog](CHANGELOG.md)

---

## License & Third-Party Notice

- **Source code:** Licensed under the **MIT License** — see [`LICENSE`](LICENSE).
- **Optional ONNX Lens weights:** The default local encoder (`EmbeddingGemma-300M` ONNX) is not bundled in this repository; it is downloaded separately at setup time (`daimon init`) and is governed by Google's Gemma Terms of Use — see [`NOTICE`](NOTICE) for full attribution and details.

Your memory belongs to you and stays on your machine.
