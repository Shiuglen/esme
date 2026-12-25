# Contributing to Esme

Thank you for your interest in contributing to **Esme**! Whether you are fixing a bug, improving retrieval quality, refining the desktop workspace, hardening Faro, or clarifying documentation, your help is welcome.

Please read our [Code of Conduct](CODE_OF_CONDUCT.md) before participating.

---

## Where Should Your Change Go?

Esme is split cleanly across two MIT-licensed repositories:

- **[`Shiuglen/esme`](https://github.com/Shiuglen/esme)** (this repository):
  - `daimon/` — Local cognitive memory engine (Python), ONNX Lens, Hippocampus, living facts, Thalamus ranker, Dream consolidation, immune filter, MCP server, and loopback HTTP brain.
  - `app/` — Electron + React 19 + TypeScript multi-agent desktop application.
  - `faro/` — Optional self-hosted accounts, WebAuthn Passkeys, and Ed25519-signed release server.
  - `mcp/` — Model Context Protocol Registry manifests.
- **[`Shiuglen/esme-platform`](https://github.com/Shiuglen/esme-platform)**:
  - Open specifications (`estandar/`), `.mind` portable format, module contracts, extension host sandbox, store verification, and shared SDK/benchmarks.

If you are adding or modifying shared schemas, module specs, or extension host APIs, start in `Shiuglen/esme-platform`.

---

## Prerequisites

- **Git**
- **Python 3.12+** (Python 3.13 is used in CI)
- **Node.js 22.22+** (Node.js 24 LTS is recommended and used in CI)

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
```

Run a targeted test file:

```bash
pytest -q tests/test_cerrojo.py
```

### 2. Desktop App (`app/`)

Install dependencies and launch in development mode:

```bash
cd app
npm ci
npm run dev
```

Useful scripts inside `app/`:

```bash
npm run typecheck    # TypeScript type checking (tsc --noEmit)
npm test             # Run Vitest unit & integration suite
npm run build        # Production electron-vite build
```

> **Cross-platform filename rule:** Never create two files in the same directory whose names differ only in capitalization (for example, `panel.ts` alongside `Panel.tsx`). Case-insensitive filesystems on macOS and Windows will collide.

### 3. Faro Server (`faro/`)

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
npm start            # listens on http://127.0.0.1:8787
```

---

## Pull Request Workflow

1. **Discuss large changes first:** For new features or architectural changes, open a thread in [GitHub Discussions (Ideas)](https://github.com/Shiuglen/esme/discussions/categories/ideas) before investing heavy engineering time.
2. **Branch from `main`:** Create a focused branch off `main` (`git checkout -b fix/short-description` or `feat/short-description`).
3. **Keep PRs small and single-purpose:** One logical change per pull request makes review faster and rollback safer.
4. **Write tests first (TDD):** Every bug fix should include a regression test that fails without the fix. New features should cover both happy paths and failure boundaries.
5. **Measure retrieval & performance claims:** Esme's core engineering principle is *measure against real tasks*. If your PR touches retrieval ranking (`thalamus.py`, `hippocampus.py`, `hechos.py`), idle CPU usage, or bundle/startup performance, include before-and-after numbers in your PR description.
6. **Verify locally before opening your PR:**
   - Python changes: `pytest -q`
   - App changes: `cd app && npm run typecheck && npm test`
   - Faro changes: `cd faro && npm run typecheck && npm test`
7. **Write clear commit messages:** Explain *what* changed and *why*. Never force-push shared history.

All pull requests are validated by GitHub Actions CI (`pruebas.yml`, `faro.yml`, `secretos.yml`, and `codeql.yml`).

---

## Security & Privacy Rules

Because Esme handles local personal memories and provider credentials, strict hygiene is mandatory for every contribution:

- **Never commit secrets or credentials:** No API keys, OAuth client secrets, `.env` files, private Ed25519 keys, or tokens. CI runs Gitleaks across git history (`secretos.yml`). If you have `gitleaks` installed locally, you can check with `gitleaks git . --redact`.
- **Never commit personal data:** Never include real `mem.db` databases, personal chat exports, real local filesystem paths, private hostnames, or user-specific fixtures. Use synthetic test fixtures only.
- **Never weaken security boundaries:** Loopback-only binding (`127.0.0.1`), token/origin checks in `daimon/server.py`, Electron preload/IPC isolation, and secret redaction in `daimon/immune.py` are load-bearing invariants.
- **Reporting vulnerabilities:** Never open a public issue or PR for a security vulnerability. Follow [`SECURITY.md`](SECURITY.md) to report it privately.

---

## License

By contributing to Esme, you agree that your contributions will be licensed under the **MIT License** ([`LICENSE`](LICENSE)).
