## Summary

<!-- Explain what changed and why. Keep PRs small and focused on one logical change. -->

## Area Affected

- [ ] `daimon/` (Python local mind / MCP server)
- [ ] `app/` (Electron desktop app)
- [ ] `faro/` (Self-hosted server)
- [ ] `mcp/` (MCP Registry manifests)
- [ ] `docs/` / community files

## Related Issue or Discussion

<!-- e.g., Fixes #123 or Related to Discussion #45 -->

## Verification

<!-- Describe how you verified this change and paste the commands you ran. -->

- [ ] Python tests: `pytest -q`
- [ ] App typecheck & tests: `cd app && npm run typecheck && npm test`
- [ ] Faro typecheck & tests: `cd faro && npm run typecheck && npm test`
- [ ] Benchmarks / measurements included (required for retrieval, latency, or idle CPU changes)

## Checklist

- [ ] My branch is based on `main` and contains clean, descriptive commits.
- [ ] I added or updated tests covering the change (and regression tests for bug fixes).
- [ ] I verified no secrets, API keys, `.env` files, personal memory databases, or private local paths are included.
- [ ] I did not introduce case-only filename collisions in the same directory (macOS/Windows safe).
- [ ] Documentation (`README.md`, `README.es.md`, `docs/`, or `CHANGELOG.md`) is updated if user-facing behavior changed.
