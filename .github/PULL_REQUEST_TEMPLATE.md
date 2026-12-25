## Summary

<!-- Explain what changed and why. Keep PRs small and focused on one logical change. -->

## Area Affected

- [ ] `daimon/` (Python local mind / MCP server)
- [ ] `nueva/esme/` (Esme Studio v3–v5.1)
- [ ] `nueva/harness/` (Core Agent Harness)
- [ ] `nueva/nucleo-rust/` or `nueva/carcasa-nativa/` (Rust Core / Tauri v2 Shell)
- [ ] `nueva/movil/` (Mobile Companion & E2EE LAN Bridge)
- [ ] `nueva/tienda-app/`, `nueva/catalogo/`, `nueva/adn/`, or `nueva/skills-propias/`
- [ ] `app/` (Electron desktop app)
- [ ] `faro/` (Self-hosted server)
- [ ] `mcp/` (MCP Registry manifests)
- [ ] `docs/` / community files

## Related Issue or Discussion

<!-- e.g., Fixes #123 or Related to Discussion #45 -->

## Verification

<!-- Describe how you verified this change and paste the commands you ran. -->

- [ ] Python tests: `pytest -q`
- [ ] Agent Harness: `cd nueva/harness && npm run tipos && node scripts/puerta-calidad.mjs && npm test`
- [ ] Esme Studio: `cd nueva/esme && npm run tipos && npm run build && npm test`
- [ ] Rust Core / Native Shell: `cargo test`
- [ ] Mobile Companion / Bridge: `npm run tipos && npm test`
- [ ] Electron App: `cd app && npm run typecheck && npm test`
- [ ] Faro Server: `cd faro && npm run typecheck && npm test`
- [ ] Benchmarks / measurements included (required for retrieval, latency, or idle CPU changes)

## Checklist

- [ ] My branch is based on `main` and contains clean, descriptive commits.
- [ ] I added or updated tests covering the change (and regression tests for bug fixes).
- [ ] I verified no secrets, API keys, `.env` files, personal memory databases, or private local paths are included.
- [ ] I did not introduce case-only filename collisions in the same directory (macOS/Windows safe).
- [ ] Documentation (`README.md`, `README.es.md`, `docs/`, or `CHANGELOG.md`) is updated if user-facing behavior changed.
