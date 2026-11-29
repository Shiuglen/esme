// Carcasa Nativa Ultraligera de Esme (`Tauri v2`, dual `MIT OR Apache-2.0`).
// Garantías de diseño fail-closed:
//  - Solo permite URLs de destino en bucle local estricto `http://127.0.0.1:<puerto>/...` (0 hosts externos).
//  - Sincroniza el puerto exacto entre `ESME_PORTAL_URL`, el subproceso `esme-arrancar` y la guardia runtime `on_navigation`.
//  - Valida `ESME_ARRANCAR_BIN` (sin `..`, sin caracteres de control ni metacaracteres de shell, nombre base permitido).
//  - Registra atajo global `CmdOrCtrl+Shift+Space` (muesca instantánea estilo Raycast).
//  - Intenta parada ordenada (SIGTERM) antes de `child.kill()` + `wait()` al salir (`Drop` + `RunEvent::ExitRequested`/`Exit`).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub const ATAJO_GLOBAL_ESME: &str = "CmdOrCtrl+Shift+Space";
pub const PUERTO_DEFECTO_ESME: u16 = 3840;

const BINARIOS_ARRANCAR_PERMITIDOS: &[&str] = &[
    "esme-arrancar",
    "esme-arrancar.mjs",
    "esme-arrancar.exe",
];

/// Valida de forma estricta y fail-closed que la URL destino pertenezca únicamente a `http://127.0.0.1:<puerto>/...`.
/// Devuelve `(puerto, url_normalizada)` como fuente única de verdad para webview, backend y `on_navigation`.
pub fn validar_url_loopback_esme(url: &str) -> Result<(u16, String), String> {
    let limpia = url.trim();
    if limpia.is_empty()
        || limpia.len() > 512
        || limpia.bytes().any(|b| b < 0x20 || b == 0x7f)
        || limpia.contains('@')
        || limpia.contains('\\')
    {
        return Err("URL rechazada: vacía, demasiado larga o con caracteres/credenciales prohibidos".into());
    }

    let resto = limpia
        .strip_prefix("http://127.0.0.1:")
        .ok_or_else(|| "URL rechazada: solo se permite bucle local estricto http://127.0.0.1:<puerto>/...".to_string())?;

    let (puerto_str, ruta) = match resto.find('/') {
        Some(idx) => (&resto[..idx], &resto[idx..]),
        None => (resto, "/"),
    };

    if puerto_str.is_empty() || !puerto_str.bytes().all(|b| b.is_ascii_digit()) {
        return Err("URL rechazada: puerto loopback inválido".into());
    }
    let puerto: u16 = puerto_str
        .parse()
        .map_err(|_| "URL rechazada: puerto fuera de rango 1..65535".to_string())?;
    if puerto == 0 {
        return Err("URL rechazada: el puerto efectivo debe ser >= 1".into());
    }
    if !ruta.starts_with('/') || ruta.starts_with("//") || ruta.contains("..") {
        return Err("URL rechazada: ruta inválida".into());
    }

    Ok((puerto, format!("http://127.0.0.1:{puerto}{ruta}")))
}

/// Guardia runtime de `on_navigation`: bloquea toda navegación fuera de `http://127.0.0.1:<puerto_esperado>/...`.
pub fn permitir_navegacion_webview(url: &str, puerto_esperado: u16) -> bool {
    match validar_url_loopback_esme(url) {
        Ok((puerto, _)) => puerto == puerto_esperado,
        Err(_) => false,
    }
}

/// Valida fail-closed el binario configurado en `ESME_ARRANCAR_BIN` (sin traversal `..`, controles ni metacaracteres).
pub fn validar_binario_arrancar(raw: &str) -> Result<String, String> {
    let limpio = raw.trim();
    if limpio.is_empty()
        || limpio.len() > 256
        || limpio.bytes().any(|b| b < 0x20 || b == 0x7f)
        || limpio.contains("..")
        || limpio.chars().any(|c| matches!(c, ';' | '|' | '&' | '`' | '$' | '(' | ')' | '<' | '>' | '"' | '\''))
    {
        return Err("ESME_ARRANCAR_BIN rechazado: ruta o caracteres prohibidos".into());
    }
    let nombre = Path::new(limpio)
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "ESME_ARRANCAR_BIN sin nombre de ejecutable válido".to_string())?;
    if !BINARIOS_ARRANCAR_PERMITIDOS.contains(&nombre) {
        return Err(format!("ESME_ARRANCAR_BIN no permitido: {nombre}"));
    }
    Ok(limpio.to_string())
}

/// Estado supervisado del proceso hijo `esme-arrancar` con parada ordenada (SIGTERM) y respaldo `kill()` en `Drop`.
struct EstadoHijoEsme {
    hijo: Option<Child>,
}

impl EstadoHijoEsme {
    fn detener(&mut self) {
        if let Some(mut child) = self.hijo.take() {
            // 1. Intento de parada ordenada (SIGTERM en Unix) para que `esme-arrancar` limpie `sesion.json` y cierre PTYs
            #[cfg(unix)]
            {
                let pid_str = child.id().to_string();
                let _ = Command::new("/bin/kill")
                    .arg("-TERM")
                    .arg(&pid_str)
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status();
                let limite = Instant::now() + Duration::from_millis(800);
                while Instant::now() < limite {
                    match child.try_wait() {
                        Ok(Some(_)) => return,
                        Ok(None) => thread::sleep(Duration::from_millis(25)),
                        Err(_) => break,
                    }
                }
            }
            // 2. Respaldo garantizado para no dejar procesos huérfanos
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

impl Drop for EstadoHijoEsme {
    fn drop(&mut self) {
        self.detener();
    }
}

fn lanzar_esme_arrancar(puerto: u16, dir_datos: Option<PathBuf>) -> Result<Child, String> {
    let raw_bin = std::env::var("ESME_ARRANCAR_BIN").unwrap_or_else(|_| "esme-arrancar".to_string());
    let binario = validar_binario_arrancar(&raw_bin)?;
    let mut cmd = Command::new(binario);
    cmd.arg("--puerto").arg(puerto.to_string());
    if let Some(dir) = dir_datos {
        cmd.arg("--datos").arg(dir);
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    cmd.spawn()
        .map_err(|e| format!("no se pudo iniciar esme-arrancar: {e}"))
}

fn alternar_ventana_principal<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(ventana) = app.get_webview_window("principal") {
        let visible = ventana.is_visible().unwrap_or(false);
        if visible {
            let _ = ventana.hide();
        } else {
            let _ = ventana.show();
            let _ = ventana.set_focus();
        }
    }
}

fn main() {
    let url_destino = std::env::var("ESME_PORTAL_URL")
        .unwrap_or_else(|_| format!("http://127.0.0.1:{PUERTO_DEFECTO_ESME}/portal"));
    let (puerto_objetivo, url_validada) = validar_url_loopback_esme(&url_destino)
        .expect("ESME_PORTAL_URL debe apuntar estrictamente a http://127.0.0.1:<puerto>/...");

    let dir_datos = std::env::var_os("ESME_DATOS").map(PathBuf::from);
    let hijo_compartido = Arc::new(Mutex::new(EstadoHijoEsme {
        hijo: lanzar_esme_arrancar(puerto_objetivo, dir_datos).ok(),
    }));
    let hijo_para_salida = Arc::clone(&hijo_compartido);

    let app = tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app_handle, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        alternar_ventana_principal(app_handle);
                    }
                })
                .build(),
        )
        .setup(move |app| {
            let _ = app.global_shortcut().register(ATAJO_GLOBAL_ESME);
            let url_inicial: tauri::Url = url_validada
                .parse()
                .map_err(|e| format!("URL loopback inválida: {e}"))?;
            if let Some(existente) = app.get_webview_window("principal") {
                let _ = existente.close();
            }
            WebviewWindowBuilder::new(app, "principal", WebviewUrl::External(url_inicial))
                .title("Esme · Portal Universal")
                .inner_size(1440.0, 900.0)
                .min_inner_size(390.0, 640.0)
                .center()
                .on_navigation(move |nav_url| permitir_navegacion_webview(nav_url.as_str(), puerto_objetivo))
                .on_new_window(|_url, _features| tauri::webview::NewWindowResponse::Deny)
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error construyendo la carcasa nativa Tauri v2 de Esme");

    app.run(move |_app_handle, evento| {
        if matches!(evento, RunEvent::ExitRequested { .. } | RunEvent::Exit) {
            if let Ok(mut guardia) = hijo_para_salida.lock() {
                guardia.detener();
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{permitir_navegacion_webview, validar_binario_arrancar, validar_url_loopback_esme};

    #[test]
    fn acepta_solo_loopback_127_0_0_1_y_devuelve_puerto() {
        assert_eq!(
            validar_url_loopback_esme("http://127.0.0.1:3840/portal").unwrap(),
            (3840, "http://127.0.0.1:3840/portal".to_string())
        );
        assert_eq!(
            validar_url_loopback_esme("http://127.0.0.1:41234/").unwrap(),
            (41234, "http://127.0.0.1:41234/".to_string())
        );
    }

    #[test]
    fn rechaza_hosts_externos_y_esquemas_peligrosos() {
        for mala in [
            "https://evil.example/portal",
            "http://0.0.0.0:3840/portal",
            "http://localhost:3840/portal",
            "http://127.0.0.1@evil.example:3840/portal",
            "http://127.0.0.1.evil.example:3840/portal",
            "http://127.0.0.1:0/portal",
            "http://127.0.0.1:99999/portal",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "http://127.0.0.1:3840//evil.example/portal",
            "http://127.0.0.1:3840/../../etc/passwd",
        ] {
            assert!(validar_url_loopback_esme(mala).is_err(), "debía rechazar {mala}");
        }
    }

    #[test]
    fn on_navigation_bloquea_otro_puerto_y_origenes_externos() {
        assert!(permitir_navegacion_webview("http://127.0.0.1:41234/portal", 41234));
        assert!(permitir_navegacion_webview("http://127.0.0.1:41234/cabina", 41234));
        assert!(!permitir_navegacion_webview("http://127.0.0.1:3840/portal", 41234));
        assert!(!permitir_navegacion_webview("https://evil.example/", 41234));
    }

    #[test]
    fn valida_esme_arrancar_bin_fail_closed() {
        assert!(validar_binario_arrancar("esme-arrancar").is_ok());
        assert!(validar_binario_arrancar("/usr/local/bin/esme-arrancar.mjs").is_ok());
        for malo in [
            "",
            "/bin/sh",
            "../esme-arrancar",
            "esme-arrancar;id",
            "esme-arrancar\n",
        ] {
            assert!(validar_binario_arrancar(malo).is_err(), "debía rechazar {malo}");
        }
    }
}
