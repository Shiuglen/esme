# Security Policy

Esme is designed as a local-first system that sits close to your code, your personal knowledge, and your AI provider credentials. We take security reports seriously and appreciate responsible disclosure.

---

## Supported Versions

Security fixes are applied to the `main` branch and released for the current minor version of each component:

| Component | Package / Directory | Supported Versions |
|---|---|---|
| Desktop Application | `app/` (`daimon-app`) | `0.2.x` & `main` |
| Local Cognitive Mind | `daimon/` (`daimon-esme`) | `0.1.x` & `main` |
| Faro Accounts & Releases Server | `faro/` (`esme-faro`) | `0.1.x` & `main` |

---

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, pull requests, or discussions.**

Use GitHub's Private Vulnerability Reporting flow:

👉 **[Report a vulnerability privately](https://github.com/Shiuglen/esme/security/advisories/new)**

Please include as much of the following as you can:

- Component and version / commit SHA affected (`daimon/`, `app/`, `faro/`, or packaging scripts).
- Clear reproduction steps or a minimal proof of concept.
- Potential impact (data exposure, arbitrary code execution, privilege escalation, signature bypass, auth bypass, etc.).
- Any suggested fix or mitigation, if you have one.

---

## Response Timeline

- **Initial acknowledgment:** within **72 hours**.
- **Triage & severity assessment:** within **7 calendar days**, with a target remediation plan.
- **Coordinated disclosure:** we will work with you to verify the patch and publish a security advisory once a fix is available. Credit will be given unless you prefer to remain anonymous.

---

## Security Scope

We are especially interested in vulnerabilities affecting:

### 1. Desktop Application (`app/`)
- Electron IPC channel validation, preload script exposure, `contextIsolation` / renderer sandbox escapes, or arbitrary shell execution via untrusted content.
- OS keychain / credential storage handling and leak paths in logs or crash reports.
- Workspace copy / `git worktree` isolation escapes where an agent can read or mutate files outside its assigned workspace boundary.
- Auto-updater and installer verification bypasses against pinned Ed25519 keys (`CLAVES_VERSIONES`) or SHA-512 digests ([`docs/FIRMA.md`](docs/FIRMA.md)).

### 2. Local Cognitive Mind (`daimon/`)
- Loopback HTTP server (`daimon/server.py`) authentication, `Host` / `Origin` checks, CORS enforcement, or team-mode (`--equipo`) role-permission bypasses.
- MCP (`stdio` / HTTP) tool input handling, prompt-injection escalation paths into privileged actions, or provenance/trust-level spoofing (`daimon/hechos.py`, `daimon/gate.py`).
- Secret redaction bypasses in the immune filter (`daimon/immune.py`).
- Unsafe file ingestion, path traversal, or lock-file races.

### 3. Faro Server (`faro/`)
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

- **Loopback-only local brain:** `daimon serve` binds exclusively to `127.0.0.1` with a per-session random bearer token and strict `Host`/`Origin` validation.
- **Secret redaction before storage:** `daimon/immune.py` strips common API keys, private keys, JWTs, bearer tokens, and passwords before memories are persisted.
- **Cryptographic release signing:** Release manifests and artifacts are signed offline with Ed25519 and verified with SHA-512 ([`docs/FIRMA.md`](docs/FIRMA.md)).
- **Automated scanning:** Continuous secret scanning with Gitleaks (`.github/workflows/secretos.yml`) and static security analysis with CodeQL (`.github/workflows/codeql.yml`).
