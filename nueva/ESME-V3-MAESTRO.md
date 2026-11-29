# Esme v3 — Manual Maestro de Arquitectura, Primer Día en Empresa y Hoja de Ruta al Público

> **Versión del documento:** 3.5 (Rondas 1–15 · `2026-11-29`)  
> **Principio rector:** *Una sola puerta serena para la persona (`Modo Simple` de 4 vistas) sobre quince rondas de verificación, enjambre nativo multi-casa, navegación silenciosa `background: true`, contexto cacheable, multi-usuario Ed25519, hardware MHS+ y soberanía trabajando en silencio debajo.*  
> **Línea base verificada en repositorio (cierre sellado Rondas 1–14):** **1.345/1.345 pruebas en verde** (`120` suites / `1.142` pruebas Vitest en `nueva/harness/pruebas/` con `bwrap 0.11.1` real + `10` suites / `82` pruebas React en `nueva/esme/` + `12` suites / `115` pruebas Pytest en `daimon/` y `tests/` + `6/6` pruebas Rust nativo en `nueva/carcasa-nativa/src/bin/esme_nativo.rs` medido en `2,453 MB VmRSS` y `0,102 ms` de arranque), `0` errores TypeScript (`tsc --noEmit`), **`378/378` hallazgos Red-Team** cerrados en R1–R14, `4/4` capturas reales Chrome 158 R14 + despliegue vivo en Faro `ops@10.0.0.20`, `100/100` semillas VOPR con `0` violaciones, `0` dependencias npm nuevas añadidas en R1–R15 y `0` código copyleft (`GPL`/`AGPL`/`LGPL`) o no comercial enlazado.

## Convención Epistémica (Rigor Obligatorio)

Cada afirmación de este manual se clasifica explícitamente en tres niveles:
- **`PROBADO`**: implementado en este repositorio, cubierto por pruebas automatizadas ejecutadas aquí o medido directamente en disco/binario.
- **`EN CIERRE R15`**: módulos de Ronda 15 ya presentes y compilados en disco pasando la auditoría Red-Team y la compuerta combinada final R1–R15.
- **`PENDIENTE EN CAMPO REAL`**: requiere despliegue humano real (equipo de 3–5 personas, máquina dedicada `133`, firma oficial Apple/macOS/Windows o pruebas en hardware físico). **Nunca se presenta como ya validado en producción.**

---

## 1. Mapa Completo del Organismo Esme v3 (Rondas 1–10)

### 1.1 Por qué Esme no abruma al usuario pese a tener 10 capas de ingeniería

La mayoría de herramientas de IA eligen un falso dilema: o son un chat simple sin garantías, o exponen decenas de paneles técnicos que nadie en una empresa puede operar. **Esme v3 separa radicalmente la superficie humana del organismo interno:**

```mermaid
flowchart TD
    U["Persona / Equipo (3-5 personas)"] --> S["Capa 0 · Superficie Serena<br/>Puerta Unica de Chat + Indicador Ley de Vuelo + Bandeja Te Necesita"]
    S --> O["Capa 1 · Organismo Unificado + Flota Multi-Casa<br/>Enrutador Wilson 95% + ACP oficial + CacheAuditor"]
    O --> M["Capa 2 · Mente Viva Bi-Temporal + SHY + CRDT<br/>Mente Privada >=65% vs Equipo <=35% + Sincro Zero-Knowledge"]
    O --> A["Capa 4 · Avionica (Normal -> Alternate -> Direct)<br/>Caja Negra FDR SHA-256 + Chequeo Pre-Vuelo + Veto CRM 2-de-3"]
    O --> I["Capa 6 · Inmunidad Colectiva + Timo Digital<br/>Vacunas Ed25519 + Apoptosis + Atencion Energia Libre"]
    A --> C["Capa 5 · Capacidades seL4/Capsicum + WASI WIT<br/>0 Autoridad Ambiental + Aislamiento Tri-SO + Politica Monotona"]
    C --> V["Capa 3 · Verificador 10 Dominios + Sonda Hunk + PBT<br/>7 Digitales + CAD/PCB/Audiovisual + SARIF/in-toto/A2UI"]
    C --> F["Capa 7 · Forja Viva + Voz 2FA + Interlock Hardware + Tienda in-toto<br/>QuickJS-WASI + 3 Capas Fisicas + Install != Authorize"]
```

- **Arriba (lo que ve el usuario):**
  - Un **Portal Universal** con 5 secciones primarias en barra lateral, portada centrada en el **Chat Universal**, `0` animaciones en reposo y un indicador tranquilo de **Ley de Vuelo** (`LEY NORMAL` / `LEY ALTERNA` / `LEY DIRECTA`) en `nueva/harness/src/servidor/portal-universal.ts`.
  - **Revelación progresiva bajo demanda (`ESPACIOS` / `Ctrl+K`)**: las vistas avanzadas (*La Forja Viva*, *Inmunidad & Timo Digital* y *Verificador 10 Dominios*) solo aparecen cuando la persona las pide.
  - **Bandeja «Te Necesita»** (`nueva/harness/src/rutinas/bandeja-decisiones.ts`): únicamente interrumpe cuando el organismo realmente requiere criterio humano o una acción irreversible, con explicación de 1 línea (`porque`) y 3 botones explícitos.
- **Abajo (lo que trabaja en silencio sin molestar):**
  - Toda ejecución pasa por aislamiento de SO, capacidades criptográficas sin autoridad ambiental, verificación determinista y caja negra forense *append-only*. Si cualquier sensor de seguridad falla, la autonomía se degrada automáticamente sin esperar intervención manual.

### 1.2 Arquitectura por Subsistemas y Rutas Verificadas en Disco

| Capa / Órgano | Qué hace en Esme v3 | Rutas verificadas en disco | Evidencia |
|---|---|---|---|
| **0 · Superficie Humana, Estudio React 19 (`Modo Simple` 4 ↔ `Cabina` 10), PWA, Móvil y Carcasa Nativa** | `EsmeEstudioV3` en React 19 con 3 Mundos Mutables (`Atardecer Dither`, `Instrumento`, `Papel y Tinta`), revelación progresiva **`Modo Simple` (4 vistas humanas sin jerga) ↔ `Cabina Completa` (10 superficies, sumando `VistaEnjambreVivo.tsx` y `VistaDocumentosEquipo.tsx`, Lienzo SVG interactivo con Export HTML SHA-256 y drag-and-drop real)** + API `/api/v3/*` `v3.15.0` y SSE `/api/v3/stream` con motores IA reales (`--motores-reales`); PWA instalable (`sw.js` sin caché autenticada + tokens móviles HMAC `≤ 120 s`), mando iPhone y carcasa nativa Rust/Tauri v2 (`esme_nativo.rs` medido en `2,453 MB VmRSS` y `0,102 ms`, `0 Electron`, `0 GPL-3.0`). | `nueva/esme/src/v3/EsmeEstudioV3.tsx`, `nueva/esme/src/v3/cliente-vivo.ts`, `nueva/esme/src/v3/AtmosferaDither.tsx`, `nueva/esme/src/v3/OrbePresencia.tsx`, `nueva/esme/src/v3/IconosCasa.tsx`, `nueva/esme/src/v3/mundos.css`, `nueva/esme/src/v3/vistas/VistaDocumentosEquipo.tsx`, `nueva/esme/src/v3/vistas/VistaEnjambreVivo.tsx`, `nueva/esme/src/v3/vistas/VistaMhsHardware.tsx`, `nueva/esme/studio.html`, `nueva/harness/src/servidor/puente-casas-reales.ts`, `nueva/harness/src/servidor/api-estudio-vivo.ts`, `nueva/harness/src/servidor/puente-estudio-v3.ts`, `nueva/harness/src/servidor/portal-universal.ts`, `nueva/harness/src/servidor/pwa-movil.ts`, `nueva/harness/src/servidor/contrato-carcasa-nativa.ts`, `nueva/harness/src/cli/esme-arrancar.ts`, `nueva/carcasa-nativa/src/bin/esme_nativo.rs`, `nueva/carcasa-nativa/src/main.rs`, `nueva/movil/GUIA-PARA-QUIEN-FIRMA.md` | `PROBADO` (R1–R14 incl. Rust `2,453 MB VmRSS` + Faro vivo) · `VistaEnjambreVivo.tsx` + API `v3.15.0` `EN CIERRE R15` |
| **1 · Organismo Unificado, Enjambre Nativo, Context Engineering 2026 y Flota Multi-Casa** | Instancia cohesiva `crearOrganismoEsme` (v4); **Enjambre Nativo Multi-Casa (`enjambre-estudio.ts`, propiedad disjunta + verificación cruzada multi-casa + `AbortSignal` + recibo SHA-256)**; **Context Engineering 2026** (`CompiladorContextoCacheable` con prefijo inmutable `>= 90 %`, anclas SHA-256 LRU y bucle verificador determinista) + ingesta segura de documentos reales con cuarentena anti-inyección y neutralización CSV; Chat Universal con 7 dominios; Flota multi-casa (`arena`, `dag`, `fusion`, `cache-auditor`); puente de CLIs reales con streaming SSE y relevo 429 (`puente-casas-reales.ts`); motores ACP oficiales (`gemini`, `qwen`) y `claude-code`; enrutador empírico Wilson 95 %. | `nueva/harness/src/organismo/organismo-unificado.ts`, `nueva/harness/src/organismo/arranque-60s.ts`, `nueva/harness/src/organismo/index.ts`, `nueva/harness/src/flota/enjambre-estudio.ts`, `nueva/harness/src/nucleo/contexto-ingenieria-2026.ts`, `nueva/harness/src/espacio/ingesta-documentos-reales.ts`, `nueva/harness/src/espacio/chat-universal.ts`, `nueva/harness/src/espacio/proyectos.ts`, `nueva/harness/src/flota/arena.ts`, `nueva/harness/src/flota/dag.ts`, `nueva/harness/src/flota/fusion.ts`, `nueva/harness/src/flota/cache-auditor.ts`, `nueva/harness/src/servidor/puente-casas-reales.ts`, `nueva/harness/src/motores/acp/gemini.ts`, `nueva/harness/src/motores/acp/qwen.ts`, `nueva/harness/src/motores/claude-code/argumentos.ts`, `nueva/harness/src/memoria/enrutador-empirico.ts` | `PROBADO` (R1–R14) · `enjambre-estudio.ts` `EN CIERRE R15` |
| **2 · Mente Viva Bi-Temporal, Sueño SHY, Empresa Multi-Usuario, Releases Ed25519 y CRDT** | Memoria local gobernable (`hold > constraint > context`, `code_refs`, `superseded_by`) + puente bi-temporal aislado TS/Python (`0` acceso a `mente_v2`); separación **Mente Privada (≥ 65 %) vs Mente de Equipo (≤ 35 %)**; **cuentas de empresa sin contraseñas** (`cuentas-empresa.ts`, invitaciones Ed25519 de un solo uso + aislamiento `privado`/`empresa`); **publicación y canal de actualizaciones firmadas Ed25519 con rollback en 1 clic** (`bin/esme-publicar-release.mjs`, `canal-actualizaciones.ts`, `bin/esme-actualizar.mjs`); CRDT E2E Zero-Knowledge (`AES-256-GCM`); despliegue Faro 133 (`desplegar-faro-133.sh`). | `daimon/home.py`, `daimon/gate.py`, `daimon/gobernanza_rutas.py`, `daimon/suenio.py`, `daimon/cli.py`, `daimon/puente_estudio.py`, `nueva/harness/src/memoria/puente-mente-viva.ts`, `nueva/harness/src/memoria/cliente-mente.ts`, `nueva/harness/src/memoria/gobernanza-y-callejones.ts`, `nueva/harness/src/equipo/mente-equipo.ts`, `nueva/harness/src/equipo/cuentas-empresa.ts`, `nueva/harness/src/equipo/canal-actualizaciones.ts`, `nueva/harness/bin/esme-actualizar.mjs`, `nueva/harness/bin/esme-publicar-release.mjs`, `nueva/harness/src/equipo/faro-despliegue.ts`, `nueva/harness/src/equipo/puente-sincro-cifrado.ts`, `nueva/harness/src/inmunidad/sincronizacion-crdt.ts`, `nueva/harness/scripts/desplegar-faro-133.sh` | `PROBADO` (R1–R14 incl. Faro vivo `10.0.0.20`) · `esme-publicar-release.mjs` `EN CIERRE R15` |
| **3 · Verificador 10 Dominios, Sonda Hunk, PBT, VOPR 100 Semillas y Estándares** | 7 dominios digitales + 3 oráculos físicos (`cad-3d`, `electronica-pcb`, `audiovisual`) con degradación fail-closed a `sin-binario` (0 enlazado GPL/LGPL); guardián inmutable de corredores; Sonda Hunk; caché de mutación; PBT determinista; simulador VOPR multi-órgano (`100/100` semillas con `0` violaciones) + evaluación A/B 10 dominios sellada; SARIF 2.1.0, `in-toto` v1 y A2UI. | `nueva/harness/src/artefactos/verificador-dominios.ts`, `nueva/harness/src/fisico/verificador-10-dominios.ts`, `nueva/harness/src/verificacion/guardian-inmutable.ts`, `nueva/harness/src/fuerza/sonda-hunk.ts`, `nueva/harness/src/fuerza/cache.ts`, `nueva/harness/src/ensayo/oraculo-pbt.ts`, `nueva/harness/src/evolucion/vopr-organismo.ts`, `nueva/absorcion/horizonte-sin-techo-2026-11-28/PRUEBA-EMPIRICA-R10.json`, `nueva/harness/src/dirigir/citas.ts`, `nueva/harness/src/dirigir/estandares.ts`, `nueva/harness/src/remoto/oraculo-diferencial.ts` | `PROBADO` (R1–R12) |
| **4 · Aviónica (Leyes de Vuelo, Caja Negra FDR, Pre-Vuelo y CRM)** | Degradación instantánea `Normal → Alternate → Direct` con histéresis estricta por nivel (acoplada al `E-STOP` enclavado de `ESME-MHS+`; en `Direct Law`: **0 ejecución autónoma**); **Caja Negra FDR** *append-only* (`O_NOFOLLOW`, `0600`, cadena SHA-256, redacción automática de secretos/PII); Chequeo Pre-Vuelo obligatorio de 6 ítems únicos; Votación heterogénea *N-Version* 2-de-3 entre 3 casas realmente distintas con **Veto Duro CRM**; Revisor Ciego y Mandatos Ed25519 (AP2). | `nueva/harness/src/avionica/leyes-vuelo.ts`, `nueva/harness/src/avionica/caja-negra-y-crm.ts`, `nueva/harness/src/avionica/index.ts`, `nueva/harness/src/organismo/revisor-ciego-y-mandatos.ts` | `PROBADO` (R7, R9–R12) |
| **5 · Capacidades `seL4`/`Capsicum`, Contratos WASI `WIT` y Aislamiento Tri-SO** | **Cero autoridad ambiental**: tokens `CapacidadObjeto` firmados Ed25519 con esquema cerrado, atenuación estrictamente monótona al delegar, revocación en cascada instantánea, bloqueo anti-SSRF / DNS rebinding / credenciales cloud (`.kube`, `.docker`, `.config/gcloud`, `.aws`, `.ssh`, `.env`, etc.); parser y auditor `WIT` + inspección binaria directa de `bytesWasm` contra *import smuggling* + pin en `GuardiaSuministro` ligado a las capacidades; aislamiento Tri-SO fail-closed (`bwrap` Linux + especificaciones macOS Seatbelt y Windows AppContainer/JobObject) + canarios sintéticos + política monótona. | `nueva/harness/src/capacidades-wit/motor-capacidades.ts`, `nueva/harness/src/capacidades-wit/contrato-wit-wasi.ts`, `nueva/harness/src/capacidades-wit/index.ts`, `nueva/harness/src/remoto/guardia-suministro.ts`, `nueva/harness/src/aislamiento/bwrap.ts`, `nueva/harness/src/aislamiento/tri-so.ts`, `nueva/harness/src/aislamiento/canarios.ts`, `nueva/harness/src/politica/politica-real.ts`, `nueva/harness/src/politica/asesor-local.ts` | `PROBADO` (R1–R12, con `bwrap 0.11.1` real en Linux) |
| **6 · Inmunidad Colectiva, Timo Digital y Atención Friston** | Vacunas criptográficas Ed25519 con TTL, anti-resurrección y certificados de desaprendizaje; **Timo Digital** (verifica firma antes de confrontar antígenos propios, liga el candidato en la firma y dispara apoptosis si una vacuna bloquea flujos legítimos); **Gestor de Atención por Energía Libre** que filtra ruido humano sin suprimir jamás acciones irreversibles. | `nueva/harness/src/inmunidad/sistema-inmune.ts`, `nueva/harness/src/inmunidad/timo-y-atencion.ts`, `nueva/harness/src/inmunidad/index.ts` | `PROBADO` (R8–R12) |
| **7 · Navegador SOTA v2 + Absorbedor Silencioso, `ESME-MHS+ v1.0`, Laboratorio Auto-Skills, La Forja, Voz 2FA y Tienda `in-toto`** | Navegador IA SOTA v2 (4 Peldaños + `background: true` sin robo de foco + `perfilPersistenteDir` + `desplazarPaginaCdp` + Absorbedor web paginado `perfil-y-absorbedor.ts` + Diff AXTree + Skills Ed25519 auto-curables + Pool paralelo + SoM + **17 herramientas en `esme-navegador-mcp`**); estándar abierto **`ESME-MHS+ v1.0`** (`E-STOP` latched → `Direct Law`, `esme-mhs-mcp`); Laboratorio Auto-Skills (`laboratorio-skills.ts`) + 5 Skills Maestras; instalador atómico `esme-instalar-mcp.mjs`; La Forja QuickJS-WASI; Voz Local 2FA; Interlock Hardware 3 Capas; Tienda `Install ≠ Authorize` Wilson `in-toto` 95 %; Darwin-Gödel + VOPR. | `nueva/harness/src/navegador-ia/webmcp-nativo.ts`, `nueva/harness/src/navegador-ia/arbol-refs.ts`, `nueva/harness/src/navegador-ia/gestor-motores-pestanas.ts`, `nueva/harness/src/navegador-ia/video-y-vision.ts`, `nueva/harness/src/navegador-ia/motor-cdp-real.ts`, `nueva/harness/src/navegador-ia/motor-avanzado.ts`, `nueva/harness/src/navegador-ia/perfil-y-absorbedor.ts`, `nueva/harness/src/navegador-ia/servidor-mcp-navegador.ts`, `nueva/harness/bin/esme-navegador-mcp.mjs`, `nueva/harness/src/fisico/esme-mhs-plus.ts`, `nueva/harness/src/fisico/servidor-mcp-mhs.ts`, `nueva/harness/src/fisico/interlock-hardware.ts`, `nueva/harness/bin/esme-mhs-mcp.mjs`, `nueva/harness/bin/esme-instalar-mcp.mjs`, `nueva/harness/src/evolucion/laboratorio-skills.ts`, `nueva/skills-propias/`, `nueva/harness/src/forja/forja-capacidades.ts`, `nueva/harness/src/forja/voz-local.ts`, `nueva/harness/src/tienda-v2/tienda-app-store.ts`, `nueva/harness/src/tienda-v2/reputacion-intoto.ts`, `nueva/harness/src/evolucion/darwin-godel.ts` | `PROBADO` (R5–R14) · `perfil-y-absorbedor.ts` + 17 tools `EN CIERRE R15` |

### 1.3 Evolución Auditada por Rondas (Rondas 1–15)

| Rondas | Foco arquitectónico | Hito verificable |
|---|---|---|
| **R1–R3** | Cimientos de verificación, aislamiento y memoria gobernada | Guardián inmutable, caché de mutación, citas contra disco, enrutador empírico, canarios `bwrap`, `GuardiaSuministro`, oráculo diferencial, SARIF / `in-toto` / A2UI (`nueva/absorcion/radar-2026-11-26/RADAR.md`). |
| **R4–R5** | Escalada sin techo y asimilación de frontera | Activación de `@earendil-works/pi-*` (QuickJS-WASI Code Mode, `pi-schema`, `pi-telemetry`, `pi-tui`), motores ACP oficiales (`gemini`, `qwen`), Sonda Hunk, PBT determinista, MCP Tasks/Elicitation/Apps, A2A Agent Card y Sueño bi-temporal (`nueva/absorcion/radar-2026-11-28/MAPA-ESCALADA.md`). |
| **R6–R7** | Portal Universal, Empresa 60 s, Tri-SO, Tienda, Deep Research y Puente PC | Portal Universal v2, `esme-arrancar`, PWA móvil con tokens de 1 uso, `MenteEquipo` (35 % + Ed25519), generador Faro 24/7, `RevisorCiego` + Mandatos AP2, `TriSO`, Tienda `Install ≠ Authorize`, `deep-research.ts` y `puente-navegador-pc.ts` (`nueva/absorcion/radar-universal-2026-11-28/MATRIZ-TOTAL-IA.md`). |
| **R8–R9** | Supremacía interdisciplinaria (12 invenciones de 6 disciplinas) | Aviónica (Leyes de Vuelo + FDR + Pre-Vuelo + CRM), Timo Digital + Atención Friston + Sueño SHY, Inmunidad colectiva Ed25519 + CRDT local-first, Capacidades `seL4`/`Capsicum` + WASI `WIT` anti-smuggling, Verificador 10 dominios + Interlock Hardware 3 capas, Reputación `in-toto` Wilson 95 %, La Forja Viva, Voz 2FA y Carcasa Nativa `Tauri v2` (`nueva/absorcion/horizonte-sin-techo-2026-11-28/HORIZONTE-SIN-TECHO.md`). |
| **R10** | La Gran Síntesis V3 (`1.200/1.200` pruebas) | `OrganismoEsme` v3 unificado, binario Rust `esme_nativo.rs` medido en `2,453 MB VmRSS` / `0,102 ms`, relé CRDT Zero-Knowledge `AES-256-GCM` + HKDF (`puente-sincro-cifrado.ts`), `100/100` semillas VOPR (`vopr-organismo.ts` + `PRUEBA-EMPIRICA-R10.json`) y Manual Maestro. |
| **R11** | Navegador Agéntico 4-Peldaños + Revolución Visual React 19 (`1.277/1.277` pruebas) | `webmcp-nativo.ts`, `arbol-refs.ts`, `gestor-motores-pestanas.ts`, `video-y-vision.ts`, `EsmeEstudioV3` con 3 Mundos Mutables anti-slop (`AtmosferaDither`, `OrbePresencia`, `IconosCasa`, `mundos.css`), `puente-estudio-v3.ts` y estudio de frontera (`nueva/absorcion/navegador-y-adn-2026-11-29/ESTUDIO-NAVEGADOR-Y-ADN.md` + `estudio.json`). |
| **R12** | Esme Vivo · Sistema Operativo Agéntico Completo (`1.306/1.306` pruebas) | Motor CDP nativo real Chrome 158 (`motor-cdp-real.ts`), servidor MCP `esme-navegador-mcp` (`servidor-mcp-navegador.ts` + `bin/esme-navegador-mcp.mjs`), puente vivo de Mente Bi-Temporal TS/Python (`puente-mente-viva.ts` + `daimon/puente_estudio.py`), API viva `/api/v3/*` + SSE `/api/v3/stream` (`api-estudio-vivo.ts` + `esme-arrancar.ts`), 7 superficies vivas modulares en `nueva/esme/src/v3/` y veredicto de 18 repositorios (`VEREDICTO-ADAPTACION-NAVEGADOR.md`). |
| **R13** | Esme Singularidad · MHS+, Navegador SOTA v2, Motores Reales y 8 Superficies Vivas (`1.325/1.325` pruebas) | `motor-avanzado.ts` + MCP v2 (16 tools), estándar abierto `ESME-MHS+ v1.0` (`esme-mhs-plus.ts`, `servidor-mcp-mhs.ts`, `bin/esme-mhs-mcp.mjs`, `ESME-MHS-PLUS-SPEC.md`), motores IA reales + SSE streaming (`puente-casas-reales.ts`, `esme-arrancar.ts --motores-reales`, `bin/esme-instalar-mcp.mjs`, `scripts/desplegar-faro-133.sh`), 8ª superficie `VistaMhsHardware.tsx` + visual v2 y `8/8` capturas en vivo Chrome 158. |
| **R14** | Esme Empresa + Context Engineering 2026 + Laboratorio Auto-Skills + Suite Multi-Producto (`1.345/1.345` pruebas) | `contexto-ingenieria-2026.ts`, `ingesta-documentos-reales.ts`, `cuentas-empresa.ts`, `canal-actualizaciones.ts`, `bin/esme-actualizar.mjs`, `laboratorio-skills.ts`, 5 skills maestras en `nueva/skills-propias/`, `Modo Simple` (4 vistas) ↔ `Cabina Completa` (9 vistas) + `VistaDocumentosEquipo.tsx` + drag-and-drop real, `4/4` capturas R14 + despliegue vivo en Faro `ops@10.0.0.20` y `nueva/estrategia/CRITICA-Y-PLAN-EMPRESA-SUITE-ESME.md`. |
| **R15** | Esme ADE · Enjambre Nativo en Vivo, Navegador Persistente Silencioso, Lienzo Interactivo y Release Ed25519 | `src/flota/enjambre-estudio.ts`, `src/navegador-ia/perfil-y-absorbedor.ts`, `motor-cdp-real.ts` (`background: true` + `perfilPersistenteDir` + `desplazarPaginaCdp`), `servidor-mcp-navegador.ts` (17 tools), `api-estudio-vivo.ts` (`v3.15.0`), `bin/esme-publicar-release.mjs`, 10ª superficie `VistaEnjambreVivo.tsx` + Lienzo SVG interactivo/Export HTML SHA-256 + Absorber a Mente Viva y `nueva/absorcion/x-guardados-vivo-2026-11-29.md`. |

### 1.4 Ronda 12 — Esme Vivo: Conexión Real Extremo a Extremo

La Ronda 12 convierte toda la arquitectura verificada de R1–R11 en un sistema operativo agéntico operable de punta a punta desde un solo arranque local:

1. **Navegador CDP Nativo Real + Servidor MCP Compartido (`nueva/harness/src/navegador-ia/motor-cdp-real.ts`, `servidor-mcp-navegador.ts`, `nueva/harness/bin/esme-navegador-mcp.mjs`, acoplado en `nueva/harness/src/organismo/organismo-unificado.ts`):**
   - Implementado sin dependencias externas sobre `globalThis.WebSocket` y `fetch` nativos de Node 26.12.0; auto-descubre endpoints CDP únicamente en bucle local (`127.0.0.1` / `[::1]`) o lanza `/usr/bin/google-chrome` (`158.0.8127.88`) aislado con perfil efímero `0700` en `/tmp`, lista negra dura contra lectura de cookies/credenciales CDP (`Network.getCookies`, `Storage.getCookies`, `WebAuthn.*`, etc.) y bloqueo anti-SSRF.
   - El servidor MCP `stdio` JSON-RPC 2.0 (`bin/esme-navegador-mcp.mjs`) rechaza explícitamente `sampling/createMessage` (`SEP-2577`) y comparte exactamente los 4 Peldaños con Antigravity, Claude Code, Codex, Gemini CLI, OpenCode y Esme.
   - Decisiones de arquitectura, matriz de 18 repositorios/motores y recetas copiables de conexión en `nueva/absorcion/navegador-y-adn-2026-11-29/VEREDICTO-ADAPTACION-NAVEGADOR.md`.
2. **Puente Vivo de Mente Bi-Temporal TS ↔ Python (`nueva/harness/src/memoria/puente-mente-viva.ts`, `daimon/puente_estudio.py`, `tests/test_puente_estudio.py`):**
   - Persistencia JSONL atómica (`O_NOFOLLOW`, `0600`) sellada por registro con SHA-256 sobre carpeta aislada (bloqueo duro fail-closed contra `mente_v2`, `~/.config/Esme/mente`, `~/.ssh`, symlinks y traversal), jerarquía estricta `hold > constraint > context`, ranking híbrido BM25, grafo de conocimiento, consolidación Auto-Dream de 4 fases con SHY y exportación portable `.mind`.
3. **API Viva `/api/v3/*` + SSE `/api/v3/stream` + Arranque Unificado (`nueva/harness/src/servidor/api-estudio-vivo.ts`, `puente-estudio-v3.ts`, `nueva/harness/src/cli/esme-arrancar.ts`):**
   - `esme-arrancar` sirve `EsmeEstudioV3` (`nueva/esme/studio.html` compilado) por defecto en `/` y `/estudio` junto a todos los endpoints autenticados `/api/v3/*` (`estado`, `stream` SSE, `chat`, `arena`, `artefactos/instalar`, `navegador/{navegar,accion,video}`, `mente/{grafo,recordar,suenio}`, `forja/crear`, `tienda`, `rutinas`, `necesita`, `avionica`), respetando `Direct Law` fail-closed, `Install ≠ Authorize`, pausa de `traspasoHumano` y 100 % retrocompatibilidad con `/portal-clasico`, `/cabina` y WS.
4. **7 Superficies Vivas Modulares React 19 (`nueva/esme/src/v3/`):**
   - `EsmeEstudioV3.tsx` + `cliente-vivo.ts` + `AtmosferaDither.tsx` (WebGL2 opcional + Canvas2D Bayer 8×8, `0 %` CPU en reposo) + `OrbePresencia.tsx` + `IconosCasa.tsx` + `CifraViva.tsx` + `mundos.css` + `paleta-estudio.ts` + `nueva/esme/vite.config.ts` articulan las 7 vistas modulares bajo `nueva/esme/src/v3/vistas/`:
     1. `VistaEstudioChat.tsx` (portada editorial + Split-Pane `react-resizable-panels` con Lienzo Vivo `iframe sandbox` sin `allow-same-origin`, diff `react-diff-view` y Arena Multi-Casa en vivo),
     2. `VistaNavegadorIA.tsx` (Navegador 4-Peldaños, refs `@e1..@eN`, WebMCP, vídeo `[MM:SS]` y traspaso humano),
     3. `VistaMenteViva.tsx` (grafo SVG bi-temporal, búsqueda, Auto-Dream 4 fases y lista virtualizada),
     4. `VistaForja.tsx` (contratos WIT + QuickJS-WASI + prueba canario + firma Ed25519),
     5. `VistaTienda.tsx` (ranking Wilson 95 % `in-toto` y compuerta `Install ≠ Authorize`),
     6. `VistaRutinasBandeja.tsx` (rutinas 24/7 + Bandeja «Te Necesita» + mandatos AP2),
     7. `VistaAvionicaEquipo.tsx` (Leyes de Vuelo, Caja Negra FDR SHA-256, ejecución VOPR y estado Equipo / Faro 133).

### 1.5 Ronda 13 — Esme Singularidad: Navegador SOTA v2, `ESME-MHS+ v1.0`, Motores Reales y 8 Superficies Vivas

1. **Navegador IA SOTA v2 (`nueva/harness/src/navegador-ia/motor-avanzado.ts`, `servidor-mcp-navegador.ts` v2 con 16 herramientas):**
   - **Diff incremental AXTree** (`+añadidos / ~modificados / -eliminados`, ahorro masivo de tokens frente a re-enviar snapshots completos).
   - **Compilador de Skills Web Ed25519 con auto-curación semántica** (ejecución en 0 tokens con fijación estricta de dominio por paso, plegado anti-homóglifos cirílicos/griegos y bloqueo total de auto-curación en acciones destructivas o botones deshabilitados).
   - **Pool paralelo aislado (`Target.createBrowserContext`)** con cookies/almacenamiento independientes (máx. `5` URLs) + **Set-of-Mark (`DOM.getBoxModel`)** descartando cajas fuera del viewport + **espera inteligente** (`TreeWalker` visible sin fugas `opacity:0`/`display:none`).
2. **Estándar Abierto `ESME-MHS+ v1.0` superando Anthropic MHS Preview (`nueva/harness/src/fisico/esme-mhs-plus.ts`, `servidor-mcp-mhs.ts`, `nueva/harness/bin/esme-mhs-mcp.mjs`, `nueva/absorcion/mhs-plus-2026-11-29/ESME-MHS-PLUS-SPEC.md`):**
   - Importación/exportación bidireccional compatible con manifiestos Anthropic MHS elevada a firma **Ed25519** + `CapacidadObjeto` `seL4`/`WIT` por dispositivo.
   - **Envolvente Físico 4D** (volumen 3D + zonas de exclusión AABB + térmica `°C` + potencia `W` + cinemática) + **Gemelo Digital obligatorio** con `TicketSimulacionMhs` SHA-256 single-use antes de cualquier actuación.
   - **`E-STOP` enclavado (`< 1 ms`)** acoplado directamente a **`Direct Law` Airbus** y `CajaNegraVuelo` FDR, **imposible de desactivar por agentes o MCP** y rearmable solo por operador humano con 2 confirmaciones distintas + **Watchdog *Dead-Man's Switch*** y 6 perfiles/drivers listos (6-DOF, Klipper, SCPI, Modbus/OPC-UA, microscopía óptica y telemetría física `Faro 133`).
3. **Motores IA Reales + SSE Streaming + Instalador MCP + Despliegue Faro `ops@10.0.0.20` (`nueva/harness/src/servidor/puente-casas-reales.ts`, `api-estudio-vivo.ts` v3.13, `nueva/harness/src/cli/esme-arrancar.ts --motores-reales`, `nueva/harness/bin/esme-instalar-mcp.mjs`, `nueva/harness/scripts/desplegar-faro-133.sh`):**
   - `puente-casas-reales.ts` detecta CLIs reales (`claude`, `gemini`, `qwen`, `opencode`, `shell: false`, sin `--bare` en `claude`), redacta secretos incluso partidos entre chunks, hace relevo automático ante 429/fallos actualizando Wilson 95 % y transmite `chat-paso` + `chat-delta` por SSE.
   - `api-estudio-vivo.ts` v3.13 expone `/api/v3/navegador/{som,diff,pool,skills/*}`, `/api/v3/mhs/{dispositivos,simular,ejecutar,estop,rearmar}` y `/api/v3/nodos` (incluyendo ficha sin secretos de `nodo-133-faro` `ops@10.0.0.20` y `sparklinesCasas`).
   - `bin/esme-instalar-mcp.mjs` instala `esme-navegador` y `esme-mhs` en formato `mcpServers` de forma atómica (`0600` + `.bak`, `O_NOFOLLOW`, 0 fuga de `env`/`headers`), y `scripts/desplegar-faro-133.sh` automatiza el despliegue en `ops@10.0.0.20` estrictamente por llave SSH (`BatchMode=yes`, 0 contraseñas, `systemd --user`).
4. **Obra Maestra Visual v2 en 8 Superficies Vivas (`nueva/esme/src/v3/`):**
   - Añade la **8ª superficie (`Alt+8`) `nueva/esme/src/v3/vistas/VistaMhsHardware.tsx`** (Gemelo Digital 3D isométrico normalizado, zonas AABB, `Simular` → `Ejecutar`, `E-STOP` enclavado y rearme humano en 2 pasos) y eleva `AtmosferaDither.tsx` (v3 multicapa WebGL2/Canvas2D `0 %` CPU en reposo), `VistaNavegadorIA.tsx` (SoM sin colisiones, Diff, Skills 0-tok y Pool), `VistaMenteViva.tsx` (constelación SVG Bézier con zoom y dominios), `VistaEstudioChat.tsx` (timeline de razonamiento, selector motor real y barras Arena) y `VistaAvionicaEquipo.tsx` (sparklines SVG por casa y topología de nodos con `Faro 133`).

### 1.6 Ronda 14 — Esme Empresa, Context Engineering 2026, Laboratorio Auto-Skills y Suite Multi-Producto

1. **Context Engineering 2026 + Ingesta Segura de Documentos Reales (`nueva/harness/src/nucleo/contexto-ingenieria-2026.ts`, `nueva/harness/src/espacio/ingesta-documentos-reales.ts`):**
   - `CompiladorContextoCacheable` ensambla el prompt en 3 capas (`prefijoInmutable` sellado por `hashPrefijoSha256` sin volátiles para estabilidad `>= 90 %` de KV-cache, `sesionCompactada` podando salidas largas a anclas recuperables `[ANCLA:<sha256-12> ...]` en `AlmacenAnclasMemoria` LRU con verificación `timingSafeEqual`, y `turnoActivo` dentro del presupuesto), más `ejecutarConBucleVerificacion` (bucle determinista `generar → verificar` con traza SHA-256).
   - `ingesta-documentos-reales.ts` procesa `txt`/`md`/`csv`/`tsv`/`json`/`ts`/`js`/`py`/`sql`/`html`/`pdf` validando magic bytes (bloqueando ELF/PE/Mach-O/ZIP disfrazados), neutralizando *CSV Formula Injection* (`=`, `+`, `-`, `@`), protegiendo contra prototype pollution, aplicando cuarentena anti-inyección (incl. homóglifos/BiDi) y redactando secretos.
2. **Multi-Usuario Empresa sin Contraseñas + Canal de Actualizaciones Ed25519 con Rollback en 1 Clic (`nueva/harness/src/equipo/cuentas-empresa.ts`, `nueva/harness/src/equipo/canal-actualizaciones.ts`, `nueva/harness/bin/esme-actualizar.mjs`, `nueva/harness/src/servidor/api-estudio-vivo.ts` v3.14):**
   - Invitaciones firmadas **Ed25519** de un solo uso (anti-replay, TTL `1..72h`, tokens personales almacenados solo como hash SHA-256) y aislamiento estricto `privado` (inaccesible incluso para `admin`) vs `empresa` compartido, expuestos en `/api/v3/documentos/*`, `/api/v3/equipo/*` y `/api/v3/actualizaciones/*`.
   - `canal-actualizaciones.ts` y `bin/esme-actualizar.mjs` verifican firma Ed25519 + SHA-256 + anti-downgrade SemVer, bloquean en `Direct Law`, crean respaldo atómico `0600` y disparan **rollback automático** si falla el chequeo de salud (más rollback manual en 1 clic).
3. **Laboratorio de Auto-Prácticas y 5 Skills Maestras 2026 (`nueva/harness/src/evolucion/laboratorio-skills.ts`, `nueva/skills-propias/`):**
   - `LaboratorioSkillsEsme` audita skills en Markdown (`O_NOFOLLOW`, YAML estricto, `<= 1.500` tokens, higiene anti-secretos/homóglifos/prompt injection), detecta solapamientos Jaccard (`>= 0.55`) y contradicciones en cartera, y exige mejora estadística A/B (Wilson 95 % + cero regresiones de seguridad) antes de promover.
   - 5 skills maestras podadas en disco: `nueva/skills-propias/context-engineering-2026/SKILL.md`, `nueva/skills-propias/harness-verificado/SKILL.md`, `nueva/skills-propias/red-team-adversarial/SKILL.md`, `nueva/skills-propias/navegador-sota-4peldanos/SKILL.md` y `nueva/skills-propias/producto-y-diseno-humano/SKILL.md`.
4. **Revelación Progresiva en `EsmeEstudioV3` + Auditoría Estratégica y Suite Esme (`nueva/esme/src/v3/vistas/VistaDocumentosEquipo.tsx`, `nueva/esme/src/v3/EsmeEstudioV3.tsx`, `nueva/esme/src/v3/vistas/VistaEstudioChat.tsx`, `nueva/estrategia/CRITICA-Y-PLAN-EMPRESA-SUITE-ESME.md`):**
   - Conmutador **`Modo Simple` (4 vistas humanas sin jerga: `Trabajo`, `Documentos y Equipo`, `Navegador`, `Automatizaciones`) ↔ `Cabina Completa` (9 superficies, `Ctrl+Shift+E` / `Simple | Cabina`)**, drag-and-drop real de archivos sobre el compositor y nueva superficie `VistaDocumentosEquipo.tsx` (Privado/Empresa + invitaciones Ed25519 + actualizaciones/rollback en 1 clic).
   - Auditoría crítica sin filtro del setup/estrategia, playbook de lanzamiento de 7 días en la empresa y visión de los 4 productos de **«La Suite Esme»** documentados en `nueva/estrategia/CRITICA-Y-PLAN-EMPRESA-SUITE-ESME.md`.

### 1.7 Ronda 15 — Esme ADE: Enjambre Nativo en Vivo, Navegador Persistente Silencioso, Lienzo Interactivo y Release Ed25519

1. **Enjambre Nativo Multi-Casa en Vivo (`nueva/harness/src/flota/enjambre-estudio.ts`, `nueva/harness/pruebas/enjambre-estudio-r15.test.ts`):**
   - `OrquestadorEnjambreEstudio` coordina `2..4` agentes paralelos con `propiedadExclusiva` disjunta, presupuesto estricto de tokens comprobado también tras la verificación cruzada, invariante duro `casaVerificador !== casaAutor`, cancelación en vuelo mediante `AbortSignal` real, soporte `usarMotoresReales` sobre `PuenteCasasReales` y sellado criptográfico verificable (`verificarReciboMisionEnjambre`).
2. **Navegador Persistente Silencioso (`background: true`) + Absorbedor Web Paginado + MCP 17 Tools (`nueva/harness/src/navegador-ia/perfil-y-absorbedor.ts`, `nueva/harness/src/navegador-ia/motor-cdp-real.ts`, `nueva/harness/src/navegador-ia/servidor-mcp-navegador.ts`, `nueva/absorcion/x-guardados-vivo-2026-11-29.md`):**
   - `motor-cdp-real.ts` añade pestaña propia en segundo plano (`background: true`, auto-cierre sin robar foco al humano), soporte gobernado de `perfilPersistenteDir` y scroll real paginado (`desplazarPaginaCdp`).
   - `perfil-y-absorbedor.ts` y la 17ª herramienta de `servidor-mcp-navegador.ts` (`navegador_absorber_paginado`) ejecutan absorción web paginada anti-SSRF con bloqueo de texto oculto CSS/ARIA, detección de prompt injection, redacción de secretos, deduplicación SHA-256, respeto estricto a `traspasoHumano` e ingesta segura a Mente Viva exclusivamente en `nivel: "context"` (`origenNoConfiable: true`), validado también en la absorción viva silenciosa documentada en `nueva/absorcion/x-guardados-vivo-2026-11-29.md`.
3. **API Viva `v3.15.0` + Publicador Criptográfico Real Ed25519 (`nueva/harness/src/servidor/api-estudio-vivo.ts`, `nueva/harness/bin/esme-publicar-release.mjs`, `nueva/harness/pruebas/api-enjambre-y-release-r15.test.ts`):**
   - Nuevos endpoints retrocompatibles con RBAC deny-by-default: `/api/v3/enjambre/{misiones,lanzar,cancelar}` con eventos SSE `enjambre-evento` filtrados solo al actor propietario/`admin`, `/api/v3/navegador/absorber` y `/api/v3/artefactos/exportar` (HTML autocontenido `<= 128 KiB` con meta CSP anti-red estricta y SHA-256).
   - `bin/esme-publicar-release.mjs` genera pares de llaves Ed25519 (`0600` `O_NOFOLLOW`), empaqueta sin shell y firma `manifiesto.json` 100 % verificable por `bin/esme-actualizar.mjs`.
4. **10ª Superficie `VistaEnjambreVivo.tsx` + Lienzo Interactivo SVG / Export HTML SHA-256 + Absorber a Mente Viva (`nueva/esme/src/v3/vistas/VistaEnjambreVivo.tsx`, `nueva/esme/src/v3/EsmeEstudioV3.tsx`, `nueva/esme/src/v3/vistas/VistaEstudioChat.tsx`, `nueva/esme/src/v3/vistas/VistaNavegadorIA.tsx`):**
   - `VistaEnjambreVivo.tsx` añade la 10ª superficie en `Cabina Completa` con topología SVG multi-casa (separando `autores` y `verificador`), bitácora SSE granular en tiempo real y recibo SHA-256; `VistaEstudioChat.tsx` incorpora Lienzo Vivo SVG interactivo, botón `Exportar HTML SHA-256` seguro y pestaña `Enjambre`; `VistaNavegadorIA.tsx` expone `Segundo plano · 0 robo de foco` y `Absorber a Mente Viva`.

---

## 2. Guía Exacta de Primer Día: Fase 1 (Equipo de Empresa, 3–5 Personas)

Esta guía usa **exclusivamente comandos, rutas y garantías verificadas en este repositorio**. Objetivo: que una persona arranque en menos de 60 segundos en local, incorpore a 3–5 compañeros sin compartir credenciales personales y despliegue el **Faro 24/7** en la máquina `133` con higiene criptográfica completa.

### 2.1 Requisitos Previos y Reglas de Oro del Equipo

- **Entorno local (cada compañero en su ordenador):**
  - Node.js 26+ (con `node:sqlite`), `git`, `python3` y —en Linux— `bubblewrap` (`bwrap`) instalado (`sudo apt install bubblewrap` en Debian/Ubuntu).
  - Al menos una suscripción o CLI oficial de IA propia (`claude`, `gemini`, `opencode`, `qwen`).
- **Invariantes no negociables desde el minuto 0:**
  1. **Cada persona usa sus propias claves/suscripciones locales** y su propia **Mente Privada** (`>= 65 %` del presupuesto de contexto). Las claves jamás se suben a la Mente de Equipo ni al Faro.
  2. **Jamás** apuntar `--datos` a `/`, `$HOME`, el directorio raíz `/tmp` o `/var/tmp` (en cambio, una subcarpeta desechable dedicada bajo `/tmp/` sí se admite para pruebas rápidas con `--falso`), `/etc`, `~/.ssh`, `~/.config/Esme` ni a una base personal heredada (`esme-arrancar` bloquea esas rutas fail-closed en `validarRutaDatosArranque`).
  3. **Jamás** usar contraseñas en texto claro, `sshpass` ni reenvío de credenciales hacia la máquina `133`.

### 2.2 Paso 1 — Arranque Local en 1 Comando (`esme-arrancar`)

Desde la raíz del repositorio (`nueva/harness/package.json` y `nueva/harness/src/cli/esme-arrancar.ts`):

```bash
cd nueva/harness

# 1. Diagnóstico de primer minuto (<= 60 s, 0 puertos abiertos, 0 llamadas de pago):
#    Detecta CLIs (claude/gemini/opencode/qwen), bwrap, git, python3, estado del llavero
#    e inicializa de forma idempotente el primer proyecto limpio en --datos.
npm run arrancar -- --solo-diagnostico --datos ~/.local/share/esme-portal

# 2. Arranque en vivo del Portal Universal v3 + Cabina Técnica en bucle local 127.0.0.1:3840
#    (Alternativa directa: node bin/esme-arrancar.mjs --puerto 3840 --datos ~/.local/share/esme-portal)
npm run arrancar -- --puerto 3840 --datos ~/.local/share/esme-portal
```

**Qué verificar en la salida de consola (`PROBADO` en `nueva/harness/pruebas/arrancar-vivo-r8.test.ts` y `nueva/harness/pruebas/portal-v3-y-carcasa.test.ts`):**
- Carpeta de estado creada con permisos **`0700`** (`~/.local/share/esme-portal`).
- Archivo de sesión creado de forma atómica (`O_CREAT|O_EXCL|O_NOFOLLOW`, **`0600`**) en `~/.local/share/esme-portal/sesion.json` con `urlPortal`, `urlCabina`, `urlWs` y `tokenBearer`.
- **La ficha Bearer NO se imprime en consola por defecto.** Solo si necesitas la URL directa en una terminal privada (nunca en pantallas compartidas ni logs), añade `--mostrar-url-token`.
- **Ley de Vuelo automática al arrancar:**
  - `LEY NORMAL`: `bwrap` activo + llavero del sistema sano + Revisor Ciego sano + diagnóstico sin requisitos bloqueantes.
  - `LEY ALTERNA`: llavero real ausente (p. ej. `basic_text`) o avisos de diagnóstico → acciones irreversibles retenidas.
  - `LEY DIRECTA`: `bwrap` ausente o pausa del Revisor Ciego → **`0` ejecución autónoma**.
- **Parada limpia:** `Ctrl+C` (`SIGINT`/`SIGTERM`) cierra el servidor HTTP/WS, PTYs y elimina `sesion.json` si pertenece al mismo proceso/ficha.

*(Para pruebas rápidas sin red ni credenciales de API antes de conectar cuentas reales, puedes crear una subcarpeta temporal exclusiva con `TMP_DATOS="$(mktemp -d /tmp/esme-prueba-local-XXXXXX)"`, ejecutar `npm run arrancar -- --puerto 3840 --datos "$TMP_DATOS" --falso` y eliminar `"$TMP_DATOS"` al acabar.)*

### 2.3 Paso 2 — Incorporar a los 3–5 Compañeros con Tokens Ed25519 (`MenteEquipo`)

El alta, los roles (`admin`, `colaborador`, `lector`) y la revocación instantánea residen en `nueva/harness/src/equipo/mente-equipo.ts`:

1. **Crear el equipo (administrador inicial):**
   - Instanciar `new MenteEquipo({ equipoId: "mi-empresa", nombreEquipo: "Equipo Producto", adminInicial: { miembroId: "coord", nombre: "Coordinación" } })`.
   - Se genera automáticamente un par de llaves **Ed25519** (`generarLlavesEquipo()`) y el token de sesión del administrador (`sesionAdminInicial`, prefijo `esme-ses-`).
2. **Emitir una invitación personal firmada de un solo uso (`ESME-...`):**
   - Llamar `equipo.emitirInvitacion({ adminSesionToken, rol: "colaborador", ttlMs: 24 * 60 * 60 * 1000 })` (techo máximo `7` días).
   - Entregar el código `ESME-<payload>.<firmaEd25519>` a cada compañero por canal interno privado (cada código lleva un `nonce` criptográfico de 1 solo uso: reutilizarlo falla cerrado).
3. **Aceptar la invitación en la máquina del compañero:**
   - Llamar `equipo.aceptarInvitacion({ codigoInvitacion, miembroId: "ana", nombre: "Ana" })` → verifica firma Ed25519, vigencia del emisor, TTL y `nonce`, devolviendo su `sesionToken` personal.
   - Cada compañero mantiene su `new MentePrivadaMiembro("ana")` y sus claves/suscripciones de IA únicamente en su máquina local.
4. **Revocación instantánea ante salida o compromiso de dispositivo:**
   - Llamar `equipo.revocarMiembro({ adminSesionToken, miembroIdObjetivo: "ana", motivo: "rotación de acceso" })`.
   - Invalida al instante **todas** las sesiones activas de ese miembro y bloquea cualquier invitación emitida antes de la revocación (y con el puente CRDT cifrado de Ronda 10 en `nueva/harness/src/equipo/`, avanza la época de clave `HKDF-SHA256` a `epoca + 1` para que el dispositivo revocado no pueda ni inyectar deltas ni descifrar los nuevos).

### 2.4 Paso 3 — Usar Mente Privada (≥ 65 %) vs Mente de Equipo (≤ 35 %)

- **Recuperación equilibrada inviolable:** `equipo.recuperarContextoConTecho35({ sesionToken, mentePrivada, presupuestoTotalFichas })` impone un techo duro **`<= 35 %`** a los recuerdos compartidos del equipo (`MAX_PROPORCION_MEMORIA_EQUIPO = 0.35`), reservando siempre **`>= 65 %`** a la mente privada de la persona — incluso si alguien intenta pedir una proporción mayor.
- **Promoción explícita y libre de fugas:** nunca existe subida silenciosa de memoria privada al equipo. Para compartir un aprendizaje o decisión de arquitectura:
  - Llamar `equipo.promoverAMenteEquipo({ sesionToken, titulo, texto, confirmacionExplicita: true, etiquetas, politicaPii: "bloquear" })`.
  - Si el texto contiene cualquier clave privada, llave SSH, token Bearer o API key → **bloqueo duro** (`secreto-o-clave-detectada`).
  - Si contiene PII (correo, teléfono, DNI/NIE/SSN, tarjeta o ruta `/home/<usuario>`) → se bloquea con `politicaPii: "bloquear"` (por defecto) o se sustituye por marcadores seguros si la persona elige explícitamente `politicaPii: "depurar"`.
- **Coordinación diaria del equipo:**
  - Encargos compartidos con `equipo.crearEncargo(...)` (también inspeccionado contra secretos) y procedimientos verificados ligados a un hash SHA-256 de verificación (`equipo.registrarProcedimientoVerificado(...)`).
  - En el nodo local Python (`daimon/cli.py`, `daimon/suenio.py`), la consolidación nocturna **SHY** comprime recuerdos antiguos preservando intactos los recuerdos `hold`, `constraint` y los respaldados por un recibo SHA-256 verificado.

### 2.5 Paso 4 — Desplegar el Faro 24/7 en la Máquina `133` (Solo Llave SSH, 0 Contraseñas)

El paquete de despliegue endurecido se genera y auto-audita de forma determinista con `generarPaqueteFaro24x7` + `auditarPaqueteFaro` (`nueva/harness/src/equipo/faro-despliegue.ts`) y el acceso remoto usa únicamente transporte SSH por llave (`nueva/harness/src/remoto/transporte-ssh.ts`).

#### A. Higiene SSH obligatoria ANTES de desplegar en la máquina `133`

1. **Rotar cualquier clave temporal inicial** de la máquina `133` en el primer inicio de sesión humano interactivo (`passwd` si el proveedor entregó contraseña temporal) y **no guardar ninguna contraseña en el repositorio, scripts ni variables de entorno**.
2. **Crear una llave SSH Ed25519 dedicada** en tu equipo administrador e instalar solo la llave pública en el usuario no-root de `133`:
   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519_esme_133 -C "esme-faro-133"
   ssh-copy-id -i ~/.ssh/id_ed25519_esme_133.pub esme@<HOST_133>
   ```
3. **Fijar `known_hosts` y desactivar autenticación por contraseña en `133`:**
   - Verificar la huella del host y comprobar acceso no interactivo puro por llave:
     ```bash
     ssh -i ~/.ssh/id_ed25519_esme_133 \
       -o BatchMode=yes \
       -o PasswordAuthentication=no \
       -o KbdInteractiveAuthentication=no \
       -o PreferredAuthentications=publickey \
       -o IdentitiesOnly=yes \
       -o StrictHostKeyChecking=yes \
       esme@<HOST_133> "uname -a && id"
     ```
   - En la configuración del demonio SSH de la máquina `133`, confirmar `PasswordAuthentication no`, `KbdInteractiveAuthentication no` y `PermitRootLogin no`, y recargar `sshd` solo tras verificar que la sesión por llave funciona.

#### B. Generar y auditar los 4 artefactos del Faro 24/7

Ejecutar el generador auditado desde `nueva/harness` usando el `./node_modules/.bin/tsx` fijado del repositorio sobre un script ESM temporal `.mts` creado con `mktemp` (crea una carpeta destino única `0700` con `mkdtempSync`, sin rutas predecibles en `/tmp` ni secretos):

```bash
cd nueva/harness
GEN_SCRIPT="$(mktemp --tmpdir esme-gen-faro-XXXXXX.mts)"
trap 'rm -f "$GEN_SCRIPT"' EXIT
cat <<'EOF' > "$GEN_SCRIPT"
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const { generarPaqueteFaro24x7, auditarPaqueteFaro } = await import(
  pathToFileURL(path.resolve(process.cwd(), "src/equipo/index.ts")).href
);

const pkg = generarPaqueteFaro24x7({
  dominio: process.env.ESME_FARO_DOMINIO || "faro.ejemplo.internal",
  puerto: 8787,
  usuarioSistema: "esme",
  carpetaTrabajo: "/opt/esme/harness",
  carpetaDatos: "/var/lib/esme-faro",
  carpetaBackup: "/var/backups/esme-faro",
  memoriaMaxMB: 1500,
});
const aud = auditarPaqueteFaro(pkg);
if (!aud.valido) throw new Error(aud.errores.join("; "));
const dirSalida = mkdtempSync(path.join(os.tmpdir(), "paquete-faro-133-"));
for (const [k, v] of Object.entries(pkg.archivos)) {
  writeFileSync(path.join(dirSalida, k), v, { mode: 0o600 });
}
console.log("OK carpeta temporal (0700):", dirSalida);
console.log("OK huella SHA-256:", pkg.huellaPaqueteSha256);
EOF
./node_modules/.bin/tsx "$GEN_SCRIPT"
rm -f "$GEN_SCRIPT"
```

Los 4 archivos generados y auto-auditados cumplen de fábrica:
- `esme-faro.service`: corre como usuario no-root (`User=esme`), con `ProtectSystem=strict`, `ProtectHome=true`, `NoNewPrivileges=true`, `PrivateTmp=true`, `PrivateDevices=true`, `MemoryMax=1500M`, `TasksMax=128` y enlace exclusivo `--host 127.0.0.1 --port 8787`.
- `Caddyfile`: proxy inverso único hacia `127.0.0.1:8787` (bloquea cualquier upstream externo), con `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` y `Permissions-Policy`.
- `backup-cifrado-faro.sh`: `set -euo pipefail`, `umask 077`, cifrado `AES-256-CBC` con `PBKDF2` (`600000` iteraciones) leyendo la clave **exclusivamente** desde un fichero regular `0600`/`0400` (`ESME_BACKUP_KEY_FILE`), verificación `.sha256` atómica y exclusión anti-recursión.
- `relevo-proveedores.json`: enfriamiento exponencial ante `429/502/503/529` con `permitirGastoAutomatico: false`.

#### C. Instalación y arranque controlado en la máquina `133`

1. Transferir el código (`nueva/harness`) a `/opt/esme/harness` y los 4 artefactos desde la carpeta temporal impresa (`PAQUETE_DIR`) por `scp`/`rsync` usando la llave Ed25519 endurecida y borrar `PAQUETE_DIR` al terminar:
   ```bash
   scp -i ~/.ssh/id_ed25519_esme_133 \
     -o BatchMode=yes \
     -o PasswordAuthentication=no \
     -o IdentitiesOnly=yes \
     -o StrictHostKeyChecking=yes \
     "$PAQUETE_DIR"/* esme@<HOST_133>:/tmp/
   rm -rf "$PAQUETE_DIR"
   ```
2. En la máquina `133`, crear usuario dedicado `esme` (sin shell privilegiada), carpetas `0700` `/var/lib/esme-faro` y `/var/backups/esme-faro`, y generar el fichero de clave de backup (`0600`, nunca en Git):
   ```bash
   sudo install -d -o esme -g esme -m 0700 /var/lib/esme-faro /var/backups/esme-faro /etc/esme-faro
   sudo sh -c 'umask 077 && openssl rand -base64 48 > /etc/esme-faro/backup.key'
   sudo chown esme:esme /etc/esme-faro/backup.key && sudo chmod 0400 /etc/esme-faro/backup.key
   ```
3. Instalar la unidad `systemd`, validar el `Caddyfile`, activar el servicio y comprobar que solo escucha en loopback `127.0.0.1:8787`:
   ```bash
   sudo install -m 0644 esme-faro.service /etc/systemd/system/esme-faro.service
   sudo install -m 0750 -o esme -g esme backup-cifrado-faro.sh /usr/local/bin/backup-cifrado-faro.sh
   sudo systemctl daemon-reload
   sudo systemctl enable --now esme-faro.service
   sudo systemctl status esme-faro.service --no-pager
   ss -tlnp | grep 8787   # Debe mostrar exclusivamente 127.0.0.1:8787
   ```
4. Programar el respaldo cifrado diario (timer `systemd` o cron de `esme`) pasando `ESME_BACKUP_KEY_FILE=/etc/esme-faro/backup.key` y probar una **restauración completa** en una carpeta temporal antes de dar por cerrada la puesta en marcha.

### 2.6 Paso 5 — Emparejamiento Móvil Seguro (PWA / iPhone)

- Abrir `/portal` desde la red local (o a través de Caddy HTTPS del Faro) para instalar la PWA (`manifest.webmanifest` con iconos SVG embebidos, `0` peticiones externas, Service Worker `sw.js` que jamás cachea rutas autenticadas ni cabeceras `Authorization`/`X-Esme-Ficha`/`Cookie`, en `nueva/harness/src/servidor/pwa-movil.ts`).
- Toda aprobación remota usa tokens firmados HMAC-SHA256 de un solo uso (`TTL <= 120 s`) restringidos a `permitir-una-vez` o `rechazar`; cualquier intento móvil de activar `permitir-siempre` o `bypassPermissions` se rechaza fail-closed.

---

## 3. Hoja de Ruta Ejecutable: Fase 2 (Público y Negocio Categoría Única)

| Fase / Hito | Entregable técnico y operativo | Base ya construida en el repo | Criterio de salida medible |
|---|---|---|---|
| **Hito 2.1 · Carcasa Nativa Firmada (Linux / macOS / Windows)** | Empaquetado nativo `Tauri v2` sin Electron ni crates `GPL-3.0`: AppImage/`.deb` (Linux + `bwrap`), `.dmg` firmado y notarizado con Developer ID (macOS + Seatbelt), instalador Authenticode (Windows + AppContainer/JobObject). | `nueva/carcasa-nativa/Cargo.toml`, `nueva/carcasa-nativa/tauri.conf.json`, `nueva/carcasa-nativa/src/main.rs`, `nueva/carcasa-nativa/LEEME.md`, `nueva/harness/src/servidor/contrato-carcasa-nativa.ts`, `nueva/harness/src/aislamiento/tri-so.ts` | Cumplir `validarPresupuestoCarcasaNativa` en los 3 SO reales: `<80 MB RSS` reposo, `<400 ms` arranque en frío, `<1 ms` cambio de hilo, `0` peticiones externas al arrancar, `0` Electron y `0` copyleft. |
| **Hito 2.2 · Compañero iOS Oficial (TestFlight → App Store)** | Iteración diaria desde Linux con `xtool` (`xtool-org/xtool`, MIT, comunitario) para desarrollo SwiftPM y compilación/firma oficial con cuenta **Apple Developer Program** (Xcode / EAS) cumpliendo Apple App Store Review `3.2.2(i)` (el iPhone es mando cifrado, nunca descarga ni ejecuta plugins). | `nueva/movil/GUIA-PARA-QUIEN-FIRMA.md`, `nueva/carcasa-nativa/LEEME.md`, `nueva/harness/src/servidor/pwa-movil.ts` | Build real en TestFlight verificado en iPhone físico (iOS `>= 16.4`), emparejamiento QR en red local cifrado E2E y 0 acciones `permitir-siempre` desde móvil. |
| **Hito 2.3 · Red Federada de Vacunas + Relé CRDT Zero-Knowledge** | Distribución de vacunas Ed25519 firmadas por emisores auditados y filtradas obligatoriamente en el **Timo Digital** local de cada usuario (0 autoinmunidad), más sincronización opcional multidispositivo vía relé ciego que solo almacena sobres `AES-256-GCM` autenticados con rotación de época HKDF al revocar dispositivos. | `nueva/harness/src/inmunidad/sistema-inmune.ts`, `nueva/harness/src/inmunidad/timo-y-atencion.ts`, `nueva/harness/src/inmunidad/sincronizacion-crdt.ts`, `nueva/harness/src/equipo/` | 0 bytes de texto claro visibles en el relé, 100 % bloqueo ante mutación de 1 bit / replay / trasplante de época, y 0 falsos positivos de autoinmunidad tras selección negativa en Timo Digital. |
| **Hito 2.4 · Mercado de Capacidades (`Install ≠ Authorize`) + Reputación `in-toto` Wilson 95 %** | Catálogo público de habilidades, conectores MCP y micro-apps WASI donde cada paquete declara un contrato `WIT` sin autoridad ambiental, pasa auditoría binaria anti-smuggling, se fija en `GuardiaSuministro` y se clasifica por **cota inferior de Wilson 95 %** sobre recibos `in-toto` Ed25519 anti-Sybil + **coste mediano verificado en USD por resultado**. | `nueva/harness/src/tienda-v2/tienda-app-store.ts`, `nueva/harness/src/tienda-v2/reputacion-intoto.ts`, `nueva/harness/src/capacidades-wit/contrato-wit-wasi.ts`, `nueva/harness/src/capacidades-wit/motor-capacidades.ts`, `nueva/catalogo/catalogo.db` | 0 paquetes elegibles sin quórum independiente verificable, descalificación instantánea ante vacuna bloqueante, y 0 paquetes con autoridad ambiental WASI aprobados. |
| **Hito 2.5 · Lanzamiento Comercial Limpio y Sostenible** | Generación automática de `THIRD_PARTY_NOTICES` en CI, auditoría de licencias de build (`0` GPL/AGPL/NC), plan gratuito local-first soberano y oferta empresarial (Faro 24/7 gestionado/SLA, cumplimiento `FDR` + `SARIF` + `in-toto` + mandatos AP2 y verificación certificada de capacidades). | `nueva/harness/CREDITOS.md`, `nueva/harness/src/dirigir/estandares.ts`, `nueva/harness/src/avionica/caja-negra-y-crm.ts` | `THIRD_PARTY_NOTICES` completo, aviso de copyright verificado para dependencias `pi`, y primeros clientes de pago migrados sin fricción desde el piloto Fase 1. |

---

## 4. Tabla Honesta: `PROBADO` vs `EN CIERRE R15` vs `PENDIENTE EN CAMPO REAL`

> Esta tabla separa estrictamente lo que ya está demostrado con ejecución real en este repositorio de lo que está cerrando compuerta en Ronda 15 y de lo que requiere validación humana, infraestructura externa o compilación en otros sistemas operativos.

| Área / Capacidad | Estado | Evidencia exacta verificada o requisito real pendiente |
|---|---|---|
| **Compuerta de calidad sellada R1–R14 (`nueva/harness/` + `nueva/esme/` + `daimon/` + Rust + Faro `133` vivo)** | **`PROBADO`** | **`1.345/1.345` pruebas en verde** (`120` suites / `1.142` Vitest harness con `bwrap 0.11.1` real + `10` suites / `82` React `nueva/esme` + `12` suites / `115` Pytest `daimon/` y `tests/` + `6/6` Rust nativo `esme_nativo.rs`); `tsc --noEmit`: `0` errores; **`378/378` hallazgos Red-Team** cerrados en R1–R14; **`4/4` capturas EN VIVO R14** Chrome 158 + E2E «Unirse al equipo» + despliegue vivo en Faro `ops@10.0.0.20` (`0` errores, `0` red externa, `0` overflow). |
| **Síntesis R10 (Organismo Total v3, Rust `2,453 MB VmRSS`, CRDT `AES-256-GCM`, VOPR `100/100`)** | **`PROBADO`** | Verificado en `nueva/harness/pruebas/organismo-total-v3.test.ts`, `nativo-medido-y-portal-vivo.test.ts` (`2,453 MB VmRSS`, `0,102 ms` arranque), `sincro-cifrada-movil-equipo.test.ts` y `vopr-y-benchmark-total.test.ts` (`100/100` semillas VOPR con `0` violaciones, `PRUEBA-EMPIRICA-R10.json`). |
| **Navegador SOTA v2 + `ESME-MHS+ v1.0` + Motores Reales + Instalador MCP + Esme Empresa + Context Engineering 2026 + Auto-Skills (R11–R14)** | **`PROBADO`** | Verificado en `navegador-ia-webmcp-refs.test.ts`, `navegador-ia-motores-video.test.ts`, `motor-cdp-real.test.ts`, `servidor-mcp-navegador.test.ts`, `navegador-ia-sota-r13.test.ts`, `esme-mhs-plus.test.ts`, `puente-casas-y-mhs-api.test.ts`, `contexto-2026-y-documentos.test.ts`, `empresa-multiusuario-y-actualizaciones.test.ts`, `laboratorio-skills.test.ts`, `puente-mente-viva.test.ts`, `tests/test_puente_estudio.py`, `api-estudio-vivo.test.ts`, `nueva/esme/src/pruebas/v3-materia-y-mundos.test.tsx`, `estudio-v3-e2e.test.tsx` y `nueva/esme/src/v3/__tests__/EsmeEstudioV3.test.tsx`. |
| **Arranque 1-clic `esme-arrancar`, Portal v3, Aviónica, Capacidades `seL4`/`WIT`, Timo Digital, SHY, 10 Dominios, Interlock, Forja, Voz 2FA y Equipo** | **`PROBADO`** | Cubiertos por `arrancar-vivo-r8.test.ts`, `portal-v3-y-carcasa.test.ts`, `avionica-leyes-fdr-crm.test.ts`, `capacidades-wit-sel4.test.ts`, `timo-digital-y-atencion.test.ts`, `daimon/tests/test_suenio_shy.py`, `fisico-10dominios-y-reputacion.test.ts`, `tri-so-y-equipo.test.ts`, `forja-y-voz.test.ts` e `investigacion-y-puente-pc.test.ts`. |
| **Ronda 15 — Esme ADE (Enjambre Nativo en Vivo, Navegador `background: true` + Absorbedor Paginado 17 tools, API `v3.15.0`, `esme-publicar-release.mjs` y 10ª Superficie `VistaEnjambreVivo.tsx`)** | **`EN CIERRE R15`** | Implementado y compilado en disco (`src/flota/enjambre-estudio.ts`, `src/navegador-ia/perfil-y-absorbedor.ts`, `motor-cdp-real.ts`, `servidor-mcp-navegador.ts` 17 tools, `api-estudio-vivo.ts` `v3.15.0`, `bin/esme-publicar-release.mjs`, `nueva/esme/src/v3/vistas/VistaEnjambreVivo.tsx`, `nueva/absorcion/x-guardados-vivo-2026-11-29.md`) con suites `enjambre-estudio-r15.test.ts`, `perfil-y-absorbedor-r15.test.ts`, `api-enjambre-y-release-r15.test.ts` y `nueva/esme/src/v3/__tests__/EsmeEstudioV3.test.tsx`; se sella al cerrar la compuerta total R1–R15 y las 4 capturas en vivo. |
| **Piloto humano real con los 3–5 compañeros de empresa** | **`PENDIENTE EN CAMPO REAL`** | Requiere 2–4 semanas de uso real midiendo fricción de onboarding, adopción del Portal v3, utilidad de Mente Privada vs Equipo y volumen real de interrupciones en Bandeja «Te Necesita». |
| **Despliegue 24/7 real en la máquina dedicada `133`** | **`PENDIENTE EN CAMPO REAL`** | Requiere rotación humana de credenciales temporales, alta de llave SSH Ed25519, puesta en marcha real de `systemd` + `Caddy`, prueba de relevo ante `429` reales y ensayo real de restauración de backup cifrado. |
| **Compilación y firma real de la app `Tauri v2` en Linux, macOS y Windows** | **`PENDIENTE EN CAMPO REAL`** | En este repo existe el esqueleto auditado (`nueva/carcasa-nativa/`) y su contrato; falta compilar con `cargo tauri build` en los 3 SO, firmar/notarizar y medir RSS y arranque reales del WebView completo en cada plataforma. |
| **Aislamiento nativo en macOS (Seatbelt) y Windows (AppContainer/JobObject)** | **`PENDIENTE EN CAMPO REAL`** | Solo `bwrap` en Linux está probado contra kernel real; los perfiles macOS/Windows de `nueva/harness/src/aislamiento/tri-so.ts` requieren validación directa en máquinas macOS y Windows reales. |
| **Emparejamiento y publicación iPhone real (TestFlight / App Store)** | **`PENDIENTE EN CAMPO REAL`** | Exige cuenta activa de Apple Developer Program, iPhone físico (`iOS >= 16.4`), firma oficial y revisión App Store (`nueva/movil/GUIA-PARA-QUIEN-FIRMA.md`); `xtool` solo cubre iteración comunitaria en Linux. |
| **Oráculos físicos con binarios externos reales y hardware de laboratorio** | **`PENDIENTE EN CAMPO REAL`** | Falta validar en campo la invocación real de `kicad-cli`, `FreeCAD`, `Blender`, `ffmpeg`, pesos reales de `sherpa-onnx`/`whisper.cpp` y ensayos supervisados de `PasarelaInterlockFisico` frente a dispositivos reales (Home Assistant/Matter/Klipper/ROS 2). |
| **Cumplimiento legal de empaquetado público (`THIRD_PARTY_NOTICES`)** | **`PENDIENTE EN CAMPO REAL`** | Pendiente generar `THIRD_PARTY_NOTICES` automatizado en CI y verificar el aviso de copyright upstream de `@earendil-works/pi-*` antes de cualquier redistribución pública (documentado en `nueva/harness/CREDITOS.md`). |
