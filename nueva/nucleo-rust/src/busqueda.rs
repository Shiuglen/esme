//! Motor de busqueda hibrida sub-milisegundo en Rust puro `std`:
//! BM25F + similitud coseno sobre trigramas/tokens en vector determinista de 256 dimensiones
//! + Reciprocal Rank Fusion (RRF, k = 60).

use std::collections::HashMap;

const BM25_K1: f64 = 1.5;
const BM25_B: f64 = 0.75;
const RRF_K: f64 = 60.0;
const VECTOR_DIMS: usize = 256;
pub const MAX_DOCUMENTOS: usize = 5_000;

#[derive(Debug, Clone)]
pub struct DocumentoBusqueda {
    pub id: String,
    pub texto: String,
    pub titulo: Option<String>,
    pub peso: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResultadoBusqueda {
    pub id: String,
    pub puntaje_rrf: f64,
    pub bm25: f64,
    pub coseno: f64,
}

pub fn buscar_hibrido(
    consulta: &str,
    documentos: &[DocumentoBusqueda],
    top_k: usize,
) -> Vec<ResultadoBusqueda> {
    if top_k == 0 || documentos.is_empty() {
        return Vec::new();
    }

    let query_tokens = tokenizar(consulta);
    if query_tokens.is_empty() {
        return Vec::new();
    }

    let query_vec = vector_hash_256(&query_tokens);
    let query_norm = norma_l2(&query_vec);

    // Terminos unicos de la consulta para BM25F
    let mut query_terms: Vec<&str> = Vec::new();
    let mut seen_query: HashMap<&str, ()> = HashMap::new();
    for tok in &query_tokens {
        if seen_query.insert(tok.as_str(), ()).is_none() {
            query_terms.push(tok.as_str());
        }
    }

    let n_docs = documentos.len();
    let mut doc_tfs: Vec<HashMap<String, f64>> = Vec::with_capacity(n_docs);
    let mut doc_lens: Vec<f64> = Vec::with_capacity(n_docs);
    let mut doc_cosenos: Vec<f64> = Vec::with_capacity(n_docs);
    let mut df: HashMap<String, usize> = HashMap::new();

    for doc in documentos {
        let texto_tokens = tokenizar(&doc.texto);
        let titulo_tokens = doc
            .titulo
            .as_deref()
            .map(tokenizar)
            .unwrap_or_default();

        // Frecuencia ponderada BM25F (campo titulo peso 2.0, campo texto peso 1.0)
        let mut tf_map: HashMap<String, f64> = HashMap::new();
        for tok in &texto_tokens {
            *tf_map.entry(tok.clone()).or_insert(0.0) += 1.0;
        }
        for tok in &titulo_tokens {
            *tf_map.entry(tok.clone()).or_insert(0.0) += 2.0;
        }

        for term in tf_map.keys() {
            *df.entry(term.clone()).or_insert(0) += 1;
        }

        let dl = (texto_tokens.len() as f64) + 2.0 * (titulo_tokens.len() as f64);
        doc_lens.push(dl);

        // Vector 256D sobre tokens y trigramas del documento
        let mut all_tokens = texto_tokens;
        all_tokens.extend(titulo_tokens);
        let doc_vec = vector_hash_256(&all_tokens);
        let cos = similitud_coseno(&query_vec, query_norm, &doc_vec);
        doc_cosenos.push(cos);
        doc_tfs.push(tf_map);
    }

    let total_len: f64 = doc_lens.iter().sum();
    let avgdl = if n_docs > 0 && total_len > 0.0 {
        total_len / (n_docs as f64)
    } else {
        1.0
    };

    // Calcular BM25F para cada documento
    let n_f = n_docs as f64;
    let mut doc_bm25: Vec<f64> = Vec::with_capacity(n_docs);
    for (idx, doc) in documentos.iter().enumerate() {
        let tf_map = &doc_tfs[idx];
        let dl = doc_lens[idx];
        let peso_doc = sanitizar_peso(doc.peso);
        let mut score = 0.0;

        for &q_term in &query_terms {
            if let Some(&tf) = tf_map.get(q_term) {
                let term_df = *df.get(q_term).unwrap_or(&0) as f64;
                // IDF positivo estable (Lucene/BM25+)
                let idf = (1.0 + (n_f - term_df + 0.5) / (term_df + 0.5)).ln().max(0.0);
                let denom = tf + BM25_K1 * (1.0 - BM25_B + BM25_B * (dl / avgdl));
                if denom > 0.0 {
                    score += idf * ((tf * (BM25_K1 + 1.0)) / denom);
                }
            }
        }
        doc_bm25.push(score * peso_doc);
    }

    // Ranking BM25F (solo documentos con puntaje > 0)
    let mut orden_bm25: Vec<usize> = (0..n_docs).filter(|&i| doc_bm25[i] > 0.0).collect();
    orden_bm25.sort_by(|&a, &b| {
        cmp_f64_desc(doc_bm25[a], doc_bm25[b])
            .then_with(|| cmp_f64_desc(sanitizar_peso(documentos[a].peso), sanitizar_peso(documentos[b].peso)))
            .then_with(|| documentos[a].id.cmp(&documentos[b].id))
    });

    // Ranking coseno 256D (solo documentos con similitud > 0)
    let mut orden_coseno: Vec<usize> = (0..n_docs).filter(|&i| doc_cosenos[i] > 0.0).collect();
    orden_coseno.sort_by(|&a, &b| {
        cmp_f64_desc(doc_cosenos[a], doc_cosenos[b])
            .then_with(|| cmp_f64_desc(sanitizar_peso(documentos[a].peso), sanitizar_peso(documentos[b].peso)))
            .then_with(|| documentos[a].id.cmp(&documentos[b].id))
    });

    // Fusion Reciprocal Rank Fusion (RRF k=60)
    let mut rrf_scores = vec![0.0_f64; n_docs];
    for (pos, &doc_idx) in orden_bm25.iter().enumerate() {
        let rank = (pos + 1) as f64;
        rrf_scores[doc_idx] += 1.0 / (RRF_K + rank);
    }
    for (pos, &doc_idx) in orden_coseno.iter().enumerate() {
        let rank = (pos + 1) as f64;
        rrf_scores[doc_idx] += 1.0 / (RRF_K + rank);
    }

    let mut resultados: Vec<ResultadoBusqueda> = (0..n_docs)
        .filter(|&i| rrf_scores[i] > 0.0)
        .map(|i| ResultadoBusqueda {
            id: documentos[i].id.clone(),
            puntaje_rrf: rrf_scores[i],
            bm25: doc_bm25[i],
            coseno: doc_cosenos[i],
        })
        .collect();

    resultados.sort_by(|a, b| {
        cmp_f64_desc(a.puntaje_rrf, b.puntaje_rrf)
            .then_with(|| cmp_f64_desc(a.bm25, b.bm25))
            .then_with(|| cmp_f64_desc(a.coseno, b.coseno))
            .then_with(|| a.id.cmp(&b.id))
    });
    resultados.truncate(top_k);
    resultados
}

fn sanitizar_peso(peso: f64) -> f64 {
    if !peso.is_finite() {
        1.0
    } else {
        peso.clamp(0.0, 100.0)
    }
}

fn cmp_f64_desc(a: f64, b: f64) -> std::cmp::Ordering {
    b.total_cmp(&a)
}

fn plegar_diacritico(ch: char) -> char {
    match ch {
        'á' | 'à' | 'ä' | 'â' | 'ã' | 'å' => 'a',
        'é' | 'è' | 'ë' | 'ê' => 'e',
        'í' | 'ì' | 'ï' | 'î' => 'i',
        'ó' | 'ò' | 'ö' | 'ô' | 'õ' => 'o',
        'ú' | 'ù' | 'ü' | 'û' => 'u',
        'ñ' => 'n',
        'ç' => 'c',
        'ý' | 'ÿ' => 'y',
        other => other,
    }
}

fn tokenizar(texto: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut actual = String::new();
    for raw in texto.chars() {
        for lower in raw.to_lowercase() {
            let folded = plegar_diacritico(lower);
            if folded.is_alphanumeric() {
                actual.push(folded);
            } else if !actual.is_empty() {
                tokens.push(std::mem::take(&mut actual));
            }
        }
    }
    if !actual.is_empty() {
        tokens.push(actual);
    }
    tokens
}

fn fnv1a_64(seed: u64, bytes: &[u8]) -> u64 {
    let mut hash = seed;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

fn vector_hash_256(tokens: &[String]) -> [f64; VECTOR_DIMS] {
    const SEED_TOK: u64 = 0xcbf29ce484222325;
    const SEED_TRI: u64 = 0x84222325cbf29ce4;

    let mut vec = [0.0_f64; VECTOR_DIMS];
    let mut tri_buf = String::with_capacity(12);

    for tok in tokens {
        // Proyeccion firmada de token completo (peso 2.0)
        let h_tok = fnv1a_64(SEED_TOK, tok.as_bytes());
        let bucket = (h_tok as usize) & (VECTOR_DIMS - 1);
        let sign = if ((h_tok >> 8) & 1) == 0 { 1.0 } else { -1.0 };
        vec[bucket] += sign * 2.0;

        // Trigramas de caracteres con fronteras de palabra (peso 1.0)
        let mut chars: Vec<char> = Vec::with_capacity(tok.chars().count() + 2);
        chars.push(' ');
        chars.extend(tok.chars());
        chars.push(' ');

        if chars.len() >= 3 {
            for win in chars.windows(3) {
                tri_buf.clear();
                tri_buf.push(win[0]);
                tri_buf.push(win[1]);
                tri_buf.push(win[2]);
                let h_tri = fnv1a_64(SEED_TRI, tri_buf.as_bytes());
                let tri_bucket = (h_tri as usize) & (VECTOR_DIMS - 1);
                let tri_sign = if ((h_tri >> 8) & 1) == 0 { 1.0 } else { -1.0 };
                vec[tri_bucket] += tri_sign;
            }
        }
    }
    vec
}

fn norma_l2(v: &[f64; VECTOR_DIMS]) -> f64 {
    v.iter().map(|x| x * x).sum::<f64>().sqrt()
}

fn similitud_coseno(q: &[f64; VECTOR_DIMS], q_norm: f64, d: &[f64; VECTOR_DIMS]) -> f64 {
    if q_norm <= 0.0 {
        return 0.0;
    }
    let d_norm = norma_l2(d);
    if d_norm <= 0.0 {
        return 0.0;
    }
    let dot: f64 = q.iter().zip(d.iter()).map(|(a, b)| a * b).sum();
    (dot / (q_norm * d_norm)).clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn doc(id: &str, texto: &str, peso: f64) -> DocumentoBusqueda {
        DocumentoBusqueda {
            id: id.to_string(),
            texto: texto.to_string(),
            titulo: None,
            peso,
        }
    }

    #[test]
    fn busqueda_rrf_prioriza_coincidencia_hibrida_exacta() {
        let docs = vec![
            doc("d1", "motor rust busqueda hibrida bm25 rrf rapido", 1.0),
            doc("d2", "receta de cocina mediterranea con aceite de oliva", 1.0),
            doc("d3", "busqueda hibrida con trigramas y hashing determinista", 1.0),
        ];
        let res = buscar_hibrido("busqueda hibrida rust bm25", &docs, 3);
        assert!(!res.is_empty());
        assert_eq!(res[0].id, "d1");
        assert!(res[0].bm25 > res[1].bm25);
        assert!(res[0].coseno > 0.4);
        // RRF rank 1 en ambos = 2 / 61
        let expected_top_rrf = 2.0 / 61.0;
        assert!((res[0].puntaje_rrf - expected_top_rrf).abs() < 1e-9);
    }

    #[test]
    fn busqueda_trigramas_captura_variantes_morfologicas_y_acentos() {
        let docs = vec![
            doc("d_morph", "evolucionando algoritmos de optimizacion multiobjetivo", 1.0),
            doc("d_irrel", "catalogo de sillas y mesas de madera", 1.0),
        ];
        // "evolucion" no coincide exactamente por token con "evolucionando", pero si por trigramas
        let res = buscar_hibrido("evolución optimización", &docs, 2);
        assert!(!res.is_empty());
        assert_eq!(res[0].id, "d_morph");
        assert!(res[0].coseno > 0.25);
    }

    #[test]
    fn busqueda_respeta_peso_y_determinismo() {
        let docs = vec![
            doc("bajo", "grafo cognitivo fruchterman reingold", 0.5),
            doc("alto", "grafo cognitivo fruchterman reingold", 2.5),
        ];
        let r1 = buscar_hibrido("grafo cognitivo", &docs, 2);
        let r2 = buscar_hibrido("grafo cognitivo", &docs, 2);
        assert_eq!(r1, r2);
        assert_eq!(r1[0].id, "alto");
        assert!(r1[0].bm25 > r1[1].bm25 * 4.0);
    }

    #[test]
    fn busqueda_consulta_vacia_o_topk_cero() {
        let docs = vec![doc("d1", "texto de prueba", 1.0)];
        assert!(buscar_hibrido("   ", &docs, 5).is_empty());
        assert!(buscar_hibrido("prueba", &docs, 0).is_empty());
        assert!(buscar_hibrido("prueba", &[], 5).is_empty());
    }
}
