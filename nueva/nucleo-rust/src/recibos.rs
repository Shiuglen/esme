//! Capacidad Rust #13 (`verificar_cadena_recibos_y_presupuesto`, Esme v3.33.0):
//! Cadena criptografica SHA-256 de recibos, certificados de desaprendizaje y control
//! fail-closed de presupuesto USD en Rust puro `std` (0 crates externos, 0 `unsafe`).

use std::collections::HashSet;

use crate::sha256::sha256_hex;

pub const HASH_GENESIS_CADENA: &str =
    "0000000000000000000000000000000000000000000000000000000000000000";
pub const MAX_RECIBOS_CADENA: usize = 256;
pub const MAX_PRESUPUESTO_CADENA_USD: f64 = 10_000.0;
pub const MAX_COSTO_RECIBO_USD: f64 = 10_000.0;
pub const MAX_TOKENS_RECIBO: u64 = 100_000_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModoCadenaRecibos {
    Verificar,
    Sellar,
}

impl ModoCadenaRecibos {
    pub fn parsear(s: &str) -> Result<Self, String> {
        if tiene_espacio_control_o_bidi(s) {
            return Err("modo contiene espacios o control/bidi prohibidos".into());
        }
        match s {
            "verificar" => Ok(Self::Verificar),
            "sellar" => Ok(Self::Sellar),
            _ => Err("modo invalido (valores validos: verificar, sellar)".into()),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Verificar => "verificar",
            Self::Sellar => "sellar",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TipoReciboCadena {
    Mision,
    Aprobacion,
    Migracion,
    Desaprendizaje,
    Centinela,
    Checkpoint,
}

impl TipoReciboCadena {
    pub fn parsear(s: &str) -> Result<Self, String> {
        if tiene_espacio_control_o_bidi(s) {
            return Err("tipo de recibo contiene espacios o control/bidi prohibidos".into());
        }
        match s {
            "mision" => Ok(Self::Mision),
            "aprobacion" => Ok(Self::Aprobacion),
            "migracion" => Ok(Self::Migracion),
            "desaprendizaje" => Ok(Self::Desaprendizaje),
            "centinela" => Ok(Self::Centinela),
            "checkpoint" => Ok(Self::Checkpoint),
            _ => Err("tipo de recibo invalido".into()),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Mision => "mision",
            Self::Aprobacion => "aprobacion",
            Self::Migracion => "migracion",
            Self::Desaprendizaje => "desaprendizaje",
            Self::Centinela => "centinela",
            Self::Checkpoint => "checkpoint",
        }
    }
}

#[derive(Debug, Clone)]
pub struct ReciboCadenaEntrada {
    pub id: String,
    pub tipo: String,
    pub resumen: String,
    pub costo_usd: f64,
    pub tokens: u64,
    pub en_iso: String,
    pub entidad_afectada: Option<String>,
    pub hash_previo: Option<String>,
    pub hash_actual: Option<String>,
}

#[derive(Debug, Clone)]
pub struct EntradaCadenaRecibos {
    pub modo: String,
    pub presupuesto_max_usd: Option<f64>,
    pub hash_previo_base: Option<String>,
    pub recibos: Vec<ReciboCadenaEntrada>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ReciboCadenaSellado {
    pub id: String,
    pub tipo: &'static str,
    pub resumen: String,
    pub costo_usd: f64,
    pub tokens: u64,
    pub en_iso: String,
    pub entidad_afectada: Option<String>,
    pub hash_previo: String,
    pub hash_actual: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResultadoCadenaRecibos {
    pub modo: &'static str,
    pub cadena_intacta: bool,
    pub total_recibos: u64,
    pub indice_rotura: Option<u64>,
    pub motivo_rotura: Option<String>,
    pub costo_total_usd: f64,
    pub tokens_totales: u64,
    pub presupuesto_max_usd: Option<f64>,
    pub supera_presupuesto: bool,
    pub pausa_requerida: bool,
    pub margen_restante_usd: Option<f64>,
    pub certificados_desaprendizaje: u64,
    pub hash_raiz_cadena: String,
    pub recibos_sellados: Vec<ReciboCadenaSellado>,
}

pub fn verificar_cadena_recibos_y_presupuesto(
    entrada: &EntradaCadenaRecibos,
) -> Result<ResultadoCadenaRecibos, String> {
    let modo = ModoCadenaRecibos::parsear(&entrada.modo)?;
    let presupuesto_max_usd = match entrada.presupuesto_max_usd {
        Some(p) if p.is_finite() && p > 0.0 && p <= MAX_PRESUPUESTO_CADENA_USD => {
            Some(redondear_6(p))
        }
        Some(_) => {
            return Err(format!(
                "presupuestoMaxUsd debe ser finito en (0, {MAX_PRESUPUESTO_CADENA_USD}]"
            ))
        }
        None => None,
    };
    let hash_base = match entrada.hash_previo_base.as_deref() {
        Some(h) => {
            validar_hash_sha256_hex(h, "hashPrevioBase")?;
            h.to_string()
        }
        None => HASH_GENESIS_CADENA.to_string(),
    };
    if entrada.recibos.len() > MAX_RECIBOS_CADENA {
        return Err(format!("recibos excede el maximo permitido de {MAX_RECIBOS_CADENA}"));
    }

    let mut ids_vistos: HashSet<&str> = HashSet::with_capacity(entrada.recibos.len());
    let mut tipos_validados: Vec<TipoReciboCadena> = Vec::with_capacity(entrada.recibos.len());
    for r in &entrada.recibos {
        let tipo = validar_recibo_fail_closed(r)?;
        if !ids_vistos.insert(r.id.as_str()) {
            return Err(format!("id de recibo duplicado: '{}'", r.id));
        }
        tipos_validados.push(tipo);
    }

    let mut hash_esperado_prev = hash_base.clone();
    let mut cadena_intacta = true;
    let mut indice_rotura: Option<u64> = None;
    let mut motivo_rotura: Option<String> = None;
    let mut costo_total_raw = 0.0_f64;
    let mut tokens_totales = 0_u64;
    let mut certificados_desaprendizaje = 0_u64;
    let mut recibos_sellados: Vec<ReciboCadenaSellado> = Vec::with_capacity(entrada.recibos.len());

    for (idx, (r, tipo)) in entrada.recibos.iter().zip(tipos_validados).enumerate() {
        let costo_norm = normalizar_costo(r.costo_usd);
        let entidad_limpia = r
            .entidad_afectada
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);
        let hash_esperado_actual = calcular_hash_recibo_canonico(
            &hash_esperado_prev,
            &r.id,
            tipo.as_str(),
            &r.resumen,
            costo_norm,
            r.tokens,
            &r.en_iso,
            entidad_limpia.as_deref().unwrap_or(""),
        );

        let (hash_previo_out, hash_actual_out) = match modo {
            ModoCadenaRecibos::Sellar => (hash_esperado_prev.clone(), hash_esperado_actual.clone()),
            ModoCadenaRecibos::Verificar => {
                let prev_rec = r.hash_previo.as_deref().unwrap_or("");
                let act_rec = r.hash_actual.as_deref().unwrap_or("");
                if cadena_intacta && prev_rec != hash_esperado_prev {
                    cadena_intacta = false;
                    indice_rotura = Some(idx as u64);
                    motivo_rotura = Some(format!(
                        "hashPrevio no coincide con el eslabon anterior en recibo '{}'",
                        r.id
                    ));
                } else if cadena_intacta && act_rec != hash_esperado_actual {
                    cadena_intacta = false;
                    indice_rotura = Some(idx as u64);
                    motivo_rotura = Some(format!("hashActual alterado o ausente en recibo '{}'", r.id));
                }
                let p_out = if prev_rec.is_empty() { &hash_esperado_prev } else { prev_rec };
                let a_out = if act_rec.is_empty() { &hash_esperado_actual } else { act_rec };
                (p_out.to_string(), a_out.to_string())
            }
        };

        costo_total_raw += costo_norm;
        tokens_totales = tokens_totales.saturating_add(r.tokens);
        if tipo == TipoReciboCadena::Desaprendizaje {
            certificados_desaprendizaje += 1;
        }
        recibos_sellados.push(ReciboCadenaSellado {
            id: r.id.clone(),
            tipo: tipo.as_str(),
            resumen: r.resumen.clone(),
            costo_usd: costo_norm,
            tokens: r.tokens,
            en_iso: r.en_iso.clone(),
            entidad_afectada: entidad_limpia,
            hash_previo: hash_previo_out,
            hash_actual: hash_actual_out,
        });
        hash_esperado_prev = hash_esperado_actual;
    }

    let costo_total_usd = redondear_6(costo_total_raw.max(0.0));
    let supera_presupuesto = presupuesto_max_usd.is_some_and(|m| costo_total_usd > m + 1e-9);
    let margen_restante_usd =
        presupuesto_max_usd.map(|m| redondear_6((m - costo_total_usd).max(0.0)));
    let hash_raiz_cadena = recibos_sellados
        .last()
        .map(|r| r.hash_actual.clone())
        .unwrap_or(hash_base);

    Ok(ResultadoCadenaRecibos {
        modo: modo.as_str(),
        cadena_intacta,
        total_recibos: recibos_sellados.len() as u64,
        indice_rotura,
        motivo_rotura,
        costo_total_usd,
        tokens_totales,
        presupuesto_max_usd,
        supera_presupuesto,
        pausa_requerida: supera_presupuesto,
        margen_restante_usd,
        certificados_desaprendizaje,
        hash_raiz_cadena,
        recibos_sellados,
    })
}

#[allow(clippy::too_many_arguments)]
pub fn calcular_hash_recibo_canonico(
    hash_previo: &str,
    id: &str,
    tipo: &str,
    resumen: &str,
    costo_usd: f64,
    tokens: u64,
    en_iso: &str,
    entidad_afectada: &str,
) -> String {
    let costo_norm = normalizar_costo(costo_usd);
    let carga = format!(
        "{hash_previo}\0{}:{id}\0{tipo}\0{}:{resumen}\0{costo_norm:.6}\0{tokens}\0{en_iso}\0{}:{entidad_afectada}",
        id.len(),
        resumen.len(),
        entidad_afectada.len(),
    );
    sha256_hex(carga.as_bytes())
}

fn normalizar_costo(c: f64) -> f64 {
    if c == 0.0 {
        0.0
    } else {
        c
    }
}

fn validar_recibo_fail_closed(r: &ReciboCadenaEntrada) -> Result<TipoReciboCadena, String> {
    if r.id.is_empty() || r.id.len() > 128 || tiene_espacio_control_o_bidi(&r.id) {
        return Err("id de recibo vacio, >128 bytes o contiene espacios/control/bidi".into());
    }
    if contiene_ruta_privada(&r.id) {
        return Err("ruta privada prohibida en id de recibo".into());
    }
    let tipo = TipoReciboCadena::parsear(&r.tipo)?;

    if r.resumen.trim().is_empty() || r.resumen.len() > 512 || tiene_control_o_bidi(&r.resumen) {
        return Err(format!("resumen invalido o con control/bidi en recibo '{}'", r.id));
    }
    if contiene_ruta_privada(&r.resumen) {
        return Err(format!("ruta privada prohibida en resumen de recibo '{}'", r.id));
    }
    if !r.costo_usd.is_finite() || !(0.0..=MAX_COSTO_RECIBO_USD).contains(&r.costo_usd) {
        return Err(format!("costoUsd invalido en recibo '{}'", r.id));
    }
    if r.tokens > MAX_TOKENS_RECIBO {
        return Err(format!("tokens excede limite permitido en recibo '{}'", r.id));
    }
    if r.en_iso.len() < 10
        || r.en_iso.len() > 64
        || tiene_espacio_control_o_bidi(&r.en_iso)
        || !r.en_iso.is_ascii()
        || contiene_ruta_privada(&r.en_iso)
    {
        return Err(format!("enIso invalido en recibo '{}'", r.id));
    }
    if let Some(ref ent) = r.entidad_afectada {
        if ent.len() > 256 || tiene_control_o_bidi(ent) || contiene_ruta_privada(ent) {
            return Err(format!("entidadAfectada invalida o privada en recibo '{}'", r.id));
        }
    }
    for (campo, valor) in [
        ("hashPrevio", r.hash_previo.as_deref()),
        ("hashActual", r.hash_actual.as_deref()),
    ] {
        if let Some(h) = valor {
            if h.len() > 128 || tiene_espacio_control_o_bidi(h) || contiene_ruta_privada(h) {
                return Err(format!("{campo} invalido o inseguro en recibo '{}'", r.id));
            }
        }
    }
    Ok(tipo)
}

fn validar_hash_sha256_hex(h: &str, campo: &str) -> Result<(), String> {
    let hex_ok = h.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
    if h.len() != 64 || tiene_espacio_control_o_bidi(h) || !hex_ok {
        return Err(format!("{campo} debe ser SHA-256 hex minuscula de 64 chars"));
    }
    Ok(())
}

fn tiene_bidi_o_zwsp(s: &str) -> bool {
    s.chars().any(|c| {
        matches!(
            c,
            '\u{200B}'..='\u{200F}'
                | '\u{202A}'..='\u{202E}'
                | '\u{2066}'..='\u{2069}'
                | '\u{FEFF}'
        )
    })
}

fn tiene_espacio_control_o_bidi(s: &str) -> bool {
    s.bytes().any(|b| b <= 0x20 || b == 0x7f) || tiene_bidi_o_zwsp(s)
}

fn tiene_control_o_bidi(s: &str) -> bool {
    s.bytes().any(|b| b < 0x20 || b == 0x7f) || tiene_bidi_o_zwsp(s)
}

fn contiene_ruta_privada(s: &str) -> bool {
    let low = s.to_ascii_lowercase();
    low.contains("/home/")
        || low.contains("/users/")
        || low.contains("\\users\\")
        || low.contains("/root/")
        || low.contains("~/")
        || low.contains("~\\")
}

fn redondear_6(v: f64) -> f64 {
    if v.is_finite() {
        normalizar_costo((v * 1_000_000.0).round() / 1_000_000.0)
    } else {
        0.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rec(id: &str, tipo: &str, resumen: &str, costo: f64, tokens: u64) -> ReciboCadenaEntrada {
        ReciboCadenaEntrada {
            id: id.into(), tipo: tipo.into(), resumen: resumen.into(), costo_usd: costo, tokens,
            en_iso: "2026-12-01T19:30:00Z".into(), entidad_afectada: None, hash_previo: None, hash_actual: None,
        }
    }

    fn eval(
        modo: &str,
        presupuesto: Option<f64>,
        base: Option<&str>,
        recibos: Vec<ReciboCadenaEntrada>,
    ) -> Result<ResultadoCadenaRecibos, String> {
        verificar_cadena_recibos_y_presupuesto(&EntradaCadenaRecibos {
            modo: modo.into(), presupuesto_max_usd: presupuesto,
            hash_previo_base: base.map(ToString::to_string), recibos,
        })
    }

    fn a_verif(sellados: &[ReciboCadenaSellado]) -> Vec<ReciboCadenaEntrada> {
        sellados
            .iter()
            .map(|s| ReciboCadenaEntrada {
                id: s.id.clone(), tipo: s.tipo.into(), resumen: s.resumen.clone(),
                costo_usd: s.costo_usd, tokens: s.tokens, en_iso: s.en_iso.clone(),
                entidad_afectada: s.entidad_afectada.clone(),
                hash_previo: Some(s.hash_previo.clone()), hash_actual: Some(s.hash_actual.clone()),
            })
            .collect()
    }

    #[test]
    fn recibos_cadena_vacia_y_hash_genesis() {
        let res = eval("verificar", Some(5.0), None, vec![]).unwrap();
        assert!(res.cadena_intacta && !res.pausa_requerida && res.total_recibos == 0);
        assert_eq!(res.hash_raiz_cadena, HASH_GENESIS_CADENA);
        assert_eq!(res.margen_restante_usd, Some(5.0));
    }

    #[test]
    fn recibos_sellar_y_verificar_cadena_intacta() {
        let mut r2 = rec("r-2", "desaprendizaje", "Olvido verificado", 0.015, 420);
        r2.entidad_afectada = Some("mem-99".into());
        let s = eval("sellar", Some(1.0), None, vec![
            rec("r-1", "mision", "Plan inicial", 0.04, 1200),
            r2,
            rec("r-3", "checkpoint", "Punto seguro", 0.0, 0),
        ]).unwrap();
        assert!(s.cadena_intacta && s.total_recibos == 3 && s.certificados_desaprendizaje == 1);
        assert_eq!(s.recibos_sellados[0].hash_previo, HASH_GENESIS_CADENA);
        assert_eq!(s.recibos_sellados[1].hash_previo, s.recibos_sellados[0].hash_actual);

        let v = eval("verificar", Some(1.0), None, a_verif(&s.recibos_sellados)).unwrap();
        assert!(v.cadena_intacta && v.indice_rotura.is_none());
        assert_eq!(v.hash_raiz_cadena, s.hash_raiz_cadena);
    }

    #[test]
    fn recibos_detecta_tampering_en_campo_resumen_y_entidad() {
        let mut r2 = rec("r-2", "desaprendizaje", "Borrado", 0.01, 100);
        r2.entidad_afectada = Some("mem-1".into());
        let s = eval("sellar", None, None, vec![rec("r-1", "mision", "Original", 0.02, 500), r2]).unwrap();

        let mut alt1 = a_verif(&s.recibos_sellados);
        alt1[1].resumen = "Alterado".into();
        let v1 = eval("verificar", None, None, alt1).unwrap();
        assert!(!v1.cadena_intacta && v1.indice_rotura == Some(1));

        let mut alt2 = a_verif(&s.recibos_sellados);
        alt2[1].entidad_afectada = Some("mem-2".into());
        let v2 = eval("verificar", None, None, alt2).unwrap();
        assert!(!v2.cadena_intacta && v2.indice_rotura == Some(1));
    }

    #[test]
    fn recibos_detecta_tampering_en_costo_y_tokens() {
        let s = eval("sellar", None, None, vec![rec("r-1", "mision", "Original", 0.02, 500)]).unwrap();

        let mut alt_c = a_verif(&s.recibos_sellados);
        alt_c[0].costo_usd = 0.99;
        let vc = eval("verificar", None, None, alt_c).unwrap();
        assert!(!vc.cadena_intacta && vc.indice_rotura == Some(0));

        let mut alt_t = a_verif(&s.recibos_sellados);
        alt_t[0].tokens = 501;
        let vt = eval("verificar", None, None, alt_t).unwrap();
        assert!(!vt.cadena_intacta && vt.indice_rotura == Some(0));
    }

    #[test]
    fn recibos_detecta_tampering_en_orden_y_recibo_eliminado() {
        let s = eval("sellar", None, None, vec![
            rec("r-1", "mision", "Paso 1", 0.01, 100),
            rec("r-2", "migracion", "Paso 2", 0.02, 200),
            rec("r-3", "centinela", "Paso 3", 0.01, 150),
        ]).unwrap();

        let mut inv = a_verif(&s.recibos_sellados);
        inv.swap(0, 1);
        let vo = eval("verificar", None, None, inv).unwrap();
        assert!(!vo.cadena_intacta && vo.indice_rotura == Some(0));

        let mut del = a_verif(&s.recibos_sellados);
        del.remove(1);
        let vd = eval("verificar", None, None, del).unwrap();
        assert!(!vd.cadena_intacta && vd.indice_rotura == Some(1));
    }

    #[test]
    fn recibos_presupuesto_excedido_activa_pausa_requerida() {
        let ok = eval("sellar", Some(0.50), None, vec![rec("r-1", "mision", "Barato", 0.15, 900)]).unwrap();
        assert!(!ok.supera_presupuesto && !ok.pausa_requerida && ok.margen_restante_usd == Some(0.35));

        let exc = eval("sellar", Some(0.50), None, vec![
            rec("r-1", "mision", "Paso 1", 0.30, 2000),
            rec("r-2", "aprobacion", "Paso 2", 0.25, 1800),
        ]).unwrap();
        assert!(exc.supera_presupuesto && exc.pausa_requerida);
        assert_eq!((exc.costo_total_usd, exc.margen_restante_usd, exc.tokens_totales), (0.55, Some(0.0), 3800));
    }

    #[test]
    fn recibos_encadena_incrementalmente_con_hash_previo_base() {
        let b1 = eval("sellar", None, None, vec![rec("r-1", "migracion", "Importacion", 0.0, 0)]).unwrap();
        let b2 = eval("sellar", None, Some(&b1.hash_raiz_cadena), vec![rec("r-2", "desaprendizaje", "Borrado", 0.0, 0)]).unwrap();
        assert_eq!(b2.recibos_sellados[0].hash_previo, b1.hash_raiz_cadena);

        let mut juntos = a_verif(&b1.recibos_sellados);
        juntos.extend(a_verif(&b2.recibos_sellados));
        let v = eval("verificar", None, None, juntos).unwrap();
        assert!(v.cadena_intacta && v.certificados_desaprendizaje == 1);
    }

    #[test]
    fn recibos_vector_canonico_sha256_exacto() {
        let mut r = rec("r-1", "desaprendizaje", "Olvido verificado", 0.0125, 350);
        r.entidad_afectada = Some("mem-42".into());
        let esperado = sha256_hex(
            format!(
                "{HASH_GENESIS_CADENA}\0{}:r-1\0desaprendizaje\0{}:Olvido verificado\00.012500\0350\02026-12-01T19:30:00Z\0{}:mem-42",
                "r-1".len(),
                "Olvido verificado".len(),
                "mem-42".len(),
            )
            .as_bytes(),
        );
        assert_eq!(eval("sellar", None, None, vec![r]).unwrap().hash_raiz_cadena, esperado);
    }

    #[test]
    fn recibos_redteam_r33_inmune_a_pipe_forgery_y_normaliza_menos_cero() {
        // PoC #1 (R13_PIPE_FORGERY): falsificar $9999 -> $0 inyectando '|' debe fallar
        let mut caro = rec("r-pay", "mision", "Compra nube", 9999.0, 500);
        caro.entidad_afectada = Some("ok|0.000000|0|2026-12-01T19:30:00Z|".into());
        let s_caro = eval("sellar", Some(1.0), None, vec![caro]).unwrap();
        assert!(s_caro.supera_presupuesto && s_caro.pausa_requerida);

        let falso = ReciboCadenaEntrada {
            id: "r-pay".into(), tipo: "mision".into(),
            resumen: "Compra nube|9999.000000|500|2026-12-01T19:30:00Z|ok".into(),
            costo_usd: 0.0, tokens: 0, en_iso: "2026-12-01T19:30:00Z".into(),
            entidad_afectada: None,
            hash_previo: Some(s_caro.recibos_sellados[0].hash_previo.clone()),
            hash_actual: Some(s_caro.recibos_sellados[0].hash_actual.clone()),
        };
        let v_falso = eval("verificar", Some(1.0), None, vec![falso]).unwrap();
        assert!(!v_falso.cadena_intacta && v_falso.indice_rotura == Some(0));

        // PoC #2 (R13_NEG_ZERO_DIVERGENCE): -0.0 === +0.0 en hash y costoTotalUsd
        let s_pos = eval("sellar", None, None, vec![rec("r-z", "checkpoint", "Cero", 0.0, 0)]).unwrap();
        let s_neg = eval("sellar", None, None, vec![rec("r-z", "checkpoint", "Cero", -0.0, 0)]).unwrap();
        assert_eq!(s_pos.hash_raiz_cadena, s_neg.hash_raiz_cadena);
        assert!(s_neg.costo_total_usd.is_sign_positive());
        assert!(s_neg.recibos_sellados[0].costo_usd.is_sign_positive());
    }

    #[test]
    fn recibos_fail_closed_costo_y_presupuesto_invalidos() {
        for c in [-0.01, f64::NAN, f64::INFINITY, 10_000.5] {
            assert!(eval("sellar", None, None, vec![rec("r-1", "mision", "Ok", c, 10)]).is_err());
        }
        for p in [0.0, -1.0, 10_000.1, f64::NAN, f64::INFINITY] {
            assert!(eval("sellar", Some(p), None, vec![]).is_err());
        }
    }

    #[test]
    fn recibos_fail_closed_limite_256_y_duplicados() {
        let ok_256 = (0..256).map(|i| rec(&format!("r-{i}"), "checkpoint", "Ok", 0.0, 0)).collect();
        assert!(eval("sellar", None, None, ok_256).is_ok());
        let mal_257 = (0..257).map(|i| rec(&format!("r-{i}"), "checkpoint", "Ok", 0.0, 0)).collect();
        assert!(eval("sellar", None, None, mal_257).is_err());
        assert!(eval("sellar", None, None, vec![rec("dup", "mision", "A", 0.0, 0), rec("dup", "mision", "B", 0.0, 0)]).is_err());
    }

    #[test]
    fn recibos_fail_closed_vacios_control_y_bidi() {
        for bad_id in ["", " r1", "r 1", "r1\n", "r1\u{202E}x", "r1\u{200B}x", "r1\u{FEFF}"] {
            assert!(eval("sellar", None, None, vec![rec(bad_id, "mision", "Resumen", 0.0, 0)]).is_err());
        }
        for bad_res in ["", "   ", "a\nb", "hola\u{202E}mundo", "hola\x00"] {
            assert!(eval("sellar", None, None, vec![rec("r-1", "mision", bad_res, 0.0, 0)]).is_err());
        }
    }

    #[test]
    fn recibos_fail_closed_rutas_privadas_en_cualquier_campo() {
        for ruta in ["/home/usuario/secreto.txt", "/Users/demo/clave.pem", "C:\\Users\\demo\\doc.md", "~/privado/nota.md", "/root/.ssh/id"] {
            assert!(eval("sellar", None, None, vec![rec("r-1", "migracion", &format!("Leido {ruta}"), 0.0, 0)]).is_err());
            let mut r_ent = rec("r-2", "desaprendizaje", "Borrado limpio", 0.0, 0);
            r_ent.entidad_afectada = Some(ruta.into());
            assert!(eval("sellar", None, None, vec![r_ent]).is_err());
        }
    }

    #[test]
    fn recibos_fail_closed_modo_tipo_base_y_verif_sin_hashes() {
        assert!(eval("firmar", None, None, vec![]).is_err());
        assert!(eval("sellar", None, Some("ABCD"), vec![]).is_err());
        assert!(eval("sellar", None, None, vec![rec("r-1", "otro", "Ok", 0.0, 0)]).is_err());
        let sin_h = eval("verificar", None, None, vec![rec("r-1", "mision", "Sin sellar", 0.0, 0)]).unwrap();
        assert!(!sin_h.cadena_intacta && sin_h.indice_rotura == Some(0));
    }
}
