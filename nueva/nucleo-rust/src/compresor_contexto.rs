//! Compresor semantico de contexto de codigo basado en esqueletizador AST lexico + BM25F
//! en Rust puro `std` (0 crates externos, 0 `unsafe`, 0 GPU local):
//! - Soporta TS/JS, Python y Rust preservando imports, tipos, interfaces, clases, structs y firmas
//! - Pliega cuerpos no relevantes en `/* ... N lineas omitidas */`
//! - Expande los simbolos de mayor relevancia BM25F+RRF contra `consulta` dentro de `presupuestoTokens`
//! - Garantia dura: `tokensDespues <= presupuestoTokens` y sello criptografico `sha256`

use std::collections::HashSet;

use crate::busqueda::{buscar_hibrido, DocumentoBusqueda};
use crate::sha256::sha256_hex;

pub const MAX_ARCHIVOS_COMPRESOR: usize = 64;
pub const MAX_BYTES_ARCHIVO_COMPRESOR: usize = 128 * 1024;
pub const MIN_PRESUPUESTO_TOKENS: u64 = 128;
pub const MAX_PRESUPUESTO_TOKENS: u64 = 64_000;

#[derive(Debug, Clone)]
pub struct ArchivoCompresorEntrada {
    pub ruta: String,
    pub contenido: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ArchivoComprimidoMeta {
    pub ruta: String,
    pub relevancia: f64,
    pub modo: &'static str,
    pub tokens_antes: u64,
    pub tokens_despues: u64,
    pub simbolos_preservados: Vec<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResultadoCompresionContexto {
    pub contexto_comprimido: String,
    pub tokens_antes: u64,
    pub tokens_despues: u64,
    pub ahorro_tokens_pct: f64,
    pub archivos_incluidos: Vec<ArchivoComprimidoMeta>,
    pub simbolos_totales_preservados: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum LenguajeCompresor {
    TsJs,
    Python,
    Rust,
    Generico,
}

impl LenguajeCompresor {
    fn desde_ruta(ruta: &str) -> Self {
        let lower = ruta.to_ascii_lowercase();
        if lower.ends_with(".ts")
            || lower.ends_with(".tsx")
            || lower.ends_with(".mts")
            || lower.ends_with(".cts")
            || lower.ends_with(".js")
            || lower.ends_with(".jsx")
            || lower.ends_with(".mjs")
            || lower.ends_with(".cjs")
        {
            Self::TsJs
        } else if lower.ends_with(".py") || lower.ends_with(".pyw") {
            Self::Python
        } else if lower.ends_with(".rs") {
            Self::Rust
        } else {
            Self::Generico
        }
    }
}

#[derive(Debug, Clone)]
struct BloqueCodigo {
    nombre_simbolo: Option<String>,
    es_cabecera: bool,
    lineas_completas: Vec<String>,
    lineas_plegadas: Vec<String>,
}

impl BloqueCodigo {
    fn texto_completo(&self) -> String {
        self.lineas_completas.join("\n")
    }

    fn texto_plegado(&self) -> String {
        self.lineas_plegadas.join("\n")
    }

    fn ahorra_lineas(&self) -> bool {
        self.lineas_plegadas.len() < self.lineas_completas.len()
    }
}

pub fn estimar_tokens(texto: &str) -> u64 {
    let chars = texto.chars().count() as u64;
    if chars == 0 {
        0
    } else {
        chars.div_ceil(4)
    }
}

pub fn validar_ruta_relativa_compresor(ruta: &str) -> Result<(), String> {
    if ruta.is_empty()
        || ruta.trim().is_empty()
        || ruta.len() > 512
        || ruta.bytes().any(|b| b < 0x20 || b == 0x7f)
    {
        return Err("ruta de archivo invalida o con caracteres de control".to_string());
    }
    if ruta != ruta.trim() {
        return Err("ruta de archivo no puede tener espacios iniciales o finales".to_string());
    }
    if ruta.contains('\\') {
        return Err("ruta relativa POSIX invalida: barra invertida prohibida".to_string());
    }
    if ruta.starts_with('/') || ruta.starts_with('~') {
        return Err("ruta absoluta o de directorio personal prohibida".to_string());
    }
    let bytes = ruta.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err("ruta absoluta con unidad Windows prohibida".to_string());
    }
    let lower = ruta.to_ascii_lowercase();
    if lower.contains("/home/") || lower.contains("/users/") {
        return Err("ruta con prefijo de usuario /home/ o /Users/ prohibida".to_string());
    }

    let mut segmentos_validos = 0usize;
    for seg in ruta.split('/') {
        if seg.is_empty() || seg.trim().is_empty() {
            return Err("ruta con segmento vacio prohibida".to_string());
        }
        if seg == ".." {
            return Err("traversal '..' prohibido en ruta de archivo".to_string());
        }
        if seg == "." {
            return Err("segmento '.' no canonico prohibido en ruta de archivo".to_string());
        }
        segmentos_validos += 1;
    }
    if segmentos_validos == 0 {
        return Err("ruta de archivo vacia".to_string());
    }
    Ok(())
}

pub fn comprimir_contexto_codigo(
    consulta: &str,
    presupuesto_tokens: u64,
    archivos: &[ArchivoCompresorEntrada],
) -> Result<ResultadoCompresionContexto, String> {
    if archivos.len() > MAX_ARCHIVOS_COMPRESOR {
        return Err(format!(
            "numero de archivos ({}) excede el limite maximo de {}",
            archivos.len(),
            MAX_ARCHIVOS_COMPRESOR
        ));
    }
    if !(MIN_PRESUPUESTO_TOKENS..=MAX_PRESUPUESTO_TOKENS).contains(&presupuesto_tokens) {
        return Err(format!(
            "presupuestoTokens ({presupuesto_tokens}) fuera de rango permitido ({MIN_PRESUPUESTO_TOKENS}..={MAX_PRESUPUESTO_TOKENS})"
        ));
    }
    for a in archivos {
        validar_ruta_relativa_compresor(&a.ruta)?;
        if a.contenido.len() > MAX_BYTES_ARCHIVO_COMPRESOR {
            return Err(format!(
                "archivo '{}' excede el limite de {} bytes",
                a.ruta, MAX_BYTES_ARCHIVO_COMPRESOR
            ));
        }
    }

    if archivos.is_empty() {
        let sha256 = sha256_hex(b"esme-compresor-v3.31.0|vacio");
        return Ok(ResultadoCompresionContexto {
            contexto_comprimido: String::new(),
            tokens_antes: 0,
            tokens_despues: 0,
            ahorro_tokens_pct: 0.0,
            archivos_incluidos: Vec::new(),
            simbolos_totales_preservados: 0,
            sha256,
        });
    }

    let n = archivos.len();
    let mut tokens_antes_total: u64 = 0;
    let mut tokens_por_archivo: Vec<u64> = Vec::with_capacity(n);

    for a in archivos {
        let t_a = estimar_tokens(&a.contenido);
        tokens_antes_total = tokens_antes_total.saturating_add(t_a);
        tokens_por_archivo.push(t_a);
    }

    // 1. Ranking BM25F+Coseno+RRF de archivos contra `consulta` (antes de segmentar AST perezosamente)
    let docs_busq: Vec<DocumentoBusqueda> = archivos
        .iter()
        .enumerate()
        .map(|(i, a)| {
            // Limitar extracto de indexacion a <= 16 KiB en fronteras UTF-8 para mantener latencia < 15 ms
            let texto_idx = truncar_utf8_seguro(&a.contenido, 16 * 1024).to_string();
            DocumentoBusqueda {
                id: i.to_string(),
                texto: texto_idx,
                titulo: Some(a.ruta.clone()),
                peso: 1.0,
            }
        })
        .collect();

    let mut relevancias = vec![0.0_f64; n];
    if !consulta.trim().is_empty() {
        let hits = buscar_hibrido(consulta, &docs_busq, n);
        let max_rrf = hits
            .iter()
            .map(|h| h.puntaje_rrf)
            .fold(0.0_f64, f64::max)
            .max(1e-9);
        for hit in hits {
            if let Ok(idx) = hit.id.parse::<usize>() {
                if idx < n {
                    let norm_rrf = (hit.puntaje_rrf / max_rrf).clamp(0.0, 1.0);
                    let score = (0.65 * norm_rrf + 0.35 * hit.coseno.clamp(0.0, 1.0)).clamp(0.0, 1.0);
                    relevancias[idx] = redondear_4(score);
                }
            }
        }
    } else {
        // Sin consulta explicita: ponderacion estructural uniforme por tamano relativo
        let max_tok = tokens_por_archivo.iter().copied().max().unwrap_or(1).max(1) as f64;
        for i in 0..n {
            relevancias[i] = redondear_4(((tokens_por_archivo[i] as f64) / max_tok).max(0.1));
        }
    }

    // Ordenar archivos por relevancia descendente, desempate determinista por ruta
    let mut orden_archivos: Vec<usize> = (0..n).collect();
    orden_archivos.sort_by(|&a, &b| {
        relevancias[b]
            .total_cmp(&relevancias[a])
            .then_with(|| archivos[a].ruta.cmp(&archivos[b].ruta))
    });

    // 2. Empaquetado bajo presupuesto estricto `presupuesto_tokens` (segmentando AST solo los candidatos que entran)
    let mut fragmentos: Vec<String> = Vec::new();
    let mut archivos_incluidos: Vec<ArchivoComprimidoMeta> = Vec::new();
    let mut tokens_usados: u64 = 0;

    // Presupuesto maximo para expandir un unico archivo completo cuando hay multiples archivos
    let tope_completo_unico = if n == 1 {
        presupuesto_tokens
    } else {
        (presupuesto_tokens / 3).max(96)
    };

    for (pos_rank, &idx) in orden_archivos.iter().enumerate() {
        let restante = presupuesto_tokens.saturating_sub(tokens_usados);
        if restante < 24 {
            break;
        }

        let archivo = &archivos[idx];
        let lang = LenguajeCompresor::desde_ruta(&archivo.ruta);
        let bloques = segmentar_archivo(&archivo.contenido, lang);
        let mut simbolos_archivo: Vec<String> = Vec::new();
        let mut vistos_sym: HashSet<String> = HashSet::new();
        for b in &bloques {
            if let Some(ref sym) = b.nombre_simbolo {
                if vistos_sym.insert(sym.clone()) {
                    simbolos_archivo.push(sym.clone());
                }
            }
        }
        let tiene_plegables = bloques.iter().any(BloqueCodigo::ahorra_lineas);

        // Construir esqueleto puro y esqueleto selectivo (expandiendo bloques simbolicos mas relevantes)
        let cuerpo_esqueleto_puro = renderizar_bloques(&bloques, &HashSet::new());
        let bloque_puro_fmt = formatear_bloque_archivo(&archivo.ruta, "esqueleto", &cuerpo_esqueleto_puro);
        let tok_puro = estimar_tokens(&bloque_puro_fmt);

        let bloque_completo_fmt = formatear_bloque_archivo(&archivo.ruta, "completo", &archivo.contenido);
        let tok_completo = estimar_tokens(&bloque_completo_fmt);

        // Decidir si cabe completo (archivos cortos o sin plegables) o si conviene esqueleto selectivo
        let preferir_completo = (!tiene_plegables && tok_completo <= restante)
            || (tok_completo <= 120 && tok_completo <= restante)
            || (pos_rank == 0
                && relevancias[idx] >= 0.55
                && tok_completo <= tope_completo_unico
                && tok_completo <= restante
                && !tiene_plegables);

        if preferir_completo {
            let extra_sep = if fragmentos.is_empty() { 0 } else { 1 };
            if tokens_usados + tok_completo + extra_sep <= presupuesto_tokens {
                fragmentos.push(bloque_completo_fmt);
                tokens_usados += tok_completo + extra_sep;
                archivos_incluidos.push(ArchivoComprimidoMeta {
                    ruta: archivo.ruta.clone(),
                    relevancia: relevancias[idx],
                    modo: "completo",
                    tokens_antes: tokens_por_archivo[idx],
                    tokens_despues: tok_completo,
                    simbolos_preservados: simbolos_archivo,
                });
                continue;
            }
        }

        // Modo esqueleto con expansion selectiva de los simbolos de mayor puntaje BM25F
        let presupuesto_archivo = if pos_rank == 0 {
            restante.min((presupuesto_tokens * 2) / 3).max(restante.min(180))
        } else {
            restante
        };

        let (cuerpo_elegido, modo_elegido) = if tok_puro <= restante {
            let expandidos = seleccionar_bloques_a_expandir(
                consulta,
                &bloques,
                presupuesto_archivo.saturating_sub(tok_puro),
            );
            let cuerpo_sel = renderizar_bloques(&bloques, &expandidos);
            let todos_expandidos = bloques
                .iter()
                .enumerate()
                .all(|(bi, b)| !b.ahorra_lineas() || expandidos.contains(&bi));
            if todos_expandidos && !tiene_plegables {
                (cuerpo_sel, "completo")
            } else {
                (cuerpo_sel, "esqueleto")
            }
        } else if pos_rank == 0 || restante >= 64 {
            // Recortar el esqueleto puro en fronteras seguras de linea para garantizar ajuste exacto
            let cabecera_len = estimar_tokens(&formatear_bloque_archivo(&archivo.ruta, "esqueleto", ""));
            let max_cuerpo_tok = restante.saturating_sub(cabecera_len + 4);
            let recortado = recortar_por_tokens(&cuerpo_esqueleto_puro, max_cuerpo_tok);
            if recortado.is_empty() {
                continue;
            }
            (recortado, "esqueleto")
        } else {
            continue;
        };

        let bloque_fmt = formatear_bloque_archivo(&archivo.ruta, modo_elegido, &cuerpo_elegido);
        let tok_bloque = estimar_tokens(&bloque_fmt);
        let extra_sep = if fragmentos.is_empty() { 0 } else { 1 };
        if tokens_usados + tok_bloque + extra_sep <= presupuesto_tokens {
            fragmentos.push(bloque_fmt);
            tokens_usados += tok_bloque + extra_sep;
            archivos_incluidos.push(ArchivoComprimidoMeta {
                ruta: archivo.ruta.clone(),
                relevancia: relevancias[idx],
                modo: modo_elegido,
                tokens_antes: tokens_por_archivo[idx],
                tokens_despues: tok_bloque,
                simbolos_preservados: simbolos_archivo,
            });
        }
    }

    let mut contexto_comprimido = fragmentos.join("\n\n");
    if estimar_tokens(&contexto_comprimido) > presupuesto_tokens {
        contexto_comprimido = recortar_por_tokens(&contexto_comprimido, presupuesto_tokens);
    }

    let tokens_despues = estimar_tokens(&contexto_comprimido);
    let ahorro_tokens_pct = if tokens_antes_total == 0 || tokens_despues >= tokens_antes_total {
        0.0
    } else {
        redondear_2(
            (((tokens_antes_total - tokens_despues) as f64) / (tokens_antes_total as f64)) * 100.0,
        )
    };

    let simbolos_totales_preservados: u64 = archivos_incluidos
        .iter()
        .map(|a| a.simbolos_preservados.len() as u64)
        .sum();

    let mut firma = String::with_capacity(256 + contexto_comprimido.len().min(4096));
    firma.push_str("esme-compresor-v3.31.0\n");
    firma.push_str(&format!(
        "in={tokens_antes_total}|out={tokens_despues}|budget={presupuesto_tokens}|files={}\n",
        archivos_incluidos.len()
    ));
    firma.push_str(&sha256_hex(contexto_comprimido.as_bytes()));
    let sha256 = sha256_hex(firma.as_bytes());

    Ok(ResultadoCompresionContexto {
        contexto_comprimido,
        tokens_antes: tokens_antes_total,
        tokens_despues,
        ahorro_tokens_pct,
        archivos_incluidos,
        simbolos_totales_preservados,
        sha256,
    })
}

fn formatear_bloque_archivo(ruta: &str, modo: &str, cuerpo: &str) -> String {
    format!("// === {ruta} ({modo}) ===\n{cuerpo}")
}

fn seleccionar_bloques_a_expandir(
    consulta: &str,
    bloques: &[BloqueCodigo],
    presupuesto_extra_tokens: u64,
) -> HashSet<usize> {
    let mut elegidos = HashSet::new();
    if consulta.trim().is_empty() || presupuesto_extra_tokens < 16 {
        return elegidos;
    }

    let candidatos: Vec<(usize, DocumentoBusqueda)> = bloques
        .iter()
        .enumerate()
        .filter(|(_, b)| !b.es_cabecera && b.ahorra_lineas())
        .map(|(idx, b)| {
            (
                idx,
                DocumentoBusqueda {
                    id: idx.to_string(),
                    texto: b.texto_completo(),
                    titulo: b.nombre_simbolo.clone(),
                    peso: 1.0,
                },
            )
        })
        .collect();

    if candidatos.is_empty() {
        return elegidos;
    }

    let docs: Vec<DocumentoBusqueda> = candidatos.into_iter().map(|(_, d)| d).collect();
    let hits = buscar_hibrido(consulta, &docs, docs.len().min(6));

    let mut usado: u64 = 0;
    // Expandir solo bloques con coincidencia real BM25 o coseno alto (maximo 2 simbolos por archivo para preservar compresion)
    for hit in hits.into_iter().take(2) {
        if hit.bm25 <= 0.0 && hit.coseno < 0.25 {
            continue;
        }
        if let Ok(bi) = hit.id.parse::<usize>() {
            if bi < bloques.len() {
                let costo_full = estimar_tokens(&bloques[bi].texto_completo());
                let costo_fold = estimar_tokens(&bloques[bi].texto_plegado());
                let delta = costo_full.saturating_sub(costo_fold);
                if usado + delta <= presupuesto_extra_tokens {
                    elegidos.insert(bi);
                    usado += delta;
                }
            }
        }
    }
    elegidos
}

fn renderizar_bloques(bloques: &[BloqueCodigo], expandidos: &HashSet<usize>) -> String {
    let mut partes: Vec<String> = Vec::with_capacity(bloques.len());
    for (idx, b) in bloques.iter().enumerate() {
        if b.es_cabecera || expandidos.contains(&idx) {
            partes.push(b.texto_completo());
        } else {
            partes.push(b.texto_plegado());
        }
    }
    partes.join("\n")
}

fn recortar_por_tokens(texto: &str, max_tokens: u64) -> String {
    if max_tokens == 0 {
        return String::new();
    }
    let max_chars = (max_tokens as usize).saturating_mul(4);
    if texto.chars().count() <= max_chars {
        return texto.to_string();
    }
    let aviso = "\n/* ... contexto recortado por presupuestoTokens */";
    let aviso_chars = aviso.chars().count();
    if max_chars <= aviso_chars + 4 {
        return texto.chars().take(max_chars).collect();
    }
    let limite = max_chars - aviso_chars;
    let mut out = String::new();
    let mut usados = 0usize;
    for linea in texto.lines() {
        let len_l = linea.chars().count() + usize::from(!out.is_empty());
        if usados + len_l > limite {
            break;
        }
        if !out.is_empty() {
            out.push('\n');
        }
        out.push_str(linea);
        usados += len_l;
    }
    if out.is_empty() {
        out = texto.chars().take(limite).collect();
    }
    out.push_str(aviso);
    out
}

fn segmentar_archivo(contenido: &str, lang: LenguajeCompresor) -> Vec<BloqueCodigo> {
    let lineas: Vec<&str> = contenido.lines().collect();
    if lineas.is_empty() {
        return Vec::new();
    }

    match lang {
        LenguajeCompresor::Python => segmentar_python(&lineas),
        LenguajeCompresor::TsJs | LenguajeCompresor::Rust => segmentar_llaves(&lineas, lang),
        LenguajeCompresor::Generico => segmentar_generico(&lineas),
    }
}

fn segmentar_generico(lineas: &[&str]) -> Vec<BloqueCodigo> {
    if lineas.len() <= 12 {
        return vec![BloqueCodigo {
            nombre_simbolo: None,
            es_cabecera: true,
            lineas_completas: lineas.iter().map(|s| (*s).to_string()).collect(),
            lineas_plegadas: lineas.iter().map(|s| (*s).to_string()).collect(),
        }];
    }
    let mut plegadas: Vec<String> = lineas[..6].iter().map(|s| (*s).to_string()).collect();
    let omitidas = lineas.len() - 8;
    plegadas.push(format!("/* ... {omitidas} lineas omitidas */"));
    for &l in &lineas[(lineas.len() - 2)..] {
        plegadas.push(l.to_string());
    }
    vec![BloqueCodigo {
        nombre_simbolo: None,
        es_cabecera: false,
        lineas_completas: lineas.iter().map(|s| (*s).to_string()).collect(),
        lineas_plegadas: plegadas,
    }]
}

fn segmentar_python(lineas: &[&str]) -> Vec<BloqueCodigo> {
    let n = lineas.len();
    let mut bloques: Vec<BloqueCodigo> = Vec::new();
    let mut i = 0;

    while i < n {
        let trimmed = lineas[i].trim_start();
        if es_cabecera_python(trimmed) {
            bloques.push(BloqueCodigo {
                nombre_simbolo: None,
                es_cabecera: true,
                lineas_completas: vec![lineas[i].to_string()],
                lineas_plegadas: vec![lineas[i].to_string()],
            });
            i += 1;
            continue;
        }

        // Capturar decoradores antes de def/class
        let start_deco = i;
        while i < n && lineas[i].trim_start().starts_with('@') {
            i += 1;
        }
        if i < n {
            if let Some(simbolo) = detectar_declaracion_python(lineas[i].trim_start()) {
                let base_indent = contar_indent(lineas[i]);
                let mut sig_end = i;
                while sig_end + 1 < n && !lineas[sig_end].trim_end().ends_with(':') {
                    sig_end += 1;
                }
                let mut j = sig_end + 1;
                while j < n {
                    let t = lineas[j].trim();
                    if t.is_empty() || t.starts_with('#') {
                        j += 1;
                        continue;
                    }
                    if contar_indent(lineas[j]) <= base_indent {
                        break;
                    }
                    j += 1;
                }
                // Quitar lineas vacias finales del bloque para no comerselas
                while j > sig_end + 1 && lineas[j - 1].trim().is_empty() {
                    j -= 1;
                }

                let completas: Vec<String> = lineas[start_deco..j]
                    .iter()
                    .map(|s| (*s).to_string())
                    .collect();
                let cuerpo_len = j.saturating_sub(sig_end + 1);
                let plegadas = if cuerpo_len >= 2 {
                    let mut p: Vec<String> = lineas[start_deco..=sig_end]
                        .iter()
                        .map(|s| (*s).to_string())
                        .collect();
                    let pad = " ".repeat(base_indent + 4);
                    p.push(format!("{pad}/* ... {cuerpo_len} lineas omitidas */"));
                    p
                } else {
                    completas.clone()
                };

                bloques.push(BloqueCodigo {
                    nombre_simbolo: Some(simbolo),
                    es_cabecera: false,
                    lineas_completas: completas,
                    lineas_plegadas: plegadas,
                });
                i = j;
                continue;
            }
        }

        // Linea normal no asociada a def/class (incluyendo decoradores huerfanos)
        let fin_norm = (i + 1).min(n);
        for &l in &lineas[start_deco..fin_norm] {
            if !l.trim().is_empty() {
                bloques.push(BloqueCodigo {
                    nombre_simbolo: None,
                    es_cabecera: true,
                    lineas_completas: vec![l.to_string()],
                    lineas_plegadas: vec![l.to_string()],
                });
            }
        }
        i = fin_norm;
    }

    bloques
}

fn segmentar_llaves(lineas: &[&str], lang: LenguajeCompresor) -> Vec<BloqueCodigo> {
    let n = lineas.len();
    let mut bloques: Vec<BloqueCodigo> = Vec::new();
    let mut i = 0;

    while i < n {
        let trimmed = lineas[i].trim_start();
        if trimmed.is_empty() {
            i += 1;
            continue;
        }

        // Conservar imports / use / mod / type / interface / export type
        if es_cabecera_llaves(trimmed, lang) {
            let start = i;
            // Si es un bloque `interface` o `type` o `import { ... }` multilinea, conservar completo como cabecera
            let (mut delta, mut vio_llave) = contar_delta_llaves_linea(lineas[i]);
            i += 1;
            while i < n && delta > 0 {
                let (d, v) = contar_delta_llaves_linea(lineas[i]);
                delta += d;
                vio_llave |= v;
                i += 1;
            }
            // Tambien capturar imports multilinea terminados en `;` si no tuvieron llave abierta pendiente
            if !vio_llave && (trimmed.starts_with("import ") || trimmed.starts_with("export {")) {
                while i < n && !lineas[i - 1].contains(';') && !lineas[i - 1].contains(" from ") {
                    i += 1;
                }
            }
            let nombre_tipo = extraer_nombre_tipo_o_cabecera(trimmed, lang);
            let cols: Vec<String> = lineas[start..i].iter().map(|s| (*s).to_string()).collect();
            bloques.push(BloqueCodigo {
                nombre_simbolo: nombre_tipo,
                es_cabecera: true,
                lineas_completas: cols.clone(),
                lineas_plegadas: cols,
            });
            continue;
        }

        if let Some(simbolo) = detectar_declaracion_llaves(trimmed, lang) {
            let start = i;
            let mut depth: i32 = 0;
            let mut vio_llave = false;
            let mut linea_apertura = start;
            let mut j = start;

            while j < n {
                let (d, v) = contar_delta_llaves_linea(lineas[j]);
                if !vio_llave && v {
                    vio_llave = true;
                    linea_apertura = j;
                }
                depth += d;
                j += 1;
                if vio_llave && depth <= 0 {
                    break;
                }
                if !vio_llave && lineas[j - 1].trim_end().ends_with(';') {
                    break;
                }
            }

            let completas: Vec<String> = lineas[start..j].iter().map(|s| (*s).to_string()).collect();
            let plegadas = if vio_llave && j > linea_apertura + 3 {
                let omitidas = j - linea_apertura - 2;
                let mut p: Vec<String> = lineas[start..=linea_apertura]
                    .iter()
                    .map(|s| (*s).to_string())
                    .collect();
                let indent = " ".repeat(contar_indent(lineas[start]) + 2);
                p.push(format!("{indent}/* ... {omitidas} lineas omitidas */"));
                p.push(lineas[j - 1].to_string());
                p
            } else {
                completas.clone()
            };

            bloques.push(BloqueCodigo {
                nombre_simbolo: Some(simbolo),
                es_cabecera: false,
                lineas_completas: completas,
                lineas_plegadas: plegadas,
            });
            i = j;
            continue;
        }

        // Otras lineas sueltas (constantes/comentarios de modulo): mantener si son breves
        let start = i;
        i += 1;
        while i < n
            && !lineas[i].trim().is_empty()
            && !es_cabecera_llaves(lineas[i].trim_start(), lang)
            && detectar_declaracion_llaves(lineas[i].trim_start(), lang).is_none()
        {
            i += 1;
        }
        let completas: Vec<String> = lineas[start..i].iter().map(|s| (*s).to_string()).collect();
        let plegadas = if completas.len() > 6 {
            let omitidas = completas.len() - 2;
            vec![
                completas[0].clone(),
                format!("/* ... {omitidas} lineas omitidas */"),
                completas[completas.len() - 1].clone(),
            ]
        } else {
            completas.clone()
        };
        bloques.push(BloqueCodigo {
            nombre_simbolo: None,
            es_cabecera: false,
            lineas_completas: completas,
            lineas_plegadas: plegadas,
        });
    }

    bloques
}

fn contar_indent(linea: &str) -> usize {
    linea
        .chars()
        .take_while(|&c| c == ' ' || c == '\t')
        .map(|c| if c == '\t' { 4 } else { 1 })
        .sum()
}

fn truncar_utf8_seguro(s: &str, max_bytes: usize) -> &str {
    if s.len() <= max_bytes {
        return s;
    }
    let mut fin = max_bytes;
    while fin > 0 && !s.is_char_boundary(fin) {
        fin -= 1;
    }
    &s[..fin]
}

fn contar_delta_llaves_linea(linea: &str) -> (i32, bool) {
    let bytes = linea.as_bytes();
    let len = bytes.len();
    let mut i = 0;
    let mut delta = 0i32;
    let mut vio_apertura = false;

    while i < len {
        let b = bytes[i];
        if b == b'/' && i + 1 < len && bytes[i + 1] == b'/' {
            break;
        }
        if b == b'/' && i + 1 < len && bytes[i + 1] == b'*' {
            i += 2;
            while i + 1 < len && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(len);
            continue;
        }
        if b == b'"' || b == b'\'' || b == b'`' {
            // En Rust evitar confundir lifetimes `'a` con char literals
            if b == b'\'' && (i + 2 >= len || bytes[i + 2] != b'\'') {
                i += 1;
                continue;
            }
            let q = b;
            i += 1;
            while i < len {
                if bytes[i] == b'\\' && i + 1 < len {
                    i += 2;
                } else if bytes[i] == q {
                    i += 1;
                    break;
                } else {
                    i += 1;
                }
            }
            continue;
        }
        if b == b'{' {
            delta += 1;
            vio_apertura = true;
        } else if b == b'}' {
            delta -= 1;
        }
        i += 1;
    }

    (delta, vio_apertura)
}

fn es_cabecera_python(trimmed: &str) -> bool {
    trimmed.starts_with("import ") || trimmed.starts_with("from ")
}

fn detectar_declaracion_python(trimmed: &str) -> Option<String> {
    let cur = trimmed
        .strip_prefix("async ")
        .map(str::trim_start)
        .unwrap_or(trimmed);
    if let Some(rest) = cur.strip_prefix("def ") {
        return extraer_ident(rest);
    }
    if let Some(rest) = cur.strip_prefix("class ") {
        return extraer_ident(rest);
    }
    None
}

fn es_cabecera_llaves(trimmed: &str, lang: LenguajeCompresor) -> bool {
    match lang {
        LenguajeCompresor::TsJs => {
            trimmed.starts_with("import ")
                || trimmed.starts_with("export type ")
                || trimmed.starts_with("export interface ")
                || trimmed.starts_with("interface ")
                || trimmed.starts_with("type ")
        }
        LenguajeCompresor::Rust => {
            let cur = quitar_vis_rust(trimmed);
            cur.starts_with("use ")
                || cur.starts_with("mod ")
                || cur.starts_with("type ")
                || cur.starts_with("struct ")
                || cur.starts_with("enum ")
                || cur.starts_with("trait ")
        }
        _ => false,
    }
}

fn extraer_nombre_tipo_o_cabecera(trimmed: &str, lang: LenguajeCompresor) -> Option<String> {
    match lang {
        LenguajeCompresor::TsJs => {
            let cur = trimmed
                .strip_prefix("export ")
                .map(str::trim_start)
                .unwrap_or(trimmed);
            for kw in ["interface ", "type "] {
                if let Some(rest) = cur.strip_prefix(kw) {
                    return extraer_ident(rest);
                }
            }
            None
        }
        LenguajeCompresor::Rust => {
            let cur = quitar_vis_rust(trimmed);
            for kw in ["struct ", "enum ", "trait ", "type "] {
                if let Some(rest) = cur.strip_prefix(kw) {
                    return extraer_ident(rest);
                }
            }
            None
        }
        _ => None,
    }
}

fn detectar_declaracion_llaves(trimmed: &str, lang: LenguajeCompresor) -> Option<String> {
    match lang {
        LenguajeCompresor::TsJs => {
            let mut cur = trimmed;
            for pref in ["export ", "default ", "abstract ", "async "] {
                if let Some(r) = cur.strip_prefix(pref) {
                    cur = r.trim_start();
                }
            }
            for kw in ["function ", "class ", "enum "] {
                if let Some(rest) = cur.strip_prefix(kw) {
                    return extraer_ident(rest);
                }
            }
            for kw in ["const ", "let "] {
                if let Some(rest) = cur.strip_prefix(kw) {
                    if rest.contains("=>") || rest.contains("function") {
                        return extraer_ident(rest);
                    }
                }
            }
            None
        }
        LenguajeCompresor::Rust => {
            let mut cur = quitar_vis_rust(trimmed);
            for pref in ["async ", "const "] {
                if let Some(r) = cur.strip_prefix(pref) {
                    cur = r.trim_start();
                }
            }
            if let Some(rest) = cur.strip_prefix("fn ") {
                return extraer_ident(rest);
            }
            if let Some(rest) = cur.strip_prefix("impl") {
                if rest.starts_with([' ', '<']) {
                    // Extraer nombre principal del impl
                    let limpio = rest.trim_start();
                    if let Some(after_gen) = limpio.strip_prefix('<') {
                        if let Some(close) = after_gen.find('>') {
                            return extraer_ident(&after_gen[close + 1..]);
                        }
                    }
                    return extraer_ident(limpio);
                }
            }
            None
        }
        _ => None,
    }
}

fn quitar_vis_rust(s: &str) -> &str {
    let t = s.trim_start();
    if let Some(rest) = t.strip_prefix("pub") {
        let rt = rest.trim_start();
        if let Some(after) = rt.strip_prefix('(') {
            if let Some(close) = after.find(')') {
                return after[close + 1..].trim_start();
            }
        }
        if rest.starts_with([' ', '\t']) {
            return rt;
        }
    }
    t
}

fn extraer_ident(s: &str) -> Option<String> {
    let t = s.trim_start().trim_start_matches('*').trim_start();
    let mut chars = t.chars();
    let first = chars.next()?;
    if !(first.is_ascii_alphabetic() || first == '_' || first == '$') {
        return None;
    }
    let mut out = String::new();
    out.push(first);
    for c in chars {
        if c.is_ascii_alphanumeric() || c == '_' || c == '$' {
            out.push(c);
        } else {
            break;
        }
    }
    Some(out)
}

fn redondear_2(v: f64) -> f64 {
    if v.is_finite() {
        (v * 100.0).round() / 100.0
    } else {
        0.0
    }
}

fn redondear_4(v: f64) -> f64 {
    if v.is_finite() {
        (v * 10_000.0).round() / 10_000.0
    } else {
        0.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn generar_ts_largo(nombre_relevante: &str) -> String {
        let mut s = String::from(
            "import { sha256 } from './sha256.js';\nexport interface ConfigPareto { k: number; }\n",
        );
        for i in 0..8 {
            s.push_str(&format!(
                "export function auxiliarIrrelevante{i}(n: number): number {{\n"
            ));
            for j in 0..14 {
                s.push_str(&format!("  const paso_{j} = n + {j} * 2;\n"));
            }
            s.push_str("  return n;\n}\n");
        }
        s.push_str(&format!(
            "export function {nombre_relevante}(nodos: number[]): number {{\n  const pareto = nodos.filter((x) => x > 0);\n  return pareto.length;\n}}\n"
        ));
        s
    }

    #[test]
    fn compresor_ahorra_mas_del_50_pct_y_preserva_simbolos_y_presupuesto() {
        let archivos = vec![
            ArchivoCompresorEntrada {
                ruta: "src/mcts_pareto.ts".into(),
                contenido: generar_ts_largo("evaluarFronteraPareto"),
            },
            ArchivoCompresorEntrada {
                ruta: "src/util_extra.ts".into(),
                contenido: generar_ts_largo("formatearFecha"),
            },
        ];

        let res = comprimir_contexto_codigo("frontera pareto mcts", 600, &archivos)
            .expect("compresion valida");

        assert!(res.tokens_despues <= 600);
        assert!(res.ahorro_tokens_pct >= 50.0, "ahorro insuficiente: {}", res.ahorro_tokens_pct);
        assert!(res.contexto_comprimido.contains("lineas omitidas"));
        assert!(res.contexto_comprimido.contains("evaluarFronteraPareto"));
        assert!(res.contexto_comprimido.contains("ConfigPareto"));
        assert_eq!(res.archivos_incluidos[0].ruta, "src/mcts_pareto.ts");
        assert!(res.simbolos_totales_preservados >= 10);
        assert_eq!(res.sha256.len(), 64);
    }

    #[test]
    fn compresor_soporta_python_y_rust_con_utf8_multibyte() {
        let py = "import math\n\ndef relevante_pareto(xs):\n    # cálculo rápido 🚀\n    return sum(xs)\n\ndef relleno_largo(n):\n"
            .to_string()
            + &(0..20)
                .map(|i| format!("    v{i} = n + {i}\n"))
                .collect::<String>()
            + "    return n\n";

        let rs = "use std::io;\npub struct Motor;\npub fn calcular_ucb1(q: f64, n: f64) -> f64 {\n    q / n\n}\npub fn ruido() {\n"
            .to_string()
            + &(0..20)
                .map(|i| format!("    let x_{i} = {i};\n"))
                .collect::<String>()
            + "}\n";

        let res = comprimir_contexto_codigo(
            "pareto ucb1",
            320,
            &[
                ArchivoCompresorEntrada {
                    ruta: "algo.py".into(),
                    contenido: py,
                },
                ArchivoCompresorEntrada {
                    ruta: "motor.rs".into(),
                    contenido: rs,
                },
            ],
        )
        .expect("py+rs comprimido");

        assert!(res.tokens_despues <= 320);
        assert!(res.contexto_comprimido.contains("relevante_pareto"));
        assert!(res.contexto_comprimido.contains("calcular_ucb1"));
        assert!(res.contexto_comprimido.contains("lineas omitidas"));
    }

    #[test]
    fn compresor_valida_presupuesto_y_limites_antidos() {
        let arch = ArchivoCompresorEntrada {
            ruta: "a.ts".into(),
            contenido: "export const a = 1;".into(),
        };
        assert!(comprimir_contexto_codigo("a", 64, std::slice::from_ref(&arch)).is_err());
        assert!(comprimir_contexto_codigo("a", 100_000, std::slice::from_ref(&arch)).is_err());

        let demasiados: Vec<ArchivoCompresorEntrada> = (0..65)
            .map(|i| ArchivoCompresorEntrada {
                ruta: format!("f{i}.ts"),
                contenido: "export const x = 1;".into(),
            })
            .collect();
        assert!(comprimir_contexto_codigo("x", 1024, &demasiados).is_err());

        let vacio = comprimir_contexto_codigo("x", 1024, &[]).unwrap();
        assert_eq!(vacio.tokens_antes, 0);
        assert_eq!(vacio.tokens_despues, 0);
    }

    #[test]
    fn compresor_respeta_presupuesto_minimo_128_sin_panic_en_archivo_enorme() {
        let enorme = generar_ts_largo("funcionObjetivo").repeat(8);
        let res = comprimir_contexto_codigo(
            "funcionObjetivo",
            128,
            &[ArchivoCompresorEntrada {
                ruta: "src/enorme.ts".into(),
                contenido: enorme,
            }],
        )
        .expect("debe ajustarse a 128 tokens");
        assert!(res.tokens_despues <= 128);
        assert!(res.ahorro_tokens_pct > 90.0);
        assert!(!res.contexto_comprimido.is_empty());
    }

    #[test]
    fn compresor_consulta_vacia_y_determinismo_sha256() {
        let archivos = vec![
            ArchivoCompresorEntrada {
                ruta: "src/uno.ts".into(),
                contenido: generar_ts_largo("alpha"),
            },
            ArchivoCompresorEntrada {
                ruta: "src/dos.ts".into(),
                contenido: generar_ts_largo("beta"),
            },
        ];
        let r1 = comprimir_contexto_codigo("", 800, &archivos).unwrap();
        let r2 = comprimir_contexto_codigo("", 800, &archivos).unwrap();
        assert_eq!(r1, r2);
        assert!(r1.tokens_despues <= 800);
        assert!(!r1.archivos_incluidos.is_empty());
    }

    #[test]
    fn compresor_rechaza_ruta_control_y_archivo_mayor_128kb() {
        assert!(comprimir_contexto_codigo(
            "q",
            512,
            &[ArchivoCompresorEntrada {
                ruta: "src/bad\n.ts".into(),
                contenido: "export const x = 1;".into(),
            }]
        )
        .is_err());

        assert!(comprimir_contexto_codigo(
            "q",
            512,
            &[ArchivoCompresorEntrada {
                ruta: "   ".into(),
                contenido: "export const x = 1;".into(),
            }]
        )
        .is_err());

        let grande = "a".repeat(MAX_BYTES_ARCHIVO_COMPRESOR + 1);
        assert!(comprimir_contexto_codigo(
            "q",
            512,
            &[ArchivoCompresorEntrada {
                ruta: "src/big.ts".into(),
                contenido: grande,
            }]
        )
        .is_err());
    }

    #[test]
    fn compresor_mantiene_archivos_pequenos_en_modo_completo() {
        let archivos = vec![ArchivoCompresorEntrada {
            ruta: "src/tiny.ts".into(),
            contenido: "export const VERSION = '3.31.0';\nexport function ok() { return true; }\n".into(),
        }];
        let res = comprimir_contexto_codigo("version ok", 1024, &archivos).unwrap();
        assert_eq!(res.archivos_incluidos.len(), 1);
        assert_eq!(res.archivos_incluidos[0].modo, "completo");
        assert!(res.contexto_comprimido.contains("3.31.0"));
    }

    #[test]
    fn compresor_redteam_rechaza_traversal_absolutas_windows_y_segmentos_vacios() {
        let rutas_prohibidas = [
            "../etc/passwd",
            "src/../etc/passwd",
            "/etc/passwd",
            "/home/u/.ssh/id_rsa",
            "/Users/u/secret.ts",
            "sub/home/u/x.ts",
            "C:\\Windows\\win.ini",
            "C:/Windows/win.ini",
            "~/secret.ts",
            "src\\a.ts",
            "src//a.ts",
            "src/a.ts/",
            "./src/a.ts",
            " src/a.ts",
            "src/a.ts\x00",
        ];
        for ruta in rutas_prohibidas {
            let res = comprimir_contexto_codigo(
                "x",
                512,
                &[ArchivoCompresorEntrada {
                    ruta: ruta.into(),
                    contenido: "export const x = 1;".into(),
                }],
            );
            assert!(res.is_err(), "debio rechazar ruta prohibida: {ruta:?}");
        }
    }
}
