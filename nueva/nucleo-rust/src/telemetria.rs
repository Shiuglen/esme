//! Auditor perceptual de color UI en Rust puro `std` (0 crates externos, 0 `unsafe`):
//! - Luminancia relativa sRGB exacta (IEC 61966-2-1)
//! - Ratio de contraste WCAG 2.1 (`1.0..=21.0`) y banderas AA / AAA
//! - Contraste perceptual APCA-W3 0.0.98G-4g `Lc` (`0.0..=108.0` absoluto + signo de polaridad)
//! - Sugerencia automatica de color legible conservando el matiz cuando falla AA o APCA
//! - Sello criptografico `sha256` determinista (tope <= 64 pares)

use crate::sha256::sha256_hex;

pub const MAX_PARES_TELEMETRIA_UI: usize = 64;

// Constantes oficiales APCA-W3 0.0.98G-4g
const APCA_MAIN_TRC: f64 = 2.4;
const APCA_S_RCO: f64 = 0.2126729;
const APCA_S_GCO: f64 = 0.7151522;
const APCA_S_BCO: f64 = 0.0721750;
const APCA_BLK_THRS: f64 = 0.022;
const APCA_BLK_CLMP: f64 = 1.414;
const APCA_DELTA_Y_MIN: f64 = 0.0005;
const APCA_NORM_BG: f64 = 0.56;
const APCA_NORM_TXT: f64 = 0.57;
const APCA_REV_BG: f64 = 0.65;
const APCA_REV_TXT: f64 = 0.62;
const APCA_SCALE_BOW: f64 = 1.14;
const APCA_SCALE_WOB: f64 = 1.14;
const APCA_LO_BOW_OFFSET: f64 = 0.027;
const APCA_LO_WOB_OFFSET: f64 = 0.027;
const APCA_LO_CLIP: f64 = 0.1;

#[derive(Debug, Clone)]
pub struct ParContrasteEntrada {
    pub id: String,
    pub frente: String,
    pub fondo: String,
    pub es_grande: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResultadoParContraste {
    pub id: String,
    pub frente: String,
    pub fondo: String,
    pub es_grande: bool,
    pub luminancia_frente: f64,
    pub luminancia_fondo: f64,
    pub ratio_wcag: f64,
    pub apca_lc: f64,
    pub apca_lc_con_signo: f64,
    pub polaridad: &'static str,
    pub aprobado_aa: bool,
    pub aprobado_aaa: bool,
    pub aprobado_apca: bool,
    pub sugerencia_frente: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResultadoTelemetriaUi {
    pub resultados: Vec<ResultadoParContraste>,
    pub total_pares: u64,
    pub aprobados_aa: u64,
    pub aprobados_aaa: u64,
    pub aprobados_apca: u64,
    pub tasa_aprobacion_pct: f64,
    pub sha256: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rgb {
    pub r: u8,
    pub g: u8,
    pub b: u8,
}

impl Rgb {
    pub fn to_hex(self) -> String {
        format!("#{:02X}{:02X}{:02X}", self.r, self.g, self.b)
    }
}

pub fn parsear_color_hex(crudo: &str) -> Result<Rgb, String> {
    if crudo.bytes().any(|b| b < 0x20 || b == 0x7f) {
        return Err("color hexadecimal contiene caracteres de control prohibidos".to_string());
    }
    let s = crudo.trim_matches(' ');
    let hex = s
        .strip_prefix('#')
        .ok_or_else(|| "color hexadecimal debe comenzar con '#'".to_string())?;
    let bytes = hex.as_bytes();

    match bytes.len() {
        3 => {
            let r = parse_nibble(bytes[0])?;
            let g = parse_nibble(bytes[1])?;
            let b = parse_nibble(bytes[2])?;
            Ok(Rgb {
                r: (r << 4) | r,
                g: (g << 4) | g,
                b: (b << 4) | b,
            })
        }
        6 => {
            let r = (parse_nibble(bytes[0])? << 4) | parse_nibble(bytes[1])?;
            let g = (parse_nibble(bytes[2])? << 4) | parse_nibble(bytes[3])?;
            let b = (parse_nibble(bytes[4])? << 4) | parse_nibble(bytes[5])?;
            Ok(Rgb { r, g, b })
        }
        _ => Err("formato de color hexadecimal invalido (se espera #RGB o #RRGGBB)".to_string()),
    }
}

fn parse_nibble(b: u8) -> Result<u8, String> {
    match b {
        b'0'..=b'9' => Ok(b - b'0'),
        b'a'..=b'f' => Ok(b - b'a' + 10),
        b'A'..=b'F' => Ok(b - b'A' + 10),
        _ => Err("digito hexadecimal invalido en color".to_string()),
    }
}

/// Luminancia relativa sRGB exacta segun IEC 61966-2-1 / WCAG 2.1.
pub fn luminancia_relativa_srgb(rgb: Rgb) -> f64 {
    let r = linearizar_canal_srgb(rgb.r);
    let g = linearizar_canal_srgb(rgb.g);
    let b = linearizar_canal_srgb(rgb.b);
    (0.2126 * r + 0.7152 * g + 0.0722 * b).clamp(0.0, 1.0)
}

fn linearizar_canal_srgb(canal: u8) -> f64 {
    let cs = (canal as f64) / 255.0;
    if cs <= 0.04045 {
        cs / 12.92
    } else {
        ((cs + 0.055) / 1.055).powf(2.4)
    }
}

/// Ratio de contraste WCAG 2.1 en [1.0, 21.0].
pub fn ratio_contraste_wcag(frente: Rgb, fondo: Rgb) -> f64 {
    let l1 = luminancia_relativa_srgb(frente);
    let l2 = luminancia_relativa_srgb(fondo);
    let hi = l1.max(l2);
    let lo = l1.min(l2);
    ((hi + 0.05) / (lo + 0.05)).clamp(1.0, 21.0)
}

/// Contraste perceptual APCA-W3 0.0.98G-4g con signo:
/// positivo = texto oscuro sobre fondo claro (BoW), negativo = texto claro sobre fondo oscuro (WoB).
pub fn contraste_apca_w3(frente: Rgb, fondo: Rgb) -> f64 {
    let y_txt_raw = luminancia_apca_srgb(frente);
    let y_bg_raw = luminancia_apca_srgb(fondo);

    let y_txt = soft_clamp_negro_apca(y_txt_raw);
    let y_bg = soft_clamp_negro_apca(y_bg_raw);

    if (y_bg - y_txt).abs() < APCA_DELTA_Y_MIN {
        return 0.0;
    }

    let lc = if y_bg > y_txt {
        let sapc = (y_bg.powf(APCA_NORM_BG) - y_txt.powf(APCA_NORM_TXT)) * APCA_SCALE_BOW;
        if sapc < APCA_LO_CLIP {
            0.0
        } else {
            (sapc - APCA_LO_BOW_OFFSET) * 100.0
        }
    } else {
        let sapc = (y_bg.powf(APCA_REV_BG) - y_txt.powf(APCA_REV_TXT)) * APCA_SCALE_WOB;
        if sapc > -APCA_LO_CLIP {
            0.0
        } else {
            (sapc + APCA_LO_WOB_OFFSET) * 100.0
        }
    };

    if lc.is_finite() {
        lc.clamp(-108.0, 108.0)
    } else {
        0.0
    }
}

fn luminancia_apca_srgb(rgb: Rgb) -> f64 {
    let r = ((rgb.r as f64) / 255.0).powf(APCA_MAIN_TRC);
    let g = ((rgb.g as f64) / 255.0).powf(APCA_MAIN_TRC);
    let b = ((rgb.b as f64) / 255.0).powf(APCA_MAIN_TRC);
    (APCA_S_RCO * r + APCA_S_GCO * g + APCA_S_BCO * b).clamp(0.0, 1.0)
}

fn soft_clamp_negro_apca(y: f64) -> f64 {
    if y > APCA_BLK_THRS {
        y
    } else {
        y + (APCA_BLK_THRS - y).powf(APCA_BLK_CLMP)
    }
}

fn cumple_umbrales(frente: Rgb, fondo: Rgb, es_grande: bool) -> (bool, bool, f64, f64) {
    let ratio = ratio_contraste_wcag(frente, fondo);
    let lc = contraste_apca_w3(frente, fondo).abs();
    let umbral_aa = if es_grande { 3.0 } else { 4.5 };
    let umbral_apca = if es_grande { 45.0 } else { 60.0 };
    (ratio >= umbral_aa, lc >= umbral_apca, ratio, lc)
}

fn mezclar_rgb(origen: Rgb, destino: Rgb, t: f64) -> Rgb {
    let f = t.clamp(0.0, 1.0);
    let lerp = |a: u8, b: u8| -> u8 {
        ((a as f64) + ((b as f64) - (a as f64)) * f)
            .round()
            .clamp(0.0, 255.0) as u8
    };
    Rgb {
        r: lerp(origen.r, destino.r),
        g: lerp(origen.g, destino.g),
        b: lerp(origen.b, destino.b),
    }
}

fn sugerir_frente_legible(frente: Rgb, fondo: Rgb, es_grande: bool) -> String {
    let blanco = Rgb { r: 255, g: 255, b: 255 };
    let negro = Rgb { r: 0, g: 0, b: 0 };
    let lum_fondo = luminancia_relativa_srgb(fondo);

    // Probar primero la direccion de mayor contraste perceptual y conservar el matiz original lo maximo posible
    let orden = if lum_fondo < 0.18 {
        [blanco, negro]
    } else {
        [negro, blanco]
    };

    let mut mejor_valido: Option<(f64, Rgb)> = None;
    for destino in orden {
        for paso in 1..=25 {
            let t = (paso as f64) / 25.0;
            let cand = mezclar_rgb(frente, destino, t);
            let (ok_aa, ok_apca, _, _) = cumple_umbrales(cand, fondo, es_grande);
            if ok_aa && ok_apca {
                match mejor_valido {
                    None => mejor_valido = Some((t, cand)),
                    Some((mejor_t, _)) if t < mejor_t => mejor_valido = Some((t, cand)),
                    _ => {}
                }
                break;
            }
        }
    }

    if let Some((_, cand)) = mejor_valido {
        return cand.to_hex();
    }

    // Respaldo extremo (p. ej. gris medio #767676): elegir el polo con mayor puntaje combinado
    let (_, _, r_bl, lc_bl) = cumple_umbrales(blanco, fondo, es_grande);
    let (_, _, r_ng, lc_ng) = cumple_umbrales(negro, fondo, es_grande);
    let score_bl = r_bl * 10.0 + lc_bl;
    let score_ng = r_ng * 10.0 + lc_ng;
    if score_bl >= score_ng {
        blanco.to_hex()
    } else {
        negro.to_hex()
    }
}

pub fn calcular_telemetria_ui(
    pares: &[ParContrasteEntrada],
) -> Result<ResultadoTelemetriaUi, String> {
    if pares.len() > MAX_PARES_TELEMETRIA_UI {
        return Err(format!(
            "numero de pares ({}) excede el limite maximo de {}",
            pares.len(),
            MAX_PARES_TELEMETRIA_UI
        ));
    }

    let mut resultados: Vec<ResultadoParContraste> = Vec::with_capacity(pares.len());
    let mut aprobados_aa: u64 = 0;
    let mut aprobados_aaa: u64 = 0;
    let mut aprobados_apca: u64 = 0;
    let mut aprobados_completos: u64 = 0;

    for par in pares {
        if par.id.trim().is_empty()
            || par.id.len() > 128
            || par.id.bytes().any(|b| b < 0x20 || b == 0x7f)
        {
            return Err("id de par de contraste invalido o con caracteres de control".to_string());
        }

        let rgb_frente = parsear_color_hex(&par.frente)
            .map_err(|e| format!("par '{}' frente: {e}", par.id))?;
        let rgb_fondo = parsear_color_hex(&par.fondo)
            .map_err(|e| format!("par '{}' fondo: {e}", par.id))?;

        let lum_frente = luminancia_relativa_srgb(rgb_frente);
        let lum_fondo = luminancia_relativa_srgb(rgb_fondo);
        let ratio_raw = ratio_contraste_wcag(rgb_frente, rgb_fondo);
        let lc_signo_raw = contraste_apca_w3(rgb_frente, rgb_fondo);
        let lc_abs_raw = lc_signo_raw.abs().clamp(0.0, 108.0);

        let umbral_aa = if par.es_grande { 3.0 } else { 4.5 };
        let umbral_aaa = if par.es_grande { 4.5 } else { 7.0 };
        let umbral_apca = if par.es_grande { 45.0 } else { 60.0 };

        let ok_aa = ratio_raw >= umbral_aa;
        let ok_aaa = ratio_raw >= umbral_aaa;
        let ok_apca = lc_abs_raw >= umbral_apca;

        if ok_aa {
            aprobados_aa += 1;
        }
        if ok_aaa {
            aprobados_aaa += 1;
        }
        if ok_apca {
            aprobados_apca += 1;
        }
        if ok_aa && ok_apca {
            aprobados_completos += 1;
        }

        let polaridad = if lc_signo_raw > 0.0 {
            "texto-oscuro-sobre-claro"
        } else if lc_signo_raw < 0.0 {
            "texto-claro-sobre-oscuro"
        } else {
            "neutra"
        };

        let sugerencia_frente = if ok_aa && ok_apca {
            None
        } else {
            Some(sugerir_frente_legible(rgb_frente, rgb_fondo, par.es_grande))
        };

        resultados.push(ResultadoParContraste {
            id: par.id.clone(),
            frente: rgb_frente.to_hex(),
            fondo: rgb_fondo.to_hex(),
            es_grande: par.es_grande,
            luminancia_frente: redondear_4(lum_frente),
            luminancia_fondo: redondear_4(lum_fondo),
            ratio_wcag: redondear_2(ratio_raw),
            apca_lc: redondear_2(lc_abs_raw),
            apca_lc_con_signo: redondear_2(lc_signo_raw),
            polaridad,
            aprobado_aa: ok_aa,
            aprobado_aaa: ok_aaa,
            aprobado_apca: ok_apca,
            sugerencia_frente,
        });
    }

    let total_pares = resultados.len() as u64;
    let tasa_aprobacion_pct = if total_pares == 0 {
        0.0
    } else {
        redondear_2(((aprobados_completos as f64) / (total_pares as f64)) * 100.0)
    };

    // Sello SHA-256 determinista del reporte de telemetria UI
    let mut firma = String::with_capacity(128 + resultados.len() * 96);
    firma.push_str("esme-telemetria-ui-v3.30.0\n");
    firma.push_str(&format!(
        "total={total_pares}|aa={aprobados_aa}|aaa={aprobados_aaa}|apca={aprobados_apca}|tasa={tasa_aprobacion_pct:.2}\n"
    ));
    for r in &resultados {
        firma.push_str(&format!(
            "{}|{}|{}|{}|{:.2}|{:.2}|{}|{}|{}|{}\n",
            r.id,
            r.frente,
            r.fondo,
            u8::from(r.es_grande),
            r.ratio_wcag,
            r.apca_lc_con_signo,
            u8::from(r.aprobado_aa),
            u8::from(r.aprobado_aaa),
            u8::from(r.aprobado_apca),
            r.sugerencia_frente.as_deref().unwrap_or("-"),
        ));
    }
    let sha256 = sha256_hex(firma.as_bytes());

    Ok(ResultadoTelemetriaUi {
        resultados,
        total_pares,
        aprobados_aa,
        aprobados_aaa,
        aprobados_apca,
        tasa_aprobacion_pct,
        sha256,
    })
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

    fn par(id: &str, frente: &str, fondo: &str, es_grande: bool) -> ParContrasteEntrada {
        ParContrasteEntrada {
            id: id.into(),
            frente: frente.into(),
            fondo: fondo.into(),
            es_grande,
        }
    }

    #[test]
    fn telemetria_parsea_rgb_corto_y_largo_y_rechaza_invalidos() {
        assert_eq!(parsear_color_hex("#fff").unwrap(), Rgb { r: 255, g: 255, b: 255 });
        assert_eq!(parsear_color_hex("#000").unwrap(), Rgb { r: 0, g: 0, b: 0 });
        assert_eq!(parsear_color_hex("#f80").unwrap(), Rgb { r: 255, g: 136, b: 0 });
        assert_eq!(parsear_color_hex("#F6F1EA").unwrap(), Rgb { r: 246, g: 241, b: 234 });

        for malo in ["", "FFFFFF", "#12", "#1234", "#12345", "#1234567", "#GGGGGG", "#FFF\n", "rgb(0,0,0)"] {
            assert!(parsear_color_hex(malo).is_err(), "debio rechazar color: {malo:?}");
        }
    }

    #[test]
    fn telemetria_wcag_y_apca_vectores_canonicos() {
        // Negro sobre blanco: WCAG 21.0 exacto, APCA +106.04 aprox (BoW)
        let negro = Rgb { r: 0, g: 0, b: 0 };
        let blanco = Rgb { r: 255, g: 255, b: 255 };
        assert!((ratio_contraste_wcag(negro, blanco) - 21.0).abs() < 1e-6);
        let lc_bow = contraste_apca_w3(negro, blanco);
        assert!(lc_bow > 105.0 && lc_bow <= 107.0, "Lc BoW inesperado: {lc_bow}");

        // Blanco sobre negro: WCAG 21.0 exacto, APCA -107.88 aprox (WoB)
        let lc_wob = contraste_apca_w3(blanco, negro);
        assert!(
            (-108.0..-107.0).contains(&lc_wob),
            "Lc WoB inesperado: {lc_wob}"
        );

        // Mismo color: WCAG 1.0, APCA 0.0
        assert!((ratio_contraste_wcag(blanco, blanco) - 1.0).abs() < 1e-6);
        assert_eq!(contraste_apca_w3(blanco, blanco), 0.0);
    }

    #[test]
    fn telemetria_paleta_esme_atardecer_obsidiana_marfil_aaa() {
        let pares = vec![
            par("obsidiana-texto", "#F6F1EA", "#120F0D", false),
            par("marfil-texto", "#1A1715", "#FAF6F0", false),
            par("atardecer-titulo", "#FFF8F0", "#1E1614", true),
        ];
        let res = calcular_telemetria_ui(&pares).expect("paleta valida");
        assert_eq!(res.total_pares, 3);
        assert_eq!(res.aprobados_aa, 3);
        assert_eq!(res.aprobados_aaa, 3);
        assert_eq!(res.aprobados_apca, 3);
        assert_eq!(res.tasa_aprobacion_pct, 100.0);
        assert_eq!(res.sha256.len(), 64);

        for item in &res.resultados {
            assert!(item.aprobado_aa);
            assert!(item.aprobado_aaa);
            assert!(item.aprobado_apca);
            assert!(item.sugerencia_frente.is_none());
            assert!(item.ratio_wcag >= 12.0);
            assert!(item.apca_lc >= 90.0);
        }
    }

    #[test]
    fn telemetria_detecta_par_ilegible_y_sugiere_color_legible() {
        let pares = vec![
            par("bueno", "#F6F1EA", "#120F0D", false),
            par("ilegible-oscuro", "#2A2523", "#120F0D", false),
            par("ilegible-claro", "#D8D2CA", "#FAF6F0", false),
        ];
        let res = calcular_telemetria_ui(&pares).expect("evaluacion ok");
        assert_eq!(res.total_pares, 3);
        assert_eq!(res.aprobados_aa, 1);
        assert_eq!(res.aprobados_apca, 1);
        assert!((res.tasa_aprobacion_pct - 33.33).abs() < 0.02);

        // Verificar que las sugerencias generadas realmente aprueban AA y APCA
        for idx in [1usize, 2usize] {
            let item = &res.resultados[idx];
            assert!(!item.aprobado_aa);
            assert!(!item.aprobado_apca);
            let sug_hex = item
                .sugerencia_frente
                .as_ref()
                .expect("debe sugerir color legible");
            let sug_rgb = parsear_color_hex(sug_hex).expect("sugerencia debe ser #RRGGBB valido");
            let bg_rgb = parsear_color_hex(&item.fondo).unwrap();
            assert!(ratio_contraste_wcag(sug_rgb, bg_rgb) >= 4.5);
            assert!(contraste_apca_w3(sug_rgb, bg_rgb).abs() >= 60.0);
        }
    }

    #[test]
    fn telemetria_texto_grande_usa_umbrales_aa_3_y_apca_45() {
        // #767676 sobre #FFFFFF tiene ratio ~4.54 y APCA ~71 -> pasa ambos;
        // #929292 sobre #FFFFFF tiene ratio ~3.13 y APCA ~58.2 -> falla cuerpo (4.5/60) pero aprueba grande (3.0/45)
        let cuerpo = calcular_telemetria_ui(&[par("cuerpo", "#929292", "#FFFFFF", false)]).unwrap();
        let grande = calcular_telemetria_ui(&[par("grande", "#929292", "#FFFFFF", true)]).unwrap();

        assert!(!cuerpo.resultados[0].aprobado_aa);
        assert!(!cuerpo.resultados[0].aprobado_apca);
        assert!(cuerpo.resultados[0].sugerencia_frente.is_some());

        assert!(grande.resultados[0].aprobado_aa);
        assert!(grande.resultados[0].aprobado_apca);
        assert!(grande.resultados[0].sugerencia_frente.is_none());
    }

    #[test]
    fn telemetria_limites_antidos_y_vacio_determinista() {
        let vacio = calcular_telemetria_ui(&[]).unwrap();
        assert_eq!(vacio.total_pares, 0);
        assert_eq!(vacio.tasa_aprobacion_pct, 0.0);
        assert_eq!(vacio.sha256.len(), 64);

        let demasiados: Vec<ParContrasteEntrada> = (0..65)
            .map(|i| par(&format!("p{i}"), "#FFF", "#000", false))
            .collect();
        assert!(calcular_telemetria_ui(&demasiados).is_err());

        // Determinismo exacto
        let a = calcular_telemetria_ui(&[par("x", "#F6F1EA", "#120F0D", false)]).unwrap();
        let b = calcular_telemetria_ui(&[par("x", "#f6f1ea", "#120f0d", false)]).unwrap();
        assert_eq!(a, b);
    }

    #[test]
    fn telemetria_rechaza_id_en_blanco_control_y_hex_multibyte() {
        for id_invalido in ["", "   ", "\t\n", "a\x00b", "a\nb"] {
            let res = calcular_telemetria_ui(&[par(id_invalido, "#FFF", "#000", false)]);
            assert!(
                res.is_err(),
                "debio rechazar id invalido: {id_invalido:?}"
            );
        }
        assert!(calcular_telemetria_ui(&[par("ok", "#🔥1234", "#000", false)]).is_err());
        assert!(calcular_telemetria_ui(&[par("ok", "#FFF\r\n", "#000", false)]).is_err());
        assert!(calcular_telemetria_ui(&[par("ok", "\x00#FFF", "#000", false)]).is_err());
    }
}
