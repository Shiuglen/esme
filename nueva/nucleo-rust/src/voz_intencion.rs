//! Capacidad Rust #14 (`purificar_intencion_voz`, Esme v3.35.0):
//! Motor determinista de purificacion de dictado hablado (ES/EN), resolucion de
//! autocorrecciones habladas, clasificacion de intencion y guardia de acciones irreversibles
//! en Rust puro `std` (0 crates externos, 0 `unsafe`, paridad bit-a-bit con TS).

use crate::sha256::sha256_hex;

pub const MAX_BYTES_VOZ: usize = 16_384;

const MULETILLAS_PARES: &[(&str, &str)] = &[
    ("o", "sea"), ("bueno", "pues"), ("este", "pues"), ("pues", "nada"), ("en", "plan"),
    ("you", "know"), ("i", "guess"), ("kind", "of"), ("sort", "of"),
];
const MULETILLAS_SIMPLES: &[&str] = &[
    "eh", "em", "er", "um", "uh", "ah", "hm", "mm", "mmm", "hmm", "ehh", "umm", "uhh", "err", "emm", "ahh",
];
const MARCADORES_RESET_TOTAL_2: &[(&str, &str)] = &[
    ("scratch", "that"), ("start", "over"), ("olvida", "eso"), ("borra", "eso"), ("cancela", "eso"), ("deja", "eso"),
];
const MARCADORES_CORRECCION_2: &[(&str, &str)] = &[
    ("no", "espera"), ("espera", "no"), ("mejor", "dicho"), ("no", "mejor"), ("o", "mejor"),
    ("wait", "no"), ("no", "wait"), ("actually", "no"), ("i", "mean"),
];
const VERBOS_REINICIO: &[&str] = &[
    "haz", "hazme", "crea", "creame", "crear", "genera", "generame", "resume", "resumir",
    "cambia", "cambiar", "edita", "editar", "ramifica", "ramificar", "automatiza", "automatizar",
    "borra", "borrar", "elimina", "eliminar", "envia", "enviar", "create", "make", "build",
    "generate", "summarize", "switch", "edit", "branch", "automate", "delete", "send",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IdiomaEntradaVoz { Es, En, Auto }

impl IdiomaEntradaVoz {
    pub fn parsear(s: &str) -> Result<Self, String> {
        if tiene_control_estricto_o_bidi(s) || s.bytes().any(|b| b <= 0x20) {
            return Err("idioma contiene espacios o control/bidi prohibidos".into());
        }
        match s {
            "es" => Ok(Self::Es),
            "en" => Ok(Self::En),
            "auto" => Ok(Self::Auto),
            _ => Err("idioma invalido (valores validos: es, en, auto)".into()),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResultadoPurificarVoz {
    pub idioma_detectado: &'static str,
    pub texto_limpio: String,
    pub muletillas_eliminadas: u64,
    pub autocorrecciones_aplicadas: u64,
    pub segmentos_descartados: Vec<String>,
    pub intencion: &'static str,
    pub accion_irreversible_detectada: bool,
    pub requiere_confirmacion_humana: bool,
    pub motivo_seguridad: Option<String>,
    pub sha256: String,
}

pub fn purificar_intencion_voz(
    transcripcion_cruda: &str,
    idioma_opt: Option<&str>,
) -> Result<ResultadoPurificarVoz, String> {
    if transcripcion_cruda.len() > MAX_BYTES_VOZ {
        return Err(format!("transcripcionCruda excede limite de {MAX_BYTES_VOZ} bytes"));
    }
    if tiene_control_estricto_o_bidi(transcripcion_cruda) {
        return Err("transcripcionCruda contiene bytes de control o bidi/ZWSP prohibidos".into());
    }
    if contiene_ruta_privada(transcripcion_cruda) {
        return Err("ruta privada prohibida en transcripcionCruda".into());
    }
    let idioma_in = match idioma_opt {
        Some(s) => IdiomaEntradaVoz::parsear(s)?,
        None => IdiomaEntradaVoz::Auto,
    };

    let crudos: Vec<String> = transcripcion_cruda.split_whitespace().map(ToString::to_string).collect();
    if crudos.is_empty() {
        return Err("transcripcionCruda vacia o solo espacios".into());
    }

    let idioma_detectado = detectar_idioma(&crudos, transcripcion_cruda, idioma_in);
    let mut descartados: Vec<String> = Vec::new();
    let mut muletillas: u64 = 0;
    let sin_mul = quitar_muletillas_y_tartamudeo(&crudos, &mut muletillas, &mut descartados);

    let mut autocorrecciones: u64 = 0;
    let resueltos = resolver_autocorrecciones(&sin_mul, &mut autocorrecciones, &mut descartados);
    let finales = colapsar_tartamudeos(&resueltos, &mut muletillas, &mut descartados);
    let texto_limpio = ensamblar_oracion_limpia(&finales);
    if texto_limpio.is_empty() {
        return Err("transcripcion solo contiene muletillas sin intencion util".into());
    }

    let norm_final = normalizar_frase(&texto_limpio);
    let intencion = clasificar_intencion(&norm_final);
    let motivo_seguridad = detectar_accion_irreversible(&norm_final);
    let accion_irreversible = motivo_seguridad.is_some();
    let sha256 = calcular_sha256_voz(
        idioma_detectado, &texto_limpio, muletillas, autocorrecciones, intencion,
        accion_irreversible, accion_irreversible, motivo_seguridad.as_deref().unwrap_or(""), &descartados,
    );

    Ok(ResultadoPurificarVoz {
        idioma_detectado, texto_limpio, muletillas_eliminadas: muletillas,
        autocorrecciones_aplicadas: autocorrecciones, segmentos_descartados: descartados,
        intencion, accion_irreversible_detectada: accion_irreversible,
        requiere_confirmacion_humana: accion_irreversible, motivo_seguridad, sha256,
    })
}

fn quitar_muletillas_y_tartamudeo(
    tokens: &[String], muletillas: &mut u64, descartados: &mut Vec<String>,
) -> Vec<String> {
    let mut out: Vec<String> = Vec::with_capacity(tokens.len());
    let mut i = 0;
    while i < tokens.len() {
        let w1 = norm_palabra(&tokens[i]);
        if i + 1 < tokens.len() {
            let w2 = norm_palabra(&tokens[i + 1]);
            if MULETILLAS_PARES.contains(&(w1.as_str(), w2.as_str())) {
                *muletillas += 1;
                descartados.push(format!("{} {}", limpiar_puntuacion_borde(&tokens[i]), limpiar_puntuacion_borde(&tokens[i + 1])));
                i += 2;
                continue;
            }
        }
        let coma_o_ini = i == 0 || tokens[i].ends_with(',') || tokens[i].ends_with("...")
            || (i > 0 && tokens[i - 1].ends_with(','));
        let mul_ctx = matches!(w1.as_str(), "este" | "digamos" | "like") && coma_o_ini;
        if es_muletilla_vocal(&w1) || MULETILLAS_SIMPLES.contains(&w1.as_str()) || mul_ctx {
            *muletillas += 1;
            descartados.push(limpiar_puntuacion_borde(&tokens[i]).to_string());
            i += 1;
            continue;
        }
        out.push(tokens[i].clone());
        i += 1;
    }
    colapsar_tartamudeos(&out, muletillas, descartados)
}

fn colapsar_tartamudeos(
    tokens: &[String], muletillas: &mut u64, descartados: &mut Vec<String>,
) -> Vec<String> {
    let mut out: Vec<String> = Vec::with_capacity(tokens.len());
    for tk in tokens {
        let w = norm_palabra(tk);
        if !w.is_empty() && !es_puntuacion_pura(tk) {
            if let Some(prev) = out.last() {
                if !prev.ends_with(',') && !prev.ends_with('.') && norm_palabra(prev) == w {
                    *muletillas += 1;
                    descartados.push(limpiar_puntuacion_borde(tk).to_string());
                    continue;
                }
            }
        }
        out.push(tk.clone());
    }
    out
}

enum TipoMarcador { ResetTotal(usize), CorreccionLocal(usize) }

fn detectar_marcador_en(tokens: &[String], i: usize) -> Option<TipoMarcador> {
    let w1 = norm_palabra(&tokens[i]);
    if i + 2 < tokens.len() && w1 == "empecemos" && norm_palabra(&tokens[i + 1]) == "de"
        && norm_palabra(&tokens[i + 2]) == "nuevo"
    {
        return Some(TipoMarcador::ResetTotal(3));
    }
    if i + 1 < tokens.len() {
        let w2 = norm_palabra(&tokens[i + 1]);
        if MARCADORES_RESET_TOTAL_2.contains(&(w1.as_str(), w2.as_str())) {
            return Some(TipoMarcador::ResetTotal(2));
        }
        if MARCADORES_CORRECCION_2.contains(&(w1.as_str(), w2.as_str())) {
            return Some(TipoMarcador::CorreccionLocal(2));
        }
    }
    let delimitado = i > 0 && (tokens[i].ends_with(',') || tokens[i - 1].ends_with(','));
    if delimitado && matches!(w1.as_str(), "perdon" | "digo" | "sorry") {
        return Some(TipoMarcador::CorreccionLocal(1));
    }
    None
}

fn resolver_autocorrecciones(
    tokens: &[String], autocorrecciones: &mut u64, descartados: &mut Vec<String>,
) -> Vec<String> {
    let mut acc: Vec<String> = Vec::with_capacity(tokens.len());
    let mut i = 0;
    while i < tokens.len() {
        let Some(marcador) = detectar_marcador_en(tokens, i) else {
            acc.push(tokens[i].clone());
            i += 1;
            continue;
        };
        let (es_reset, salto) = match marcador {
            TipoMarcador::ResetTotal(n) => (true, n),
            TipoMarcador::CorreccionLocal(n) => (false, n),
        };
        let inicio_corr = i + salto;
        let mut fin_corr = inicio_corr;
        while fin_corr < tokens.len() && detectar_marcador_en(tokens, fin_corr).is_none() {
            fin_corr += 1;
        }
        let mut corr: Vec<String> = tokens[inicio_corr..fin_corr].to_vec();
        if corr.len() >= 2 && matches!(norm_palabra(&corr[0]).as_str(), "mejor" | "actually" | "rather") {
            corr.remove(0);
        }
        if corr.is_empty() {
            i = fin_corr;
            continue;
        }
        *autocorrecciones += 1;
        if let Some(ult) = acc.last_mut() {
            *ult = limpiar_coma_final(ult);
        }
        if es_reset || acc.is_empty() {
            if !acc.is_empty() {
                descartados.push(acc.join(" "));
                acc.clear();
            }
            acc.extend(corr);
        } else {
            aplicar_reemplazo_local(&mut acc, &corr, descartados);
        }
        i = fin_corr;
    }
    acc
}

fn aplicar_reemplazo_local(prev: &mut Vec<String>, corr: &[String], descartados: &mut Vec<String>) {
    let primera = norm_palabra(&corr[0]);
    let ultima = norm_palabra(corr.last().unwrap_or(&corr[0]));
    if VERBOS_REINICIO.contains(&primera.as_str()) {
        descartados.push(prev.join(" "));
        prev.clear();
        prev.extend_from_slice(corr);
        return;
    }
    if let Some(pos) = prev.iter().rposition(|t| norm_palabra(t) == primera) {
        descartados.push(prev[pos..].join(" "));
        prev.truncate(pos);
        prev.extend_from_slice(corr);
        return;
    }
    if corr.len() >= 2 {
        if let Some(pos) = prev.iter().rposition(|t| norm_palabra(t) == ultima) {
            let corte = (pos + 1).saturating_sub(corr.len());
            descartados.push(prev[corte..].join(" "));
            prev.truncate(corte);
            prev.extend_from_slice(corr);
            return;
        }
    }
    if !primera.is_empty() && primera.bytes().all(|b| b.is_ascii_digit()) {
        if let Some(pos) = prev.iter().rposition(|t| {
            let w = norm_palabra(t);
            !w.is_empty() && w.bytes().all(|b| b.is_ascii_digit())
        }) {
            descartados.push(prev[pos..].join(" "));
            prev.truncate(pos);
            prev.extend_from_slice(corr);
            return;
        }
    }
    if let Some(borrado) = prev.pop() {
        descartados.push(limpiar_puntuacion_borde(&borrado).to_string());
    }
    prev.extend_from_slice(corr);
}

fn ensamblar_oracion_limpia(tokens: &[String]) -> String {
    let mut limpios: Vec<String> = Vec::with_capacity(tokens.len());
    for tk in tokens {
        let t = tk.trim();
        if t.is_empty() || t == "," || t == ";" { continue; }
        let s = if limpios.is_empty() { t.trim_start_matches([',', ';', ':']) } else { t };
        if !s.is_empty() { limpios.push(s.to_string()); }
    }
    if limpios.is_empty() { return String::new(); }
    if let Some(ult) = limpios.last_mut() { *ult = limpiar_coma_final(ult); }
    let unido = limpios.join(" ");
    let mut out = String::with_capacity(unido.len() + 2);
    let mut cap = false;
    for ch in unido.chars() {
        if !cap && ch.is_alphabetic() {
            for up in ch.to_uppercase() { out.push(up); }
            cap = true;
        } else {
            out.push(ch);
        }
    }
    let fin = out.trim_end();
    if fin.is_empty() { return String::new(); }
    let mut res = fin.to_string();
    if !res.ends_with(['.', '?', '!']) { res.push('.'); }
    res
}

fn detectar_idioma(tokens: &[String], crudo: &str, modo: IdiomaEntradaVoz) -> &'static str {
    match modo {
        IdiomaEntradaVoz::Es => return "es",
        IdiomaEntradaVoz::En => return "en",
        IdiomaEntradaVoz::Auto => {}
    }
    const ES_P: &[&str] = &[
        "el", "la", "los", "las", "una", "uno", "de", "del", "que", "por", "para", "haz", "hazme",
        "crea", "creame", "tabla", "espera", "mejor", "perdon", "digo", "borrar", "eliminar",
        "enviar", "resumen", "resume", "modelo", "columnas", "azul", "verde", "correo", "dinero",
    ];
    const EN_P: &[&str] = &[
        "the", "and", "for", "with", "create", "make", "build", "table", "dashboard", "wait",
        "actually", "scratch", "delete", "drop", "send", "summarize", "branch", "switch", "model",
        "columns", "blue", "green", "money", "email", "production",
    ];
    let mut es = usize::from(crudo.chars().any(|c| "áéíóúñÁÉÍÓÚÑ¿¡".contains(c)));
    let mut en = 0_usize;
    for tk in tokens {
        let w = norm_palabra(tk);
        if ES_P.contains(&w.as_str()) { es += 1; }
        if EN_P.contains(&w.as_str()) { en += 1; }
    }
    if en > es { "en" } else { "es" }
}

fn clasificar_intencion(norm: &str) -> &'static str {
    let pad = format!(" {norm} ");
    let tiene = |p: &[&str]| p.iter().any(|k| pad.contains(k));
    if tiene(&[" ramifica", " bifurca", " branch", " fork "]) {
        return "ramificar";
    }
    if tiene(&[
        " cambiar modelo ", " cambia modelo ", " cambiar de modelo ", " cambia a claude",
        " cambia a gemini", " cambia a gpt", " cambia a opus", " cambia a sonnet", " cambia a o3",
        " cambia a grok", " cambia a deepseek", " usa claude", " usa gemini", " usa gpt",
        " switch model", " switch to ", " use claude", " use gemini", " use gpt",
    ]) {
        return "cambiar-modelo";
    }
    if tiene(&[
        " automatiza", " programar tarea", " programa una tarea", " cada dia ", " cada lunes",
        " todos los dias", " cron ", " rutina ", " automate", " schedule ", " every day", " workflow ",
    ]) {
        return "automatizar";
    }
    let sust_art = [
        " tabla", " dashboard", " panel", " calculadora", " simulador", " grafico", " diagrama",
        " svg", " app", " aplicacion", " pagina", " html", " componente", " codigo", " informe",
        " reporte", " documento", " artefacto", " chart", " table", " calculator", " simulator",
        " diagram", " artifact", " report", " page", " widget",
    ];
    if tiene(&[
        " edita ", " editar ", " modifica ", " modificar ", " cambia el color", " actualiza el ",
        " actualiza la ", " agrega una columna", " anade una columna", " edit the ", " update the ",
        " modify the ", " change the color", " editar artefacto", " edit artifact",
    ]) {
        return "editar-artefacto";
    }
    let verb_crea = [
        " crea ", " creame ", " crear ", " haz ", " hazme ", " genera ", " generame ", " disena ",
        " construye ", " dibuja ", " create ", " make ", " build ", " generate ", " design ", " draw ",
    ];
    if (tiene(&verb_crea) && tiene(&sust_art)) || tiene(&[" artefacto", " calculadora", " diagrama svg"]) {
        return "crear-artefacto";
    }
    if tiene(&[" resume ", " resumir ", " resumen ", " sintetiza", " summarize", " summary", " tldr"]) {
        return "resumir";
    }
    "consulta"
}

fn detectar_accion_irreversible(norm: &str) -> Option<String> {
    let pad = format!(" {norm} ");
    let reglas: &[(&str, &[&str])] = &[
        ("borrado-destructivo", &[
            " borrar produccion", " borra produccion", " borrar la produccion", " borra la produccion",
            " elimina produccion", " eliminar produccion", " elimina la produccion", " eliminar la produccion",
            " borrar base de datos", " borra base de datos", " borra la base de datos",
            " eliminar base de datos", " elimina la base de datos", " drop table ", " drop database",
            " truncate table ", " rm -rf", " rm -fr", " delete production", " delete database", " wipe database",
            " destroy production", " borrar todos los datos", " borra todos los datos",
            " elimina todos los datos", " eliminar todos los datos", " eliminar todos los registros",
        ]),
        ("operacion-financiera", &[
            " pagar ", " paga la ", " paga la factura", " realizar pago", " efectuar pago",
            " transferir dinero", " transfiere dinero", " hacer transferencia", " haz una transferencia",
            " transferencia bancaria", " transfer money", " wire transfer", " send payment",
            " pay invoice", " charge card", " cobrar tarjeta",
        ]),
        ("envio-o-despliegue-masivo", &[
            " correo masivo", " correos masivos", " mass email", " email all customers",
            " enviar a todos los clientes", " publicar en produccion", " deploy to production",
            " desplegar a produccion", " push --force", " git push -f ", " push -f ", " force push",
        ]),
    ];
    for (regla, patrones) in reglas {
        if patrones.iter().any(|p| pad.contains(p)) {
            return Some(format!(
                "Accion irreversible detectada ({regla}): requiere confirmacion humana explicita antes de ejecutar"
            ));
        }
    }
    None
}

#[allow(clippy::too_many_arguments)]
fn calcular_sha256_voz(
    idioma: &str, texto_limpio: &str, muletillas: u64, autocorrecciones: u64, intencion: &str,
    irreversible: bool, confirmacion: bool, motivo: &str, descartados: &[String],
) -> String {
    let mut carga = format!(
        "esme-voz-r35\0{idioma}\0{}:{texto_limpio}\0{muletillas}\0{autocorrecciones}\0{intencion}\0{}\0{}\0{}:{motivo}\0{}",
        texto_limpio.len(), u8::from(irreversible), u8::from(confirmacion), motivo.len(), descartados.len(),
    );
    for seg in descartados {
        carga.push('\0');
        carga.push_str(&seg.len().to_string());
        carga.push(':');
        carga.push_str(seg);
    }
    sha256_hex(carga.as_bytes())
}

fn es_muletilla_vocal(w: &str) -> bool {
    let b = w.as_bytes();
    if b.len() < 2 { return false; }
    let solo = |c: u8| b.iter().all(|&x| x == c);
    let par = |a: u8, c: u8| {
        let idx = b.iter().position(|&x| x != a).unwrap_or(b.len());
        idx > 0 && idx < b.len() && b[idx..].iter().all(|&x| x == c)
    };
    solo(b'm') || par(b'e', b'h') || par(b'u', b'm') || par(b'u', b'h') || par(b'a', b'h') || par(b'h', b'm')
}

fn limpiar_puntuacion_borde(s: &str) -> &str {
    s.trim_matches(|c: char| matches!(c, ',' | '.' | ';' | ':' | '!' | '?' | '¡' | '¿' | '"' | '\''))
}

fn limpiar_coma_final(s: &str) -> String { s.trim_end_matches([',', ';']).to_string() }
fn es_puntuacion_pura(s: &str) -> bool { s.chars().all(|c| !c.is_alphanumeric()) }

fn plegar_char_es(c: char) -> char {
    match c {
        'Á' | 'á' | 'À' | 'à' | 'Ä' | 'ä' => 'a',
        'É' | 'é' | 'È' | 'è' | 'Ë' | 'ë' => 'e',
        'Í' | 'í' | 'Ì' | 'ì' | 'Ï' | 'ï' => 'i',
        'Ó' | 'ó' | 'Ò' | 'ò' | 'Ö' | 'ö' => 'o',
        'Ú' | 'ú' | 'Ù' | 'ù' | 'Ü' | 'ü' => 'u',
        'Ñ' | 'ñ' => 'n',
        other => other.to_ascii_lowercase(),
    }
}

fn norm_palabra(s: &str) -> String { limpiar_puntuacion_borde(s).chars().map(plegar_char_es).collect() }

fn normalizar_frase(s: &str) -> String {
    s.chars()
        .map(|c| if c.is_alphanumeric() || c == '-' { plegar_char_es(c) } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn tiene_control_estricto_o_bidi(s: &str) -> bool {
    s.bytes().any(|b| matches!(b, 0x00..=0x08 | 0x0b | 0x0c | 0x0e..=0x1f | 0x7f))
        || s.chars().any(|c| matches!(c, '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}' | '\u{FEFF}'))
}

fn tiene_ruta_en_limite(low: &str, prefijo: &str) -> bool {
    let bytes = low.as_bytes();
    let mut off = 0;
    while let Some(rel) = low[off..].find(prefijo) {
        let fin = off + rel + prefijo.len();
        if bytes.get(fin).is_none_or(|&b| !b.is_ascii_alphanumeric() && b != b'-' && b != b'_') {
            return true;
        }
        off = fin;
    }
    false
}

fn contiene_ruta_privada(s: &str) -> bool {
    let low = s.to_ascii_lowercase();
    low.contains("/home/") || low.contains("/users/") || low.contains("\\users\\")
        || low.contains("/root/") || low.contains("~/") || low.contains("~\\")
        || tiene_ruta_en_limite(&low, "/home") || tiene_ruta_en_limite(&low, "/root")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn voz_limpia_muletillas_y_resuelve_autocorreccion_columnas() {
        let r = purificar_intencion_voz("ehh haz una tabla de 3 columnas, no espera, mejor de 5 columnas", Some("auto")).unwrap();
        assert_eq!((r.idioma_detectado, r.texto_limpio.as_str(), r.muletillas_eliminadas, r.autocorrecciones_aplicadas, r.intencion),
            ("es", "Haz una tabla de 5 columnas.", 1, 1, "crear-artefacto"));
        assert!(!r.accion_irreversible_detectada);
    }

    #[test]
    fn voz_resuelve_autocorreccion_color_con_perdon() {
        let r = purificar_intencion_voz("créame un dashboard azul, perdón, verde esmeralda", None).unwrap();
        assert_eq!((r.texto_limpio.as_str(), r.autocorrecciones_aplicadas, r.intencion),
            ("Créame un dashboard verde esmeralda.", 1, "crear-artefacto"));
        assert!(r.segmentos_descartados.iter().any(|s| s == "azul"));
    }

    #[test]
    fn voz_elimina_tartamudeos_y_muletillas_pares() {
        let r = purificar_intencion_voz("ehh o sea haz haz una calculadora financiera, bueno pues", Some("es")).unwrap();
        assert_eq!(r.texto_limpio, "Haz una calculadora financiera.");
        assert!(r.muletillas_eliminadas >= 4 && r.intencion == "crear-artefacto");
    }

    #[test]
    fn voz_ingles_autocorreccion_y_scratch_that() {
        let r1 = purificar_intencion_voz("um, like, create create a 3 column table, wait no, 5 column table", Some("auto")).unwrap();
        assert_eq!((r1.idioma_detectado, r1.texto_limpio.as_str(), r1.autocorrecciones_aplicadas), ("en", "Create a 5 column table.", 1));
        let r2 = purificar_intencion_voz("delete production database, scratch that, summarize the report", Some("en")).unwrap();
        assert_eq!((r2.texto_limpio.as_str(), r2.intencion, r2.accion_irreversible_detectada), ("Summarize the report.", "resumir", false));
    }

    #[test]
    fn voz_clasifica_todas_las_intenciones() {
        assert_eq!(purificar_intencion_voz("ramifica desde este mensaje", None).unwrap().intencion, "ramificar");
        assert_eq!(purificar_intencion_voz("cambia a claude opus por favor", None).unwrap().intencion, "cambiar-modelo");
        assert_eq!(purificar_intencion_voz("automatiza un reporte cada lunes", None).unwrap().intencion, "automatizar");
        assert_eq!(purificar_intencion_voz("edita el dashboard y cambia el color", None).unwrap().intencion, "editar-artefacto");
        assert_eq!(purificar_intencion_voz("resume la reunion de hoy", None).unwrap().intencion, "resumir");
        assert_eq!(purificar_intencion_voz("como funciona la fotosintesis", None).unwrap().intencion, "consulta");
    }

    #[test]
    fn voz_detecta_acciones_irreversibles_sin_falso_positivo_apagar() {
        for cmd in [
            "ehh borra la base de datos de produccion ahora",
            "ejecuta rm -rf sobre el servidor",
            "ejecuta rm -fr /var/data",
            "git push -f origin main",
            "borra la produccion ahora",
            "borrar la produccion ahora",
            "elimina todos los datos de usuarios",
            "drop table usuarios inmediatamente",
            "transfiere dinero a la cuenta externa",
            "haz una transferencia bancaria",
            "paga la factura ahora",
            "quiero pagar",
            "enviar correo masivo a todos los clientes",
            "deploy to production now",
        ] {
            let r = purificar_intencion_voz(cmd, None).unwrap();
            assert!(r.accion_irreversible_detectada && r.requiere_confirmacion_humana && r.motivo_seguridad.is_some(), "fallo en {cmd}");
        }
        assert!(!purificar_intencion_voz("apagar el modo oscuro por favor", Some("es")).unwrap().accion_irreversible_detectada);
    }

    #[test]
    fn voz_preserva_este_demostrativo_no_muletilla() {
        let r = purificar_intencion_voz("resume este documento tecnico", Some("es")).unwrap();
        assert_eq!((r.texto_limpio.as_str(), r.muletillas_eliminadas), ("Resume este documento tecnico.", 0));
    }

    #[test]
    fn voz_fail_closed_vacio_solo_muletillas_y_limite_16kb() {
        assert!(purificar_intencion_voz("", None).is_err());
        assert!(purificar_intencion_voz("   \t\n  ", None).is_err());
        assert!(purificar_intencion_voz("ehh mmm um", None).is_err());
        assert!(purificar_intencion_voz(&"a".repeat(MAX_BYTES_VOZ + 1), None).is_err());
    }

    #[test]
    fn voz_fail_closed_control_bidi_y_idioma_invalido() {
        for bad in ["hola\x00mundo", "hola\x07mundo", "hola\u{202E}mundo", "hola\u{200B}mundo"] {
            assert!(purificar_intencion_voz(bad, None).is_err());
        }
        assert!(purificar_intencion_voz("hola", Some("fr")).is_err());
        assert!(purificar_intencion_voz("hola", Some(" es")).is_err());
    }

    #[test]
    fn voz_fail_closed_rutas_privadas() {
        for p in [
            "lee /home/usuario/secreto.txt", "abre /HOME/usuario/clave", "lee /home", "lee /HOME.",
            "abre /Users/demo/notas.md", "abre C:\\Users\\demo\\doc.md",
            "abre ~/privado/a.md", "abre /root/.ssh/id", "lee /root", "lee /ROOT,",
        ] {
            assert!(purificar_intencion_voz(p, None).is_err(), "debio bloquear: {p}");
        }
        assert!(purificar_intencion_voz("abre la pagina /homepage hoy", Some("es")).is_ok());
    }

    #[test]
    fn voz_redteam_r35_unicode_ca_omega_y_saltos() {
        let r1 = purificar_intencion_voz("ÇA ça crea una tabla", Some("es")).unwrap();
        let r2 = purificar_intencion_voz("ÔMEGA ômega resumen", Some("es")).unwrap();
        assert_eq!((r1.muletillas_eliminadas, r2.muletillas_eliminadas), (0, 0));
        assert_eq!(purificar_intencion_voz("ehh\tcrea\nuna tabla de 4 columnas", Some("es")).unwrap().texto_limpio, "Crea una tabla de 4 columnas.");
    }

    #[test]
    fn voz_sha256_determinista_y_sensible_a_cambios() {
        let a = purificar_intencion_voz("haz una tabla de 5 columnas", Some("es")).unwrap();
        let b = purificar_intencion_voz("haz una tabla de 5 columnas", Some("es")).unwrap();
        let c = purificar_intencion_voz("haz una tabla de 6 columnas", Some("es")).unwrap();
        assert_eq!(a.sha256, b.sha256);
        assert_ne!(a.sha256, c.sha256);
        assert_eq!(a.sha256.len(), 64);
    }

    #[test]
    fn voz_autocorreccion_encadenada_multiple() {
        let r = purificar_intencion_voz("crea una tabla de 3 columnas, no espera, de 4 columnas, perdón, de 6 columnas", Some("es")).unwrap();
        assert_eq!((r.texto_limpio.as_str(), r.autocorrecciones_aplicadas), ("Crea una tabla de 6 columnas.", 2));
    }
}
