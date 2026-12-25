# Esme (`daimon-esme`) — Guía de desarrollo

Esme es un sistema cognitivo local con red neuronal propia y app de escritorio que conecta a cualquier IA bajo una sola memoria. Consulta [`docs/README.md`](docs/README.md) para el índice completo de documentación y [`docs/ESME.md`](docs/ESME.md) para la visión y arquitectura del producto.

## Estructura del repositorio

| Ruta | Lenguaje / Stack | Qué hace |
|---|---|---|
| `daimon/` | Python ≥ 3.12 | Núcleo cognitivo local: Lente ONNX (`lens.py`), Hipocampo (`hippocampus.py`), Tálamo (`thalamus.py`), Sueño (`suenio.py`), puerta MCP (`gate.py`), servidor HTTP + Agent Card (`server.py`, `agent_card.py`) y CLI (`cli.py`). |
| `app/` | Electron · React 19 · TypeScript · Vite | Aplicación de escritorio multiplataforma (Linux, Windows, macOS): Taller con copias aisladas (`git worktree`), motores ACP/CLI/propio, relevo por cuota/contexto, escalera de modelos, panel de Uso y pieles. |
| `faro/` | Node ≥ 22.18 · TypeScript · Hono | Servidor opcional autoalojado para cuentas sin contraseña, dispositivos (RFC 8628), canales y distribución de versiones firmadas con Ed25519. |
| `mcp/` | JSON / Node | Manifiestos y utilidades de publicación para el registro MCP. |
| `scripts/` | Python / Node | Bancos de evaluación reproducibles (memoria, equivalencia económica, voz, consumo en reposo, sesiones) y utilidades de empaquetado/firma. |
| `tests/` | Python (`pytest`) | Suite de pruebas unitarias y de integración del núcleo `daimon/`. |
| `docs/` | Markdown | Especificaciones de diseño (`superpowers/specs/`), investigación técnica (`investigacion/`), bancos de pruebas (`resultados/`) y guías de operación (`FIRMA.md`, `TALLER-CONCURRENCY.md`). |

## Comandos de desarrollo y verificación

### Núcleo cognitivo (`daimon/`)
```bash
python3 -m venv .venv
.venv/bin/pip install -e ".[model2vec]" pytest
.venv/bin/pytest -q
```
Con `uv`:
```bash
uv run -q --with pytest pytest
```

### App de escritorio (`app/`)
```bash
cd app
npm install
npm test                  # Vitest (suite completa)
npx vitest run <fichero>  # Pruebas específicas
npm run typecheck         # tsc --noEmit
npm run dev               # Desarrollo (Electron + Vite)
```
Para verificar una compilación sin sobrescribir `app/out`, usa `--outDir` hacia un directorio temporal.

### Servidor Faro (`faro/`)
```bash
cd faro
npm install
npm test
npm run typecheck
```

## Convenciones del repositorio

- **Rama principal:** `main`. Usa pull requests pequeños y enfocados en un solo cambio, con `pytest`, `vitest` y `typecheck` en verde antes de fusionar.
- **Pruebas y verificación:** prioriza TDD para lógica pura y reglas críticas; comprueba que las pruebas fallen cuando rompes la invariante que protegen.
- **Consumo mínimo en reposo:** no añadas bucles activos, temporizadores innecesarios ni animaciones en reposo (0 animaciones y ~0 % de CPU cuando no hay tareas en marcha). Los recursos pesados (modelos, ventanas auxiliares) se cargan bajo demanda y se liberan por inactividad.
- **Compatibilidad de nombres en macOS/Windows:** nunca coloques dos archivos que solo difieran en mayúsculas/minúsculas en el mismo directorio (por ejemplo, `foo.ts` junto a `Foo.tsx`).
- **Seguridad y privacidad:** nunca incluyas secretos, tokens, claves privadas ni rutas locales personales en el código, pruebas o documentación. Los tests que necesiten claves o respuestas de API deben usar fixtures sintéticos o dobles en memoria.
- **Verificación visual de animaciones/lienzos:** si necesitas capturar o medir vistas del laboratorio (`http://localhost:5173/laboratorio.html`), usa un Chromium headless dedicado (`--headless=new`), ya que las ventanas ocultas o sin foco en escritorio pueden estrangular `requestAnimationFrame`.
