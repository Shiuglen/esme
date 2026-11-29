// El estado de la cara: todo sale de los eventos del harness (que se reenvían sin huecos al reconectar) y de unas pocas llamadas.
// Un solo almacén; los componentes lo leen con `useEsme(selector)`.
import { useSyncExternalStore } from "react";
import { ClienteEsme, type EstadoConexion } from "./cliente";
import { guardar, leer } from "./ajustes";
import type { Entorno, Evento, ModeloInfo, Notificacion, ReciboVerificacion, RespuestaAprobacion } from "./tipos";

export type Aprob = { id: string; sesion: string; idLlamada: string; herramienta: string; orden?: string; motivo: string; perfil: string; red: boolean; prefijo?: string[]; respuestasPosibles: RespuestaAprobacion[]; vence: number; en: number };
export type Llamada = { id: string; nombre: string; parametros: any; en: number; ok?: boolean; salida?: string };
export type Sesion = {
  id: string; tarea: string; modelo: string; estado: string; creada: number; actualizada: number; inicio?: number; fin?: number;
  textos: string[]; llamadas: Llamada[]; ficheros: string[]; coste: number; fichas: number; verificacion?: ReciboVerificacion;
  puntos: { punto: string; etiqueta: string; en: number }[]; aprobaciones: Aprob[]; corte?: { error: string; relevo: boolean };
  /** El bucle cerrado: la comprobación no pasó y Esme se lo devolvió sola a la IA. */
  arreglo?: Arreglo;
  reintento?: string; cola: { id: string; texto: string; modo: string }[]; padre?: string; hijas: string[]; configurada?: string; error?: string;
  /** La conversación entera, en orden. */
  hilo: Paso[];
};
/**
 * Un momento de la conversación de un encargo, en el orden en que pasó: lo que pediste, lo que la IA hizo y dijo, lo que Esme
 * comprobó y cómo acabó. La vista de trabajo pinta esto tal cual; nada se reordena ni se resume aquí.
 */
export type Paso =
  | { t: "pedido"; en: number; texto: string; de: "tu" | "esme"; modelo: string }
  | { t: "nota"; en: number; texto: string }
  | { t: "accion"; en: number; id: string; nombre: string; parametros: any; ok?: boolean; salida?: string }
  | { t: "texto"; en: number; texto: string }
  | { t: "reintento"; en: number; intento: number; maximo: number; clase: string }
  | { t: "comprobacion"; en: number; recibo: ReciboVerificacion }
  | { t: "arreglo"; en: number; intento: number; de: number; fallan: string[] }
  | { t: "arreglo-fin"; en: number; resultado: string; intentos: number; motivo: string }
  | { t: "cierre"; en: number; estado: string; motivo?: string };
export type Arreglo = { intento: number; de: number; fallan: string[]; fin?: { resultado: "comprobado" | "comprobado-con-aviso" | "atascado" | "sin-comprobar" | "interrumpido"; intentos: number; motivo: string } };
export type PasoCrecer = { tipo: string; en: number; [k: string]: any };
export type RunCrecer = { id: number; peticion: string; pasos: PasoCrecer[]; fin?: "guardado" | "descartado" | "nada" };
export type Grupo = { id: string; tarea: string; carpeta: string; sesiones: string[]; creado: number };
export type Aviso = { id: number; texto: string; tipo: "info" | "error" };
export type Foco = { tipo: "sesion" | "grupo"; id: string } | null;
export type Pantalla = "pedir" | "encargos" | "ias" | "tienda" | "tu" | "trabajo";
export type Plantilla = { id: string; nombre: string; ias: string[]; recetas: { nombre: string; tarea: string }[]; comprobacion: string };

/** Lo que queda del plan de la persona, por proveedor y por ventana, tal como lo dijo su programa oficial. */
export type Planes = Record<string, Record<string, { ventana: string; estado: "permitido" | "aviso" | "cortado"; usado?: number; renueva?: number; en: number }>>;
export type Estado = {
  conexion: EstadoConexion; sesiones: Map<string, Sesion>; crecer: RunCrecer[]; modelos: ModeloInfo[]; sugerido: string | null; escalera: string[];
  info: any; entorno: Entorno | null; grupos: Grupo[]; meta: Record<string, { carpeta: string }>; foco: Foco; avisos: Aviso[]; pantalla: Pantalla;
  elegidas: string[]; carpeta: string; visto: number; plantilla: Plantilla | null; pendienteInstalacion: PendienteInstalacion | null; crecerPara: string | null;
  buscarTienda: string; abrirEncargo: string | null; paleta: boolean; necesitaAbierta: boolean;
  /** El encargo abierto en la vista de trabajo. */
  trabajo: string | null;
  planes: Planes;
};
export type PendienteInstalacion = { id: string; nombre: string; permisos: number };

const E: Estado = {
  conexion: "conectando", sesiones: new Map(), crecer: [], modelos: [], sugerido: null, escalera: [], info: null, entorno: null,
  grupos: leer<Grupo[]>("grupos", []), meta: leer("meta", {}), foco: null, avisos: [], pantalla: "pedir", elegidas: [], carpeta: leer("carpeta", ""),
  visto: leer("visto", 0), plantilla: leer<Plantilla | null>("plantilla", null), pendienteInstalacion: null, crecerPara: null,
  buscarTienda: "", abrirEncargo: null, paleta: false, necesitaAbierta: false, trabajo: null, planes: {},
};
export const estado = (): Estado => E;

let version = 0;
const oyentes = new Set<() => void>();
let programado = false;
export function notificar(): void {
  version++;
  if (programado) return;
  programado = true;
  queueMicrotask(() => { programado = false; for (const f of [...oyentes]) f(); });
}
const suscribir = (f: () => void) => { oyentes.add(f); return () => { oyentes.delete(f); }; };
export function useEsme<T>(sel: (e: Estado) => T): T {
  useSyncExternalStore(suscribir, () => version);
  return sel(E);
}
export const cambiar = (f: (e: Estado) => void): void => { f(E); notificar(); };

/** Los finales que la conversación cuenta con sus palabras (un «terminada» lo cuenta la comprobación). */
const CIERRES = ["error", "cancelada", "cortada", "aplicada", "descartada"];
const TERMINALES = ["terminada", "cancelada", "cortada", "error", "aplicada", "descartada", "cerrada"];
export const enMarcha = (s: Sesion) => s.estado === "en-marcha" || s.estado === "creando";
export const hayCopia = (s: Sesion) => !["aplicada", "descartada", "cerrada", "creando"].includes(s.estado) && s.estado !== "en-marcha";
const nueva = (id: string, en: number): Sesion => ({ id, tarea: "", modelo: "", estado: "creando", creada: en, actualizada: en, textos: [], llamadas: [], ficheros: [], coste: 0, fichas: 0, puntos: [], aprobaciones: [], cola: [], hijas: [], hilo: [] });
export const sesionDe = (id: string): Sesion => { let s = E.sesiones.get(id); if (!s) { s = nueva(id, Date.now()); E.sesiones.set(id, s); } return s; };

/** Un evento del harness entra en el estado. Idempotente por `seq` (lo garantiza el cliente). */
export function ingerir(n: Notificacion): void {
  const e: Evento = n.evento;
  if (n.sesion === "crecer") { ingerirCrecer(e); notificar(); return; }
  let s = E.sesiones.get(n.sesion);
  if (!s) { s = nueva(n.sesion, e.en); E.sesiones.set(n.sesion, s); }
  if (n.seq === 1) s.creada = e.en;
  s.actualizada = Math.max(s.actualizada, e.en);
  switch (e.tipo) {
    case "tarea.estado":
      s.estado = e.estado;
      if (e.estado === "en-marcha") { s.inicio ??= e.en; if (e.modelo) s.modelo = e.modelo; s.corte = undefined; s.reintento = undefined; }
      if (TERMINALES.includes(e.estado)) { if (e.estado !== "aplicada" && e.estado !== "descartada") s.fin = e.en; s.aprobaciones = []; }
      if (e.estado === "error" && e.motivo) s.error = e.motivo;
      if (CIERRES.includes(e.estado)) { const u = s.hilo.at(-1); if (!(u?.t === "cierre" && u.estado === e.estado)) s.hilo.push({ t: "cierre", en: e.en, estado: e.estado, ...(e.motivo ? { motivo: e.motivo } : {}) }); }
      break;
    case "turno.inicio": {
      if (!s.tarea) s.tarea = e.tarea; if (!s.modelo) s.modelo = e.modelo;
      if (s.arreglo?.fin) s.arreglo = undefined; // un turno nuevo tras un bucle acabado empieza de cero
      // El turno que sigue a un «arreglo» lo pidió Esme (le devolvió el fallo a la IA), no la persona.
      const deEsme = s.hilo.at(-1)?.t === "arreglo";
      if (!deEsme) { s.verificacion = undefined; s.error = undefined; } // lo comprobado antes era de otra petición
      s.hilo.push({ t: "pedido", en: e.en, texto: e.tarea, de: deEsme ? "esme" : "tu", modelo: e.modelo });
      break;
    }
    case "herramienta.llamada": {
      s.llamadas.push({ id: e.idLlamada, nombre: e.herramienta, parametros: e.parametros, en: e.en });
      if (!s.hilo.some((x) => x.t === "accion" && x.id === e.idLlamada)) s.hilo.push({ t: "accion", en: e.en, id: e.idLlamada, nombre: e.herramienta, parametros: e.parametros });
      const p = (e.parametros as any)?.path ?? (e.parametros as any)?.file_path;
      if ((e.herramienta === "escribir" || e.herramienta === "editar") && typeof p === "string" && !s.ficheros.includes(p)) s.ficheros.push(p);
      break;
    }
    case "herramienta.resultado": {
      const l = s.llamadas.find((x) => x.id === e.idLlamada); if (l) { l.ok = e.ok; l.salida = e.salida; }
      const i = s.hilo.findIndex((x) => x.t === "accion" && x.id === e.idLlamada);
      if (i >= 0) s.hilo[i] = { ...(s.hilo[i] as Extract<Paso, { t: "accion" }>), ok: e.ok, salida: e.salida }; // objeto nuevo: la vista lo nota
      break;
    }
    case "aprobacion-pedida": if (!s.aprobaciones.some((a) => a.id === e.id)) s.aprobaciones.push({ id: e.id, sesion: s.id, idLlamada: e.idLlamada, herramienta: e.herramienta, orden: e.orden, motivo: e.motivo, perfil: e.perfil, red: e.red, prefijo: e.prefijo, respuestasPosibles: e.respuestasPosibles, vence: e.vence, en: e.en }); break;
    case "aprobacion-respondida": s.aprobaciones = s.aprobaciones.filter((a) => a.id !== e.id); break;
    case "modelo.texto": s.textos.push(e.texto); s.hilo.push({ t: "texto", en: e.en, texto: e.texto }); break;
    case "coste.turno": s.coste += e.coste?.total ?? 0; s.fichas += (e.uso?.entrada ?? 0) + (e.uso?.salida ?? 0); break;
    case "sesion.punto": s.puntos.push({ punto: e.punto, etiqueta: e.etiqueta, en: e.en }); break;
    case "verificacion.recibo": s.verificacion = e.recibo; s.hilo.push({ t: "comprobacion", en: e.en, recibo: e.recibo }); break;
    case "arreglo.intento": s.arreglo = { intento: e.intento, de: e.de, fallan: e.fallan ?? [] }; s.hilo.push({ t: "arreglo", en: e.en, intento: e.intento, de: e.de, fallan: e.fallan ?? [] }); break;
    case "arreglo.fin": s.hilo.push({ t: "arreglo-fin", en: e.en, resultado: e.resultado, intentos: e.intentos, motivo: e.motivo }); s.arreglo = { intento: e.intentos, de: s.arreglo?.de ?? e.intentos, fallan: s.arreglo?.fallan ?? [], fin: { resultado: e.resultado, intentos: e.intentos, motivo: e.motivo } }; break;
    case "modelo.corte": s.corte = { error: e.error, relevo: e.relevo }; break;
    case "plan.ventana": { const de = (E.planes[e.proveedor] ??= {}); const antes = de[e.ventana]; if (!antes || antes.en <= e.en) de[e.ventana] = { ventana: e.ventana, estado: e.estado, ...((e.usado ?? antes?.usado) !== undefined ? { usado: (e.usado ?? antes?.usado) as number } : {}), ...((e.renueva ?? antes?.renueva) !== undefined ? { renueva: (e.renueva ?? antes?.renueva) as number } : {}), en: e.en }; break; }
    case "modelo.reintento": { const u = s.hilo.at(-1); const r: Paso = { t: "reintento", en: e.en, intento: e.intento, maximo: e.maximo, clase: e.clase }; if (u?.t === "reintento") s.hilo[s.hilo.length - 1] = r; else s.hilo.push(r); } s.reintento = `Reintentando (${e.intento}/${e.maximo}): ${e.clase === "limite" ? "límite del proveedor" : "fallo de red"}`; break;
    case "rumbo.encolado": s.cola.push({ id: e.id, texto: e.texto, modo: e.modo }); break;
    case "rumbo.entregado": s.cola = s.cola.filter((x) => x.id !== e.id); s.hilo.push({ t: "nota", en: e.en, texto: e.texto }); break;
    case "rumbo.quitado": s.cola = s.cola.filter((x) => !e.ids.includes(x.id)); break;
    case "sesion.configurada": s.configurada = e.modelo; break;
    case "sesion.bifurcada": if (e.hija === s.id) s.padre = e.padre; else if (!s.hijas.includes(e.hija)) s.hijas.push(e.hija); break;
    case "recibo": if (e.recibo?.error) s.error = e.recibo.error; break;
  }
  if (TERMINALES.includes(e.tipo === "tarea.estado" ? e.estado : "")) pedirRefrescoModelos();
  notificar();
}

function ingerirCrecer(e: Evento): void {
  if (e.tipo === "crecer.buscando") E.crecer.push({ id: E.crecer.length + 1, peticion: e.peticion, pasos: [] });
  const run = E.crecer.at(-1);
  if (!run) return;
  run.pasos.push(e as PasoCrecer);
  if (e.tipo === "crecer.guardado") run.fin = "guardado";
  else if (e.tipo === "crecer.descartado") run.fin = "descartado";
}

// ---- Cliente y llamadas --------------------------------------------------------------------------------------------
let _cliente: ClienteEsme | undefined;
export const cliente = (): ClienteEsme => { if (!_cliente) throw new Error("la cara aún no está conectada"); return _cliente; };
let refrescoModelos: ReturnType<typeof setTimeout> | undefined;
function pedirRefrescoModelos() { clearTimeout(refrescoModelos); refrescoModelos = setTimeout(() => { void cargarModelos(); }, 400); }

/** Los proveedores con clave puesta en el entorno (solo sus nombres). */
export const conClave = (e: Entorno | null): string[] => e?.clavesPuestas ?? (e?.clavePuesta ? ["deepseek"] : []);

export async function cargarModelos(): Promise<void> {
  try {
    const r = await cliente().llamar("modelo.listar", { limite: 8 });
    let base: ModeloInfo[] = r.modelos.filter((m: ModeloInfo) => !m.proveedor);
    // Si DeepSeek ya tiene clave en el entorno de quien lanzó Esme, entra de verdad (la cara nunca la lee ni la pide).
    // Entran de verdad las IAs cuya clave ya está en el entorno de quien lanzó Esme (la cara nunca la lee ni la pide).
    for (const prov of conClave(E.entorno)) {
      // De OpenRouter se enseñan los modelos gratuitos: la primera prueba real no tiene por qué costar nada.
      const d = await cliente().llamar("modelo.listar", { buscar: prov === "openrouter" ? ":free" : `${prov}/`, limite: 6 }).catch(() => undefined);
      base = [...base, ...((d?.modelos ?? []) as ModeloInfo[]).filter((m) => m.proveedor === prov)];
    }
    // Claude por su programa oficial (Claude Code con tu cuenta): el servidor lo ofrece solo si está instalado.
    const cc = await cliente().llamar("modelo.listar", { buscar: "claude-code/", limite: 6 }).catch(() => undefined);
    base = [...base, ...((cc?.modelos ?? []) as ModeloInfo[]).filter((m) => m.proveedor === "claude-code")];
    // Otras IAs por el OpenCode oficial de la persona (DeepSeek gratis, y Grok o Gemini si los tiene en su cuenta de OpenCode).
    const oc = await cliente().llamar("modelo.listar", { buscar: "opencode-cli/", limite: 8 }).catch(() => undefined);
    base = [...base, ...((oc?.modelos ?? []) as ModeloInfo[]).filter((m) => m.proveedor === "opencode-cli")];
    // Una IA ya usada sale dos veces (por su historial y por el catálogo de su proveedor): se queda la del catálogo, que trae más datos.
    const porId = new Map<string, ModeloInfo>();
    for (const m of base) if (!porId.has(m.id) || m.proveedor) porId.set(m.id, m);
    base = [...porId.values()];
    cambiar((e) => { e.modelos = base; e.sugerido = r.sugerido; e.escalera = r.escalera; if (e.elegidas.length === 0 && base[0]) e.elegidas = [r.sugerido ?? base[0].id]; });
  } catch { /* el harness aún no contesta: se reintenta al reconectar */ }
}

export function conectarHarness(url: string, WS?: typeof WebSocket): ClienteEsme {
  _cliente?.cerrar();
  _cliente = new ClienteEsme({
    url, WS,
    alEvento: ingerir,
    alEstado: (c) => { cambiar((e) => { e.conexion = c; }); if (c === "lista") { void cargarModelos(); void cliente().llamar("servidor.info").then((i) => cambiar((e) => { e.info = i; })).catch(() => undefined); } },
  });
  return _cliente;
}
export async function cargarEntorno(): Promise<void> {
  try { const r = await fetch("/api/entorno"); if (r.ok) { const j = (await r.json()) as Entorno; cambiar((x) => { x.entorno = j; }); } } catch { /* sin puente */ }
}
/** Abre un encargo en la vista de trabajo. */
export const abrirTrabajo = (id: string): void => { cambiar((e) => { e.trabajo = id; e.pantalla = "trabajo"; e.foco = null; e.abrirEncargo = null; }); };
export const poner = <K extends keyof Estado>(k: K, v: Estado[K]): void => { cambiar((e) => { e[k] = v; }); };

export function avisar(texto: string, tipo: Aviso["tipo"] = "info"): void {
  const id = Date.now() + Math.random();
  cambiar((e) => { e.avisos = [...e.avisos, { id, texto, tipo }].slice(-4); });
  setTimeout(() => cambiar((e) => { e.avisos = e.avisos.filter((a) => a.id !== id); }), tipo === "error" ? 9000 : 5000);
}
export function marcarVisto(): void { const t = Date.now(); E.visto = t; guardar("visto", t); }
export const guardarMeta = () => guardar("meta", E.meta);
export const guardarGrupos = () => guardar("grupos", E.grupos);
