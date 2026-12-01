//! Verificador de parches multiarchivo y generador de diff unificado estilo `git` en Rust puro `std`:
//! - Validacion fail-closed de rutas (rechaza `..`, absolutas, `~`, `.env*`, `.git`, `.ssh`, `mente_v2`, control chars)
//! - Auditoria Red-Team integrada via `seguridad::auditar_codigo`
//! - Diff unificado con LCS acotado seguro contra explosion de memoria + respaldo O(M+N)
//! - Conteo exacto de lineas agregadas/eliminadas y `manifiestoSha256` determinista

use std::collections::{HashMap, HashSet};

use crate::seguridad::{auditar_codigo, HallazgoSeguridad};
use crate::sha256::sha256_hex;

pub const MAX_ARCHIVOS_PARCHE: usize = 32;
pub const MAX_BYTES_CONTENIDO_PARCHE: usize = 256 * 1024;
const MAX_CELULAS_LCS: usize = 250_000;
const CONTEXTO_DIFF: usize = 3;
const MAX_BYTES_DIFF_POR_ARCHIVO: usize = 128 * 1024;

#[derive(Debug, Clone)]
pub struct ArchivoParcheEntrada {
    pub ruta: String,
    pub contenido_original: String,
    pub contenido_nuevo: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArchivoParcheResultado {
    pub ruta: String,
    pub lineas_agregadas: u64,
    pub lineas_eliminadas: u64,
    pub sha256_antes: String,
    pub sha256_despues: String,
    pub diff_unificado: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResultadoParche {
    pub seguro: bool,
    pub hallazgos_seguridad: Vec<HallazgoSeguridad>,
    pub archivos: Vec<ArchivoParcheResultado>,
    pub total_agregadas: u64,
    pub total_eliminadas: u64,
    pub manifiesto_sha256: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum OpDiff<'a> {
    Igual(&'a str),
    Eliminar(&'a str),
    Agregar(&'a str),
}

pub fn aplicar_y_verificar_parche(
    entradas: &[ArchivoParcheEntrada],
) -> Result<ResultadoParche, String> {
    if entradas.len() > MAX_ARCHIVOS_PARCHE {
        return Err(format!(
            "numero de archivos en parche ({}) excede el limite maximo de {}",
            entradas.len(),
            MAX_ARCHIVOS_PARCHE
        ));
    }

    for item in entradas {
        if item.contenido_original.len() > MAX_BYTES_CONTENIDO_PARCHE
            || item.contenido_nuevo.len() > MAX_BYTES_CONTENIDO_PARCHE
        {
            return Err(format!(
                "contenido de parche excede el limite maximo de {MAX_BYTES_CONTENIDO_PARCHE} bytes"
            ));
        }
    }

    let mut hallazgos_seguridad: Vec<HallazgoSeguridad> = Vec::new();
    let mut hallazgos_vistos: HashSet<(&'static str, String)> = HashSet::new();
    let mut archivos: Vec<ArchivoParcheResultado> = Vec::with_capacity(entradas.len());
    let mut rutas_vistas: HashSet<String> = HashSet::with_capacity(entradas.len());
    let mut total_agregadas: u64 = 0;
    let mut total_eliminadas: u64 = 0;

    let mut agregar_hallazgo = |severidad: &'static str, regla: &'static str, detalle: String| {
        if hallazgos_seguridad.len() < 128 && hallazgos_vistos.insert((regla, detalle.clone())) {
            hallazgos_seguridad.push(HallazgoSeguridad {
                severidad,
                regla,
                detalle,
            });
        }
    };

    for item in entradas {
        let ruta_limpia = match validar_ruta_parche(&item.ruta) {
            Ok(norm) => norm,
            Err(motivo) => {
                agregar_hallazgo("critica", "ruta_prohibida_parche", motivo);
                continue;
            }
        };

        if !rutas_vistas.insert(ruta_limpia.clone()) {
            agregar_hallazgo(
                "alta",
                "ruta_duplicada_parche",
                format!("Ruta duplicada en el mismo manifiesto de parche: {ruta_limpia}"),
            );
            continue;
        }

        // Auditoria de seguridad sobre el contenido nuevo del parche
        let lenguaje = detectar_lenguaje_parche(&ruta_limpia);
        let audit = auditar_codigo(&item.contenido_nuevo, lenguaje);
        let contiene_secreto = audit
            .hallazgos
            .iter()
            .any(|h| h.regla.starts_with("secreto_") || h.regla == "entropia_secreto");
        for h in audit.hallazgos {
            agregar_hallazgo(h.severidad, h.regla, format!("[{ruta_limpia}] {}", h.detalle));
        }

        let sha256_antes = sha256_hex(item.contenido_original.as_bytes());
        let sha256_despues = sha256_hex(item.contenido_nuevo.as_bytes());

        let (lineas_agregadas, lineas_eliminadas, diff_raw) =
            generar_diff_unificado(&ruta_limpia, &item.contenido_original, &item.contenido_nuevo);
        let diff_unificado = if contiene_secreto {
            "[diff omitido por seguridad: secreto detectado]".to_string()
        } else {
            diff_raw
        };

        total_agregadas = total_agregadas.saturating_add(lineas_agregadas);
        total_eliminadas = total_eliminadas.saturating_add(lineas_eliminadas);

        archivos.push(ArchivoParcheResultado {
            ruta: ruta_limpia,
            lineas_agregadas,
            lineas_eliminadas,
            sha256_antes,
            sha256_despues,
            diff_unificado,
        });
    }

    let seguro = hallazgos_seguridad.is_empty();

    // Manifiesto criptografico determinista independiente del orden
    let mut manifiesto = String::with_capacity(256 + archivos.len() * 160);
    manifiesto.push_str("esme-parche-v3.29.0\n");
    manifiesto.push_str(if seguro { "seguro=1\n" } else { "seguro=0\n" });

    let mut orden_idx: Vec<usize> = (0..archivos.len()).collect();
    orden_idx.sort_by(|&a, &b| archivos[a].ruta.cmp(&archivos[b].ruta));
    for idx in orden_idx {
        let a = &archivos[idx];
        manifiesto.push_str(&a.ruta);
        manifiesto.push('|');
        manifiesto.push_str(&a.sha256_antes);
        manifiesto.push('|');
        manifiesto.push_str(&a.sha256_despues);
        manifiesto.push_str(&format!("|+{}|-{}\n", a.lineas_agregadas, a.lineas_eliminadas));
    }
    let mut reglas_orden: Vec<(&str, &str)> = hallazgos_seguridad
        .iter()
        .map(|h| (h.severidad, h.regla))
        .collect();
    reglas_orden.sort();
    for (sev, reg) in reglas_orden {
        manifiesto.push_str("hallazgo|");
        manifiesto.push_str(sev);
        manifiesto.push('|');
        manifiesto.push_str(reg);
        manifiesto.push('\n');
    }
    let manifiesto_sha256 = sha256_hex(manifiesto.as_bytes());

    Ok(ResultadoParche {
        seguro,
        hallazgos_seguridad,
        archivos,
        total_agregadas,
        total_eliminadas,
        manifiesto_sha256,
    })
}

pub fn validar_ruta_parche(ruta: &str) -> Result<String, String> {
    if ruta.bytes().any(|b| b < 0x20 || b == 0x7f) {
        return Err("Ruta de parche contiene caracteres de control prohibidos".to_string());
    }
    let trimmed = ruta.trim();
    if trimmed.is_empty() {
        return Err("Ruta de parche vacia bloqueada".to_string());
    }
    if trimmed.len() > 512 {
        return Err("Ruta de parche excede 512 bytes".to_string());
    }
    if trimmed.starts_with('/') || trimmed.starts_with('\\') || trimmed.starts_with('~') {
        return Err("Ruta absoluta o de directorio personal bloqueada en parche".to_string());
    }
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err("Ruta absoluta de unidad Windows bloqueada en parche".to_string());
    }

    let mut segmentos: Vec<&str> = Vec::new();
    for seg in trimmed.split(['/', '\\']) {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." {
            return Err("Traversal '..' bloqueado en ruta de parche".to_string());
        }
        let lower = seg.to_ascii_lowercase();
        let sin_puntos_fin = lower.trim_end_matches('.');
        if sin_puntos_fin == ".git"
            || sin_puntos_fin == ".env"
            || lower.starts_with(".env.")
            || lower.ends_with(".env")
            || sin_puntos_fin == ".ssh"
            || sin_puntos_fin == ".npmrc"
            || sin_puntos_fin == ".netrc"
            || sin_puntos_fin == "mente_v2"
            || sin_puntos_fin == "mem.db"
            || sin_puntos_fin == "rea"
            || sin_puntos_fin == "id_rsa"
            || sin_puntos_fin == "id_ed25519"
            || sin_puntos_fin == "id_ecdsa"
            || sin_puntos_fin == "id_dsa"
            || sin_puntos_fin == "authorized_keys"
            || sin_puntos_fin == "known_hosts"
        {
            return Err(format!(
                "Segmento sensible '{lower}' bloqueado en ruta de parche"
            ));
        }
        segmentos.push(seg);
    }

    if segmentos.is_empty() {
        return Err("Ruta de parche sin nombre de archivo valido".to_string());
    }
    let unida = segmentos.join("/");
    if unida.to_ascii_lowercase().contains(".config/esme/mente") {
        return Err("Ruta protegida de mente local bloqueada en parche".to_string());
    }
    Ok(unida)
}

fn detectar_lenguaje_parche(ruta: &str) -> &'static str {
    let lower = ruta.to_ascii_lowercase();
    if lower.ends_with(".ts") || lower.ends_with(".tsx") {
        "typescript"
    } else if lower.ends_with(".js") || lower.ends_with(".jsx") {
        "javascript"
    } else if lower.ends_with(".py") {
        "python"
    } else if lower.ends_with(".rs") {
        "rust"
    } else if lower.ends_with(".sql") {
        "sql"
    } else {
        "texto"
    }
}

fn dividir_lineas(texto: &str) -> Vec<&str> {
    if texto.is_empty() {
        Vec::new()
    } else {
        texto.lines().collect()
    }
}

fn calcular_ops_diff<'a>(antes: &[&'a str], despues: &[&'a str]) -> Vec<OpDiff<'a>> {
    // 1. Recorte rapido de prefijo y sufijo comun en O(min(M, N))
    let mut prefijo = 0usize;
    let min_len = antes.len().min(despues.len());
    while prefijo < min_len && antes[prefijo] == despues[prefijo] {
        prefijo += 1;
    }

    let mut sufijo = 0usize;
    while sufijo < (antes.len() - prefijo)
        && sufijo < (despues.len() - prefijo)
        && antes[antes.len() - 1 - sufijo] == despues[despues.len() - 1 - sufijo]
    {
        sufijo += 1;
    }

    let mid_a = &antes[prefijo..(antes.len() - sufijo)];
    let mid_b = &despues[prefijo..(despues.len() - sufijo)];

    let mut ops: Vec<OpDiff<'a>> = Vec::with_capacity(antes.len() + despues.len());
    for &line in &antes[..prefijo] {
        ops.push(OpDiff::Igual(line));
    }

    if !mid_a.is_empty() || !mid_b.is_empty() {
        let celdas = mid_a.len().saturating_mul(mid_b.len());
        if celdas <= MAX_CELULAS_LCS {
            ops_lcs_exacto(mid_a, mid_b, &mut ops);
        } else {
            ops_anclado_lineal(mid_a, mid_b, &mut ops);
        }
    }

    for &line in &antes[(antes.len() - sufijo)..] {
        ops.push(OpDiff::Igual(line));
    }
    ops
}

fn ops_lcs_exacto<'a>(a: &[&'a str], b: &[&'a str], out: &mut Vec<OpDiff<'a>>) {
    let m = a.len();
    let n = b.len();
    let cols = n + 1;
    let mut dp = vec![0u32; (m + 1) * cols];

    for i in (0..m).rev() {
        for j in (0..n).rev() {
            dp[i * cols + j] = if a[i] == b[j] {
                dp[(i + 1) * cols + (j + 1)] + 1
            } else {
                dp[(i + 1) * cols + j].max(dp[i * cols + (j + 1)])
            };
        }
    }

    let mut i = 0;
    let mut j = 0;
    while i < m && j < n {
        if a[i] == b[j] {
            out.push(OpDiff::Igual(a[i]));
            i += 1;
            j += 1;
        } else if dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)] {
            out.push(OpDiff::Eliminar(a[i]));
            i += 1;
        } else {
            out.push(OpDiff::Agregar(b[j]));
            j += 1;
        }
    }
    while i < m {
        out.push(OpDiff::Eliminar(a[i]));
        i += 1;
    }
    while j < n {
        out.push(OpDiff::Agregar(b[j]));
        j += 1;
    }
}

/// Respaldo acotado O(M + N) para archivos grandes donde M*N supera el techo LCS.
fn ops_anclado_lineal<'a>(a: &[&'a str], b: &[&'a str], out: &mut Vec<OpDiff<'a>>) {
    let mut pos_b: HashMap<&'a str, Vec<usize>> = HashMap::new();
    for (idx, &line) in b.iter().enumerate() {
        let lista = pos_b.entry(line).or_default();
        if lista.len() < 8 {
            lista.push(idx);
        }
    }

    let mut i = 0usize;
    let mut j = 0usize;
    while i < a.len() && j < b.len() {
        if a[i] == b[j] {
            out.push(OpDiff::Igual(a[i]));
            i += 1;
            j += 1;
            continue;
        }
        // Buscar la proxima linea ancla cercana en b
        let mut match_j: Option<usize> = None;
        if let Some(candidatos) = pos_b.get(a[i]) {
            for &cand in candidatos {
                if cand >= j && cand - j <= 64 {
                    match_j = Some(cand);
                    break;
                }
            }
        }
        if let Some(target_j) = match_j {
            while j < target_j {
                out.push(OpDiff::Agregar(b[j]));
                j += 1;
            }
            out.push(OpDiff::Igual(a[i]));
            i += 1;
            j += 1;
        } else {
            out.push(OpDiff::Eliminar(a[i]));
            i += 1;
        }
    }
    while i < a.len() {
        out.push(OpDiff::Eliminar(a[i]));
        i += 1;
    }
    while j < b.len() {
        out.push(OpDiff::Agregar(b[j]));
        j += 1;
    }
}

fn generar_diff_unificado(ruta: &str, original: &str, nuevo: &str) -> (u64, u64, String) {
    let lineas_a = dividir_lineas(original);
    let lineas_b = dividir_lineas(nuevo);
    let ops = calcular_ops_diff(&lineas_a, &lineas_b);

    let mut agregadas: u64 = 0;
    let mut eliminadas: u64 = 0;
    for op in &ops {
        match op {
            OpDiff::Agregar(_) => agregadas += 1,
            OpDiff::Eliminar(_) => eliminadas += 1,
            OpDiff::Igual(_) => {}
        }
    }

    if agregadas == 0 && eliminadas == 0 {
        return (0, 0, String::new());
    }

    // Asignar numeros de linea 1-based antes/despues a cada operacion
    let mut old_nums: Vec<usize> = Vec::with_capacity(ops.len());
    let mut new_nums: Vec<usize> = Vec::with_capacity(ops.len());
    let mut cur_old = 1usize;
    let mut cur_new = 1usize;
    for op in &ops {
        old_nums.push(cur_old);
        new_nums.push(cur_new);
        match op {
            OpDiff::Igual(_) => {
                cur_old += 1;
                cur_new += 1;
            }
            OpDiff::Eliminar(_) => {
                cur_old += 1;
            }
            OpDiff::Agregar(_) => {
                cur_new += 1;
            }
        }
    }

    // Construir rangos de hunks con CONTEXTO_DIFF lineas de contexto y fusion de adyacentes
    let mut rangos: Vec<(usize, usize)> = Vec::new();
    for (idx, op) in ops.iter().enumerate() {
        if !matches!(op, OpDiff::Igual(_)) {
            let ini = idx.saturating_sub(CONTEXTO_DIFF);
            let fin = (idx + CONTEXTO_DIFF + 1).min(ops.len());
            if let Some(ultimo) = rangos.last_mut() {
                if ini <= ultimo.1 {
                    ultimo.1 = ultimo.1.max(fin);
                    continue;
                }
            }
            rangos.push((ini, fin));
        }
    }

    let mut diff = String::with_capacity(256);
    diff.push_str("--- a/");
    diff.push_str(ruta);
    diff.push('\n');
    diff.push_str("+++ b/");
    diff.push_str(ruta);
    diff.push('\n');

    for (ini, fin) in rangos {
        let mut old_count = 0usize;
        let mut new_count = 0usize;
        for op in &ops[ini..fin] {
            match op {
                OpDiff::Igual(_) => {
                    old_count += 1;
                    new_count += 1;
                }
                OpDiff::Eliminar(_) => old_count += 1,
                OpDiff::Agregar(_) => new_count += 1,
            }
        }
        let old_start = if old_count == 0 {
            old_nums[ini].saturating_sub(1)
        } else {
            old_nums[ini]
        };
        let new_start = if new_count == 0 {
            new_nums[ini].saturating_sub(1)
        } else {
            new_nums[ini]
        };

        diff.push_str(&format!(
            "@@ -{old_start},{old_count} +{new_start},{new_count} @@\n"
        ));
        for op in &ops[ini..fin] {
            if diff.len() >= MAX_BYTES_DIFF_POR_ARCHIVO {
                diff.push_str("... [diff truncado por limite anti-DoS]\n");
                return (agregadas, eliminadas, diff);
            }
            match op {
                OpDiff::Igual(l) => {
                    diff.push(' ');
                    diff.push_str(l);
                    diff.push('\n');
                }
                OpDiff::Eliminar(l) => {
                    diff.push('-');
                    diff.push_str(l);
                    diff.push('\n');
                }
                OpDiff::Agregar(l) => {
                    diff.push('+');
                    diff.push_str(l);
                    diff.push('\n');
                }
            }
        }
    }

    (agregadas, eliminadas, diff)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parche_diff_unificado_exacto_y_manifiesto_determinista() {
        let orig = "def tasa(xs):\n    return sum(xs) / len(xs)\n";
        let nuevo = "def tasa(xs):\n    if not xs:\n        return 0.0\n    return sum(xs) / len(xs)\n";

        let r1 = aplicar_y_verificar_parche(&[ArchivoParcheEntrada {
            ruta: "src/math.py".into(),
            contenido_original: orig.into(),
            contenido_nuevo: nuevo.into(),
        }])
        .expect("parche valido");

        assert!(r1.seguro);
        assert!(r1.hallazgos_seguridad.is_empty());
        assert_eq!(r1.total_agregadas, 2);
        assert_eq!(r1.total_eliminadas, 0);
        assert_eq!(r1.archivos.len(), 1);
        assert!(r1.archivos[0].diff_unificado.contains("--- a/src/math.py"));
        assert!(r1.archivos[0].diff_unificado.contains("+++ b/src/math.py"));
        assert!(r1.archivos[0].diff_unificado.contains("+    if not xs:"));
        assert_ne!(r1.archivos[0].sha256_antes, r1.archivos[0].sha256_despues);
        assert_eq!(r1.manifiesto_sha256.len(), 64);

        // Determinismo exacto del manifiesto sin importar orden de entrada
        let a = ArchivoParcheEntrada {
            ruta: "a.ts".into(),
            contenido_original: "export const a = 1;\n".into(),
            contenido_nuevo: "export const a = 2;\n".into(),
        };
        let b = ArchivoParcheEntrada {
            ruta: "b.ts".into(),
            contenido_original: "export const b = 1;\n".into(),
            contenido_nuevo: "export const b = 3;\n".into(),
        };
        let m1 = aplicar_y_verificar_parche(&[a.clone(), b.clone()]).unwrap();
        let m2 = aplicar_y_verificar_parche(&[b, a]).unwrap();
        assert_eq!(m1.manifiesto_sha256, m2.manifiesto_sha256);
    }

    #[test]
    fn parche_rechaza_rutas_peligrosas_y_codigo_inseguro_fail_closed() {
        let casos_ruta = [
            "../secreto.py",
            "/etc/passwd",
            ".env",
            "config/.env.production",
            ".git/config",
            "~/.ssh/id_rsa",
            "C:\\Windows\\system.ini",
        ];
        for ruta in casos_ruta {
            let res = aplicar_y_verificar_parche(&[ArchivoParcheEntrada {
                ruta: ruta.into(),
                contenido_original: String::new(),
                contenido_nuevo: "x = 1\n".into(),
            }])
            .expect("debe devolver resultado seguro=false sin panic");
            assert!(!res.seguro, "debio rechazar ruta prohibida: {ruta}");
            assert!(res.archivos.is_empty(), "no debe emitir diff para {ruta}");
            assert!(res
                .hallazgos_seguridad
                .iter()
                .any(|h| h.regla == "ruta_prohibida_parche"));
        }

        // Codigo malicioso en ruta limpia -> seguro=false via seguridad::auditar_codigo
        let res_mal = aplicar_y_verificar_parche(&[ArchivoParcheEntrada {
            ruta: "src/mal.py".into(),
            contenido_original: "def f(): return 1\n".into(),
            contenido_nuevo: "import os\ndef f(): return os.system('id')\n".into(),
        }])
        .unwrap();
        assert!(!res_mal.seguro);
        assert!(res_mal
            .hallazgos_seguridad
            .iter()
            .any(|h| h.regla == "sumidero_os_system"));
    }

    #[test]
    fn parche_respaldo_lineal_sin_explosion_de_memoria_y_limite_32() {
        // 700 lineas diferentes en ambos -> 700*700 = 490_000 > MAX_CELULAS_LCS -> usa ruta lineal O(M+N)
        let orig: String = (0..700).map(|i| format!("linea_old_{i}\n")).collect();
        let nuevo: String = (0..700)
            .map(|i| {
                if i % 10 == 0 {
                    format!("linea_old_{i}\n")
                } else {
                    format!("linea_new_{i}\n")
                }
            })
            .collect();

        let res = aplicar_y_verificar_parche(&[ArchivoParcheEntrada {
            ruta: "grande.txt".into(),
            contenido_original: orig,
            contenido_nuevo: nuevo,
        }])
        .expect("respaldo lineal seguro");
        assert!(res.seguro);
        assert!(res.total_agregadas > 0);
        assert!(res.total_eliminadas > 0);

        // Tope anti-DoS > 32 archivos
        let muchos: Vec<ArchivoParcheEntrada> = (0..33)
            .map(|i| ArchivoParcheEntrada {
                ruta: format!("f{i}.ts"),
                contenido_original: "a".into(),
                contenido_nuevo: "b".into(),
            })
            .collect();
        assert!(aplicar_y_verificar_parche(&muchos).is_err());
    }

    #[test]
    fn parche_sin_cambios_y_duplicados_y_utf8_multibyte() {
        let sin_cambios = aplicar_y_verificar_parche(&[ArchivoParcheEntrada {
            ruta: "src/igual.ts".into(),
            contenido_original: "const saludo = '¡Hola 🚀 Esme!';\n".into(),
            contenido_nuevo: "const saludo = '¡Hola 🚀 Esme!';\n".into(),
        }])
        .unwrap();
        assert!(sin_cambios.seguro);
        assert_eq!(sin_cambios.total_agregadas, 0);
        assert_eq!(sin_cambios.total_eliminadas, 0);
        assert_eq!(sin_cambios.archivos[0].diff_unificado, "");
        assert_eq!(
            sin_cambios.archivos[0].sha256_antes,
            sin_cambios.archivos[0].sha256_despues
        );

        let dup = aplicar_y_verificar_parche(&[
            ArchivoParcheEntrada {
                ruta: "./src/dup.ts".into(),
                contenido_original: "a\n".into(),
                contenido_nuevo: "b\n".into(),
            },
            ArchivoParcheEntrada {
                ruta: "src/dup.ts".into(),
                contenido_original: "a\n".into(),
                contenido_nuevo: "c\n".into(),
            },
        ])
        .unwrap();
        assert!(!dup.seguro);
        assert!(dup
            .hallazgos_seguridad
            .iter()
            .any(|h| h.regla == "ruta_duplicada_parche"));
    }

    #[test]
    fn parche_redteam_control_chars_segmentos_sensibles_y_redaccion_secretos_en_diff() {
        for ruta in [
            "src/a.py\n",
            "\rsrc/a.py",
            "src/.npmrc",
            "dir/.git./config",
            "data/mem.db",
            "app/prod.env",
            ".config/Esme/mente/x.db",
        ] {
            let r = aplicar_y_verificar_parche(&[ArchivoParcheEntrada {
                ruta: ruta.into(),
                contenido_original: String::new(),
                contenido_nuevo: "x = 1\n".into(),
            }])
            .unwrap();
            assert!(!r.seguro, "debio rechazar ruta hostil: {ruta:?}");
            assert!(r.archivos.is_empty());
        }

        // Un secreto incrustado en contenidoNuevo jamas debe reflejarse en diff_unificado
        let secreto_sint = format!("{}{}", "sk-", "RedTeamParche1234567890abcdef");
        let r_sec = aplicar_y_verificar_parche(&[ArchivoParcheEntrada {
            ruta: "src/cfg.py".into(),
            contenido_original: "KEY = ''\n".into(),
            contenido_nuevo: format!("KEY = '{secreto_sint}'\n"),
        }])
        .unwrap();
        assert!(!r_sec.seguro);
        assert_eq!(r_sec.archivos.len(), 1);
        assert!(!r_sec.archivos[0].diff_unificado.contains(&secreto_sint));
        assert!(r_sec.archivos[0].diff_unificado.contains("omitido por seguridad"));
    }
}
