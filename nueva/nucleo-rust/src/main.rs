#![forbid(unsafe_code)]

//! Motor nativo `esme-nucleo-rs` (v3.28.0) en Rust puro `std` (0 crates externos, 0 `unsafe`).
//! Soporta modo 1-solicitud (stdin -> stdout) y modo `--servidor` NDJSON persistente linea por linea.
//! Limites anti-DoS: linea maxima 2 MiB, profundidad JSON <= 32, nunca hace panic ante entrada malformada.

mod busqueda;
mod grafo;
mod json;
mod mcts;
mod seguridad;
mod sha256;

use std::io::{self, BufRead, BufReader, BufWriter, Read, Write};
use std::time::Instant;

use busqueda::{buscar_hibrido, DocumentoBusqueda, MAX_DOCUMENTOS};
use grafo::{
    calcular_layout_fruchterman_reingold, AristaGrafo, NodoGrafo, MAX_ARISTAS_GRAFO,
    MAX_NODOS_GRAFO,
};
use json::{JsonValue, MAX_JSON_BYTES};
use mcts::{evaluar_mcts_pareto, NodoMcts, MAX_NODOS_MCTS};
use seguridad::auditar_codigo;
use sha256::sha256_hex;

const MOTOR_NOMBRE: &str = "esme-nucleo-rs";
const MOTOR_VERSION: &str = "3.28.0";

fn main() {
    let modo_servidor = std::env::args().any(|arg| arg == "--servidor");
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = BufWriter::new(stdout.lock());

    if modo_servidor {
        let mut reader = BufReader::new(stdin.lock());
        let _ = ejecutar_servidor_ndjson(&mut reader, &mut out);
    } else {
        let mut reader = stdin.lock();
        let _ = ejecutar_una_solicitud(&mut reader, &mut out);
    }
}

enum LineaAcotada {
    Linea(Vec<u8>),
    ExcedeLimite,
    Fin,
}

fn leer_linea_acotada<R: BufRead>(
    reader: &mut R,
    limite: usize,
) -> io::Result<LineaAcotada> {
    let mut buf_linea = Vec::new();
    let mut excedido = false;

    loop {
        let disponible = reader.fill_buf()?;
        if disponible.is_empty() {
            if excedido {
                return Ok(LineaAcotada::ExcedeLimite);
            }
            if buf_linea.is_empty() {
                return Ok(LineaAcotada::Fin);
            }
            return Ok(LineaAcotada::Linea(buf_linea));
        }

        if let Some(nl_pos) = disponible.iter().position(|&b| b == b'\n') {
            if !excedido {
                if buf_linea.len() + nl_pos <= limite {
                    buf_linea.extend_from_slice(&disponible[..nl_pos]);
                } else {
                    buf_linea.clear();
                    excedido = true;
                }
            }
            reader.consume(nl_pos + 1);
            if excedido {
                return Ok(LineaAcotada::ExcedeLimite);
            }
            return Ok(LineaAcotada::Linea(buf_linea));
        } else {
            let chunk_len = disponible.len();
            if !excedido {
                if buf_linea.len() + chunk_len <= limite {
                    buf_linea.extend_from_slice(disponible);
                } else {
                    buf_linea.clear();
                    excedido = true;
                }
            }
            reader.consume(chunk_len);
        }
    }
}

fn ejecutar_servidor_ndjson<R: BufRead, W: Write>(
    reader: &mut R,
    out: &mut W,
) -> io::Result<()> {
    loop {
        match leer_linea_acotada(reader, MAX_JSON_BYTES)? {
            LineaAcotada::Fin => break,
            LineaAcotada::ExcedeLimite => {
                let resp = respuesta_error("linea excede el limite maximo de 2 MiB");
                writeln!(out, "{resp}")?;
                out.flush()?;
            }
            LineaAcotada::Linea(bytes) => {
                let respuesta = match std::str::from_utf8(&bytes) {
                    Ok(texto) => {
                        let recortado = texto.trim();
                        if recortado.is_empty() {
                            continue;
                        }
                        procesar_solicitud_json(recortado)
                    }
                    Err(_) => respuesta_error("entrada no es UTF-8 valido"),
                };
                writeln!(out, "{respuesta}")?;
                out.flush()?;
            }
        }
    }
    Ok(())
}

fn ejecutar_una_solicitud<R: Read, W: Write>(reader: &mut R, out: &mut W) -> io::Result<()> {
    let mut raw = Vec::new();
    let mut limited = reader.take((MAX_JSON_BYTES + 1) as u64);
    limited.read_to_end(&mut raw)?;

    let respuesta = if raw.len() > MAX_JSON_BYTES {
        respuesta_error("entrada excede el limite maximo de 2 MiB")
    } else {
        match std::str::from_utf8(&raw) {
            Ok(texto) => {
                let recortado = texto.trim();
                if recortado.is_empty() {
                    respuesta_error("entrada vacia")
                } else {
                    procesar_solicitud_json(recortado)
                }
            }
            Err(_) => respuesta_error("entrada no es UTF-8 valido"),
        }
    };

    writeln!(out, "{respuesta}")?;
    out.flush()
}

pub fn procesar_solicitud_json(entrada: &str) -> String {
    let inicio = Instant::now();
    let valor = match json::parse(entrada) {
        Ok(v) => v,
        Err(e) => return respuesta_error(&format!("JSON invalido: {e}")),
    };

    if valor.as_object().is_none() {
        return respuesta_error("la solicitud debe ser un objeto JSON");
    }

    let cmd = match valor.get("cmd").and_then(JsonValue::as_str) {
        Some(c) if !c.is_empty() => c,
        _ => return respuesta_error("campo requerido 'cmd' ausente o invalido"),
    };

    let payload_vacio = JsonValue::Object(Vec::new());
    let payload = valor.get("payload").unwrap_or(&payload_vacio);

    match cmd {
        "ping" => cmd_ping(inicio),
        "sha256" => cmd_sha256(payload, inicio),
        "buscar_hibrido" => cmd_buscar_hibrido(payload, inicio),
        "mcts_evolucionar" => cmd_mcts_evolucionar(payload, inicio),
        "grafo_fuerzas" => cmd_grafo_fuerzas(payload, inicio),
        "auditar_codigo" => cmd_auditar_codigo(payload, inicio),
        otro => respuesta_error(&format!("comando desconocido: {otro}")),
    }
}

fn latencia_us(inicio: Instant) -> u64 {
    u64::try_from(inicio.elapsed().as_micros()).unwrap_or(u64::MAX)
}

fn respuesta_error(msg: &str) -> String {
    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(false)),
        ("error".into(), JsonValue::String(msg.to_string())),
    ])
    .to_json_string()
}

fn cmd_ping(inicio: Instant) -> String {
    let prueba = sha256_hex(b"abc");
    let capacidades = JsonValue::Array(vec![
        JsonValue::String("sha256".into()),
        JsonValue::String("buscar_hibrido".into()),
        JsonValue::String("mcts_evolucionar".into()),
        JsonValue::String("grafo_fuerzas".into()),
        JsonValue::String("auditar_codigo".into()),
    ]);
    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(true)),
        ("motor".into(), JsonValue::String(MOTOR_NOMBRE.into())),
        ("version".into(), JsonValue::String(MOTOR_VERSION.into())),
        ("capacidades".into(), capacidades),
        ("sha256Prueba".into(), JsonValue::String(prueba)),
        ("latenciaUs".into(), JsonValue::Uint(latencia_us(inicio))),
    ])
    .to_json_string()
}

fn cmd_sha256(payload: &JsonValue, inicio: Instant) -> String {
    let texto = match payload.get("texto").and_then(JsonValue::as_str) {
        Some(t) => t,
        None => return respuesta_error("payload.texto requerido (string)"),
    };
    let hash = sha256_hex(texto.as_bytes());
    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(true)),
        ("sha256".into(), JsonValue::String(hash)),
        ("latenciaUs".into(), JsonValue::Uint(latencia_us(inicio))),
    ])
    .to_json_string()
}

fn cmd_buscar_hibrido(payload: &JsonValue, inicio: Instant) -> String {
    let consulta = match payload.get("consulta").and_then(JsonValue::as_str) {
        Some(c) => c,
        None => return respuesta_error("payload.consulta requerido (string)"),
    };
    let docs_json = match payload.get("documentos").and_then(JsonValue::as_array) {
        Some(arr) => arr,
        None => return respuesta_error("payload.documentos requerido (array)"),
    };
    if docs_json.len() > MAX_DOCUMENTOS {
        return respuesta_error(&format!(
            "payload.documentos excede limite maximo de {MAX_DOCUMENTOS}"
        ));
    }

    let top_k = payload
        .get("topK")
        .and_then(JsonValue::as_usize)
        .unwrap_or(10)
        .min(MAX_DOCUMENTOS);

    let mut docs = Vec::with_capacity(docs_json.len());
    for item in docs_json {
        let id = match item.get("id").and_then(JsonValue::as_str) {
            Some(s) if !s.is_empty() => s.to_string(),
            _ => continue,
        };
        let texto = match item.get("texto").and_then(JsonValue::as_str) {
            Some(s) => s.to_string(),
            None => continue,
        };
        let titulo = item
            .get("titulo")
            .and_then(JsonValue::as_str)
            .map(ToString::to_string);
        let peso = item.get("peso").and_then(JsonValue::as_f64).unwrap_or(1.0);
        docs.push(DocumentoBusqueda {
            id,
            texto,
            titulo,
            peso,
        });
    }

    let resultados = buscar_hibrido(consulta, &docs, top_k);
    let arr = resultados
        .into_iter()
        .map(|r| {
            JsonValue::Object(vec![
                ("id".into(), JsonValue::String(r.id)),
                ("puntajeRrf".into(), JsonValue::Float(r.puntaje_rrf)),
                ("bm25".into(), JsonValue::Float(r.bm25)),
                ("coseno".into(), JsonValue::Float(r.coseno)),
            ])
        })
        .collect();

    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(true)),
        ("resultados".into(), JsonValue::Array(arr)),
        ("latenciaUs".into(), JsonValue::Uint(latencia_us(inicio))),
    ])
    .to_json_string()
}

fn cmd_mcts_evolucionar(payload: &JsonValue, inicio: Instant) -> String {
    let nodos_json = match payload.get("nodos").and_then(JsonValue::as_array) {
        Some(arr) => arr,
        None => return respuesta_error("payload.nodos requerido (array)"),
    };
    if nodos_json.len() > MAX_NODOS_MCTS {
        return respuesta_error(&format!(
            "payload.nodos excede limite maximo de {MAX_NODOS_MCTS}"
        ));
    }

    let constante_exploracion = payload
        .get("constanteExploracion")
        .and_then(JsonValue::as_f64)
        .unwrap_or(std::f64::consts::SQRT_2);
    let top_k = payload
        .get("topK")
        .and_then(JsonValue::as_usize)
        .unwrap_or(3);

    let mut nodos = Vec::with_capacity(nodos_json.len());
    for item in nodos_json {
        let id = match item.get("id").and_then(JsonValue::as_str) {
            Some(s) if !s.is_empty() => s.to_string(),
            _ => continue,
        };
        let padre_id = item
            .get("padreId")
            .and_then(JsonValue::as_str)
            .map(ToString::to_string);
        let generacion = item
            .get("generacion")
            .and_then(JsonValue::as_u64)
            .unwrap_or(0);
        let visitas = item.get("visitas").and_then(JsonValue::as_u64).unwrap_or(0);
        let recompensa = item
            .get("recompensa")
            .and_then(JsonValue::as_f64)
            .unwrap_or(0.0);
        let robustez = item
            .get("robustez")
            .and_then(JsonValue::as_f64)
            .unwrap_or(0.0);
        let latencia_ms = item
            .get("latenciaMs")
            .and_then(JsonValue::as_f64)
            .unwrap_or(0.0);
        let coste_usd = item
            .get("costeUsd")
            .and_then(JsonValue::as_f64)
            .unwrap_or(0.0);

        nodos.push(NodoMcts {
            id,
            _padre_id: padre_id,
            _generacion: generacion,
            visitas,
            recompensa,
            robustez,
            latencia_ms,
            coste_usd,
        });
    }

    let res = evaluar_mcts_pareto(&nodos, constante_exploracion, top_k);

    let frontera_json: Vec<JsonValue> = res
        .frontera_pareto
        .into_iter()
        .map(JsonValue::String)
        .collect();
    let ranking_json: Vec<JsonValue> = res
        .ranking
        .into_iter()
        .map(|entry| {
            JsonValue::Object(vec![
                ("id".into(), JsonValue::String(entry.id)),
                ("ucb1".into(), JsonValue::Float(entry.ucb1)),
                ("fitnessPareto".into(), JsonValue::Float(entry.fitness_pareto)),
                ("dominado".into(), JsonValue::Bool(entry.dominado)),
                (
                    "seleccionarParaMutar".into(),
                    JsonValue::Bool(entry.seleccionar_para_mutar),
                ),
            ])
        })
        .collect();

    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(true)),
        ("fronteraPareto".into(), JsonValue::Array(frontera_json)),
        ("ranking".into(), JsonValue::Array(ranking_json)),
        ("mejorId".into(), JsonValue::String(res.mejor_id)),
        ("latenciaUs".into(), JsonValue::Uint(latencia_us(inicio))),
    ])
    .to_json_string()
}

fn extraer_semilla(val: Option<&JsonValue>) -> u64 {
    match val {
        Some(JsonValue::Uint(u)) => *u,
        Some(JsonValue::Int(i)) => *i as u64,
        Some(JsonValue::Float(f)) if f.is_finite() => (*f as i64) as u64,
        Some(JsonValue::String(s)) => {
            let mut h: u64 = 0xcbf29ce484222325;
            for &b in s.as_bytes() {
                h ^= b as u64;
                h = h.wrapping_mul(0x100000001b3);
            }
            h
        }
        _ => 42,
    }
}

fn cmd_grafo_fuerzas(payload: &JsonValue, inicio: Instant) -> String {
    let nodos_json = match payload.get("nodos").and_then(JsonValue::as_array) {
        Some(arr) => arr,
        None => return respuesta_error("payload.nodos requerido (array)"),
    };
    let aristas_json = payload
        .get("aristas")
        .and_then(JsonValue::as_array)
        .unwrap_or(&[]);

    if nodos_json.len() > MAX_NODOS_GRAFO {
        return respuesta_error("payload.nodos excede el maximo permitido de 400 nodos");
    }
    if aristas_json.len() > MAX_ARISTAS_GRAFO {
        return respuesta_error("payload.aristas excede el maximo permitido de 8000 aristas");
    }

    let ancho = payload.get("ancho").and_then(JsonValue::as_f64).unwrap_or(800.0);
    let alto = payload.get("alto").and_then(JsonValue::as_f64).unwrap_or(600.0);
    let iteraciones = payload
        .get("iteraciones")
        .and_then(JsonValue::as_usize)
        .unwrap_or(120);
    let semilla = extraer_semilla(payload.get("semilla"));

    let mut nodos = Vec::with_capacity(nodos_json.len());
    for item in nodos_json {
        let id = match item.get("id").and_then(JsonValue::as_str) {
            Some(s) if !s.is_empty() => s.to_string(),
            _ => continue,
        };
        let peso = item.get("peso").and_then(JsonValue::as_f64).unwrap_or(1.0);
        let grupo = item
            .get("grupo")
            .and_then(JsonValue::as_str)
            .unwrap_or("general")
            .to_string();
        nodos.push(NodoGrafo { id, peso, grupo });
    }

    let mut aristas = Vec::with_capacity(aristas_json.len());
    for item in aristas_json {
        let origen = match item.get("origen").and_then(JsonValue::as_str) {
            Some(s) if !s.is_empty() => s.to_string(),
            _ => continue,
        };
        let destino = match item.get("destino").and_then(JsonValue::as_str) {
            Some(s) if !s.is_empty() => s.to_string(),
            _ => continue,
        };
        let peso = item.get("peso").and_then(JsonValue::as_f64).unwrap_or(1.0);
        aristas.push(AristaGrafo {
            origen,
            destino,
            peso,
        });
    }

    let res = match calcular_layout_fruchterman_reingold(
        &nodos,
        &aristas,
        ancho,
        alto,
        iteraciones,
        semilla,
    ) {
        Ok(r) => r,
        Err(msg) => return respuesta_error(&msg),
    };

    let posiciones_json: Vec<JsonValue> = res
        .posiciones
        .into_iter()
        .map(|p| {
            JsonValue::Object(vec![
                ("id".into(), JsonValue::String(p.id)),
                ("x".into(), JsonValue::Float(p.x)),
                ("y".into(), JsonValue::Float(p.y)),
            ])
        })
        .collect();

    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(true)),
        ("posiciones".into(), JsonValue::Array(posiciones_json)),
        ("energiaFinal".into(), JsonValue::Float(res.energia_final)),
        ("latenciaUs".into(), JsonValue::Uint(latencia_us(inicio))),
    ])
    .to_json_string()
}

fn cmd_auditar_codigo(payload: &JsonValue, inicio: Instant) -> String {
    let codigo = match payload.get("codigo").and_then(JsonValue::as_str) {
        Some(c) => c,
        None => return respuesta_error("payload.codigo requerido (string)"),
    };
    let lenguaje = payload
        .get("lenguaje")
        .and_then(JsonValue::as_str)
        .unwrap_or("desconocido");

    let res = auditar_codigo(codigo, lenguaje);

    let hallazgos_json: Vec<JsonValue> = res
        .hallazgos
        .into_iter()
        .map(|h| {
            JsonValue::Object(vec![
                ("severidad".into(), JsonValue::String(h.severidad.into())),
                ("regla".into(), JsonValue::String(h.regla.into())),
                ("detalle".into(), JsonValue::String(h.detalle)),
            ])
        })
        .collect();

    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(true)),
        ("seguro".into(), JsonValue::Bool(res.seguro)),
        ("hallazgos".into(), JsonValue::Array(hallazgos_json)),
        ("entropiaMaxima".into(), JsonValue::Float(res.entropia_maxima)),
        ("sha256".into(), JsonValue::String(res.sha256)),
        ("latenciaUs".into(), JsonValue::Uint(latencia_us(inicio))),
    ])
    .to_json_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn protocolo_ping_y_sha256_contrato_exacto() {
        let resp_ping = procesar_solicitud_json(r#"{"cmd":"ping","payload":{}}"#);
        let v = json::parse(&resp_ping).expect("ping JSON valido");
        assert_eq!(v.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(v.get("motor").and_then(JsonValue::as_str), Some("esme-nucleo-rs"));
        assert_eq!(v.get("version").and_then(JsonValue::as_str), Some("3.28.0"));
        assert_eq!(
            v.get("sha256Prueba").and_then(JsonValue::as_str),
            Some("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
        );
        assert_eq!(v.get("capacidades").and_then(JsonValue::as_array).map(|a| a.len()), Some(5));
        assert!(v.get("latenciaUs").and_then(JsonValue::as_u64).is_some());

        let resp_sha = procesar_solicitud_json(r#"{"cmd":"sha256","payload":{"texto":"abc"}}"#);
        let vs = json::parse(&resp_sha).expect("sha256 JSON valido");
        assert_eq!(vs.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(
            vs.get("sha256").and_then(JsonValue::as_str),
            Some("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
        );
    }

    #[test]
    fn protocolo_todos_los_comandos_e2e() {
        // buscar_hibrido
        let r_busq = procesar_solicitud_json(
            r#"{"cmd":"buscar_hibrido","payload":{"consulta":"pareto mcts","documentos":[{"id":"a","texto":"evolucion mcts frontera pareto","peso":1.5},{"id":"b","texto":"clima soleado","peso":1.0}],"topK":2}}"#,
        );
        let vb = json::parse(&r_busq).unwrap();
        assert_eq!(vb.get("ok"), Some(&JsonValue::Bool(true)));
        let res_arr = vb.get("resultados").and_then(JsonValue::as_array).unwrap();
        assert_eq!(res_arr[0].get("id").and_then(JsonValue::as_str), Some("a"));

        // mcts_evolucionar
        let r_mcts = procesar_solicitud_json(
            r#"{"cmd":"mcts_evolucionar","payload":{"nodos":[{"id":"n1","padreId":null,"generacion":0,"visitas":4,"recompensa":0.9,"robustez":0.9,"latenciaMs":10,"costeUsd":0.001},{"id":"n2","padreId":"n1","generacion":1,"visitas":2,"recompensa":0.4,"robustez":0.5,"latenciaMs":50,"costeUsd":0.01}],"constanteExploracion":1.414,"topK":1}}"#,
        );
        let vm = json::parse(&r_mcts).unwrap();
        assert_eq!(vm.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(vm.get("mejorId").and_then(JsonValue::as_str), Some("n1"));

        // grafo_fuerzas
        let r_grafo = procesar_solicitud_json(
            r#"{"cmd":"grafo_fuerzas","payload":{"nodos":[{"id":"g1","peso":1.0,"grupo":"a"},{"id":"g2","peso":1.2,"grupo":"b"}],"aristas":[{"origen":"g1","destino":"g2","peso":1.0}],"ancho":600,"alto":400,"iteraciones":40,"semilla":123}}"#,
        );
        let vg = json::parse(&r_grafo).unwrap();
        assert_eq!(vg.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(vg.get("posiciones").and_then(JsonValue::as_array).map(|a| a.len()), Some(2));

        // auditar_codigo
        let r_aud = procesar_solicitud_json(
            r#"{"cmd":"auditar_codigo","payload":{"codigo":"eval(input())","lenguaje":"python"}}"#,
        );
        let va = json::parse(&r_aud).unwrap();
        assert_eq!(va.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(va.get("seguro"), Some(&JsonValue::Bool(false)));
    }

    #[test]
    fn protocolo_servidor_ndjson_y_antidos_sin_panic() {
        let oversized = "x".repeat(MAX_JSON_BYTES + 128);
        let input = format!(
            "{{\"cmd\":\"ping\"}}\n\
             {{malformado\n\
             {oversized}\n\
             {{\"cmd\":\"desconocido\"}}\n\
             {{\"cmd\":\"sha256\",\"payload\":{{\"texto\":\"\"}}}}\n"
        );
        let mut cursor = Cursor::new(input.as_bytes());
        let mut salida = Vec::new();
        ejecutar_servidor_ndjson(&mut cursor, &mut salida).expect("servidor no debe fallar");

        let texto_salida = String::from_utf8(salida).unwrap();
        let lineas: Vec<&str> = texto_salida.lines().collect();
        assert_eq!(lineas.len(), 5);

        let l0 = json::parse(lineas[0]).unwrap();
        assert_eq!(l0.get("ok"), Some(&JsonValue::Bool(true)));

        let l1 = json::parse(lineas[1]).unwrap();
        assert_eq!(l1.get("ok"), Some(&JsonValue::Bool(false)));

        let l2 = json::parse(lineas[2]).unwrap();
        assert_eq!(l2.get("ok"), Some(&JsonValue::Bool(false)));
        assert!(l2.get("error").and_then(JsonValue::as_str).unwrap().contains("2 MiB"));

        let l3 = json::parse(lineas[3]).unwrap();
        assert_eq!(l3.get("ok"), Some(&JsonValue::Bool(false)));

        let l4 = json::parse(lineas[4]).unwrap();
        assert_eq!(l4.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(
            l4.get("sha256").and_then(JsonValue::as_str),
            Some("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
        );
    }

    #[test]
    fn protocolo_una_solicitud_rechaza_entrada_mayor_2mib_y_profundidad_33() {
        let gigante = vec![b'a'; MAX_JSON_BYTES + 16];
        let mut out = Vec::new();
        ejecutar_una_solicitud(&mut Cursor::new(gigante), &mut out).unwrap();
        let v = json::parse(std::str::from_utf8(&out).unwrap().trim()).unwrap();
        assert_eq!(v.get("ok"), Some(&JsonValue::Bool(false)));

        let profundo = format!("{{\"cmd\":\"ping\",\"payload\":{}{}}}", "[".repeat(33), "]".repeat(33));
        let r = procesar_solicitud_json(&profundo);
        let vp = json::parse(&r).unwrap();
        assert_eq!(vp.get("ok"), Some(&JsonValue::Bool(false)));
        assert!(vp.get("error").and_then(JsonValue::as_str).unwrap().contains("profundidad"));

        // Red-Team R28: grafo_fuerzas con 401 nodos rechaza antes de reservar memoria sin panic
        let nodos_401: Vec<String> = (0..401)
            .map(|i| format!("{{\"id\":\"n{i}\",\"peso\":1.0,\"grupo\":\"a\"}}"))
            .collect();
        let req_401 = format!(
            "{{\"cmd\":\"grafo_fuerzas\",\"payload\":{{\"nodos\":[{}],\"aristas\":[]}}}}",
            nodos_401.join(",")
        );
        let resp_401 = procesar_solicitud_json(&req_401);
        let v401 = json::parse(&resp_401).unwrap();
        assert_eq!(v401.get("ok"), Some(&JsonValue::Bool(false)));
        assert!(v401
            .get("error")
            .and_then(JsonValue::as_str)
            .unwrap()
            .contains("400"));
    }
}
