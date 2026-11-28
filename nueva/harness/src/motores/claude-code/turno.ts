// Un turno de Esme hecho por Claude Code: el binario OFICIAL, sin modificar, con la sesión que la persona ya inició con `claude`.
// Misma firma y mismos eventos que los otros bucles (`nucleo/bucle.ts`, `adaptadores/pi/bucle.ts`): el servidor no nota la diferencia.
// Garantiza:
//  - Esme no toca la credencial: el binario la lee de donde la dejó la persona; el entorno sale filtrado (`entornoClaudeCode`).
//  - Cada llamada a herramienta pasa por la MISMA política y la misma aprobación de Esme (gancho PreToolUse registrado en
//    `initialize`, con `onFailure: "block"`: si Esme no contesta, la llamada no se hace).
//  - El binario trabaja dentro de la copia (su carpeta de trabajo) y sus órdenes de Bash corren en SU aislamiento, obligatorio.
//  - Un fallo del plan (cuota), de sesión (hay que entrar con `claude`) o de red se dice con su clase; nunca se da por terminado.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import type { ColaRumbo, CorreccionDeRecibo, Coste, Decision, Evento, Recibo, ResultadoTurno, Sesion, Uso } from "../../contratos/index.js";
import { COSTE_CERO, USO_CERO } from "../../contratos/index.js";
import { fabricaEventos, siguienteTurno } from "../../nucleo/eventos.js";
import { evaluarPermiso, type DependenciasPermisos } from "../../nucleo/permisos.js";
import { buscarEjecutable, lanzadorDirecto, type Lanzador } from "../aislar-motor.js";
import {
  argumentosClaudeCode, esFalloSandboxAnidado, registrarFalloSandboxEnEntorno, resolverModoSandboxClaude,
  type Esfuerzo, type InfoModoSandbox, type ResultadoSondaSandbox,
} from "./argumentos.js";
import { entornoClaudeCode } from "./entorno.js";
import { claseDeErrorAsistente, falloDeResultado, leerLimite, leerUso, type ClaseFallo } from "./limites.js";
import { herramientaDescrita, llamadaDeClaude } from "./permisos.js";
import {
  ID_GANCHO_PREVIO, decisionPermiso, leerLinea, mensajeDeUsuario, peticionControl, peticionInicializar, respuestaControl, respuestaError,
  salidaPreToolUse, textoDe, type Bloque, type Json, type PeticionGancho, type PeticionPermiso, type UsoClaude,
} from "./protocolo.js";

export type DependenciasClaudeCode = DependenciasPermisos & {
  /** Alias («haiku», «sonnet», «opus», «fable») o nombre completo. Sin él, el del plan de la persona. */
  readonly modelo?: string;
  readonly esfuerzo?: Esfuerzo;
  readonly sesion: Sesion;
  /** La copia aislada: carpeta de trabajo del binario. */
  readonly carpeta: string;
  /** Instrucciones de trabajo de Esme: se AÑADEN a las del binario (`--append-system-prompt`), no las sustituyen. */
  readonly sistema?: string;
  /** Ruta del binario (por defecto, `claude` en el PATH). */
  readonly ejecutable?: string;
  readonly lanzador?: Lanzador;
  /** Entorno de partida (por defecto, el del proceso). Siempre pasa por `entornoClaudeCode`. */
  readonly entorno?: NodeJS.ProcessEnv;
  /** Lo que la persona dice con la tarea en marcha: se interrumpe al binario y sigue, en la misma conversación, con eso. */
  readonly rumbo?: ColaRumbo;
  /** Apaga el aislamiento propio de Claude Code para Bash (solo pruebas con el binario de mentira). */
  readonly sinSandboxBash?: boolean;
  /** Sonda inyectable para pruebas deterministas del modo de sandbox anidado. */
  readonly sondaSandbox?: () => Promise<ResultadoSondaSandbox> | ResultadoSondaSandbox;
  /** Observador del modo de sandbox elegido para este turno (deja rastro auditable). */
  readonly alModoSandbox?: (info: InfoModoSandbox) => void;
  /** Lista de secretos a bloquear deterministamente cuando el sandbox interno de Claude se desactiva. */
  readonly secretosBash?: readonly string[];
};

/** El id de conversación de Claude Code que corresponde a una sesión de Esme: siempre el mismo, para poder retomarla. */
export function idDeConversacion(idSesion: string): string {
  const h = createHash("sha256").update(`esme:${idSesion}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Dónde guarda Claude Code la conversación de una carpeta (para saber si hay algo que retomar). */
export function ficheroDeConversacion(carpeta: string, id: string, entorno: NodeJS.ProcessEnv = process.env): string {
  const base = entorno.CLAUDE_CONFIG_DIR ?? path.join(entorno.HOME ?? homedir(), ".claude");
  return path.join(base, "projects", carpeta.replace(/[^a-zA-Z0-9]/g, "-"), `${id}.jsonl`);
}

const NOMBRE_ESME: Readonly<Record<string, string>> = { Read: "leer", Write: "escribir", Edit: "editar", MultiEdit: "editar", NotebookEdit: "editar", Bash: "ejecutar", PowerShell: "ejecutar" };

/** La llamada tal como la enseña Esme: el nombre de siempre y la ruta relativa a la copia. El contenido largo se recorta. */
export function llamadaParaEsme(nombre: string, entrada: Json, carpeta: string): { herramienta: string; parametros: Json } {
  const herramienta = NOMBRE_ESME[nombre] ?? nombre;
  const ruta = typeof entrada.file_path === "string" ? entrada.file_path : typeof entrada.notebook_path === "string" ? entrada.notebook_path : undefined;
  if (ruta !== undefined) {
    const rel = path.isAbsolute(ruta) && (ruta === carpeta || ruta.startsWith(carpeta + path.sep)) ? path.relative(carpeta, ruta) || "." : ruta;
    const contenido = typeof entrada.content === "string" ? { content: entrada.content.length > 4000 ? `${entrada.content.slice(0, 4000)}…` : entrada.content } : {};
    return { herramienta, parametros: { path: rel, ...contenido } };
  }
  if (typeof entrada.command === "string") return { herramienta, parametros: { command: entrada.command } };
  return { herramienta, parametros: entrada };
}

const MOTIVO: Readonly<Record<ClaseFallo, (t: string) => string>> = {
  cuota: (t) => `Tu plan de Claude llegó a su límite (${t}). Tu carpeta no se tocó. Puedes seguir con otra IA o esperar a que se renueve.`,
  sesion: () => "Claude Code no tiene sesión iniciada. Abre una terminal, escribe «claude» y entra con tu cuenta; después vuelve a intentarlo.",
  red: (t) => `Claude no respondió (${t}). Suele ser pasajero: prueba otra vez en un momento.`,
  otro: (t) => t,
};

const usoDe = (u: UsoClaude | undefined): Uso => ({ entrada: u?.input_tokens ?? 0, salida: u?.output_tokens ?? 0, cacheLeida: u?.cache_read_input_tokens ?? 0, cacheEscrita: u?.cache_creation_input_tokens ?? 0 });

export async function* ejecutarTurnoClaudeCode(
  deps: DependenciasClaudeCode,
  tarea: string,
  senal: AbortSignal = new AbortController().signal,
): AsyncGenerator<Evento, Recibo> {
  const turno = siguienteTurno();
  const ev = fabricaEventos(deps.sesion, turno);
  const origen = deps.entorno ?? process.env;
  const entorno = entornoClaudeCode(origen);
  const ejecutable = deps.ejecutable ?? buscarEjecutable("claude", origen.PATH ?? "");
  const modeloDicho = deps.modelo ?? "el de tu plan";

  let coste: Coste = COSTE_CERO;
  let uso: Uso = USO_CERO;
  let llamadasAlModelo = 0;
  let denegaciones = 0;
  const usadas: string[] = [];
  let textoFinal = "";
  let resultado: ResultadoTurno = "completado";
  let error: string | undefined;
  const correcciones: CorreccionDeRecibo[] = [];

  yield ev({ tipo: "turno.inicio", tarea, modelo: modeloDicho });
  deps.sesion.anadir({ tipo: "mensaje", mensaje: { rol: "usuario", texto: tarea } });

  const cerrar = function* (): Generator<Evento, Recibo> {
    yield ev({ tipo: "coste.turno", coste, uso, llamadasAlModelo });
    const punto = deps.sesion.marcarPunto(`fin-turno-${turno}`);
    yield ev({ tipo: "sesion.punto", punto, etiqueta: `fin-turno-${turno}` });
    const recibo: Recibo = { tarea, resultado, textoFinal, herramientasUsadas: usadas, denegaciones, llamadasAlModelo, coste, uso, ...(error ? { error } : {}), ...(correcciones.length > 0 ? { rumbo: correcciones } : {}) };
    yield ev({ tipo: "recibo", recibo });
    return recibo;
  };

  if (!ejecutable) {
    resultado = "error";
    error = "No encuentro Claude Code en esta computadora. Instálalo desde claude.com/code y entra con tu cuenta.";
    return yield* cerrar();
  }

  const lanzador = deps.lanzador ?? lanzadorDirecto;
  const infoSandbox = await resolverModoSandboxClaude({
    ...(deps.sinSandboxBash !== undefined ? { sinSandboxBash: deps.sinSandboxBash } : {}),
    exteriorAislado: lanzador.aislado,
    ...(deps.sondaSandbox ? { sonda: deps.sondaSandbox } : {}),
  });
  try { deps.alModoSandbox?.(infoSandbox); } catch { /* el observador no rompe el turno */ }
  const etiquetaSandbox = `sandbox-claude:${infoSandbox.modo}`;
  const puntoSandbox = deps.sesion.marcarPunto(etiquetaSandbox);
  yield ev({ tipo: "sesion.punto", punto: puntoSandbox, etiqueta: etiquetaSandbox });

  const id = idDeConversacion(deps.sesion.id);
  const hayConversacion = existsSync(ficheroDeConversacion(deps.carpeta, id, entorno));
  const opcionSandbox = infoSandbox.sandboxInternoActivo
    ? undefined
    : infoSandbox.modo === "esme-bwrap-exterior" || infoSandbox.modo === "permisos-deterministas"
      ? ({ enabled: false } as const)
      : (false as const);
  const argv = [
    ejecutable,
    ...argumentosClaudeCode({
      sesion: hayConversacion ? { retomar: id } : { nueva: id },
      ...(deps.modelo ? { modelo: deps.modelo } : {}), ...(deps.esfuerzo ? { esfuerzo: deps.esfuerzo } : {}),
      ...(opcionSandbox !== undefined ? { sandbox: opcionSandbox } : {}),
    }),
    ...(deps.sistema ? ["--append-system-prompt", deps.sistema] : []),
  ];

  let proc;
  try { proc = await lanzador.lanzar({ argv, copia: deps.carpeta, entorno }); }
  catch (e) { resultado = "error"; error = `No se pudo abrir Claude Code: ${(e as Error).message}`; return yield* cerrar(); }

  const alAbortar = () => { void proc.terminar(500); };
  senal.addEventListener("abort", alAbortar, { once: true });
  const escribir = (linea: string) => { try { proc.stdin.write(linea); } catch { /* el binario ya cerró */ } };
  const emitidas = new Set<string>();
  const decididas = new Map<string, Decision>();
  let pedido = 0;
  let acabado = false;
  let esperados = 1; // mensajes de la persona cuyo `result` aún no llegó
  let vigia: ReturnType<typeof setInterval> | undefined;
  const porEntregar: { id: string; texto: string }[] = [];

  /** Decide una llamada con la política y la aprobación de Esme. Una misma llamada se decide una sola vez. */
  const decidir = async function* (nombre: string, entrada: Json, idLlamada: string): AsyncGenerator<Evento, Decision> {
    const ya = decididas.get(idLlamada);
    if (ya) return ya;
    const l = llamadaDeClaude(nombre, entrada, deps.carpeta, {
      home: entorno.HOME ?? homedir(),
      ...(deps.secretosBash ? { secretos: deps.secretosBash } : {}),
    });
    if (!emitidas.has(idLlamada)) { emitidas.add(idLlamada); yield ev({ tipo: "herramienta.llamada", idLlamada, ...llamadaParaEsme(nombre, entrada, deps.carpeta) }); }
    if (infoSandbox.bloqueoSecretosEstricto && l.secretoBloqueado) {
      const d: Decision = {
        accion: "denegar",
        perfil: "solo-lectura",
        motivo: `bloqueado por Esme (${infoSandbox.modo}): acceso prohibido a secreto protegido (${l.secretoBloqueado})`,
      };
      yield ev({ tipo: "permiso.decision", idLlamada, herramienta: l.herramienta, decision: d, resueltoPor: "politica" });
      decididas.set(idLlamada, d);
      denegaciones++;
      return d;
    }
    const permiso = evaluarPermiso(deps, herramientaDescrita(l), entrada, idLlamada, { carpeta: deps.carpeta, turno }, ev, senal, l.rutas);
    let x = await permiso.next();
    while (!x.done) { yield x.value; x = await permiso.next(); }
    const d = x.value.decision;
    decididas.set(idLlamada, d);
    if (d.accion === "permitir") usadas.push(NOMBRE_ESME[nombre] ?? nombre); else denegaciones++;
    return d;
  };

  try {
    const plazoS = Math.ceil((deps.plazoAprobacionMs ?? 120_000) / 1000) + 30;
    escribir(peticionControl(`esme-${++pedido}`, peticionInicializar(plazoS)));
    // Cuánto queda del plan: se le pregunta al propio programa (no llama a ningún modelo). Si no lo sabe decir, no pasa nada.
    const idUso = `esme-${++pedido}`;
    escribir(peticionControl(idUso, { subtype: "get_usage" }));
    escribir(mensajeDeUsuario(tarea));
    // Hablarle mientras trabaja: se interrumpe lo que hace y se le manda lo dicho como mensaje nuevo de la MISMA conversación.
    // Cada mensaje acaba en su propio `result`: el turno de Esme termina cuando ha llegado el del último.
    vigia = setInterval(() => {
      const dichos = deps.rumbo?.tomar() ?? [];
      if (dichos.length === 0 || acabado) return;
      escribir(peticionControl(`esme-${++pedido}`, { subtype: "interrupt" }));
      escribir(mensajeDeUsuario(dichos.map((d) => d.texto).join("\n\n")));
      esperados++;
      porEntregar.push(...dichos);
    }, 300);

    for await (const cruda of createInterface({ input: proc.stdout, crlfDelay: Infinity })) {
      const m = leerLinea(cruda);
      if (!m) continue;
      for (const d of porEntregar.splice(0)) {
        const paso = usadas.length + denegaciones;
        deps.sesion.anadir({ tipo: "mensaje", mensaje: { rol: "usuario", texto: d.texto } });
        correcciones.push({ id: d.id, paso, texto: d.texto });
        yield ev({ tipo: "rumbo.entregado", id: d.id, texto: d.texto, paso });
      }
      if (m.type === "system") {
        if (m.subtype === "api_retry") yield ev({ tipo: "modelo.reintento", intento: m.attempt ?? 1, maximo: m.max_retries ?? 1, esperaMs: m.retry_delay_ms ?? 0, clase: m.error_status === 429 || m.error_status === 529 ? "limite" : "red", error: m.error ?? "", coste: COSTE_CERO });
      } else if (m.type === "assistant") {
        if (m.parent_tool_use_id) continue; // lo de un subagente no se cuenta aquí (y Esme no ofrece subagentes)
        if (m.error) { const c = claseDeErrorAsistente(m.error); resultado = "error"; error = MOTIVO[c](m.error); if (c === "cuota") yield ev({ tipo: "modelo.corte", clase: "cuota", error: m.error, relevo: true }); }
        llamadasAlModelo++;
        const bloques: readonly Bloque[] = m.message.content ?? [];
        const texto = bloques.filter((b) => b.type === "text" && typeof b.text === "string").map((b) => b.text).join("").trim();
        if (texto) { textoFinal = texto; deps.sesion.anadir({ tipo: "mensaje", mensaje: { rol: "asistente", texto, llamadas: [] } }); yield ev({ tipo: "modelo.texto", texto }); }
        for (const b of bloques) if (b.type === "tool_use" && b.id && b.name && !emitidas.has(b.id)) { emitidas.add(b.id); yield ev({ tipo: "herramienta.llamada", idLlamada: b.id, ...llamadaParaEsme(b.name, b.input ?? {}, deps.carpeta) }); }
      } else if (m.type === "user") {
        if (m.parent_tool_use_id || typeof m.message.content === "string") continue;
        for (const b of m.message.content ?? []) if (b.type === "tool_result" && b.tool_use_id) {
          const salida = textoDe(b.content);
          if (b.is_error && infoSandbox.sandboxInternoActivo && esFalloSandboxAnidado(salida)) {
            registrarFalloSandboxEnEntorno(salida);
          }
          yield ev({ tipo: "herramienta.resultado", idLlamada: b.tool_use_id, ok: !b.is_error, salida });
        }
      } else if (m.type === "rate_limit_event") {
        const l = leerLimite(m.rate_limit_info);
        // Lo que queda del plan, a la vista: lo dice el propio programa en cada turno.
        yield ev({ tipo: "plan.ventana", proveedor: "claude", ventana: l.ventana ?? "plan", estado: l.estado, ...(l.usado !== undefined ? { usado: l.usado } : {}), ...(l.renueva !== undefined ? { renueva: l.renueva } : {}) });
        if (l.estado === "cortado") yield ev({ tipo: "modelo.corte", clase: "cuota", error: `límite ${l.ventana ?? "del plan"}`, relevo: true });
      } else if (m.type === "control_response") {
        if (m.response.request_id === idUso && m.response.subtype === "success" && m.response.response) {
          for (const [ventana, v] of Object.entries(leerUso(m.response.response).ventanas)) {
            if (v.usado === null) continue;
            yield ev({ tipo: "plan.ventana", proveedor: "claude", ventana, estado: v.usado >= 1 ? "cortado" : v.usado >= 0.8 ? "aviso" : "permitido", usado: v.usado, ...(v.renueva !== null ? { renueva: v.renueva } : {}) });
          }
        }
      } else if (m.type === "control_request") {
        const r = m.request;
        if (r.subtype === "hook_callback" && (r as PeticionGancho).callback_id === ID_GANCHO_PREVIO) {
          const g = r as PeticionGancho;
          const nombre = typeof g.input.tool_name === "string" ? g.input.tool_name : "";
          const idLlamada = (typeof g.input.tool_use_id === "string" && g.input.tool_use_id) || g.tool_use_id || m.request_id;
          const d = yield* decidir(nombre, (g.input.tool_input as Json | undefined) ?? {}, idLlamada);
          escribir(respuestaControl(m.request_id, salidaPreToolUse(d.accion === "permitir", d.motivo)));
        } else if (r.subtype === "can_use_tool") {
          const p = r as PeticionPermiso;
          const d = yield* decidir(p.tool_name, p.input, p.tool_use_id ?? m.request_id);
          escribir(respuestaControl(m.request_id, decisionPermiso(d.accion === "permitir" ? { permitir: true, entrada: p.input } : { permitir: false, motivo: d.motivo })));
        } else {
          escribir(respuestaError(m.request_id, `Esme no atiende esta petición: ${r.subtype}`)); // falla cerrado
        }
      } else if (m.type === "result") {
        if (--esperados > 0) continue; // era el final de lo interrumpido: sigue con lo que dijo la persona
        acabado = true;
        uso = usoDe(m.usage);
        // Con la suscripción no se cobra por tarea: `total_cost_usd` es lo que habría costado por la API. No se presenta como gasto.
        deps.sesion.anadir({ tipo: "uso", uso, coste: COSTE_CERO });
        if (!textoFinal && typeof m.result === "string" && m.result.trim() && !m.is_error) { textoFinal = m.result.trim(); yield ev({ tipo: "modelo.texto", texto: textoFinal }); }
        const f = falloDeResultado(m);
        if (f && resultado !== "error") { resultado = "error"; error = MOTIVO[f.clase](f.texto); if (f.clase === "cuota") yield ev({ tipo: "modelo.corte", clase: "cuota", error: f.texto, relevo: true }); }
        break;
      }
    }
  } catch (e) {
    if (resultado !== "error") { resultado = "error"; error = `Se cortó la conversación con Claude Code: ${(e as Error).message}`; }
  } finally {
    clearInterval(vigia);
    senal.removeEventListener("abort", alAbortar);
    await proc.terminar(acabado ? 1500 : 300);
  }

  if (senal.aborted) resultado = "cancelado";
  else if (!acabado && resultado !== "error") {
    const cola = proc.stderr().trim().split("\n").slice(-3).join(" ").slice(0, 300);
    resultado = "error";
    error = /not logged in|\/login|authentication/i.test(cola) ? MOTIVO.sesion("") : `Claude Code se cerró sin terminar${cola ? `: ${cola}` : "."}`;
  }
  return yield* cerrar();
}
