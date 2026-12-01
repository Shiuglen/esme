//! Planificador topologico DAG paralelo con Ruta Critica (CPM) y deteccion fail-closed
//! de colisiones de escritura en Rust puro `std` (0 crates externos, 0 `unsafe`, 0 recursion):
//! - Ordenacion topologica Kahn iterativa (<= 128 tareas) y deteccion exacta de ciclos
//! - Agrupacion en oleadas paralelas maximas
//! - Deteccion de conflictos de escritura (ruta exacta o prefijo de directorio `a/b` vs `a/b/c`)
//! - Auto-serializacion opcional en oleadas consecutivas (`permitirAutoSerializarConflictos`)
//! - Calculo CPM exacto (`inicioTempranoMs`, `finTempranoMs`, `holguraMs`, `enRutaCritica`, `factorAceleracion`)
//! - Sello criptografico `sha256` determinista

use std::collections::{BTreeSet, HashMap, HashSet};

use crate::sha256::sha256_hex;

pub const MAX_TAREAS_DAG: usize = 128;
pub const MAX_ARCHIVOS_ESCRITURA_TAREA: usize = 64;
const MAX_DURACION_MS: f64 = 3_600_000.0;
const EPS_CPM: f64 = 1e-6;

#[derive(Debug, Clone)]
pub struct TareaDagEntrada {
    pub id: String,
    pub nombre: String,
    pub dependencias: Vec<String>,
    pub archivos_escritura: Vec<String>,
    pub duracion_estimada_ms: f64,
    pub _casa: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct NodoPlanDag {
    pub id: String,
    pub oleada: usize,
    pub inicio_temprano_ms: f64,
    pub fin_temprano_ms: f64,
    pub holgura_ms: f64,
    pub en_ruta_critica: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct ConflictoEscrituraDag {
    pub oleada: usize,
    pub tarea_a: String,
    pub tarea_b: String,
    pub ruta_conflicto: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResultadoPlanDag {
    pub oleadas: Vec<Vec<String>>,
    pub orden_topologico: Vec<String>,
    pub nodos: Vec<NodoPlanDag>,
    pub ruta_critica: Vec<String>,
    pub duracion_critica_ms: f64,
    pub duracion_secuencial_ms: f64,
    pub factor_aceleracion: f64,
    pub conflictos_escritura: Vec<ConflictoEscrituraDag>,
    pub conflictos_resueltos: Vec<ConflictoEscrituraDag>,
    pub sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ErrorPlanDag {
    pub mensaje: String,
    pub conflictos_escritura: Vec<ConflictoEscrituraDag>,
    pub nodos_en_ciclo: Vec<String>,
}

impl ErrorPlanDag {
    fn validacion(msg: impl Into<String>) -> Self {
        Self {
            mensaje: msg.into(),
            conflictos_escritura: Vec::new(),
            nodos_en_ciclo: Vec::new(),
        }
    }
}

pub fn planificar_dag_paralelo(
    tareas: &[TareaDagEntrada],
    permitir_auto_serializar_conflictos: bool,
) -> Result<ResultadoPlanDag, ErrorPlanDag> {
    if tareas.len() > MAX_TAREAS_DAG {
        return Err(ErrorPlanDag::validacion(format!(
            "numero de tareas ({}) excede el limite maximo de {}",
            tareas.len(),
            MAX_TAREAS_DAG
        )));
    }

    let n = tareas.len();
    if n == 0 {
        let sha256 = sha256_hex(b"esme-dag-v3.31.0|vacio");
        return Ok(ResultadoPlanDag {
            oleadas: Vec::new(),
            orden_topologico: Vec::new(),
            nodos: Vec::new(),
            ruta_critica: Vec::new(),
            duracion_critica_ms: 0.0,
            duracion_secuencial_ms: 0.0,
            factor_aceleracion: 1.0,
            conflictos_escritura: Vec::new(),
            conflictos_resueltos: Vec::new(),
            sha256,
        });
    }

    // 1. Validacion estricta de IDs, nombres, duraciones y rutas de escritura
    let mut indice_por_id: HashMap<&str, usize> = HashMap::with_capacity(n);
    let mut duraciones: Vec<f64> = Vec::with_capacity(n);
    let mut rutas_por_tarea: Vec<Vec<String>> = Vec::with_capacity(n);

    for (idx, t) in tareas.iter().enumerate() {
        if t.id.trim().is_empty()
            || t.id.len() > 128
            || t.id.bytes().any(|b| b < 0x20 || b == 0x7f)
        {
            return Err(ErrorPlanDag::validacion(
                "id de tarea vacio, demasiado largo o con caracteres de control",
            ));
        }
        if t.nombre.len() > 256 || t.nombre.bytes().any(|b| b < 0x20 || b == 0x7f) {
            return Err(ErrorPlanDag::validacion(format!(
                "nombre invalido en tarea '{}'",
                t.id
            )));
        }
        if indice_por_id.insert(t.id.as_str(), idx).is_some() {
            return Err(ErrorPlanDag::validacion(format!(
                "id de tarea duplicado: '{}'",
                t.id
            )));
        }
        if !t.duracion_estimada_ms.is_finite() || t.duracion_estimada_ms < 0.0 {
            return Err(ErrorPlanDag::validacion(format!(
                "duracionEstimadaMs invalida en tarea '{}'",
                t.id
            )));
        }
        duraciones.push(t.duracion_estimada_ms.min(MAX_DURACION_MS));

        if t.archivos_escritura.len() > MAX_ARCHIVOS_ESCRITURA_TAREA {
            return Err(ErrorPlanDag::validacion(format!(
                "tarea '{}' excede limite de {} archivosEscritura",
                t.id, MAX_ARCHIVOS_ESCRITURA_TAREA
            )));
        }
        let mut rutas_norm: Vec<String> = Vec::with_capacity(t.archivos_escritura.len());
        let mut vistas: HashSet<String> = HashSet::new();
        for raw_ruta in &t.archivos_escritura {
            let norm = normalizar_ruta_escritura(raw_ruta)
                .map_err(|e| ErrorPlanDag::validacion(format!("tarea '{}': {e}", t.id)))?;
            if vistas.insert(norm.clone()) {
                rutas_norm.push(norm);
            }
        }
        rutas_por_tarea.push(rutas_norm);
    }

    // 2. Construir grafo de dependencias (pred -> succ)
    let mut preds: Vec<Vec<usize>> = vec![Vec::new(); n];
    let mut succs: Vec<Vec<usize>> = vec![Vec::new(); n];
    let mut aristas_vistas: HashSet<(usize, usize)> = HashSet::new();

    for (idx, t) in tareas.iter().enumerate() {
        if t.dependencias.len() > MAX_TAREAS_DAG {
            return Err(ErrorPlanDag::validacion(format!(
                "tarea '{}' excede limite de dependencias",
                t.id
            )));
        }
        for dep_id in &t.dependencias {
            let Some(&dep_idx) = indice_por_id.get(dep_id.as_str()) else {
                return Err(ErrorPlanDag::validacion(format!(
                    "tarea '{}' depende de id inexistente '{}'",
                    t.id, dep_id
                )));
            };
            if dep_idx == idx {
                return Err(ErrorPlanDag {
                    mensaje: format!("auto-ciclo detectado en tarea '{}'", t.id),
                    conflictos_escritura: Vec::new(),
                    nodos_en_ciclo: vec![t.id.clone()],
                });
            }
            if aristas_vistas.insert((dep_idx, idx)) {
                preds[idx].push(dep_idx);
                succs[dep_idx].push(idx);
            }
        }
    }

    // 3. Ordenacion topologica inicial por oleadas (algoritmo Kahn iterativo)
    let (mut oleadas_idx, mut orden_idx) = calcular_oleadas_kahn(tareas, &preds, &succs)?;

    // 4. Deteccion de colisiones de escritura por oleada y auto-serializacion opcional
    let mut conflictos_resueltos: Vec<ConflictoEscrituraDag> = Vec::new();
    let conflictos_iniciales = detectar_conflictos_en_oleadas(tareas, &oleadas_idx, &rutas_por_tarea);

    if !conflictos_iniciales.is_empty() {
        if !permitir_auto_serializar_conflictos {
            return Err(ErrorPlanDag {
                mensaje: format!(
                    "conflicto de escritura detectado en oleada paralela ({} colision(es))",
                    conflictos_iniciales.len()
                ),
                conflictos_escritura: conflictos_iniciales,
                nodos_en_ciclo: Vec::new(),
            });
        }

        // Auto-serializar deterministamente agregando precedencia entre tareas colisionantes de la misma oleada
        for _paso in 0..=n {
            let mut cambio = false;
            for (num_oleada, ola) in oleadas_idx.iter().enumerate() {
                let mut aceptadas: Vec<usize> = Vec::with_capacity(ola.len());
                for &u in ola {
                    let mut colision: Option<(usize, String)> = None;
                    for &prev in &aceptadas {
                        if let Some(ruta_col) =
                            buscar_colision_entre_rutas(&rutas_por_tarea[prev], &rutas_por_tarea[u])
                        {
                            colision = Some((prev, ruta_col));
                            break;
                        }
                    }
                    if let Some((prev, ruta_col)) = colision {
                        if aristas_vistas.insert((prev, u)) {
                            preds[u].push(prev);
                            succs[prev].push(u);
                            conflictos_resueltos.push(ConflictoEscrituraDag {
                                oleada: num_oleada,
                                tarea_a: tareas[prev].id.clone(),
                                tarea_b: tareas[u].id.clone(),
                                ruta_conflicto: ruta_col,
                            });
                            cambio = true;
                        }
                    } else {
                        aceptadas.push(u);
                    }
                }
            }
            if !cambio {
                break;
            }
            let (nuevas_oleadas, nuevo_orden) = calcular_oleadas_kahn(tareas, &preds, &succs)?;
            oleadas_idx = nuevas_oleadas;
            orden_idx = nuevo_orden;
        }
    }

    let conflictos_finales = detectar_conflictos_en_oleadas(tareas, &oleadas_idx, &rutas_por_tarea);

    // 5. Calculo exacto de Ruta Critica (CPM): pase hacia adelante (ES/EF) y hacia atras (LS/LF/holgura)
    let mut oleada_de = vec![0usize; n];
    for (w, ola) in oleadas_idx.iter().enumerate() {
        for &u in ola {
            oleada_de[u] = w;
        }
    }

    let mut es = vec![0.0_f64; n];
    let mut ef = vec![0.0_f64; n];
    for &u in &orden_idx {
        let mut inicio = 0.0_f64;
        for &p in &preds[u] {
            if ef[p] > inicio {
                inicio = ef[p];
            }
        }
        es[u] = inicio;
        ef[u] = inicio + duraciones[u];
    }

    let duracion_critica_ms = ef.iter().copied().fold(0.0_f64, f64::max);
    let duracion_secuencial_ms: f64 = duraciones.iter().sum();
    let factor_aceleracion = if duracion_critica_ms > EPS_CPM {
        redondear_4(duracion_secuencial_ms / duracion_critica_ms)
    } else {
        1.0
    };

    let mut lf = vec![duracion_critica_ms; n];
    let mut ls = vec![0.0_f64; n];
    for &u in orden_idx.iter().rev() {
        let mut fin_tardio = duracion_critica_ms;
        if !succs[u].is_empty() {
            fin_tardio = f64::INFINITY;
            for &s in &succs[u] {
                if ls[s] < fin_tardio {
                    fin_tardio = ls[s];
                }
            }
        }
        lf[u] = fin_tardio;
        ls[u] = (fin_tardio - duraciones[u]).max(0.0);
    }

    let mut holgura = vec![0.0_f64; n];
    let mut es_critico = vec![false; n];
    for i in 0..n {
        let h = (ls[i] - es[i]).max(0.0);
        holgura[i] = if h <= EPS_CPM { 0.0 } else { redondear_2(h) };
        es_critico[i] = h <= EPS_CPM;
    }

    // Extraer cadena conexa de ruta critica determinista (de inicio ES==0 a fin EF==duracion_critica)
    let ruta_critica = extraer_cadena_critica(tareas, &orden_idx, &preds, &es, &ef, &es_critico, duracion_critica_ms);

    let oleadas: Vec<Vec<String>> = oleadas_idx
        .iter()
        .map(|ola| ola.iter().map(|&u| tareas[u].id.clone()).collect())
        .collect();
    let orden_topologico: Vec<String> = orden_idx.iter().map(|&u| tareas[u].id.clone()).collect();
    let nodos: Vec<NodoPlanDag> = orden_idx
        .iter()
        .map(|&u| NodoPlanDag {
            id: tareas[u].id.clone(),
            oleada: oleada_de[u],
            inicio_temprano_ms: redondear_2(es[u]),
            fin_temprano_ms: redondear_2(ef[u]),
            holgura_ms: holgura[u],
            en_ruta_critica: es_critico[u],
        })
        .collect();

    // 6. Sello SHA-256 determinista del plan DAG
    let mut firma = String::with_capacity(256 + n * 64);
    firma.push_str("esme-dag-v3.31.0\n");
    firma.push_str(&format!(
        "crit={:.2}|seq={:.2}|speedup={:.4}|oleadas={}\n",
        redondear_2(duracion_critica_ms),
        redondear_2(duracion_secuencial_ms),
        factor_aceleracion,
        oleadas.len(),
    ));
    for nodo in &nodos {
        firma.push_str(&format!(
            "{}|w={}|{:.2}-{:.2}|h={:.2}|c={}\n",
            nodo.id,
            nodo.oleada,
            nodo.inicio_temprano_ms,
            nodo.fin_temprano_ms,
            nodo.holgura_ms,
            u8::from(nodo.en_ruta_critica),
        ));
    }
    let sha256 = sha256_hex(firma.as_bytes());

    Ok(ResultadoPlanDag {
        oleadas,
        orden_topologico,
        nodos,
        ruta_critica,
        duracion_critica_ms: redondear_2(duracion_critica_ms),
        duracion_secuencial_ms: redondear_2(duracion_secuencial_ms),
        factor_aceleracion,
        conflictos_escritura: conflictos_finales,
        conflictos_resueltos,
        sha256,
    })
}

fn calcular_oleadas_kahn(
    tareas: &[TareaDagEntrada],
    preds: &[Vec<usize>],
    succs: &[Vec<usize>],
) -> Result<(Vec<Vec<usize>>, Vec<usize>), ErrorPlanDag> {
    let n = tareas.len();
    let mut grado_entrada: Vec<usize> = preds.iter().map(Vec::len).collect();
    let mut frontera: BTreeSet<(&str, usize)> = BTreeSet::new();

    for (idx, &deg) in grado_entrada.iter().enumerate() {
        if deg == 0 {
            frontera.insert((tareas[idx].id.as_str(), idx));
        }
    }

    let mut oleadas: Vec<Vec<usize>> = Vec::new();
    let mut orden: Vec<usize> = Vec::with_capacity(n);

    while !frontera.is_empty() {
        let mut ola_actual: Vec<usize> = Vec::with_capacity(frontera.len());
        let mut siguiente_frontera: BTreeSet<(&str, usize)> = BTreeSet::new();

        for (_, u) in frontera {
            ola_actual.push(u);
            orden.push(u);
            for &v in &succs[u] {
                grado_entrada[v] = grado_entrada[v].saturating_sub(1);
                if grado_entrada[v] == 0 {
                    siguiente_frontera.insert((tareas[v].id.as_str(), v));
                }
            }
        }
        oleadas.push(ola_actual);
        frontera = siguiente_frontera;
    }

    if orden.len() < n {
        let mut nodos_en_ciclo: Vec<String> = (0..n)
            .filter(|&i| grado_entrada[i] > 0)
            .map(|i| tareas[i].id.clone())
            .collect();
        nodos_en_ciclo.sort();
        return Err(ErrorPlanDag {
            mensaje: format!(
                "ciclo detectado en el DAG de tareas ({} nodo(s) bloqueados)",
                nodos_en_ciclo.len()
            ),
            conflictos_escritura: Vec::new(),
            nodos_en_ciclo,
        });
    }

    Ok((oleadas, orden))
}

fn detectar_conflictos_en_oleadas(
    tareas: &[TareaDagEntrada],
    oleadas: &[Vec<usize>],
    rutas_por_tarea: &[Vec<String>],
) -> Vec<ConflictoEscrituraDag> {
    let mut conflictos = Vec::new();
    for (num_oleada, ola) in oleadas.iter().enumerate() {
        for i in 0..ola.len() {
            for j in (i + 1)..ola.len() {
                let a = ola[i];
                let b = ola[j];
                if let Some(ruta_col) =
                    buscar_colision_entre_rutas(&rutas_por_tarea[a], &rutas_por_tarea[b])
                {
                    conflictos.push(ConflictoEscrituraDag {
                        oleada: num_oleada,
                        tarea_a: tareas[a].id.clone(),
                        tarea_b: tareas[b].id.clone(),
                        ruta_conflicto: ruta_col,
                    });
                }
            }
        }
    }
    conflictos.sort();
    conflictos
}

fn buscar_colision_entre_rutas(rutas_a: &[String], rutas_b: &[String]) -> Option<String> {
    for ra in rutas_a {
        for rb in rutas_b {
            if let Some(conflicto) = rutas_colisionan(ra, rb) {
                return Some(conflicto);
            }
        }
    }
    None
}

fn rutas_colisionan(a: &str, b: &str) -> Option<String> {
    if a == b {
        return Some(a.to_string());
    }
    if a == "." || b == "." {
        return Some(".".to_string());
    }
    if es_prefijo_directorio(a, b) {
        return Some(a.to_string());
    }
    if es_prefijo_directorio(b, a) {
        return Some(b.to_string());
    }
    None
}

fn es_prefijo_directorio(prefijo: &str, ruta: &str) -> bool {
    ruta.strip_prefix(prefijo)
        .is_some_and(|rest| rest.starts_with('/'))
}

fn normalizar_ruta_escritura(cruda: &str) -> Result<String, String> {
    if cruda.bytes().any(|b| b < 0x20 || b == 0x7f) {
        return Err("ruta de escritura contiene caracteres de control prohibidos".to_string());
    }
    let s = cruda.trim();
    if s.is_empty() {
        return Err("ruta de escritura vacia".to_string());
    }
    if s.len() > 512 {
        return Err("ruta de escritura excede 512 bytes".to_string());
    }
    if s.starts_with('/') || s.starts_with('\\') || s.starts_with('~') {
        return Err("ruta de escritura absoluta o '~' prohibida".to_string());
    }
    let bytes = s.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err("ruta de escritura con unidad Windows prohibida".to_string());
    }

    let mut segs: Vec<&str> = Vec::new();
    for seg in s.split(['/', '\\']) {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." {
            return Err("traversal '..' prohibido en archivosEscritura".to_string());
        }
        segs.push(seg);
    }
    if segs.is_empty() {
        Ok(".".to_string())
    } else {
        Ok(segs.join("/"))
    }
}

fn extraer_cadena_critica(
    tareas: &[TareaDagEntrada],
    orden_idx: &[usize],
    preds: &[Vec<usize>],
    es: &[f64],
    ef: &[f64],
    es_critico: &[bool],
    duracion_critica_ms: f64,
) -> Vec<String> {
    // Elegir el nodo terminal critico determinista (EF == duracion_critica) y reconstruir hacia atras
    let mut fin_opt: Option<usize> = None;
    for &u in orden_idx {
        if es_critico[u] && (ef[u] - duracion_critica_ms).abs() <= EPS_CPM {
            match fin_opt {
                None => fin_opt = Some(u),
                Some(cur) if tareas[u].id < tareas[cur].id => fin_opt = Some(u),
                _ => {}
            }
        }
    }

    let Some(mut actual) = fin_opt else {
        return Vec::new();
    };

    let mut cadena_rev = vec![tareas[actual].id.clone()];
    let mut paso_guardia = 0usize;
    while paso_guardia < tareas.len() {
        paso_guardia += 1;
        let mut mejor_pred: Option<usize> = None;
        for &p in &preds[actual] {
            if es_critico[p] && (ef[p] - es[actual]).abs() <= EPS_CPM {
                match mejor_pred {
                    None => mejor_pred = Some(p),
                    Some(cur) if tareas[p].id < tareas[cur].id => mejor_pred = Some(p),
                    _ => {}
                }
            }
        }
        match mejor_pred {
            Some(p) => {
                cadena_rev.push(tareas[p].id.clone());
                actual = p;
            }
            None => break,
        }
    }
    cadena_rev.reverse();
    cadena_rev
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

    fn tarea(
        id: &str,
        deps: &[&str],
        archivos: &[&str],
        dur_ms: f64,
    ) -> TareaDagEntrada {
        TareaDagEntrada {
            id: id.into(),
            nombre: format!("Tarea {id}"),
            dependencias: deps.iter().map(|s| (*s).to_string()).collect(),
            archivos_escritura: archivos.iter().map(|s| (*s).to_string()).collect(),
            duracion_estimada_ms: dur_ms,
            _casa: "determinista".into(),
        }
    }

    #[test]
    fn dag_tres_oleadas_cpm_y_aceleracion_exacta() {
        // Oleada 0: t1 (100ms), t2 (200ms)
        // Oleada 1: t3 depende t1 (50ms), t4 depende t2 (150ms)
        // Oleada 2: t5 depende t3, t4 (100ms)
        // Ruta critica: t2 (200) -> t4 (150) -> t5 (100) = 450 ms
        // Secuencial: 600 ms -> speedup = 600 / 450 = 1.3333
        let tareas = vec![
            tarea("t1", &[], &["src/a.ts"], 100.0),
            tarea("t2", &[], &["src/b.ts"], 200.0),
            tarea("t3", &["t1"], &["src/c.ts"], 50.0),
            tarea("t4", &["t2"], &["src/d.ts"], 150.0),
            tarea("t5", &["t3", "t4"], &["src/e.ts"], 100.0),
        ];

        let plan = planificar_dag_paralelo(&tareas, false).expect("DAG valido");
        assert_eq!(plan.oleadas.len(), 3);
        assert_eq!(plan.oleadas[0], vec!["t1", "t2"]);
        assert_eq!(plan.oleadas[1], vec!["t3", "t4"]);
        assert_eq!(plan.oleadas[2], vec!["t5"]);
        assert_eq!(plan.ruta_critica, vec!["t2", "t4", "t5"]);
        assert_eq!(plan.duracion_critica_ms, 450.0);
        assert_eq!(plan.duracion_secuencial_ms, 600.0);
        assert!((plan.factor_aceleracion - 1.3333).abs() < 0.001);

        let n_t1 = plan.nodos.iter().find(|n| n.id == "t1").unwrap();
        assert!(!n_t1.en_ruta_critica);
        assert_eq!(n_t1.holgura_ms, 200.0);

        let n_t2 = plan.nodos.iter().find(|n| n.id == "t2").unwrap();
        assert!(n_t2.en_ruta_critica);
        assert_eq!(n_t2.holgura_ms, 0.0);
        assert_eq!(plan.sha256.len(), 64);
    }

    #[test]
    fn dag_detecta_colision_exacta_y_prefijo_y_autoserializa() {
        // Colision por prefijo de directorio: `src/mod` vs `src/mod/sub.ts` (y no colisiona con `src/modulo.ts`)
        let tareas = vec![
            tarea("t1", &[], &["src/mod"], 100.0),
            tarea("t2", &[], &["src/mod/sub.ts"], 80.0),
            tarea("t3", &[], &["src/modulo.ts"], 90.0),
        ];

        // Fail-closed por defecto
        let err = planificar_dag_paralelo(&tareas, false).unwrap_err();
        assert_eq!(err.conflictos_escritura.len(), 1);
        assert_eq!(err.conflictos_escritura[0].tarea_a, "t1");
        assert_eq!(err.conflictos_escritura[0].tarea_b, "t2");
        assert_eq!(err.conflictos_escritura[0].ruta_conflicto, "src/mod");

        // Con auto-serializacion: t1 y t3 en oleada 0, t2 desplazado a oleada 1
        let plan = planificar_dag_paralelo(&tareas, true).expect("debe autoserializar");
        assert!(plan.conflictos_escritura.is_empty());
        assert_eq!(plan.conflictos_resueltos.len(), 1);
        assert_eq!(plan.oleadas.len(), 2);
        assert_eq!(plan.oleadas[0], vec!["t1", "t3"]);
        assert_eq!(plan.oleadas[1], vec!["t2"]);
        assert_eq!(plan.duracion_critica_ms, 180.0);
    }

    #[test]
    fn dag_rechaza_ciclos_dependencias_inexistentes_duplicados_y_limites() {
        // Ciclo a -> b -> a
        let ciclo = vec![
            tarea("a", &["b"], &[], 10.0),
            tarea("b", &["a"], &[], 10.0),
        ];
        let err_ciclo = planificar_dag_paralelo(&ciclo, false).unwrap_err();
        assert_eq!(err_ciclo.nodos_en_ciclo, vec!["a", "b"]);

        // Dependencia inexistente
        let dep_mal = vec![tarea("a", &["fantasma"], &[], 10.0)];
        assert!(planificar_dag_paralelo(&dep_mal, false).is_err());

        // ID duplicado / en blanco / control char
        let dup = vec![tarea("x", &[], &[], 10.0), tarea("x", &[], &[], 20.0)];
        assert!(planificar_dag_paralelo(&dup, false).is_err());
        assert!(planificar_dag_paralelo(&[tarea("   ", &[], &[], 10.0)], false).is_err());
        assert!(planificar_dag_paralelo(&[tarea("a\nb", &[], &[], 10.0)], false).is_err());

        // Traversal en archivosEscritura
        assert!(planificar_dag_paralelo(&[tarea("a", &[], &["../etc/passwd"], 10.0)], false).is_err());

        // Limite anti-DoS > 128 tareas
        let muchas: Vec<TareaDagEntrada> = (0..129)
            .map(|i| tarea(&format!("t{i}"), &[], &[], 10.0))
            .collect();
        assert!(planificar_dag_paralelo(&muchas, false).is_err());
    }

    #[test]
    fn dag_vacio_y_autociclo_y_duracion_invalida() {
        let vacio = planificar_dag_paralelo(&[], false).unwrap();
        assert!(vacio.oleadas.is_empty());
        assert_eq!(vacio.duracion_critica_ms, 0.0);
        assert_eq!(vacio.factor_aceleracion, 1.0);
        assert_eq!(vacio.sha256.len(), 64);

        let auto = vec![tarea("self", &["self"], &[], 10.0)];
        let err_auto = planificar_dag_paralelo(&auto, false).unwrap_err();
        assert_eq!(err_auto.nodos_en_ciclo, vec!["self"]);

        assert!(planificar_dag_paralelo(&[tarea("neg", &[], &[], -5.0)], false).is_err());
        assert!(planificar_dag_paralelo(&[tarea("nan", &[], &[], f64::NAN)], false).is_err());
    }

    #[test]
    fn dag_autoserializacion_en_cascada_con_tres_colisionantes() {
        let tareas = vec![
            tarea("a", &[], &["src/shared.ts"], 50.0),
            tarea("b", &[], &["src/shared.ts"], 60.0),
            tarea("c", &[], &["src/shared.ts"], 70.0),
            tarea("fin", &["a", "b", "c"], &["src/out.ts"], 20.0),
        ];
        let plan = planificar_dag_paralelo(&tareas, true).expect("cascada serializada");
        assert!(plan.conflictos_escritura.is_empty());
        assert!(plan.conflictos_resueltos.len() >= 2);
        assert_eq!(plan.oleadas.len(), 4);
        assert_eq!(plan.oleadas[0], vec!["a"]);
        assert_eq!(plan.oleadas[1], vec!["b"]);
        assert_eq!(plan.oleadas[2], vec!["c"]);
        assert_eq!(plan.oleadas[3], vec!["fin"]);
        assert_eq!(plan.duracion_critica_ms, 200.0);
        assert_eq!(plan.factor_aceleracion, 1.0);
    }

    #[test]
    fn dag_colision_misma_ruta_normalizada_y_raiz_punto() {
        let tareas = vec![
            tarea("t1", &[], &["./src//a.ts"], 40.0),
            tarea("t2", &[], &["src\\a.ts"], 40.0),
        ];
        let err = planificar_dag_paralelo(&tareas, false).unwrap_err();
        assert_eq!(err.conflictos_escritura.len(), 1);
        assert_eq!(err.conflictos_escritura[0].ruta_conflicto, "src/a.ts");

        let raiz = vec![
            tarea("r1", &[], &["."], 40.0),
            tarea("r2", &[], &["src/b.ts"], 40.0),
        ];
        assert!(planificar_dag_paralelo(&raiz, false).is_err());
    }

    #[test]
    fn dag_determinismo_exacto_de_orden_y_sha256() {
        let t_a = vec![
            tarea("z", &[], &["z.ts"], 100.0),
            tarea("a", &[], &["a.ts"], 100.0),
            tarea("m", &["a", "z"], &["m.ts"], 50.0),
        ];
        let t_b = vec![
            tarea("m", &["z", "a"], &["m.ts"], 50.0),
            tarea("a", &[], &["a.ts"], 100.0),
            tarea("z", &[], &["z.ts"], 100.0),
        ];
        let p1 = planificar_dag_paralelo(&t_a, false).unwrap();
        let p2 = planificar_dag_paralelo(&t_b, false).unwrap();
        assert_eq!(p1, p2);
        assert_eq!(p1.oleadas[0], vec!["a", "z"]);
    }
}
