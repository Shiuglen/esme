#![forbid(unsafe_code)]

//! Motor nativo `esme-nucleo-rs` (v3.35.0) en Rust puro `std` (0 crates externos, 0 `unsafe`).
//! Soporta modo 1-solicitud (stdin -> stdout) y modo `--servidor` NDJSON persistente linea por linea.
//! Limites anti-DoS: linea maxima 2 MiB, profundidad JSON <= 32, nunca hace panic ante entrada malformada.

mod busqueda;
mod codigo_grafo;
mod compresor_contexto;
mod dag;
mod esfuerzo;
mod grafo;
mod json;
mod mcts;
mod parche;
mod recibos;
mod seguridad;
mod sha256;
mod telemetria;
mod torneo;
mod voz_intencion;

use std::io::{self, BufRead, BufReader, BufWriter, Read, Write};
use std::time::Instant;

use busqueda::{buscar_hibrido, DocumentoBusqueda, MAX_DOCUMENTOS};
use codigo_grafo::{
    analizar_grafo_codigo, ArchivoCodigoEntrada, MAX_ARCHIVOS_GRAFO_CODIGO,
    MAX_BYTES_ARCHIVO_CODIGO,
};
use compresor_contexto::{
    comprimir_contexto_codigo, ArchivoCompresorEntrada, MAX_ARCHIVOS_COMPRESOR,
    MAX_BYTES_ARCHIVO_COMPRESOR,
};
use dag::{
    planificar_dag_paralelo, TareaDagEntrada, MAX_ARCHIVOS_ESCRITURA_TAREA, MAX_TAREAS_DAG,
};
use esfuerzo::{
    calcular_esfuerzo_pareto_nube, EntradaEsfuerzoPareto, EvaluacionModeloPareto,
    PerfilModeloNubeEntrada, MAX_MODELOS_ESFUERZO,
};
use grafo::{
    calcular_layout_fruchterman_reingold, AristaGrafo, NodoGrafo, MAX_ARISTAS_GRAFO,
    MAX_NODOS_GRAFO,
};
use json::{JsonValue, MAX_JSON_BYTES};
use mcts::{evaluar_mcts_pareto, NodoMcts, MAX_NODOS_MCTS};
use parche::{
    aplicar_y_verificar_parche, ArchivoParcheEntrada, MAX_ARCHIVOS_PARCHE,
    MAX_BYTES_CONTENIDO_PARCHE,
};
use recibos::{
    verificar_cadena_recibos_y_presupuesto, EntradaCadenaRecibos, ReciboCadenaEntrada,
    MAX_RECIBOS_CADENA,
};
use seguridad::auditar_codigo;
use sha256::sha256_hex;
use telemetria::{calcular_telemetria_ui, ParContrasteEntrada, MAX_PARES_TELEMETRIA_UI};
use torneo::{
    evaluar_torneo_verificado, ComparacionTorneo, ParticipanteTorneo, MAX_COMPARACIONES_TORNEO,
    MAX_PARTICIPANTES_TORNEO,
};
use voz_intencion::{purificar_intencion_voz, MAX_BYTES_VOZ};

const MOTOR_NOMBRE: &str = "esme-nucleo-rs";
const MOTOR_VERSION: &str = "3.35.0";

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
        "analizar_grafo_codigo" => cmd_analizar_grafo_codigo(payload, inicio),
        "aplicar_y_verificar_parche" => cmd_aplicar_y_verificar_parche(payload, inicio),
        "torneo_verificado" => cmd_torneo_verificado(payload, inicio),
        "calcular_telemetria_ui" => cmd_calcular_telemetria_ui(payload, inicio),
        "planificar_dag_paralelo" => cmd_planificar_dag_paralelo(payload, inicio),
        "comprimir_contexto_codigo" => cmd_comprimir_contexto_codigo(payload, inicio),
        "calcular_esfuerzo_pareto_nube" => cmd_calcular_esfuerzo_pareto_nube(payload, inicio),
        "verificar_cadena_recibos_y_presupuesto" => {
            cmd_verificar_cadena_recibos_y_presupuesto(payload, inicio)
        }
        "purificar_intencion_voz" => cmd_purificar_intencion_voz(payload, inicio),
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
        JsonValue::String("analizar_grafo_codigo".into()),
        JsonValue::String("aplicar_y_verificar_parche".into()),
        JsonValue::String("torneo_verificado".into()),
        JsonValue::String("calcular_telemetria_ui".into()),
        JsonValue::String("planificar_dag_paralelo".into()),
        JsonValue::String("comprimir_contexto_codigo".into()),
        JsonValue::String("calcular_esfuerzo_pareto_nube".into()),
        JsonValue::String("verificar_cadena_recibos_y_presupuesto".into()),
        JsonValue::String("purificar_intencion_voz".into()),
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

fn cmd_analizar_grafo_codigo(payload: &JsonValue, inicio: Instant) -> String {
    let archivos_json = match payload.get("archivos").and_then(JsonValue::as_array) {
        Some(arr) => arr,
        None => return respuesta_error("payload.archivos requerido (array)"),
    };
    if archivos_json.len() > MAX_ARCHIVOS_GRAFO_CODIGO {
        return respuesta_error(&format!(
            "payload.archivos excede el maximo permitido de {MAX_ARCHIVOS_GRAFO_CODIGO}"
        ));
    }

    let mut entradas = Vec::with_capacity(archivos_json.len());
    for item in archivos_json {
        let ruta = match item.get("ruta").and_then(JsonValue::as_str) {
            Some(s) if !s.trim().is_empty() => s.to_string(),
            _ => continue,
        };
        let contenido = match item.get("contenido").and_then(JsonValue::as_str) {
            Some(s) => s,
            None => continue,
        };
        if contenido.len() > MAX_BYTES_ARCHIVO_CODIGO {
            return respuesta_error(&format!(
                "archivo excede el limite de {MAX_BYTES_ARCHIVO_CODIGO} bytes"
            ));
        }
        entradas.push(ArchivoCodigoEntrada {
            ruta,
            contenido: contenido.to_string(),
        });
    }

    let res = match analizar_grafo_codigo(&entradas) {
        Ok(r) => r,
        Err(msg) => return respuesta_error(&msg),
    };

    let archivos_out: Vec<JsonValue> = res
        .archivos
        .into_iter()
        .map(|a| {
            JsonValue::Object(vec![
                ("ruta".into(), JsonValue::String(a.ruta)),
                ("lenguaje".into(), JsonValue::String(a.lenguaje)),
                ("lineas".into(), JsonValue::Uint(a.lineas)),
                (
                    "simbolos".into(),
                    JsonValue::Array(a.simbolos.into_iter().map(JsonValue::String).collect()),
                ),
                (
                    "imports".into(),
                    JsonValue::Array(a.imports.into_iter().map(JsonValue::String).collect()),
                ),
                (
                    "complejidadCiclomatica".into(),
                    JsonValue::Uint(a.complejidad_ciclomatica),
                ),
            ])
        })
        .collect();

    let aristas_out: Vec<JsonValue> = res
        .aristas
        .into_iter()
        .map(|ar| {
            JsonValue::Object(vec![
                ("origen".into(), JsonValue::String(ar.origen)),
                ("destino".into(), JsonValue::String(ar.destino)),
            ])
        })
        .collect();

    let ciclos_out: Vec<JsonValue> = res
        .ciclos
        .into_iter()
        .map(|c| JsonValue::Array(c.into_iter().map(JsonValue::String).collect()))
        .collect();

    let hotspots_out: Vec<JsonValue> = res
        .hotspots
        .into_iter()
        .map(|h| {
            JsonValue::Object(vec![
                ("ruta".into(), JsonValue::String(h.ruta)),
                ("puntajeRiesgo".into(), JsonValue::Float(h.puntaje_riesgo)),
                ("motivo".into(), JsonValue::String(h.motivo)),
            ])
        })
        .collect();

    let impacto_entries: Vec<(String, JsonValue)> = res
        .impacto
        .into_iter()
        .map(|(k, deps)| {
            (
                k,
                JsonValue::Array(deps.into_iter().map(JsonValue::String).collect()),
            )
        })
        .collect();

    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(true)),
        ("archivos".into(), JsonValue::Array(archivos_out)),
        ("aristas".into(), JsonValue::Array(aristas_out)),
        ("ciclos".into(), JsonValue::Array(ciclos_out)),
        ("hotspots".into(), JsonValue::Array(hotspots_out)),
        ("impacto".into(), JsonValue::Object(impacto_entries)),
        ("sha256".into(), JsonValue::String(res.sha256)),
        ("latenciaUs".into(), JsonValue::Uint(latencia_us(inicio))),
    ])
    .to_json_string()
}

fn cmd_aplicar_y_verificar_parche(payload: &JsonValue, inicio: Instant) -> String {
    let archivos_json = match payload.get("archivos").and_then(JsonValue::as_array) {
        Some(arr) => arr,
        None => return respuesta_error("payload.archivos requerido (array)"),
    };
    if archivos_json.len() > MAX_ARCHIVOS_PARCHE {
        return respuesta_error(&format!(
            "payload.archivos excede el maximo permitido de {MAX_ARCHIVOS_PARCHE}"
        ));
    }

    let mut entradas = Vec::with_capacity(archivos_json.len());
    for item in archivos_json {
        let ruta = match item.get("ruta").and_then(JsonValue::as_str) {
            Some(s) => s.to_string(),
            None => return respuesta_error("cada archivo del parche requiere 'ruta' (string)"),
        };
        let contenido_original = item
            .get("contenidoOriginal")
            .and_then(JsonValue::as_str)
            .unwrap_or_default();
        let contenido_nuevo = match item.get("contenidoNuevo").and_then(JsonValue::as_str) {
            Some(s) => s,
            None => {
                return respuesta_error(
                    "cada archivo del parche requiere 'contenidoNuevo' (string)",
                );
            }
        };
        if contenido_original.len() > MAX_BYTES_CONTENIDO_PARCHE
            || contenido_nuevo.len() > MAX_BYTES_CONTENIDO_PARCHE
        {
            return respuesta_error(&format!(
                "contenido de parche excede el limite maximo de {MAX_BYTES_CONTENIDO_PARCHE} bytes"
            ));
        }
        entradas.push(ArchivoParcheEntrada {
            ruta,
            contenido_original: contenido_original.to_string(),
            contenido_nuevo: contenido_nuevo.to_string(),
        });
    }

    let res = match aplicar_y_verificar_parche(&entradas) {
        Ok(r) => r,
        Err(msg) => return respuesta_error(&msg),
    };

    let hallazgos_out: Vec<JsonValue> = res
        .hallazgos_seguridad
        .into_iter()
        .map(|h| {
            JsonValue::Object(vec![
                ("severidad".into(), JsonValue::String(h.severidad.into())),
                ("regla".into(), JsonValue::String(h.regla.into())),
                ("detalle".into(), JsonValue::String(h.detalle)),
            ])
        })
        .collect();

    let archivos_out: Vec<JsonValue> = res
        .archivos
        .into_iter()
        .map(|a| {
            JsonValue::Object(vec![
                ("ruta".into(), JsonValue::String(a.ruta)),
                ("lineasAgregadas".into(), JsonValue::Uint(a.lineas_agregadas)),
                (
                    "lineasEliminadas".into(),
                    JsonValue::Uint(a.lineas_eliminadas),
                ),
                ("sha256Antes".into(), JsonValue::String(a.sha256_antes)),
                ("sha256Despues".into(), JsonValue::String(a.sha256_despues)),
                ("diffUnificado".into(), JsonValue::String(a.diff_unificado)),
            ])
        })
        .collect();

    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(true)),
        ("seguro".into(), JsonValue::Bool(res.seguro)),
        ("hallazgosSeguridad".into(), JsonValue::Array(hallazgos_out)),
        ("archivos".into(), JsonValue::Array(archivos_out)),
        ("totalAgregadas".into(), JsonValue::Uint(res.total_agregadas)),
        (
            "totalEliminadas".into(),
            JsonValue::Uint(res.total_eliminadas),
        ),
        (
            "manifiestoSha256".into(),
            JsonValue::String(res.manifiesto_sha256),
        ),
        ("latenciaUs".into(), JsonValue::Uint(latencia_us(inicio))),
    ])
    .to_json_string()
}

fn cmd_torneo_verificado(payload: &JsonValue, inicio: Instant) -> String {
    let participantes_json = match payload.get("participantes").and_then(JsonValue::as_array) {
        Some(arr) => arr,
        None => return respuesta_error("payload.participantes requerido (array)"),
    };
    let comparaciones_json = payload
        .get("comparaciones")
        .and_then(JsonValue::as_array)
        .unwrap_or(&[]);

    if participantes_json.len() > MAX_PARTICIPANTES_TORNEO {
        return respuesta_error(&format!(
            "payload.participantes excede el maximo permitido de {MAX_PARTICIPANTES_TORNEO}"
        ));
    }
    if comparaciones_json.len() > MAX_COMPARACIONES_TORNEO {
        return respuesta_error(&format!(
            "payload.comparaciones excede el maximo permitido de {MAX_COMPARACIONES_TORNEO}"
        ));
    }

    let mut participantes = Vec::with_capacity(participantes_json.len());
    for item in participantes_json {
        let id = match item.get("id").and_then(JsonValue::as_str) {
            Some(s) if !s.is_empty() => s.to_string(),
            _ => continue,
        };
        let casa = item
            .get("casa")
            .and_then(JsonValue::as_str)
            .unwrap_or("desconocida")
            .to_string();
        let pruebas_pasadas = item
            .get("pruebasPasadas")
            .and_then(JsonValue::as_u64)
            .unwrap_or(0);
        let pruebas_totales = item
            .get("pruebasTotales")
            .and_then(JsonValue::as_u64)
            .unwrap_or(0);
        let calidad = item
            .get("calidad")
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
        let seguro = match item.get("seguro") {
            Some(v) => v.as_bool().unwrap_or(false),
            None => true,
        };
        participantes.push(ParticipanteTorneo {
            id,
            casa,
            pruebas_pasadas,
            pruebas_totales,
            calidad,
            latencia_ms,
            coste_usd,
            seguro,
        });
    }

    let mut comparaciones = Vec::with_capacity(comparaciones_json.len());
    for item in comparaciones_json {
        let ganador_id = match item.get("ganadorId").and_then(JsonValue::as_str) {
            Some(s) if !s.is_empty() => s.to_string(),
            _ => continue,
        };
        let perdedor_id = match item.get("perdedorId").and_then(JsonValue::as_str) {
            Some(s) if !s.is_empty() => s.to_string(),
            _ => continue,
        };
        let peso = item.get("peso").and_then(JsonValue::as_f64).unwrap_or(1.0);
        comparaciones.push(ComparacionTorneo {
            ganador_id,
            perdedor_id,
            peso,
        });
    }

    let res = match evaluar_torneo_verificado(&participantes, &comparaciones) {
        Ok(r) => r,
        Err(msg) => return respuesta_error(&msg),
    };

    let ranking_out: Vec<JsonValue> = res
        .ranking
        .into_iter()
        .map(|r| {
            JsonValue::Object(vec![
                ("id".into(), JsonValue::String(r.id)),
                ("casa".into(), JsonValue::String(r.casa)),
                ("elo".into(), JsonValue::Float(r.elo)),
                ("wilsonInferior".into(), JsonValue::Float(r.wilson_inferior)),
                ("puntajePareto".into(), JsonValue::Float(r.puntaje_pareto)),
                (
                    "enFronteraPareto".into(),
                    JsonValue::Bool(r.en_frontera_pareto),
                ),
                ("descalificado".into(), JsonValue::Bool(r.descalificado)),
            ])
        })
        .collect();

    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(true)),
        ("ganadorId".into(), JsonValue::String(res.ganador_id)),
        ("ranking".into(), JsonValue::Array(ranking_out)),
        ("consensoPct".into(), JsonValue::Float(res.consenso_pct)),
        ("sha256".into(), JsonValue::String(res.sha256)),
        ("latenciaUs".into(), JsonValue::Uint(latencia_us(inicio))),
    ])
    .to_json_string()
}

fn cmd_calcular_telemetria_ui(payload: &JsonValue, inicio: Instant) -> String {
    let pares_json = match payload.get("pares").and_then(JsonValue::as_array) {
        Some(arr) => arr,
        None => return respuesta_error("payload.pares requerido (array)"),
    };
    if pares_json.len() > MAX_PARES_TELEMETRIA_UI {
        return respuesta_error(&format!(
            "payload.pares excede el maximo permitido de {MAX_PARES_TELEMETRIA_UI}"
        ));
    }

    let mut pares = Vec::with_capacity(pares_json.len());
    for item in pares_json {
        let id = match item.get("id").and_then(JsonValue::as_str) {
            Some(s) if !s.is_empty() => s.to_string(),
            _ => return respuesta_error("cada par requiere campo 'id' (string no vacio)"),
        };
        let frente = match item.get("frente").and_then(JsonValue::as_str) {
            Some(s) => s.to_string(),
            None => return respuesta_error("cada par requiere campo 'frente' (hex #RGB/#RRGGBB)"),
        };
        let fondo = match item.get("fondo").and_then(JsonValue::as_str) {
            Some(s) => s.to_string(),
            None => return respuesta_error("cada par requiere campo 'fondo' (hex #RGB/#RRGGBB)"),
        };
        let es_grande = item
            .get("esGrande")
            .and_then(JsonValue::as_bool)
            .unwrap_or(false);
        pares.push(ParContrasteEntrada {
            id,
            frente,
            fondo,
            es_grande,
        });
    }

    let res = match calcular_telemetria_ui(&pares) {
        Ok(r) => r,
        Err(msg) => return respuesta_error(&msg),
    };

    let resultados_out: Vec<JsonValue> = res
        .resultados
        .into_iter()
        .map(|r| {
            let sug_val = match r.sugerencia_frente {
                Some(s) => JsonValue::String(s),
                None => JsonValue::Null,
            };
            JsonValue::Object(vec![
                ("id".into(), JsonValue::String(r.id)),
                ("frente".into(), JsonValue::String(r.frente)),
                ("fondo".into(), JsonValue::String(r.fondo)),
                ("esGrande".into(), JsonValue::Bool(r.es_grande)),
                ("luminanciaFrente".into(), JsonValue::Float(r.luminancia_frente)),
                ("luminanciaFondo".into(), JsonValue::Float(r.luminancia_fondo)),
                ("ratioWcag".into(), JsonValue::Float(r.ratio_wcag)),
                ("apcaLc".into(), JsonValue::Float(r.apca_lc)),
                ("apcaLcConSigno".into(), JsonValue::Float(r.apca_lc_con_signo)),
                ("polaridad".into(), JsonValue::String(r.polaridad.into())),
                ("aprobadoAa".into(), JsonValue::Bool(r.aprobado_aa)),
                ("aprobadoAaa".into(), JsonValue::Bool(r.aprobado_aaa)),
                ("aprobadoApca".into(), JsonValue::Bool(r.aprobado_apca)),
                ("sugerenciaFrente".into(), sug_val),
            ])
        })
        .collect();

    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(true)),
        ("resultados".into(), JsonValue::Array(resultados_out)),
        ("totalPares".into(), JsonValue::Uint(res.total_pares)),
        ("aprobadosAa".into(), JsonValue::Uint(res.aprobados_aa)),
        ("aprobadosAaa".into(), JsonValue::Uint(res.aprobados_aaa)),
        ("aprobadosApca".into(), JsonValue::Uint(res.aprobados_apca)),
        (
            "tasaAprobacionPct".into(),
            JsonValue::Float(res.tasa_aprobacion_pct),
        ),
        ("sha256".into(), JsonValue::String(res.sha256)),
        ("latenciaUs".into(), JsonValue::Uint(latencia_us(inicio))),
    ])
    .to_json_string()
}

fn serializar_conflictos_dag(conflictos: &[dag::ConflictoEscrituraDag]) -> JsonValue {
    JsonValue::Array(
        conflictos
            .iter()
            .map(|c| {
                JsonValue::Object(vec![
                    ("oleada".into(), JsonValue::Uint(c.oleada as u64)),
                    ("tareaA".into(), JsonValue::String(c.tarea_a.clone())),
                    ("tareaB".into(), JsonValue::String(c.tarea_b.clone())),
                    (
                        "rutaConflicto".into(),
                        JsonValue::String(c.ruta_conflicto.clone()),
                    ),
                ])
            })
            .collect(),
    )
}

fn cmd_planificar_dag_paralelo(payload: &JsonValue, inicio: Instant) -> String {
    let tareas_json = match payload.get("tareas").and_then(JsonValue::as_array) {
        Some(arr) => arr,
        None => return respuesta_error("payload.tareas requerido (array)"),
    };
    if tareas_json.len() > MAX_TAREAS_DAG {
        return respuesta_error(&format!(
            "payload.tareas excede el maximo permitido de {MAX_TAREAS_DAG}"
        ));
    }

    let permitir_auto = payload
        .get("permitirAutoSerializarConflictos")
        .and_then(JsonValue::as_bool)
        .unwrap_or(false);

    let mut tareas = Vec::with_capacity(tareas_json.len());
    for item in tareas_json {
        let id = match item.get("id").and_then(JsonValue::as_str) {
            Some(s) => s.to_string(),
            None => return respuesta_error("cada tarea requiere campo 'id' (string)"),
        };
        let nombre = item
            .get("nombre")
            .and_then(JsonValue::as_str)
            .unwrap_or(&id)
            .to_string();

        let deps_json = item
            .get("dependencias")
            .and_then(JsonValue::as_array)
            .unwrap_or(&[]);
        if deps_json.len() > MAX_TAREAS_DAG {
            return respuesta_error("dependencias excede el limite maximo permitido");
        }
        let mut dependencias = Vec::with_capacity(deps_json.len());
        for d in deps_json {
            match d.as_str() {
                Some(s) => dependencias.push(s.to_string()),
                None => return respuesta_error("cada dependencia debe ser string"),
            }
        }

        let arch_json = item
            .get("archivosEscritura")
            .and_then(JsonValue::as_array)
            .unwrap_or(&[]);
        if arch_json.len() > MAX_ARCHIVOS_ESCRITURA_TAREA {
            return respuesta_error("archivosEscritura excede el limite maximo permitido");
        }
        let mut archivos_escritura = Vec::with_capacity(arch_json.len());
        for a in arch_json {
            match a.as_str() {
                Some(s) => archivos_escritura.push(s.to_string()),
                None => return respuesta_error("cada ruta en archivosEscritura debe ser string"),
            }
        }

        let duracion_estimada_ms = match item.get("duracionEstimadaMs") {
            Some(v) => match v.as_f64() {
                Some(d) => d,
                None => return respuesta_error("duracionEstimadaMs debe ser numero finito"),
            },
            None => 100.0,
        };
        let casa = item
            .get("casa")
            .and_then(JsonValue::as_str)
            .unwrap_or("determinista")
            .to_string();

        tareas.push(TareaDagEntrada {
            id,
            nombre,
            dependencias,
            archivos_escritura,
            duracion_estimada_ms,
            _casa: casa,
        });
    }

    let res = match planificar_dag_paralelo(&tareas, permitir_auto) {
        Ok(r) => r,
        Err(err) => {
            return JsonValue::Object(vec![
                ("ok".into(), JsonValue::Bool(false)),
                ("error".into(), JsonValue::String(err.mensaje)),
                (
                    "conflictosEscritura".into(),
                    serializar_conflictos_dag(&err.conflictos_escritura),
                ),
                (
                    "nodosEnCiclo".into(),
                    JsonValue::Array(
                        err.nodos_en_ciclo
                            .into_iter()
                            .map(JsonValue::String)
                            .collect(),
                    ),
                ),
                ("latenciaUs".into(), JsonValue::Uint(latencia_us(inicio))),
            ])
            .to_json_string();
        }
    };

    let oleadas_out: Vec<JsonValue> = res
        .oleadas
        .into_iter()
        .map(|ola| JsonValue::Array(ola.into_iter().map(JsonValue::String).collect()))
        .collect();
    let orden_out: Vec<JsonValue> = res
        .orden_topologico
        .into_iter()
        .map(JsonValue::String)
        .collect();
    let nodos_out: Vec<JsonValue> = res
        .nodos
        .into_iter()
        .map(|n| {
            JsonValue::Object(vec![
                ("id".into(), JsonValue::String(n.id)),
                ("oleada".into(), JsonValue::Uint(n.oleada as u64)),
                (
                    "inicioTempranoMs".into(),
                    JsonValue::Float(n.inicio_temprano_ms),
                ),
                ("finTempranoMs".into(), JsonValue::Float(n.fin_temprano_ms)),
                ("holguraMs".into(), JsonValue::Float(n.holgura_ms)),
                ("enRutaCritica".into(), JsonValue::Bool(n.en_ruta_critica)),
            ])
        })
        .collect();
    let ruta_critica_out: Vec<JsonValue> = res
        .ruta_critica
        .into_iter()
        .map(JsonValue::String)
        .collect();

    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(true)),
        ("oleadas".into(), JsonValue::Array(oleadas_out)),
        ("ordenTopologico".into(), JsonValue::Array(orden_out)),
        ("nodos".into(), JsonValue::Array(nodos_out)),
        ("rutaCritica".into(), JsonValue::Array(ruta_critica_out)),
        (
            "duracionCriticaMs".into(),
            JsonValue::Float(res.duracion_critica_ms),
        ),
        (
            "duracionSecuencialMs".into(),
            JsonValue::Float(res.duracion_secuencial_ms),
        ),
        (
            "factorAceleracion".into(),
            JsonValue::Float(res.factor_aceleracion),
        ),
        (
            "conflictosEscritura".into(),
            serializar_conflictos_dag(&res.conflictos_escritura),
        ),
        (
            "conflictosResueltos".into(),
            serializar_conflictos_dag(&res.conflictos_resueltos),
        ),
        ("sha256".into(), JsonValue::String(res.sha256)),
        ("latenciaUs".into(), JsonValue::Uint(latencia_us(inicio))),
    ])
    .to_json_string()
}

fn cmd_comprimir_contexto_codigo(payload: &JsonValue, inicio: Instant) -> String {
    let consulta = payload
        .get("consulta")
        .and_then(JsonValue::as_str)
        .unwrap_or_default();
    let presupuesto_tokens = match payload.get("presupuestoTokens") {
        Some(v) => match v.as_u64() {
            Some(n) => n,
            None => return respuesta_error("payload.presupuestoTokens debe ser entero positivo"),
        },
        None => 2400,
    };
    let archivos_json = match payload.get("archivos").and_then(JsonValue::as_array) {
        Some(arr) => arr,
        None => return respuesta_error("payload.archivos requerido (array)"),
    };
    if archivos_json.len() > MAX_ARCHIVOS_COMPRESOR {
        return respuesta_error(&format!(
            "payload.archivos excede el maximo permitido de {MAX_ARCHIVOS_COMPRESOR}"
        ));
    }

    let mut archivos = Vec::with_capacity(archivos_json.len());
    for item in archivos_json {
        let ruta = match item.get("ruta").and_then(JsonValue::as_str) {
            Some(s) => s.to_string(),
            None => return respuesta_error("cada archivo requiere campo 'ruta' (string)"),
        };
        let contenido = match item.get("contenido").and_then(JsonValue::as_str) {
            Some(s) => s,
            None => return respuesta_error("cada archivo requiere campo 'contenido' (string)"),
        };
        if contenido.len() > MAX_BYTES_ARCHIVO_COMPRESOR {
            return respuesta_error(&format!(
                "archivo excede el limite de {MAX_BYTES_ARCHIVO_COMPRESOR} bytes"
            ));
        }
        archivos.push(ArchivoCompresorEntrada {
            ruta,
            contenido: contenido.to_string(),
        });
    }

    let res = match comprimir_contexto_codigo(consulta, presupuesto_tokens, &archivos) {
        Ok(r) => r,
        Err(msg) => return respuesta_error(&msg),
    };

    let archivos_out: Vec<JsonValue> = res
        .archivos_incluidos
        .into_iter()
        .map(|a| {
            JsonValue::Object(vec![
                ("ruta".into(), JsonValue::String(a.ruta)),
                ("relevancia".into(), JsonValue::Float(a.relevancia)),
                ("modo".into(), JsonValue::String(a.modo.into())),
                ("tokensAntes".into(), JsonValue::Uint(a.tokens_antes)),
                ("tokensDespues".into(), JsonValue::Uint(a.tokens_despues)),
                (
                    "simbolosPreservados".into(),
                    JsonValue::Array(
                        a.simbolos_preservados
                            .into_iter()
                            .map(JsonValue::String)
                            .collect(),
                    ),
                ),
            ])
        })
        .collect();

    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(true)),
        (
            "contextoComprimido".into(),
            JsonValue::String(res.contexto_comprimido),
        ),
        ("tokensAntes".into(), JsonValue::Uint(res.tokens_antes)),
        ("tokensDespues".into(), JsonValue::Uint(res.tokens_despues)),
        (
            "ahorroTokensPct".into(),
            JsonValue::Float(res.ahorro_tokens_pct),
        ),
        ("archivosIncluidos".into(), JsonValue::Array(archivos_out)),
        (
            "simbolosTotalesPreservados".into(),
            JsonValue::Uint(res.simbolos_totales_preservados),
        ),
        ("sha256".into(), JsonValue::String(res.sha256)),
        ("latenciaUs".into(), JsonValue::Uint(latencia_us(inicio))),
    ])
    .to_json_string()
}

fn serializar_evaluacion_esfuerzo(e: &EvaluacionModeloPareto) -> JsonValue {
    JsonValue::Object(vec![
        ("id".into(), JsonValue::String(e.id.clone())),
        ("nombre".into(), JsonValue::String(e.nombre.clone())),
        ("proveedor".into(), JsonValue::String(e.proveedor.clone())),
        (
            "calidadEsperada".into(),
            JsonValue::Float(e.calidad_esperada),
        ),
        (
            "costoEstimadoUsd".into(),
            JsonValue::Float(e.costo_estimado_usd),
        ),
        (
            "latenciaEstimadaMs".into(),
            JsonValue::Float(e.latencia_estimada_ms),
        ),
        (
            "tokensSalidaEstimados".into(),
            JsonValue::Uint(e.tokens_salida_estimados),
        ),
        (
            "tokensPensamientoEstimados".into(),
            JsonValue::Uint(e.tokens_pensamiento_estimados),
        ),
        (
            "puntuacionCompuesta".into(),
            JsonValue::Float(e.puntuacion_compuesta),
        ),
        (
            "enFronteraPareto".into(),
            JsonValue::Bool(e.en_frontera_pareto),
        ),
        (
            "cumplePresupuesto".into(),
            JsonValue::Bool(e.cumple_presupuesto),
        ),
        (
            "razonSeleccion".into(),
            JsonValue::String(e.razon_seleccion.clone()),
        ),
    ])
}

fn extraer_entero_exacto_u64(val: &JsonValue) -> Option<u64> {
    match val {
        JsonValue::Uint(n) => Some(*n),
        JsonValue::Int(n) if *n >= 0 => Some(*n as u64),
        _ => None,
    }
}

fn cmd_calcular_esfuerzo_pareto_nube(payload: &JsonValue, inicio: Instant) -> String {
    let nivel_esfuerzo = match payload.get("nivelEsfuerzo").and_then(JsonValue::as_str) {
        Some(s) => s.to_string(),
        None => return respuesta_error("payload.nivelEsfuerzo requerido (string)"),
    };
    let tokens_entrada = match payload
        .get("tokensEntrada")
        .and_then(extraer_entero_exacto_u64)
    {
        Some(n) => n,
        None => return respuesta_error("payload.tokensEntrada requerido (entero 1..=2000000)"),
    };
    let complejidad = match payload.get("complejidad") {
        None | Some(JsonValue::Null) => None,
        Some(v) => match v.as_f64() {
            Some(c) => Some(c),
            None => return respuesta_error("payload.complejidad debe ser numero finito en [0, 1]"),
        },
    };
    let presupuesto_max_usd = match payload.get("presupuestoMaxUsd") {
        None | Some(JsonValue::Null) => None,
        Some(v) => match v.as_f64() {
            Some(p) => Some(p),
            None => return respuesta_error("payload.presupuestoMaxUsd debe ser numero finito > 0"),
        },
    };
    let requiere_herramientas = payload
        .get("requiereHerramientas")
        .and_then(JsonValue::as_bool)
        .unwrap_or(false);
    let requiere_razonamiento = payload
        .get("requiereRazonamiento")
        .and_then(JsonValue::as_bool)
        .unwrap_or(false);
    let requiere_codigo = payload
        .get("requiereCodigo")
        .and_then(JsonValue::as_bool)
        .unwrap_or(false);
    let solo_nube = match payload.get("soloNube") {
        None => true,
        Some(JsonValue::Bool(b)) => *b,
        Some(_) => return respuesta_error("payload.soloNube debe ser booleano"),
    };

    let modelos_json = match payload.get("modelos").and_then(JsonValue::as_array) {
        Some(arr) => arr,
        None => return respuesta_error("payload.modelos requerido (array 1..=64)"),
    };
    if modelos_json.is_empty() || modelos_json.len() > MAX_MODELOS_ESFUERZO {
        return respuesta_error(&format!(
            "payload.modelos debe contener entre 1 y {MAX_MODELOS_ESFUERZO} modelos"
        ));
    }

    let mut modelos = Vec::with_capacity(modelos_json.len());
    for item in modelos_json {
        let id = match item.get("id").and_then(JsonValue::as_str) {
            Some(s) => s.to_string(),
            None => return respuesta_error("cada modelo requiere campo 'id' (string)"),
        };
        let nombre = match item.get("nombre").and_then(JsonValue::as_str) {
            Some(s) => s.to_string(),
            None => return respuesta_error("cada modelo requiere campo 'nombre' (string)"),
        };
        let proveedor = match item.get("proveedor").and_then(JsonValue::as_str) {
            Some(s) => s.to_string(),
            None => return respuesta_error("cada modelo requiere campo 'proveedor' (string)"),
        };
        let endpoint_base = match item.get("endpointBase").and_then(JsonValue::as_str) {
            Some(s) => s.to_string(),
            None => return respuesta_error("cada modelo requiere campo 'endpointBase' (https://...)"),
        };
        let costo_entrada_por_1m = match item.get("costoEntradaPor1M").and_then(JsonValue::as_f64) {
            Some(v) => v,
            None => return respuesta_error("costoEntradaPor1M requerido (numero finito >= 0)"),
        };
        let costo_salida_por_1m = match item.get("costoSalidaPor1M").and_then(JsonValue::as_f64) {
            Some(v) => v,
            None => return respuesta_error("costoSalidaPor1M requerido (numero finito >= 0)"),
        };
        let costo_pensamiento_por_1m = match item.get("costoPensamientoPor1M") {
            None | Some(JsonValue::Null) => costo_salida_por_1m,
            Some(v) => match v.as_f64() {
                Some(c) => c,
                None => return respuesta_error("costoPensamientoPor1M debe ser numero finito >= 0"),
            },
        };
        let contexto_max = match item.get("contextoMax").and_then(extraer_entero_exacto_u64) {
            Some(v) => v,
            None => return respuesta_error("contextoMax requerido (entero positivo)"),
        };
        let salida_max = match item.get("salidaMax").and_then(extraer_entero_exacto_u64) {
            Some(v) => v,
            None => return respuesta_error("salidaMax requerido (entero positivo)"),
        };
        let calidad_base = match item.get("calidadBase").and_then(JsonValue::as_f64) {
            Some(v) => v,
            None => return respuesta_error("calidadBase requerido (numero en [0, 1])"),
        };
        let latencia_base_ms = match item.get("latenciaBaseMs").and_then(JsonValue::as_f64) {
            Some(v) => v,
            None => return respuesta_error("latenciaBaseMs requerido (numero > 0)"),
        };
        let soporta_razonamiento = item
            .get("soportaRazonamiento")
            .and_then(JsonValue::as_bool)
            .unwrap_or(false);
        let soporta_herramientas = item
            .get("soportaHerramientas")
            .and_then(JsonValue::as_bool)
            .unwrap_or(false);
        let soporta_codigo = item
            .get("soportaCodigo")
            .and_then(JsonValue::as_bool)
            .unwrap_or(false);
        let es_local = match item.get("esLocal") {
            None | Some(JsonValue::Null) => false,
            Some(JsonValue::Bool(b)) => *b,
            Some(_) => return respuesta_error("esLocal debe ser booleano"),
        };

        modelos.push(PerfilModeloNubeEntrada {
            id,
            nombre,
            proveedor,
            endpoint_base,
            costo_entrada_por_1m,
            costo_salida_por_1m,
            costo_pensamiento_por_1m,
            contexto_max,
            salida_max,
            calidad_base,
            latencia_base_ms,
            soporta_razonamiento,
            soporta_herramientas,
            soporta_codigo,
            es_local,
        });
    }

    let entrada = EntradaEsfuerzoPareto {
        nivel_esfuerzo,
        tokens_entrada,
        complejidad,
        presupuesto_max_usd,
        requiere_herramientas,
        requiere_razonamiento,
        requiere_codigo,
        solo_nube,
        modelos,
    };

    let res = match calcular_esfuerzo_pareto_nube(&entrada) {
        Ok(r) => r,
        Err(msg) => return respuesta_error(&msg),
    };

    let pr = res.parametros_razonamiento;
    let params_json = JsonValue::Object(vec![
        (
            "reasoningEffort".into(),
            JsonValue::String(pr.reasoning_effort.into()),
        ),
        (
            "thinkingBudgetTokens".into(),
            JsonValue::Uint(pr.thinking_budget_tokens),
        ),
        (
            "maxOutputTokens".into(),
            JsonValue::Uint(pr.max_output_tokens),
        ),
        ("temperature".into(), JsonValue::Float(pr.temperature)),
        ("topP".into(), JsonValue::Float(pr.top_p)),
        (
            "paralelismoOleadas".into(),
            JsonValue::Uint(pr.paralelismo_oleadas),
        ),
        (
            "rondasVerificacion".into(),
            JsonValue::Uint(pr.rondas_verificacion),
        ),
    ]);

    let ganador_json = match res.ganador {
        Some(ref g) => serializar_evaluacion_esfuerzo(g),
        None => JsonValue::Null,
    };
    let fallbacks_json = JsonValue::Array(
        res.fallbacks
            .iter()
            .map(serializar_evaluacion_esfuerzo)
            .collect(),
    );
    let frontera_json = JsonValue::Array(
        res.frontera_pareto
            .iter()
            .map(serializar_evaluacion_esfuerzo)
            .collect(),
    );
    let evals_json = JsonValue::Array(
        res.evaluaciones
            .iter()
            .map(serializar_evaluacion_esfuerzo)
            .collect(),
    );
    let descartados_json = JsonValue::Array(
        res.descartados
            .into_iter()
            .map(|d| {
                JsonValue::Object(vec![
                    ("id".into(), JsonValue::String(d.id)),
                    ("motivo".into(), JsonValue::String(d.motivo)),
                ])
            })
            .collect(),
    );

    let dur_us = latencia_us(inicio);
    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(true)),
        ("motor".into(), JsonValue::String("rust-nativo".into())),
        ("sinGpuLocal".into(), JsonValue::Bool(true)),
        (
            "nivelEsfuerzo".into(),
            JsonValue::String(res.nivel_esfuerzo.into()),
        ),
        ("parametrosRazonamiento".into(), params_json),
        ("ganador".into(), ganador_json),
        ("fallbacks".into(), fallbacks_json),
        ("fronteraPareto".into(), frontera_json),
        ("evaluaciones".into(), evals_json),
        ("descartados".into(), descartados_json),
        ("sha256".into(), JsonValue::String(res.sha256)),
        ("duracionUs".into(), JsonValue::Uint(dur_us)),
        ("latenciaUs".into(), JsonValue::Uint(dur_us)),
    ])
    .to_json_string()
}

fn cmd_verificar_cadena_recibos_y_presupuesto(payload: &JsonValue, inicio: Instant) -> String {
    let modo = match payload.get("modo").and_then(JsonValue::as_str) {
        Some(s) => s.to_string(),
        None => return respuesta_error("payload.modo requerido ('verificar' o 'sellar')"),
    };
    let presupuesto_max_usd = match payload.get("presupuestoMaxUsd") {
        None | Some(JsonValue::Null) => None,
        Some(v) => match v.as_f64() {
            Some(p) => Some(p),
            None => return respuesta_error("payload.presupuestoMaxUsd debe ser numero finito > 0"),
        },
    };
    let hash_previo_base = match payload.get("hashPrevioBase") {
        None | Some(JsonValue::Null) => None,
        Some(v) => match v.as_str() {
            Some(s) => Some(s.to_string()),
            None => return respuesta_error("payload.hashPrevioBase debe ser string SHA-256 hex"),
        },
    };
    let recibos_json = match payload.get("recibos").and_then(JsonValue::as_array) {
        Some(arr) => arr,
        None => return respuesta_error("payload.recibos requerido (array <= 256)"),
    };
    if recibos_json.len() > MAX_RECIBOS_CADENA {
        return respuesta_error(&format!(
            "payload.recibos excede el maximo permitido de {MAX_RECIBOS_CADENA}"
        ));
    }

    let mut recibos = Vec::with_capacity(recibos_json.len());
    for item in recibos_json {
        let id = match item.get("id").and_then(JsonValue::as_str) {
            Some(s) => s.to_string(),
            None => return respuesta_error("cada recibo requiere campo 'id' (string)"),
        };
        let tipo = match item.get("tipo").and_then(JsonValue::as_str) {
            Some(s) => s.to_string(),
            None => return respuesta_error("cada recibo requiere campo 'tipo' (string)"),
        };
        let resumen = match item.get("resumen").and_then(JsonValue::as_str) {
            Some(s) => s.to_string(),
            None => return respuesta_error("cada recibo requiere campo 'resumen' (string)"),
        };
        let costo_usd = match item.get("costoUsd").and_then(JsonValue::as_f64) {
            Some(v) => v,
            None => return respuesta_error("cada recibo requiere campo 'costoUsd' (numero >= 0)"),
        };
        let tokens = match item.get("tokens").and_then(extraer_entero_exacto_u64) {
            Some(v) => v,
            None => return respuesta_error("cada recibo requiere campo 'tokens' (entero >= 0)"),
        };
        let en_iso = match item.get("enIso").and_then(JsonValue::as_str) {
            Some(s) => s.to_string(),
            None => return respuesta_error("cada recibo requiere campo 'enIso' (string ISO-8601)"),
        };
        let entidad_afectada = match item.get("entidadAfectada") {
            None | Some(JsonValue::Null) => None,
            Some(v) => match v.as_str() {
                Some(s) => Some(s.to_string()),
                None => return respuesta_error("entidadAfectada debe ser string"),
            },
        };
        let hash_previo = match item.get("hashPrevio") {
            None | Some(JsonValue::Null) => None,
            Some(v) => match v.as_str() {
                Some(s) => Some(s.to_string()),
                None => return respuesta_error("hashPrevio debe ser string"),
            },
        };
        let hash_actual = match item.get("hashActual") {
            None | Some(JsonValue::Null) => None,
            Some(v) => match v.as_str() {
                Some(s) => Some(s.to_string()),
                None => return respuesta_error("hashActual debe ser string"),
            },
        };
        recibos.push(ReciboCadenaEntrada {
            id,
            tipo,
            resumen,
            costo_usd,
            tokens,
            en_iso,
            entidad_afectada,
            hash_previo,
            hash_actual,
        });
    }

    let entrada = EntradaCadenaRecibos {
        modo,
        presupuesto_max_usd,
        hash_previo_base,
        recibos,
    };
    let res = match verificar_cadena_recibos_y_presupuesto(&entrada) {
        Ok(r) => r,
        Err(msg) => return respuesta_error(&msg),
    };

    let recibos_out: Vec<JsonValue> = res
        .recibos_sellados
        .into_iter()
        .map(|r| {
            let mut campos = vec![
                ("id".into(), JsonValue::String(r.id)),
                ("tipo".into(), JsonValue::String(r.tipo.into())),
                ("resumen".into(), JsonValue::String(r.resumen)),
                ("costoUsd".into(), JsonValue::Float(r.costo_usd)),
                ("tokens".into(), JsonValue::Uint(r.tokens)),
                ("enIso".into(), JsonValue::String(r.en_iso)),
            ];
            if let Some(ent) = r.entidad_afectada {
                campos.push(("entidadAfectada".into(), JsonValue::String(ent)));
            }
            campos.push(("hashPrevio".into(), JsonValue::String(r.hash_previo)));
            campos.push(("hashActual".into(), JsonValue::String(r.hash_actual)));
            JsonValue::Object(campos)
        })
        .collect();

    let dur_us = latencia_us(inicio);
    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(true)),
        ("motor".into(), JsonValue::String("rust-nativo".into())),
        ("modo".into(), JsonValue::String(res.modo.into())),
        ("cadenaIntacta".into(), JsonValue::Bool(res.cadena_intacta)),
        ("totalRecibos".into(), JsonValue::Uint(res.total_recibos)),
        (
            "indiceRotura".into(),
            res.indice_rotura.map(JsonValue::Uint).unwrap_or(JsonValue::Null),
        ),
        (
            "motivoRotura".into(),
            res.motivo_rotura.map(JsonValue::String).unwrap_or(JsonValue::Null),
        ),
        ("costoTotalUsd".into(), JsonValue::Float(res.costo_total_usd)),
        ("tokensTotales".into(), JsonValue::Uint(res.tokens_totales)),
        (
            "presupuestoMaxUsd".into(),
            res.presupuesto_max_usd
                .map(JsonValue::Float)
                .unwrap_or(JsonValue::Null),
        ),
        (
            "superaPresupuesto".into(),
            JsonValue::Bool(res.supera_presupuesto),
        ),
        ("pausaRequerida".into(), JsonValue::Bool(res.pausa_requerida)),
        (
            "margenRestanteUsd".into(),
            res.margen_restante_usd
                .map(JsonValue::Float)
                .unwrap_or(JsonValue::Null),
        ),
        (
            "certificadosDesaprendizaje".into(),
            JsonValue::Uint(res.certificados_desaprendizaje),
        ),
        ("hashRaizCadena".into(), JsonValue::String(res.hash_raiz_cadena)),
        ("recibosSellados".into(), JsonValue::Array(recibos_out)),
        ("duracionUs".into(), JsonValue::Uint(dur_us)),
        ("latenciaUs".into(), JsonValue::Uint(dur_us)),
    ])
    .to_json_string()
}

fn cmd_purificar_intencion_voz(payload: &JsonValue, inicio: Instant) -> String {
    let transcripcion = match payload.get("transcripcionCruda").and_then(JsonValue::as_str) {
        Some(s) => s,
        None => return respuesta_error("payload.transcripcionCruda requerido (string)"),
    };
    if transcripcion.len() > MAX_BYTES_VOZ {
        return respuesta_error(&format!(
            "payload.transcripcionCruda excede el maximo permitido de {MAX_BYTES_VOZ} bytes"
        ));
    }
    let idioma = match payload.get("idioma") {
        None | Some(JsonValue::Null) => None,
        Some(v) => match v.as_str() {
            Some(s) => Some(s),
            None => return respuesta_error("payload.idioma debe ser 'es', 'en' o 'auto'"),
        },
    };
    let res = match purificar_intencion_voz(transcripcion, idioma) {
        Ok(r) => r,
        Err(msg) => return respuesta_error(&msg),
    };
    let descartados_out: Vec<JsonValue> = res
        .segmentos_descartados
        .into_iter()
        .map(JsonValue::String)
        .collect();
    let dur_us = latencia_us(inicio);
    JsonValue::Object(vec![
        ("ok".into(), JsonValue::Bool(true)),
        ("motor".into(), JsonValue::String("rust-nativo".into())),
        (
            "idiomaDetectado".into(),
            JsonValue::String(res.idioma_detectado.into()),
        ),
        ("textoLimpio".into(), JsonValue::String(res.texto_limpio)),
        (
            "muletillasEliminadas".into(),
            JsonValue::Uint(res.muletillas_eliminadas),
        ),
        (
            "autocorreccionesAplicadas".into(),
            JsonValue::Uint(res.autocorrecciones_aplicadas),
        ),
        (
            "segmentosDescartados".into(),
            JsonValue::Array(descartados_out),
        ),
        ("intencion".into(), JsonValue::String(res.intencion.into())),
        (
            "accionIrreversibleDetectada".into(),
            JsonValue::Bool(res.accion_irreversible_detectada),
        ),
        (
            "requiereConfirmacionHumana".into(),
            JsonValue::Bool(res.requiere_confirmacion_humana),
        ),
        (
            "motivoSeguridad".into(),
            res.motivo_seguridad
                .map(JsonValue::String)
                .unwrap_or(JsonValue::Null),
        ),
        ("sha256".into(), JsonValue::String(res.sha256)),
        ("duracionUs".into(), JsonValue::Uint(dur_us)),
        ("latenciaUs".into(), JsonValue::Uint(dur_us)),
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
        assert_eq!(v.get("version").and_then(JsonValue::as_str), Some("3.35.0"));
        assert_eq!(
            v.get("sha256Prueba").and_then(JsonValue::as_str),
            Some("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
        );
        assert_eq!(v.get("capacidades").and_then(JsonValue::as_array).map(|a| a.len()), Some(14));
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

    #[test]
    fn protocolo_r29_analizar_grafo_codigo_e2e() {
        let req = r#"{"cmd":"analizar_grafo_codigo","payload":{"archivos":[{"ruta":"src/a.ts","contenido":"import { b } from './b.js';\nexport function a(x: number) { if (x > 0) return b(x); return 0; }"},{"ruta":"src/b.ts","contenido":"import { a } from './a.js';\nexport function b(x: number) { return a(x - 1); }"}]}}"#;
        let resp = procesar_solicitud_json(req);
        let v = json::parse(&resp).expect("JSON valido");
        assert_eq!(v.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(v.get("archivos").and_then(JsonValue::as_array).map(|a| a.len()), Some(2));
        assert_eq!(v.get("aristas").and_then(JsonValue::as_array).map(|a| a.len()), Some(2));
        assert_eq!(v.get("ciclos").and_then(JsonValue::as_array).map(|a| a.len()), Some(1));
        assert!(v.get("impacto").and_then(|m| m.get("src/a.ts")).is_some());
        assert_eq!(v.get("sha256").and_then(JsonValue::as_str).map(str::len), Some(64));
        assert!(v.get("latenciaUs").and_then(JsonValue::as_u64).is_some());
    }

    #[test]
    fn protocolo_r29_aplicar_y_verificar_parche_seguro_y_redteam() {
        let req_ok = r#"{"cmd":"aplicar_y_verificar_parche","payload":{"archivos":[{"ruta":"src/calc.py","contenidoOriginal":"def f(x):\n    return 1 / x\n","contenidoNuevo":"def f(x):\n    if x == 0:\n        return 0.0\n    return 1 / x\n"}]}}"#;
        let v = json::parse(&procesar_solicitud_json(req_ok)).unwrap();
        assert_eq!(v.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(v.get("seguro"), Some(&JsonValue::Bool(true)));
        assert_eq!(v.get("totalAgregadas").and_then(JsonValue::as_u64), Some(2));
        assert_eq!(v.get("totalEliminadas").and_then(JsonValue::as_u64), Some(0));
        assert_eq!(
            v.get("manifiestoSha256").and_then(JsonValue::as_str).map(str::len),
            Some(64)
        );

        let req_bad = r#"{"cmd":"aplicar_y_verificar_parche","payload":{"archivos":[{"ruta":"../.env","contenidoOriginal":"","contenidoNuevo":"A=1"}]}}"#;
        let vb = json::parse(&procesar_solicitud_json(req_bad)).unwrap();
        assert_eq!(vb.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(vb.get("seguro"), Some(&JsonValue::Bool(false)));
        assert!(vb
            .get("hallazgosSeguridad")
            .and_then(JsonValue::as_array)
            .map(|a| !a.is_empty())
            .unwrap_or(false));
    }

    #[test]
    fn protocolo_r29_torneo_verificado_y_servidor_persistente() {
        let req_torneo = r#"{"cmd":"torneo_verificado","payload":{"participantes":[{"id":"p1","casa":"anthropic","pruebasPasadas":10,"pruebasTotales":10,"calidad":0.95,"latenciaMs":220,"costeUsd":0.004,"seguro":true},{"id":"p2","casa":"google","pruebasPasadas":8,"pruebasTotales":10,"calidad":0.84,"latenciaMs":120,"costeUsd":0.001,"seguro":true},{"id":"p3","casa":"evil","pruebasPasadas":10,"pruebasTotales":10,"calidad":1.0,"latenciaMs":1,"costeUsd":0.0,"seguro":false}],"comparaciones":[{"ganadorId":"p1","perdedorId":"p2","peso":2.0},{"ganadorId":"p3","perdedorId":"p1","peso":5.0}]}}"#;
        let vt = json::parse(&procesar_solicitud_json(req_torneo)).unwrap();
        assert_eq!(vt.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(vt.get("ganadorId").and_then(JsonValue::as_str), Some("p1"));
        assert!(vt.get("consensoPct").and_then(JsonValue::as_f64).unwrap() > 60.0);
        let ranking = vt.get("ranking").and_then(JsonValue::as_array).unwrap();
        assert_eq!(ranking.len(), 3);
        assert_eq!(ranking[2].get("id").and_then(JsonValue::as_str), Some("p3"));
        assert_eq!(ranking[2].get("descalificado"), Some(&JsonValue::Bool(true)));

        // Probar los 3 comandos nuevos en una sesion persistente `--servidor`
        let ndjson = format!(
            "{{\"cmd\":\"ping\"}}\n\
             {req_torneo}\n\
             {{\"cmd\":\"analizar_grafo_codigo\",\"payload\":{{\"archivos\":[{{\"ruta\":\"x.py\",\"contenido\":\"def x(): return 1\"}}]}}}}\n\
             {{\"cmd\":\"aplicar_y_verificar_parche\",\"payload\":{{\"archivos\":[{{\"ruta\":\"x.py\",\"contenidoOriginal\":\"a\\n\",\"contenidoNuevo\":\"b\\n\"}}]}}}}\n"
        );
        let mut cursor = Cursor::new(ndjson.as_bytes());
        let mut salida = Vec::new();
        ejecutar_servidor_ndjson(&mut cursor, &mut salida).unwrap();
        let texto = String::from_utf8(salida).unwrap();
        let lineas: Vec<&str> = texto.lines().collect();
        assert_eq!(lineas.len(), 4);
        for l in lineas {
            let parsed = json::parse(l).unwrap();
            assert_eq!(parsed.get("ok"), Some(&JsonValue::Bool(true)));
        }
    }

    #[test]
    fn protocolo_r29_rechaza_limites_antidos_antes_de_reservar() {
        let too_many_patch: Vec<String> = (0..33)
            .map(|i| format!("{{\"ruta\":\"f{i}.py\",\"contenidoOriginal\":\"\",\"contenidoNuevo\":\"x=1\"}}"))
            .collect();
        let req_patch = format!(
            "{{\"cmd\":\"aplicar_y_verificar_parche\",\"payload\":{{\"archivos\":[{}]}}}}",
            too_many_patch.join(",")
        );
        let vp = json::parse(&procesar_solicitud_json(&req_patch)).unwrap();
        assert_eq!(vp.get("ok"), Some(&JsonValue::Bool(false)));

        let too_many_code: Vec<String> = (0..251)
            .map(|i| format!("{{\"ruta\":\"f{i}.ts\",\"contenido\":\"export const x = 1;\"}}"))
            .collect();
        let req_code = format!(
            "{{\"cmd\":\"analizar_grafo_codigo\",\"payload\":{{\"archivos\":[{}]}}}}",
            too_many_code.join(",")
        );
        let vc = json::parse(&procesar_solicitud_json(&req_code)).unwrap();
        assert_eq!(vc.get("ok"), Some(&JsonValue::Bool(false)));

        let too_many_part: Vec<String> = (0..257)
            .map(|i| format!("{{\"id\":\"p{i}\",\"casa\":\"c\",\"pruebasPasadas\":1,\"pruebasTotales\":1,\"calidad\":0.5,\"latenciaMs\":10,\"costeUsd\":0.0,\"seguro\":true}}"))
            .collect();
        let req_torneo = format!(
            "{{\"cmd\":\"torneo_verificado\",\"payload\":{{\"participantes\":[{}],\"comparaciones\":[]}}}}",
            too_many_part.join(",")
        );
        let vt = json::parse(&procesar_solicitud_json(&req_torneo)).unwrap();
        assert_eq!(vt.get("ok"), Some(&JsonValue::Bool(false)));
    }

    #[test]
    fn protocolo_r30_calcular_telemetria_ui_e2e() {
        let req = r##"{"cmd":"calcular_telemetria_ui","payload":{"pares":[{"id":"texto-principal","frente":"#F6F1EA","fondo":"#120F0D","esGrande":false},{"id":"bajo-contraste","frente":"#2B2623","fondo":"#120F0D","esGrande":false}]}}"##;
        let resp = procesar_solicitud_json(req);
        let v = json::parse(&resp).expect("JSON valido");
        assert_eq!(v.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(v.get("totalPares").and_then(JsonValue::as_u64), Some(2));
        assert_eq!(v.get("aprobadosAa").and_then(JsonValue::as_u64), Some(1));
        assert_eq!(v.get("aprobadosAaa").and_then(JsonValue::as_u64), Some(1));
        assert_eq!(v.get("aprobadosApca").and_then(JsonValue::as_u64), Some(1));
        assert_eq!(v.get("tasaAprobacionPct").and_then(JsonValue::as_f64), Some(50.0));
        assert_eq!(v.get("sha256").and_then(JsonValue::as_str).map(str::len), Some(64));

        let res = v.get("resultados").and_then(JsonValue::as_array).unwrap();
        assert_eq!(res[0].get("aprobadoAaa"), Some(&JsonValue::Bool(true)));
        assert_eq!(res[0].get("sugerenciaFrente"), Some(&JsonValue::Null));
        assert_eq!(res[1].get("aprobadoAa"), Some(&JsonValue::Bool(false)));
        assert!(res[1]
            .get("sugerenciaFrente")
            .and_then(JsonValue::as_str)
            .map(|s| s.starts_with('#') && s.len() == 7)
            .unwrap_or(false));
    }

    #[test]
    fn protocolo_r30_telemetria_rechaza_hex_invalido_y_mas_de_64_pares() {
        let req_bad = r##"{"cmd":"calcular_telemetria_ui","payload":{"pares":[{"id":"malo","frente":"not-a-color","fondo":"#120F0D"}]}}"##;
        let vb = json::parse(&procesar_solicitud_json(req_bad)).unwrap();
        assert_eq!(vb.get("ok"), Some(&JsonValue::Bool(false)));

        let pares_65: Vec<String> = (0..65)
            .map(|i| format!("{{\"id\":\"p{i}\",\"frente\":\"#FFF\",\"fondo\":\"#000\"}}"))
            .collect();
        let req_65 = format!(
            "{{\"cmd\":\"calcular_telemetria_ui\",\"payload\":{{\"pares\":[{}]}}}}",
            pares_65.join(",")
        );
        let v65 = json::parse(&procesar_solicitud_json(&req_65)).unwrap();
        assert_eq!(v65.get("ok"), Some(&JsonValue::Bool(false)));
        assert!(v65
            .get("error")
            .and_then(JsonValue::as_str)
            .unwrap()
            .contains("64"));
    }

    #[test]
    fn protocolo_r30_telemetria_en_servidor_persistente_ndjson() {
        let ndjson = concat!(
            "{\"cmd\":\"ping\"}\n",
            "{\"cmd\":\"calcular_telemetria_ui\",\"payload\":{\"pares\":[{\"id\":\"marfil\",\"frente\":\"#1A1715\",\"fondo\":\"#FAF6F0\",\"esGrande\":false}]}}\n",
            "{\"cmd\":\"calcular_telemetria_ui\",\"payload\":{\"pares\":[{\"id\":\"invalido\",\"frente\":\"#ZZZ\",\"fondo\":\"#000\"}]}}\n",
            "{\"cmd\":\"calcular_telemetria_ui\",\"payload\":{\"pares\":[{\"id\":\"corto\",\"frente\":\"#fff\",\"fondo\":\"#000\",\"esGrande\":true}]}}\n",
        );
        let mut cursor = Cursor::new(ndjson.as_bytes());
        let mut salida = Vec::new();
        ejecutar_servidor_ndjson(&mut cursor, &mut salida).unwrap();
        let texto = String::from_utf8(salida).unwrap();
        let lineas: Vec<&str> = texto.lines().collect();
        assert_eq!(lineas.len(), 4);
        assert_eq!(json::parse(lineas[0]).unwrap().get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(json::parse(lineas[1]).unwrap().get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(json::parse(lineas[2]).unwrap().get("ok"), Some(&JsonValue::Bool(false)));
        assert_eq!(json::parse(lineas[3]).unwrap().get("ok"), Some(&JsonValue::Bool(true)));
    }

    #[test]
    fn protocolo_r31_planificar_dag_paralelo_e2e_y_conflictos() {
        let req = r#"{"cmd":"planificar_dag_paralelo","payload":{"tareas":[{"id":"t1","nombre":"A","dependencias":[],"archivosEscritura":["src/a.ts"],"duracionEstimadaMs":120,"casa":"anthropic"},{"id":"t2","nombre":"B","dependencias":[],"archivosEscritura":["src/b.ts"],"duracionEstimadaMs":200,"casa":"google"},{"id":"t3","nombre":"C","dependencias":["t1","t2"],"archivosEscritura":["src/c.ts"],"duracionEstimadaMs":80,"casa":"deepseek"}],"permitirAutoSerializarConflictos":false}}"#;
        let v = json::parse(&procesar_solicitud_json(req)).expect("DAG JSON valido");
        assert_eq!(v.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(v.get("oleadas").and_then(JsonValue::as_array).map(|a| a.len()), Some(2));
        assert_eq!(v.get("duracionCriticaMs").and_then(JsonValue::as_f64), Some(280.0));
        assert_eq!(v.get("duracionSecuencialMs").and_then(JsonValue::as_f64), Some(400.0));
        assert!(v.get("factorAceleracion").and_then(JsonValue::as_f64).unwrap() > 1.4);
        assert_eq!(v.get("sha256").and_then(JsonValue::as_str).map(str::len), Some(64));

        // Colision de escritura fail-closed cuando permitirAutoSerializarConflictos=false
        let req_col = r#"{"cmd":"planificar_dag_paralelo","payload":{"tareas":[{"id":"a","dependencias":[],"archivosEscritura":["src/x"],"duracionEstimadaMs":50},{"id":"b","dependencias":[],"archivosEscritura":["src/x/y.ts"],"duracionEstimadaMs":50}],"permitirAutoSerializarConflictos":false}}"#;
        let vc = json::parse(&procesar_solicitud_json(req_col)).unwrap();
        assert_eq!(vc.get("ok"), Some(&JsonValue::Bool(false)));
        assert_eq!(
            vc.get("conflictosEscritura").and_then(JsonValue::as_array).map(|a| a.len()),
            Some(1)
        );

        // Con auto-serializacion -> ok:true y 2 oleadas
        let req_auto = r#"{"cmd":"planificar_dag_paralelo","payload":{"tareas":[{"id":"a","dependencias":[],"archivosEscritura":["src/x"],"duracionEstimadaMs":50},{"id":"b","dependencias":[],"archivosEscritura":["src/x/y.ts"],"duracionEstimadaMs":50}],"permitirAutoSerializarConflictos":true}}"#;
        let va = json::parse(&procesar_solicitud_json(req_auto)).unwrap();
        assert_eq!(va.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(va.get("oleadas").and_then(JsonValue::as_array).map(|a| a.len()), Some(2));
        assert_eq!(
            va.get("conflictosResueltos").and_then(JsonValue::as_array).map(|a| a.len()),
            Some(1)
        );
    }

    #[test]
    fn protocolo_r31_dag_rechaza_ciclo_y_tope_128_antes_de_reservar() {
        let req_ciclo = r#"{"cmd":"planificar_dag_paralelo","payload":{"tareas":[{"id":"x","dependencias":["y"]},{"id":"y","dependencias":["x"]}]}}"#;
        let v = json::parse(&procesar_solicitud_json(req_ciclo)).unwrap();
        assert_eq!(v.get("ok"), Some(&JsonValue::Bool(false)));
        assert_eq!(
            v.get("nodosEnCiclo").and_then(JsonValue::as_array).map(|a| a.len()),
            Some(2)
        );

        let tareas_129: Vec<String> = (0..129)
            .map(|i| format!("{{\"id\":\"t{i}\",\"dependencias\":[]}}"))
            .collect();
        let req_129 = format!(
            "{{\"cmd\":\"planificar_dag_paralelo\",\"payload\":{{\"tareas\":[{}]}}}}",
            tareas_129.join(",")
        );
        let v129 = json::parse(&procesar_solicitud_json(&req_129)).unwrap();
        assert_eq!(v129.get("ok"), Some(&JsonValue::Bool(false)));
    }

    #[test]
    fn protocolo_r31_comprimir_contexto_codigo_e2e_y_antidos() {
        let cuerpo_largo = (0..25)
            .map(|i| format!("  const v{i} = x + {i};\\n"))
            .collect::<String>();
        let req = format!(
            "{{\"cmd\":\"comprimir_contexto_codigo\",\"payload\":{{\"consulta\":\"pareto mcts\",\"presupuestoTokens\":256,\"archivos\":[{{\"ruta\":\"src/mcts.ts\",\"contenido\":\"import {{ sha }} from './s.js';\\nexport function ruido(x: number) {{\\n{cuerpo_largo}  return x;\\n}}\\nexport function paretoMcts(xs: number[]) {{\\n  return xs.length;\\n}}\"}}]}}}}"
        );
        let v = json::parse(&procesar_solicitud_json(&req)).expect("compresor JSON valido");
        assert_eq!(v.get("ok"), Some(&JsonValue::Bool(true)));
        assert!(v.get("tokensDespues").and_then(JsonValue::as_u64).unwrap() <= 256);
        assert!(v.get("ahorroTokensPct").and_then(JsonValue::as_f64).unwrap() > 20.0);
        assert!(v
            .get("contextoComprimido")
            .and_then(JsonValue::as_str)
            .unwrap()
            .contains("lineas omitidas"));
        assert_eq!(v.get("sha256").and_then(JsonValue::as_str).map(str::len), Some(64));

        // Presupuesto fuera de rango (< 128) -> ok: false
        let req_bad_budget = r#"{"cmd":"comprimir_contexto_codigo","payload":{"consulta":"x","presupuestoTokens":32,"archivos":[{"ruta":"a.ts","contenido":"export const a = 1;"}]}}"#;
        let vb = json::parse(&procesar_solicitud_json(req_bad_budget)).unwrap();
        assert_eq!(vb.get("ok"), Some(&JsonValue::Bool(false)));

        // Mas de 64 archivos -> ok: false
        let arch_65: Vec<String> = (0..65)
            .map(|i| format!("{{\"ruta\":\"f{i}.ts\",\"contenido\":\"export const x = {i};\"}}"))
            .collect();
        let req_65 = format!(
            "{{\"cmd\":\"comprimir_contexto_codigo\",\"payload\":{{\"consulta\":\"x\",\"presupuestoTokens\":512,\"archivos\":[{}]}}}}",
            arch_65.join(",")
        );
        let v65 = json::parse(&procesar_solicitud_json(&req_65)).unwrap();
        assert_eq!(v65.get("ok"), Some(&JsonValue::Bool(false)));
    }

    #[test]
    fn protocolo_r31_capacidades_10_y_11_en_servidor_persistente() {
        let ndjson = concat!(
            "{\"cmd\":\"ping\"}\n",
            "{\"cmd\":\"planificar_dag_paralelo\",\"payload\":{\"tareas\":[{\"id\":\"a\",\"dependencias\":[],\"duracionEstimadaMs\":50},{\"id\":\"b\",\"dependencias\":[\"a\"],\"duracionEstimadaMs\":70}]}}\n",
            "{\"cmd\":\"comprimir_contexto_codigo\",\"payload\":{\"consulta\":\"ok\",\"presupuestoTokens\":256,\"archivos\":[{\"ruta\":\"a.rs\",\"contenido\":\"pub fn ok() -> bool { true }\"}]}}\n",
        );
        let mut cursor = Cursor::new(ndjson.as_bytes());
        let mut salida = Vec::new();
        ejecutar_servidor_ndjson(&mut cursor, &mut salida).unwrap();
        let texto = String::from_utf8(salida).unwrap();
        let lineas: Vec<&str> = texto.lines().collect();
        assert_eq!(lineas.len(), 3);
        for l in lineas {
            let p = json::parse(l).unwrap();
            assert_eq!(p.get("ok"), Some(&JsonValue::Bool(true)));
        }
    }

    #[test]
    fn protocolo_r32_calcular_esfuerzo_pareto_nube_e2e() {
        let req = r#"{"cmd":"calcular_esfuerzo_pareto_nube","payload":{"nivelEsfuerzo":"profundo","tokensEntrada":8000,"requiereRazonamiento":true,"requiereCodigo":true,"soloNube":true,"modelos":[{"id":"claude-sonnet","nombre":"Claude Sonnet","proveedor":"anthropic","endpointBase":"https://api.anthropic.com/v1","costoEntradaPor1M":3.0,"costoSalidaPor1M":15.0,"costoPensamientoPor1M":15.0,"contextoMax":200000,"salidaMax":32768,"calidadBase":0.95,"latenciaBaseMs":450,"soportaRazonamiento":true,"soportaHerramientas":true,"soportaCodigo":true},{"id":"gemini-2.5-pro","nombre":"Gemini 2.5 Pro","proveedor":"google","endpointBase":"https://generativelanguage.googleapis.com/v1beta","costoEntradaPor1M":1.25,"costoSalidaPor1M":10.0,"costoPensamientoPor1M":10.0,"contextoMax":1000000,"salidaMax":65536,"calidadBase":0.94,"latenciaBaseMs":400,"soportaRazonamiento":true,"soportaHerramientas":true,"soportaCodigo":true},{"id":"deepseek-r1","nombre":"DeepSeek R1","proveedor":"deepseek","endpointBase":"https://api.deepseek.com/v1","costoEntradaPor1M":0.55,"costoSalidaPor1M":2.19,"costoPensamientoPor1M":2.19,"contextoMax":128000,"salidaMax":32768,"calidadBase":0.91,"latenciaBaseMs":520,"soportaRazonamiento":true,"soportaHerramientas":true,"soportaCodigo":true}]}}"#;
        let v = json::parse(&procesar_solicitud_json(req)).expect("esfuerzo JSON valido");
        assert_eq!(v.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(v.get("motor").and_then(JsonValue::as_str), Some("rust-nativo"));
        assert_eq!(v.get("sinGpuLocal"), Some(&JsonValue::Bool(true)));
        assert_eq!(v.get("nivelEsfuerzo").and_then(JsonValue::as_str), Some("profundo"));
        assert!(v.get("ganador").and_then(|g| g.get("id")).is_some());
        assert_eq!(v.get("fallbacks").and_then(JsonValue::as_array).map(|a| a.len()), Some(2));
        assert_eq!(v.get("sha256").and_then(JsonValue::as_str).map(str::len), Some(64));
        assert!(v.get("duracionUs").and_then(JsonValue::as_u64).is_some());
    }

    #[test]
    fn protocolo_r32_esfuerzo_fail_closed_gpu_local_y_servidor_persistente() {
        let req_local = r#"{"cmd":"calcular_esfuerzo_pareto_nube","payload":{"nivelEsfuerzo":"rapido","tokensEntrada":1000,"soloNube":true,"modelos":[{"id":"local-llama","nombre":"Ollama","proveedor":"ollama","endpointBase":"http://127.0.0.1:11434/v1","costoEntradaPor1M":0,"costoSalidaPor1M":0,"costoPensamientoPor1M":0,"contextoMax":32768,"salidaMax":4096,"calidadBase":0.8,"latenciaBaseMs":50,"soportaRazonamiento":false,"soportaHerramientas":true,"soportaCodigo":true,"esLocal":true}]}}"#;
        let vl = json::parse(&procesar_solicitud_json(req_local)).unwrap();
        assert_eq!(vl.get("ok"), Some(&JsonValue::Bool(false)));

        let req_solo_false = r#"{"cmd":"calcular_esfuerzo_pareto_nube","payload":{"nivelEsfuerzo":"rapido","tokensEntrada":1000,"soloNube":false,"modelos":[{"id":"g","nombre":"G","proveedor":"google","endpointBase":"https://generativelanguage.googleapis.com/v1beta","costoEntradaPor1M":0.1,"costoSalidaPor1M":0.4,"costoPensamientoPor1M":0.4,"contextoMax":128000,"salidaMax":8192,"calidadBase":0.85,"latenciaBaseMs":150,"soportaRazonamiento":true,"soportaHerramientas":true,"soportaCodigo":true}]}}"#;
        let vf = json::parse(&procesar_solicitud_json(req_solo_false)).unwrap();
        assert_eq!(vf.get("ok"), Some(&JsonValue::Bool(false)));

        let ndjson = format!(
            "{{\"cmd\":\"ping\"}}\n{req_local}\n{{\"cmd\":\"calcular_esfuerzo_pareto_nube\",\"payload\":{{\"nivelEsfuerzo\":\"rapido\",\"tokensEntrada\":500,\"modelos\":[{{\"id\":\"flash\",\"nombre\":\"Flash\",\"proveedor\":\"google\",\"endpointBase\":\"https://generativelanguage.googleapis.com/v1beta\",\"costoEntradaPor1M\":0.15,\"costoSalidaPor1M\":0.6,\"costoPensamientoPor1M\":0.6,\"contextoMax\":1000000,\"salidaMax\":8192,\"calidadBase\":0.85,\"latenciaBaseMs\":150,\"soportaRazonamiento\":true,\"soportaHerramientas\":true,\"soportaCodigo\":true}}]}}}}\n"
        );
        let mut cursor = Cursor::new(ndjson.as_bytes());
        let mut salida = Vec::new();
        ejecutar_servidor_ndjson(&mut cursor, &mut salida).unwrap();
        let texto = String::from_utf8(salida).unwrap();
        let lineas: Vec<&str> = texto.lines().collect();
        assert_eq!(lineas.len(), 3);
        assert_eq!(json::parse(lineas[0]).unwrap().get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(json::parse(lineas[1]).unwrap().get("ok"), Some(&JsonValue::Bool(false)));
        assert_eq!(json::parse(lineas[2]).unwrap().get("ok"), Some(&JsonValue::Bool(true)));
    }

    #[test]
    fn protocolo_r33_verificar_cadena_recibos_y_presupuesto_e2e() {
        let req_sellar = r#"{"cmd":"verificar_cadena_recibos_y_presupuesto","payload":{"modo":"sellar","presupuestoMaxUsd":0.10,"recibos":[{"id":"rec-1","tipo":"migracion","resumen":"Importacion segura","costoUsd":0.04,"tokens":1200,"enIso":"2026-12-01T19:30:00Z"},{"id":"rec-2","tipo":"desaprendizaje","resumen":"Borrado certificado","costoUsd":0.09,"tokens":300,"enIso":"2026-12-01T19:31:00Z","entidadAfectada":"mem-42"}]}}"#;
        let vs = json::parse(&procesar_solicitud_json(req_sellar)).expect("sellar JSON valido");
        assert_eq!(vs.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(vs.get("motor").and_then(JsonValue::as_str), Some("rust-nativo"));
        assert_eq!(vs.get("cadenaIntacta"), Some(&JsonValue::Bool(true)));
        assert_eq!(vs.get("superaPresupuesto"), Some(&JsonValue::Bool(true)));
        assert_eq!(vs.get("pausaRequerida"), Some(&JsonValue::Bool(true)));
        assert_eq!(vs.get("certificadosDesaprendizaje").and_then(JsonValue::as_u64), Some(1));
        assert_eq!(vs.get("hashRaizCadena").and_then(JsonValue::as_str).map(str::len), Some(64));

        // Verificar la cadena sellada en el mismo formato
        let sellados = vs.get("recibosSellados").unwrap().to_json_string();
        let req_verif = format!(
            r#"{{"cmd":"verificar_cadena_recibos_y_presupuesto","payload":{{"modo":"verificar","presupuestoMaxUsd":1.0,"recibos":{sellados}}}}}"#
        );
        let vv = json::parse(&procesar_solicitud_json(&req_verif)).unwrap();
        assert_eq!(vv.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(vv.get("cadenaIntacta"), Some(&JsonValue::Bool(true)));
        assert_eq!(vv.get("pausaRequerida"), Some(&JsonValue::Bool(false)));
    }

    #[test]
    fn protocolo_r33_recibos_fail_closed_y_servidor_persistente() {
        let req_priv = r#"{"cmd":"verificar_cadena_recibos_y_presupuesto","payload":{"modo":"sellar","recibos":[{"id":"rec-1","tipo":"mision","resumen":"Archivo /home/usuario/secreto.txt","costoUsd":0.01,"tokens":10,"enIso":"2026-12-01T19:30:00Z"}]}}"#;
        let req_neg = r#"{"cmd":"verificar_cadena_recibos_y_presupuesto","payload":{"modo":"sellar","recibos":[{"id":"rec-2","tipo":"mision","resumen":"Negativo","costoUsd":0.01,"tokens":-5,"enIso":"2026-12-01T19:30:00Z"}]}}"#;
        let req_ok = r#"{"cmd":"verificar_cadena_recibos_y_presupuesto","payload":{"modo":"verificar","recibos":[]}}"#;
        let ndjson = format!("{req_priv}\n{req_neg}\n{req_ok}\n");
        let mut cursor = Cursor::new(ndjson.as_bytes());
        let mut salida = Vec::new();
        ejecutar_servidor_ndjson(&mut cursor, &mut salida).unwrap();
        let texto = String::from_utf8(salida).unwrap();
        let lineas: Vec<&str> = texto.lines().collect();
        assert_eq!(lineas.len(), 3);
        assert_eq!(json::parse(lineas[0]).unwrap().get("ok"), Some(&JsonValue::Bool(false)));
        assert_eq!(json::parse(lineas[1]).unwrap().get("ok"), Some(&JsonValue::Bool(false)));
        assert_eq!(json::parse(lineas[2]).unwrap().get("ok"), Some(&JsonValue::Bool(true)));
    }

    #[test]
    fn protocolo_r35_purificar_intencion_voz_e2e() {
        let req = r#"{"cmd":"purificar_intencion_voz","payload":{"transcripcionCruda":"ehh haz una tabla de 3 columnas, no espera, mejor de 5 columnas","idioma":"auto"}}"#;
        let v = json::parse(&procesar_solicitud_json(req)).expect("voz JSON valido");
        assert_eq!(v.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(v.get("motor").and_then(JsonValue::as_str), Some("rust-nativo"));
        assert_eq!(v.get("idiomaDetectado").and_then(JsonValue::as_str), Some("es"));
        assert_eq!(
            v.get("textoLimpio").and_then(JsonValue::as_str),
            Some("Haz una tabla de 5 columnas.")
        );
        assert_eq!(v.get("autocorreccionesAplicadas").and_then(JsonValue::as_u64), Some(1));
        assert_eq!(v.get("intencion").and_then(JsonValue::as_str), Some("crear-artefacto"));
        assert_eq!(v.get("accionIrreversibleDetectada"), Some(&JsonValue::Bool(false)));
        assert_eq!(v.get("sha256").and_then(JsonValue::as_str).map(str::len), Some(64));
    }

    #[test]
    fn protocolo_r35_voz_fail_closed_y_servidor_persistente() {
        let req_priv = r#"{"cmd":"purificar_intencion_voz","payload":{"transcripcionCruda":"abre /home/usuario/secreto.txt"}}"#;
        let req_vacio = r#"{"cmd":"purificar_intencion_voz","payload":{"transcripcionCruda":"   "}}"#;
        let req_irrev = r#"{"cmd":"purificar_intencion_voz","payload":{"transcripcionCruda":"ehh borra la base de datos de produccion ahora"}}"#;
        let ndjson = format!("{req_priv}\n{req_vacio}\n{req_irrev}\n");
        let mut cursor = Cursor::new(ndjson.as_bytes());
        let mut salida = Vec::new();
        ejecutar_servidor_ndjson(&mut cursor, &mut salida).unwrap();
        let texto = String::from_utf8(salida).unwrap();
        let lineas: Vec<&str> = texto.lines().collect();
        assert_eq!(lineas.len(), 3);
        assert_eq!(json::parse(lineas[0]).unwrap().get("ok"), Some(&JsonValue::Bool(false)));
        assert_eq!(json::parse(lineas[1]).unwrap().get("ok"), Some(&JsonValue::Bool(false)));
        let v3 = json::parse(lineas[2]).unwrap();
        assert_eq!(v3.get("ok"), Some(&JsonValue::Bool(true)));
        assert_eq!(v3.get("requiereConfirmacionHumana"), Some(&JsonValue::Bool(true)));
    }
}
