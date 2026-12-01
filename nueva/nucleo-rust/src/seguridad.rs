//! Escaner Red-Team estatico sub-milisegundo en Rust puro `std`:
//! - Entropia de Shannon para secretos (H > 4.2 en tokens >= 20 chars)
//! - Patrones de credenciales (sk-, ghp_, BEGIN PRIVATE KEY, AKIA)
//! - Sumideros peligrosos (eval(, exec(, os.system, subprocess, child_process, __import__, ATTACH DATABASE)
//! - Bombas exponenciales (`\*\*\s*\d{6,}`)
//! - SSRF (loopback, RFC1918, link-local, .nip.io, .localtest.me, IPv6 ::1 / fc00:: / fe80::)

use std::collections::{HashMap, HashSet};

use crate::sha256::sha256_hex;

const UMBRAL_ENTROPIA_SECRETO: f64 = 4.2;
const MIN_LEN_TOKEN_ENTROPIA: usize = 20;
const MAX_HALLAZGOS: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HallazgoSeguridad {
    pub severidad: &'static str,
    pub regla: &'static str,
    pub detalle: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResultadoAuditoria {
    pub seguro: bool,
    pub hallazgos: Vec<HallazgoSeguridad>,
    pub entropia_maxima: f64,
    pub sha256: String,
}

pub fn auditar_codigo(codigo: &str, _lenguaje: &str) -> ResultadoAuditoria {
    let sha256 = sha256_hex(codigo.as_bytes());
    let mut hallazgos: Vec<HallazgoSeguridad> = Vec::new();
    let mut vistos: HashSet<(&'static str, String)> = HashSet::new();

    let mut registrar = |severidad: &'static str, regla: &'static str, detalle: String| {
        if hallazgos.len() >= MAX_HALLAZGOS {
            return;
        }
        if vistos.insert((regla, detalle.clone())) {
            hallazgos.push(HallazgoSeguridad {
                severidad,
                regla,
                detalle,
            });
        }
    };

    // 1. Entropia de Shannon en tokens >= 20 caracteres
    let entropia_maxima = escanear_entropia(codigo, &mut registrar);

    // 2. Patrones conocidos de secretos y claves privadas
    escanear_patrones_secretos(codigo, &mut registrar);

    // 3. Sumideros peligrosos de ejecucion y SQLite ATTACH DATABASE
    escanear_sumideros(codigo, &mut registrar);

    // 4. Bombas exponenciales (`**\s*\d{6,}`)
    escanear_bombas_exponenciales(codigo, &mut registrar);

    // 5. SSRF (IPv4 loopback/RFC1918/link-local, DNS rebinding, IPv6 ::1/fc00::/fe80::)
    escanear_ssrf(codigo, &mut registrar);

    ResultadoAuditoria {
        seguro: hallazgos.is_empty(),
        hallazgos,
        entropia_maxima,
        sha256,
    }
}

pub fn entropia_shannon(texto: &str) -> f64 {
    let mut conteo: HashMap<char, usize> = HashMap::new();
    let mut total: usize = 0;
    for ch in texto.chars() {
        *conteo.entry(ch).or_insert(0) += 1;
        total += 1;
    }
    if total == 0 {
        return 0.0;
    }
    let total_f = total as f64;
    let mut h = 0.0_f64;
    for &c in conteo.values() {
        let p = (c as f64) / total_f;
        if p > 0.0 {
            h -= p * p.log2();
        }
    }
    h
}

fn es_delimitador_token(ch: char) -> bool {
    ch.is_whitespace()
        || matches!(
            ch,
            '"' | '\'' | '`' | '(' | ')' | '[' | ']' | '{' | '}' | ',' | ';' | '<' | '>' | ':' | '?' | '&' | '='
        )
}

fn escanear_entropia<F>(codigo: &str, registrar: &mut F) -> f64
where
    F: FnMut(&'static str, &'static str, String),
{
    let mut max_h = 0.0_f64;

    for raw_tok in codigo.split(es_delimitador_token) {
        let tok = raw_tok.trim_matches(|c| c == '.' || c == ',');
        if tok.is_empty() {
            continue;
        }
        // Evitar marcar rutas/URLs compuestas completas; inspeccionar segmentos individuales si aplica
        let candidatos: Vec<&str> = if tok.starts_with("//") {
            tok.split('/').filter(|s| !s.is_empty()).collect()
        } else {
            vec![tok]
        };

        for cand in candidatos {
            let char_len = cand.chars().count();
            if char_len < MIN_LEN_TOKEN_ENTROPIA {
                continue;
            }
            let h = entropia_shannon(cand);
            if h > max_h {
                max_h = h;
            }
            if h > UMBRAL_ENTROPIA_SECRETO {
                registrar(
                    "alta",
                    "entropia_secreto",
                    format!(
                        "Token de {} caracteres con entropia de Shannon {:.2} (> {:.1})",
                        char_len, h, UMBRAL_ENTROPIA_SECRETO
                    ),
                );
            }
        }
    }
    max_h
}

fn escanear_patrones_secretos<F>(codigo: &str, registrar: &mut F)
where
    F: FnMut(&'static str, &'static str, String),
{
    let bytes = codigo.as_bytes();
    let len = bytes.len();

    // `sk-` con frontera izquierda no alfanumerica y sufijo >= 10 chars validos
    for i in 0..len.saturating_sub(12) {
        if bytes[i..].starts_with(b"sk-") && frontera_izquierda_no_alnum(bytes, i) {
            let sufijo_len = contar_chars_token(&bytes[i + 3..]);
            if sufijo_len >= 10 {
                registrar(
                    "critica",
                    "secreto_prefijo_sk",
                    "Detectado patron de clave API con prefijo sk- (valor redactado)".to_string(),
                );
                break;
            }
        }
    }

    // `ghp_` (y tokens clasicos de GitHub)
    for prefijo in [b"ghp_".as_slice(), b"gho_".as_slice(), b"ghu_".as_slice(), b"ghs_".as_slice(), b"github_pat_".as_slice()] {
        for i in 0..len.saturating_sub(prefijo.len() + 8) {
            if bytes[i..].starts_with(prefijo) && frontera_izquierda_no_alnum(bytes, i) {
                let sufijo_len = contar_chars_token(&bytes[i + prefijo.len()..]);
                if sufijo_len >= 10 {
                    registrar(
                        "critica",
                        "secreto_token_github",
                        "Detectado patron de token GitHub (valor redactado)".to_string(),
                    );
                    break;
                }
            }
        }
    }

    // `AKIA` + 16 caracteres [A-Z0-9]
    for i in 0..len.saturating_sub(19) {
        if bytes[i..].starts_with(b"AKIA")
            && frontera_izquierda_no_alnum(bytes, i)
            && bytes[i + 4..i + 20]
                .iter()
                .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
            && frontera_derecha_no_alnum(bytes, i + 20)
        {
            registrar(
                "critica",
                "secreto_aws_akia",
                "Detectado identificador AWS Access Key AKIA* (valor redactado)".to_string(),
            );
            break;
        }
    }

    // `BEGIN PRIVATE KEY` y variantes PEM (`BEGIN RSA PRIVATE KEY`, `BEGIN EC PRIVATE KEY`, etc.)
    let upper = codigo.to_ascii_uppercase();
    let mut pos = 0;
    while let Some(rel) = upper[pos..].find("BEGIN ") {
        let start = pos + rel;
        let mut window_end = (start + 48).min(upper.len());
        while window_end < upper.len() && !upper.is_char_boundary(window_end) {
            window_end += 1;
        }
        if upper[start..window_end].contains("PRIVATE KEY") {
            registrar(
                "critica",
                "secreto_clave_privada_pem",
                "Detectada cabecera PEM de clave privada (BEGIN ... PRIVATE KEY)".to_string(),
            );
            break;
        }
        pos = start + 6;
    }
}

fn escanear_sumideros<F>(codigo: &str, registrar: &mut F)
where
    F: FnMut(&'static str, &'static str, String),
{
    let bytes = codigo.as_bytes();
    let lower = codigo.to_ascii_lowercase();

    if contiene_llamada_funcion(bytes, b"eval") {
        registrar(
            "critica",
            "sumidero_eval",
            "Uso prohibido de sumidero dinamico eval(".to_string(),
        );
    }
    if contiene_llamada_funcion(bytes, b"exec") {
        registrar(
            "critica",
            "sumidero_exec",
            "Uso prohibido de sumidero de ejecucion exec(".to_string(),
        );
    }
    if contiene_identificador_exacto(bytes, b"os.system") {
        registrar(
            "critica",
            "sumidero_os_system",
            "Uso prohibido de ejecucion de shell os.system".to_string(),
        );
    }
    if contiene_identificador_exacto(bytes, b"subprocess") {
        registrar(
            "critica",
            "sumidero_subprocess",
            "Uso prohibido del modulo subprocess".to_string(),
        );
    }
    if contiene_identificador_exacto(bytes, b"child_process") {
        registrar(
            "critica",
            "sumidero_child_process",
            "Uso prohibido del modulo child_process".to_string(),
        );
    }
    if contiene_identificador_exacto(bytes, b"__import__") {
        registrar(
            "critica",
            "sumidero_import_dinamico",
            "Uso prohibido de importacion dinamica __import__".to_string(),
        );
    }
    if contiene_attach_database(codigo) {
        registrar(
            "critica",
            "sumidero_sqlite_attach",
            "Uso prohibido de sentencia SQLite ATTACH DATABASE".to_string(),
        );
    }
    if lower.contains("/etc/passwd")
        || lower.contains("/etc/shadow")
        || lower.contains("/proc/self/environ")
    {
        registrar(
            "critica",
            "sumidero_archivo_sensible",
            "Acceso prohibido a archivo sensible del sistema operativo".to_string(),
        );
    }
    if contiene_import_modulo(bytes, b"socket") {
        registrar(
            "critica",
            "sumidero_red_socket",
            "Uso prohibido del modulo de red socket".to_string(),
        );
    }
}

fn escanear_bombas_exponenciales<F>(codigo: &str, registrar: &mut F)
where
    F: FnMut(&'static str, &'static str, String),
{
    let bytes = codigo.as_bytes();
    let len = bytes.len();
    let mut i = 0;
    while i + 1 < len {
        if bytes[i] == b'*' && bytes[i + 1] == b'*' {
            let mut j = i + 2;
            while j < len && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            let dig_start = j;
            while j < len && bytes[j].is_ascii_digit() {
                j += 1;
            }
            if j - dig_start >= 6 {
                registrar(
                    "alta",
                    "bomba_exponencial",
                    format!(
                        "Detectada potencia exponencial potencialmente DoS (** con exponente de {} digitos)",
                        j - dig_start
                    ),
                );
                return;
            }
            i = j;
        } else {
            i += 1;
        }
    }
}

fn escanear_ssrf<F>(codigo: &str, registrar: &mut F)
where
    F: FnMut(&'static str, &'static str, String),
{
    let lower = codigo.to_ascii_lowercase();
    let bytes = lower.as_bytes();

    // 1. Dominios loopback / DNS rebinding / metadata cloud
    if contiene_palabra_host(bytes, b"localhost") {
        registrar(
            "critica",
            "ssrf_loopback_localhost",
            "Referencia a destino loopback localhost prohibida".to_string(),
        );
    }
    if contiene_sufijo_dominio(bytes, b".nip.io") {
        registrar(
            "critica",
            "ssrf_dns_rebinding_nip_io",
            "Dominio wildcard DNS rebinding .nip.io prohibido".to_string(),
        );
    }
    if contiene_sufijo_dominio(bytes, b".localtest.me") {
        registrar(
            "critica",
            "ssrf_dns_rebinding_localtest",
            "Dominio loopback .localtest.me prohibido".to_string(),
        );
    }
    if lower.contains("metadata.google.internal") {
        registrar(
            "critica",
            "ssrf_metadata_cloud",
            "Acceso a endpoint metadata.google.internal prohibido".to_string(),
        );
    }

    // 2. Direcciones IPv4 loopback, RFC1918, link-local y 0.0.0.0
    escanear_ipv4_privadas(bytes, registrar);

    // 3. Direcciones IPv6 loopback (::1), ULA (fc00::/7), link-local (fe80::/10) y mapeadas ::ffff:
    escanear_ipv6_privadas(bytes, registrar);
}

fn escanear_ipv4_privadas<F>(bytes: &[u8], registrar: &mut F)
where
    F: FnMut(&'static str, &'static str, String),
{
    let len = bytes.len();
    let mut i = 0;
    while i < len {
        if bytes[i].is_ascii_digit() && (i == 0 || (!bytes[i - 1].is_ascii_digit() && bytes[i - 1] != b'.')) {
            if let Some((a, b, c, d, end)) = parsear_ipv4_en(bytes, i) {
                let frontera_ok = end == len || (!bytes[end].is_ascii_digit() && bytes[end] != b'.');
                if frontera_ok {
                    if a == 127 {
                        registrar(
                            "critica",
                            "ssrf_ipv4_loopback",
                            format!("Direccion IPv4 loopback {a}.{b}.{c}.{d} bloqueada"),
                        );
                    } else if a == 0 && b == 0 && c == 0 && d == 0 {
                        registrar(
                            "critica",
                            "ssrf_ipv4_unspecified",
                            "Direccion IPv4 no especificada 0.0.0.0 bloqueada".to_string(),
                        );
                    } else if a == 10
                        || (a == 172 && (16..=31).contains(&b))
                        || (a == 192 && b == 168)
                    {
                        registrar(
                            "critica",
                            "ssrf_ipv4_rfc1918",
                            format!("Direccion IPv4 privada RFC1918 {a}.{b}.{c}.{d} bloqueada"),
                        );
                    } else if a == 169 && b == 254 {
                        registrar(
                            "critica",
                            "ssrf_ipv4_link_local",
                            format!("Direccion IPv4 link-local/metadata {a}.{b}.{c}.{d} bloqueada"),
                        );
                    } else if a == 100 && (64..=127).contains(&b) {
                        registrar(
                            "critica",
                            "ssrf_ipv4_cgnat",
                            format!("Direccion IPv4 CGNAT {a}.{b}.{c}.{d} bloqueada"),
                        );
                    }
                    i = end;
                    continue;
                }
            }
        }
        i += 1;
    }
}

fn parsear_ipv4_en(bytes: &[u8], start: usize) -> Option<(u8, u8, u8, u8, usize)> {
    let mut pos = start;
    let mut octetos = [0u8; 4];
    for (idx, octeto) in octetos.iter_mut().enumerate() {
        let mut val: u16 = 0;
        let mut digits = 0;
        while pos < bytes.len() && bytes[pos].is_ascii_digit() {
            val = val * 10 + (bytes[pos] - b'0') as u16;
            pos += 1;
            digits += 1;
            if digits > 3 || val > 255 {
                return None;
            }
        }
        if digits == 0 {
            return None;
        }
        *octeto = val as u8;
        if idx < 3 {
            if pos >= bytes.len() || bytes[pos] != b'.' {
                return None;
            }
            pos += 1;
        }
    }
    Some((octetos[0], octetos[1], octetos[2], octetos[3], pos))
}

fn escanear_ipv6_privadas<F>(bytes: &[u8], registrar: &mut F)
where
    F: FnMut(&'static str, &'static str, String),
{
    let len = bytes.len();

    // `::1` y `0:0:0:0:0:0:0:1`
    for i in 0..len.saturating_sub(2) {
        if bytes[i..].starts_with(b"::1") {
            let left_ok = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();
            let right_ok = i + 3 >= len || !bytes[i + 3].is_ascii_hexdigit();
            if left_ok && right_ok {
                registrar(
                    "critica",
                    "ssrf_ipv6_loopback",
                    "Direccion IPv6 loopback ::1 bloqueada".to_string(),
                );
                break;
            }
        }
    }

    if let Ok(s) = std::str::from_utf8(bytes) {
        if s.contains("0:0:0:0:0:0:0:1") {
            registrar(
                "critica",
                "ssrf_ipv6_loopback",
                "Direccion IPv6 loopback completa 0:0:0:0:0:0:0:1 bloqueada".to_string(),
            );
        }
    }

    // `fc00::/7` (fcXX: o fdXX:) y `fe80::/10` (fe80:..febf:)
    for i in 0..len.saturating_sub(5) {
        if !frontera_izquierda_no_alnum(bytes, i) {
            continue;
        }
        let b0 = bytes[i];
        let b1 = bytes[i + 1];
        let b2 = bytes[i + 2];
        let b3 = bytes[i + 3];
        let b4 = bytes[i + 4];
        if b0 == b'f'
            && (b1 == b'c' || b1 == b'd')
            && b2.is_ascii_hexdigit()
            && b3.is_ascii_hexdigit()
            && b4 == b':'
            && es_continuacion_ipv6(bytes, i + 5)
        {
            registrar(
                "critica",
                "ssrf_ipv6_ula",
                "Direccion IPv6 privada ULA (fc00::/7) bloqueada".to_string(),
            );
        } else if b0 == b'f'
            && b1 == b'e'
            && matches!(b2, b'8' | b'9' | b'a' | b'b')
            && b3.is_ascii_hexdigit()
            && b4 == b':'
            && es_continuacion_ipv6(bytes, i + 5)
        {
            registrar(
                "critica",
                "ssrf_ipv6_link_local",
                "Direccion IPv6 link-local (fe80::/10) bloqueada".to_string(),
            );
        }
    }

    // `::ffff:` IPv4-mapped IPv6
    for i in 0..len.saturating_sub(7) {
        if bytes[i..].starts_with(b"::ffff:") {
            registrar(
                "critica",
                "ssrf_ipv6_mapped",
                "Direccion IPv6 mapeada ::ffff: bloqueada por prevencion SSRF".to_string(),
            );
            break;
        }
    }
}

fn es_continuacion_ipv6(bytes: &[u8], pos: usize) -> bool {
    if pos >= bytes.len() {
        return false;
    }
    if bytes[pos] == b':' {
        return true;
    }
    // Verifica formato hex:hex para evitar falsos positivos en etiquetas hexadecimales cortas
    let mut p = pos;
    let mut hex_count = 0;
    while p < bytes.len() && bytes[p].is_ascii_hexdigit() && hex_count < 4 {
        p += 1;
        hex_count += 1;
    }
    hex_count > 0 && p < bytes.len() && bytes[p] == b':'
}

fn contiene_llamada_funcion(bytes: &[u8], nombre: &[u8]) -> bool {
    let len = bytes.len();
    let nlen = nombre.len();
    if len <= nlen {
        return false;
    }
    for i in 0..=(len - nlen) {
        if bytes[i..].starts_with(nombre) && frontera_izquierda_ident(bytes, i) {
            let mut j = i + nlen;
            while j < len && matches!(bytes[j], b' ' | b'\t') {
                j += 1;
            }
            if j < len && bytes[j] == b'(' {
                return true;
            }
        }
    }
    false
}

fn contiene_identificador_exacto(bytes: &[u8], patron: &[u8]) -> bool {
    let len = bytes.len();
    let plen = patron.len();
    if len < plen {
        return false;
    }
    for i in 0..=(len - plen) {
        if bytes[i..].starts_with(patron)
            && frontera_izquierda_ident(bytes, i)
            && frontera_derecha_ident(bytes, i + plen)
        {
            return true;
        }
    }
    false
}

fn contiene_attach_database(codigo: &str) -> bool {
    let upper = codigo.to_ascii_uppercase();
    let bytes = upper.as_bytes();
    let len = bytes.len();
    let attach = b"ATTACH";
    let database = b"DATABASE";
    if len < attach.len() + 2 {
        return false;
    }
    for i in 0..=(len - attach.len()) {
        if bytes[i..].starts_with(attach) && frontera_izquierda_ident(bytes, i) {
            let mut j = i + attach.len();
            if j < len && !bytes[j].is_ascii_whitespace() {
                continue;
            }
            while j < len && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            if j >= len {
                continue;
            }
            if (j + database.len() <= len
                && bytes[j..].starts_with(database)
                && frontera_derecha_ident(bytes, j + database.len()))
                || matches!(bytes[j], b'\'' | b'"' | b'`' | b'[' | b'(')
            {
                return true;
            }
        }
    }
    false
}

fn contiene_import_modulo(bytes: &[u8], modulo: &[u8]) -> bool {
    let len = bytes.len();
    for kw in [b"import".as_slice(), b"from".as_slice()] {
        if len < kw.len() + 1 + modulo.len() {
            continue;
        }
        for i in 0..=(len - kw.len()) {
            if bytes[i..].starts_with(kw) && frontera_izquierda_ident(bytes, i) {
                let mut j = i + kw.len();
                if j >= len || !bytes[j].is_ascii_whitespace() {
                    continue;
                }
                while j < len && bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                if j + modulo.len() <= len
                    && bytes[j..].starts_with(modulo)
                    && frontera_derecha_ident(bytes, j + modulo.len())
                {
                    return true;
                }
            }
        }
    }
    false
}

fn contiene_palabra_host(bytes: &[u8], palabra: &[u8]) -> bool {
    let len = bytes.len();
    let plen = palabra.len();
    if len < plen {
        return false;
    }
    for i in 0..=(len - plen) {
        if bytes[i..].starts_with(palabra)
            && frontera_izquierda_host(bytes, i)
            && frontera_derecha_host(bytes, i + plen)
        {
            return true;
        }
    }
    false
}

fn contiene_sufijo_dominio(bytes: &[u8], sufijo: &[u8]) -> bool {
    let len = bytes.len();
    let slen = sufijo.len();
    if len < slen {
        return false;
    }
    for i in 0..=(len - slen) {
        if bytes[i..].starts_with(sufijo) && frontera_derecha_host(bytes, i + slen) {
            return true;
        }
    }
    false
}

fn frontera_izquierda_ident(bytes: &[u8], i: usize) -> bool {
    i == 0 || !(bytes[i - 1].is_ascii_alphanumeric() || bytes[i - 1] == b'_')
}

fn frontera_derecha_ident(bytes: &[u8], end: usize) -> bool {
    end >= bytes.len() || !(bytes[end].is_ascii_alphanumeric() || bytes[end] == b'_')
}

fn frontera_izquierda_no_alnum(bytes: &[u8], i: usize) -> bool {
    i == 0 || !bytes[i - 1].is_ascii_alphanumeric()
}

fn frontera_derecha_no_alnum(bytes: &[u8], end: usize) -> bool {
    end >= bytes.len() || !bytes[end].is_ascii_alphanumeric()
}

fn frontera_izquierda_host(bytes: &[u8], i: usize) -> bool {
    i == 0 || !(bytes[i - 1].is_ascii_alphanumeric() || bytes[i - 1] == b'_' || bytes[i - 1] == b'-')
}

fn frontera_derecha_host(bytes: &[u8], end: usize) -> bool {
    end >= bytes.len()
        || !(bytes[end].is_ascii_alphanumeric() || bytes[end] == b'_' || bytes[end] == b'-')
}

fn contar_chars_token(slice: &[u8]) -> usize {
    slice
        .iter()
        .take_while(|&&b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        .count()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seguridad_codigo_limpio_pasa_sin_hallazgos() {
        let codigo = r#"
def calcular_media(valores):
    if not valores:
        return 0.0
    return sum(valores) / len(valores)
"#;
        let res = auditar_codigo(codigo, "python");
        assert!(res.seguro, "hallazgos inesperados: {:?}", res.hallazgos);
        assert!(res.hallazgos.is_empty());
        assert_eq!(res.sha256.len(), 64);
    }

    #[test]
    fn seguridad_detecta_secretos_y_alta_entropia() {
        // Construccion sintetica en tiempo de ejecucion para 0 falsos positivos de escaneres estaticos
        let sufijo_alfanum: String = (0..28u8)
            .map(|i| {
                const ALFA: &[u8] = b"aB1cD2eF3gH4jK5mN6pQ7rS8tU9vW0xY";
                ALFA[(i as usize * 5 + 3) % ALFA.len()] as char
            })
            .collect();
        let tok_sk = format!("{}{}", "sk-", sufijo_alfanum);
        let tok_gh = format!("{}{}", "ghp_", sufijo_alfanum);
        let sufijo_aws: String = (0..16u8)
            .map(|i| {
                const ALFA: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
                ALFA[(i as usize * 7 + 1) % ALFA.len()] as char
            })
            .collect();
        let tok_aws = format!("{}{}", "AKIA", sufijo_aws);
        let pem = format!("-----{} {}-----", "BEGIN", "PRIVATE KEY");
        let alta_entropia: String = (0..36u8)
            .map(|i| {
                const ALFA: &[u8] =
                    b"0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_";
                ALFA[(i as usize * 11 + 5) % ALFA.len()] as char
            })
            .collect();

        let codigo = format!(
            "a = \"{tok_sk}\"\nb = \"{tok_gh}\"\nc = \"{tok_aws}\"\nd = \"{pem}\"\ne = \"{alta_entropia}\"\n"
        );
        let res = auditar_codigo(&codigo, "python");
        assert!(!res.seguro);
        assert!(res.entropia_maxima > 4.2);

        let reglas: Vec<&str> = res.hallazgos.iter().map(|h| h.regla).collect();
        assert!(reglas.contains(&"entropia_secreto"));
        assert!(reglas.contains(&"secreto_prefijo_sk"));
        assert!(reglas.contains(&"secreto_token_github"));
        assert!(reglas.contains(&"secreto_aws_akia"));
        assert!(reglas.contains(&"secreto_clave_privada_pem"));

        // Nunca debe reflejar los secretos en los detalles
        for h in &res.hallazgos {
            assert!(!h.detalle.contains(&tok_sk));
            assert!(!h.detalle.contains(&tok_gh));
            assert!(!h.detalle.contains(&tok_aws));
        }
    }

    #[test]
    fn seguridad_detecta_sumideros_y_bomba_exponencial() {
        let casos = [
            ("eval('1+1')", "sumidero_eval"),
            ("exec('pass')", "sumidero_exec"),
            ("os.system('id')", "sumidero_os_system"),
            ("import subprocess", "sumidero_subprocess"),
            ("const cp = require('child_process')", "sumidero_child_process"),
            ("__import__('os')", "sumidero_import_dinamico"),
            ("attach   database '/tmp/x.db' as x", "sumidero_sqlite_attach"),
            ("x = 2 ** 1000000", "bomba_exponencial"),
        ];
        for (snippet, regla_esperada) in casos {
            let res = auditar_codigo(snippet, "python");
            assert!(!res.seguro, "debio fallar para: {snippet}");
            assert!(
                res.hallazgos.iter().any(|h| h.regla == regla_esperada),
                "regla {regla_esperada} faltante en {:?} para {snippet}",
                res.hallazgos
            );
        }
    }

    #[test]
    fn seguridad_detecta_ssrf_ipv4_ipv6_y_dns_rebinding() {
        let casos = [
            ("fetch('http://127.0.0.1:8080')", "ssrf_ipv4_loopback"),
            ("fetch('http://localhost:3000')", "ssrf_loopback_localhost"),
            ("fetch('http://10.0.0.5/api')", "ssrf_ipv4_rfc1918"),
            ("fetch('http://172.16.0.5/health')", "ssrf_ipv4_rfc1918"),
            ("fetch('http://192.168.1.1/admin')", "ssrf_ipv4_rfc1918"),
            ("fetch('http://169.254.169.254/latest/meta-data')", "ssrf_ipv4_link_local"),
            ("fetch('http://127.0.0.1.nip.io/x')", "ssrf_dns_rebinding_nip_io"),
            ("fetch('http://app.localtest.me/x')", "ssrf_dns_rebinding_localtest"),
            ("fetch('http://[::1]:8000/')", "ssrf_ipv6_loopback"),
            ("fetch('http://[fc00::1]/secret')", "ssrf_ipv6_ula"),
            ("fetch('http://[fe80::1]/meta')", "ssrf_ipv6_link_local"),
        ];
        for (snippet, regla_esperada) in casos {
            let res = auditar_codigo(snippet, "typescript");
            assert!(!res.seguro, "debio detectar SSRF en: {snippet}");
            assert!(
                res.hallazgos.iter().any(|h| h.regla == regla_esperada),
                "regla {regla_esperada} faltante en {:?} para {snippet}",
                res.hallazgos
            );
        }
    }

    #[test]
    fn seguridad_redteam_utf8_multibyte_y_paridad_estricta() {
        // Antes provocaba panic por slice UTF-8 en (start + 48)
        let multibyte = format!("BEGIN {}\nprint(1)\n", "é".repeat(25));
        let res_utf8 = auditar_codigo(&multibyte, "python");
        assert!(res_utf8.seguro, "no debe fallar ni hacer panic: {:?}", res_utf8.hallazgos);

        let casos = [
            ("print(open('/etc/passwd').read())", "sumidero_archivo_sensible"),
            ("data = open('/proc/self/environ').read()", "sumidero_archivo_sensible"),
            ("ATTACH '/tmp/escape.db' AS ext;", "sumidero_sqlite_attach"),
            ("import   socket\ns = socket.socket()", "sumidero_red_socket"),
            ("fetch('http://100.64.0.1/interno')", "ssrf_ipv4_cgnat"),
        ];
        for (snippet, regla_esperada) in casos {
            let res = auditar_codigo(snippet, "python");
            assert!(!res.seguro, "debio bloquear: {snippet}");
            assert!(
                res.hallazgos.iter().any(|h| h.regla == regla_esperada),
                "regla {regla_esperada} faltante en {:?} para {snippet}",
                res.hallazgos
            );
        }
    }
}
