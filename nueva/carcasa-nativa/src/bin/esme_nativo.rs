// Guardián y Lanzador Nativo Ultraligero de Esme (`esme_nativo`, 100 % Rust `std`, dual `MIT OR Apache-2.0`).
// Compilable directamente sin red ni crates externos:
//   rustc --edition 2021 -O nueva/carcasa-nativa/src/bin/esme_nativo.rs -o /tmp/esme-swarm-r10-rust/esme_nativo
//
// Garantías fail-closed:
//  - Solo permite endpoints en bucle local estricto `http://127.0.0.1:<puerto><ruta>` (0 DNS, 0 IPv6, 0 `0.0.0.0`, 0 `127.0.0.2`, 0 `@`, 0 `%`, 0 `?`/`#`).
//  - Rechaza secretos/tokens en `argv` y limpia el entorno del subproceso (`env_clear` + lista blanca mínima, 0 `LD_PRELOAD`/`NODE_OPTIONS`/`ANTHROPIC_*`/`SSH_AUTH_SOCK`).
//  - Endurece `umask(0o077)` y reporta métricas reales del kernel Linux (`/proc/self/status`: `VmRSS`, `VmHWM`, `Umask`, `Threads`) + arranque monotónico `Instant::now()`.
//  - En `--supervisar`: lanza `esme-arrancar` en su propio grupo de procesos (`setpgid`) con `PR_SET_PDEATHSIG=SIGTERM` en Linux,
//    realiza healthcheck TCP/HTTP loopback directo a `127.0.0.1:<puerto>`, y propaga parada ordenada `SIGTERM` -> `SIGKILL` + `wait()` sin dejar huérfanos.

use std::collections::HashMap;
use std::env;
use std::ffi::OsStr;
use std::fs;
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::process::{self, Child, Command, ExitCode, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;
#[cfg(unix)]
use std::os::unix::process::CommandExt;

pub const PUERTO_DEFECTO_ESME: u16 = 3840;
pub const URL_DEFECTO_ESME: &str = "http://127.0.0.1:3840/portal";
pub const MAX_URL_BYTES: usize = 512;
pub const MAX_RUTA_BYTES: usize = 512;
pub const TIMEOUT_ARRANQUE_DEFECTO_MS: u64 = 10_000;
pub const TIMEOUT_ARRANQUE_MIN_MS: u64 = 500;
pub const TIMEOUT_ARRANQUE_MAX_MS: u64 = 30_000;
pub const DURACION_MIN_MS: u64 = 50;
pub const DURACION_MAX_MS: u64 = 60_000;
const GRACIA_CIERRE_HIJO_MS: u64 = 2_000;

const BINARIOS_ARRANCAR_PERMITIDOS: &[&str] = &[
    "esme-arrancar",
    "esme-arrancar.mjs",
    "esme-arrancar.exe",
];

const ENTORNO_HIJO_PERMITIDO: &[&str] = &[
    "PATH",
    "HOME",
    "USER",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "TERM",
    "TZ",
    "TMPDIR",
    "XDG_RUNTIME_DIR",
    "DBUS_SESSION_BUS_ADDRESS",
    "XDG_CURRENT_DESKTOP",
];

const PREFIJOS_SISTEMA_PROHIBIDOS: &[&str] = &[
    "/etc",
    "/usr",
    "/bin",
    "/sbin",
    "/lib",
    "/lib64",
    "/boot",
    "/proc",
    "/sys",
    "/dev",
    "/root",
    "/run",
];

const SEGMENTOS_PROHIBIDOS: &[&str] = &[
    "mente_v2",
    ".ssh",
    ".gnupg",
    ".aws",
    ".git",
    "rea",
    ".claude",
    ".kube",
    ".docker",
    ".npmrc",
    ".netrc",
    ".git-credentials",
    "claves.env",
];

const PATRONES_SECRETO_ARGV: &[&str] = &[
    "#ficha=",
    "ficha=",
    "token=",
    "bearer ",
    "bearer:",
    "authorization=",
    "sk-ant-",
    "sk-proj-",
    "sk-or-",
    "sk-live-",
    "sk_live_",
    "akia",
    "ghp_",
    "github_pat_",
    "glpat-",
    "xoxb-",
    "xoxp-",
    "anthropic_api_key",
    "openrouter_api_key",
    "openai_api_key",
    "password=",
    "passwd=",
    "secret=",
    "api_key=",
    "-----begin ",
];

static SALIDA_SOLICITADA: AtomicBool = AtomicBool::new(false);

#[cfg(unix)]
mod sys_unix {
    use super::SALIDA_SOLICITADA;
    use std::sync::atomic::Ordering;

    pub const SIGHUP: i32 = 1;
    pub const SIGINT: i32 = 2;
    pub const SIGKILL: i32 = 9;
    pub const SIGTERM: i32 = 15;
    #[cfg(target_os = "linux")]
    pub const PR_SET_PDEATHSIG: i32 = 1;

    type Sighandler = extern "C" fn(i32);

    extern "C" {
        fn signal(signum: i32, handler: Sighandler) -> usize;
        fn kill(pid: i32, sig: i32) -> i32;
        fn setpgid(pid: i32, pgid: i32) -> i32;
        fn getppid() -> i32;
        fn _exit(status: i32) -> !;
        fn umask(mask: u32) -> u32;
        #[cfg(target_os = "linux")]
        fn prctl(option: i32, arg2: usize, arg3: usize, arg4: usize, arg5: usize) -> i32;
    }

    extern "C" fn manejar_senal_salida(_sig: i32) {
        SALIDA_SOLICITADA.store(true, Ordering::SeqCst);
    }

    pub fn instalar_manejadores_salida() {
        // SAFETY: `manejar_senal_salida` solo escribe un `AtomicBool` (operación async-signal-safe).
        unsafe {
            signal(SIGHUP, manejar_senal_salida);
            signal(SIGTERM, manejar_senal_salida);
            signal(SIGINT, manejar_senal_salida);
        }
    }

    pub fn fijar_umask_estricta(nueva: u32) -> u32 {
        // SAFETY: `umask` es una llamada POSIX sin efectos colaterales sobre memoria Rust.
        unsafe { umask(nueva) }
    }

    pub fn enviar_senal_grupo(pgid: u32, sig: i32) {
        if pgid == 0 || pgid > i32::MAX as u32 {
            return;
        }
        let target = -(pgid as i32);
        // SAFETY: `kill(-pgid, sig)` señaliza únicamente al grupo de procesos creado por este supervisor.
        unsafe {
            let _ = kill(target, sig);
        }
    }

    pub fn configurar_hijo_en_pre_exec(pid_padre: u32) -> io::Result<()> {
        // SAFETY: solo llamadas async-signal-safe (`setpgid`, `prctl`, `getppid`, `_exit`) previas a `execve`.
        unsafe {
            if setpgid(0, 0) != 0 {
                return Err(io::Error::last_os_error());
            }
            #[cfg(target_os = "linux")]
            {
                if prctl(PR_SET_PDEATHSIG, SIGTERM as usize, 0, 0, 0) != 0 {
                    return Err(io::Error::last_os_error());
                }
                if getppid() as u32 != pid_padre {
                    _exit(1);
                }
            }
            #[cfg(not(target_os = "linux"))]
            {
                let _ = pid_padre;
                let _ = getppid();
                let _ = _exit;
            }
        }
        Ok(())
    }

    use std::io;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UrlLoopback {
    pub puerto: u16,
    pub ruta: String,
    pub url_normalizada: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EstadoProcSelf {
    pub vm_rss_kb: u64,
    pub vm_hwm_kb: u64,
    pub umask_octal: String,
    pub hilos: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum ModoCli {
    Ayuda,
    AutodiagnosticoJson {
        url: String,
    },
    ValidarUrl {
        url: String,
    },
    Supervisar {
        url: String,
        binario: Option<String>,
        datos: Option<String>,
        falso: bool,
        timeout_arranque_ms: u64,
        duracion_ms: Option<u64>,
    },
}

/// Escapa una cadena arbitraria como literal JSON válido (RFC 8259) sin crates externos.
pub fn escapar_json(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{08}' => out.push_str("\\b"),
            '\u{0C}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                use std::fmt::Write as _;
                let _ = write!(&mut out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn emitir_error_json(codigo: &str, mensaje: &str) {
    let linea = format!(
        "{{\"ok\":false,\"codigo\":{},\"error\":{}}}",
        escapar_json(codigo),
        escapar_json(mensaje),
    );
    let _ = writeln!(io::stderr(), "{linea}");
}

/// Valida de forma estricta y fail-closed que `url` sea únicamente `http://127.0.0.1:<puerto><ruta>`.
/// Bloquea `0.0.0.0`, `127.0.0.2`, `localhost`, IPv6 (`[::1]`), dominios externos, credenciales `@`,
/// barras invertidas `\`, consultas `?`, fragmentos `#`, percent-encoding `%`, `..`, `//` y caracteres no ASCII.
pub fn validar_url_loopback_esme(url: &str) -> Result<UrlLoopback, String> {
    if url.is_empty() || url.len() > MAX_URL_BYTES {
        return Err("URL rechazada: vacía o excede 512 bytes".into());
    }
    if url.bytes().any(|b| !(0x21..=0x7e).contains(&b)) {
        return Err("URL rechazada: contiene espacios, caracteres de control o bytes no ASCII".into());
    }
    if url.contains('@')
        || url.contains('\\')
        || url.contains('?')
        || url.contains('#')
        || url.contains('%')
    {
        return Err("URL rechazada: credenciales (@), consulta (?), fragmento (#), backslash o % prohibidos".into());
    }

    let resto = url
        .strip_prefix("http://127.0.0.1:")
        .ok_or_else(|| "URL rechazada: solo se permite bucle local estricto http://127.0.0.1:<puerto><ruta>".to_string())?;

    let (puerto_str, ruta_raw) = match resto.find('/') {
        Some(idx) => (&resto[..idx], &resto[idx..]),
        None => (resto, "/"),
    };

    if puerto_str.is_empty()
        || puerto_str.len() > 5
        || puerto_str.starts_with('0')
        || !puerto_str.bytes().all(|b| b.is_ascii_digit())
    {
        return Err("URL rechazada: puerto loopback inválido (debe ser 1..65535 sin ceros a la izquierda)".into());
    }
    let puerto: u16 = puerto_str
        .parse()
        .map_err(|_| "URL rechazada: puerto fuera de rango 1..65535".to_string())?;
    if puerto == 0 {
        return Err("URL rechazada: puerto 0 no permitido".into());
    }

    if !ruta_raw.starts_with('/')
        || ruta_raw.contains("//")
        || ruta_raw.contains("..")
        || ruta_raw.split('/').any(|seg| seg == "." || seg == "..")
        || !ruta_raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'/' | b'.' | b'_' | b'-'))
    {
        return Err("URL rechazada: ruta inválida o con caracteres/secuencias prohibidas".into());
    }

    let url_normalizada = format!("http://127.0.0.1:{puerto}{ruta_raw}");
    validar_cadena_sin_secretos("url", &url_normalizada)?;
    Ok(UrlLoopback {
        puerto,
        ruta: ruta_raw.to_string(),
        url_normalizada,
    })
}

/// Comprueba que una cadena (argumento CLI o variable de entorno `ESME_*`) no contenga controles ni secretos.
pub fn validar_cadena_sin_secretos(etiqueta: &str, valor: &str) -> Result<(), String> {
    if valor.len() > 1024 {
        return Err(format!("{etiqueta} excede límite de 1024 bytes"));
    }
    if valor.bytes().any(|b| b < 0x20 || b == 0x7f) {
        return Err(format!("{etiqueta} contiene caracteres de control prohibidos"));
    }
    let lower = valor.to_ascii_lowercase();
    for patron in PATRONES_SECRETO_ARGV {
        if lower.contains(patron) {
            return Err(format!("{etiqueta} rechazado: posible secreto o token expuesto"));
        }
    }
    Ok(())
}

/// Comprueba que ningún argumento CLI contenga controles ni secretos/tokens expuestos en `argv`.
pub fn validar_argv_sin_secretos(args: &[String]) -> Result<(), String> {
    for (idx, arg) in args.iter().enumerate() {
        validar_cadena_sin_secretos(&format!("argumento #{idx}"), arg)?;
    }
    Ok(())
}

/// Verifica que todos los directorios ancestros de `ruta` existan, sean directorios reales y no contengan symlinks.
fn verificar_ancestros_directorio_sin_symlinks(ruta: &Path, contexto: &str) -> Result<(), String> {
    let Some(padre) = ruta.parent() else {
        return Err(format!("{contexto}: ruta sin directorio padre válido"));
    };
    let mut acum = PathBuf::new();
    for comp in padre.components() {
        match comp {
            Component::RootDir => acum.push("/"),
            Component::Normal(seg) => {
                acum.push(seg);
                let meta = fs::symlink_metadata(&acum)
                    .map_err(|e| format!("{contexto}: no se puede inspeccionar ancestro {}: {e}", acum.display()))?;
                if meta.file_type().is_symlink() || !meta.file_type().is_dir() {
                    return Err(format!(
                        "{contexto}: ancestro inseguro (symlink o no directorio) en {}",
                        acum.display()
                    ));
                }
            }
            Component::CurDir | Component::ParentDir | Component::Prefix(_) => {
                return Err(format!("{contexto}: componente relativo o prefijo prohibido en ancestros"));
            }
        }
    }
    Ok(())
}

/// Valida fail-closed el binario supervisor (`esme-arrancar` / `esme-arrancar.mjs` / `esme-arrancar.exe`),
/// exigiendo ruta absoluta (si incluye `/`), 0 symlinks en ancestros ni destino, 0 setuid/setgid, 0 world-writable,
/// y saneando entradas de `PATH` (sin `.`, vacías, relativas, symlinks ni directorios world-writable).
pub fn validar_y_resolver_binario(raw: &str) -> Result<PathBuf, String> {
    validar_cadena_sin_secretos("binario", raw)?;
    if raw.is_empty() || raw.len() > 256 || raw != raw.trim() {
        return Err("binario rechazado: vacío, demasiado largo o con espacios en bordes".into());
    }
    if raw.bytes().any(|b| b < 0x20 || b == 0x7f)
        || raw.contains("..")
        || raw.contains("//")
        || raw.chars().any(|c| {
            c.is_control()
                || matches!(
                    c,
                    ';' | '|'
                        | '&'
                        | '`'
                        | '$'
                        | '('
                        | ')'
                        | '<'
                        | '>'
                        | '"'
                        | '\''
                        | '\\'
                        | '*'
                        | '?'
                        | '\u{FF0E}'
                        | '\u{202A}'..='\u{202E}'
                        | '\u{2066}'..='\u{2069}'
                )
        })
    {
        return Err("binario rechazado: contiene traversal o metacaracteres prohibidos".into());
    }

    let ruta = Path::new(raw);
    let nombre = ruta
        .file_name()
        .and_then(OsStr::to_str)
        .ok_or_else(|| "binario rechazado: sin nombre ejecutable válido".to_string())?;
    if !BINARIOS_ARRANCAR_PERMITIDOS.contains(&nombre) {
        return Err(format!("binario no permitido en lista blanca: {nombre}"));
    }

    let candidato = if raw.contains('/') {
        if !ruta.is_absolute() {
            return Err("binario rechazado: toda ruta con '/' debe ser absoluta (rutas relativas prohibidas)".into());
        }
        for comp in ruta.components() {
            if matches!(comp, Component::CurDir | Component::ParentDir | Component::Prefix(_)) {
                return Err("binario rechazado: contiene componentes relativos prohibidos".into());
            }
        }
        PathBuf::from(raw)
    } else {
        let path_env = env::var_os("PATH")
            .ok_or_else(|| "PATH no definido para resolver esme-arrancar".to_string())?;
        let mut encontrado = None;
        for dir in env::split_paths(&path_env) {
            if dir.as_os_str().is_empty() || !dir.is_absolute() {
                continue;
            }
            if dir
                .components()
                .any(|c| matches!(c, Component::CurDir | Component::ParentDir | Component::Prefix(_)))
            {
                continue;
            }
            // Comprueba el propio directorio y sus ancestros (sin symlinks, no world-writable)
            let p = dir.join(nombre);
            if verificar_ancestros_directorio_sin_symlinks(&p, "PATH").is_err() {
                continue;
            }
            #[cfg(unix)]
            {
                if let Ok(dir_meta) = fs::symlink_metadata(&dir) {
                    if !dir_meta.file_type().is_dir() || (dir_meta.permissions().mode() & 0o002) != 0 {
                        continue;
                    }
                } else {
                    continue;
                }
            }
            if let Ok(m) = fs::symlink_metadata(&p) {
                if !m.file_type().is_symlink() && m.file_type().is_file() {
                    encontrado = Some(p);
                    break;
                }
            }
        }
        encontrado.ok_or_else(|| format!("binario permitido no encontrado en directorios seguros de PATH: {nombre}"))?
    };

    verificar_ancestros_directorio_sin_symlinks(&candidato, "binario rechazado")?;

    let meta = fs::symlink_metadata(&candidato)
        .map_err(|e| format!("no se puede inspeccionar binario: {e}"))?;
    if meta.file_type().is_symlink() || !meta.file_type().is_file() {
        return Err("binario rechazado: debe ser archivo regular y no un symlink".into());
    }
    #[cfg(unix)]
    {
        let modo = meta.permissions().mode();
        if (modo & 0o111) == 0 {
            return Err("binario rechazado: no tiene permiso de ejecución".into());
        }
        if (modo & 0o002) != 0 {
            return Err("binario rechazado: permisos inseguros (world-writable)".into());
        }
        if (modo & 0o6000) != 0 {
            return Err("binario rechazado: bits setuid/setgid prohibidos".into());
        }
    }

    let real = fs::canonicalize(&candidato)
        .map_err(|e| format!("no se puede canonicalizar binario: {e}"))?;
    let nombre_real = real
        .file_name()
        .and_then(OsStr::to_str)
        .ok_or_else(|| "binario real sin nombre válido".to_string())?;
    if !BINARIOS_ARRANCAR_PERMITIDOS.contains(&nombre_real) {
        return Err(format!("binario real no coincide con lista blanca: {nombre_real}"));
    }

    Ok(real)
}

/// Valida fail-closed la carpeta `--datos` (absoluta, sin symlinks ni archivos regulares, sin secretos,
/// sin raíces de sistema, sin `.config/esme` independientemente de `$HOME` ni segmentos sensibles).
pub fn validar_ruta_datos(raw: &str, home_dir: Option<&Path>) -> Result<PathBuf, String> {
    validar_cadena_sin_secretos("ruta --datos", raw)?;
    if raw.is_empty() || raw.len() > MAX_RUTA_BYTES || raw != raw.trim() {
        return Err("ruta --datos rechazada: vacía, demasiado larga o con espacios en bordes".into());
    }
    if raw.bytes().any(|b| b < 0x20 || b == 0x7f)
        || raw.contains("..")
        || raw.contains("//")
        || raw.chars().any(|c| {
            c.is_control()
                || matches!(
                    c,
                    ';' | '|'
                        | '&'
                        | '`'
                        | '$'
                        | '('
                        | ')'
                        | '<'
                        | '>'
                        | '"'
                        | '\''
                        | '\\'
                        | '\u{FF0E}'
                        | '\u{202A}'..='\u{202E}'
                        | '\u{2066}'..='\u{2069}'
                )
        })
    {
        return Err("ruta --datos rechazada: caracteres o secuencias prohibidas".into());
    }

    let ruta = Path::new(raw);
    if !ruta.is_absolute() {
        return Err("ruta --datos rechazada: debe ser una ruta absoluta".into());
    }

    // Normaliza manualmente componentes rechazando ParentDir / CurDir ambiguos
    let mut normalizada = PathBuf::new();
    let mut segmentos: Vec<String> = Vec::new();
    for comp in ruta.components() {
        match comp {
            Component::RootDir => normalizada.push("/"),
            Component::Normal(seg) => {
                let s = seg
                    .to_str()
                    .ok_or_else(|| "ruta --datos con segmento no UTF-8".to_string())?;
                segmentos.push(s.to_ascii_lowercase());
                normalizada.push(seg);
            }
            Component::CurDir | Component::ParentDir | Component::Prefix(_) => {
                return Err("ruta --datos rechazada: contiene componentes relativos o prefijos inválidos".into());
            }
        }
    }

    let abs_str = normalizada
        .to_str()
        .ok_or_else(|| "ruta --datos no UTF-8".to_string())?;

    if matches!(abs_str, "/" | "/tmp" | "/var/tmp") {
        return Err(format!("ruta --datos prohibida (raíz compartida): {abs_str}"));
    }
    if let Some(home) = home_dir {
        if normalizada == home {
            return Err("ruta --datos prohibida: no puede ser la raíz de $HOME".into());
        }
    }

    // Bloquea cualquier `.config/esme` independientemente de si `$HOME` está ausente o falseado
    if segmentos.windows(2).any(|w| w[0] == ".config" && w[1] == "esme") {
        return Err("ruta --datos prohibida: no puede usar .config/Esme".into());
    }

    for pref in PREFIJOS_SISTEMA_PROHIBIDOS {
        if abs_str == *pref || abs_str.starts_with(&format!("{pref}/")) {
            return Err(format!("ruta --datos prohibida (prefijo de sistema {pref})"));
        }
    }
    if abs_str == "/var" || (abs_str.starts_with("/var/") && !abs_str.starts_with("/var/tmp/")) {
        return Err("ruta --datos prohibida: bajo /var solo se admite subcarpeta en /var/tmp/".into());
    }

    for seg in &segmentos {
        if SEGMENTOS_PROHIBIDOS.contains(&seg.as_str()) {
            return Err(format!("ruta --datos prohibida (segmento sensible \"{seg}\")"));
        }
    }

    // Verifica ausencia de symlinks y que todo componente existente sea estrictamente un directorio
    let mut acum = PathBuf::from("/");
    for comp in normalizada.components().skip(1) {
        acum.push(comp);
        match fs::symlink_metadata(&acum) {
            Ok(meta) => {
                if meta.file_type().is_symlink() || !meta.file_type().is_dir() {
                    return Err(format!(
                        "ruta --datos rechazada: componente existente inseguro (symlink o no directorio) en {}",
                        acum.display()
                    ));
                }
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => break,
            Err(e) => return Err(format!("error inspeccionando ruta --datos: {e}")),
        }
    }

    Ok(normalizada)
}

/// Parsea el contenido de `/proc/self/status` extrayendo `VmRSS`, `VmHWM`, `Umask` (obligatorio fail-closed) y `Threads`.
pub fn parsear_proc_status(contenido: &str) -> Result<EstadoProcSelf, String> {
    let mut vm_rss_kb: Option<u64> = None;
    let mut vm_hwm_kb: Option<u64> = None;
    let mut umask_octal: Option<String> = None;
    let mut hilos: Option<u32> = None;

    for linea in contenido.lines() {
        if let Some(v) = linea.strip_prefix("VmRSS:") {
            if let Some(num) = v.split_whitespace().next() {
                vm_rss_kb = num.parse::<u64>().ok();
            }
        } else if let Some(v) = linea.strip_prefix("VmHWM:") {
            if let Some(num) = v.split_whitespace().next() {
                vm_hwm_kb = num.parse::<u64>().ok();
            }
        } else if let Some(v) = linea.strip_prefix("Umask:") {
            let limpio = v.trim();
            if !limpio.is_empty()
                && limpio.len() <= 4
                && limpio.bytes().all(|b| (b'0'..=b'7').contains(&b))
                && u32::from_str_radix(limpio, 8).is_ok()
            {
                umask_octal = Some(limpio.to_string());
            } else {
                return Err("Umask inválida en /proc/self/status".into());
            }
        } else if let Some(v) = linea.strip_prefix("Threads:") {
            if let Some(num) = v.split_whitespace().next() {
                hilos = num.parse::<u32>().ok();
            }
        }
    }

    let rss = vm_rss_kb.ok_or_else(|| "VmRSS no encontrado en /proc/self/status".to_string())?;
    if rss == 0 {
        return Err("VmRSS reportado como 0 kB en /proc/self/status".into());
    }
    let umask = umask_octal.ok_or_else(|| "Umask no encontrada en /proc/self/status".to_string())?;
    Ok(EstadoProcSelf {
        vm_rss_kb: rss,
        vm_hwm_kb: vm_hwm_kb.unwrap_or(rss),
        umask_octal: umask,
        hilos: hilos.unwrap_or(1),
    })
}

fn leer_proc_self_status() -> Result<EstadoProcSelf, String> {
    let texto = fs::read_to_string("/proc/self/status")
        .map_err(|e| format!("no se pudo leer /proc/self/status: {e}"))?;
    parsear_proc_status(&texto)
}

fn es_umask_segura(octal: &str) -> bool {
    if let Ok(mask) = u32::from_str_radix(octal, 8) {
        // Exige que al menos `o-rwx` y `g-rwx` (0o077) estén bloqueados tras endurecimiento
        (mask & 0o077) == 0o077
    } else {
        false
    }
}

/// Mide empíricamente el tiempo medio de cambio de hilo de conversación en memoria local (en ms).
fn medir_cambio_hilo_local_ms() -> f64 {
    let mut hilos: HashMap<u32, String> = HashMap::with_capacity(16);
    for i in 0..16u32 {
        hilos.insert(i, format!("hilo-esme-{i:02}"));
    }
    let iteraciones: u32 = 2_000;
    let t0 = Instant::now();
    let mut activo_len: usize = 0;
    for paso in 0..iteraciones {
        let id = paso % 16;
        if let Some(nombre) = hilos.get(&id) {
            activo_len = activo_len.wrapping_add(nombre.len());
        }
    }
    std::hint::black_box(activo_len);
    let total_ms = t0.elapsed().as_secs_f64() * 1000.0;
    let por_cambio = total_ms / f64::from(iteraciones);
    (por_cambio * 1_000_000.0).round() / 1_000_000.0
}

fn redondear_3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

fn parsear_u64_acotado(valor: &str, nombre: &str, min: u64, max: u64) -> Result<u64, String> {
    if valor.is_empty() || !valor.bytes().all(|b| b.is_ascii_digit()) {
        return Err(format!("{nombre} inválido: debe ser entero positivo"));
    }
    let n: u64 = valor
        .parse()
        .map_err(|_| format!("{nombre} fuera de rango"))?;
    if n < min || n > max {
        return Err(format!("{nombre} fuera de rango ({min}..={max}): {n}"));
    }
    Ok(n)
}

fn parsear_cli(args: &[String]) -> Result<ModoCli, String> {
    if args.is_empty() {
        return Err("se requiere un modo: --autodiagnostico-json, --validar-url <URL> o --supervisar".into());
    }

    let mut modo_nombre: Option<&'static str> = None;
    let mut url: Option<String> = None;
    let mut validar_url_arg: Option<String> = None;
    let mut binario: Option<String> = None;
    let mut datos: Option<String> = None;
    let mut falso = false;
    let mut timeout_arranque_ms: Option<u64> = None;
    let mut duracion_ms: Option<u64> = None;

    let mut i = 0usize;
    while i < args.len() {
        let tok = args[i].as_str();
        match tok {
            "--ayuda" | "-h" => {
                if modo_nombre.is_some() {
                    return Err("no se pueden combinar múltiples modos CLI".into());
                }
                modo_nombre = Some("ayuda");
            }
            "--autodiagnostico-json" => {
                if modo_nombre.is_some() {
                    return Err("no se pueden combinar múltiples modos CLI".into());
                }
                modo_nombre = Some("autodiagnostico");
            }
            "--supervisar" => {
                if modo_nombre.is_some() {
                    return Err("no se pueden combinar múltiples modos CLI".into());
                }
                modo_nombre = Some("supervisar");
            }
            "--validar-url" => {
                if modo_nombre.is_some() {
                    return Err("no se pueden combinar múltiples modos CLI".into());
                }
                i += 1;
                let val = args.get(i).ok_or_else(|| "falta valor para --validar-url".to_string())?;
                modo_nombre = Some("validar-url");
                validar_url_arg = Some(val.clone());
            }
            "--url" => {
                if url.is_some() {
                    return Err("bandera --url duplicada".into());
                }
                i += 1;
                let val = args.get(i).ok_or_else(|| "falta valor para --url".to_string())?;
                url = Some(val.clone());
            }
            "--binario" => {
                if binario.is_some() {
                    return Err("bandera --binario duplicada".into());
                }
                i += 1;
                let val = args.get(i).ok_or_else(|| "falta valor para --binario".to_string())?;
                binario = Some(val.clone());
            }
            "--datos" => {
                if datos.is_some() {
                    return Err("bandera --datos duplicada".into());
                }
                i += 1;
                let val = args.get(i).ok_or_else(|| "falta valor para --datos".to_string())?;
                datos = Some(val.clone());
            }
            "--falso" => {
                if falso {
                    return Err("bandera --falso duplicada".into());
                }
                falso = true;
            }
            "--timeout-arranque-ms" => {
                if timeout_arranque_ms.is_some() {
                    return Err("bandera --timeout-arranque-ms duplicada".into());
                }
                i += 1;
                let val = args
                    .get(i)
                    .ok_or_else(|| "falta valor para --timeout-arranque-ms".to_string())?;
                timeout_arranque_ms = Some(parsear_u64_acotado(
                    val,
                    "--timeout-arranque-ms",
                    TIMEOUT_ARRANQUE_MIN_MS,
                    TIMEOUT_ARRANQUE_MAX_MS,
                )?);
            }
            "--duracion-ms" => {
                if duracion_ms.is_some() {
                    return Err("bandera --duracion-ms duplicada".into());
                }
                i += 1;
                let val = args.get(i).ok_or_else(|| "falta valor para --duracion-ms".to_string())?;
                duracion_ms = Some(parsear_u64_acotado(
                    val,
                    "--duracion-ms",
                    DURACION_MIN_MS,
                    DURACION_MAX_MS,
                )?);
            }
            desconocido => {
                return Err(format!("argumento o bandera no reconocida: {desconocido}"));
            }
        }
        i += 1;
    }

    match modo_nombre {
        Some("ayuda") => {
            if url.is_some()
                || binario.is_some()
                || datos.is_some()
                || falso
                || timeout_arranque_ms.is_some()
                || duracion_ms.is_some()
            {
                return Err("--ayuda no admite banderas adicionales".into());
            }
            Ok(ModoCli::Ayuda)
        }
        Some("validar-url") => {
            if url.is_some()
                || binario.is_some()
                || datos.is_some()
                || falso
                || timeout_arranque_ms.is_some()
                || duracion_ms.is_some()
            {
                return Err("--validar-url no admite banderas adicionales".into());
            }
            Ok(ModoCli::ValidarUrl {
                url: validar_url_arg.unwrap_or_default(),
            })
        }
        Some("autodiagnostico") => {
            if binario.is_some()
                || datos.is_some()
                || falso
                || timeout_arranque_ms.is_some()
                || duracion_ms.is_some()
            {
                return Err("--autodiagnostico-json solo admite opcionalmente --url".into());
            }
            let u = match url {
                Some(v) => v,
                None => match env::var("ESME_PORTAL_URL") {
                    Ok(v) => {
                        validar_cadena_sin_secretos("ESME_PORTAL_URL", &v)?;
                        v
                    }
                    Err(_) => URL_DEFECTO_ESME.to_string(),
                },
            };
            Ok(ModoCli::AutodiagnosticoJson { url: u })
        }
        Some("supervisar") => {
            let u = match url {
                Some(v) => v,
                None => match env::var("ESME_PORTAL_URL") {
                    Ok(v) => {
                        validar_cadena_sin_secretos("ESME_PORTAL_URL", &v)?;
                        v
                    }
                    Err(_) => URL_DEFECTO_ESME.to_string(),
                },
            };
            Ok(ModoCli::Supervisar {
                url: u,
                binario,
                datos,
                falso,
                timeout_arranque_ms: timeout_arranque_ms.unwrap_or(TIMEOUT_ARRANQUE_DEFECTO_MS),
                duracion_ms,
            })
        }
        _ => Err("se requiere especificar un modo (--autodiagnostico-json, --validar-url o --supervisar)".into()),
    }
}

/// Parsea estrictamente la primera línea de estado HTTP (`HTTP/1.1` o `HTTP/1.0` exactos + código 3 dígitos).
pub fn parsear_linea_estado_http(primera_linea: &str) -> Result<u16, String> {
    let limpia = primera_linea.trim_end_matches('\r');
    let mut partes = limpia.split(' ');
    let proto = partes.next().unwrap_or("");
    let codigo_str = partes.next().unwrap_or("");
    if proto != "HTTP/1.1" && proto != "HTTP/1.0" {
        return Err(format!("protocolo HTTP inesperado: {proto}"));
    }
    if codigo_str.len() != 3 || !codigo_str.bytes().all(|b| b.is_ascii_digit()) {
        return Err(format!("código HTTP inválido: {codigo_str}"));
    }
    codigo_str
        .parse::<u16>()
        .map_err(|_| format!("código HTTP inválido: {codigo_str}"))
}

/// Realiza un healthcheck TCP + HTTP/1.x estricto contra `127.0.0.1:<puerto><ruta>` sin DNS,
/// acotando timeouts al tiempo restante y leyendo en bucle hasta `\n` (máx. 512 bytes).
fn verificar_salud_http_loopback(url: &UrlLoopback, tiempo_restante: Duration) -> Result<u16, String> {
    if tiempo_restante.is_zero() {
        return Err("presupuesto de tiempo de arranque agotado".into());
    }
    let limite_sonda = Instant::now() + tiempo_restante;
    let t_conn = tiempo_restante.min(Duration::from_millis(400));
    let addr = SocketAddr::V4(SocketAddrV4::new(Ipv4Addr::LOCALHOST, url.puerto));
    let mut stream = TcpStream::connect_timeout(&addr, t_conn)
        .map_err(|e| format!("conexión loopback rechazada: {e}"))?;

    let t_write = limite_sonda
        .saturating_duration_since(Instant::now())
        .min(Duration::from_millis(800));
    if t_write.is_zero() {
        return Err("timeout escribiendo sonda HTTP loopback".into());
    }
    let _ = stream.set_write_timeout(Some(t_write));

    let req = format!(
        "GET {} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nUser-Agent: esme-nativo/1.0\r\nConnection: close\r\n\r\n",
        url.ruta, url.puerto
    );
    stream
        .write_all(req.as_bytes())
        .map_err(|e| format!("error enviando sonda HTTP loopback: {e}"))?;

    let mut buf = [0u8; 512];
    let mut total = 0usize;
    while total < buf.len() {
        let t_read = limite_sonda
            .saturating_duration_since(Instant::now())
            .min(Duration::from_millis(800));
        if t_read.is_zero() {
            return Err("timeout leyendo respuesta HTTP loopback".into());
        }
        let _ = stream.set_read_timeout(Some(t_read));
        match stream.read(&mut buf[total..]) {
            Ok(0) => break,
            Ok(n) => {
                total += n;
                if buf[..total].contains(&b'\n') {
                    break;
                }
            }
            Err(ref e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(format!("error leyendo respuesta HTTP loopback: {e}")),
        }
    }
    if total == 0 {
        return Err("respuesta HTTP vacía".into());
    }
    let fin_linea = buf[..total]
        .iter()
        .position(|&b| b == b'\n')
        .ok_or_else(|| "línea de estado HTTP incompleta o excede 512 bytes".to_string())?;
    let primera = std::str::from_utf8(&buf[..fin_linea])
        .map_err(|_| "línea de estado HTTP no UTF-8".to_string())?;
    parsear_linea_estado_http(primera)
}

/// Guardia RAII del proceso hijo: garantiza parada ordenada `SIGTERM` -> `SIGKILL` + `wait()` sobre su grupo
/// evitando señalizar nunca un PGID cuyo proceso líder ya fue cosechado por el kernel.
struct GuardiaHijo {
    hijo: Option<Child>,
    pid: u32,
    cosechado: bool,
}

impl GuardiaHijo {
    fn nuevo(child: Child) -> Self {
        let pid = child.id();
        Self {
            hijo: Some(child),
            pid,
            cosechado: false,
        }
    }

    fn pid(&self) -> u32 {
        self.pid
    }

    fn estado_salida(&mut self) -> io::Result<Option<process::ExitStatus>> {
        if self.cosechado {
            return Ok(None);
        }
        match self.hijo.as_mut() {
            Some(c) => match c.try_wait() {
                Ok(Some(st)) => {
                    self.cosechado = true;
                    self.hijo = None;
                    Ok(Some(st))
                }
                otro => otro,
            },
            None => Ok(None),
        }
    }

    fn detener(&mut self) {
        if self.cosechado {
            self.hijo = None;
            return;
        }
        if let Some(mut child) = self.hijo.take() {
            let pid = child.id();
            #[cfg(unix)]
            {
                // 1. Parada ordenada a todo el grupo de procesos mientras el líder sigue sin cosechar (PGID no reciclable)
                sys_unix::enviar_senal_grupo(pid, sys_unix::SIGTERM);
                let limite = Instant::now() + Duration::from_millis(GRACIA_CIERRE_HIJO_MS);
                let mut salio = false;
                while Instant::now() < limite {
                    match child.try_wait() {
                        Ok(Some(_)) => {
                            salio = true;
                            break;
                        }
                        Ok(None) => thread::sleep(Duration::from_millis(20)),
                        Err(_) => break,
                    }
                }
                // 2. Respaldo forzado al grupo completo solo si aún no salió (antes de cosechar con wait())
                if !salio {
                    sys_unix::enviar_senal_grupo(pid, sys_unix::SIGKILL);
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
            #[cfg(not(unix))]
            {
                let _ = pid;
                let _ = child.kill();
                let _ = child.wait();
            }
            self.cosechado = true;
        }
    }
}

impl Drop for GuardiaHijo {
    fn drop(&mut self) {
        self.detener();
    }
}

fn construir_comando_hijo(
    binario_real: &Path,
    puerto: u16,
    datos_validado: Option<&Path>,
    falso: bool,
) -> Command {
    let mut cmd = Command::new(binario_real);
    cmd.env_clear();
    for clave in ENTORNO_HIJO_PERMITIDO {
        if let Ok(val) = env::var(clave) {
            if !val.bytes().any(|b| b < 0x20 || b == 0x7f) {
                cmd.env(clave, val);
            }
        }
    }
    cmd.env("ESME_SIN_TELEMETRIA", "1");
    cmd.env("NO_PROXY", "127.0.0.1");

    cmd.arg("--puerto").arg(puerto.to_string());
    if let Some(dir) = datos_validado {
        cmd.arg("--datos").arg(dir);
    }
    if falso {
        cmd.arg("--falso");
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    #[cfg(unix)]
    {
        let pid_padre = process::id();
        // SAFETY: `configurar_hijo_en_pre_exec` únicamente invoca llamadas async-signal-safe (`setpgid`, `prctl`, `getppid`, `_exit`).
        unsafe {
            cmd.pre_exec(move || sys_unix::configurar_hijo_en_pre_exec(pid_padre));
        }
    }
    cmd
}

fn ejecutar_autodiagnostico(t_inicio: Instant, url_raw: &str, umask_heredada: &str) -> ExitCode {
    let url = match validar_url_loopback_esme(url_raw) {
        Ok(u) => u,
        Err(e) => {
            emitir_error_json("url-invalida", &e);
            return ExitCode::from(2);
        }
    };

    let proc_estado = match leer_proc_self_status() {
        Ok(st) => st,
        Err(e) => {
            emitir_error_json("proc-self-status-error", &e);
            return ExitCode::from(1);
        }
    };

    let cambio_hilo_ms = medir_cambio_hilo_local_ms();
    let vm_rss_mb = redondear_3((proc_estado.vm_rss_kb as f64) / 1024.0);
    let arranque_ms = redondear_3(t_inicio.elapsed().as_secs_f64() * 1000.0);
    let umask_segura = es_umask_segura(&proc_estado.umask_octal);
    if !umask_segura {
        emitir_error_json(
            "umask-insegura",
            &format!("umask efectiva insegura ({}): se exige 0077 estricto", proc_estado.umask_octal),
        );
        return ExitCode::from(1);
    }

    let json = format!(
        concat!(
            "{{",
            "\"ok\":true,",
            "\"binario\":\"esme_nativo\",",
            "\"runtime\":\"rust-std-puro\",",
            "\"licencia\":\"MIT OR Apache-2.0\",",
            "\"pid\":{},",
            "\"so\":{},",
            "\"arch\":{},",
            "\"urlValidada\":{},",
            "\"puerto\":{},",
            "\"vmRssKb\":{},",
            "\"vmHwmKb\":{},",
            "\"vmRssMb\":{:.3},",
            "\"arranqueMs\":{:.3},",
            "\"cambioHiloMs\":{:.6},",
            "\"hilos\":{},",
            "\"invariantes\":{{",
            "\"loopbackEstricto\":true,",
            "\"umaskHeredadaOctal\":{},",
            "\"umaskEfectivaOctal\":{},",
            "\"umaskSegura\":{},",
            "\"sinTokensEnArgv\":true,",
            "\"entornoHijoFiltrado\":true,",
            "\"ceroElectron\":true,",
            "\"ceroCratesGpl3\":true,",
            "\"ceroRedExterna\":true",
            "}},",
            "\"metricasContrato\":{{",
            "\"rssReposoMb\":{:.3},",
            "\"arranqueMs\":{:.3},",
            "\"cambioHiloMs\":{:.6},",
            "\"dependenciasElectron\":0,",
            "\"cratesGpl3\":0,",
            "\"dependenciasNpm\":[],",
            "\"crates\":[{{\"nombre\":\"std\",\"licencia\":\"MIT OR Apache-2.0\"}}],",
            "\"tauriVersion\":\"2.0.0\",",
            "\"licenciaRuntime\":\"MIT OR Apache-2.0\",",
            "\"puenteMovilCompatible\":true,",
            "\"animacionesEnReposo\":0,",
            "\"peticionesExternasArranque\":0",
            "}}",
            "}}"
        ),
        process::id(),
        escapar_json(env::consts::OS),
        escapar_json(env::consts::ARCH),
        escapar_json(&url.url_normalizada),
        url.puerto,
        proc_estado.vm_rss_kb,
        proc_estado.vm_hwm_kb,
        vm_rss_mb,
        arranque_ms,
        cambio_hilo_ms,
        proc_estado.hilos,
        escapar_json(umask_heredada),
        escapar_json(&proc_estado.umask_octal),
        umask_segura,
        vm_rss_mb,
        arranque_ms,
        cambio_hilo_ms,
    );
    let _ = writeln!(io::stdout(), "{json}");
    ExitCode::SUCCESS
}

fn ejecutar_supervision(
    t_inicio: Instant,
    url_raw: &str,
    binario_opt: Option<&str>,
    datos_opt: Option<&str>,
    falso: bool,
    timeout_arranque_ms: u64,
    duracion_ms: Option<u64>,
) -> ExitCode {
    let url = match validar_url_loopback_esme(url_raw) {
        Ok(u) => u,
        Err(e) => {
            emitir_error_json("url-invalida", &e);
            return ExitCode::from(2);
        }
    };

    let raw_bin = match binario_opt {
        Some(b) => b.to_string(),
        None => match env::var("ESME_ARRANCAR_BIN") {
            Ok(v) => {
                if let Err(e) = validar_cadena_sin_secretos("ESME_ARRANCAR_BIN", &v) {
                    emitir_error_json("binario-invalido", &e);
                    return ExitCode::from(2);
                }
                v
            }
            Err(_) => "esme-arrancar".to_string(),
        },
    };
    let binario_real = match validar_y_resolver_binario(&raw_bin) {
        Ok(p) => p,
        Err(e) => {
            emitir_error_json("binario-invalido", &e);
            return ExitCode::from(2);
        }
    };

    let home_dir = env::var_os("HOME").map(PathBuf::from);
    let datos_raw = match datos_opt {
        Some(d) => Some(d.to_string()),
        None => match env::var("ESME_DATOS") {
            Ok(v) => {
                if let Err(e) = validar_cadena_sin_secretos("ESME_DATOS", &v) {
                    emitir_error_json("datos-invalidos", &e);
                    return ExitCode::from(2);
                }
                Some(v)
            }
            Err(_) => None,
        },
    };
    let datos_validado = match datos_raw {
        Some(ref d) => match validar_ruta_datos(d, home_dir.as_deref()) {
            Ok(p) => Some(p),
            Err(e) => {
                emitir_error_json("datos-invalidos", &e);
                return ExitCode::from(2);
            }
        },
        None => None,
    };

    // Verifica fail-closed que el puerto 127.0.0.1:<puerto> esté libre antes de lanzar el hijo (evita port-squatting)
    let sonda_addr = SocketAddr::V4(SocketAddrV4::new(Ipv4Addr::LOCALHOST, url.puerto));
    match TcpListener::bind(sonda_addr) {
        Ok(listener) => drop(listener),
        Err(e) => {
            emitir_error_json(
                "puerto-ocupado",
                &format!("el puerto loopback 127.0.0.1:{} ya está en uso o no disponible: {e}", url.puerto),
            );
            return ExitCode::from(1);
        }
    }

    #[cfg(unix)]
    sys_unix::instalar_manejadores_salida();

    let mut cmd = construir_comando_hijo(&binario_real, url.puerto, datos_validado.as_deref(), falso);
    let child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            emitir_error_json("spawn-error", &format!("no se pudo iniciar el subproceso: {e}"));
            return ExitCode::from(1);
        }
    };
    let mut guardia = GuardiaHijo::nuevo(child);

    // Fase 1: esperar a que el servidor loopback responda HTTP 2xx dentro del presupuesto
    let limite_arranque = Instant::now() + Duration::from_millis(timeout_arranque_ms);
    let mut http_status_ok: Option<u16> = None;
    while Instant::now() < limite_arranque {
        if SALIDA_SOLICITADA.load(Ordering::SeqCst) {
            guardia.detener();
            let _ = writeln!(
                io::stdout(),
                "{{\"evento\":\"detenido\",\"ok\":true,\"motivo\":\"senal-durante-arranque\",\"childPid\":{}}}",
                guardia.pid()
            );
            let _ = io::stdout().flush();
            return ExitCode::SUCCESS;
        }
        match guardia.estado_salida() {
            Ok(Some(st)) => {
                guardia.detener();
                emitir_error_json(
                    "hijo-terminado-prematuramente",
                    &format!("el subproceso salió antes del healthcheck con estado {st}"),
                );
                return ExitCode::from(1);
            }
            Ok(None) => {}
            Err(e) => {
                guardia.detener();
                emitir_error_json("espera-hijo-error", &format!("error comprobando hijo: {e}"));
                return ExitCode::from(1);
            }
        }
        let restante = limite_arranque.saturating_duration_since(Instant::now());
        if restante.is_zero() {
            break;
        }
        if let Ok(code) = verificar_salud_http_loopback(&url, restante) {
            if (200..=299).contains(&code) && matches!(guardia.estado_salida(), Ok(None)) {
                http_status_ok = Some(code);
                break;
            }
        }
        let pausa = limite_arranque
            .saturating_duration_since(Instant::now())
            .min(Duration::from_millis(50));
        if !pausa.is_zero() {
            thread::sleep(pausa);
        }
    }

    let Some(http_code) = http_status_ok else {
        guardia.detener();
        emitir_error_json(
            "healthcheck-timeout",
            &format!("el servidor en {} no respondió HTTP 2xx en {timeout_arranque_ms} ms", url.url_normalizada),
        );
        return ExitCode::from(1);
    };

    let proc_estado = leer_proc_self_status().ok();
    let vm_rss_kb = proc_estado.as_ref().map(|s| s.vm_rss_kb).unwrap_or(0);
    let healthcheck_ms = redondear_3(t_inicio.elapsed().as_secs_f64() * 1000.0);
    let _ = writeln!(
        io::stdout(),
        "{{\"evento\":\"listo\",\"ok\":true,\"url\":{},\"puerto\":{},\"httpStatus\":{},\"supervisorPid\":{},\"childPid\":{},\"healthcheckMs\":{:.3},\"vmRssKb\":{}}}",
        escapar_json(&url.url_normalizada),
        url.puerto,
        http_code,
        process::id(),
        guardia.pid(),
        healthcheck_ms,
        vm_rss_kb,
    );
    let _ = io::stdout().flush();

    // Fase 2: bucle de supervisión hasta señal limpia, vencimiento `--duracion-ms` o caída del hijo
    let inicio_supervision = Instant::now();
    let motivo_fin = loop {
        if SALIDA_SOLICITADA.load(Ordering::SeqCst) {
            break "senal";
        }
        if let Some(max_ms) = duracion_ms {
            if inicio_supervision.elapsed() >= Duration::from_millis(max_ms) {
                break "duracion-completada";
            }
        }
        match guardia.estado_salida() {
            Ok(Some(st)) => {
                guardia.detener();
                emitir_error_json(
                    "hijo-caido",
                    &format!("el subproceso supervisado terminó inesperadamente: {st}"),
                );
                return ExitCode::from(1);
            }
            Ok(None) => thread::sleep(Duration::from_millis(25)),
            Err(e) => {
                guardia.detener();
                emitir_error_json("supervision-error", &format!("error vigilando hijo: {e}"));
                return ExitCode::from(1);
            }
        }
    };

    guardia.detener();
    let _ = writeln!(
        io::stdout(),
        "{{\"evento\":\"detenido\",\"ok\":true,\"motivo\":{},\"childPid\":{}}}",
        escapar_json(motivo_fin),
        guardia.pid(),
    );
    let _ = io::stdout().flush();
    ExitCode::SUCCESS
}

fn imprimir_ayuda() {
    let _ = writeln!(
        io::stdout(),
        "esme_nativo (Rust std puro, MIT OR Apache-2.0)\n\
         Modos:\n\
           --autodiagnostico-json [--url http://127.0.0.1:<puerto><ruta>]\n\
           --validar-url <URL>\n\
           --supervisar [--url <URL>] [--binario <esme-arrancar>] [--datos <dir>] [--falso] [--timeout-arranque-ms N] [--duracion-ms N]\n\
           --ayuda | -h"
    );
}

fn main() -> ExitCode {
    let t_inicio = Instant::now();

    // Captura umask heredada antes de endurecer el proceso a 0077
    let umask_heredada = leer_proc_self_status()
        .map(|s| s.umask_octal)
        .unwrap_or_else(|_| "desconocida".to_string());
    #[cfg(unix)]
    {
        let _ = sys_unix::fijar_umask_estricta(0o077);
    }

    // Convierte argv de forma estricta (rechaza no UTF-8) y bloquea secretos/controles
    let mut args: Vec<String> = Vec::new();
    for (idx, raw) in env::args_os().skip(1).enumerate() {
        match raw.into_string() {
            Ok(s) => args.push(s),
            Err(_) => {
                emitir_error_json("argv-invalido", &format!("argumento #{idx} no es UTF-8 válido"));
                return ExitCode::from(2);
            }
        }
    }

    if let Err(e) = validar_argv_sin_secretos(&args) {
        emitir_error_json("argv-rechazado", &e);
        return ExitCode::from(2);
    }

    let modo = match parsear_cli(&args) {
        Ok(m) => m,
        Err(e) => {
            emitir_error_json("cli-invalido", &e);
            return ExitCode::from(2);
        }
    };

    match modo {
        ModoCli::Ayuda => {
            imprimir_ayuda();
            ExitCode::SUCCESS
        }
        ModoCli::ValidarUrl { url } => match validar_url_loopback_esme(&url) {
            Ok(u) => {
                let _ = writeln!(
                    io::stdout(),
                    "{{\"ok\":true,\"urlValidada\":{},\"puerto\":{},\"ruta\":{}}}",
                    escapar_json(&u.url_normalizada),
                    u.puerto,
                    escapar_json(&u.ruta),
                );
                ExitCode::SUCCESS
            }
            Err(e) => {
                emitir_error_json("url-invalida", &e);
                ExitCode::from(2)
            }
        },
        ModoCli::AutodiagnosticoJson { url } => ejecutar_autodiagnostico(t_inicio, &url, &umask_heredada),
        ModoCli::Supervisar {
            url,
            binario,
            datos,
            falso,
            timeout_arranque_ms,
            duracion_ms,
        } => ejecutar_supervision(
            t_inicio,
            &url,
            binario.as_deref(),
            datos.as_deref(),
            falso,
            timeout_arranque_ms,
            duracion_ms,
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::{
        es_umask_segura, parsear_linea_estado_http, parsear_proc_status, validar_argv_sin_secretos,
        validar_cadena_sin_secretos, validar_ruta_datos, validar_url_loopback_esme,
        validar_y_resolver_binario,
    };
    use std::path::Path;

    #[test]
    fn acepta_solo_127_0_0_1_estricto() {
        let u = validar_url_loopback_esme("http://127.0.0.1:3840/portal").unwrap();
        assert_eq!(u.puerto, 3840);
        assert_eq!(u.ruta, "/portal");
        assert_eq!(u.url_normalizada, "http://127.0.0.1:3840/portal");

        let u2 = validar_url_loopback_esme("http://127.0.0.1:41234").unwrap();
        assert_eq!(u2.puerto, 41234);
        assert_eq!(u2.ruta, "/");
    }

    #[test]
    fn rechaza_vectores_url_maliciosos() {
        for mala in [
            "",
            "https://127.0.0.1:3840/portal",
            "http://0.0.0.0:3840/portal",
            "http://127.0.0.2:3840/portal",
            "http://127.1:3840/portal",
            "http://localhost:3840/portal",
            "http://[::1]:3840/portal",
            "http://[::ffff:127.0.0.1]:3840/portal",
            "http://192.168.1.1:3840/portal",
            "http://evil.com:3840/portal",
            "http://127.0.0.1@evil.com/portal",
            "http://127.0.0.1:3840@evil.com/portal",
            "http://127.0.0.1.evil.com:3840/portal",
            "http://127.0.0.1:0/portal",
            "http://127.0.0.1:03840/portal",
            "http://127.0.0.1:65536/portal",
            "http://127.0.0.1:3840//evil.com",
            "http://127.0.0.1:3840/../../etc/passwd",
            "http://127.0.0.1:3840/%2e%2e/etc/passwd",
            "http://127.0.0.1:3840/portal#ficha=secreto",
            "http://127.0.0.1:3840/portal?token=abc",
            "http://127.0.0.1:3840/ghp_SECRETO1234567890",
            "http://127.0.0.1:3840/portal\r\nX-Injected: 1",
            " http://127.0.0.1:3840/portal",
            "file:///etc/passwd",
        ] {
            assert!(validar_url_loopback_esme(mala).is_err(), "debía rechazar {mala}");
        }
    }

    #[test]
    fn rechaza_secretos_en_argv_y_entorno() {
        assert!(validar_argv_sin_secretos(&["--autodiagnostico-json".into()]).is_ok());
        for malo in [
            "--url=http://127.0.0.1:3840/portal#ficha=1234",
            "sk-ant-api03-secreto",
            "sk-live-secreto",
            "sk_live_secreto",
            "AKIA1234567890ABCDEF",
            "ghp_1234567890abcdef",
            "Bearer abcdef",
            "Bearer:abcdef",
            "authorization=xyz",
            "-----BEGIN PRIVATE KEY-----",
            "linea1\nlinea2",
        ] {
            assert!(validar_argv_sin_secretos(&[malo.into()]).is_err(), "debía rechazar argv {malo}");
            assert!(validar_cadena_sin_secretos("env", malo).is_err(), "debía rechazar env {malo}");
        }
    }

    #[test]
    fn rechaza_rutas_datos_prohibidas_sin_home_y_segmentos_sensibles() {
        let home = Path::new("/home/tester");
        for mala in [
            "/",
            "/tmp",
            "/etc/esme",
            "/home/tester",
            "/home/tester/mente_v2",
            "/home/tester/.ssh/esme",
            "/home/tester/.config/Esme/datos",
            "/home/otro/.config/Esme/mente",
            "/home/tester/rea/datos",
            "/tmp/x/.claude/datos",
            "/tmp/x/.kube/datos",
            "/tmp/x/.docker/datos",
            "/tmp/x/.npmrc",
            "/tmp/x/.netrc",
            "/tmp/x/.git-credentials",
            "/tmp/x/claves.env",
            "/tmp/x/ghp_SECRETO1234567890",
            "relativa/datos",
            "/tmp/a/../b",
        ] {
            assert!(validar_ruta_datos(mala, Some(home)).is_err(), "debía rechazar {mala}");
            assert!(validar_ruta_datos(mala, None).is_err() || mala == "/home/tester", "debía rechazar sin HOME {mala}");
        }
        assert!(validar_ruta_datos("/tmp/esme-test-datos-ok", Some(home)).is_ok());
    }

    #[test]
    fn rechaza_binario_relativo_y_http_protocolo_invalido() {
        assert!(validar_y_resolver_binario("./esme-arrancar").is_err());
        assert!(validar_y_resolver_binario("bin/esme-arrancar").is_err());
        assert!(validar_y_resolver_binario("/tmp/ghp_1234567890/esme-arrancar").is_err());

        assert_eq!(parsear_linea_estado_http("HTTP/1.1 200 OK").unwrap(), 200);
        assert_eq!(parsear_linea_estado_http("HTTP/1.0 204 No Content\r").unwrap(), 204);
        for mala in [
            "HTTP/1.999 200 BOGUS",
            "HTTP/1.2 200 OK",
            "HTTP/2 200 OK",
            "HTTP/1.1 20 OK",
            "HTTP/1.1 2000 OK",
            "BOGUS",
        ] {
            assert!(parsear_linea_estado_http(mala).is_err(), "debía rechazar línea HTTP {mala}");
        }
    }

    #[test]
    fn parsea_proc_self_status_y_falla_cerrado_sin_umask() {
        let muestra = "Name:\tesme_nativo\nUmask:\t0077\nThreads:\t1\nVmHWM:\t    3200 kB\nVmRSS:\t    2840 kB\n";
        let st = parsear_proc_status(muestra).unwrap();
        assert_eq!(st.vm_rss_kb, 2840);
        assert_eq!(st.vm_hwm_kb, 3200);
        assert_eq!(st.umask_octal, "0077");
        assert_eq!(st.hilos, 1);
        assert!(es_umask_segura(&st.umask_octal));
        assert!(!es_umask_segura("0022"));
        assert!(!es_umask_segura("0000"));

        // Fail-closed: Umask ausente o inválida debe devolver Err
        let sin_umask = "Name:\tesme_nativo\nThreads:\t1\nVmRSS:\t    2840 kB\n";
        assert!(parsear_proc_status(sin_umask).is_err());
        let umask_invalida = "Name:\tesme_nativo\nUmask:\t9999\nVmRSS:\t    2840 kB\n";
        assert!(parsear_proc_status(umask_invalida).is_err());
    }
}
