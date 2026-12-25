# Security Policy

Esme is designed as a local-first system that sits close to your code, your personal knowledge, your sandboxed agent executions, and your AI provider credentials. We take security reports seriously and appreciate responsible disclosure.

---

## Supported Versions

Security fixes are applied to the `main` branch and released for the current version of each component:

| Component | Package / Directory | Supported Versions |
|---|---|---|
| Esme Studio & Core Agent Harness | `nueva/esme/`, `nueva/harness/` | `5.x` & `main` |
| Pure-`std` Native Rust Core | `nueva/nucleo-rust/` (`esme-nucleo-rs`) | `3.35.x` & `main` |
| Native Tauri v2 Shell | `nueva/carcasa-nativa/` (`esme-carcasa-nativa`) | `0.1.x` & `main` |
| Mobile Companion & LAN Bridge | `nueva/movil/` (`esme-mando`, `esme-movil`) | `0.1.x` & `main` |
| Electron Desktop Application | `app/` (`daimon-app`) | `0.2.x` & `main` |
| Local Cognitive Mind | `daimon/` (`daimon-esme`) | `0.1.x` & `main` |
| Faro Accounts & Releases Server | `faro/` (`esme-faro`) | `0.1.x` & `main` |

---

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, pull requests, or discussions.**

Use GitHub's Private Vulnerability Reporting flow:

👉 **[Report a vulnerability privately](https://github.com/Shiuglen/esme/security/advisories/new)**

Please include as much of the following as you can:

- Component and version / commit SHA affected (`daimon/`, `nueva/harness/`, `nueva/esme/`, `nueva/nucleo-rust/`, `nueva/carcasa-nativa/`, `nueva/movil/`, `app/`, `faro/`, or packaging scripts).
- Clear reproduction steps or a minimal proof of concept.
- Potential impact (data exposure, arbitrary code execution, sandbox escape, privilege escalation, signature bypass, auth bypass, etc.).
- Any suggested fix or mitigation, if you have one.

---

## Response Timeline

- **Initial acknowledgment:** within **72 hours**.
- **Triage & severity assessment:** within **7 calendar days**, with a target remediation plan.
- **Coordinated disclosure:** we will work with you to verify the patch and publish a security advisory once a fix is available. Credit will be given unless you prefer to remain anonymous.

---

## Security Scope

We are especially interested in vulnerabilities affecting:

### 1. Core Agent Harness, Esme Studio, Rust Core & Native Shell (`nueva/`)
- `bubblewrap` OS sandbox escapes, `QuickJS-WASM` boundary escapes, capability token (`seL4`/`Capsicum`) or WASI `WIT` import-smuggling bypasses.
- Flight Laws (`Normal → Alternate → Direct`) or `ESME-MHS+` `E-STOP` bypasses allowing autonomous execution when degraded/latched.
- `AES-256-GCM` cloud key vault (`nueva/harness/src/motor-real/boveda-llaves-nube.ts`), CRDT zero-knowledge sync, Ed25519 team invitation/revocation, or Ed25519 update/store signature verification (`Install ≠ Authorize`).
- CDP/WebMCP browser isolation, anti-SSRF / cookie-exfiltration blocks, or prompt-injection containment in `esme-navegador-mcp`.
- Artifact sandbox / CSP bypasses or `postMessage` inspector escapes in `nueva/esme/`.
- Parser crashes, DoS, or memory/logic bugs in `nueva/nucleo-rust/` (`#![forbid(unsafe_code)]`) or loopback validation escapes in `nueva/carcasa-nativa/`.
- End-to-end encryption (`tweetnacl`), QR pairing, or allowlist bypasses in `nueva/movil/`.

### 2. Local Cognitive Mind (`daimon/`)
- Loopback HTTP server (`daimon/server.py`) authentication, `Host` / `Origin` checks, CORS enforcement, or team-mode (`--equipo`) role-permission bypasses.
- MCP (`stdio` / HTTP) tool input handling, prompt-injection escalation paths into privileged actions, or provenance/trust-level spoofing (`daimon/hechos.py`, `daimon/gate.py`, `daimon/puente_estudio.py`).
- Secret redaction or immune exclusion bypasses (`daimon/immune.py`, `daimon/gobernanza_rutas.py`).
- Unsafe file ingestion, path traversal, or lock-file races.

### 3. Electron Desktop Application (`app/`)
- Electron IPC channel validation, preload script exposure, `contextIsolation` / renderer sandbox escapes, or arbitrary shell execution via untrusted content.
- OS keychain / credential storage handling and leak paths in logs or crash reports.
- Workspace copy / `git worktree` isolation escapes where an agent can read or mutate files outside its assigned workspace boundary.
- Auto-updater and installer verification bypasses against pinned Ed25519 keys (`CLAVES_VERSIONES`) or SHA-512 digests ([`docs/FIRMA.md`](docs/FIRMA.md)).

### 4. Faro Server (`faro/`)
- WebAuthn / Passkey ceremony validation, challenge replay, or RP ID / Origin mismatches.
- OAuth / OIDC flows (Google, GitHub, Apple), RFC 8628 device authorization, EdDSA JWT signing/rotation, or refresh-token family reuse detection.
- Rate limiting bypasses, session/account takeover, privilege escalation between roles, or sensitive token leaks in HTTP/Caddy logs.
- Ed25519 release manifest signature verification or chunked upload integrity checks.

### Out of Scope
- Vulnerabilities in third-party LLM provider APIs or external CLI tools themselves (please report those to their respective vendors).
- Commands or actions explicitly approved and executed by the local user on their own machine.
- Denial-of-service requiring local physical or root access to the user's own computer.
- Missing OS vendor code-signing certificates when building unsigned local/community builds (documented openly in [`docs/FIRMA.md`](docs/FIRMA.md)).

---

## Security Practices in This Repository

- **Loopback-only local servers:** `daimon serve`, `esme-arrancar`, and `esme_nativo` bind exclusively to `127.0.0.1` with per-session bearer tokens (`0600`) and strict `Host`/`Origin` validation.
- **Defense-in-depth sandboxing:** Linux `bubblewrap`, `QuickJS-WASM`, `#![forbid(unsafe_code)]` zero-dependency Rust core, and `Direct Law` / `E-STOP` fail-closed interlocks.
- **Secret redaction before storage:** `daimon/immune.py` and the harness redaction layer strip API keys, private keys, JWTs, bearer tokens, and passwords before memories or logs are persisted.
- **Cryptographic release signing:** Release manifests and artifacts are signed offline with Ed25519 and verified with SHA-256/SHA-512 ([`docs/FIRMA.md`](docs/FIRMA.md)).
- **Automated scanning:** Continuous secret scanning with Gitleaks (`.github/workflows/secretos.yml`), architectural/security quality gate (`nueva/harness/scripts/puerta-calidad.mjs`), and static security analysis with CodeQL (`.github/workflows/codeql.yml`).
