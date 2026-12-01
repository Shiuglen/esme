//! Capacidad Rust #12 (`calcular_esfuerzo_pareto_nube`, Esme v3.32.0):
//! Motor determinista de «Esfuerzo Total» + optimizacion Pareto 3D multi-casa en la nube
//! en Rust puro `std` (0 crates externos, 0 `unsafe`, politica dura `sinGpuLocal: true`):
//! - Traduce `rapido | equilibrado | profundo | sin_limite` a parametros de razonamiento
//! - Optimiza frontera Pareto 3D (`calidadEsperada` ↑, `costoEstimadoUsd` ↓, `latenciaEstimadaMs` ↓)
//! - Selecciona `ganador` + hasta 2 `fallbacks` priorizando casas/proveedores distintos
//! - Bloqueo fail-closed ante GPU local, proveedores locales, URLs no-`https://`, hosts privados/loopback/ULA,
//!   IDs con espacios/control chars, costos negativos/NaN/Inf y limites anti-DoS (`1..=64` modelos, `1..=2_000_000` tokens)
//! - Sello criptografico determinista `sha256`

use std::collections::HashSet;

use crate::sha256::sha256_hex;

pub const MAX_MODELOS_ESFUERZO: usize = 64;
pub const MIN_TOKENS_ENTRADA_ESFUERZO: u64 = 1;
pub const MAX_TOKENS_ENTRADA_ESFUERZO: u64 = 2_000_000;
pub const MAX_PRESUPUESTO_USD_ESFUERZO: f64 = 500.0;
const MAX_COSTO_POR_1M_USD: f64 = 10_000.0;
const MAX_CONTEXTO_TOKENS: u64 = 20_000_000;
const MAX_SALIDA_TOKENS: u64 = 1_000_000;
const MAX_LATENCIA_BASE_MS: f64 = 600_000.0;
const PARETO_EPS: f64 = 1e-12;

const PROVEEDORES_LOCALES_PROHIBIDOS: &[&str] = &[
    "ollama",
    "vllm",
    "llama",
    "llamacpp",
    "llama.cpp",
    "llama-cpp",
    "llama_cpp",
    "lmstudio",
    "lm-studio",
    "lm_studio",
    "local",
    "localai",
    "local-ai",
    "local_ai",
    "local-openai",
    "local_openai",
    "localhost",
    "mlx",
    "gguf",
    "exo",
    "jan",
    "kobold",
    "koboldcpp",
    "textgen",
    "text-generation-webui",
];

const ETIQUETAS_DNS_LOCALES_PROHIBIDAS: &[&str] = &[
    "ollama",
    "llamacpp",
    "llama-cpp",
    "lmstudio",
    "lm-studio",
    "vllm",
    "localai",
    "local-ai",
    "localhost",
];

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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NivelEsfuerzoTotal {
    Rapido,
    Equilibrado,
    Profundo,
    SinLimite,
}

impl NivelEsfuerzoTotal {
    pub fn parsear(s: &str) -> Result<Self, String> {
        if s.bytes().any(|b| b <= 0x20 || b == 0x7f) || tiene_bidi_o_zwsp(s) {
            return Err(
                "nivelEsfuerzo contiene espacios o caracteres de control/bidi prohibidos".to_string(),
            );
        }
        match s {
            "rapido" => Ok(Self::Rapido),
            "equilibrado" => Ok(Self::Equilibrado),
            "profundo" => Ok(Self::Profundo),
            "sin_limite" => Ok(Self::SinLimite),
            _ => Err(
                "nivelEsfuerzo invalido (valores validos: rapido, equilibrado, profundo, sin_limite)"
                    .to_string(),
            ),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Rapido => "rapido",
            Self::Equilibrado => "equilibrado",
            Self::Profundo => "profundo",
            Self::SinLimite => "sin_limite",
        }
    }

    pub fn complejidad_defecto(self) -> f64 {
        match self {
            Self::Rapido => 0.25,
            Self::Equilibrado => 0.50,
            Self::Profundo => 0.80,
            Self::SinLimite => 1.00,
        }
    }

    fn pesos_pareto(self) -> (f64, f64, f64) {
        // (w_calidad, w_costo, w_latencia)
        match self {
            Self::Rapido => (0.25, 0.35, 0.40),
            Self::Equilibrado => (0.45, 0.30, 0.25),
            Self::Profundo => (0.70, 0.15, 0.15),
            Self::SinLimite => (0.90, 0.05, 0.05),
        }
    }
}

#[derive(Debug, Clone)]
pub struct PerfilModeloNubeEntrada {
    pub id: String,
    pub nombre: String,
    pub proveedor: String,
    pub endpoint_base: String,
    pub costo_entrada_por_1m: f64,
    pub costo_salida_por_1m: f64,
    pub costo_pensamiento_por_1m: f64,
    pub contexto_max: u64,
    pub salida_max: u64,
    pub calidad_base: f64,
    pub latencia_base_ms: f64,
    pub soporta_razonamiento: bool,
    pub soporta_herramientas: bool,
    pub soporta_codigo: bool,
    pub es_local: bool,
}

#[derive(Debug, Clone)]
pub struct EntradaEsfuerzoPareto {
    pub nivel_esfuerzo: String,
    pub tokens_entrada: u64,
    pub complejidad: Option<f64>,
    pub presupuesto_max_usd: Option<f64>,
    pub requiere_herramientas: bool,
    pub requiere_razonamiento: bool,
    pub requiere_codigo: bool,
    pub solo_nube: bool,
    pub modelos: Vec<PerfilModeloNubeEntrada>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ParametrosRazonamiento {
    pub reasoning_effort: &'static str,
    pub thinking_budget_tokens: u64,
    pub max_output_tokens: u64,
    pub temperature: f64,
    pub top_p: f64,
    pub paralelismo_oleadas: u64,
    pub rondas_verificacion: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct EvaluacionModeloPareto {
    pub id: String,
    pub nombre: String,
    pub proveedor: String,
    pub calidad_esperada: f64,
    pub costo_estimado_usd: f64,
    pub latencia_estimada_ms: f64,
    pub tokens_salida_estimados: u64,
    pub tokens_pensamiento_estimados: u64,
    pub puntuacion_compuesta: f64,
    pub en_frontera_pareto: bool,
    pub cumple_presupuesto: bool,
    pub razon_seleccion: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ModeloDescartado {
    pub id: String,
    pub motivo: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResultadoEsfuerzoPareto {
    pub nivel_esfuerzo: &'static str,
    pub parametros_razonamiento: ParametrosRazonamiento,
    pub ganador: Option<EvaluacionModeloPareto>,
    pub fallbacks: Vec<EvaluacionModeloPareto>,
    pub frontera_pareto: Vec<EvaluacionModeloPareto>,
    pub evaluaciones: Vec<EvaluacionModeloPareto>,
    pub descartados: Vec<ModeloDescartado>,
    pub sha256: String,
}

pub fn calcular_esfuerzo_pareto_nube(
    entrada: &EntradaEsfuerzoPareto,
) -> Result<ResultadoEsfuerzoPareto, String> {
    // 1. Politica dura sinGpuLocal: true
    if !entrada.solo_nube {
        return Err(
            "politica sinGpuLocal: true bloquea solicitudes con soloNube=false".to_string(),
        );
    }

    let nivel = NivelEsfuerzoTotal::parsear(&entrada.nivel_esfuerzo)?;

    if !(MIN_TOKENS_ENTRADA_ESFUERZO..=MAX_TOKENS_ENTRADA_ESFUERZO)
        .contains(&entrada.tokens_entrada)
    {
        return Err(format!(
            "tokensEntrada ({}) fuera de rango permitido ({MIN_TOKENS_ENTRADA_ESFUERZO}..={MAX_TOKENS_ENTRADA_ESFUERZO})",
            entrada.tokens_entrada
        ));
    }

    let complejidad = match entrada.complejidad {
        Some(c) => {
            if !c.is_finite() || !(0.0..=1.0).contains(&c) {
                return Err("complejidad debe ser un numero finito en [0.0, 1.0]".to_string());
            }
            c
        }
        None => nivel.complejidad_defecto(),
    };

    let presupuesto_max_usd = match entrada.presupuesto_max_usd {
        Some(p) => {
            if !p.is_finite() || p <= 0.0 || p > MAX_PRESUPUESTO_USD_ESFUERZO {
                return Err(format!(
                    "presupuestoMaxUsd debe ser finito en (0, {MAX_PRESUPUESTO_USD_ESFUERZO}]"
                ));
            }
            Some(p)
        }
        None => None,
    };

    if entrada.modelos.is_empty() || entrada.modelos.len() > MAX_MODELOS_ESFUERZO {
        return Err(format!(
            "modelos debe contener entre 1 y {MAX_MODELOS_ESFUERZO} perfiles nube"
        ));
    }

    // 2. Validar TODOS los modelos fail-closed antes de evaluar
    let mut ids_vistos: HashSet<&str> = HashSet::with_capacity(entrada.modelos.len());
    for m in &entrada.modelos {
        validar_modelo_nube_fail_closed(m)?;
        if !ids_vistos.insert(m.id.as_str()) {
            return Err(format!("id de modelo duplicado: '{}'", m.id));
        }
    }

    // 3. Traducir nivel de esfuerzo + complejidad a parametros de razonamiento
    let params = traducir_parametros_razonamiento(nivel, complejidad, entrada.requiere_razonamiento);

    // 4. Filtrar elegibilidad tecnica (contexto + capacidades) y estimar calidad/costo/latencia
    let mut descartados: Vec<ModeloDescartado> = Vec::new();
    struct CandidatoBruto<'a> {
        modelo: &'a PerfilModeloNubeEntrada,
        calidad_esperada: f64,
        costo_estimado_usd: f64,
        latencia_estimada_ms: f64,
        tokens_salida_estimados: u64,
        tokens_pensamiento_estimados: u64,
        cumple_presupuesto: bool,
    }
    let mut candidatos: Vec<CandidatoBruto<'_>> = Vec::with_capacity(entrada.modelos.len());

    for m in &entrada.modelos {
        if entrada.tokens_entrada > m.contexto_max {
            descartados.push(ModeloDescartado {
                id: m.id.clone(),
                motivo: format!(
                    "contextoMax ({}) insuficiente para tokensEntrada ({})",
                    m.contexto_max, entrada.tokens_entrada
                ),
            });
            continue;
        }
        if entrada.requiere_herramientas && !m.soporta_herramientas {
            descartados.push(ModeloDescartado {
                id: m.id.clone(),
                motivo: "no soporta herramientas requeridas".to_string(),
            });
            continue;
        }
        if entrada.requiere_razonamiento && !m.soporta_razonamiento {
            descartados.push(ModeloDescartado {
                id: m.id.clone(),
                motivo: "no soporta razonamiento requerido".to_string(),
            });
            continue;
        }
        if entrada.requiere_codigo && !m.soporta_codigo {
            descartados.push(ModeloDescartado {
                id: m.id.clone(),
                motivo: "no soporta generacion de codigo requerida".to_string(),
            });
            continue;
        }

        let headroom = m.contexto_max.saturating_sub(entrada.tokens_entrada);
        let salida_obj = ((params.max_output_tokens as f64) * (0.45 + 0.35 * complejidad))
            .round()
            .max(64.0) as u64;
        let tokens_salida = salida_obj.min(m.salida_max).min(headroom.max(64));

        let tokens_pensamiento = if m.soporta_razonamiento && params.thinking_budget_tokens > 0 {
            let pens_obj = ((params.thinking_budget_tokens as f64) * (0.60 + 0.40 * complejidad))
                .round()
                .max(0.0) as u64;
            let headroom_pens = headroom.saturating_sub(tokens_salida);
            pens_obj.min(m.salida_max).min(headroom_pens)
        } else {
            0
        };

        let costo_raw = ((entrada.tokens_entrada as f64) * m.costo_entrada_por_1m
            + (tokens_salida as f64) * m.costo_salida_por_1m
            + (tokens_pensamiento as f64) * m.costo_pensamiento_por_1m)
            / 1_000_000.0;
        let costo_estimado_usd = redondear_6(costo_raw.max(0.0));

        // Modelo fisico realista TTFT + streaming nube + prefill (acotado, estrictamente creciente)
        let factor_modelo = (0.65 + (m.latencia_base_ms / 800.0)).clamp(0.75, 2.50);
        let decode_ms =
            ((tokens_salida as f64) * 0.45 + (tokens_pensamiento as f64) * 0.22) * factor_modelo;
        let prefill_ms = ((entrada.tokens_entrada as f64) / 1000.0) * 4.0 * factor_modelo;
        let latencia_raw = m.latencia_base_ms + decode_ms + prefill_ms;
        let latencia_estimada_ms = redondear_2(latencia_raw.max(1.0));

        let mut cal = m.calidad_base;
        if m.soporta_razonamiento && tokens_pensamiento > 0 {
            let factor_pens = ((tokens_pensamiento as f64) / 32_768.0)
                .clamp(0.0, 1.0)
                .sqrt();
            cal += (1.0 - cal) * 0.45 * factor_pens;
        }
        if entrada.requiere_codigo && m.soporta_codigo {
            cal += (1.0 - cal) * 0.12;
        }
        if entrada.requiere_herramientas && m.soporta_herramientas {
            cal += (1.0 - cal) * 0.08;
        }
        if complejidad > 0.65 && !m.soporta_razonamiento {
            cal -= 0.08 * (complejidad - 0.65);
        }
        let calidad_esperada = redondear_4(cal.clamp(0.0, 1.0));

        let cumple_presupuesto = match presupuesto_max_usd {
            Some(max_usd) => costo_estimado_usd <= max_usd + 1e-9,
            None => true,
        };
        if !cumple_presupuesto {
            descartados.push(ModeloDescartado {
                id: m.id.clone(),
                motivo: format!(
                    "costo estimado (${costo_estimado_usd:.6}) excede presupuestoMaxUsd"
                ),
            });
        }

        candidatos.push(CandidatoBruto {
            modelo: m,
            calidad_esperada,
            costo_estimado_usd,
            latencia_estimada_ms,
            tokens_salida_estimados: tokens_salida,
            tokens_pensamiento_estimados: tokens_pensamiento,
            cumple_presupuesto,
        });
    }

    // 5. Frontera Pareto 3D exacta sobre candidatos que cumplen presupuesto
    let nc = candidatos.len();
    let mut dominado = vec![false; nc];
    for i in 0..nc {
        if !candidatos[i].cumple_presupuesto {
            dominado[i] = true;
            continue;
        }
        for j in 0..nc {
            if i == j || !candidatos[j].cumple_presupuesto {
                continue;
            }
            if domina_pareto_3d(
                [
                    candidatos[j].calidad_esperada,
                    candidatos[j].costo_estimado_usd,
                    candidatos[j].latencia_estimada_ms,
                ],
                [
                    candidatos[i].calidad_esperada,
                    candidatos[i].costo_estimado_usd,
                    candidatos[i].latencia_estimada_ms,
                ],
            ) {
                dominado[i] = true;
                break;
            }
        }
    }

    let mut min_cal = f64::INFINITY;
    let mut max_cal = f64::NEG_INFINITY;
    let mut min_cos = f64::INFINITY;
    let mut max_cos = f64::NEG_INFINITY;
    let mut min_lat = f64::INFINITY;
    let mut max_lat = f64::NEG_INFINITY;
    for c in candidatos.iter().filter(|c| c.cumple_presupuesto) {
        min_cal = min_cal.min(c.calidad_esperada);
        max_cal = max_cal.max(c.calidad_esperada);
        min_cos = min_cos.min(c.costo_estimado_usd);
        max_cos = max_cos.max(c.costo_estimado_usd);
        min_lat = min_lat.min(c.latencia_estimada_ms);
        max_lat = max_lat.max(c.latencia_estimada_ms);
    }
    let span_cal = if max_cal.is_finite() && min_cal.is_finite() {
        (max_cal - min_cal).max(0.0)
    } else {
        0.0
    };
    let span_cos = if max_cos.is_finite() && min_cos.is_finite() {
        (max_cos - min_cos).max(0.0)
    } else {
        0.0
    };
    let span_lat = if max_lat.is_finite() && min_lat.is_finite() {
        (max_lat - min_lat).max(0.0)
    } else {
        0.0
    };
    let (w_cal, w_cos, w_lat) = nivel.pesos_pareto();

    let mut evaluaciones: Vec<EvaluacionModeloPareto> = candidatos
        .iter()
        .enumerate()
        .map(|(i, c)| {
            let en_pareto = c.cumple_presupuesto && !dominado[i];
            let norm_cal = if span_cal > PARETO_EPS {
                ((c.calidad_esperada - min_cal) / span_cal).clamp(0.0, 1.0)
            } else {
                c.calidad_esperada
            };
            let cal_efectiva = 0.5 * c.calidad_esperada + 0.5 * norm_cal;
            let norm_cos = if span_cos > PARETO_EPS {
                (1.0 - (c.costo_estimado_usd - min_cos) / span_cos).clamp(0.0, 1.0)
            } else {
                1.0
            };
            let norm_lat = if span_lat > PARETO_EPS {
                (1.0 - (c.latencia_estimada_ms - min_lat) / span_lat).clamp(0.0, 1.0)
            } else {
                1.0
            };
            let bono = if en_pareto { 0.05 } else { 0.0 };
            let comp = if c.cumple_presupuesto {
                redondear_4((w_cal * cal_efectiva + w_cos * norm_cos + w_lat * norm_lat + bono).clamp(0.0, 1.0))
            } else {
                0.0
            };
            let razon = if !c.cumple_presupuesto {
                "fuera de presupuestoMaxUsd".to_string()
            } else if en_pareto {
                format!(
                    "frontera Pareto 3D en nivel '{}' (calidad {:.2}, costo ${:.5}, latencia {:.0}ms)",
                    nivel.as_str(),
                    c.calidad_esperada,
                    c.costo_estimado_usd,
                    c.latencia_estimada_ms
                )
            } else {
                format!(
                    "dominado en Pareto 3D en nivel '{}' (puntaje {:.4})",
                    nivel.as_str(),
                    comp
                )
            };
            EvaluacionModeloPareto {
                id: c.modelo.id.clone(),
                nombre: c.modelo.nombre.clone(),
                proveedor: c.modelo.proveedor.clone(),
                calidad_esperada: c.calidad_esperada,
                costo_estimado_usd: c.costo_estimado_usd,
                latencia_estimada_ms: c.latencia_estimada_ms,
                tokens_salida_estimados: c.tokens_salida_estimados,
                tokens_pensamiento_estimados: c.tokens_pensamiento_estimados,
                puntuacion_compuesta: comp,
                en_frontera_pareto: en_pareto,
                cumple_presupuesto: c.cumple_presupuesto,
                razon_seleccion: razon,
            }
        })
        .collect();

    evaluaciones.sort_by(|a, b| {
        b.cumple_presupuesto
            .cmp(&a.cumple_presupuesto)
            .then_with(|| b.en_frontera_pareto.cmp(&a.en_frontera_pareto))
            .then_with(|| b.puntuacion_compuesta.total_cmp(&a.puntuacion_compuesta))
            .then_with(|| b.calidad_esperada.total_cmp(&a.calidad_esperada))
            .then_with(|| a.costo_estimado_usd.total_cmp(&b.costo_estimado_usd))
            .then_with(|| a.latencia_estimada_ms.total_cmp(&b.latencia_estimada_ms))
            .then_with(|| a.id.cmp(&b.id))
    });

    let frontera_pareto: Vec<EvaluacionModeloPareto> = evaluaciones
        .iter()
        .filter(|e| e.en_frontera_pareto)
        .cloned()
        .collect();

    let ganador = evaluaciones
        .first()
        .filter(|e| e.cumple_presupuesto)
        .cloned();

    // Seleccionar hasta 2 fallbacks priorizando casas/proveedores distintos al ganador
    let mut fallbacks: Vec<EvaluacionModeloPareto> = Vec::with_capacity(2);
    if let Some(ref win) = ganador {
        let mut proveedores_usados: HashSet<String> = HashSet::new();
        proveedores_usados.insert(win.proveedor.to_ascii_lowercase());

        // Paso 1: proveedores distintos al ganador y entre si
        for cand in evaluaciones.iter().skip(1) {
            if fallbacks.len() >= 2 {
                break;
            }
            if !cand.cumple_presupuesto {
                continue;
            }
            let prov_low = cand.proveedor.to_ascii_lowercase();
            if proveedores_usados.insert(prov_low) {
                fallbacks.push(cand.clone());
            }
        }
        // Paso 2: completar hasta 2 si todas las casas restantes eran del mismo proveedor
        if fallbacks.len() < 2 {
            let mut ids_fb: HashSet<String> = HashSet::new();
            ids_fb.insert(win.id.clone());
            for fb in &fallbacks {
                ids_fb.insert(fb.id.clone());
            }
            for cand in evaluaciones.iter().skip(1) {
                if fallbacks.len() >= 2 {
                    break;
                }
                if !cand.cumple_presupuesto || ids_fb.contains(&cand.id) {
                    continue;
                }
                ids_fb.insert(cand.id.clone());
                fallbacks.push(cand.clone());
            }
        }
    }

    descartados.sort_by(|a, b| a.id.cmp(&b.id).then_with(|| a.motivo.cmp(&b.motivo)));

    // 6. Sello criptografico SHA-256 determinista
    let mut firma = String::with_capacity(256 + evaluaciones.len() * 96);
    firma.push_str("esme-esfuerzo-pareto-v3.32.0\n");
    firma.push_str(&format!(
        "nivel={}|effort={}|think={}|out={}|waves={}|verif={}|ganador={}\n",
        nivel.as_str(),
        params.reasoning_effort,
        params.thinking_budget_tokens,
        params.max_output_tokens,
        params.paralelismo_oleadas,
        params.rondas_verificacion,
        ganador.as_ref().map(|g| g.id.as_str()).unwrap_or("-"),
    ));
    for e in &evaluaciones {
        firma.push_str(&format!(
            "eval|{}|{}|{:.4}|{:.6}|{:.2}|{:.4}|{}|{}\n",
            e.id,
            e.proveedor,
            e.calidad_esperada,
            e.costo_estimado_usd,
            e.latencia_estimada_ms,
            e.puntuacion_compuesta,
            u8::from(e.en_frontera_pareto),
            u8::from(e.cumple_presupuesto),
        ));
    }
    for fb in &fallbacks {
        firma.push_str(&format!("fb|{}|{}\n", fb.id, fb.proveedor));
    }
    for d in &descartados {
        firma.push_str(&format!("desc|{}|{}\n", d.id, d.motivo));
    }
    let sha256 = sha256_hex(firma.as_bytes());

    Ok(ResultadoEsfuerzoPareto {
        nivel_esfuerzo: nivel.as_str(),
        parametros_razonamiento: params,
        ganador,
        fallbacks,
        frontera_pareto,
        evaluaciones,
        descartados,
        sha256,
    })
}

fn traducir_parametros_razonamiento(
    nivel: NivelEsfuerzoTotal,
    complejidad: f64,
    requiere_razonamiento: bool,
) -> ParametrosRazonamiento {
    match nivel {
        NivelEsfuerzoTotal::Rapido => ParametrosRazonamiento {
            reasoning_effort: "low",
            thinking_budget_tokens: if requiere_razonamiento { 1024 } else { 0 },
            max_output_tokens: 1024 + (complejidad * 512.0).round() as u64,
            temperature: 0.2,
            top_p: 0.9,
            paralelismo_oleadas: 1,
            rondas_verificacion: 1,
        },
        NivelEsfuerzoTotal::Equilibrado => ParametrosRazonamiento {
            reasoning_effort: "medium",
            thinking_budget_tokens: 2048 + (complejidad * 2048.0).round() as u64,
            max_output_tokens: 3072 + (complejidad * 1024.0).round() as u64,
            temperature: 0.3,
            top_p: 0.92,
            paralelismo_oleadas: 2,
            rondas_verificacion: 2,
        },
        NivelEsfuerzoTotal::Profundo => ParametrosRazonamiento {
            reasoning_effort: "high",
            thinking_budget_tokens: 8192 + (complejidad * 8192.0).round() as u64,
            max_output_tokens: 6144 + (complejidad * 2048.0).round() as u64,
            temperature: 0.25,
            top_p: 0.95,
            paralelismo_oleadas: 3,
            rondas_verificacion: 3,
        },
        NivelEsfuerzoTotal::SinLimite => ParametrosRazonamiento {
            reasoning_effort: "xhigh",
            thinking_budget_tokens: 24_576 + (complejidad * 8192.0).round() as u64,
            max_output_tokens: 12_288 + (complejidad * 4096.0).round() as u64,
            temperature: 0.2,
            top_p: 0.95,
            paralelismo_oleadas: 4,
            rondas_verificacion: 4,
        },
    }
}

fn validar_modelo_nube_fail_closed(m: &PerfilModeloNubeEntrada) -> Result<(), String> {
    // ID: sin espacios, control chars ni bidi/ZWSP antes de trim
    if m.id.is_empty()
        || m.id.len() > 128
        || m.id.bytes().any(|b| b <= 0x20 || b == 0x7f)
        || tiene_bidi_o_zwsp(&m.id)
    {
        return Err(
            "id de modelo vacio, >128 bytes o contiene espacios/control/bidi prohibidos"
                .to_string(),
        );
    }
    if m.nombre.trim().is_empty()
        || m.nombre.len() > 160
        || m.nombre.bytes().any(|b| b < 0x20 || b == 0x7f)
        || tiene_bidi_o_zwsp(&m.nombre)
    {
        return Err(format!("nombre invalido en modelo '{}'", m.id));
    }
    if m.proveedor.trim().is_empty()
        || m.proveedor.len() > 64
        || m.proveedor.bytes().any(|b| b <= 0x20 || b == 0x7f)
        || tiene_bidi_o_zwsp(&m.proveedor)
    {
        return Err(format!("proveedor invalido en modelo '{}'", m.id));
    }

    if m.es_local {
        return Err(format!(
            "modelo '{}' marcado esLocal=true bloqueado por politica sinGpuLocal",
            m.id
        ));
    }

    if es_proveedor_local_prohibido(&m.proveedor) {
        return Err(format!(
            "proveedor local '{}' en modelo '{}' bloqueado por politica sinGpuLocal",
            m.proveedor, m.id
        ));
    }

    validar_endpoint_https_nube(&m.endpoint_base)
        .map_err(|e| format!("endpointBase en modelo '{}': {e}", m.id))?;

    for (etiqueta, costo) in [
        ("costoEntradaPor1M", m.costo_entrada_por_1m),
        ("costoSalidaPor1M", m.costo_salida_por_1m),
        ("costoPensamientoPor1M", m.costo_pensamiento_por_1m),
    ] {
        if !costo.is_finite() || !(0.0..=MAX_COSTO_POR_1M_USD).contains(&costo) {
            return Err(format!(
                "{etiqueta} invalido (negativo, NaN, Inf o fuera de rango) en modelo '{}'",
                m.id
            ));
        }
    }

    if m.contexto_max < 1024 || m.contexto_max > MAX_CONTEXTO_TOKENS {
        return Err(format!(
            "contextoMax fuera de rango en modelo '{}'",
            m.id
        ));
    }
    if m.salida_max < 64 || m.salida_max > MAX_SALIDA_TOKENS {
        return Err(format!("salidaMax fuera de rango en modelo '{}'", m.id));
    }
    if !m.calidad_base.is_finite() || !(0.0..=1.0).contains(&m.calidad_base) {
        return Err(format!(
            "calidadBase debe estar en [0.0, 1.0] en modelo '{}'",
            m.id
        ));
    }
    if !m.latencia_base_ms.is_finite()
        || m.latencia_base_ms <= 0.0
        || m.latencia_base_ms > MAX_LATENCIA_BASE_MS
    {
        return Err(format!(
            "latenciaBaseMs debe ser finito en (0, {MAX_LATENCIA_BASE_MS}] en modelo '{}'",
            m.id
        ));
    }

    Ok(())
}

fn es_proveedor_local_prohibido(proveedor: &str) -> bool {
    let low = proveedor.to_ascii_lowercase();
    if PROVEEDORES_LOCALES_PROHIBIDOS.contains(&low.as_str()) {
        return true;
    }
    // Bloquear variantes compuestas con delimitadores como `ollama-local`, `llama-server`, `vllm-gpu`
    for token in low.split(|c: char| !c.is_ascii_alphanumeric()) {
        if !token.is_empty() && PROVEEDORES_LOCALES_PROHIBIDOS.contains(&token) {
            return true;
        }
    }
    false
}

pub fn validar_endpoint_https_nube(url: &str) -> Result<(), String> {
    if url.is_empty()
        || url.len() > 512
        || url.bytes().any(|b| b <= 0x20 || b == 0x7f)
        || tiene_bidi_o_zwsp(url)
    {
        return Err(
            "URL vacia, demasiado larga o con espacios/caracteres de control/bidi".to_string(),
        );
    }
    if url.contains('?') || url.contains('#') {
        return Err("query (?...) o fragmento (#...) prohibidos en endpointBase nube".to_string());
    }
    let resto = url
        .strip_prefix("https://")
        .ok_or_else(|| "endpointBase debe usar esquema estricto https://".to_string())?;
    let autoridad = resto.split('/').next().unwrap_or("");
    if autoridad.is_empty() {
        return Err("endpointBase sin host valido".to_string());
    }
    if autoridad.contains('@') {
        return Err("credenciales embebidas en endpointBase prohibidas".to_string());
    }

    // Extraer host sin puerto (soportando IPv6 entre corchetes); si especifica puerto, solo 443
    let host_raw = if let Some(after_open) = autoridad.strip_prefix('[') {
        let close = after_open
            .find(']')
            .ok_or_else(|| "IPv6 malformado en endpointBase".to_string())?;
        &after_open[..close]
    } else if let Some((h, puerto_str)) = autoridad.split_once(':') {
        if puerto_str != "443" {
            return Err("solo se permite puerto 443 en endpointBase nube".to_string());
        }
        h
    } else {
        autoridad
    };

    if host_raw.is_empty() {
        return Err("host vacio en endpointBase".to_string());
    }
    if host_raw.ends_with('.') {
        return Err("trailing dot en host prohibido en endpointBase nube".to_string());
    }

    let host = host_raw.to_ascii_lowercase();

    // Bloquear hosts loopback, locales, LAN/home, DNS rebinding y metadata cloud
    if host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.ends_with(".internal")
        || host.ends_with(".lan")
        || host.ends_with(".home")
        || host.ends_with(".home.arpa")
        || host.ends_with(".nip.io")
        || host.ends_with(".localtest.me")
        || host.ends_with(".sslip.io")
        || host.ends_with(".lvh.me")
    {
        return Err(format!("host local/privado '{host}' bloqueado por sinGpuLocal"));
    }

    // Bloquear IPv6 loopback / ULA / link-local / mapeada IPv4 / unspecified
    if host.contains(':') {
        if es_ipv6_privada_o_local(&host) {
            return Err(format!("direccion IPv6 no publica '{host}' bloqueada"));
        }
        return Err("direcciones IPv6 literales no autorizadas en endpointBase nube".to_string());
    }

    // Bloquear IPs numericas (entero decimal 2130706433, hex 0x7f000001, octal, cortas 127.1 o IPv4)
    if es_ip_ipv4_o_numerica(&host) {
        return Err(format!("host IP literal/numerico '{host}' bloqueado en endpointBase nube"));
    }

    // Exigir FQDN con al menos un punto y caracteres DNS validos
    if !host.contains('.')
        || host.starts_with('.')
        || host.contains("..")
        || !host
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'.')
    {
        return Err(format!("host DNS invalido '{host}' en endpointBase"));
    }

    // Bloquear etiquetas DNS de motores locales (p. ej. ollama.mi-nube.com, vllm.example.com)
    for etiqueta in host.split('.') {
        if etiqueta.is_empty()
            || etiqueta.starts_with('-')
            || etiqueta.ends_with('-')
            || ETIQUETAS_DNS_LOCALES_PROHIBIDAS.contains(&etiqueta)
        {
            return Err(format!(
                "etiqueta DNS local o invalida '{etiqueta}' bloqueada por sinGpuLocal"
            ));
        }
    }

    Ok(())
}

fn es_ipv6_privada_o_local(host: &str) -> bool {
    let h = host.to_ascii_lowercase();
    h == "::1"
        || h == "::"
        || h == "0:0:0:0:0:0:0:1"
        || h.starts_with("::ffff:")
        || h.starts_with("fc")
        || h.starts_with("fd")
        || h.starts_with("fe8")
        || h.starts_with("fe9")
        || h.starts_with("fea")
        || h.starts_with("feb")
}

fn es_ip_ipv4_o_numerica(host: &str) -> bool {
    if host.bytes().all(|b| b.is_ascii_digit()) {
        return true;
    }
    if host.starts_with("0x") && host.len() > 2 && host[2..].bytes().all(|b| b.is_ascii_hexdigit()) {
        return true;
    }
    let partes: Vec<&str> = host.split('.').collect();
    if (2..=4).contains(&partes.len())
        && partes.iter().all(|p| {
            !p.is_empty()
                && (p.bytes().all(|b| b.is_ascii_digit())
                    || (p.starts_with("0x")
                        && p.len() > 2
                        && p[2..].bytes().all(|b| b.is_ascii_hexdigit())))
        })
    {
        return true;
    }
    false
}

fn domina_pareto_3d(a: [f64; 3], b: [f64; 3]) -> bool {
    // a = [calidad ↑, costo ↓, latencia ↓]
    let [cal_a, cos_a, lat_a] = a;
    let [cal_b, cos_b, lat_b] = b;
    let no_peor = cal_a + PARETO_EPS >= cal_b
        && cos_a <= cos_b + PARETO_EPS
        && lat_a <= lat_b + PARETO_EPS;
    if !no_peor {
        return false;
    }
    cal_a > cal_b + PARETO_EPS || cos_a + PARETO_EPS < cos_b || lat_a + PARETO_EPS < lat_b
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

fn redondear_6(v: f64) -> f64 {
    if v.is_finite() {
        (v * 1_000_000.0).round() / 1_000_000.0
    } else {
        0.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn modelo(
        id: &str,
        proveedor: &str,
        endpoint: &str,
        costos: (f64, f64, f64),
        calidad_latencia: (f64, f64),
        caps: (bool, bool, bool),
    ) -> PerfilModeloNubeEntrada {
        PerfilModeloNubeEntrada {
            id: id.into(),
            nombre: format!("Modelo {id}"),
            proveedor: proveedor.into(),
            endpoint_base: endpoint.into(),
            costo_entrada_por_1m: costos.0,
            costo_salida_por_1m: costos.1,
            costo_pensamiento_por_1m: costos.2,
            contexto_max: 200_000,
            salida_max: 32_768,
            calidad_base: calidad_latencia.0,
            latencia_base_ms: calidad_latencia.1,
            soporta_razonamiento: caps.0,
            soporta_herramientas: caps.1,
            soporta_codigo: caps.2,
            es_local: false,
        }
    }

    fn catalogo_muestra() -> Vec<PerfilModeloNubeEntrada> {
        vec![
            modelo(
                "claude-opus",
                "anthropic",
                "https://api.anthropic.com/v1",
                (15.0, 75.0, 75.0),
                (0.97, 900.0),
                (true, true, true),
            ),
            modelo(
                "claude-sonnet",
                "anthropic",
                "https://api.anthropic.com/v1",
                (3.0, 15.0, 15.0),
                (0.93, 450.0),
                (true, true, true),
            ),
            modelo(
                "gemini-2.5-pro",
                "google",
                "https://generativelanguage.googleapis.com/v1beta",
                (1.25, 10.0, 10.0),
                (0.94, 420.0),
                (true, true, true),
            ),
            modelo(
                "gemini-2.5-flash",
                "google",
                "https://generativelanguage.googleapis.com/v1beta",
                (0.15, 0.60, 0.60),
                (0.84, 160.0),
                (true, true, true),
            ),
            modelo(
                "deepseek-r1",
                "deepseek",
                "https://api.deepseek.com/v1",
                (0.55, 2.19, 2.19),
                (0.91, 520.0),
                (true, true, true),
            ),
            modelo(
                "modelo-dominado",
                "openai",
                "https://api.openai.com/v1",
                (20.0, 80.0, 80.0),
                (0.70, 1800.0),
                (true, true, true),
            ),
        ]
    }

    fn req_base(nivel: &str, modelos: Vec<PerfilModeloNubeEntrada>) -> EntradaEsfuerzoPareto {
        EntradaEsfuerzoPareto {
            nivel_esfuerzo: nivel.into(),
            tokens_entrada: 4_000,
            complejidad: None,
            presupuesto_max_usd: None,
            requiere_herramientas: false,
            requiere_razonamiento: false,
            requiere_codigo: false,
            solo_nube: true,
            modelos,
        }
    }

    #[test]
    fn esfuerzo_traduce_cuatro_niveles_monotonicamente() {
        let cat = catalogo_muestra();
        let r_rap = calcular_esfuerzo_pareto_nube(&req_base("rapido", cat.clone())).unwrap();
        let r_equ = calcular_esfuerzo_pareto_nube(&req_base("equilibrado", cat.clone())).unwrap();
        let r_pro = calcular_esfuerzo_pareto_nube(&req_base("profundo", cat.clone())).unwrap();
        let r_sin = calcular_esfuerzo_pareto_nube(&req_base("sin_limite", cat)).unwrap();

        assert_eq!(r_rap.parametros_razonamiento.reasoning_effort, "low");
        assert_eq!(r_equ.parametros_razonamiento.reasoning_effort, "medium");
        assert_eq!(r_pro.parametros_razonamiento.reasoning_effort, "high");
        assert_eq!(r_sin.parametros_razonamiento.reasoning_effort, "xhigh");

        assert!(
            r_rap.parametros_razonamiento.thinking_budget_tokens
                < r_equ.parametros_razonamiento.thinking_budget_tokens
        );
        assert!(
            r_equ.parametros_razonamiento.thinking_budget_tokens
                < r_pro.parametros_razonamiento.thinking_budget_tokens
        );
        assert!(
            r_pro.parametros_razonamiento.thinking_budget_tokens
                < r_sin.parametros_razonamiento.thinking_budget_tokens
        );
        assert_eq!(r_rap.parametros_razonamiento.rondas_verificacion, 1);
        assert_eq!(r_sin.parametros_razonamiento.rondas_verificacion, 4);
    }

    #[test]
    fn esfuerzo_pareto_3d_identifica_dominados_y_adapta_ganador_por_nivel() {
        let cat = catalogo_muestra();
        let r_rap = calcular_esfuerzo_pareto_nube(&req_base("rapido", cat.clone())).unwrap();
        let r_sin = calcular_esfuerzo_pareto_nube(&req_base("sin_limite", cat)).unwrap();

        // En rapido gana el mas veloz/barato (gemini-2.5-flash)
        assert_eq!(r_rap.ganador.as_ref().unwrap().id, "gemini-2.5-flash");
        // En sin_limite gana la mayor calidad frontera (claude-opus o gemini-2.5-pro)
        let win_sin = r_sin.ganador.as_ref().unwrap();
        assert!(win_sin.id == "claude-opus" || win_sin.id == "gemini-2.5-pro");

        // modelo-dominado nunca esta en frontera Pareto
        assert!(!r_rap.frontera_pareto.iter().any(|e| e.id == "modelo-dominado"));
        assert!(!r_sin.frontera_pareto.iter().any(|e| e.id == "modelo-dominado"));
    }

    #[test]
    fn esfuerzo_fallbacks_priorizan_casas_distintas_al_ganador() {
        let cat = catalogo_muestra();
        let res = calcular_esfuerzo_pareto_nube(&req_base("profundo", cat)).unwrap();
        let win = res.ganador.as_ref().expect("debe haber ganador");
        assert_eq!(res.fallbacks.len(), 2);
        assert_ne!(res.fallbacks[0].proveedor, win.proveedor);
        assert_ne!(res.fallbacks[1].proveedor, win.proveedor);
        assert_ne!(res.fallbacks[0].proveedor, res.fallbacks[1].proveedor);
    }

    #[test]
    fn esfuerzo_respeta_presupuesto_max_usd_y_descarta_costosos() {
        let mut req = req_base("sin_limite", catalogo_muestra());
        req.presupuesto_max_usd = Some(0.05);

        let res = calcular_esfuerzo_pareto_nube(&req).unwrap();
        let win = res.ganador.as_ref().expect("debe haber ganador economico");
        assert!(win.cumple_presupuesto);
        assert!(win.costo_estimado_usd <= 0.05);
        assert!(res.descartados.iter().any(|d| d.id == "claude-opus"));
    }

    #[test]
    fn esfuerzo_presupuesto_imposible_devuelve_ganador_null() {
        let mut req = req_base("profundo", catalogo_muestra());
        req.tokens_entrada = 500_000;
        req.presupuesto_max_usd = Some(0.0001);

        let res = calcular_esfuerzo_pareto_nube(&req).unwrap();
        assert!(res.ganador.is_none());
        assert!(res.fallbacks.is_empty());
        assert!(res.frontera_pareto.is_empty());
        assert!(!res.descartados.is_empty());
    }

    #[test]
    fn esfuerzo_filtra_capacidades_requeridas_y_contexto() {
        let mut cat = catalogo_muestra();
        cat[3].contexto_max = 2_000; // gemini-2.5-flash insuficiente para 4000 tokens
        cat[4].soporta_herramientas = false; // deepseek-r1 sin herramientas
        cat[5].soporta_razonamiento = false; // modelo-dominado sin razonamiento

        let mut req = req_base("equilibrado", cat);
        req.requiere_herramientas = true;
        req.requiere_razonamiento = true;
        req.requiere_codigo = true;

        let res = calcular_esfuerzo_pareto_nube(&req).unwrap();
        assert!(res.descartados.iter().any(|d| d.id == "gemini-2.5-flash"));
        assert!(res.descartados.iter().any(|d| d.id == "deepseek-r1"));
        assert!(res.descartados.iter().any(|d| d.id == "modelo-dominado"));
        assert!(res.ganador.is_some());
    }

    #[test]
    fn esfuerzo_permite_groq_llama_en_la_nube_sin_falso_positivo() {
        let groq_nube = PerfilModeloNubeEntrada {
            id: "groq-llama-70b".into(),
            nombre: "Groq Llama-70B nube".into(),
            proveedor: "groq".into(),
            endpoint_base: "https://api.groq.com/openai/v1".into(),
            costo_entrada_por_1m: 0.59,
            costo_salida_por_1m: 0.79,
            costo_pensamiento_por_1m: 0.79,
            contexto_max: 131_072,
            salida_max: 8_192,
            calidad_base: 0.87,
            latencia_base_ms: 140.0,
            soporta_razonamiento: false,
            soporta_herramientas: true,
            soporta_codigo: true,
            es_local: false,
        };
        let res = calcular_esfuerzo_pareto_nube(&req_base("rapido", vec![groq_nube])).unwrap();
        assert_eq!(res.ganador.as_ref().unwrap().id, "groq-llama-70b");
    }

    #[test]
    fn esfuerzo_fail_closed_solo_nube_false_y_es_local_true() {
        let mut req = req_base("rapido", catalogo_muestra());
        req.solo_nube = false;
        assert!(calcular_esfuerzo_pareto_nube(&req).is_err());

        let mut m_local = catalogo_muestra().remove(0);
        m_local.es_local = true;
        assert!(calcular_esfuerzo_pareto_nube(&req_base("rapido", vec![m_local])).is_err());
    }

    #[test]
    fn esfuerzo_fail_closed_proveedores_locales_prohibidos() {
        for prov in [
            "ollama",
            "vllm",
            "llama",
            "llamacpp",
            "lmstudio",
            "local",
            "mlx",
            "gguf",
            "exo",
            "jan",
            "kobold",
            "textgen",
            "Ollama-GPU",
        ] {
            let m = modelo(
                "m-local",
                prov,
                "https://api.openai.com/v1",
                (0.0, 0.0, 0.0),
                (0.9, 100.0),
                (true, true, true),
            );
            assert!(
                calcular_esfuerzo_pareto_nube(&req_base("rapido", vec![m])).is_err(),
                "debio bloquear proveedor local: {prov}"
            );
        }
    }

    #[test]
    fn esfuerzo_fail_closed_http_loopback_rfc1918_ula_y_local_domains() {
        let urls_hostiles = [
            "http://api.openai.com/v1",
            "https://localhost:11434/v1",
            "https://127.0.0.1:8080/v1",
            "https://127.1/v1",
            "https://2130706433/v1",
            "https://10.0.0.5/v1",
            "https://172.16.0.5/v1",
            "https://192.168.1.10/v1",
            "https://169.254.169.254/latest",
            "https://100.64.0.1/v1",
            "https://[::1]:11434/v1",
            "https://[fc00::1]/v1",
            "https://[fe80::1]/v1",
            "https://[::ffff:127.0.0.1]/v1",
            "https://mi-gpu.local/v1",
            "https://sub.localhost/v1",
            "https://127.0.0.1.nip.io/v1",
            "https://app.localtest.me/v1",
            "https://user:pass@api.openai.com/v1",
        ];
        for url in urls_hostiles {
            let m = modelo(
                "m-ssrf",
                "openai",
                url,
                (1.0, 2.0, 2.0),
                (0.9, 200.0),
                (true, true, true),
            );
            assert!(
                calcular_esfuerzo_pareto_nube(&req_base("rapido", vec![m])).is_err(),
                "debio rechazar endpoint hostil: {url}"
            );
        }
    }

    #[test]
    fn esfuerzo_fail_closed_ids_espacios_control_costos_nan_y_limites() {
        // IDs con espacios o control chars antes de trim
        for bad_id in ["", " m1", "m1 ", "m 1", "m1\n", "m1\x00"] {
            let m = modelo(
                bad_id,
                "openai",
                "https://api.openai.com/v1",
                (1.0, 2.0, 2.0),
                (0.9, 200.0),
                (true, true, true),
            );
            assert!(
                calcular_esfuerzo_pareto_nube(&req_base("rapido", vec![m])).is_err(),
                "debio rechazar id invalido: {bad_id:?}"
            );
        }

        // Costos negativos / NaN / Inf
        for bad_cost in [-0.1, f64::NAN, f64::INFINITY] {
            let m = modelo(
                "m-cost",
                "openai",
                "https://api.openai.com/v1",
                (bad_cost, 2.0, 2.0),
                (0.9, 200.0),
                (true, true, true),
            );
            assert!(calcular_esfuerzo_pareto_nube(&req_base("rapido", vec![m])).is_err());
        }

        // tokensEntrada == 0 o > 2_000_000
        let mut r0 = req_base("rapido", catalogo_muestra());
        r0.tokens_entrada = 0;
        assert!(calcular_esfuerzo_pareto_nube(&r0).is_err());

        let mut r_big = req_base("rapido", catalogo_muestra());
        r_big.tokens_entrada = MAX_TOKENS_ENTRADA_ESFUERZO + 1;
        assert!(calcular_esfuerzo_pareto_nube(&r_big).is_err());

        // modelos vacio o > 64
        assert!(calcular_esfuerzo_pareto_nube(&req_base("rapido", vec![])).is_err());
        let muchos: Vec<PerfilModeloNubeEntrada> = (0..65)
            .map(|i| {
                modelo(
                    &format!("m-{i}"),
                    "openai",
                    "https://api.openai.com/v1",
                    (1.0, 2.0, 2.0),
                    (0.8, 200.0),
                    (true, true, true),
                )
            })
            .collect();
        assert!(calcular_esfuerzo_pareto_nube(&req_base("rapido", muchos)).is_err());
    }

    #[test]
    fn esfuerzo_determinismo_sha256_independiente_del_orden_de_modelos() {
        let cat_a = catalogo_muestra();
        let mut cat_b = cat_a.clone();
        cat_b.reverse();

        let r1 = calcular_esfuerzo_pareto_nube(&req_base("equilibrado", cat_a)).unwrap();
        let r2 = calcular_esfuerzo_pareto_nube(&req_base("equilibrado", cat_b)).unwrap();
        assert_eq!(r1.sha256, r2.sha256);
        assert_eq!(r1.ganador, r2.ganador);
        assert_eq!(r1.fallbacks, r2.fallbacks);
        assert_eq!(r1.sha256.len(), 64);
    }

    #[test]
    fn esfuerzo_nivel_invalido_y_presupuesto_invalido_fallan_cerrado() {
        assert!(calcular_esfuerzo_pareto_nube(&req_base("ultra", catalogo_muestra())).is_err());
        assert!(calcular_esfuerzo_pareto_nube(&req_base(" rapido ", catalogo_muestra())).is_err());

        let mut r_p0 = req_base("rapido", catalogo_muestra());
        r_p0.presupuesto_max_usd = Some(0.0);
        assert!(calcular_esfuerzo_pareto_nube(&r_p0).is_err());

        let mut r_pbig = req_base("rapido", catalogo_muestra());
        r_pbig.presupuesto_max_usd = Some(501.0);
        assert!(calcular_esfuerzo_pareto_nube(&r_pbig).is_err());
    }

    #[test]
    fn esfuerzo_redteam_r32_bloquea_puertos_no_443_query_frag_trailing_dot_lan_etiquetas_y_bidi() {
        let urls_hostiles_r32 = [
            "https://api.openai.com:11434/v1",
            "https://api.openai.com:8080/v1",
            "https://api.openai.com/v1?api_key=demo",
            "https://api.openai.com/v1#frag",
            "https://api.openai.com./v1",
            "https://gpu.lan/v1",
            "https://server.home/v1",
            "https://box.home.arpa/v1",
            "https://ollama.mi-nube.com/v1",
            "https://vllm.example.com/v1",
            "https://lmstudio.cloud.io/v1",
            "https://llamacpp.cloud.io/v1",
            "https://localai.example.com/v1",
        ];
        for url in urls_hostiles_r32 {
            let m = modelo(
                "m-r32-url",
                "openai",
                url,
                (1.0, 2.0, 2.0),
                (0.9, 200.0),
                (true, true, true),
            );
            assert!(
                calcular_esfuerzo_pareto_nube(&req_base("rapido", vec![m])).is_err(),
                "debio rechazar URL hostil R32: {url}"
            );
        }

        // URLs nube validas (incl. puerto 443 explicito y dominios sin falsos positivos)
        for url_ok in [
            "https://api.openai.com:443/v1",
            "https://10x.example.com/v1",
            "https://fd-cloud.example.com/v1",
        ] {
            let m = modelo(
                "m-r32-ok",
                "openai",
                url_ok,
                (1.0, 2.0, 2.0),
                (0.9, 200.0),
                (true, true, true),
            );
            assert!(
                calcular_esfuerzo_pareto_nube(&req_base("rapido", vec![m])).is_ok(),
                "no debio bloquear URL nube valida: {url_ok}"
            );
        }

        // Unicode bidi / ZWSP en id, nombre y proveedor
        for bad_id in [
            "openai/gpt\u{202E}4",
            "openai/gpt\u{200B}4",
            "openai/gpt\u{FEFF}4",
            "openai/gpt\u{2066}4",
        ] {
            let m = modelo(
                bad_id,
                "openai",
                "https://api.openai.com/v1",
                (1.0, 2.0, 2.0),
                (0.9, 200.0),
                (true, true, true),
            );
            assert!(
                calcular_esfuerzo_pareto_nube(&req_base("rapido", vec![m])).is_err(),
                "debio rechazar id con bidi/ZWSP: {bad_id:?}"
            );
        }
        let mut m_nom = modelo(
            "m-ok",
            "openai",
            "https://api.openai.com/v1",
            (1.0, 2.0, 2.0),
            (0.9, 200.0),
            (true, true, true),
        );
        m_nom.nombre = "Modelo \u{202E}oculto".into();
        assert!(calcular_esfuerzo_pareto_nube(&req_base("rapido", vec![m_nom])).is_err());

        let m_prov = modelo(
            "m-ok2",
            "open\u{200B}ai",
            "https://api.openai.com/v1",
            (1.0, 2.0, 2.0),
            (0.9, 200.0),
            (true, true, true),
        );
        assert!(calcular_esfuerzo_pareto_nube(&req_base("rapido", vec![m_prov])).is_err());
    }

    #[test]
    fn esfuerzo_calibracion_latencia_realista_y_monotona_menor_60s() {
        let cat = catalogo_muestra();
        let r_rap = calcular_esfuerzo_pareto_nube(&req_base("rapido", cat.clone())).unwrap();
        let r_equ = calcular_esfuerzo_pareto_nube(&req_base("equilibrado", cat.clone())).unwrap();
        let r_pro = calcular_esfuerzo_pareto_nube(&req_base("profundo", cat.clone())).unwrap();
        let r_sin = calcular_esfuerzo_pareto_nube(&req_base("sin_limite", cat)).unwrap();

        let lat_pro_en = |res: &ResultadoEsfuerzoPareto| -> f64 {
            res.evaluaciones
                .iter()
                .find(|e| e.id == "gemini-2.5-pro")
                .unwrap()
                .latencia_estimada_ms
        };
        let l1 = lat_pro_en(&r_rap);
        let l2 = lat_pro_en(&r_equ);
        let l3 = lat_pro_en(&r_pro);
        let l4 = lat_pro_en(&r_sin);
        assert!(l1 > 400.0 && l1 < 2_500.0, "rapido fuera de rango: {l1}");
        assert!(l1 < l2 && l2 < l3 && l3 < l4, "no monotona: {l1} {l2} {l3} {l4}");
        for ev in &r_sin.evaluaciones {
            assert!(
                ev.latencia_estimada_ms < 60_000.0,
                "latencia irrealista >= 60s para {}: {}",
                ev.id,
                ev.latencia_estimada_ms
            );
        }
    }
}
