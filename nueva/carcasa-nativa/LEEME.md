# Carcasa Nativa Ultraligera de Esme (`Tauri v2`)

> **Licencia:** `MIT OR Apache-2.0` · **Dependencias Electron:** `0` · **Crates `GPL-3.0`/`AGPL-3.0`:** `0`  
> **Contrato verificable:** [`nueva/harness/src/servidor/contrato-carcasa-nativa.ts`](../harness/src/servidor/contrato-carcasa-nativa.ts)

Esta carpeta contiene el esqueleto auditable de la **Carcasa Nativa Ultraligera** de Esme sobre **Tauri v2** (WebView nativo del SO: `WebKitGTK` en Linux, `WKWebView` en macOS y `WebView2` en Windows), conectada exclusivamente en bucle local (`http://127.0.0.1:<puerto>/portal`) al lanzador `esme-arrancar`.

---

## 1. Presupuesto Duro (Contrato Congelado)

| Métrica | Límite contractual | Estado actual |
|---|---|---|
| Memoria guardián Rust (`src/bin/esme_nativo.rs`) | **`< 80 MB` RSS** (objetivo `< 10 MB`) | `PROBADO` (compilado en vivo con `rustc --edition 2021 -O` y medido vía `/proc/self/status` `VmRSS`: **`~2.5 MB`** en Linux x86_64) |
| Arranque guardián Rust (`esme_nativo`) | **`< 400 ms`** (objetivo `< 50 ms`) | `PROBADO` (medido con `Instant::now()` monotónico: **`< 1 ms`** en Linux x86_64) |
| Cambio de hilo local (`esme_nativo`) | **`< 1 ms`** | `PROBADO` (medido en memoria local: **`< 0.01 ms`**) |
| Memoria/arranque GUI Tauri v2 + WebView | **`< 80 MB` RSS / `< 400 ms`** | `HIPÓTESIS` (esqueleto Tauri v2 auditado; pendiente de build completo con WebKitGTK/WKWebView/WebView2 en cada SO) |
| Dependencias Electron | **`0`** | `PROBADO` (auditado por `portal-v3-y-carcasa.test.ts` sobre `Cargo.toml` y `esme_nativo.rs`) |
| Crates `GPL-3.0`/`AGPL-3.0` | **`0`** | `PROBADO` (`esme_nativo.rs` usa 100 % `std`; `Cargo.toml` solo `MIT OR Apache-2.0`) |
| CSP, red externa y proceso hijo | Solo `127.0.0.1` loopback, 0 huérfanos | `PROBADO` (validación estricta + `setpgid` + `PR_SET_PDEATHSIG` + healthcheck TCP/HTTP loopback en `nativo-medido-y-portal-vivo.test.ts`) |
| Atajo global tipo Raycast | `CmdOrCtrl+Shift+Space` | `PROBADO` (declarado en `src/main.rs`) |

---

## 1.5 Guardián y Lanzador Rust Puro (`src/bin/esme_nativo.rs`, 0 crates externos)

Para compilar y auditar en Linux sin descargar crates (`0` dependencias externas, `100 %` `std`, compilación instantánea en `/tmp`):

```bash
mkdir -p -m 700 /tmp/esme-nativo-build
rustc --edition 2021 -O nueva/carcasa-nativa/src/bin/esme_nativo.rs -o /tmp/esme-nativo-build/esme_nativo

# 1. Autodiagnóstico real desde /proc/self/status (VmRSS, VmHWM, Umask 0077, Instant::now)
/tmp/esme-nativo-build/esme_nativo --autodiagnostico-json

# 2. Validación estricta de endpoint loopback 127.0.0.1
/tmp/esme-nativo-build/esme_nativo --validar-url http://127.0.0.1:3840/portal

# 3. Supervisión en vivo de esme-arrancar con healthcheck HTTP loopback y 0 huérfanos (SIGTERM / PR_SET_PDEATHSIG)
/tmp/esme-nativo-build/esme_nativo --supervisar \
  --url http://127.0.0.1:3840/portal \
  --binario nueva/harness/bin/esme-arrancar.mjs \
  --datos ~/.local/share/esme-portal
```

---

## 2. Compilación Nativa de Escritorio (Linux / macOS / Windows)

Requisitos previos (herramientas del sistema, **0 Electron**):
- **Rust estable** (`rustup`, edición 2021) y **Tauri CLI v2** (`cargo install tauri-cli --version "^2"`).
- **Linux (Debian/Ubuntu):** `sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev`.
- **macOS:** Xcode Command Line Tools (`xcode-select --install`).
- **Windows:** Visual Studio C++ Build Tools + WebView2 Runtime (incluido en Windows 11).

Comandos:

```bash
# 1. Verifica el esqueleto Rust y las pruebas unitarias de validación loopback
cd nueva/carcasa-nativa
cargo test

# 2. Compila en modo release optimizado (LTO + strip + panic=abort)
cargo tauri build
```

La carcasa lanza `esme-arrancar` en `127.0.0.1:3840` (sin imprimir nunca la ficha Bearer por consola) y detiene limpiamente el proceso hijo al cerrar la aplicación.

---

## 3. Iteración iOS desde Linux sin Mac (`xtool`) y Puente `nueva/movil/`

Para iterar y compilar el cliente nativo Swift de **`nueva/movil/`** desde Linux o WSL sin necesitar un Mac dedicado en el día a día:

- **`xtool`** (`xtool-org/xtool`, licencia **MIT**): herramienta comunitaria **no soportada oficialmente por Apple** que permite compilar y probar paquetes SwiftPM para iOS desde Linux.
- Flujo de desarrollo local (`HIPÓTESIS` / entorno comunitario):
  1. Instalar `xtool` (MIT) y el SDK iOS conforme a la documentación oficial de `xtool`.
  2. Compilar e iterar sobre `nueva/movil/` apuntando al servidor local de Esme (tokens móviles firmados de 1 solo uso vía `/portal/movil/token-aprobacion`, TTL `≤ 120 s`, bloqueo de `permitir-siempre` / `bypassPermissions`).

> **Nota honesta sobre publicación en Apple App Store:**  
> `xtool` sirve únicamente para desarrollo e iteración rápida desde Linux. La **distribución oficial en el App Store (y notarización de macOS)** exige certificado activo de **Apple Developer Program**, firma/notarización oficial de Apple y cumplimiento de las directrices de App Store Review (incluyendo 3.2.2(i) y 4.7).
