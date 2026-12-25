<!-- mcp-name: io.github.Shiuglen/esme -->

<div align="right">

[English](README.md) | **Español**

</div>

<div align="center">

<img src="app/resources/esme.png" width="128" height="128" alt="Logotipo de Esme" />

# Esme

### Todas tus IAs, una sola mente local.

**«Adiós a los `.md`»:** Esme es un sistema de memoria cognitiva local y un entorno de escritorio multiagente que da a *cualquier* IA — Claude Code, Codex, Gemini CLI, Qwen Code, OpenCode, Cline, Cursor o tus propios agentes MCP — una sola mente viva que vive en tu equipo.

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="Licencia: MIT" /></a>
  <a href="https://github.com/Shiuglen/esme/actions/workflows/pruebas.yml"><img src="https://github.com/Shiuglen/esme/actions/workflows/pruebas.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="https://github.com/Shiuglen/esme/actions/workflows/codeql.yml"><img src="https://github.com/Shiuglen/esme/actions/workflows/codeql.yml/badge.svg?branch=main" alt="CodeQL" /></a>
  <a href="https://github.com/Shiuglen/esme/actions/workflows/secretos.yml"><img src="https://github.com/Shiuglen/esme/actions/workflows/secretos.yml/badge.svg?branch=main" alt="Escaneo de secretos" /></a>
  <a href="https://github.com/Shiuglen/esme/discussions"><img src="https://img.shields.io/github/discussions/Shiuglen/esme?logo=github&label=Discussions" alt="GitHub Discussions" /></a>
  <a href="https://github.com/sponsors/Shiuglen"><img src="https://img.shields.io/badge/Sponsor-Shiuglen-ea4aaa?logo=githubsponsors&logoColor=white" alt="Patrocinar a Shiuglen" /></a>
</p>
<p>
  <a href="#conecta-cualquier-cliente-mcp"><img src="https://img.shields.io/badge/MCP-Compatible-5ef0d4?labelColor=11141b" alt="Compatible con MCP" /></a>
  <a href="pyproject.toml"><img src="https://img.shields.io/badge/Python-3.12%2B-3776AB?logo=python&logoColor=white" alt="Python 3.12+" /></a>
  <a href="app/package.json"><img src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22+" /></a>
</p>

[Inicio rápido](#inicio-rápido) · [¿Por qué Esme?](#por-qué-esme) · [Resultados medidos](#resultados-medidos) · [Arquitectura](#arquitectura) · [Documentación](docs/README.md) · [Patrocinar](#patrocina-esme)

</div>

---

## ¿Por qué Esme?

Casi todas las soluciones de memoria para IAs obligan a elegir entre dos extremos incómodos: mantener ficheros Markdown a mano para cada herramienta o mandar tu contexto de trabajo a una API de memoria en la nube. Esme toma otro camino:

- **Una mente persistente y local por MCP (`daimon/`):** Expón una única mente viva por el protocolo estándar Model Context Protocol (`daimon serve-mcp`) o por HTTP local (`daimon serve`). Cualquier cliente conectado — Claude Code, Codex, Gemini CLI, Qwen Code, OpenCode, Cline, Cursor, Goose o un agente propio — comparte la misma memoria en SQLite y vectores en tu disco. Un ranker aprendido (**el Tálamo**) decide *qué* contexto darle a cada IA y *cuánto*, mejorando a partir de las señales de `feedback`.
- **Entorno de escritorio multiagente (`app/`):** Construido con Electron, React 19, TypeScript, Tailwind CSS v4 y Vercel AI SDK. Cada agente trabaja en una copia aislada de tu carpeta o repositorio (`git worktree` / copia independiente) para que dos tareas simultáneas nunca se pisen los ficheros ([contrato de concurrencia](docs/TALLER-CONCURRENCY.md)). Puedes revisar diffs en vivo, aplicar o deshacer el 100 % de los cambios (y de lo aprendido), y pasar el relevo con el parche real a otro proveedor si se acaba tu cuota.
- **Sin ataduras en la nube y con seguridad desde el diseño:**
  - **Embeddings 100 % locales en CPU:** Usa una Lente ONNX cuantizada (`EmbeddingGemma-300M` int8) sobre ONNX Runtime — sin Ollama, sin bases vectoriales remotas y sin suscripciones.
  - **Sistema inmune integrado (`daimon/immune.py`):** Redacta automáticamente claves API, llaves privadas, JWTs, tokens Bearer, cadenas de conexión y contraseñas antes de que entren en la memoria.
  - **Hechos vivos con procedencia y caducidad (`daimon/hechos.py`):** Registra de dónde viene cada recuerdo y qué IA lo escribió, sustituye hechos antiguos conservando el historial, caduca apuntes con fecha y evita que una suposición de una IA sobrescriba lo que dijiste tú.
  - **Versiones firmadas con Ed25519 y servidor opcional autoalojado (`faro/`):** Los instaladores y actualizaciones se comprueban con llaves públicas Ed25519 fijadas y suma SHA-512 ([`docs/FIRMA.md`](docs/FIRMA.md)). Si quieres cuentas sin contraseña (Passkeys/WebAuthn), canales de equipo o despliegues escalonados, `faro/` corre en un solo proceso Node.js + SQLite sin hacer nunca inferencia sobre tu memoria.
- **Base modular *open core*:** Los contratos abiertos, el formato portable `.mind`, el host de extensiones aislado y la maquinaria de medición viven en el repositorio hermano con licencia MIT [`Shiuglen/esme-platform`](https://github.com/Shiuglen/esme-platform).

---

## Resultados medidos

En Esme rige una regla sencilla: *toda mejora se mide contra tareas reales; si el número no mejora, no entra*. Estas cifras salen directamente de los informes reproducibles del repositorio.

### Calidad y velocidad de recuperación (Esme frente a mem0)

Medido con el mismo corpus (**5.768 recuerdos vivos**), las mismas **35 preguntas ocultas** (literales y parafraseadas), el mismo **presupuesto de 1.500 tokens**, el mismo empaquetador por palabras y el **mismo codificador ONNX local** (`EmbeddingGemma-300M` int8), para medir la recuperación y el corte del contexto sin sesgos de modelo.

| Memoria | Acierto literal | Tokens literales | Acierto paráfrasis | Tokens paráfrasis | Latencia / pregunta |
|---|---:|---:|---:|---:|---:|
| **Esme (el Tálamo)** | **0,929** | **1.124** | **0,900** | **1.246** | **482 ms** |
| RAG denso (línea base de Esme) | 0,900 | 1.498 | 0,871 | 1.498 | — |
| **mem0** (`mem0ai` 2.2.1, Qdrant + BM25) | 0,857 | 1.499 | 0,757 | 1.499 | 697 ms |
| BM25 (línea base) | 0,857 | 1.498 | 0,729 | 1.498 | — |
| Recorte directo (primeros 1.500 tokens) | 0,000 | 1.500 | — | — | — |

- **+7,2 puntos** en preguntas literales (`0,929` frente a `0,857`) usando **un 25 % menos de contexto** (`1.124` frente a `1.499` tokens).
- **+14,3 puntos** en preguntas parafraseadas (`0,900` frente a `0,757`) usando **un 17 % menos de contexto** (`1.246` frente a `1.499`), justo donde la coincidencia literal deja de bastar.
- **Un 31 % menos de latencia** (`482 ms` frente a `697 ms`, incluyendo la codificación de la consulta en CPU).
- *Alcance del banco:* Se compara recuperación pura en local (`infer=False`, configuración por defecto sin reordenado con LLM). La consolidación con LLM de mem0 queda fuera de esta medición y se detalla abiertamente en el informe.

Metodología completa, desglose pregunta a pregunta y script reproducible: [`docs/resultados/2026-10-20-banco-memoria.md`](docs/resultados/2026-10-20-banco-memoria.md).

### Equivalencia económica (local frente a APIs de pago)

Medido sobre **74 turnos reales de agentes** (2,06 M de tokens de entrada y 0,47 M de salida) con precios públicos de `models.dev` y tarifas públicas de memoria en la nube (solo lecturas, con 1.157 tokens/tarea):

| Concepto (por cada 1.000 tareas equivalentes) | APIs de pago + memoria nube | Esme (local) |
|---|---:|---:|
| Inferencia del modelo (mismo peso) | 6,75 $ | 0,00 $ |
| Recuperación de memoria (Hindsight Cloud / Mem0 Starter–Pro) | 0,87 – 4,98 $ | 0,00 $ |
| Electricidad local (GPU con modelo 9B: 19 W reposo, 43 W pico) | — | ~0,05 € |
| **Total por 1.000 tareas** | **7,62 – 11,73 $** | **~0,05 €** |

En los 74 turnos registrados directamente: **0,4996 $** con APIs de pago frente a **0,0000 $** en local. Informe completo y script: [`docs/resultados/2026-10-20-equivalencia-economica.md`](docs/resultados/2026-10-20-equivalencia-economica.md).

---

## Arquitectura

```mermaid
flowchart TB
    subgraph Clients["Agentes y clientes conectados"]
        MCPClients["Claude Code · Codex · Gemini CLI · OpenCode · Cline · Cursor"]
    end

    subgraph Desktop["App de escritorio (app/)"]
        UI["Interfaz React 19 + Tailwind v4 — Diffs, Deshacer, Uso, Memoria"]
        Taller["Taller multiagente — Copias aisladas y relevo por cuota"]
        Platform["esme-platform (Open Core MIT) — Contratos, .mind, Extension Host"]
        UI <--> Taller
        Taller --- Platform
    end

    subgraph Mind["Mente cognitiva local (daimon/)"]
        Gate["Puerta MCP (gate.py) — stdio / HTTP"]
        HTTP["Cerebro local (server.py) — 127.0.0.1, Token Guard, SSE, Agent Card"]
        Immune["Sistema inmune (immune.py) — Redacción de secretos y exclusiones"]
        Lens["Lente ONNX local (lens.py) — EmbeddingGemma-300M int8 en CPU"]
        Hippo["Hipocampo y hechos (hippocampus.py, hechos.py, SQLite)"]
        Thalamus["Tálamo y Sueño (thalamus.py, suenio.py)"]

        Gate --> Immune
        HTTP --> Immune
        Immune --> Lens
        Lens --> Hippo
        Hippo <--> Thalamus
        Thalamus --> Gate
        Thalamus --> HTTP
    end

    subgraph Optional["Distribución y autoalojamiento opcional"]
        MCPReg["Manifiestos Registro MCP (mcp/)"]
        Faro["El Faro (faro/) — Passkeys, RFC 8628, versiones Ed25519 (sin inferencia)"]
    end

    MCPClients <-->|"MCP (stdio / HTTP)"| Gate
    Taller <-->|"HTTP local + SSE"| HTTP
    Desktop -.->|"Cuentas y actualizaciones firmadas"| Faro
    MCPReg -.->|"Metadatos de descubrimiento"| Gate
```

### Mapa del repositorio

| Ruta | Tecnología | Función |
|---|---|---|
| `daimon/` | Python 3.12+, ONNX Runtime, Starlette, MCP SDK | La mente local: Lente ONNX, Hipocampo, hechos vivos, Tálamo aprendido, Sueño, sistema inmune, servidor MCP y cerebro HTTP local. |
| `app/` | Electron 44, React 19, TypeScript, Tailwind v4, AI SDK | App de escritorio multiagente con copias aisladas, revisión de diffs, deshacer instantáneo, relevo por cuota y actualizaciones firmadas con Ed25519. |
| `faro/` | Node.js 22.18+ / 24 LTS, Hono, `node:sqlite`, WebAuthn | Servidor opcional autoalojado para cuentas sin contraseña (Passkeys, OAuth, códigos por correo), autorización de dispositivos y salidas escalonadas firmadas. |
| `mcp/` | JSON / Node.js | Entradas del Registro oficial de MCP (`io.github.Shiuglen/esme`) y scripts de validación. |
| `docs/` | Markdown | Diseño, informes de resultados, contrato de concurrencia y firma de instaladores. |
| `tests/` | pytest | Batería de pruebas Python para recuperación, memoria, sistema inmune, MCP y cerrojos multiplataforma. |

### Qué hay dentro de la mente (`daimon/`)

| Pieza | Módulo | Qué hace |
|---|---|---|
| **Lente** | `daimon/lens.py` | Codificador local en CPU (ONNX Runtime cuantizado): sin Ollama y sin servicios externos. |
| **Hipocampo** | `daimon/hippocampus.py` | Memoria asociativa multi-salto, sincronización por fuente y desaprendizaje en cascada con certificado. |
| **Hechos vivos** | `daimon/hechos.py` | Seguimiento de hechos con procedencia, historial de sustituciones, caducidad por fecha y detección de conflictos. |
| **Tálamo** | `daimon/thalamus.py` | Ranker aprendido con corte adaptativo (`max_drop`), adaptación por motor y abstención cuando no hay evidencia. |
| **Sueño** | `daimon/suenio.py` | Consolidación sin conexión que destila personas, escenas y tareas repetidas de tu historial. |
| **Sistema inmune** | `daimon/immune.py` | Redacta claves, tokens, JWTs y contraseñas antes de guardar cualquier recuerdo. |
| **Puerta MCP** | `daimon/gate.py` | Expone `sesion`, `recall`, `remember` y `feedback` (además de herramientas opcionales de navegador e inspección) por MCP. |
| **Cerebro HTTP** | `daimon/server.py` | API solo en loopback (`127.0.0.1`) para la app, flujo SSE en vivo, Agent Card A2A y modo de equipo opcional. |

---

## Inicio rápido

> **Nota sobre PyPI:** `daimon-esme` aún no está publicado en PyPI (la publicación de confianza OIDC está preparada y prevista para una próxima versión). Mientras tanto, instálalo directamente desde Git o desde un clon local como se indica abajo.

### 1. Instalar y arrancar la mente local (servidor MCP)

Requiere **Python 3.12+**.

**Opción A — Instalación directa desde GitHub:**

```bash
pip install "git+https://github.com/Shiuglen/esme.git"
daimon init                      # crea ~/.esme/mente y descarga la Lente ONNX una vez (~316 MB)
daimon serve-mcp --home ~/.esme/mente
```

**Opción B — Clon local editable (recomendada para desarrollo):**

```bash
git clone https://github.com/Shiuglen/esme.git
cd esme
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -e .
daimon init
```

Pruébalo desde la terminal:

```bash
daimon remember "Usar pnpm en proyectos frontend y pytest para las pruebas en Python"
daimon recall "¿Qué gestor de paquetes prefiero?"
```

#### Conecta cualquier cliente MCP

Añade Esme a la configuración de tu cliente MCP (Claude Code, Codex, Gemini CLI, OpenCode, Cline, Cursor, Goose, etc.):

```json
{
  "mcpServers": {
    "esme": {
      "command": "daimon",
      "args": ["serve-mcp", "--home", "/ruta/a/tu/mente"]
    }
  }
}
```

Herramientas MCP principales expuestas a cada agente:

| Herramienta | Qué hace |
|---|---|
| `sesion(tarea, motor=None, proyecto=None)` | Abre una sesión de trabajo con el rumbo de la mente, el contexto de la tarea (con ids) y qué más está trabajando en paralelo. |
| `recall(query, budget=0, motor=None)` | Devuelve el contexto más útil para `query` con los ids citados; adapta la selección y forma a cada `motor`. |
| `remember(text, kind="note", tema="", proyecto="", vence="")` | Guarda un hecho, decisión o preferencia con procedencia, casilla temática opcional, ámbito de proyecto y fecha de caducidad. |
| `feedback(ids, useful, query, motor=None)` | Indica al Tálamo si los recuerdos devueltos sirvieron para mejorar futuras recuperaciones en cada IA. |

### 2. Arrancar la app de escritorio (`app/`)

Requiere **Node.js 22.22+** (se recomienda Node 24 LTS) y Python 3.12+ para la mente local.

```bash
cd app
npm install
npm run dev
```

Para compilar localmente usa `npm run build` (o `npm run version:linux`, `npm run version:win`, `npm run version:mac`). En entornos Linux ya preparados, también dispones del lanzador `./launch-esme.sh`.

### 3. Arrancar el servidor opcional autoalojado (`faro/`)

Requiere **Node.js 22.18+** (o Node 24 LTS — ejecuta TypeScript directamente con `node:sqlite`, sin paso de compilación):

```bash
cd faro
npm ci
npm run faro -- crear-creador --correo tu@ejemplo.com
npm start                        # escucha en http://127.0.0.1:8787
```

### 4. Ejecutar las pruebas

```bash
# Pruebas de la mente en Python
pip install -e ".[model2vec]" pytest
pytest -q

# Tipos y pruebas de la app de escritorio
cd app && npm run typecheck && npm test

# Tipos y pruebas del servidor Faro
cd faro && npm run typecheck && npm test
```

---

## Patrocina Esme

Esme es un proyecto independiente de código abierto, local-first, sin dependencia de nubes propietarias ni monetización de tu contexto privado.

Los patrocinios financian directamente:

- **CI multiplataforma y certificados oficiales de firma** — notarización de Apple Developer Program y firma Windows Artifact Signing para que los instaladores abran sin avisos de Gatekeeper ni SmartScreen ([`docs/FIRMA.md`](docs/FIRMA.md)).
- **Hardware y bancos de pruebas abiertos** — mantener mediciones reproducibles de recuperación, latencia y consumo local en Linux, macOS y Windows.
- **Mantenimiento independiente a largo plazo** — preservar la mente cognitiva, el servidor MCP y el núcleo abierto bajo licencia MIT y libres de ataduras en la nube.

<div align="center">

[![Patrocinar a Shiuglen en GitHub](https://img.shields.io/badge/Patrocinar%20Esme%20en%20GitHub-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/Shiuglen)
[![Únete a GitHub Discussions](https://img.shields.io/badge/Únete%20a%20la%20Comunidad-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Shiuglen/esme/discussions)

</div>

---

## Ecosistema y comunidad

| Repositorio | Licencia | Descripción |
|---|---|---|
| **[`Shiuglen/esme`](https://github.com/Shiuglen/esme)** | MIT | Repositorio principal: mente cognitiva local (`daimon/`), app multiagente (`app/`), servidor autoalojado Faro (`faro/`) y manifiestos MCP (`mcp/`). |
| **[`Shiuglen/esme-platform`](https://github.com/Shiuglen/esme-platform)** | MIT | SDK y especificaciones *open core*: formato portable `.mind`, contratos de módulos, host de extensiones aislado, verificación de tienda y banco de evaluación. |

### Documentación y enlaces del proyecto

- **Índice de documentación:** [`docs/README.md`](docs/README.md)
- **Banco de memoria (Esme vs. mem0):** [`docs/resultados/2026-10-20-banco-memoria.md`](docs/resultados/2026-10-20-banco-memoria.md)
- **Equivalencia económica:** [`docs/resultados/2026-10-20-equivalencia-economica.md`](docs/resultados/2026-10-20-equivalencia-economica.md)
- **Contrato de concurrencia del Taller:** [`docs/TALLER-CONCURRENCY.md`](docs/TALLER-CONCURRENCY.md)
- **Firma y verificación de instaladores:** [`docs/FIRMA.md`](docs/FIRMA.md)
- **Comunidad:** [Discussions](https://github.com/Shiuglen/esme/discussions) · [Preguntas y respuestas](https://github.com/Shiuglen/esme/discussions/categories/q-a) · [Ideas](https://github.com/Shiuglen/esme/discussions/categories/ideas) · [Contribuir](CONTRIBUTING.md) · [Soporte](SUPPORT.md) · [Seguridad](SECURITY.md) · [Código de conducta](CODE_OF_CONDUCT.md) · [Cambios](CHANGELOG.md)

---

## Licencia y aviso de terceros

- **Código fuente:** Licencia **MIT** — consulta [`LICENSE`](LICENSE).
- **Pesos opcionales de la Lente ONNX:** El codificador local por defecto (`EmbeddingGemma-300M` ONNX) no se distribuye dentro de este repositorio; se descarga aparte al inicializar (`daimon init`) y se rige por las condiciones de uso de Google Gemma — consulta [`NOTICE`](NOTICE) para ver las atribuciones completas.

La memoria es tuya y se queda en tu equipo.
