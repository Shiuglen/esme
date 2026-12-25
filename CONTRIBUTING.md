# Contributing to Esme

Thank you for your interest in contributing to **Esme**! Whether you are fixing a bug, improving retrieval quality, evolving Esme Studio, extending the Core Agent Harness, optimizing the pure-`std` Rust core, refining the mobile companion, hardening Faro, or clarifying documentation, your help is welcome.

Please read our [Code of Conduct](CODE_OF_CONDUCT.md) before participating.

---

## Where Should Your Change Go?

Esme is split cleanly across two MIT-licensed repositories:

- **[`Shiuglen/esme`](https://github.com/Shiuglen/esme)** (this monorepo):
  - `daimon/` — Local cognitive memory engine (Python), ONNX Lens, Hippocampus, living facts, Thalamus ranker, Dream consolidation, configurable immune filter, MCP server, loopback HTTP brain, and studio bridge.
  - `nueva/esme/` — Esme Studio v3–v5.1 (React 19, Vite 8, TypeScript, Tailwind CSS v4).
  - `nueva/harness/` — Core Agent Harness (TypeScript, `bubblewrap`, QuickJS-WASM, SSE/WS API, CDP/WebMCP browser, CRDT sync, Ed25519 store/updates, avionics Flight Laws, `ESME-MHS+`).
  - `nueva/nucleo-rust/` — Zero-dependency pure-`std` Rust native core (`esme-nucleo-rs`, `#![forbid(unsafe_code)]`).
  - `nueva/carcasa-nativa/` — Native Tauri v2 desktop shell and pure-`std` `esme_nativo` loopback supervisor.
  - `nueva/movil/` — Expo / React Native mobile companion (`app/`) and E2EE `tweetnacl`/Bonjour LAN bridge (`puente/`).
  - `nueva/tienda-app/`, `nueva/catalogo/`, `nueva/adn/`, `nueva/skills-propias/` — Signed Store UI, FTS5 capability catalog, Design DNA tokens, and audited workflow skills.
  - `app/` — Electron 44 + React 19 + TypeScript multi-agent desktop application.
  - `faro/` — Optional self-hosted accounts, WebAuthn Passkeys, and Ed25519-signed release server.
  - `mcp/` — Model Context Protocol Registry manifests.
- **[`Shiuglen/esme-platform`](https://github.com/Shiuglen/esme-platform)**:
  - Open specifications (24 formal specs), `.mind` portable format, module contracts, deny-all extension host sandbox, store verification, and shared SDK/benchmarks.

If you are adding or modifying shared schemas, module specs, or extension host APIs, start in `Shiuglen/esme-platform`.

---

## Prerequisites

- **Git**
- **Python 3.12+** (Python 3.13 is used in CI)
- **Node.js 22.22+** (**Node.js 24 LTS** is recommended and used in CI)
- **Rust stable (`rustup`, edition 2021)** — required for `nueva/nucleo-rust/` and `nueva/carcasa-nativa/`
- **Linux `bubblewrap` (`bwrap`)** — recommended on Linux for full OS-sandbox harness tests (`sudo apt install bubblewrap`)

---

## Local Development Setup

Clone the repository from the `main` branch:

```bash
git clone https://github.com/Shiuglen/esme.git
cd esme
```

### 1. Python Mind (`daimon/`)

Create a virtual environment and install in editable mode with test dependencies:

```bash
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install --upgrade pip
pip install -e ".[model2vec]" pytest
```

Optional extras:
- `pip install -e ".[voz]"` — Local speech-to-text (`faster-whisper`) and text-to-speech (`piper-tts`).

Initialize a local test mind (downloads the ~316 MB `EmbeddingGemma-300M` int8 ONNX Lens once into `~/.local/share/esme/modelos/`):

```bash
daimon init --home ~/.esme/mente-dev
```

Run the Python test suite:

```bash
pytest -q
pytest -q tests/test_cerrojo.py   # targeted test file
```

### 2. Core Agent Harness (`nueva/harness/`)

```bash
cd nueva/harness
npm ci
npm run tipos                     # tsc --noEmit
node scripts/puerta-calidad.mjs   # unified architectural & security quality gate
npm test                          # Vitest suite (158 test files)
```

Launch the local Studio + Harness portal:

```bash
npm run arrancar -- --solo-diagnostico --datos ~/.local/share/esme-portal
npm run arrancar -- --puerto 3840 --datos ~/.local/share/esme-portal
```

### 3. Esme Studio (`nueva/esme/`)

```bash
cd nueva/esme
npm ci
npm run tipos                     # tsc --noEmit
npm test                          # Vitest UI suite (30 test files)
npm run build                     # production Vite build (tsc + vite build)
npm run dev                       # Vite dev server
```

### 4. Native Rust Core (`nueva/nucleo-rust/`) & Tauri v2 Shell (`nueva/carcasa-nativa/`)

`nueva/nucleo-rust/` must stay **100% pure `std`** with **zero external crates** and `#![forbid(unsafe_code)]`.

```bash
# Rust native core (esme-nucleo-rs)
cd nueva/nucleo-rust
cargo test
cargo build --release

# Tauri v2 native shell & loopback guardian
cd ../carcasa-nativa
cargo test
# Full native desktop build (requires Tauri CLI v2 & OS WebView dev headers):
# cargo tauri build
```

### 5. Mobile Companion & LAN Bridge (`nueva/movil/`)

```bash
# E2EE tweetnacl + Bonjour LAN bridge (esme-movil)
cd nueva/movil/puente
npm ci
npm run tipos
npm test
npm run puente                    # start local bridge + pairing QR

# Expo / React Native companion app (esme-mando)
cd ../app
npm ci
npm run tipos
npm test
npm start                         # Expo dev server (or `npm run web`)
```

### 6. Design DNA (`nueva/adn/`) & Signed Store UI (`nueva/tienda-app/`)

```bash
# Design DNA (edit adn.json only, then regenerate)
cd nueva/adn
npm ci
npm run generar
npm run tipos && npm test

# Signed Store UI
cd ../tienda-app
npm ci
npm run typecheck && npm run build
```

### 7. Electron Desktop App (`app/`)

```bash
cd app
npm ci
npm run typecheck                 # tsc --noEmit
npm test                          # Vitest unit & integration suite
npm run build                     # production electron-vite build
npm run dev                       # launch Electron + Vite dev app
```

> **Cross-platform filename rule:** Never create two files in the same directory whose names differ only in capitalization (for example, `panel.ts` alongside `Panel.tsx`). Case-insensitive filesystems on macOS and Windows will collide.

### 8. Faro Server (`faro/`)

Faro executes TypeScript natively on Node.js 22.18+ / 24 LTS using built-in `node:sqlite`:

```bash
cd faro
npm ci
npm run typecheck
npm test
```

To run the full browser-backed WebAuthn/CSP test suite with Playwright:

```bash
npx playwright install chromium
FARO_NAVEGADOR=1 npm test
```

To start a local instance:

```bash
npm run faro -- crear-creador --correo dev@example.com
npm start                         # listens on http://127.0.0.1:8787
```

---

## Pull Request Workflow

1. **Discuss large changes first:** For new features or architectural changes, open a thread in [GitHub Discussions (Ideas)](https://github.com/Shiuglen/esme/discussions/categories/ideas) before investing heavy engineering time.
2. **Branch from `main`:** Create a focused branch off `main` (`git checkout -b fix/short-description` or `feat/short-description`).
3. **Keep PRs small and single-purpose:** One logical change per pull request makes review faster and rollback safer.
4. **Write tests first (TDD):** Every bug fix should include a regression test that fails without the fix. New features should cover both happy paths and failure boundaries.
5. **Measure retrieval & performance claims:** Esme's core engineering principle is *measure against real tasks*. If your PR touches retrieval ranking (`thalamus.py`, `hippocampus.py`, `hechos.py`), Rust core latency, idle CPU usage, or bundle/startup performance, include before-and-after numbers in your PR description.
6. **Verify locally before opening your PR:**
   - Python (`daimon/`): `pytest -q`
   - Harness (`nueva/harness/`): `cd nueva/harness && npm run tipos && node scripts/puerta-calidad.mjs && npm test`
   - Studio (`nueva/esme/`): `cd nueva/esme && npm run tipos && npm run build && npm test`
   - Rust (`nueva/nucleo-rust/` & `nueva/carcasa-nativa/`): `cargo test`
   - Mobile (`nueva/movil/puente/` & `nueva/movil/app/`): `npm run tipos && npm test`
   - Electron (`app/`): `cd app && npm run typecheck && npm test`
   - Faro (`faro/`): `cd faro && npm run typecheck && npm test`
7. **Write clear commit messages:** Explain *what* changed and *why*. Never force-push shared history.

All pull requests are validated by GitHub Actions CI (`pruebas.yml`, `nueva-esme.yml`, `faro.yml`, `secretos.yml`, and `codeql.yml`).

---

## Security & Privacy Rules

Because Esme handles local personal memories, sandboxed agent execution, and provider credentials, strict hygiene is mandatory for every contribution:

- **Never commit secrets or credentials:** No API keys, OAuth client secrets, `.env` files, private Ed25519 keys, or tokens. CI runs Gitleaks across git history (`secretos.yml`). If you have `gitleaks` installed locally, you can check with `gitleaks git . --redact`.
- **Never commit personal data:** Never include real `mem.db` databases, personal chat exports, real local filesystem paths, private hostnames/IPs, or user-specific fixtures. Use synthetic test fixtures only.
- **Never weaken security boundaries:** Loopback-only binding (`127.0.0.1`), token/origin checks in `daimon/server.py` and `nueva/harness/`, `bubblewrap` / `QuickJS-WASM` sandboxing, `Direct Law` / `E-STOP` fail-closed invariants, `#![forbid(unsafe_code)]` in `nueva/nucleo-rust/`, Electron preload/IPC isolation, and secret redaction in `daimon/immune.py` are load-bearing invariants.
- **Reporting vulnerabilities:** Never open a public issue or PR for a security vulnerability. Follow [`SECURITY.md`](SECURITY.md) to report it privately.

---

## License

By contributing to Esme, you agree that your contributions will be licensed under the **MIT License** ([`LICENSE`](LICENSE)) — or `MIT OR Apache-2.0` for contributions to `nueva/carcasa-nativa/`.
