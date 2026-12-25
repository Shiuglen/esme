<!-- mcp-name: io.github.Shiuglen/esme -->

<div align="right">

[English](README.md) | **Español**

</div>

<div align="center">

<img src="app/resources/esme.png" width="128" height="128" alt="Logotipo de Esme" />

# Esme

### Todas tus IAs, una sola mente local — Estudio de Escritorio, Núcleo Rust, Harness Agéntico, App Móvil y Memoria MCP Persistente.

**«Adiós a los `.md`»:** Esme es una plataforma completa de IA *local-first*: una mente cognitiva persistente por MCP, **Esme Studio** multi-hilo (v3–v5.1), un **Harness Agéntico** aislado, un **Núcleo Rust** puro `std` sin dependencias, una carcasa nativa **Tauri v2**, un escritorio multiagente **Electron**, una app móvil **Expo** con puente LAN cifrado E2EE y un servidor opcional **Faro** de cuentas y versiones firmadas — todo bajo tu control y en tu equipo.

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="Licencia: MIT" /></a>
  <a href="https://github.com/Shiuglen/esme/actions/workflows/pruebas.yml"><img src="https://github.com/Shiuglen/esme/actions/workflows/pruebas.yml/badge.svg?branch=main" alt="CI (pruebas.yml)" /></a>
  <a href="https://github.com/Shiuglen/esme/actions/workflows/nueva-esme.yml"><img src="https://github.com/Shiuglen/esme/actions/workflows/nueva-esme.yml/badge.svg?branch=main" alt="CI (nueva-esme.yml)" /></a>
  <a href="https://github.com/Shiuglen/esme/actions/workflows/codeql.yml"><img src="https://github.com/Shiuglen/esme/actions/workflows/codeql.yml/badge.svg?branch=main" alt="CodeQL" /></a>
  <a href="https://github.com/Shiuglen/esme/actions/workflows/secretos.yml"><img src="https://github.com/Shiuglen/esme/actions/workflows/secretos.yml/badge.svg?branch=main" alt="Escaneo de secretos" /></a>
  <a href="https://github.com/Shiuglen/esme/discussions"><img src="https://img.shields.io/github/discussions/Shiuglen/esme?logo=github&label=Discussions" alt="GitHub Discussions" /></a>
  <a href="https://github.com/sponsors/Shiuglen"><img src="https://img.shields.io/badge/Sponsor-Shiuglen-ea4aaa?logo=githubsponsors&logoColor=white" alt="Patrocinar a Shiuglen" /></a>
</p>
<p>
  <a href="#conecta-cualquier-cliente-mcp"><img src="https://img.shields.io/badge/MCP-Compatible-5ef0d4?labelColor=11141b" alt="Compatible con MCP" /></a>
  <a href="pyproject.toml"><img src="https://img.shields.io/badge/Python-3.12%2B-3776AB?logo=python&logoColor=white" alt="Python 3.12+" /></a>
  <a href="app/package.json"><img src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22+" /></a>
  <a href="nueva/nucleo-rust/Cargo.toml"><img src="https://img.shields.io/badge/Rust-2021%20std-DEA584?logo=rust&logoColor=11141b" alt="Rust" /></a>
</p>

[Inicio rápido](#inicio-rápido) · [¿Por qué Esme?](#por-qué-esme) · [Resultados medidos](#resultados-medidos) · [Arquitectura](#arquitectura) · [Documentación](docs/README.md) · [Patrocinar](#patrocina-esme)

</div>

---

## ¿Por qué Esme?

Casi todas las herramientas de IA obligan a elegir entre dos extremos incómodos: mantener ficheros Markdown de memoria a mano en cada herramienta o subir tu contexto privado a una API en la nube. Esme trae toda la plataforma en local:

- **Mente MCP persistente en local (`daimon/`):** Una sola mente viva expuesta por el protocolo estándar Model Context Protocol (`daimon serve-mcp`) o por HTTP en loopback (`daimon serve`). Cualquier cliente conectado — Claude Code, Codex, Gemini CLI, Qwen Code, OpenCode, Cline, Cursor, Goose o un agente propio — comparte la misma memoria híbrida (vectores + BM25 en SQLite) codificada 100 % en CPU con `EmbeddingGemma-300M` ONNX. Un ranker aprendido (**el Tálamo**) decide *qué* contexto dar a cada modelo y *cuánto* según el `feedback`, mientras `immune.py` aplica exclusiones inmunes configurables y redacción automática de secretos antes de guardar nada.
- **Esme Studio v3–v5.1 (`nueva/esme/`):** Estudio de nueva generación en React 19 + Vite 8 + Tailwind v4 con revelación progresiva (`Modo Simple` ↔ `Cabina Completa` e interfaz v4/v5.1), concurrencia multi-hilo con **Dock de actividad** en vivo, ejecutor persistente **AZARK** con **Steer** en vuelo, credencial física holográfica **Esme ID**, **Consejo ×2/×3** con síntesis, **Mapa de Ramas** y **Esme Roam** espacial, artefactos visuales vivos con inspector CSP seguro y parche quirúrgico de 0 ms, cápsula de voz y pieles/mundos visuales intercambiables.
- **Harness Agéntico Central (`nueva/harness/`):** Motor de ejecución en TypeScript (`158` suites Vitest) con aislamiento real `bubblewrap` en Linux, sandbox `QuickJS-WASM`, API SSE/WS y streaming multi-proveedor v4 sobre bóveda `AES-256-GCM`, navegador agéntico CDP/WebMCP de 4 peldaños + servidor MCP, sincronización CRDT *zero-knowledge*, tienda y actualizaciones firmadas con Ed25519 con rollback en 1 clic, aviónica con Leyes de Vuelo (`Normal → Alternate → Direct`) + caja negra FDR SHA-256 y bloqueos físicos `ESME-MHS+`.
- **Núcleo Rust puro `std` (`nueva/nucleo-rust/`) y Carcasa Nativa Tauri v2 (`nueva/carcasa-nativa/`):** `esme-nucleo-rs` (`v3.35.0`, `#![forbid(unsafe_code)]`, **cero crates externos**) acelera SHA-256, búsqueda híbrida, evolución MCTS+Pareto, grafos Fruchterman-Reingold, auditoría Red-Team, grafos AST con ciclos, verificación de parches, torneos Elo, contraste APCA, planificación DAG CPM, compresión AST de contexto, esfuerzo Pareto, recibos e intención de voz. `carcasa-nativa` combina una carcasa Tauri v2 con WebView del sistema (`0` Electron) y un guardián Rust puro medido en **~2,5 MB VmRSS** y **< 1 ms de arranque**.
- **App Móvil (`nueva/movil/`) y Escritorio Electron (`app/`):** Controla y aprueba ejecuciones desde el teléfono con el cliente Expo / React Native (`esme-mando`) sobre el puente LAN cifrado de extremo a extremo `tweetnacl` + Bonjour (`esme-movil`), o utiliza el espacio de trabajo Electron 44 + React 19 (`app/`) con copias aisladas `git worktree`, diffs en vivo, deshacer al 100 % (ficheros + recuerdos) y relevo automático por cuota ([contrato de concurrencia](docs/TALLER-CONCURRENCY.md)).
- **Servidor opcional autoalojado (`faro/`) y base *open core*:** Despliega cuentas sin contraseña con Passkeys/WebAuthn, autorización de dispositivos RFC 8628 y despliegues escalonados firmados con Ed25519 en un único proceso Node.js + `node:sqlite` + Hono sin inferencia sobre tu memoria ([`docs/FIRMA.md`](docs/FIRMA.md)). Las 24 especificaciones formales, el formato portable `.mind` y el host de extensiones *deny-all* viven en el repositorio hermano MIT [`Shiuglen/esme-platform`](https://github.com/Shiuglen/esme-platform).

---

## Resultados medidos

En Esme rige una regla sencilla: *toda mejora se mide contra tareas reales; si el número no mejora, no entra*. Estas cifras proceden directamente de los informes reproducibles del repositorio.

### Calidad y velocidad de recuperación (Esme frente a mem0)

Medido con el mismo corpus (**5.768 recuerdos vivos**), las mismas **35 preguntas ocultas** (literales y parafraseadas), el mismo **presupuesto de 1.500 tokens**, el mismo empaquetador por palabras y el **mismo codificador ONNX local** (`EmbeddingGemma-300M` int8), para aislar la calidad de recuperación y selección de contexto.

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

### Huella medida del guardián Rust nativo (`nueva/carcasa-nativa/`)

Compilado con `rustc --edition 2021 -O` (`0` crates externos) y medido en Linux x86_64 vía `/proc/self/status` e `Instant::now()` monotónico ([`nueva/carcasa-nativa/LEEME.md`](nueva/carcasa-nativa/LEEME.md)):

- **Memoria (`VmRSS`):** `~2,5 MB` (límite contractual: `< 80 MB`)
- **Latencia de arranque:** `< 1 ms` (límite contractual: `< 400 ms`)
- **Cambio de hilo local:** `< 0,01 ms` (límite contractual: `< 1 ms`)

---

## Arquitectura

```mermaid
flowchart TB
    subgraph Clients["Agentes y clientes conectados"]
        MCPClients["Claude Code · Codex · Gemini CLI · Qwen Code · OpenCode · Cline · Cursor"]
    end

    subgraph Surfaces["Superficies de usuario y clientes"]
        Studio["Esme Studio v3-v5.1 (nueva/esme/) — Multi-hilo, AZARK Steer, Consejo x3, Mapa de Ramas, Esme ID, Pieles"]
        Tauri["Carcasa Nativa (nueva/carcasa-nativa/) — WebView Tauri v2 y Guardián Rust"]
        Electron["Escritorio Electron (app/) — Electron 44, git worktree aislado, Deshacer y Relevo por cuota"]
        Mobile["App Móvil (nueva/movil/) — Expo (esme-mando) + Puente LAN E2EE tweetnacl/Bonjour"]
        StoreUI["Tienda y ADN (nueva/tienda-app/, nueva/adn/, nueva/catalogo/, nueva/skills-propias/)"]
        Tauri --> Studio
    end

    subgraph Harness["Harness Agéntico y Motor Nativo"]
        Core["Harness Agéntico (nueva/harness/) — API SSE/WS, bwrap, QuickJS-WASM, CDP/WebMCP, CRDT, Ed25519, Aviónica"]
        RustCore["Núcleo Rust puro std (nueva/nucleo-rust/) — SHA-256, Búsqueda, MCTS, Grafo AST, DAG, APCA, Voz"]
        Core <-->|"NDJSON / stdio"| RustCore
    end

    subgraph Mind["Mente cognitiva local (daimon/)"]
        Gate["Puerta MCP (gate.py) — stdio / HTTP"]
        HTTP["Cerebro local (server.py) — 127.0.0.1, Token Guard, SSE, Agent Card"]
        Immune["Sistema inmune (immune.py) — Exclusiones configurables y redacción de secretos"]
        Lens["Lente ONNX local (lens.py) — EmbeddingGemma-300M int8 en CPU"]
        Hippo["Hipocampo y hechos (hippocampus.py, hechos.py, SQLite + BM25)"]
        Thalamus["Tálamo y Sueño (thalamus.py, suenio.py)"]

        Gate --> Immune
        HTTP --> Immune
        Immune --> Lens
        Lens --> Hippo
        Hippo <--> Thalamus
        Thalamus --> Gate
        Thalamus --> HTTP
    end

    subgraph Ecosystem["Autoalojamiento opcional y Open Core"]
        Faro["El Faro (faro/) — Hono + Passkeys WebAuthn + Versiones Ed25519"]
        MCPReg["Manifiestos Registro MCP (mcp/)"]
        Platform["Shiuglen/esme-platform — 24 Especificaciones, Formato .mind, Extension Host deny-all"]
    end

    MCPClients <-->|"MCP (stdio / HTTP)"| Gate
    MCPClients <-->|"MCP Navegador / MHS+"| Core
    Studio <-->|"Loopback SSE / WS"| Core
    Mobile <-->|"Puente LAN E2EE"| Core
    StoreUI -.->|"Catálogo firmado y tokens"| Core
    Core <-->|"Puente bi-temporal"| Mind
    Electron <-->|"HTTP local + SSE"| HTTP
    Electron -.->|"Cuentas y actualizaciones firmadas"| Faro
    Core -.->|"Actualizaciones firmadas y relé"| Faro
    MCPReg -.->|"Metadatos de descubrimiento"| Gate
    Electron --- Platform
    Core --- Platform
```

### Mapa del monorepositorio

| Ruta | Tecnología | Función |
|---|---|---|
| `daimon/` | Python 3.12+, ONNX Runtime, Starlette, MCP SDK | Mente MCP local persistente: búsqueda híbrida vectorial + BM25 + Lente ONNX `EmbeddingGemma-300M`, Hipocampo, hechos vivos (`hechos.py`), Tálamo aprendido, Sueño, exclusiones inmunes configurables y redacción de secretos (`immune.py`), puerta MCP (`gate.py`), cerebro HTTP + Agent Card (`server.py`) y puente bi-temporal TS/Python (`puente_estudio.py`). |
| `nueva/esme/` | React 19, Vite 8, TypeScript, Tailwind CSS v4 | **Esme Studio v3–v5.1**: espacio multi-hilo con Dock de actividad, ejecutor persistente AZARK con Steer en vuelo, credencial Esme ID holográfica, Consejo ×2/×3 + síntesis, Esme Roam espacial, Mapa de Ramas, artefactos visuales en vivo con inspector CSP y parches de 0 ms, cápsula de voz y pieles/mundos mutables (`30` suites de pruebas). |
| `nueva/harness/` | Node.js 22+/24 LTS, TypeScript, `node:sqlite`, QuickJS-WASM | **Harness Agéntico Central**: aislamiento `bubblewrap`, sandbox `QuickJS-WASM`, API SSE/WS y streaming multi-proveedor v4 con bóveda `AES-256-GCM`, navegador CDP/WebMCP de 4 peldaños + servidor MCP, sincronización CRDT *zero-knowledge*, tienda y actualizaciones firmadas Ed25519, aviónica (Leyes de Vuelo + caja negra FDR), `ESME-MHS+` y puerta de calidad (`158` suites). |
| `nueva/nucleo-rust/` | Rust 2021 (`std` puro, `0` crates, `#![forbid(unsafe_code)]`) | **`esme-nucleo-rs` (`v3.35.0`)**: motor nativo sin dependencias para SHA-256, búsqueda híbrida, MCTS+Pareto, layout Fruchterman-Reingold, auditoría Red-Team, grafo AST de ciclos, verificación de parches, torneo Elo, contraste APCA, DAG CPM, compresor AST de contexto, esfuerzo Pareto, recibos e intención de voz. |
| `nueva/carcasa-nativa/` | Rust 2021, Tauri v2 (`MIT OR Apache-2.0`) | **Carcasa Nativa**: shell Tauri v2 con WebView del sistema (`0` Electron, atajo global `CmdOrCtrl+Shift+Space`) y guardián puro `std` `esme_nativo` (`~2,5 MB VmRSS`, `< 1 ms` de arranque). |
| `nueva/movil/` | Expo / React Native (`app/`) · Node.js, `tweetnacl`, Bonjour (`puente/`) | **App Móvil**: cliente móvil `esme-mando` (`nueva/movil/app/`) emparejado por código QR a través del puente LAN cifrado E2EE `tweetnacl` + Bonjour `esme-movil` (`nueva/movil/puente/`). |
| `app/` | Electron 44, React 19, TypeScript, Tailwind v4, Vercel AI SDK | **Escritorio Electron Multiagente**: copias aisladas `git worktree` ([contrato de concurrencia](docs/TALLER-CONCURRENCY.md)), revisión de diffs en vivo, deshacer al 100 % (ficheros y memoria), relevo por cuota y actualizaciones firmadas Ed25519. |
| `faro/` | Node.js 22.18+/24 LTS, Hono, `node:sqlite`, SimpleWebAuthn | **Servidor Opcional Autoalojado**: cuentas sin contraseña (Passkeys/WebAuthn, OAuth, códigos por correo), RFC 8628, rotación EdDSA JWT y despliegues escalonados firmados con Ed25519 (sin inferencia sobre la memoria). |
| `nueva/tienda-app/` | React 19, Vite 8, Tailwind CSS v4 | **Interfaz de Tienda Firmada**: aplicación web para explorar capacidades verificadas, pieles, plantillas y paquetes firmados (`Install ≠ Authorize`). |
| `nueva/catalogo/` | Python 3 (stdlib), SQLite FTS5 | **Catálogo de Capacidades**: indexador local FTS5 sobre registros abiertos (Registro MCP, skills, plugins, `models.dev`, OpenRouter — más de 75.000 entradas). |
| `nueva/adn/` | TypeScript, `culori`, `js-tiktoken` | **ADN de Diseño**: generador desde `adn.json` que emite tokens CSS verificados con WCAG, fragmentos de sistema compactos para IAs, reglas de comprobación y documentación. |
| `nueva/skills-propias/` | Markdown (`SKILL.md`) | **Skills Integradas**: skills auditadas de Context Engineering 2026, Harness Verificado, Red-Team Adversarial, Navegador 4 Peldaños y Diseño Humano. |
| `mcp/`, `docs/`, `tests/`, `scripts/` | JSON, Markdown, pytest, Python / Node | Manifiestos del Registro MCP (`io.github.Shiuglen/esme`), documentación técnica y bancos (`67` documentos en `docs/` + `nueva/ESME-V3-MAESTRO.md`), batería `pytest` y scripts reproducibles. |

### Qué hay dentro de la mente (`daimon/`)

| Pieza | Módulo | Qué hace |
|---|---|---|
| **Lente** | `daimon/lens.py` | Codificador local en CPU (ONNX Runtime cuantizado): sin Ollama y sin servicios externos. |
| **Hipocampo** | `daimon/hippocampus.py` | Memoria asociativa multi-salto, búsqueda híbrida vectorial + BM25, sincronización por fuente y desaprendizaje en cascada con certificado. |
| **Hechos vivos** | `daimon/hechos.py` | Seguimiento de hechos con procedencia, historial de sustituciones, caducidad por fecha y detección de conflictos. |
| **Tálamo** | `daimon/thalamus.py` | Ranker aprendido con corte adaptativo (`max_drop`), adaptación por motor y abstención cuando no hay evidencia. |
| **Sueño** | `daimon/suenio.py` | Consolidación sin conexión que destila personas, escenas y tareas repetidas de tu historial. |
| **Sistema inmune** | `daimon/immune.py` | Exclusiones inmunes configurables y redacción automática de claves, tokens, JWTs y contraseñas antes de guardar cualquier recuerdo. |
| **Puerta MCP** | `daimon/gate.py` | Expone `sesion`, `recall`, `remember` y `feedback` (además de herramientas opcionales de navegador e inspección) por MCP. |
| **Cerebro HTTP y Puente** | `daimon/server.py`, `daimon/puente_estudio.py` | API solo en loopback (`127.0.0.1`), flujo SSE en vivo, Agent Card A2A, modo de equipo opcional y puente bi-temporal TS/Python para el Estudio. |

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

Añade Esme a la configuración de tu cliente MCP (Claude Code, Codex, Gemini CLI, Qwen Code, OpenCode, Cline, Cursor, Goose, etc.):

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

### 2. Arrancar Esme Studio (`nueva/esme/`) y el Harness Agéntico (`nueva/harness/`)

Requiere **Node.js 22.18+** (se recomienda **Node.js 24 LTS**). En Linux, instala `bubblewrap` (`sudo apt install bubblewrap`) para contar con aislamiento real del SO (`Ley Normal`).

```bash
# Compilar la interfaz de Esme Studio (React 19 + Vite 8)
cd nueva/esme
npm install
npm run build                    # o `npm run dev` para recarga en vivo con Vite

# Arrancar el Harness Agéntico y el portal de Studio en 127.0.0.1:3840
cd ../harness
npm ci
npm run arrancar -- --solo-diagnostico --datos ~/.local/share/esme-portal
npm run arrancar -- --puerto 3840 --datos ~/.local/share/esme-portal
```

Servidores MCP adicionales incluidos en `nueva/harness/bin/`:
- MCP de navegador agéntico (`17` herramientas): `node nueva/harness/bin/esme-navegador-mcp.mjs`
- MCP de interlock físico (`ESME-MHS+`): `node nueva/harness/bin/esme-mhs-mcp.mjs`

### 3. Compilar el Núcleo Rust (`nueva/nucleo-rust/`) y la Carcasa Nativa (`nueva/carcasa-nativa/`)

Requiere **Rust (edición 2021)**.

```bash
# Núcleo nativo puro std (cero crates externos)
cd nueva/nucleo-rust
cargo test
cargo build --release

# Carcasa nativa Tauri v2 (pruebas y compilación)
cd ../carcasa-nativa
cargo test
# Para el paquete nativo completo (requiere Tauri CLI v2 y cabeceras WebView del SO):
# cargo tauri build
```

### 4. Arrancar la app de escritorio Electron (`app/`)

Requiere **Node.js 22.22+** (se recomienda Node 24 LTS) y Python 3.12+ para la mente local.

```bash
cd app
npm ci
npm run dev
```

Para compilar localmente usa `npm run build` (o `npm run version:linux`, `npm run version:win`, `npm run version:mac`).

### 5. Arrancar la app móvil y el puente LAN E2EE (`nueva/movil/`)

```bash
# Arrancar el puente LAN cifrado tweetnacl + Bonjour (muestra el QR de emparejamiento)
cd nueva/movil/puente
npm ci
npm run puente

# Arrancar el cliente Expo / React Native (iOS / Web)
cd ../app
npm ci
npm start                        # o `npm run web` para exportar versión web
```

### 6. Arrancar el servidor opcional autoalojado (`faro/`)

Requiere **Node.js 22.18+** (o Node 24 LTS — ejecuta TypeScript directamente con `node:sqlite`, sin paso de compilación):

```bash
cd faro
npm ci
npm run faro -- crear-creador --correo tu@ejemplo.com
npm start                        # escucha en http://127.0.0.1:8787
```

### 7. Ejecutar todas las pruebas del monorepositorio

```bash
# Mente local (Python)
pip install -e ".[model2vec]" pytest
pytest -q

# Harness Agéntico (158 suites + puerta de calidad)
cd nueva/harness && npm run tipos && node scripts/puerta-calidad.mjs && npm test

# Interfaz de Esme Studio (30 suites)
cd nueva/esme && npm run tipos && npm test

# Núcleo Rust puro y Carcasa Nativa
cd nueva/nucleo-rust && cargo test
cd nueva/carcasa-nativa && cargo test

# App móvil y puente LAN
cd nueva/movil/puente && npm run tipos && npm test
cd nueva/movil/app && npm run tipos && npm test

# Escritorio Electron y servidor Faro
cd app && npm run typecheck && npm test
cd faro && npm run typecheck && npm test
```

---

## Patrocina Esme

Esme es un proyecto independiente de código abierto, *local-first*, sin dependencia de nubes propietarias ni monetización de tu contexto privado.

Los patrocinios financian directamente:

- **CI multiplataforma y certificados oficiales de firma** — notarización de Apple Developer Program y firma Windows Artifact Signing para que los instaladores abran sin avisos de Gatekeeper ni SmartScreen ([`docs/FIRMA.md`](docs/FIRMA.md)).
- **Hardware y bancos de pruebas abiertos** — mantener mediciones reproducibles de recuperación, latencia, núcleo Rust y consumo energético local en Linux, macOS y Windows.
- **Mantenimiento independiente a largo plazo** — preservar la mente cognitiva, Esme Studio, el Harness Agéntico, el núcleo Rust y el ecosistema *open core* bajo licencia MIT y libres de ataduras en la nube.

<div align="center">

[![Patrocinar a Shiuglen en GitHub](https://img.shields.io/badge/Patrocinar%20Esme%20en%20GitHub-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/Shiuglen)
[![Únete a GitHub Discussions](https://img.shields.io/badge/Únete%20a%20la%20Comunidad-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Shiuglen/esme/discussions)

</div>

---

## Ecosistema y comunidad

| Repositorio | Licencia | Descripción |
|---|---|---|
| **[`Shiuglen/esme`](https://github.com/Shiuglen/esme)** | MIT | Monorepositorio completo: mente cognitiva MCP (`daimon/`), Esme Studio v3–v5.1 (`nueva/esme/`), Harness Agéntico (`nueva/harness/`), núcleo Rust puro `std` (`nueva/nucleo-rust/`), carcasa nativa Tauri v2 (`nueva/carcasa-nativa/`), app móvil Expo (`nueva/movil/`), escritorio Electron (`app/`), servidor Faro (`faro/`), Tienda/Catálogo/ADN/Skills y manifiestos MCP (`mcp/`). |
| **[`Shiuglen/esme-platform`](https://github.com/Shiuglen/esme-platform)** | MIT | SDK y especificaciones *open core*: 24 especificaciones formales, formato portable `.mind`, contratos de módulos, host de extensiones *deny-all*, verificación de tienda y banco de evaluación. |

### Documentación y enlaces del proyecto

- **Índice de documentación:** [`docs/README.md`](docs/README.md)
- **Visión y arquitectura del producto:** [`docs/ESME.md`](docs/ESME.md) · [`nueva/ESME-V3-MAESTRO.md`](nueva/ESME-V3-MAESTRO.md)
- **Banco de memoria (Esme vs. mem0):** [`docs/resultados/2026-10-20-banco-memoria.md`](docs/resultados/2026-10-20-banco-memoria.md)
- **Equivalencia económica:** [`docs/resultados/2026-10-20-equivalencia-economica.md`](docs/resultados/2026-10-20-equivalencia-economica.md)
- **Contrato de concurrencia del Taller:** [`docs/TALLER-CONCURRENCY.md`](docs/TALLER-CONCURRENCY.md)
- **Firma y verificación de instaladores:** [`docs/FIRMA.md`](docs/FIRMA.md)
- **Comunidad:** [Discussions](https://github.com/Shiuglen/esme/discussions) · [Preguntas y respuestas](https://github.com/Shiuglen/esme/discussions/categories/q-a) · [Ideas](https://github.com/Shiuglen/esme/discussions/categories/ideas) · [Contribuir](CONTRIBUTING.md) · [Soporte](SUPPORT.md) · [Seguridad](SECURITY.md) · [Código de conducta](CODE_OF_CONDUCT.md) · [Cambios](CHANGELOG.md)

---

## Licencia y aviso de terceros

- **Código fuente:** Licencia **MIT** — consulta [`LICENSE`](LICENSE) (`nueva/carcasa-nativa/` cuenta con licencia dual `MIT OR Apache-2.0`).
- **Pesos opcionales de la Lente ONNX:** El codificador local por defecto (`EmbeddingGemma-300M` ONNX) no se distribuye dentro de este repositorio; se descarga aparte al inicializar (`daimon init`) y se rige por las condiciones de uso de Google Gemma — consulta [`NOTICE`](NOTICE) para ver las atribuciones completas.

La memoria es tuya y se queda en tu equipo.
