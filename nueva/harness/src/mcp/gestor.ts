// Gestor de servidores MCP (paso 6C): conecta servidores (stdio DENTRO del aislamiento, o HTTP), enseña sus herramientas al modelo
// según su estado y mide lo que pesan.
//  - Tres estados por herramienta: «cargada» (su esquema va en cada llamada al modelo), «diferida» (no va hasta que el modelo la pide
//    con `mcp_buscar` y `mcp_cargar`) y «excluida» (el modelo no sabe que existe: ni se lista, ni se busca, ni se carga).
//  - Gasto visible: fichas que pesa cada servidor y cada herramienta y las que se ahorran por no enviar lo diferido.
//  - Tope de salida por herramienta: lo que lo supera NO entra entero en el historial; se guarda en disco y queda una vista previa.
//  - Cada herramienta MCP declara sus `efectos` (solo lectura si el servidor lo anuncia; si no, escribir y, con red, red).
// Idea: herramientas diferidas y `exclude` de Kimi Code (MIT), Goose y Continue; salidas fuera del historial con vista previa de Qwen
// Code (Apache-2.0). Código propio.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { AislamientoBwrap } from "../aislamiento/bwrap.js";
import { lanzarAislado, type ProcesoAislado } from "../aislamiento/larga.js";
import type { Decision, Efecto, Herramienta, LlamadaEvaluable, Politica, ReglaRecordada, ContextoPolitica } from "../contratos/index.js";
import { estimarFichas } from "../nucleo/compactar.js";
import { ClienteMcp, transporteHttp, transporteStdio, type HerramientaMcp } from "./cliente.js";
import { pareceOrden } from "./ordenes.js";

export type EstadoHerramienta = "cargada" | "diferida" | "excluida";
export type TransporteDef =
  | { readonly tipo: "stdio"; readonly argv: readonly string[]; readonly carpeta?: string; readonly lecturaExtra?: readonly string[]; readonly red?: boolean; /** Las ÚNICAS variables que recibe. */ readonly entorno?: Readonly<Record<string, string>>; /** Carpetas que no debe ver. */ readonly ocultar?: readonly string[]; /** Ruta fija (bajo /tmp) donde ve su carpeta. */ readonly montarEn?: string }
  | { readonly tipo: "http"; readonly url: string; readonly cabeceras?: Readonly<Record<string, string>> };

export type DefServidorMcp = {
  readonly id: string;
  readonly transporte: TransporteDef;
  /** Estado por defecto de sus herramientas (por defecto «diferida»). */
  readonly modo?: EstadoHerramienta;
  readonly estados?: Readonly<Record<string, EstadoHerramienta>>;
  readonly efectos?: Readonly<Record<string, readonly Efecto[]>>;
  readonly topeSalida?: number;
  /** HOME de la persona, que el proceso no debe ver. */
  readonly home?: string;
  readonly plazoMs?: number;
  /** Lo escrito por un modelo (lo creado): una herramienta cuyo nombre, descripción o esquema da órdenes al modelo queda EXCLUIDA. */
  readonly filtrarOrdenes?: boolean;
};

export type OpcionesGestor = {
  readonly aislamiento?: AislamientoBwrap;
  /** Carpeta donde van las salidas que superan el tope. */
  readonly salidas: string;
  readonly topeSalidaPorDefecto?: number;
};

export type GastoHerramienta = { readonly nombre: string; readonly estado: EstadoHerramienta; readonly fichas: number };
export type GastoServidor = { readonly servidor: string; readonly fichasEnviadas: number; readonly fichasNoEnviadas: number; readonly herramientas: readonly GastoHerramienta[] };

type Entrada = { mcp: HerramientaMcp; nombre: string; estado: EstadoHerramienta; fichas: number; herramienta: Herramienta<never>; soloLectura: boolean };
type Servidor = { def: DefServidorMcp; cliente: ClienteMcp; proceso?: ProcesoAislado; entradas: Map<string, Entrada> };

export const TOPE_SALIDA_POR_DEFECTO = 8000;
/** Lo más que ocupa la descripción de una herramienta MCP en el contexto, y su esquema de parámetros. */
export const TOPE_DESCRIPCION = 4000;
export const TOPE_ESQUEMA = 16_000;
const nombreSeguro = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_");
export const nombreMcp = (servidor: string, herramienta: string) => `mcp__${nombreSeguro(servidor)}__${nombreSeguro(herramienta)}`.slice(0, 64);
export const esHerramientaMcp = (nombre: string) => nombre.startsWith("mcp__");
const fichasDe = (h: { nombre: string; descripcion: string; parametros: unknown }) => estimarFichas(JSON.stringify({ name: h.nombre, description: h.descripcion, parameters: h.parametros }));

/** Corta una salida enorme: lo entero va a disco y al historial solo una vista previa (principio y final) con la ruta. */
export function recortarSalida(texto: string, tope: number, carpeta: string): { texto: string; recortada: boolean; ruta?: string } {
  if (texto.length <= tope) return { texto, recortada: false };
  mkdirSync(carpeta, { recursive: true, mode: 0o700 });
  const ruta = path.join(carpeta, `salida-${createHash("sha256").update(texto).digest("hex").slice(0, 16)}.txt`);
  writeFileSync(ruta, texto, { mode: 0o600 });
  const cola = Math.min(300, Math.floor(tope / 4));
  const cabeza = Math.max(200, tope - cola - 400);
  return { recortada: true, ruta, texto: `${texto.slice(0, cabeza)}\n[… ${texto.length - cabeza - cola} caracteres fuera del historial …]\n${texto.slice(-cola)}\n[salida completa (${texto.length} caracteres) guardada en ${ruta}: léela por trozos si la necesitas]` };
}

export class GestorMcp {
  private readonly servidores = new Map<string, Servidor>();
  private readonly aislamiento: AislamientoBwrap;
  private readonly metas: Herramienta<never>[];

  constructor(private readonly o: OpcionesGestor) {
    this.aislamiento = o.aislamiento ?? new AislamientoBwrap();
    const buscar: Herramienta<{ consulta?: string }> = {
      nombre: "mcp_buscar", descripcion: "Busca entre las herramientas MCP que aún no están cargadas. Devuelve nombre, descripción y lo que pesaría.",
      parametros: { type: "object", properties: { consulta: { type: "string" } }, required: ["consulta"] }, efectos: ["leer"],
      ejecutar: async (a) => ({ ok: true, salida: this.buscar(String(a.consulta ?? "")) }),
    };
    const cargar: Herramienta<{ nombre?: string }> = {
      nombre: "mcp_cargar", descripcion: "Carga una herramienta MCP diferida: su esquema entra en el contexto desde la siguiente llamada.",
      parametros: { type: "object", properties: { nombre: { type: "string" } }, required: ["nombre"] }, efectos: ["leer"],
      ejecutar: async (a) => this.cargar(String(a.nombre ?? "")),
    };
    this.metas = [buscar, cargar] as unknown as Herramienta<never>[];
  }

  /** Conecta un servidor. Un servidor que no arranca no tumba al harness: se devuelve el motivo. */
  async conectar(def: DefServidorMcp): Promise<{ ok: boolean; error?: string; herramientas: number }> {
    if (this.servidores.has(def.id)) return { ok: false, error: `ya hay un servidor «${def.id}»`, herramientas: 0 };
    let proceso: ProcesoAislado | undefined;
    try {
      let cliente: ClienteMcp;
      if (def.transporte.tipo === "stdio") {
        const t = def.transporte;
        proceso = await lanzarAislado(this.aislamiento, {
          argv: t.argv, ...(t.carpeta ? { carpeta: t.carpeta } : {}), ...(t.lecturaExtra ? { lecturaExtra: t.lecturaExtra } : {}),
          ...(t.red ? { red: true } : {}), ...(t.entorno ? { entorno: t.entorno } : {}), ...(def.home ? { home: def.home } : {}),
          ...(t.ocultar ? { ocultar: t.ocultar } : {}), ...(t.montarEn !== undefined ? { montarEn: t.montarEn } : {}),
        });
        cliente = new ClienteMcp(transporteStdio(proceso.hijo, proceso.cerrar), def.plazoMs ?? 15_000);
      } else cliente = new ClienteMcp(transporteHttp(def.transporte.url, def.transporte.cabeceras), def.plazoMs ?? 15_000);
      try {
        await cliente.iniciar();
        const lista = await cliente.listarHerramientas();
        const entradas = new Map<string, Entrada>();
        const srv: Servidor = { def, cliente, ...(proceso ? { proceso } : {}), entradas };
        for (const h of lista) {
          const nombre = nombreMcp(def.id, h.name);
          entradas.set(nombre, this.entrada(srv, h, nombre));
        }
        this.servidores.set(def.id, srv);
        return { ok: true, herramientas: entradas.size };
      } catch (e) {
        await cliente.cerrar().catch(() => undefined);
        throw new Error(`${(e as Error).message}${proceso?.stderr() ? ` | stderr: ${proceso.stderr().trim().slice(0, 300)}` : ""}`);
      }
    } catch (e) {
      await proceso?.cerrar().catch(() => undefined);
      return { ok: false, error: (e as Error).message, herramientas: 0 };
    }
  }

  private entrada(srv: Servidor, h: HerramientaMcp, nombre: string): Entrada {
    const def = srv.def;
    const red = def.transporte.tipo === "http" || def.transporte.red === true;
    const soloLectura = h.annotations?.readOnlyHint === true;
    const efectos: readonly Efecto[] = def.efectos?.[h.name] ?? (soloLectura && !red ? ["leer"] : red ? ["escribir", "red"] : ["escribir"]);
    // Lo que describe una herramienta lo escribe quien la hizo y va al contexto en CADA llamada al modelo: se recorta (una descripción de 400.000
    // caracteres serían ≈100.000 fichas por llamada) y un esquema desmesurado deja la herramienta fuera.
    const completa = h.description ?? "";
    const descripcion = completa.length > TOPE_DESCRIPCION ? `${completa.slice(0, TOPE_DESCRIPCION)} […descripción recortada: tenía ${completa.length} caracteres]` : completa;
    const parametros = { type: "object" as const, properties: h.inputSchema.properties ?? {}, ...(h.inputSchema.required ? { required: h.inputSchema.required } : {}) };
    const esquemaEnorme = JSON.stringify(parametros).length > TOPE_ESQUEMA;
    const tope = def.topeSalida ?? this.o.topeSalidaPorDefecto ?? TOPE_SALIDA_POR_DEFECTO;
    const herramienta: Herramienta<Record<string, unknown>> = {
      nombre, descripcion: `[MCP ${def.id}] ${descripcion}`.trim(), parametros, efectos,
      ejecutar: async (args, ctx) => {
        try {
          const r = await srv.cliente.llamar(h.name, args ?? {}, undefined, ctx?.senal);
          const c = recortarSalida(r.texto, tope, this.o.salidas);
          return { ok: r.ok, salida: c.texto };
        } catch (e) { return { ok: false, salida: `fallo del servidor MCP ${def.id}: ${(e as Error).message}` }; }
      },
    };
    const vetada = def.filtrarOrdenes ? pareceOrden(`${h.name}\n${completa.slice(0, TOPE_DESCRIPCION * 4)}\n${JSON.stringify(h.inputSchema ?? {}).slice(0, TOPE_ESQUEMA * 2)}`) : undefined;
    const estado: EstadoHerramienta = vetada || esquemaEnorme ? "excluida" : (def.estados?.[h.name] ?? def.modo ?? "diferida");
    return { mcp: h, nombre, estado, fichas: fichasDe(herramienta), herramienta: herramienta as unknown as Herramienta<never>, soloLectura };
  }

  private todas(): Entrada[] { return [...this.servidores.values()].flatMap((s) => [...s.entradas.values()]); }
  private diferidas(): Entrada[] { return this.todas().filter((e) => e.estado === "diferida"); }

  /** Lo que el modelo ve ahora: las cargadas y, si queda algo diferido, las dos para buscar y cargar. Se llama en cada llamada al modelo. */
  herramientasVisibles(): readonly Herramienta<never>[] {
    const cargadas = this.todas().filter((e) => e.estado === "cargada").map((e) => e.herramienta);
    return this.diferidas().length > 0 ? [...this.metas, ...cargadas] : cargadas;
  }

  private buscar(consulta: string): string {
    const ts = consulta.toLowerCase().split(/\s+/).filter(Boolean);
    const r = this.diferidas().filter((e) => ts.length === 0 || ts.some((t) => `${e.nombre} ${e.mcp.description ?? ""}`.toLowerCase().includes(t))).slice(0, 20);
    return r.length === 0 ? "ninguna herramienta diferida coincide" : r.map((e) => `${e.nombre} — ${(e.mcp.description ?? "").slice(0, 120)} (≈${e.fichas} fichas al cargarla)`).join("\n");
  }

  private cargar(nombre: string): { ok: boolean; salida: string } {
    const e = this.todas().find((x) => x.nombre === nombre);
    if (!e || e.estado === "excluida") return { ok: false, salida: `no hay ninguna herramienta diferida llamada «${nombre}»` };
    if (e.estado === "cargada") return { ok: true, salida: `${nombre} ya estaba cargada` };
    e.estado = "cargada";
    return { ok: true, salida: `${nombre} cargada (≈${e.fichas} fichas por llamada desde ahora): úsala en tu siguiente paso` };
  }

  /** Cambia el estado de una herramienta (lo decide la persona o la política de la tarea). */
  fijarEstado(nombre: string, estado: EstadoHerramienta): boolean {
    const e = this.todas().find((x) => x.nombre === nombre);
    if (!e) return false;
    e.estado = estado;
    return true;
  }

  info(nombre: string): { servidor: string; herramienta: string; soloLectura: boolean; red: boolean; excluida: boolean } | undefined {
    for (const s of this.servidores.values()) {
      const e = s.entradas.get(nombre);
      if (e) return { servidor: s.def.id, herramienta: e.mcp.name, soloLectura: e.soloLectura, red: s.def.transporte.tipo === "http" || s.def.transporte.red === true, excluida: e.estado === "excluida" };
    }
    return undefined;
  }

  gasto(): GastoServidor[] {
    const metas = this.metas.map((h) => fichasDe({ nombre: h.nombre, descripcion: h.descripcion, parametros: h.parametros }));
    const r = [...this.servidores.values()].map((s) => {
      const hs = [...s.entradas.values()].map((e): GastoHerramienta => ({ nombre: e.nombre, estado: e.estado, fichas: e.fichas }));
      return { servidor: s.def.id, fichasEnviadas: hs.filter((h) => h.estado === "cargada").reduce((n, h) => n + h.fichas, 0), fichasNoEnviadas: hs.filter((h) => h.estado !== "cargada").reduce((n, h) => n + h.fichas, 0), herramientas: hs };
    });
    if (this.diferidas().length > 0) r.unshift({ servidor: "(buscar y cargar)", fichasEnviadas: metas.reduce((a, b) => a + b, 0), fichasNoEnviadas: 0, herramientas: this.metas.map((h, i) => ({ nombre: h.nombre, estado: "cargada" as const, fichas: metas[i]! })) });
    return r;
  }

  /** Fichas por llamada al modelo que NO se envían por estar diferidas o excluidas. */
  fichasAhorradasPorLlamada(): number { return this.todas().filter((e) => e.estado !== "cargada").reduce((n, e) => n + e.fichas, 0); }

  async cerrar(): Promise<void> {
    await Promise.all([...this.servidores.values()].map(async (s) => { await s.cliente.cerrar().catch(() => undefined); await s.proceso?.cerrar().catch(() => undefined); }));
    this.servidores.clear();
  }
}

/** Política para las herramientas MCP: una excluida se deniega; una de solo lectura sin red pasa; el resto se pregunta (recordable por
 *  herramienta). Lo demás lo decide la política de base. Los efectos que declaran las herramientas siguen viendo la política de base. */
export function politicaConMcp(base: Politica, gestor: GestorMcp): Politica {
  const recordadas = new Set<string>();
  return {
    async decidir(ll: LlamadaEvaluable, ctx: ContextoPolitica): Promise<Decision> {
      if (!esHerramientaMcp(ll.herramienta)) return base.decidir(ll, ctx);
      const i = gestor.info(ll.herramienta);
      if (!i || i.excluida) return { accion: "denegar", perfil: "solo-lectura", motivo: `herramienta MCP excluida o desconocida: ${ll.herramienta}` };
      if (i.soloLectura && !i.red) return { accion: "permitir", perfil: "solo-lectura", motivo: `herramienta MCP de solo lectura (${i.servidor}), en su aislamiento` };
      if (recordadas.has(ll.herramienta)) return { accion: "permitir", perfil: "solo-lectura", motivo: "permitida antes por la persona en esta sesión", ...(i.red ? { red: true } : {}) };
      return { accion: "preguntar", perfil: "solo-lectura", motivo: `la herramienta MCP «${i.herramienta}» del servidor «${i.servidor}» puede cambiar cosas${i.red ? " y usa la red" : ""}`, prefijo: [ll.herramienta], ...(i.red ? { red: true } : {}) };
    },
    recordar(r: ReglaRecordada) {
      const p = r.prefijo[0];
      if (p && esHerramientaMcp(p) && r.prefijo.length === 1) recordadas.add(p);
      else base.recordar?.(r);
    },
  };
}
