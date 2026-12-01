//! Motor MCTS con UCB1 real `Q/N + C * sqrt(ln(N_total)/N)` y frontera Pareto multiobjetivo
//! sobre (recompensa ↑, robustez ↑, latenciaMs ↓, costeUsd ↓).

const PARETO_EPS: f64 = 1e-12;
pub const MAX_NODOS_MCTS: usize = 2_000;

#[derive(Debug, Clone)]
pub struct NodoMcts {
    pub id: String,
    pub _padre_id: Option<String>,
    pub _generacion: u64,
    pub visitas: u64,
    pub recompensa: f64,
    pub robustez: f64,
    pub latencia_ms: f64,
    pub coste_usd: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct EntradaRankingMcts {
    pub id: String,
    pub ucb1: f64,
    pub fitness_pareto: f64,
    pub dominado: bool,
    pub seleccionar_para_mutar: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResultadoMcts {
    pub frontera_pareto: Vec<String>,
    pub ranking: Vec<EntradaRankingMcts>,
    pub mejor_id: String,
}

pub fn evaluar_mcts_pareto(
    nodos: &[NodoMcts],
    constante_exploracion: f64,
    top_k: usize,
) -> ResultadoMcts {
    if nodos.is_empty() {
        return ResultadoMcts {
            frontera_pareto: Vec::new(),
            ranking: Vec::new(),
            mejor_id: String::new(),
        };
    }

    let c = if constante_exploracion.is_finite() && constante_exploracion >= 0.0 {
        constante_exploracion.min(100.0)
    } else {
        std::f64::consts::SQRT_2
    };

    let n = nodos.len();
    let rec: Vec<f64> = nodos.iter().map(|x| sanitizar_f64(x.recompensa, 0.0)).collect();
    let rob: Vec<f64> = nodos.iter().map(|x| sanitizar_f64(x.robustez, 0.0)).collect();
    let lat: Vec<f64> = nodos
        .iter()
        .map(|x| sanitizar_f64(x.latencia_ms, 0.0).max(0.0))
        .collect();
    let cos: Vec<f64> = nodos
        .iter()
        .map(|x| sanitizar_f64(x.coste_usd, 0.0).max(0.0))
        .collect();

    // Dominancia Pareto multiobjetivo: max recompensa, max robustez, min latenciaMs, min costeUsd
    let mut dominadores = vec![0usize; n];
    for i in 0..n {
        for j in 0..n {
            if i == j {
                continue;
            }
            if domina(
                [rec[j], rob[j], lat[j], cos[j]],
                [rec[i], rob[i], lat[i], cos[i]],
            ) {
                dominadores[i] += 1;
            }
        }
    }

    // Escalas absolutas para que fitnessPareto sea comparable entre generaciones (Gen 0 -> Gen N)
    let max_rec = rec.iter().copied().fold(1.0_f64, f64::max);
    let max_rob = rob.iter().copied().fold(1.0_f64, f64::max);
    let max_lat = lat.iter().copied().fold(1.0_f64, f64::max);
    let max_cos = cos.iter().copied().fold(1e-6_f64, f64::max);

    let n_total: f64 = nodos
        .iter()
        .map(|x| x.visitas as f64)
        .sum::<f64>()
        .max(1.0);

    let mut fitness = Vec::with_capacity(n);
    let mut ucb1_vals = Vec::with_capacity(n);

    for i in 0..n {
        let n_rec = if max_rec > 1.0 {
            (rec[i] / max_rec).clamp(0.0, 1.0)
        } else {
            rec[i].clamp(0.0, 1.0)
        };
        let n_rob = if max_rob > 1.0 {
            (rob[i] / max_rob).clamp(0.0, 1.0)
        } else {
            rob[i].clamp(0.0, 1.0)
        };
        let n_lat = (1.0 - (lat[i] / max_lat).clamp(0.0, 1.0)).clamp(0.0, 1.0);
        let n_cos = (1.0 - (cos[i] / max_cos).clamp(0.0, 1.0)).clamp(0.0, 1.0);

        let bono_pareto = if dominadores[i] == 0 { 0.05 } else { 0.0 };
        let fit = (0.55 * n_rec + 0.25 * n_rob + 0.12 * n_lat + 0.08 * n_cos + bono_pareto)
            .clamp(0.0, 1.05);
        fitness.push(fit);

        // UCB1 real: Q/N + C * sqrt(ln(N_total)/N) (evita overflow rec[i] * visitas)
        let ucb = if nodos[i].visitas > 0 {
            let visitas = nodos[i].visitas as f64;
            let q_over_n = rec[i];
            let exploracion = c * (n_total.ln().max(0.0) / visitas).sqrt();
            q_over_n + exploracion
        } else {
            // Nodo no visitado: maxima prioridad de exploracion (siempre finito para JSON valido)
            rec[i] + c * ((n_total + 1.0).ln().max(1.0)).sqrt() * 2.0 + 1.0
        };
        ucb1_vals.push(if ucb.is_finite() { ucb } else { 0.0 });
    }

    // Frontera Pareto ordenada por fitnessPareto descendente (para elegir mejorId)
    let mut indices_pareto: Vec<usize> = (0..n).filter(|&i| dominadores[i] == 0).collect();
    indices_pareto.sort_by(|&a, &b| {
        fitness[b]
            .total_cmp(&fitness[a])
            .then_with(|| ucb1_vals[b].total_cmp(&ucb1_vals[a]))
            .then_with(|| rec[b].total_cmp(&rec[a]))
            .then_with(|| rob[b].total_cmp(&rob[a]))
            .then_with(|| lat[a].total_cmp(&lat[b]))
            .then_with(|| cos[a].total_cmp(&cos[b]))
            .then_with(|| nodos[a].id.cmp(&nodos[b].id))
    });

    let mejor_id = indices_pareto
        .first()
        .map(|&idx| nodos[idx].id.clone())
        .unwrap_or_else(|| nodos[0].id.clone());

    let frontera_pareto: Vec<String> = indices_pareto
        .iter()
        .map(|&idx| nodos[idx].id.clone())
        .collect();

    // Seleccion de mutacion por UCB1 (priorizando frontera Pareto)
    let mut indices_ucb: Vec<usize> = (0..n).collect();
    indices_ucb.sort_by(|&a, &b| {
        let dom_a = dominadores[a] > 0;
        let dom_b = dominadores[b] > 0;
        dom_a
            .cmp(&dom_b)
            .then_with(|| ucb1_vals[b].total_cmp(&ucb1_vals[a]))
            .then_with(|| fitness[b].total_cmp(&fitness[a]))
            .then_with(|| nodos[a].id.cmp(&nodos[b].id))
    });
    let limite_mutar = top_k.min(n);
    let mut seleccionar = vec![false; n];
    for &idx in indices_ucb.iter().take(limite_mutar) {
        seleccionar[idx] = true;
    }

    // Ranking final: frontera Pareto primero, luego fitnessPareto y UCB1 descendentes
    let mut indices_ranking: Vec<usize> = (0..n).collect();
    indices_ranking.sort_by(|&a, &b| {
        let dom_a = dominadores[a] > 0;
        let dom_b = dominadores[b] > 0;
        dom_a
            .cmp(&dom_b)
            .then_with(|| fitness[b].total_cmp(&fitness[a]))
            .then_with(|| ucb1_vals[b].total_cmp(&ucb1_vals[a]))
            .then_with(|| nodos[a].id.cmp(&nodos[b].id))
    });

    let ranking: Vec<EntradaRankingMcts> = indices_ranking
        .iter()
        .map(|&idx| EntradaRankingMcts {
            id: nodos[idx].id.clone(),
            ucb1: ucb1_vals[idx],
            fitness_pareto: fitness[idx],
            dominado: dominadores[idx] > 0,
            seleccionar_para_mutar: seleccionar[idx],
        })
        .collect();

    ResultadoMcts {
        frontera_pareto,
        ranking,
        mejor_id,
    }
}

fn domina(a: [f64; 4], b: [f64; 4]) -> bool {
    let [rec_a, rob_a, lat_a, cos_a] = a;
    let [rec_b, rob_b, lat_b, cos_b] = b;
    let no_peor = rec_a + PARETO_EPS >= rec_b
        && rob_a + PARETO_EPS >= rob_b
        && lat_a <= lat_b + PARETO_EPS
        && cos_a <= cos_b + PARETO_EPS;
    if !no_peor {
        return false;
    }
    rec_a > rec_b + PARETO_EPS
        || rob_a > rob_b + PARETO_EPS
        || lat_a + PARETO_EPS < lat_b
        || cos_a + PARETO_EPS < cos_b
}

fn sanitizar_f64(v: f64, fallback: f64) -> f64 {
    if v.is_finite() { v } else { fallback }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn nodo(
        id: &str,
        visitas: u64,
        recompensa: f64,
        robustez: f64,
        latencia_ms: f64,
        coste_usd: f64,
    ) -> NodoMcts {
        NodoMcts {
            id: id.to_string(),
            _padre_id: None,
            _generacion: 1,
            visitas,
            recompensa,
            robustez,
            latencia_ms,
            coste_usd,
        }
    }

    #[test]
    fn mcts_ucb1_formula_exacta_y_exploracion() {
        let nodos = vec![
            // Ambos no dominados por trade-off recompensa vs latencia
            nodo("explotado", 16, 0.90, 0.90, 20.0, 0.002),
            nodo("explorar", 1, 0.70, 0.90, 5.0, 0.002),
        ];
        let c = std::f64::consts::SQRT_2;
        let res = evaluar_mcts_pareto(&nodos, c, 1);

        // N_total = 17
        let expected_explotado = 0.90 + c * (17.0_f64.ln() / 16.0).sqrt();
        let expected_explorar = 0.70 + c * (17.0_f64.ln() / 1.0).sqrt();

        let r_exp = res.ranking.iter().find(|r| r.id == "explotado").unwrap();
        let r_nov = res.ranking.iter().find(|r| r.id == "explorar").unwrap();

        assert!((r_exp.ucb1 - expected_explotado).abs() < 1e-9);
        assert!((r_nov.ucb1 - expected_explorar).abs() < 1e-9);
        // El menos visitado tiene mayor UCB1 y es seleccionado para mutar primero
        assert!(r_nov.seleccionar_para_mutar);
        assert!(!r_exp.seleccionar_para_mutar);
        // Pero el mejorId por fitnessPareto es el de mayor recompensa
        assert_eq!(res.mejor_id, "explotado");
        assert_eq!(res.ranking[0].id, "explotado");
    }

    #[test]
    fn mcts_fitness_comparable_entre_generaciones() {
        let gen0 = vec![
            nodo("g0_a", 1, 0.40, 0.40, 15.0, 0.0),
            nodo("g0_b", 1, 0.60, 0.50, 12.0, 0.0),
        ];
        let gen2 = vec![
            nodo("g0_b", 2, 0.60, 0.50, 12.0, 0.0),
            nodo("g2_win", 1, 1.00, 1.00, 10.0, 0.0),
        ];
        let r0 = evaluar_mcts_pareto(&gen0, std::f64::consts::SQRT_2, 1);
        let r2 = evaluar_mcts_pareto(&gen2, std::f64::consts::SQRT_2, 1);
        assert!(r2.ranking[0].fitness_pareto > r0.ranking[0].fitness_pareto);
    }

    #[test]
    fn mcts_frontera_pareto_detecta_dominados() {
        let nodos = vec![
            nodo("preciso", 4, 0.96, 0.95, 45.0, 0.004),
            nodo("veloz", 4, 0.80, 0.85, 3.0, 0.0005),
            // Estrictamente dominado por "preciso" y por "veloz"
            nodo("dominado", 2, 0.75, 0.80, 60.0, 0.01),
        ];
        let res = evaluar_mcts_pareto(&nodos, 1.414, 2);

        assert_eq!(res.frontera_pareto.len(), 2);
        assert!(res.frontera_pareto.contains(&"preciso".to_string()));
        assert!(res.frontera_pareto.contains(&"veloz".to_string()));
        assert!(!res.frontera_pareto.contains(&"dominado".to_string()));

        let dom_entry = res.ranking.iter().find(|r| r.id == "dominado").unwrap();
        assert!(dom_entry.dominado);
        assert!(!dom_entry.seleccionar_para_mutar);
        assert!(res.ranking[0].fitness_pareto > dom_entry.fitness_pareto);
    }

    #[test]
    fn mcts_maneja_vacio_y_cero_visitas_sin_nan() {
        let vacio = evaluar_mcts_pareto(&[], 1.414, 3);
        assert!(vacio.frontera_pareto.is_empty());
        assert!(vacio.ranking.is_empty());
        assert_eq!(vacio.mejor_id, "");

        let nodos = vec![
            nodo("nuevo", 0, 0.5, 0.5, 10.0, 0.0),
            nodo("visitado", 5, 0.8, 0.8, 10.0, 0.0),
        ];
        let res = evaluar_mcts_pareto(&nodos, 1.414, 1);
        for item in &res.ranking {
            assert!(item.ucb1.is_finite());
            assert!(item.fitness_pareto.is_finite());
        }
        assert_eq!(res.mejor_id, "visitado");
    }

    #[test]
    fn mcts_redteam_no_desborda_con_valores_extremos_y_nan() {
        let nodos = vec![
            nodo("extremo", 10, 1e308, 1.0, 5.0, 0.0),
            nodo("nan_inf", 3, f64::NAN, f64::INFINITY, f64::NEG_INFINITY, f64::NAN),
            nodo("normal", 2, 0.85, 0.90, 10.0, 0.001),
        ];
        let res = evaluar_mcts_pareto(&nodos, f64::INFINITY, 2);
        assert_eq!(res.ranking.len(), 3);
        let r_ext = res.ranking.iter().find(|r| r.id == "extremo").unwrap();
        assert!(r_ext.ucb1.is_finite());
        assert!(r_ext.ucb1 > 1e300, "ucb1 no debe colapsar a 0.0 por overflow");
        for item in &res.ranking {
            assert!(item.ucb1.is_finite());
            assert!(item.fitness_pareto.is_finite());
        }
    }
}
