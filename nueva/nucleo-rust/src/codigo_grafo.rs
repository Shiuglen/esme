//! Analizador estatico de grafo de codigo en Rust puro `std` (0 crates externos, 0 `unsafe`):
//! - Parseo lexico limpio para TypeScript, JavaScript, Python y Rust
//! - Extraccion de simbolos (`fn`, `function`, `class`, `struct`, `def`, `export`, etc.)
//! - Resolucion relativa de imports (`aristas`)
//! - Deteccion de ciclos mediante Tarjan SCC (`ciclos`)
//! - Complejidad ciclomatica, mapa de impacto transitivo (`impacto`) y `hotspots` de riesgo
//! - Sello criptografico determinista `sha256`

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};

use crate::sha256::sha256_hex;

pub const MAX_ARCHIVOS_GRAFO_CODIGO: usize = 250;
pub const MAX_BYTES_ARCHIVO_CODIGO: usize = 128 * 1024;
const MAX_SIMBOLOS_POR_ARCHIVO: usize = 256;
const MAX_IMPORTS_POR_ARCHIVO: usize = 256;
const MAX_HOTSPOTS: usize = 24;

#[derive(Debug, Clone)]
pub struct ArchivoCodigoEntrada {
    pub ruta: String,
    pub contenido: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArchivoCodigoAnalizado {
    pub ruta: String,
    pub lenguaje: String,
    pub lineas: u64,
    pub simbolos: Vec<String>,
    pub imports: Vec<String>,
    pub complejidad_ciclomatica: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct AristaCodigo {
    pub origen: String,
    pub destino: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct HotspotCodigo {
    pub ruta: String,
    pub puntaje_riesgo: f64,
    pub motivo: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResultadoGrafoCodigo {
    pub archivos: Vec<ArchivoCodigoAnalizado>,
    pub aristas: Vec<AristaCodigo>,
    pub ciclos: Vec<Vec<String>>,
    pub hotspots: Vec<HotspotCodigo>,
    pub impacto: BTreeMap<String, Vec<String>>,
    pub sha256: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum LenguajeCodigo {
    TypeScript,
    JavaScript,
    Python,
    Rust,
    Sql,
    Json,
    Desconocido,
}

impl LenguajeCodigo {
    fn desde_ruta(ruta: &str) -> Self {
        let lower = ruta.to_ascii_lowercase();
        if lower.ends_with(".ts")
            || lower.ends_with(".tsx")
            || lower.ends_with(".mts")
            || lower.ends_with(".cts")
        {
            Self::TypeScript
        } else if lower.ends_with(".js")
            || lower.ends_with(".jsx")
            || lower.ends_with(".mjs")
            || lower.ends_with(".cjs")
        {
            Self::JavaScript
        } else if lower.ends_with(".py") || lower.ends_with(".pyw") {
            Self::Python
        } else if lower.ends_with(".rs") {
            Self::Rust
        } else if lower.ends_with(".sql") {
            Self::Sql
        } else if lower.ends_with(".json") {
            Self::Json
        } else {
            Self::Desconocido
        }
    }

    fn nombre(self) -> &'static str {
        match self {
            Self::TypeScript => "typescript",
            Self::JavaScript => "javascript",
            Self::Python => "python",
            Self::Rust => "rust",
            Self::Sql => "sql",
            Self::Json => "json",
            Self::Desconocido => "desconocido",
        }
    }
}

pub fn analizar_grafo_codigo(
    entradas: &[ArchivoCodigoEntrada],
) -> Result<ResultadoGrafoCodigo, String> {
    if entradas.len() > MAX_ARCHIVOS_GRAFO_CODIGO {
        return Err(format!(
            "numero de archivos ({}) excede el limite maximo de {}",
            entradas.len(),
            MAX_ARCHIVOS_GRAFO_CODIGO
        ));
    }

    for entrada in entradas {
        if entrada.contenido.len() > MAX_BYTES_ARCHIVO_CODIGO {
            return Err(format!(
                "archivo '{}' excede el limite de {} bytes",
                entrada.ruta, MAX_BYTES_ARCHIVO_CODIGO
            ));
        }
    }

    let n = entradas.len();
    let mut rutas_norm: Vec<String> = Vec::with_capacity(n);
    let mut indice_por_norm: HashMap<String, usize> = HashMap::with_capacity(n);
    let mut archivos: Vec<ArchivoCodigoAnalizado> = Vec::with_capacity(n);
    let mut lenguajes: Vec<LenguajeCodigo> = Vec::with_capacity(n);

    for (idx, entrada) in entradas.iter().enumerate() {
        let norm = normalizar_ruta_relativa(&entrada.ruta);
        indice_por_norm.entry(norm.clone()).or_insert(idx);
        rutas_norm.push(norm);

        let lang = LenguajeCodigo::desde_ruta(&entrada.ruta);
        lenguajes.push(lang);

        let lineas = if entrada.contenido.is_empty() {
            0
        } else {
            entrada.contenido.lines().count() as u64
        };
        let sin_comentarios = limpiar_comentarios(&entrada.contenido, lang);
        let sin_cadenas = reemplazar_cadenas_por_espacios(&sin_comentarios, lang);

        let simbolos = extraer_simbolos(&sin_cadenas, lang);
        let imports = extraer_imports(&sin_comentarios, lang);
        let complejidad = calcular_complejidad_ciclomatica(&sin_cadenas, lang);

        archivos.push(ArchivoCodigoAnalizado {
            ruta: entrada.ruta.clone(),
            lenguaje: lang.nombre().to_string(),
            lineas,
            simbolos,
            imports,
            complejidad_ciclomatica: complejidad,
        });
    }

    // Construir indice por sufijos/stems para resolucion de Python y Rust `crate::`
    let mut raices_rust: Vec<String> = Vec::new();
    for (idx, norm) in rutas_norm.iter().enumerate() {
        if lenguajes[idx] == LenguajeCodigo::Rust
            && (norm == "main.rs"
                || norm == "lib.rs"
                || norm.ends_with("/main.rs")
                || norm.ends_with("/lib.rs"))
        {
            raices_rust.push(dir_padre(norm).to_string());
        }
    }

    // Resolver aristas dirigidas (origen importa destino)
    let mut adj: Vec<Vec<usize>> = vec![Vec::new(); n];
    let mut rev_adj: Vec<Vec<usize>> = vec![Vec::new(); n];
    let mut aristas_set: BTreeSet<(usize, usize)> = BTreeSet::new();

    for i in 0..n {
        let origen_norm = &rutas_norm[i];
        let lang = lenguajes[i];
        for imp in &archivos[i].imports {
            if let Some(dest_idx) =
                resolver_import(origen_norm, imp, lang, &indice_por_norm, &rutas_norm, &raices_rust)
            {
                if dest_idx != i && aristas_set.insert((i, dest_idx)) {
                    adj[i].push(dest_idx);
                    rev_adj[dest_idx].push(i);
                }
            }
        }
    }

    let mut aristas: Vec<AristaCodigo> = aristas_set
        .iter()
        .map(|&(u, v)| AristaCodigo {
            origen: archivos[u].ruta.clone(),
            destino: archivos[v].ruta.clone(),
        })
        .collect();
    aristas.sort();

    // Detectar ciclos reales usando Tarjan SCC (componentes fuertemente conexas >= 2 nodos)
    let sccs = tarjan_scc(n, &adj);
    let mut en_ciclo = vec![false; n];
    let mut ciclos: Vec<Vec<String>> = Vec::new();
    for comp in sccs {
        if comp.len() >= 2 {
            for &idx in &comp {
                en_ciclo[idx] = true;
            }
            let mut rutas_ciclo: Vec<String> =
                comp.iter().map(|&idx| archivos[idx].ruta.clone()).collect();
            rutas_ciclo.sort();
            ciclos.push(rutas_ciclo);
        }
    }
    ciclos.sort();

    // Mapa de impacto transitivo: al cambiar archivo X, que archivos dependen de X (BFS en rev_adj)
    let mut impacto: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut fan_in_transitivo = vec![0usize; n];
    for i in 0..n {
        let mut visitado = vec![false; n];
        visitado[i] = true;
        let mut cola = VecDeque::new();
        cola.push_back(i);
        let mut afectados: Vec<String> = Vec::new();
        while let Some(u) = cola.pop_front() {
            for &dep in &rev_adj[u] {
                if !visitado[dep] {
                    visitado[dep] = true;
                    afectados.push(archivos[dep].ruta.clone());
                    cola.push_back(dep);
                }
            }
        }
        afectados.sort();
        fan_in_transitivo[i] = afectados.len();
        impacto.insert(archivos[i].ruta.clone(), afectados);
    }

    // Calcular hotspots ordenados por riesgo arquitectonico
    let max_fan_in = fan_in_transitivo.iter().copied().max().unwrap_or(1).max(1) as f64;
    let mut hotspots: Vec<(usize, HotspotCodigo)> = Vec::with_capacity(n);
    for i in 0..n {
        let cc = archivos[i].complejidad_ciclomatica;
        let lineas = archivos[i].lineas;
        let deps_trans = fan_in_transitivo[i];
        let deps_sal = adj[i].len();

        let f_cc = ((cc as f64) / 40.0).min(1.0);
        let f_fan = ((deps_trans as f64) / max_fan_in).min(1.0)
            * if deps_trans > 0 { 1.0 } else { 0.0 };
        let f_lin = ((lineas as f64) / 400.0).min(1.0);
        let f_ciclo = if en_ciclo[i] { 1.0 } else { 0.0 };
        let f_acopl = ((deps_sal as f64) / 12.0).min(1.0);

        let raw_score =
            0.38 * f_cc + 0.28 * f_fan + 0.14 * f_lin + 0.12 * f_ciclo + 0.08 * f_acopl;
        let puntaje_riesgo = ((raw_score.clamp(0.0, 1.0) * 100.0) * 100.0).round() / 100.0;

        let mut razones: Vec<String> = Vec::new();
        razones.push(format!("complejidad ciclomatica {cc}"));
        if deps_trans > 0 {
            razones.push(format!("{deps_trans} dependientes transitivos"));
        }
        if en_ciclo[i] {
            razones.push("participa en ciclo de dependencias".to_string());
        }
        if lineas >= 250 {
            razones.push(format!("{lineas} lineas"));
        }

        hotspots.push((
            i,
            HotspotCodigo {
                ruta: archivos[i].ruta.clone(),
                puntaje_riesgo,
                motivo: razones.join(", "),
            },
        ));
    }

    hotspots.sort_by(|(ia, a), (ib, b)| {
        b.puntaje_riesgo
            .total_cmp(&a.puntaje_riesgo)
            .then_with(|| {
                archivos[*ib]
                    .complejidad_ciclomatica
                    .cmp(&archivos[*ia].complejidad_ciclomatica)
            })
            .then_with(|| a.ruta.cmp(&b.ruta))
    });
    let hotspots_top: Vec<HotspotCodigo> = hotspots
        .into_iter()
        .take(MAX_HOTSPOTS)
        .map(|(_, h)| h)
        .collect();

    // Sello criptografico determinista del grafo analizado
    let mut firma = String::with_capacity(256 + n * 80);
    firma.push_str("esme-codigo-grafo-v3.29.0\n");
    let mut orden_canon: Vec<usize> = (0..n).collect();
    orden_canon.sort_by(|&a, &b| archivos[a].ruta.cmp(&archivos[b].ruta));
    for idx in orden_canon {
        let hash_cont = sha256_hex(entradas[idx].contenido.as_bytes());
        firma.push_str(&archivos[idx].ruta);
        firma.push('|');
        firma.push_str(&hash_cont);
        firma.push('|');
        firma.push_str(&archivos[idx].complejidad_ciclomatica.to_string());
        firma.push('\n');
    }
    for arista in &aristas {
        firma.push_str(&arista.origen);
        firma.push_str("->");
        firma.push_str(&arista.destino);
        firma.push('\n');
    }
    let sha256 = sha256_hex(firma.as_bytes());

    Ok(ResultadoGrafoCodigo {
        archivos,
        aristas,
        ciclos,
        hotspots: hotspots_top,
        impacto,
        sha256,
    })
}

fn normalizar_ruta_relativa(ruta: &str) -> String {
    let mut segmentos: Vec<&str> = Vec::new();
    for parte in ruta.split(['/', '\\']) {
        match parte {
            "" | "." => {}
            ".." => {
                segmentos.pop();
            }
            seg => segmentos.push(seg),
        }
    }
    segmentos.join("/")
}

fn dir_padre(norm_path: &str) -> &str {
    match norm_path.rfind('/') {
        Some(pos) => &norm_path[..pos],
        None => "",
    }
}

fn unir_ruta_relativa(base_dir: &str, rel: &str) -> String {
    let combinada = if base_dir.is_empty() {
        rel.to_string()
    } else {
        format!("{base_dir}/{rel}")
    };
    normalizar_ruta_relativa(&combinada)
}

fn limpiar_comentarios(codigo: &str, lang: LenguajeCodigo) -> String {
    let chars: Vec<char> = codigo.chars().collect();
    let len = chars.len();
    let mut out = String::with_capacity(codigo.len());
    let mut i = 0;

    let soporta_c_style = matches!(
        lang,
        LenguajeCodigo::TypeScript | LenguajeCodigo::JavaScript | LenguajeCodigo::Rust
    );
    let soporta_py = lang == LenguajeCodigo::Python;

    while i < len {
        let ch = chars[i];

        // Preservar literales de cadena intactos para extraer imports
        if ch == '"' || ch == '\'' || (soporta_c_style && ch == '`') {
            // Triple comilla en Python (docstrings / multilinea)
            if soporta_py && i + 2 < len && chars[i + 1] == ch && chars[i + 2] == ch {
                out.push(' ');
                i += 3;
                while i < len {
                    if i + 2 < len && chars[i] == ch && chars[i + 1] == ch && chars[i + 2] == ch {
                        i += 3;
                        break;
                    }
                    if chars[i] == '\n' {
                        out.push('\n');
                    }
                    i += 1;
                }
                continue;
            }
            let quote = ch;
            out.push(quote);
            i += 1;
            while i < len {
                let c = chars[i];
                out.push(c);
                i += 1;
                if c == '\\' && i < len {
                    out.push(chars[i]);
                    i += 1;
                } else if c == quote || (c == '\n' && quote != '`') {
                    break;
                }
            }
            continue;
        }

        if soporta_c_style && ch == '/' && i + 1 < len {
            if chars[i + 1] == '/' {
                i += 2;
                while i < len && chars[i] != '\n' {
                    i += 1;
                }
                continue;
            }
            if chars[i + 1] == '*' {
                i += 2;
                let mut profundidad = 1usize;
                while i < len && profundidad > 0 {
                    if lang == LenguajeCodigo::Rust
                        && i + 1 < len
                        && chars[i] == '/'
                        && chars[i + 1] == '*'
                    {
                        profundidad += 1;
                        i += 2;
                    } else if i + 1 < len && chars[i] == '*' && chars[i + 1] == '/' {
                        profundidad -= 1;
                        i += 2;
                    } else {
                        if chars[i] == '\n' {
                            out.push('\n');
                        }
                        i += 1;
                    }
                }
                out.push(' ');
                continue;
            }
        }

        if soporta_py && ch == '#' {
            i += 1;
            while i < len && chars[i] != '\n' {
                i += 1;
            }
            continue;
        }

        out.push(ch);
        i += 1;
    }
    out
}

fn reemplazar_cadenas_por_espacios(codigo: &str, lang: LenguajeCodigo) -> String {
    let chars: Vec<char> = codigo.chars().collect();
    let len = chars.len();
    let mut out = String::with_capacity(codigo.len());
    let mut i = 0;
    let soporta_backtick = matches!(
        lang,
        LenguajeCodigo::TypeScript | LenguajeCodigo::JavaScript
    );

    while i < len {
        let ch = chars[i];
        // En Rust evitar confundir lifetimes `'a` con char literals `'x'`
        if lang == LenguajeCodigo::Rust && ch == '\'' {
            if i + 2 < len && chars[i + 1] != '\\' && chars[i + 2] == '\'' {
                out.push_str("   ");
                i += 3;
                continue;
            }
            if i + 3 < len && chars[i + 1] == '\\' && chars[i + 3] == '\'' {
                out.push_str("    ");
                i += 4;
                continue;
            }
            out.push(ch);
            i += 1;
            continue;
        }

        if ch == '"' || ch == '\'' || (soporta_backtick && ch == '`') {
            let quote = ch;
            out.push(' ');
            i += 1;
            while i < len {
                let c = chars[i];
                i += 1;
                if c == '\\' && i < len {
                    i += 1;
                } else if c == quote {
                    break;
                } else if c == '\n' {
                    out.push('\n');
                    if quote != '`' {
                        break;
                    }
                }
            }
            out.push(' ');
        } else {
            out.push(ch);
            i += 1;
        }
    }
    out
}

fn es_inicio_ident(ch: char) -> bool {
    ch.is_ascii_alphabetic() || ch == '_' || ch == '$'
}

fn es_char_ident(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '_' || ch == '$'
}

fn extraer_primer_ident(s: &str) -> Option<String> {
    let trimmed = s.trim_start();
    let mut chars = trimmed.chars();
    let first = chars.next()?;
    if !es_inicio_ident(first) {
        return None;
    }
    let mut ident = String::new();
    ident.push(first);
    for ch in chars {
        if es_char_ident(ch) {
            ident.push(ch);
        } else {
            break;
        }
    }
    Some(ident)
}

fn quitar_prefijo_palabra<'a>(s: &'a str, palabra: &str) -> Option<&'a str> {
    let rest = s.strip_prefix(palabra)?;
    match rest.chars().next() {
        None => Some(rest),
        Some(c) if !es_char_ident(c) => Some(rest),
        _ => None,
    }
}

fn quitar_visibilidad_rust(s: &str) -> &str {
    let trimmed = s.trim_start();
    if let Some(rest) = quitar_prefijo_palabra(trimmed, "pub") {
        let rest_trim = rest.trim_start();
        if let Some(after_open) = rest_trim.strip_prefix('(') {
            if let Some(close_idx) = after_open.find(')') {
                return after_open[close_idx + 1..].trim_start();
            }
        }
        return rest_trim;
    }
    trimmed
}

fn extraer_simbolos(codigo_sin_cadenas: &str, lang: LenguajeCodigo) -> Vec<String> {
    let mut simbolos: Vec<String> = Vec::new();
    let mut vistos: HashSet<String> = HashSet::new();

    let mut agregar = |nombre: String| {
        if simbolos.len() >= MAX_SIMBOLOS_POR_ARCHIVO || nombre.is_empty() {
            return;
        }
        if matches!(
            nombre.as_str(),
            "if" | "for" | "while" | "return" | "default" | "from" | "import" | "export"
        ) {
            return;
        }
        if vistos.insert(nombre.clone()) {
            simbolos.push(nombre);
        }
    };

    for linea in codigo_sin_cadenas.lines() {
        let trimmed = linea.trim_start();
        if trimmed.is_empty() {
            continue;
        }

        match lang {
            LenguajeCodigo::TypeScript | LenguajeCodigo::JavaScript => {
                let mut cur = trimmed;
                let mut es_export = false;
                if let Some(r) = quitar_prefijo_palabra(cur, "export") {
                    es_export = true;
                    cur = r.trim_start();
                }
                if let Some(r) = quitar_prefijo_palabra(cur, "default") {
                    cur = r.trim_start();
                }
                if let Some(r) = quitar_prefijo_palabra(cur, "declare") {
                    cur = r.trim_start();
                }
                if let Some(r) = quitar_prefijo_palabra(cur, "abstract") {
                    cur = r.trim_start();
                }
                if let Some(r) = quitar_prefijo_palabra(cur, "async") {
                    cur = r.trim_start();
                }

                for kw in ["function", "class", "interface", "type", "enum"] {
                    if let Some(r) = quitar_prefijo_palabra(cur, kw) {
                        let r_clean = r.trim_start().trim_start_matches('*').trim_start();
                        if let Some(id) = extraer_primer_ident(r_clean) {
                            agregar(id);
                        }
                        break;
                    }
                }

                for kw in ["const", "let", "var"] {
                    if let Some(r) = quitar_prefijo_palabra(cur, kw) {
                        if es_export || r.contains("=>") || r.contains("function") {
                            if let Some(id) = extraer_primer_ident(r) {
                                agregar(id);
                            }
                        }
                        break;
                    }
                }
            }
            LenguajeCodigo::Python => {
                let mut cur = trimmed;
                if let Some(r) = quitar_prefijo_palabra(cur, "async") {
                    cur = r.trim_start();
                }
                if let Some(r) = quitar_prefijo_palabra(cur, "def") {
                    if let Some(id) = extraer_primer_ident(r) {
                        agregar(id);
                    }
                } else if let Some(r) = quitar_prefijo_palabra(cur, "class") {
                    if let Some(id) = extraer_primer_ident(r) {
                        agregar(id);
                    }
                }
            }
            LenguajeCodigo::Rust => {
                let mut cur = quitar_visibilidad_rust(trimmed);
                if let Some(r) = quitar_prefijo_palabra(cur, "async") {
                    cur = r.trim_start();
                }
                if let Some(r) = quitar_prefijo_palabra(cur, "const") {
                    if quitar_prefijo_palabra(r.trim_start(), "fn").is_some() {
                        cur = r.trim_start();
                    }
                }
                for kw in ["fn", "struct", "enum", "trait", "type", "mod"] {
                    if let Some(r) = quitar_prefijo_palabra(cur, kw) {
                        if let Some(id) = extraer_primer_ident(r) {
                            agregar(id);
                        }
                        break;
                    }
                }
            }
            _ => {}
        }
    }

    simbolos
}

fn extraer_cadena_literal_en(s: &str) -> Option<(String, usize)> {
    let trimmed = s.trim_start();
    let offset = s.len() - trimmed.len();
    let mut chars = trimmed.char_indices();
    let (_, quote) = chars.next()?;
    if quote != '"' && quote != '\'' {
        return None;
    }
    let mut val = String::new();
    let mut escape = false;
    for (idx, ch) in chars {
        if escape {
            val.push(ch);
            escape = false;
        } else if ch == '\\' {
            escape = true;
        } else if ch == quote {
            return Some((val, offset + idx + ch.len_utf8()));
        } else if ch == '\n' {
            return None;
        } else {
            val.push(ch);
        }
    }
    None
}

fn extraer_imports(codigo_sin_comentarios: &str, lang: LenguajeCodigo) -> Vec<String> {
    let mut imports: Vec<String> = Vec::new();
    let mut vistos: HashSet<String> = HashSet::new();

    let mut agregar = |spec: String| {
        let limpio = spec.trim().to_string();
        if imports.len() >= MAX_IMPORTS_POR_ARCHIVO || limpio.is_empty() {
            return;
        }
        if vistos.insert(limpio.clone()) {
            imports.push(limpio);
        }
    };

    match lang {
        LenguajeCodigo::TypeScript | LenguajeCodigo::JavaScript => {
            // 1. `from "..."` / `from '...'` (soporta imports multilinea)
            let bytes = codigo_sin_comentarios.as_bytes();
            let len = bytes.len();
            let mut i = 0;
            'outer: while i < len {
                if bytes[i..].starts_with(b"from")
                    && (i == 0 || !bytes[i - 1].is_ascii_alphanumeric() && bytes[i - 1] != b'_')
                    && (i + 4 >= len
                        || (!bytes[i + 4].is_ascii_alphanumeric() && bytes[i + 4] != b'_'))
                {
                    if let Some((spec, consumed)) =
                        extraer_cadena_literal_en(&codigo_sin_comentarios[i + 4..])
                    {
                        agregar(spec);
                        i += 4 + consumed;
                        continue 'outer;
                    }
                }
                // 2. `require("...")` y `import("...")`
                for call in [b"require".as_slice(), b"import".as_slice()] {
                    if bytes[i..].starts_with(call)
                        && (i == 0
                            || (!bytes[i - 1].is_ascii_alphanumeric() && bytes[i - 1] != b'_'))
                    {
                        let mut j = i + call.len();
                        while j < len && matches!(bytes[j], b' ' | b'\t') {
                            j += 1;
                        }
                        if j < len && bytes[j] == b'(' {
                            if let Some((spec, consumed)) =
                                extraer_cadena_literal_en(&codigo_sin_comentarios[j + 1..])
                            {
                                agregar(spec);
                                i = j + 1 + consumed;
                                continue 'outer;
                            }
                        } else if call == b"import" && j < len && matches!(bytes[j], b'"' | b'\'') {
                            if let Some((spec, consumed)) =
                                extraer_cadena_literal_en(&codigo_sin_comentarios[j..])
                            {
                                agregar(spec);
                                i = j + consumed;
                                continue 'outer;
                            }
                        }
                    }
                }
                i += 1;
            }
        }
        LenguajeCodigo::Python => {
            for linea in codigo_sin_comentarios.lines() {
                let trimmed = linea.trim_start();
                if let Some(rest) = quitar_prefijo_palabra(trimmed, "from") {
                    let rest_trim = rest.trim_start();
                    let mod_spec: String = rest_trim
                        .chars()
                        .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '.')
                        .collect();
                    if !mod_spec.is_empty() {
                        agregar(mod_spec.clone());
                        // Tambien capturar submodulos explicitos `from . import foo, bar`
                        if mod_spec.chars().all(|c| c == '.') {
                            if let Some(after_imp) = rest_trim.find(" import ") {
                                let items = &rest_trim[after_imp + 8..];
                                for item in items.split(',') {
                                    if let Some(id) = extraer_primer_ident(item) {
                                        agregar(format!("{mod_spec}{id}"));
                                    }
                                }
                            }
                        }
                    }
                } else if let Some(rest) = quitar_prefijo_palabra(trimmed, "import") {
                    for parte in rest.split(',') {
                        let limpio = parte.trim();
                        let mod_spec: String = limpio
                            .chars()
                            .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '.')
                            .collect();
                        if !mod_spec.is_empty() {
                            agregar(mod_spec);
                        }
                    }
                }
            }
        }
        LenguajeCodigo::Rust => {
            for linea in codigo_sin_comentarios.lines() {
                let cur = quitar_visibilidad_rust(linea);
                if let Some(rest) = quitar_prefijo_palabra(cur, "mod") {
                    let rest_trim = rest.trim_start();
                    if rest_trim.ends_with(';') {
                        if let Some(id) = extraer_primer_ident(rest_trim) {
                            agregar(format!("mod::{id}"));
                        }
                    }
                } else if let Some(rest) = quitar_prefijo_palabra(cur, "use") {
                    let ruta_use: String = rest
                        .trim_start()
                        .chars()
                        .take_while(|&c| c != ';' && c != '{')
                        .collect();
                    let ruta_limpia = ruta_use.trim().trim_end_matches("::");
                    if ruta_limpia.starts_with("crate::")
                        || ruta_limpia.starts_with("super::")
                        || ruta_limpia.starts_with("self::")
                    {
                        agregar(ruta_limpia.to_string());
                    }
                }
            }
        }
        _ => {}
    }

    imports
}

fn resolver_import(
    origen_norm: &str,
    imp: &str,
    lang: LenguajeCodigo,
    indice_por_norm: &HashMap<String, usize>,
    rutas_norm: &[String],
    raices_rust: &[String],
) -> Option<usize> {
    let base_dir = dir_padre(origen_norm);

    match lang {
        LenguajeCodigo::TypeScript | LenguajeCodigo::JavaScript => {
            if !imp.starts_with('.') {
                return None;
            }
            let base = unir_ruta_relativa(base_dir, imp);
            if let Some(&idx) = indice_por_norm.get(&base) {
                return Some(idx);
            }
            // Mapeo ESM de TS (`./foo.js` -> `./foo.ts` / `./foo.tsx`)
            let sin_ext = quitar_ext_js_ts(&base);
            for ext in [
                ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs",
                "/index.ts", "/index.tsx", "/index.js", "/index.jsx",
            ] {
                let cand = format!("{sin_ext}{ext}");
                if let Some(&idx) = indice_por_norm.get(&cand) {
                    return Some(idx);
                }
            }
            None
        }
        LenguajeCodigo::Python => {
            let puntos = imp.chars().take_while(|&c| c == '.').count();
            if puntos > 0 {
                let mut dir_actual = base_dir.to_string();
                for _ in 1..puntos {
                    dir_actual = dir_padre(&dir_actual).to_string();
                }
                let resto = &imp[puntos..];
                let rel_slash = resto.replace('.', "/");
                let base = if rel_slash.is_empty() {
                    dir_actual
                } else {
                    unir_ruta_relativa(&dir_actual, &rel_slash)
                };
                for cand in [format!("{base}.py"), format!("{base}/__init__.py")] {
                    if let Some(&idx) = indice_por_norm.get(&cand) {
                        return Some(idx);
                    }
                }
                None
            } else {
                let as_path = imp.replace('.', "/");
                // Probar coincidencia exacta, relativa al mismo dir y por sufijo de paquete
                let candidatos = [
                    format!("{as_path}.py"),
                    format!("{as_path}/__init__.py"),
                    unir_ruta_relativa(base_dir, &format!("{as_path}.py")),
                    unir_ruta_relativa(base_dir, &format!("{as_path}/__init__.py")),
                ];
                for cand in &candidatos {
                    if let Some(&idx) = indice_por_norm.get(cand) {
                        return Some(idx);
                    }
                }
                let sufijo = format!("/{as_path}.py");
                for (idx, ruta) in rutas_norm.iter().enumerate() {
                    if ruta.ends_with(&sufijo) {
                        return Some(idx);
                    }
                }
                None
            }
        }
        LenguajeCodigo::Rust => {
            if let Some(mod_name) = imp.strip_prefix("mod::") {
                for cand in [
                    unir_ruta_relativa(base_dir, &format!("{mod_name}.rs")),
                    unir_ruta_relativa(base_dir, &format!("{mod_name}/mod.rs")),
                ] {
                    if let Some(&idx) = indice_por_norm.get(&cand) {
                        return Some(idx);
                    }
                }
                return None;
            }
            if let Some(rest) = imp.strip_prefix("crate::") {
                let mod_name = rest.split("::").next().unwrap_or("");
                if mod_name.is_empty() {
                    return None;
                }
                for raiz in raices_rust {
                    for cand in [
                        unir_ruta_relativa(raiz, &format!("{mod_name}.rs")),
                        unir_ruta_relativa(raiz, &format!("{mod_name}/mod.rs")),
                    ] {
                        if let Some(&idx) = indice_por_norm.get(&cand) {
                            return Some(idx);
                        }
                    }
                }
                // Respaldo: mismo directorio que el archivo origen
                for cand in [
                    unir_ruta_relativa(base_dir, &format!("{mod_name}.rs")),
                    unir_ruta_relativa(base_dir, &format!("{mod_name}/mod.rs")),
                ] {
                    if let Some(&idx) = indice_por_norm.get(&cand) {
                        return Some(idx);
                    }
                }
                return None;
            }
            if let Some(rest) = imp.strip_prefix("super::") {
                let mod_name = rest.split("::").next().unwrap_or("");
                let parent = dir_padre(base_dir);
                for base_try in [base_dir, parent] {
                    for cand in [
                        unir_ruta_relativa(base_try, &format!("{mod_name}.rs")),
                        unir_ruta_relativa(base_try, &format!("{mod_name}/mod.rs")),
                    ] {
                        if let Some(&idx) = indice_por_norm.get(&cand) {
                            return Some(idx);
                        }
                    }
                }
                return None;
            }
            if let Some(rest) = imp.strip_prefix("self::") {
                let mod_name = rest.split("::").next().unwrap_or("");
                for cand in [
                    unir_ruta_relativa(base_dir, &format!("{mod_name}.rs")),
                    unir_ruta_relativa(base_dir, &format!("{mod_name}/mod.rs")),
                ] {
                    if let Some(&idx) = indice_por_norm.get(&cand) {
                        return Some(idx);
                    }
                }
            }
            None
        }
        _ => None,
    }
}

fn quitar_ext_js_ts(path: &str) -> &str {
    for ext in [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"] {
        if let Some(stripped) = path.strip_suffix(ext) {
            return stripped;
        }
    }
    path
}

fn calcular_complejidad_ciclomatica(codigo_sin_cadenas: &str, lang: LenguajeCodigo) -> u64 {
    let mut cc: u64 = 1;
    let chars: Vec<char> = codigo_sin_cadenas.chars().collect();
    let len = chars.len();
    let mut i = 0;

    while i < len {
        let ch = chars[i];
        if es_inicio_ident(ch) {
            let start = i;
            i += 1;
            while i < len && es_char_ident(chars[i]) {
                i += 1;
            }
            let word: String = chars[start..i].iter().collect();
            let suma = match lang {
                LenguajeCodigo::Python => matches!(
                    word.as_str(),
                    "if" | "elif" | "for" | "while" | "except" | "and" | "or" | "case"
                ),
                LenguajeCodigo::Rust => matches!(
                    word.as_str(),
                    "if" | "for" | "while" | "loop" | "match"
                ),
                LenguajeCodigo::TypeScript | LenguajeCodigo::JavaScript => matches!(
                    word.as_str(),
                    "if" | "for" | "while" | "case" | "catch"
                ),
                _ => matches!(word.as_str(), "if" | "for" | "while" | "case" | "when"),
            };
            if suma {
                cc = cc.saturating_add(1);
            }
            continue;
        }

        // Operadores de ramificacion (`&&`, `||`, `??`, `?` ternario/propagacion, `=>` en Rust match)
        if i + 1 < len {
            let next = chars[i + 1];
            if (ch == '&' && next == '&')
                || (ch == '|' && next == '|')
                || (ch == '?' && next == '?')
            {
                cc = cc.saturating_add(1);
                i += 2;
                continue;
            }
            if ch == '?' && next == '.' {
                i += 2;
                continue;
            }
            if lang == LenguajeCodigo::Rust && ch == '=' && next == '>' {
                cc = cc.saturating_add(1);
                i += 2;
                continue;
            }
        }
        if ch == '?' && matches!(lang, LenguajeCodigo::TypeScript | LenguajeCodigo::JavaScript) {
            cc = cc.saturating_add(1);
        }
        i += 1;
    }

    cc
}

fn tarjan_scc(n: usize, adj: &[Vec<usize>]) -> Vec<Vec<usize>> {
    // Implementacion 100 % iterativa con pila explicita (0 recursion, 0 stack-overflow, 0 Vec::clone)
    let mut index: usize = 0;
    let mut indices: Vec<Option<usize>> = vec![None; n];
    let mut lowlink: Vec<usize> = vec![0; n];
    let mut en_pila: Vec<bool> = vec![false; n];
    let mut pila_scc: Vec<usize> = Vec::new();
    let mut sccs: Vec<Vec<usize>> = Vec::new();
    // Marcos de llamada: (nodo, siguiente_indice_vecino)
    let mut pila_dfs: Vec<(usize, usize)> = Vec::new();

    for inicio in 0..n {
        if indices[inicio].is_some() {
            continue;
        }
        indices[inicio] = Some(index);
        lowlink[inicio] = index;
        index += 1;
        pila_scc.push(inicio);
        en_pila[inicio] = true;
        pila_dfs.push((inicio, 0));

        while let Some((v, next_edge)) = pila_dfs.last_mut() {
            let v_node = *v;
            if *next_edge < adj[v_node].len() {
                let w = adj[v_node][*next_edge];
                *next_edge += 1;
                if indices[w].is_none() {
                    indices[w] = Some(index);
                    lowlink[w] = index;
                    index += 1;
                    pila_scc.push(w);
                    en_pila[w] = true;
                    pila_dfs.push((w, 0));
                } else if en_pila[w] {
                    if let Some(idx_w) = indices[w] {
                        lowlink[v_node] = lowlink[v_node].min(idx_w);
                    }
                }
            } else {
                let finished = v_node;
                pila_dfs.pop();
                if let Some(&(padre, _)) = pila_dfs.last() {
                    lowlink[padre] = lowlink[padre].min(lowlink[finished]);
                }
                if lowlink[finished] == indices[finished].unwrap_or(usize::MAX) {
                    let mut comp = Vec::new();
                    while let Some(w) = pila_scc.pop() {
                        en_pila[w] = false;
                        comp.push(w);
                        if w == finished {
                            break;
                        }
                    }
                    sccs.push(comp);
                }
            }
        }
    }
    sccs
}

#[cfg(test)]
mod tests {
    use super::*;

    fn arch(ruta: &str, contenido: &str) -> ArchivoCodigoEntrada {
        ArchivoCodigoEntrada {
            ruta: ruta.to_string(),
            contenido: contenido.to_string(),
        }
    }

    #[test]
    fn codigo_grafo_resuelve_imports_ts_impacto_y_simbolos() {
        let archivos = vec![
            arch(
                "src/nucleo.ts",
                r#"
                export function calcularTasa(a: number, b: number): number {
                    if (b === 0 || !Number.isFinite(b)) return 0;
                    return a / b;
                }
                export class Evaluador {}
                "#,
            ),
            arch(
                "src/servicio.ts",
                r#"
                import { calcularTasa } from "./nucleo.js";
                export const ejecutar = (x: number) => {
                    for (let i = 0; i < x; i++) {
                        if (i > 2 && calcularTasa(i, x) > 0.5) return i;
                    }
                    return 0;
                };
                "#,
            ),
            arch(
                "src/controlador.ts",
                r#"
                import { ejecutar } from "./servicio.js";
                export async function manejar() {
                    return ejecutar(10);
                }
                "#,
            ),
        ];

        let res = analizar_grafo_codigo(&archivos).expect("analisis valido");
        assert_eq!(res.archivos.len(), 3);
        assert!(res.archivos[0].simbolos.contains(&"calcularTasa".to_string()));
        assert!(res.archivos[0].simbolos.contains(&"Evaluador".to_string()));
        assert!(res.archivos[0].complejidad_ciclomatica >= 3);
        assert_eq!(res.aristas.len(), 2);
        assert!(res.ciclos.is_empty());

        // Modificar nucleo.ts impacta transitivamente a servicio.ts y controlador.ts
        let imp_nucleo = res.impacto.get("src/nucleo.ts").unwrap();
        assert_eq!(
            imp_nucleo,
            &vec!["src/controlador.ts".to_string(), "src/servicio.ts".to_string()]
        );
        assert_eq!(res.sha256.len(), 64);
    }

    #[test]
    fn codigo_grafo_detecta_ciclo_tarjan_y_hotspots() {
        let archivos = vec![
            arch("a.py", "from .b import fb\ndef fa(x):\n    if x > 0 and x < 10:\n        return fb(x)\n    return 0\n"),
            arch("b.py", "from .a import fa\ndef fb(x):\n    for i in range(x):\n        if i % 2 == 0:\n            return fa(i)\n    return 1\n"),
            arch("simple.py", "def ok():\n    return 1\n"),
        ];

        let res = analizar_grafo_codigo(&archivos).expect("ciclo analizado");
        assert_eq!(res.ciclos.len(), 1);
        assert_eq!(res.ciclos[0], vec!["a.py".to_string(), "b.py".to_string()]);
        assert!(!res.hotspots.is_empty());
        assert_ne!(res.hotspots[0].ruta, "simple.py");
        assert!(res.hotspots[0].puntaje_riesgo > 10.0 && res.hotspots[0].puntaje_riesgo <= 100.0);
        assert!(res.hotspots[0].motivo.contains("ciclo"));
    }

    #[test]
    fn codigo_grafo_soporta_rust_y_rechaza_limites_antidos() {
        let archivos = vec![
            arch("src/main.rs", "mod motor;\nuse crate::motor::correr;\nfn main() { correr(); }\n"),
            arch("src/motor.rs", "pub struct Motor;\npub fn correr() { match 1 { 1 => {}, _ => {} } }\n"),
        ];
        let res = analizar_grafo_codigo(&archivos).expect("rust valido");
        assert_eq!(res.aristas.len(), 1);
        assert_eq!(res.aristas[0].origen, "src/main.rs");
        assert_eq!(res.aristas[0].destino, "src/motor.rs");
        assert!(res.archivos[1].simbolos.contains(&"Motor".to_string()));
        assert!(res.archivos[1].simbolos.contains(&"correr".to_string()));

        // Limite anti-DoS > 250 archivos y > 128 KB
        let demasiados: Vec<ArchivoCodigoEntrada> = (0..251)
            .map(|i| arch(&format!("f{i}.ts"), "export const x = 1;"))
            .collect();
        assert!(analizar_grafo_codigo(&demasiados).is_err());

        let gigante = vec![arch("big.ts", &"a".repeat(MAX_BYTES_ARCHIVO_CODIGO + 1))];
        assert!(analizar_grafo_codigo(&gigante).is_err());
    }

    #[test]
    fn codigo_grafo_ignora_palabras_clave_en_comentarios_y_cadenas_utf8() {
        let archivos = vec![arch(
            "utf8.ts",
            r#"
            // if (falso) for while && || áéíóú 🚀
            /* if catch while */
            export function limpia() {
                const msg = "if for while && || ñandú";
                return msg;
            }
            "#,
        )];
        let res = analizar_grafo_codigo(&archivos).expect("utf8 seguro");
        assert_eq!(res.archivos[0].complejidad_ciclomatica, 1);
        assert_eq!(res.archivos[0].simbolos, vec!["limpia".to_string()]);
    }

    #[test]
    fn codigo_grafo_redteam_tarjan_iterativo_250_y_imports_adyacentes_utf8() {
        // Ciclo completo de 250 archivos: Tarjan iterativo sin stack-overflow
        let ciclo_250: Vec<ArchivoCodigoEntrada> = (0..250)
            .map(|i| {
                let sig = (i + 1) % 250;
                arch(
                    &format!("src/módulo_{i}.ts"),
                    &format!("import {{ f{sig} }} from \"./módulo_{sig}.js\";\nexport function f{i}() {{ return f{sig}(); }}\n"),
                )
            })
            .collect();
        let r_ciclo = analizar_grafo_codigo(&ciclo_250).expect("250 nodos validos");
        assert_eq!(r_ciclo.ciclos.len(), 1);
        assert_eq!(r_ciclo.ciclos[0].len(), 250);

        // `require(...)import(...)` sin espacio intermedio (antes perdia el segundo import por `continue` interno)
        let ady = vec![
            arch("a.js", "require(\"./b.js\")import(\"./c.js\");"),
            arch("b.js", "export const b = 1;"),
            arch("c.js", "export const c = 2;"),
        ];
        let r_ady = analizar_grafo_codigo(&ady).expect("imports adyacentes");
        assert_eq!(r_ady.aristas.len(), 2);
    }
}
