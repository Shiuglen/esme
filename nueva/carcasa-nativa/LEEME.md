# Carcasa Nativa Ultraligera de Esme (`Tauri v2`)

> **Licencia:** `MIT OR Apache-2.0` · **Dependencias Electron:** `0` · **Crates `GPL-3.0`/`AGPL-3.0`:** `0`  
> **Contrato verificable:** [`nueva/harness/src/servidor/contrato-carcasa-nativa.ts`](../harness/src/servidor/contrato-carcasa-nativa.ts)

Esta carpeta contiene el esqueleto auditable de la **Carcasa Nativa Ultraligera** de Esme sobre **Tauri v2** (WebView nativo del SO: `WebKitGTK` en Linux, `WKWebView` en macOS y `WebView2` en Windows), conectada exclusivamente en bucle local (`http://127.0.0.1:<puerto>/portal`) al lanzador `esme-arrancar`.

---

## 1. Presupuesto Duro (Contrato Congelado)

| Métrica | Límite contractual | Estado actual |
|---|---|---|
| Memoria en reposo | **`< 80 MB` RSS** | `HIPÓTESIS` (pendiente de medición de binario compilado en cada SO; base Tauri v2 `LEÍDO` ~40–45 MB) |
| Arranque en frío | **`< 400 ms`** | `HIPÓTESIS` (perfil `release`: `lto = true`, `codegen-units = 1`, `strip = true`, `panic = "abort"`) |
| Cambio de hilo local | **`< 1 ms`** | `HIPÓTESIS` |
| Dependencias Electron | **`0`** | `PROBADO` (auditado por `portal-v3-y-carcasa.test.ts` sobre `Cargo.toml`) |
| Crates `GPL-3.0`/`AGPL-3.0` | **`0`** | `PROBADO` (todas las dependencias declaradas son `MIT OR Apache-2.0`) |
| CSP y red externa | Solo `127.0.0.1` loopback | `PROBADO` (auditado sobre `tauri.conf.json` y `src/main.rs`) |
| Atajo global tipo Raycast | `CmdOrCtrl+Shift+Space` | `PROBADO` (declarado en `src/main.rs`) |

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
