# Esme v3 — Manual Maestro de Arquitectura, Primer Día en Empresa y Hoja de Ruta al Público

> **Versión del documento:** 3.0 (Rondas 1–10 · `2026-11-28`)  
> **Principio rector:** *Una sola puerta serena para la persona; diez capas de verificación, aislamiento y soberanía trabajando en silencio debajo.*  
> **Línea base verificada en repositorio (cierre de Ronda 9):** **115/115 suites · 1.179/1.179 pruebas en verde** (`104` suites / `1.068` pruebas Vitest en `nueva/harness/pruebas/` con `bwrap` real + `11` suites / `111` pruebas Pytest en `daimon/` y `tests/`), `0` errores TypeScript (`tsc --noEmit`), **`271` hallazgos Red-Team** reproducidos y cerrados en Rondas 1–9, `0` dependencias npm nuevas añadidas en Rondas 1–10 y `0` librerías copyleft (`GPL`/`AGPL`/`LGPL`) enlazadas.

## Convención Epistémica (Rigor Obligatorio)

Cada afirmación de este manual se clasifica explícitamente en tres niveles:
- **`PROBADO`**: implementado en este repositorio, cubierto por pruebas automatizadas ejecutadas aquí o medido directamente en disco/binario.
- **`EN INTEGRACIÓN R10`**: piezas de síntesis final construidas en paralelo dentro de Ronda 10 sobre directorios/módulos ya existentes en disco y cerradas por la compuerta total R1–R10.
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
| **0 · Superficie Humana, PWA, Móvil y Carcasa Nativa** | Portal Universal v3 (`127.0.0.1`), Cabina HTTP/TUI, PWA instalable (`manifest.webmanifest` + `sw.js` sin caché autenticada + tokens móviles HMAC de 1 uso `≤ 120 s`), mando iPhone y carcasa nativa Rust/Tauri v2 (`<80 MB RSS`, `<400 ms` arranque, `0 Electron`, `0 GPL-3.0`). | `nueva/harness/src/servidor/portal-universal.ts`, `nueva/harness/src/servidor/cabina-http.ts`, `nueva/harness/src/servidor/pwa-movil.ts`, `nueva/harness/src/servidor/contrato-carcasa-nativa.ts`, `nueva/harness/src/cli/cabina-tui.ts`, `nueva/harness/src/cli/esme-arrancar.ts`, `nueva/carcasa-nativa/Cargo.toml`, `nueva/carcasa-nativa/tauri.conf.json`, `nueva/carcasa-nativa/src/main.rs`, `nueva/carcasa-nativa/src/bin/esme_nativo.rs`, `nueva/carcasa-nativa/LEEME.md`, `nueva/movil/GUIA-PARA-QUIEN-FIRMA.md` | `PROBADO` (Portal v3 Chrome Headless `1440×900` + contrato carcasa) · `nueva/carcasa-nativa/src/bin/esme_nativo.rs` `EN INTEGRACIÓN R10` |
| **1 · Organismo Unificado y Flota Multi-Casa** | Instancia cohesiva `crearOrganismoEsme` que cablea todos los órganos y expone `crearAdaptadoresPortal`; diagnóstico de primer minuto (`<= 60 s`); Chat Universal con 7 dominios de proyecto; Flota multi-casa (`arena`, `dag`, `fusion`, `cache-auditor`, `diario-flota`); motores ACP oficiales (`gemini`, `qwen`) y `claude-code` respetando suscripción local; enrutador empírico calibrado con cota Wilson 95 %. | `nueva/harness/src/organismo/organismo-unificado.ts`, `nueva/harness/src/organismo/arranque-60s.ts`, `nueva/harness/src/organismo/index.ts`, `nueva/harness/src/espacio/chat-universal.ts`, `nueva/harness/src/espacio/proyectos.ts`, `nueva/harness/src/flota/arena.ts`, `nueva/harness/src/flota/dag.ts`, `nueva/harness/src/flota/fusion.ts`, `nueva/harness/src/flota/cache-auditor.ts`, `nueva/harness/src/flota/diario-flota.ts`, `nueva/harness/src/motores/acp/gemini.ts`, `nueva/harness/src/motores/acp/qwen.ts`, `nueva/harness/src/motores/claude-code/argumentos.ts`, `nueva/harness/src/memoria/enrutador-empirico.ts` | `PROBADO` (R1–R9) · unificación total v3 R1–R9 `EN INTEGRACIÓN R10` en `nueva/harness/src/organismo/organismo-unificado.ts` |
| **2 · Mente Viva Bi-Temporal, Sueño SHY, Equipo y CRDT** | Memoria local gobernable (`hold > constraint > context`, `code_refs`, `superseded_by`) + consolidación offline con reescalado homeostático **SHY** (preserva `hold`/`constraint` y recuerdos respaldados por recibo SHA-256 verificado); separación estricta **Mente Privada (≥ 65 %) vs Mente de Equipo (≤ 35 %)** con invitaciones Ed25519 de 1 solo uso; sincronización local-first CRDT (LWW-Element-Set + HLC + lápidas irreversibles + Merkle DAG) y relé cifrado E2E Zero-Knowledge (`AES-256-GCM` + HKDF). | `daimon/home.py`, `daimon/gate.py`, `daimon/gobernanza_rutas.py`, `daimon/suenio.py`, `daimon/cli.py`, `nueva/harness/src/memoria/cliente-mente.ts`, `nueva/harness/src/memoria/gobernanza-y-callejones.ts`, `nueva/harness/src/equipo/mente-equipo.ts`, `nueva/harness/src/equipo/faro-despliegue.ts`, `nueva/harness/src/equipo/puente-sincro-cifrado.ts`, `nueva/harness/src/equipo/index.ts`, `nueva/harness/src/inmunidad/sincronizacion-crdt.ts` | `PROBADO` (R1–R9) · `nueva/harness/src/equipo/puente-sincro-cifrado.ts` `EN INTEGRACIÓN R10` |
| **3 · Verificador 10 Dominios, Sonda Hunk, PBT y Estándares** | 7 dominios digitales (`codigo`, `escritos`, `investigacion`, `datos`, `diseno`, `automatizacion`, `personal`) + 3 oráculos físicos/matemáticos (`cad-3d`, `electronica-pcb`, `audiovisual`) degradando honestamente a `sin-binario` si falta herramienta externa (0 enlazado GPL/LGPL); guardián inmutable de corredores (`ejecutadas >= base`, `saltadas <= base`); Sonda por Hunk; caché de mutación por huella; PBT determinista con *shrinking*; citas verificadas en disco; recibos SARIF 2.1.0, `in-toto` v1 y A2UI. | `nueva/harness/src/artefactos/verificador-dominios.ts`, `nueva/harness/src/fisico/verificador-10-dominios.ts`, `nueva/harness/src/verificacion/guardian-inmutable.ts`, `nueva/harness/src/fuerza/sonda-hunk.ts`, `nueva/harness/src/fuerza/cache.ts`, `nueva/harness/src/fuerza/medir.ts`, `nueva/harness/src/ensayo/oraculo-pbt.ts`, `nueva/harness/src/ensayo/catalogo-a2ui.ts`, `nueva/harness/src/ensayo/visor-a2ui.ts`, `nueva/harness/src/dirigir/citas.ts`, `nueva/harness/src/dirigir/estandares.ts`, `nueva/harness/src/remoto/oraculo-diferencial.ts` | `PROBADO` (R1–R9) · benchmark empírico 10 dominios + VOPR 100 semillas `EN INTEGRACIÓN R10` en `nueva/harness/src/evolucion/` y `nueva/absorcion/horizonte-sin-techo-2026-11-28/` |
| **4 · Aviónica (Leyes de Vuelo, Caja Negra FDR, Pre-Vuelo y CRM)** | Degradación instantánea `Normal → Alternate → Direct` con histéresis estricta por nivel (en `Direct Law`: **0 ejecución autónoma**, entrega plan manual paso a paso); **Caja Negra FDR** *append-only* (`O_NOFOLLOW`, `0600`, cadena SHA-256, redacción automática de secretos/PII); Chequeo Pre-Vuelo obligatorio de 6 ítems únicos; Votación heterogénea *N-Version* 2-de-3 entre 3 casas realmente distintas con **Veto Duro CRM**; Revisor Ciego y Mandatos Ed25519 (AP2). | `nueva/harness/src/avionica/leyes-vuelo.ts`, `nueva/harness/src/avionica/caja-negra-y-crm.ts`, `nueva/harness/src/avionica/index.ts`, `nueva/harness/src/organismo/revisor-ciego-y-mandatos.ts` | `PROBADO` (R7, R9) |
| **5 · Capacidades `seL4`/`Capsicum`, Contratos WASI `WIT` y Aislamiento Tri-SO** | **Cero autoridad ambiental**: tokens `CapacidadObjeto` firmados Ed25519 con esquema cerrado, atenuación estrictamente monótona al delegar, revocación en cascada instantánea, bloqueo anti-SSRF / DNS rebinding / credenciales cloud (`.kube`, `.docker`, `.config/gcloud`, `.aws`, `.ssh`, `.env`, etc.); parser y auditor `WIT` + inspección binaria directa de `bytesWasm` contra *import smuggling* + pin en `GuardiaSuministro` ligado a las capacidades; aislamiento Tri-SO fail-closed (`bwrap` Linux + especificaciones macOS Seatbelt y Windows AppContainer/JobObject) + canarios sintéticos + política monótona. | `nueva/harness/src/capacidades-wit/motor-capacidades.ts`, `nueva/harness/src/capacidades-wit/contrato-wit-wasi.ts`, `nueva/harness/src/capacidades-wit/index.ts`, `nueva/harness/src/remoto/guardia-suministro.ts`, `nueva/harness/src/aislamiento/bwrap.ts`, `nueva/harness/src/aislamiento/tri-so.ts`, `nueva/harness/src/aislamiento/canarios.ts`, `nueva/harness/src/politica/politica-real.ts`, `nueva/harness/src/politica/asesor-local.ts` | `PROBADO` (R1–R9, con `bwrap 0.11.1` real en Linux) |
| **6 · Inmunidad Colectiva, Timo Digital y Atención Friston** | Vacunas criptográficas Ed25519 con TTL, anti-resurrección y certificados de desaprendizaje; **Timo Digital** (verifica firma antes de confrontar antígenos propios, liga el candidato en la firma y dispara apoptosis si una vacuna bloquea flujos legítimos); **Gestor de Atención por Energía Libre** que filtra ruido humano sin suprimir jamás acciones irreversibles. | `nueva/harness/src/inmunidad/sistema-inmune.ts`, `nueva/harness/src/inmunidad/timo-y-atencion.ts`, `nueva/harness/src/inmunidad/index.ts` | `PROBADO` (R8, R9) |
| **7 · La Forja Viva, Voz 2FA, Investigación, Interlock Hardware, Tienda `in-toto` y Evolución** | Herramientas QuickJS-WASI al vuelo (0 `node:vm`, `@earendil-works/pi-codemode`); canal de voz local (`sherpa-onnx`/`whisper.cpp`, 0 nube por defecto, 0 modelos `NC`, **2FA físico obligatorio para irreversibles**); investigación profunda anti-SSRF (UA honesto, parada limpia ante CAPTCHA/login) y puente PC AT-SPI/AX sin `eval`; **Pasarela Interlock Hardware 3 Capas** (lista negra física con homóglifos, envolvente + *dead-man* ≤ 300 s + mandato Ed25519, bucle cerrado por sensor con `paradaSegura`); Tienda `Install ≠ Authorize` ordenada por **Wilson `in-toto` 95 %** anti-Sybil; motor Darwin-Gödel y simulador de caos DST. | `nueva/harness/src/forja/forja-capacidades.ts`, `nueva/harness/src/forja/voz-local.ts`, `nueva/harness/src/adaptadores/pi/codemode-esme.ts`, `nueva/harness/src/investigacion/deep-research.ts`, `nueva/harness/src/investigacion/puente-navegador-pc.ts`, `nueva/harness/src/fisico/interlock-hardware.ts`, `nueva/harness/src/tienda-v2/tienda-app-store.ts`, `nueva/harness/src/tienda-v2/reputacion-intoto.ts`, `nueva/harness/src/tienda-v2/benchmark-calibrador.ts`, `nueva/harness/src/evolucion/darwin-godel.ts`, `nueva/harness/src/evolucion/simulador-caos.ts`, `nueva/harness/src/ecosistema/servidor-mcp-esme.ts`, `nueva/harness/src/ecosistema/puente-mcp-apps.ts`, `nueva/harness/src/ecosistema/agent-card-a2a.ts` | `PROBADO` (R5–R9) · VOPR 100 semillas `EN INTEGRACIÓN R10` en `nueva/harness/src/evolucion/` |

### 1.3 Evolución Auditada por Rondas (Rondas 1–10)

| Rondas | Foco arquitectónico | Hito verificable |
|---|---|---|
| **R1–R3** | Cimientos de verificación, aislamiento y memoria gobernada | Guardián inmutable, caché de mutación, citas contra disco, enrutador empírico, canarios `bwrap`, `GuardiaSuministro`, oráculo diferencial, SARIF / `in-toto` / A2UI (`nueva/absorcion/radar-2026-11-26/RADAR.md`). |
| **R4–R5** | Escalada sin techo y asimilación de frontera | Activación de `@earendil-works/pi-*` (QuickJS-WASI Code Mode, `pi-schema`, `pi-telemetry`, `pi-tui`), motores ACP oficiales (`gemini`, `qwen`), Sonda Hunk, PBT determinista, MCP Tasks/Elicitation/Apps, A2A Agent Card y Sueño bi-temporal (`nueva/absorcion/radar-2026-11-28/MAPA-ESCALADA.md`). |
| **R6–R7** | Portal Universal, Empresa 60 s, Tri-SO, Tienda, Deep Research y Puente PC | Portal Universal v2, `esme-arrancar`, PWA móvil con tokens de 1 uso, `MenteEquipo` (35 % + Ed25519), generador Faro 24/7, `RevisorCiego` + Mandatos AP2, `TriSO`, Tienda `Install ≠ Authorize`, `deep-research.ts` y `puente-navegador-pc.ts` (`nueva/absorcion/radar-universal-2026-11-28/MATRIZ-TOTAL-IA.md`). |
| **R8–R9** | Supremacía interdisciplinaria (12 invenciones de 6 disciplinas) | Aviónica (Leyes de Vuelo + FDR + Pre-Vuelo + CRM), Timo Digital + Atención Friston + Sueño SHY, Inmunidad colectiva Ed25519 + CRDT local-first, Capacidades `seL4`/`Capsicum` + WASI `WIT` anti-smuggling, Verificador 10 dominios + Interlock Hardware 3 capas, Reputación `in-toto` Wilson 95 %, La Forja Viva, Voz 2FA y Carcasa Nativa `Tauri v2` (`nueva/absorcion/horizonte-sin-techo-2026-11-28/HORIZONTE-SIN-TECHO.md`). |
| **R10** | La Gran Síntesis V3 | Unificación viva de R1–R9 en `OrganismoEsme`, binario nativo Rust `std` medido en Linux, relé CRDT Zero-Knowledge `AES-256-GCM` + HKDF con rotación de época, simulador VOPR de 100 semillas + evaluación empírica de 10 dominios, y este Manual Maestro + auditoría final de `nueva/harness/CREDITOS.md`. |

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

## 4. Tabla Honesta: `PROBADO` vs `EN INTEGRACIÓN R10` vs `PENDIENTE EN CAMPO REAL`

> Esta tabla separa estrictamente lo que ya está demostrado con ejecución real en este repositorio de lo que todavía requiere validación humana, infraestructura externa o compilación en otros sistemas operativos.

| Área / Capacidad | Estado | Evidencia exacta verificada o requisito real pendiente |
|---|---|---|
| **Compuerta de calidad R1–R9 (`nueva/harness/` + `daimon/`)** | **`PROBADO`** | `tsc --noEmit`: `0` errores; Vitest: **`104/104` suites · `1.068/1.068` pruebas** con `bwrap 0.11.1` real; Pytest: **`11/11` suites · `111/111` pruebas** (`1.179/1.179` combinadas); **`271` hallazgos Red-Team** reproducidos y cerrados en R1–R9. |
| **Arranque 1-clic `esme-arrancar` y Portal Universal v3** | **`PROBADO`** | Probado en vivo (`127.0.0.1`, `0700`/`0600` atómico, token oculto en consola, degradación automática de Ley de Vuelo) + E2E real Chrome Headless `1440×900` (`0` errores consola, `0` red externa, `0` animaciones en reposo) en `nueva/harness/pruebas/arrancar-vivo-r8.test.ts` y `nueva/harness/pruebas/portal-v3-y-carcasa.test.ts`. |
| **Aislamiento Linux (`bwrap`) y canarios sintéticos** | **`PROBADO`** | Verificado en Linux real (`bwrap 0.11.1`) tapando credenciales y verificando escape por symlinks/red/entorno (`nueva/harness/src/aislamiento/bwrap.ts`, `canarios.ts`). |
| **Aviónica (Leyes de Vuelo, FDR, Pre-Vuelo, Votación CRM 2-de-3)** | **`PROBADO`** | Probado con PoCs adversarios y 5 hallazgos Red-Team cerrados (`nueva/harness/pruebas/avionica-leyes-fdr-crm.test.ts`). |
| **Capacidades `seL4`/`Capsicum` + Contratos WASI `WIT` anti-smuggling** | **`PROBADO`** | Probado con PoCs adversarios (incluyendo inspección binaria `bytesWasm` Core/Component, pin ligado a capacidades, bloqueo `.kube`/`.docker`/DNS rebinding y 6 hallazgos Red-Team cerrados) en `nueva/harness/pruebas/capacidades-wit-sel4.test.ts`. |
| **Timo Digital, Inmunidad Ed25519, Atención Friston y Sueño SHY** | **`PROBADO`** | Probado en TS y Python con 7 hallazgos Red-Team cerrados (`nueva/harness/pruebas/timo-digital-y-atencion.test.ts`, `daimon/tests/test_suenio_shy.py`). |
| **Verificador 10 Dominios, Interlock Hardware 3 Capas y Reputación `in-toto` Wilson 95 %** | **`PROBADO`** | Probado con lógica determinista, degradación fail-closed `sin-binario`, bucle cerrado por sensor y 9 hallazgos Red-Team cerrados (`nueva/harness/pruebas/fisico-10dominios-y-reputacion.test.ts`). |
| **Modo Equipo (`MenteEquipo` 35 % + Ed25519) y Generador Faro 24/7** | **`PROBADO`** | Probado en `nueva/harness/pruebas/tri-so-y-equipo.test.ts` (techo 35 %, bloqueo de secretos/PII, revocación instantánea y auto-auditoría de `systemd`/`Caddyfile`/`backup-cifrado-faro.sh`). |
| **La Forja Viva (QuickJS-WASI), Voz Local 2FA, Deep Research y Puente PC** | **`PROBADO`** | Probados con regresiones Red-Team (`nueva/harness/pruebas/forja-y-voz.test.ts`, `nueva/harness/pruebas/investigacion-y-puente-pc.test.ts`). |
| **Síntesis Final R10 (Organismo Total v3, Binario Rust `std` medido, CRDT E2E `AES-256-GCM`, VOPR 100 semillas)** | **`EN INTEGRACIÓN R10`** | En integración y auditoría Red-Team en paralelo dentro de Ronda 10 sobre `nueva/harness/src/organismo/organismo-unificado.ts`, `nueva/carcasa-nativa/src/bin/esme_nativo.rs`, `nueva/harness/src/equipo/puente-sincro-cifrado.ts`, `nueva/harness/src/evolucion/` y `nueva/absorcion/horizonte-sin-techo-2026-11-28/`; queda sellado solo al cerrarse la compuerta total R1–R10. |
| **Piloto humano real con los 3–5 compañeros de empresa** | **`PENDIENTE EN CAMPO REAL`** | Requiere 2–4 semanas de uso real midiendo fricción de onboarding, adopción del Portal v3, utilidad de Mente Privada vs Equipo y volumen real de interrupciones en Bandeja «Te Necesita». |
| **Despliegue 24/7 real en la máquina dedicada `133`** | **`PENDIENTE EN CAMPO REAL`** | Requiere rotación humana de credenciales temporales, alta de llave SSH Ed25519, puesta en marcha real de `systemd` + `Caddy`, prueba de relevo ante `429` reales y ensayo real de restauración de backup cifrado. |
| **Compilación y firma real de la app `Tauri v2` en Linux, macOS y Windows** | **`PENDIENTE EN CAMPO REAL`** | En este repo existe el esqueleto auditado (`nueva/carcasa-nativa/`) y su contrato; falta compilar con `cargo tauri build` en los 3 SO, firmar/notarizar y medir RSS y arranque reales del WebView completo en cada plataforma. |
| **Aislamiento nativo en macOS (Seatbelt) y Windows (AppContainer/JobObject)** | **`PENDIENTE EN CAMPO REAL`** | Solo `bwrap` en Linux está probado contra kernel real; los perfiles macOS/Windows de `nueva/harness/src/aislamiento/tri-so.ts` requieren validación directa en máquinas macOS y Windows reales. |
| **Emparejamiento y publicación iPhone real (TestFlight / App Store)** | **`PENDIENTE EN CAMPO REAL`** | Exige cuenta activa de Apple Developer Program, iPhone físico (`iOS >= 16.4`), firma oficial y revisión App Store (`nueva/movil/GUIA-PARA-QUIEN-FIRMA.md`); `xtool` solo cubre iteración comunitaria en Linux. |
| **Oráculos físicos con binarios externos reales y hardware de laboratorio** | **`PENDIENTE EN CAMPO REAL`** | Falta validar en campo la invocación real de `kicad-cli`, `FreeCAD`, `Blender`, `ffmpeg`, pesos reales de `sherpa-onnx`/`whisper.cpp` y ensayos supervisados de `PasarelaInterlockFisico` frente a dispositivos reales (Home Assistant/Matter/Klipper/ROS 2). |
| **Cumplimiento legal de empaquetado público (`THIRD_PARTY_NOTICES`)** | **`PENDIENTE EN CAMPO REAL`** | Pendiente generar `THIRD_PARTY_NOTICES` automatizado en CI y verificar el aviso de copyright upstream de `@earendil-works/pi-*` antes de cualquier redistribución pública (documentado en `nueva/harness/CREDITOS.md`). |
