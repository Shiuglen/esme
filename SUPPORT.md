# Support

Need help installing Esme, connecting an MCP client, launching Esme Studio or the Agent Harness, compiling the Rust core, pairing the mobile companion, or self-hosting Faro? Here is the fastest place to reach the right channel.

---

## Where to Go

| Topic | Channel |
|---|---|
| **Questions, setup help & troubleshooting** | [GitHub Discussions — Q&A](https://github.com/Shiuglen/esme/discussions/categories/q-a) |
| **Feature requests, workflows & design ideas** | [GitHub Discussions — Ideas](https://github.com/Shiuglen/esme/discussions/categories/ideas) |
| **General community chat & showcases** | [GitHub Discussions](https://github.com/Shiuglen/esme/discussions) |
| **Reproducible bugs** | [Open a Bug Report](https://github.com/Shiuglen/esme/issues/new/choose) |
| **Security vulnerabilities (private)** | [GitHub Security Advisories](https://github.com/Shiuglen/esme/security/advisories/new) — see [`SECURITY.md`](SECURITY.md) |
| **Open-core SDK, `.mind` specs & modules** | [`Shiuglen/esme-platform`](https://github.com/Shiuglen/esme-platform) |
| **Sponsoring ongoing development** | [GitHub Sponsors (`@Shiuglen`)](https://github.com/sponsors/Shiuglen) |

---

## Documentation First

Many setup and architecture questions are already answered in the repository:

- **Overview & Quick Start:** [`README.md`](README.md) · [`README.es.md`](README.es.md)
- **Documentation Index:** [`docs/README.md`](docs/README.md) · [`docs/ESME.md`](docs/ESME.md) · [`nueva/ESME-V3-MAESTRO.md`](nueva/ESME-V3-MAESTRO.md)
- **Benchmarks:** [`docs/resultados/2026-10-20-banco-memoria.md`](docs/resultados/2026-10-20-banco-memoria.md) · [`docs/resultados/2026-10-20-equivalencia-economica.md`](docs/resultados/2026-10-20-equivalencia-economica.md)
- **Multi-Agent Concurrency Contract:** [`docs/TALLER-CONCURRENCY.md`](docs/TALLER-CONCURRENCY.md)
- **Installer Signing & OS Gatekeeper/SmartScreen Notes:** [`docs/FIRMA.md`](docs/FIRMA.md)

---

## How to Get a Faster Answer

When posting a question or bug report, please include:

1. **Component:** `daimon` (Python mind / MCP), `nueva/esme` (Esme Studio), `nueva/harness` (Agent Harness), `nueva/nucleo-rust` / `nueva/carcasa-nativa` (Rust Core / Tauri Shell), `nueva/movil` (Mobile Companion), `app` (Electron workspace), or `faro` (self-hosted server).
2. **Environment:** Operating system and version, Python version (`python3 --version`), Node.js version (`node --version`), and/or Rust version (`rustc --version`).
3. **MCP client (if applicable):** Claude Code, Codex, Gemini CLI, Qwen Code, OpenCode, Cline, Cursor, or custom.
4. **Minimal reproduction steps** and the **exact error output**.

> **Privacy reminder:** Never paste API keys, `.env` files, personal memory snippets (`mem.db`), or private hostnames into public issues or discussions. Redact sensitive values before posting.
