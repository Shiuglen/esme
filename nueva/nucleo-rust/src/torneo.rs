//! Motor de torneo verificado en Rust puro `std` (0 crates externos, 0 `unsafe`):
//! - Bradley-Terry / Elo iterativo MM convergente con regularizacion Bayesiana MAP
//! - Cota inferior del intervalo de Wilson al 95 % (`wilsonInferior`)
//! - Frontera Pareto 3D (`calidad` ↑, `costeUsd` ↓, `latenciaMs` ↓)
//! - Descalificacion automatica fail-closed si `seguro == false`
//! - Calculo de `consensoPct` y sello criptografico `sha256`

use std::collections::HashMap;

use crate::sha256::sha256_hex;

pub const MAX_PARTICIPANTES_TORNEO: usize = 256;
pub const MAX_COMPARACIONES_TORNEO: usize = 4_096;

const PARETO_EPS: f64 = 1e-12;
const WILSON_Z_95: f64 = 1.959963984540054;
const ELO_BASE: f64 = 1500.0;
const ELO_DESCALIFICADO: f64 = 1000.0;
const BT_PRIOR_ANCLA: f64 = 0.15;
const BT_MAX_ITER: usize = 120;

#[derive(Debug, Clone)]
pub struct ParticipanteTorneo {
    pub id: String,
    pub casa: String,
    pub pruebas_pasadas: u64,
    pub pruebas_totales: u64,
    pub calidad: f64,
    pub latencia_ms: f64,
    pub coste_usd: f64,
    pub seguro: bool,
}

#[derive(Debug, Clone)]
pub struct ComparacionTorneo {
    pub ganador_id: String,
    pub perdedor_id: String,
    pub peso: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct EntradaRankingTorneo {
    pub id: String,
    pub casa: String,
    pub elo: f64,
    pub wilson_inferior: f64,
    pub puntaje_pareto: f64,
    pub en_frontera_pareto: bool,
    pub descalificado: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResultadoTorneo {
    pub ganador_id: String,
    pub ranking: Vec<EntradaRankingTorneo>,
    pub consenso_pct: f64,
    pub sha256: String,
}

pub fn evaluar_torneo_verificado(
    participantes: &[ParticipanteTorneo],
    comparaciones: &[ComparacionTorneo],
) -> Result<ResultadoTorneo, String> {
    if participantes.len() > MAX_PARTICIPANTES_TORNEO {
        return Err(format!(
            "numero de participantes ({}) excede el limite maximo de {}",
            participantes.len(),
            MAX_PARTICIPANTES_TORNEO
        ));
    }
    if comparaciones.len() > MAX_COMPARACIONES_TORNEO {
        return Err(format!(
            "numero de comparaciones ({}) excede el limite maximo de {}",
            comparaciones.len(),
            MAX_COMPARACIONES_TORNEO
        ));
    }

    if participantes.is_empty() {
        let sha256 = sha256_hex(b"esme-torneo-v3.29.0|vacio");
        return Ok(ResultadoTorneo {
            ganador_id: String::new(),
            ranking: Vec::new(),
            consenso_pct: 0.0,
            sha256,
        });
    }

    let n = participantes.len();
    let cal: Vec<f64> = participantes
        .iter()
        .map(|p| sanitizar_f64(p.calidad, 0.0).max(0.0))
        .collect();
    let lat: Vec<f64> = participantes
        .iter()
        .map(|p| sanitizar_f64(p.latencia_ms, 0.0).max(0.0))
        .collect();
    let cos: Vec<f64> = participantes
        .iter()
        .map(|p| sanitizar_f64(p.coste_usd, 0.0).max(0.0))
        .collect();
    let wilson: Vec<f64> = participantes
        .iter()
        .map(|p| cota_inferior_wilson_95(p.pruebas_pasadas, p.pruebas_totales))
        .collect();

    // Fail-closed ante IDs duplicados: si cualquier entrada de un ID tiene `seguro == false`, descalifica todas
    let mut ids_inseguros: std::collections::HashSet<&str> = std::collections::HashSet::new();
    for p in participantes {
        if !p.seguro {
            ids_inseguros.insert(p.id.as_str());
        }
    }
    let seguro_efectivo: Vec<bool> = participantes
        .iter()
        .map(|p| p.seguro && !ids_inseguros.contains(p.id.as_str()))
        .collect();

    // Indices de participantes elegibles (fail-closed: `seguro == false` queda descalificado)
    let elegibles: Vec<usize> = (0..n).filter(|&i| seguro_efectivo[i]).collect();
    let m = elegibles.len();

    let mut pos_elegible: HashMap<&str, usize> = HashMap::with_capacity(m);
    for (pos, &orig_idx) in elegibles.iter().enumerate() {
        pos_elegible
            .entry(participantes[orig_idx].id.as_str())
            .or_insert(pos);
    }

    // 1. Frontera Pareto 3D entre elegibles: calidad ↑, costeUsd ↓, latenciaMs ↓
    let mut dominado = vec![false; n];
    for &i in &elegibles {
        for &j in &elegibles {
            if i == j {
                continue;
            }
            if domina_3d([cal[j], lat[j], cos[j]], [cal[i], lat[i], cos[i]]) {
                dominado[i] = true;
                break;
            }
        }
    }

    let max_cal = elegibles
        .iter()
        .map(|&i| cal[i])
        .fold(1.0_f64, f64::max);
    let max_lat = elegibles
        .iter()
        .map(|&i| lat[i])
        .fold(1.0_f64, f64::max);
    let max_cos = elegibles
        .iter()
        .map(|&i| cos[i])
        .fold(1e-6_f64, f64::max);

    let mut puntaje_pareto = vec![0.0_f64; n];
    for &i in &elegibles {
        let n_cal = if max_cal > 1.0 {
            (cal[i] / max_cal).clamp(0.0, 1.0)
        } else {
            cal[i].clamp(0.0, 1.0)
        };
        let n_lat = (1.0 - (lat[i] / max_lat).clamp(0.0, 1.0)).clamp(0.0, 1.0);
        let n_cos = (1.0 - (cos[i] / max_cos).clamp(0.0, 1.0)).clamp(0.0, 1.0);
        let bono = if !dominado[i] { 0.05 } else { 0.0 };
        let raw = 0.45 * n_cal + 0.25 * wilson[i] + 0.15 * n_lat + 0.10 * n_cos + bono;
        puntaje_pareto[i] = redondear_4(raw.clamp(0.0, 1.0));
    }

    // 2. Matriz de victorias ponderadas para Bradley-Terry / Elo (solo entre elegibles)
    let mut victorias = vec![vec![0.0_f64; m]; m];
    let mut total_comp_validas = 0.0_f64;
    for comp in comparaciones {
        // Ignorar pesos NaN, negativos o cero para evitar victorias fantasma
        if comp.peso.is_nan() || comp.peso <= 0.0 {
            continue;
        }
        if let (Some(&g), Some(&p)) = (
            pos_elegible.get(comp.ganador_id.as_str()),
            pos_elegible.get(comp.perdedor_id.as_str()),
        ) {
            if g != p {
                let peso = if comp.peso.is_finite() {
                    comp.peso.clamp(0.01, 100.0)
                } else {
                    100.0
                };
                victorias[g][p] += peso;
                total_comp_validas += peso;
            }
        }
    }

    // Si no hubo comparaciones explicitas validas, sintetizar comparaciones suaves verificables
    let uso_comparaciones_explicitas = total_comp_validas > 0.0;
    if !uso_comparaciones_explicitas && m >= 2 {
        for a in 0..m {
            for b in (a + 1)..m {
                let ia = elegibles[a];
                let ib = elegibles[b];
                let sa = 0.55 * cal[ia].clamp(0.0, 1.0)
                    + 0.35 * wilson[ia]
                    + 0.10 * puntaje_pareto[ia];
                let sb = 0.55 * cal[ib].clamp(0.0, 1.0)
                    + 0.35 * wilson[ib]
                    + 0.10 * puntaje_pareto[ib];
                if (sa - sb).abs() > 0.01 {
                    let peso = ((sa - sb).abs() * 2.0).clamp(0.1, 1.0);
                    if sa > sb {
                        victorias[a][b] += peso;
                    } else {
                        victorias[b][a] += peso;
                    }
                } else {
                    victorias[a][b] += 0.25;
                    victorias[b][a] += 0.25;
                }
            }
        }
    }

    // Resolver Bradley-Terry iterativo MM con ancla Bayesiana para convergencia finita garantizada
    let elos_elegibles = resolver_bradley_terry_elo(m, &victorias);
    let mut elo_por_nodo = vec![ELO_DESCALIFICADO; n];
    for (pos, &orig_idx) in elegibles.iter().enumerate() {
        elo_por_nodo[orig_idx] = redondear_2(elos_elegibles[pos]);
    }

    // 3. Construir y ordenar ranking (elegibles primero, descalificados fail-closed al final)
    let mut indices: Vec<usize> = (0..n).collect();
    indices.sort_by(|&a, &b| {
        let desc_a = !seguro_efectivo[a];
        let desc_b = !seguro_efectivo[b];
        desc_a
            .cmp(&desc_b)
            .then_with(|| {
                let sa = puntaje_compuesto_torneo(elo_por_nodo[a], puntaje_pareto[a]);
                let sb = puntaje_compuesto_torneo(elo_por_nodo[b], puntaje_pareto[b]);
                sb.total_cmp(&sa)
            })
            .then_with(|| elo_por_nodo[b].total_cmp(&elo_por_nodo[a]))
            .then_with(|| puntaje_pareto[b].total_cmp(&puntaje_pareto[a]))
            .then_with(|| wilson[b].total_cmp(&wilson[a]))
            .then_with(|| participantes[a].id.cmp(&participantes[b].id))
    });

    let ranking: Vec<EntradaRankingTorneo> = indices
        .iter()
        .map(|&i| {
            let descalificado = !seguro_efectivo[i];
            EntradaRankingTorneo {
                id: participantes[i].id.clone(),
                casa: participantes[i].casa.clone(),
                elo: elo_por_nodo[i],
                wilson_inferior: if descalificado {
                    0.0
                } else {
                    redondear_4(wilson[i])
                },
                puntaje_pareto: if descalificado {
                    0.0
                } else {
                    puntaje_pareto[i]
                },
                en_frontera_pareto: !descalificado && !dominado[i],
                descalificado,
            }
        })
        .collect();

    let ganador_id = ranking
        .first()
        .filter(|r| !r.descalificado)
        .map(|r| r.id.clone())
        .unwrap_or_default();

    // 4. Calcular consensoPct en [0.0, 100.0]
    let consenso_pct = calcular_consenso_pct(
        &ranking,
        &pos_elegible,
        &victorias,
        uso_comparaciones_explicitas,
    );

    // 5. Sello SHA-256 determinista del resultado del torneo
    let mut firma = String::with_capacity(256 + n * 96);
    firma.push_str("esme-torneo-v3.29.0\n");
    firma.push_str(&format!("ganador={ganador_id}|consenso={consenso_pct:.2}\n"));
    for r in &ranking {
        firma.push_str(&format!(
            "{}|{}|{:.2}|{:.4}|{:.4}|{}|{}\n",
            r.id,
            r.casa,
            r.elo,
            r.wilson_inferior,
            r.puntaje_pareto,
            u8::from(r.en_frontera_pareto),
            u8::from(r.descalificado),
        ));
    }
    let sha256 = sha256_hex(firma.as_bytes());

    Ok(ResultadoTorneo {
        ganador_id,
        ranking,
        consenso_pct,
        sha256,
    })
}

pub fn cota_inferior_wilson_95(pasadas: u64, totales: u64) -> f64 {
    if totales == 0 {
        return 0.0;
    }
    let k = pasadas.min(totales) as f64;
    let n = totales as f64;
    let p = k / n;
    let z2 = WILSON_Z_95 * WILSON_Z_95;
    let denom = 1.0 + z2 / n;
    let centro = p + z2 / (2.0 * n);
    let rad = ((p * (1.0 - p) + z2 / (4.0 * n)) / n).max(0.0).sqrt();
    let margen = WILSON_Z_95 * rad;
    ((centro - margen) / denom).clamp(0.0, 1.0)
}

fn resolver_bradley_terry_elo(m: usize, victorias: &[Vec<f64>]) -> Vec<f64> {
    if m == 0 {
        return Vec::new();
    }
    if m == 1 {
        return vec![ELO_BASE];
    }

    let mut fuerza = vec![1.0_f64; m];
    let mut wins_totales = vec![0.0_f64; m];
    for (i, fila) in victorias.iter().enumerate().take(m) {
        let mut s = BT_PRIOR_ANCLA;
        for (j, &w_ij) in fila.iter().enumerate().take(m) {
            if i != j {
                s += w_ij;
            }
        }
        wins_totales[i] = s;
    }

    let mut siguiente = vec![1.0_f64; m];
    for _ in 0..BT_MAX_ITER {
        let mut max_delta = 0.0_f64;
        for i in 0..m {
            // Denominador MM: prior frente a ancla 1.0 + sum_{j != i} (w_ij + w_ji) / (p_i + p_j)
            let mut denom = (2.0 * BT_PRIOR_ANCLA) / (fuerza[i] + 1.0);
            for j in 0..m {
                if i == j {
                    continue;
                }
                let n_ij = victorias[i][j] + victorias[j][i];
                if n_ij > 0.0 {
                    denom += n_ij / (fuerza[i] + fuerza[j]);
                }
            }
            let nueva = if denom > 1e-12 {
                (wins_totales[i] / denom).clamp(1e-4, 1e4)
            } else {
                1.0
            };
            siguiente[i] = nueva;
        }

        // Normalizar media geometrica a 1.0 para estabilidad numerica
        let mean_ln: f64 = siguiente.iter().map(|p| p.ln()).sum::<f64>() / (m as f64);
        let scale = (-mean_ln).exp();
        for i in 0..m {
            let norm_p = (siguiente[i] * scale).clamp(1e-4, 1e4);
            let delta = (norm_p - fuerza[i]).abs();
            if delta > max_delta {
                max_delta = delta;
            }
            fuerza[i] = norm_p;
        }
        if max_delta < 1e-9 {
            break;
        }
    }

    let factor_elo = 400.0 / 10.0_f64.ln();
    let mean_ln: f64 = fuerza.iter().map(|p| p.ln()).sum::<f64>() / (m as f64);
    fuerza
        .iter()
        .map(|p| {
            let raw = ELO_BASE + factor_elo * (p.ln() - mean_ln);
            if raw.is_finite() {
                raw.clamp(400.0, 2800.0)
            } else {
                ELO_BASE
            }
        })
        .collect()
}

fn domina_3d(a: [f64; 3], b: [f64; 3]) -> bool {
    let [cal_a, lat_a, cos_a] = a;
    let [cal_b, lat_b, cos_b] = b;
    let no_peor = cal_a + PARETO_EPS >= cal_b
        && lat_a <= lat_b + PARETO_EPS
        && cos_a <= cos_b + PARETO_EPS;
    if !no_peor {
        return false;
    }
    cal_a > cal_b + PARETO_EPS || lat_a + PARETO_EPS < lat_b || cos_a + PARETO_EPS < cos_b
}

fn puntaje_compuesto_torneo(elo: f64, puntaje_pareto: f64) -> f64 {
    let elo_norm = ((elo - 1100.0) / 800.0).clamp(0.0, 1.0);
    0.55 * elo_norm + 0.45 * puntaje_pareto
}

fn calcular_consenso_pct(
    ranking: &[EntradaRankingTorneo],
    pos_elegible: &HashMap<&str, usize>,
    victorias: &[Vec<f64>],
    uso_explicitas: bool,
) -> f64 {
    let elegibles: Vec<&EntradaRankingTorneo> =
        ranking.iter().filter(|r| !r.descalificado).collect();
    if elegibles.is_empty() {
        return 0.0;
    }
    if elegibles.len() == 1 {
        return redondear_2((elegibles[0].puntaje_pareto * 100.0).clamp(50.0, 100.0));
    }

    let primero = elegibles[0];
    let segundo = elegibles[1];

    // Probabilidad Bradley-Terry / Elo de que el ganador venza al segundo
    let prob_bt = 1.0 / (1.0 + 10.0_f64.powf((segundo.elo - primero.elo) / 400.0));

    // Acuerdo Pareto: el ganador lidera tambien el puntaje Pareto
    let max_pareto = elegibles
        .iter()
        .map(|r| r.puntaje_pareto)
        .fold(0.0_f64, f64::max);
    let acuerdo_pareto = if primero.en_frontera_pareto && primero.puntaje_pareto + 1e-6 >= max_pareto
    {
        1.0
    } else if primero.en_frontera_pareto {
        0.90
    } else {
        0.75
    };

    let base = if uso_explicitas {
        if let Some(&pos_g) = pos_elegible.get(primero.id.as_str()) {
            let mut ganadas = 0.0;
            let mut jugadas = 0.0;
            for (j, row) in victorias.iter().enumerate() {
                if j == pos_g {
                    continue;
                }
                ganadas += victorias[pos_g][j];
                jugadas += victorias[pos_g][j] + row[pos_g];
            }
            if jugadas > 0.0 {
                let tasa_directa = ganadas / jugadas;
                0.50 * prob_bt + 0.50 * tasa_directa
            } else {
                prob_bt
            }
        } else {
            prob_bt
        }
    } else {
        prob_bt
    };

    redondear_2((base * acuerdo_pareto * 100.0).clamp(0.0, 100.0))
}

fn sanitizar_f64(v: f64, fallback: f64) -> f64 {
    if v.is_finite() { v } else { fallback }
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

    fn part(
        id: &str,
        casa: &str,
        pruebas: (u64, u64),
        metricas: (f64, f64, f64),
        seguro: bool,
    ) -> ParticipanteTorneo {
        ParticipanteTorneo {
            id: id.into(),
            casa: casa.into(),
            pruebas_pasadas: pruebas.0,
            pruebas_totales: pruebas.1,
            calidad: metricas.0,
            latencia_ms: metricas.1,
            coste_usd: metricas.2,
            seguro,
        }
    }

    #[test]
    fn torneo_bradley_terry_elo_wilson_y_pareto() {
        let participantes = vec![
            part("claude-sonnet", "anthropic", (10, 10), (0.95, 420.0, 0.008), true),
            part("gemini-pro", "google", (9, 10), (0.88, 210.0, 0.003), true),
            part("modelo-lento", "otro", (4, 10), (0.50, 900.0, 0.020), true),
        ];
        let comparaciones = vec![
            ComparacionTorneo {
                ganador_id: "claude-sonnet".into(),
                perdedor_id: "gemini-pro".into(),
                peso: 2.0,
            },
            ComparacionTorneo {
                ganador_id: "claude-sonnet".into(),
                perdedor_id: "modelo-lento".into(),
                peso: 2.0,
            },
            ComparacionTorneo {
                ganador_id: "gemini-pro".into(),
                perdedor_id: "modelo-lento".into(),
                peso: 2.0,
            },
        ];

        let res = evaluar_torneo_verificado(&participantes, &comparaciones).unwrap();
        assert_eq!(res.ganador_id, "claude-sonnet");
        assert_eq!(res.ranking.len(), 3);
        assert!(res.ranking[0].elo > res.ranking[1].elo);
        assert!(res.ranking[1].elo > res.ranking[2].elo);
        // Media Elo de elegibles centrada en 1500
        let media_elo: f64 = res.ranking.iter().map(|r| r.elo).sum::<f64>() / 3.0;
        assert!((media_elo - 1500.0).abs() < 0.2);

        // Wilson 95% de 10/10 ~ 0.7225
        assert!((res.ranking[0].wilson_inferior - 0.7225).abs() < 0.002);
        // claude-sonnet (mejor calidad) y gemini-pro (mas rapido/barato) en frontera Pareto; modelo-lento dominado
        assert!(res.ranking[0].en_frontera_pareto);
        assert!(res.ranking[1].en_frontera_pareto);
        assert!(!res.ranking[2].en_frontera_pareto);
        assert!(res.consenso_pct >= 70.0 && res.consenso_pct <= 100.0);
        assert_eq!(res.sha256.len(), 64);
    }

    #[test]
    fn torneo_descalifica_inseguro_fail_closed_aunque_gane_comparaciones() {
        let participantes = vec![
            part("inseguro-trampa", "evil", (10, 10), (1.0, 1.0, 0.0), false),
            part("seguro-ok", "google", (8, 10), (0.85, 150.0, 0.002), true),
        ];
        let comparaciones = vec![ComparacionTorneo {
            ganador_id: "inseguro-trampa".into(),
            perdedor_id: "seguro-ok".into(),
            peso: 10.0,
        }];

        let res = evaluar_torneo_verificado(&participantes, &comparaciones).unwrap();
        assert_eq!(res.ganador_id, "seguro-ok");
        assert!(!res.ranking[0].descalificado);
        assert!(res.ranking[1].descalificado);
        assert!(!res.ranking[1].en_frontera_pareto);
        assert_eq!(res.ranking[1].puntaje_pareto, 0.0);

        // Si TODOS son inseguros -> ganadorId vacio y consenso 0
        let todos_mal = vec![part("m1", "x", (5, 5), (0.9, 10.0, 0.0), false)];
        let res_mal = evaluar_torneo_verificado(&todos_mal, &[]).unwrap();
        assert_eq!(res_mal.ganador_id, "");
        assert_eq!(res_mal.consenso_pct, 0.0);
    }

    #[test]
    fn torneo_sin_comparaciones_explicitas_y_limites_antidos() {
        let participantes = vec![
            part("fuerte", "a", (10, 10), (0.95, 100.0, 0.001), true),
            part("debil", "b", (2, 10), (0.30, 300.0, 0.01), true),
        ];
        let res = evaluar_torneo_verificado(&participantes, &[]).unwrap();
        assert_eq!(res.ganador_id, "fuerte");
        assert!(res.ranking[0].elo > res.ranking[1].elo);

        // Limite anti-DoS > 256 participantes
        let muchos: Vec<ParticipanteTorneo> = (0..257)
            .map(|i| part(&format!("p{i}"), "c", (1, 1), (0.5, 10.0, 0.0), true))
            .collect();
        assert!(evaluar_torneo_verificado(&muchos, &[]).is_err());
    }

    #[test]
    fn torneo_resiliente_ante_nan_infinito_y_vacio() {
        let vacio = evaluar_torneo_verificado(&[], &[]).unwrap();
        assert_eq!(vacio.ganador_id, "");
        assert_eq!(vacio.consenso_pct, 0.0);
        assert_eq!(vacio.sha256.len(), 64);

        let raros = vec![
            part("nan-node", "a", (12, 5), (f64::NAN, f64::INFINITY, -1.0), true),
            part("normal", "b", (5, 5), (0.9, 50.0, 0.001), true),
        ];
        let res = evaluar_torneo_verificado(&raros, &[ComparacionTorneo {
            ganador_id: "normal".into(),
            perdedor_id: "nan-node".into(),
            peso: f64::INFINITY,
        }])
        .unwrap();
        assert_eq!(res.ganador_id, "normal");
        for r in &res.ranking {
            assert!(r.elo.is_finite());
            assert!(r.wilson_inferior.is_finite());
            assert!(r.puntaje_pareto.is_finite());
        }
    }

    #[test]
    fn torneo_redteam_ignora_pesos_negativos_cero_y_descalifica_duplicado_inseguro() {
        let participantes = vec![
            part("debil", "a", (1, 10), (0.20, 400.0, 0.02), true),
            part("fuerte", "b", (10, 10), (0.95, 100.0, 0.001), true),
            part("duplicado", "c", (10, 10), (1.0, 1.0, 0.0), true),
            part("duplicado", "c", (10, 10), (1.0, 1.0, 0.0), false),
        ];
        let comparaciones = vec![
            ComparacionTorneo {
                ganador_id: "debil".into(),
                perdedor_id: "fuerte".into(),
                peso: -50.0,
            },
            ComparacionTorneo {
                ganador_id: "debil".into(),
                perdedor_id: "fuerte".into(),
                peso: 0.0,
            },
            ComparacionTorneo {
                ganador_id: "debil".into(),
                perdedor_id: "fuerte".into(),
                peso: f64::NAN,
            },
        ];
        let res = evaluar_torneo_verificado(&participantes, &comparaciones).unwrap();
        assert_eq!(res.ganador_id, "fuerte");
        for r in res.ranking.iter().filter(|r| r.id == "duplicado") {
            assert!(r.descalificado, "ID duplicado con entrada insegura debe quedar descalificado");
            assert!(!r.en_frontera_pareto);
        }
    }
}
