// La Tienda dentro del harness: buscar en el catálogo, ver la ficha con lo que pide, PROBAR en una caja, INSTALAR con permiso y
// DESHACER. Más las plantillas: presets que traen todo un arsenal y se instalan con UNA sola revisión de permisos.
// Garantiza:
//  - nada se instala sin que la persona conceda TODOS los permisos obligatorios que enseña `instalacion-pedida`;
//  - antes de instalar se prueba en una caja (`probar.ts`); si no arranca o pide más de lo declarado, no se instala;
//  - se instala en `<raiz>/extensiones/`, con fichero de bloqueo (origen, versión, hash, permisos, fecha); un hash que cambia bloquea;
//  - desinstalar deja la raíz exactamente como estaba; una plantilla se instala y se deshace entera, o no se hace nada.
// Idea: fichero de bloqueo con origen y hash y niveles de confianza (Gemini v0.68, Apache-2.0; Hermes, MIT); probar con evals antes de
// desplegar (Cursor Agent SDK, idea); paquetes con resumen de permisos nuevos (pi, MIT). Código propio.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, rmdirSync } from "node:fs";
import path from "node:path";
import { AislamientoBwrap } from "../aislamiento/bwrap.js";
import { cerrarProcesosBajo } from "../aislamiento/larga.js";
import type { PuertoGanchos } from "../ganchos/ganchos.js";
import type { DefServidorMcp } from "../mcp/gestor.js";
import type { ReglaPrefijo } from "../politica/reglas.js";
import { Catalogo, type TipoCosa } from "./catalogo.js";
import { AlmacenTienda, hashCarpeta, type EntradaBloqueo } from "./bloqueo.js";
import { enlacesQueSalen, estaDentro, type Instalador, type Lanzamiento } from "./instaladores.js";
import { aManifiesto, obligatorios, slugDe, type ManifiestoTienda, type Permiso } from "./manifiesto.js";
import { EXTENSION_EN_CAJA, probarEnCaja, type ResultadoPrueba } from "./probar.js";

export class ErrorTienda extends Error {}

// ---- Eventos ---------------------------------------------------------------------------------------------------------
type Base = { readonly sesion: "tienda"; readonly en: number };
export type EventoInstalacionPedida = Base & {
  readonly tipo: "instalacion-pedida"; readonly id: string; readonly nombre: string; readonly clase: TipoCosa | "plantilla"; readonly version: string;
  readonly origen: { readonly fuente: string; readonly repo: string; readonly fuenteUrl: string };
  readonly firma: { readonly firmada: boolean; readonly por: string | null; readonly nota: string };
  readonly permisos: readonly Permiso[]; readonly noSeSabe: readonly string[]; readonly instalable: boolean; readonly motivoNoInstalable?: string;
  readonly piezas?: readonly { readonly id: string; readonly nombre: string; readonly permisos: readonly string[]; readonly noSeSabe: readonly string[] }[];
  /** Lo que trae una plantilla ADEMÁS de las piezas y que cambia cómo trabaja Esme: sus reglas de órdenes y las instrucciones de sus agentes.
   *  Se enseña entero: quien la acepta tiene que poder verlo. */
  readonly plantilla?: {
    readonly reglas: readonly { readonly prefijo: readonly string[]; readonly accion: string; readonly perfil?: string; readonly red?: boolean; readonly motivo?: string }[];
    readonly agentes: readonly { readonly id: string; readonly instrucciones: string }[];
    readonly ias: readonly string[];
    readonly recetas: readonly { readonly nombre: string; readonly pasos: readonly string[] }[];
    readonly comprobacion: { readonly descripcion: string; readonly orden?: string } | null;
  };
};
export type EventoInstalacionProbada = Base & { readonly tipo: "instalacion-probada"; readonly id: string; readonly ok: boolean; readonly herramientas: number; readonly fichasTotal: number; readonly violaciones: readonly string[]; readonly motivos: readonly string[] };
export type EventoInstalacionHecha = Base & { readonly tipo: "instalacion-hecha"; readonly id: string; readonly version: string; readonly hash: string; readonly permisos: readonly string[]; readonly piezas?: readonly string[] };
export type EventoInstalacionDeshecha = Base & { readonly tipo: "instalacion-deshecha"; readonly id: string; readonly piezas?: readonly string[] };
export type EventoTienda = EventoInstalacionPedida | EventoInstalacionProbada | EventoInstalacionHecha | EventoInstalacionDeshecha;

export type ResumenCosa = { readonly id: string; readonly tipo: TipoCosa; readonly nombre: string; readonly titulo: string; readonly descripcion: string; readonly autor: string; readonly fuente: string; readonly origen: string; readonly instalable: boolean };
export type ResultadoInstalar =
  | { readonly estado: "pide-permiso"; readonly faltan: readonly string[]; readonly motivos: readonly string[]; readonly eventos: readonly EventoTienda[] }
  | { readonly estado: "instalado"; readonly motivos: readonly string[]; readonly prueba?: ResultadoPrueba; readonly eventos: readonly EventoTienda[]; readonly conflictos?: readonly Conflicto[] }
  | { readonly estado: "rechazado"; readonly motivos: readonly string[]; readonly prueba?: ResultadoPrueba; readonly eventos: readonly EventoTienda[] };

// ---- Plantillas -----------------------------------------------------------------------------------------------------
export type ReglaPlantilla = { readonly prefijo: readonly string[]; readonly accion: "permitir" | "preguntar" | "denegar"; readonly perfil?: "solo-lectura" | "escritura-en-copia" | "completo"; readonly red?: boolean; readonly motivo?: string };
export type Plantilla = {
  readonly id: string;
  readonly nombre: string;
  readonly version: string;
  readonly descripcion?: string;
  /** Ids del catálogo: servidores MCP (y skills cuando se puedan instalar). */
  readonly piezas: readonly string[];
  readonly agentes?: readonly { readonly id: string; readonly instrucciones: string }[];
  readonly ias?: readonly string[];
  readonly reglas?: readonly ReglaPlantilla[];
  readonly recetas?: readonly { readonly nombre: string; readonly pasos: readonly string[] }[];
  /** Cómo se comprueba el resultado de este oficio. */
  readonly comprobacion?: { readonly descripcion: string; readonly orden?: string };
};
export type Conflicto = { readonly prefijo: readonly string[]; readonly ganador: { readonly plantilla: string; readonly accion: string }; readonly perdedores: readonly { readonly plantilla: string; readonly accion: string }[]; readonly motivo: string };
export type TareaDePrueba = (ctx: { readonly plantilla: Plantilla; readonly piezas: readonly { readonly id: string; readonly carpeta: string; readonly lanzamiento: Lanzamiento | null; readonly prueba: ResultadoPrueba }[] }) => Promise<{ ok: boolean; detalle: string }>;

export type OpcionesTienda = {
  readonly raiz: string;
  readonly catalogo: Catalogo;
  readonly instalador: Instalador;
  readonly aislamiento?: AislamientoBwrap;
  readonly ganchos?: PuertoGanchos;
  /** HOME de la persona (la caja lo tapa). */
  readonly home?: string;
  readonly ahora?: () => number;
  readonly plazoPruebaMs?: number;
};

const PESO: Record<string, number> = { denegar: 3, preguntar: 2, permitir: 1 };

/** Cómo se llama su carpeta y cómo se llamará su servidor para el modelo (`mcp__<esto>__herramienta`): dos ids que dan lo mismo chocan. */
const claveCarpeta = (id: string) => slugDe(id).toLowerCase(); // minúsculas: en macOS y Windows «A» y «a» son la misma carpeta
const claveServidor = (id: string) => slugDe(id).slice(0, 40).replace(/[^A-Za-z0-9_-]/g, "_").toLowerCase();
const mismoSitio = (a: string, b: string) => claveCarpeta(a) === claveCarpeta(b) || claveServidor(a) === claveServidor(b);

/** Una regla de plantilla que no vale: sin prefijo (casaría con TODAS las órdenes), con partes vacías o con una acción que no existe. */
function reglaInvalida(r: ReglaPlantilla): string | undefined {
  if (!Array.isArray(r.prefijo) || r.prefijo.length === 0) return `una regla sin prefijo casaría con todas las órdenes («${r.accion}»)`;
  if (r.prefijo.some((x) => typeof x !== "string" || x.trim() === "")) return `la regla «${r.prefijo.join(" ")}» tiene partes vacías`;
  if (PESO[r.accion] === undefined) return `la regla «${r.prefijo.join(" ")}» tiene una acción desconocida («${String(r.accion)}»)`;
  return undefined;
}

export class Tienda {
  readonly almacen: AlmacenTienda;
  private readonly ahora: () => number;

  constructor(private readonly o: OpcionesTienda) { this.almacen = new AlmacenTienda(o.raiz); this.ahora = o.ahora ?? Date.now; }

  // ---- Catálogo --------------------------------------------------------------------------------------------------------
  buscar(consulta: string, o: { tipo?: TipoCosa; limite?: number } = {}): ResumenCosa[] {
    return this.o.catalogo.buscar(consulta, o).map((c) => ({ id: c.id, tipo: c.tipo, nombre: c.nombre, titulo: c.titulo, descripcion: c.descripcion, autor: c.autor, fuente: c.fuente, origen: c.repo || c.web, instalable: aManifiesto(c).instalable }));
  }

  manifiestoDe(id: string): ManifiestoTienda {
    const c = this.o.catalogo.ficha(id);
    if (!c) throw new ErrorTienda(`no hay nada con el id «${id}» en el catálogo`);
    return aManifiesto(c);
  }

  ficha(id: string): { manifiesto: ManifiestoTienda; instalado: boolean } { return { manifiesto: this.manifiestoDe(id), instalado: this.almacen.datos().instalados[id] !== undefined }; }

  private evento<T extends EventoTienda>(e: Omit<T, "sesion" | "en">): T { return { ...e, sesion: "tienda", en: this.ahora() } as unknown as T; }
  private eventoPedida(m: ManifiestoTienda): EventoInstalacionPedida {
    return this.evento<EventoInstalacionPedida>({ tipo: "instalacion-pedida", id: m.id, nombre: m.nombre, clase: m.tipo, version: m.version, origen: { fuente: m.origen.fuente, repo: m.origen.repo, fuenteUrl: m.origen.fuenteUrl }, firma: m.firma, permisos: m.permisos, noSeSabe: m.noSeSabe, instalable: m.instalable, ...(m.motivoNoInstalable ? { motivoNoInstalable: m.motivoNoInstalable } : {}) });
  }
  private eventoProbada(id: string, p: ResultadoPrueba): EventoInstalacionProbada {
    return this.evento<EventoInstalacionProbada>({ tipo: "instalacion-probada", id, ok: p.ok, herramientas: p.herramientas.length, fichasTotal: p.fichasTotal, violaciones: p.violaciones, motivos: p.motivos });
  }

  // ---- Probar -------------------------------------------------------------------------------------------------------------
  /** Instala en una carpeta temporal fuera del harness, la prueba en la caja y lo borra todo. Por defecto concede lo obligatorio (nunca la red de uso ni variables). */
  async probar(id: string, o: { concedido?: readonly string[]; variables?: Readonly<Record<string, string>> } = {}): Promise<{ prueba: ResultadoPrueba; eventos: EventoTienda[] }> {
    const m = this.manifiestoDe(id);
    const concedido = o.concedido ?? obligatorios(m);
    const faltan = obligatorios(m).filter((k) => !concedido.includes(k));
    if (faltan.length > 0) { const p = this.vacia(`faltan permisos obligatorios para probarla: ${faltan.join(", ")}`); return { prueba: p, eventos: [this.eventoPedida(m), this.eventoProbada(id, p)] }; }
    const { prueba } = await this.preparar(m, concedido, this.almacen.carpetaTemporal(slugDe(id) + ".prueba"), o.variables);
    return { prueba, eventos: [this.eventoPedida(m), this.eventoProbada(id, prueba)] };
  }

  private vacia(motivo: string): ResultadoPrueba { return { ok: false, arranco: false, herramientas: [], fichasTotal: 0, llamadaPrueba: null, violaciones: [], motivos: [motivo], ms: 0 }; }

  /** Instala en `dir` (carpeta de trabajo) y prueba. Si `dir` es la de la prueba, se borra al acabar; si no, se deja para el commit. */
  private async preparar(m: ManifiestoTienda, concedido: readonly string[], dir: string, variables?: Readonly<Record<string, string>>, conservar = false): Promise<{ prueba: ResultadoPrueba; lanzamiento: Lanzamiento | null; dir: string }> {
    let lanzamiento: Lanzamiento | null = null;
    const limpiar = () => { if (!conservar) { rmSync(dir, { recursive: true, force: true }); this.limpiarExtensiones(); } };
    try {
      if (m.instalacion.metodo !== "http-remoto") {
        rmSync(dir, { recursive: true, force: true });
        mkdirSync(dir, { recursive: true });
        lanzamiento = await this.o.instalador.instalar(m, dir);
        this.vigilarLoInstalado(dir, lanzamiento);
      }
      const prueba = await probarEnCaja(m, { ...(this.o.aislamiento ? { aislamiento: this.o.aislamiento } : {}), carpeta: dir, ...(lanzamiento ? { lanzamiento } : {}), concedido, ...(variables ? { variables } : {}), ...(this.o.home ? { home: this.o.home } : {}), ...(this.o.plazoPruebaMs ? { plazoMs: this.o.plazoPruebaMs } : {}) });
      if (!prueba.ok) limpiar();
      else limpiar();
      return { prueba, lanzamiento, dir };
    } catch (e) {
      limpiar();
      return { prueba: this.vacia(`no se pudo instalar para probarla: ${(e as Error).message}`), lanzamiento: null, dir };
    }
  }

  /** Lo instalado tiene que bastarse a sí mismo: ningún enlace que salga de su carpeta y un programa que no se salga de ella. Lo que el hash
   *  de la carpeta no cubre no puede ser lo que se ejecuta (si no, cambiarlo después pasa sin aviso). */
  private vigilarLoInstalado(dir: string, l: Lanzamiento): void {
    const salen = enlacesQueSalen(dir);
    if (salen.length > 0) throw new ErrorTienda(`hay enlaces que apuntan fuera de su carpeta (${salen.slice(0, 3).join("; ")}): lo de fuera no entra en el hash y podría cambiar sin aviso`);
    for (const a of l.argv.slice(1)) if (a.split(/[\\/]/).includes("..") || path.isAbsolute(a) || !estaDentro(dir, a)) throw new ErrorTienda(`el programa («${a.slice(0, 80)}») sale de su carpeta`);
  }

  private limpiarExtensiones(): void {
    const d = path.join(this.o.raiz, "extensiones");
    try { if (existsSync(d) && readdirSync(d).length === 0) rmdirSync(d); } catch { /* no vacía */ }
  }

  // ---- Instalar -----------------------------------------------------------------------------------------------------------
  async instalar(id: string, o: { concedido?: readonly string[]; directa?: boolean } = {}): Promise<ResultadoInstalar> {
    const m = this.manifiestoDe(id);
    const eventos: EventoTienda[] = [this.eventoPedida(m)];
    if (!m.instalable) return { estado: "rechazado", motivos: [`no se puede instalar: ${m.motivoNoInstalable ?? "sin motivo"}`], eventos };
    if (this.almacen.datos().instalados[id]) return { estado: "rechazado", motivos: ["ya está instalada"], eventos };
    const choque = this.choqueCon(id);
    if (choque) return { estado: "rechazado", motivos: [choque], eventos };
    const concedido = o.concedido ?? [];
    const faltan = obligatorios(m).filter((k) => !concedido.includes(k));
    if (faltan.length > 0) return { estado: "pide-permiso", faltan, motivos: [`faltan permisos obligatorios: ${faltan.join(", ")}`], eventos };
    const v = await this.vetoGanchos(id);
    if (v) return { estado: "rechazado", motivos: [v], eventos };
    const slug = slugDe(id);
    const { prueba, lanzamiento } = await this.preparar(m, concedido, this.almacen.carpetaTemporal(slug), undefined, true);
    eventos.push(this.eventoProbada(id, prueba));
    if (!prueba.ok) { rmSync(this.almacen.carpetaTemporal(slug), { recursive: true, force: true }); this.limpiarExtensiones(); return { estado: "rechazado", motivos: prueba.motivos.length ? prueba.motivos : ["la prueba no pasó"], prueba, eventos }; }
    const e = this.confirmar(m, slug, lanzamiento, concedido, [], o.directa ?? true);
    eventos.push(this.evento<EventoInstalacionHecha>({ tipo: "instalacion-hecha", id, version: e.version, hash: e.hash, permisos: e.permisos }));
    return { estado: "instalado", motivos: [], prueba, eventos };
  }

  /** Otra cosa YA instalada que usaría la misma carpeta o el mismo nombre de servidor para el modelo (seg:x y seg_x, seg:x y seg.x…). */
  private choqueCon(id: string): string | undefined {
    const otra = this.almacen.instalados().find((e) => e.id !== id && mismoSitio(e.id, id));
    return otra ? `«${id}» se llamaría igual que «${otra.id}» (misma carpeta y mismo nombre de herramientas para el modelo): se rechaza antes de tocar nada` : undefined;
  }

  private async vetoGanchos(id: string): Promise<string | undefined> {
    if (!this.o.ganchos) return undefined;
    const g = await this.o.ganchos.ejecutar("instalacion", { id });
    return g.accion === "denegar" ? `un gancho vetó la instalación: ${g.motivo ?? "sin motivo"}` : undefined;
  }

  /** Mueve lo preparado a su sitio y lo anota en el fichero de bloqueo. */
  private confirmar(m: ManifiestoTienda, slug: string, lanzamiento: Lanzamiento | null, concedido: readonly string[], conjuntos: readonly string[], directa: boolean, prefijoPermiso = ""): EntradaBloqueo {
    let carpeta = "";
    let hash = "";
    if (lanzamiento) {
      const final = this.almacen.carpetaDe(slug);
      mkdirSync(path.dirname(final), { recursive: true });
      renameSync(this.almacen.carpetaTemporal(slug), final);
      carpeta = path.posix.join("extensiones", slug);
      hash = hashCarpeta(final);
    }
    const e: EntradaBloqueo = {
      id: m.id, nombre: m.nombre, tipo: m.tipo, origen: { fuente: m.origen.fuente, repo: m.origen.repo, fuenteUrl: m.origen.fuenteUrl }, version: m.version,
      hash, carpeta, permisos: concedido.map((k) => k.slice(prefijoPermiso.length)), fecha: new Date(this.ahora()).toISOString(),
      lanzar: lanzamiento ? { argv: lanzamiento.argv } : { url: m.instalacion.metodo === "http-remoto" ? m.instalacion.url : "" }, conjuntos, directa,
    };
    this.almacen.registrar(e);
    return e;
  }

  // ---- Deshacer -----------------------------------------------------------------------------------------------------------
  desinstalar(id: string): { estado: "desinstalado" | "no-instalado" | "rechazado"; motivo?: string; eventos: EventoTienda[] } {
    const e = this.almacen.datos().instalados[id];
    if (!e) return { estado: "no-instalado", eventos: [] };
    if (e.conjuntos.length > 0) return { estado: "rechazado", motivo: `la traen las plantillas ${e.conjuntos.join(", ")}: desinstala la plantilla`, eventos: [] };
    this.quitarPieza(e);
    return { estado: "desinstalado", eventos: [this.evento<EventoInstalacionDeshecha>({ tipo: "instalacion-deshecha", id })] };
  }

  private quitarPieza(e: EntradaBloqueo): void {
    if (e.carpeta) {
      // Lo desinstalado no puede seguir corriendo: se cierran los procesos que se lanzaron desde su carpeta (el gestor que los tenga verá
      // el transporte cerrado) ANTES de borrarla.
      cerrarProcesosBajo(path.join(this.o.raiz, e.carpeta));
      rmSync(path.join(this.o.raiz, e.carpeta), { recursive: true, force: true });
    }
    this.almacen.quitar(e.id);
    this.limpiarExtensiones();
    // «Esme crece sola» deja aquí el recibo de lo que instaló tras probarlo con la tarea real: se va con la cosa.
    const recibos = path.join(this.o.raiz, "crecer", "recibos");
    rmSync(path.join(recibos, `${slugDe(e.id)}.json`), { force: true });
    for (const d of [recibos, path.join(this.o.raiz, "crecer")]) { try { if (existsSync(d) && readdirSync(d).length === 0) rmdirSync(d); } catch { /* no vacía */ } }
  }

  instalado(): (EntradaBloqueo & { estadoHash: "ok" | "cambiado" | "falta" })[] {
    return this.almacen.instalados().map((e) => {
      const v = this.almacen.verificar(e.id);
      return { ...e, estadoHash: v.ok ? "ok" as const : /falta la carpeta/.test(v.motivo ?? "") ? "falta" as const : "cambiado" as const };
    });
  }

  // ---- Arranque ---------------------------------------------------------------------------------------------------------
  /** Lo que se puede arrancar: las cosas activas cuyo hash sigue siendo el instalado. Las que cambiaron se BLOQUEAN y se avisa. */
  paraArrancar(entornoPersona: Readonly<Record<string, string | undefined>> = {}): { mcp: DefServidorMcp[]; bloqueadas: { id: string; motivo: string }[]; avisos: string[] } {
    const mcp: DefServidorMcp[] = []; const bloqueadas: { id: string; motivo: string }[] = []; const avisos: string[] = [];
    const usados = new Map<string, string>();
    for (const id of this.almacen.activos()) {
      const e = this.almacen.datos().instalados[id];
      if (!e) continue;
      const v = this.almacen.verificar(id);
      if (!v.ok) { bloqueadas.push({ id, motivo: v.motivo ?? "hash distinto" }); avisos.push(`BLOQUEADA ${id}: ${v.motivo}`); continue; }
      const otro = usados.get(claveServidor(id));
      if (otro) { const motivo = `se llamaría igual que «${otro}» para el modelo (mismas herramientas con el mismo nombre)`; bloqueadas.push({ id, motivo }); avisos.push(`BLOQUEADA ${id}: ${motivo}`); continue; }
      usados.set(claveServidor(id), id);
      const slug = slugDe(id).slice(0, 40);
      const entorno: Record<string, string> = {};
      for (const k of e.permisos) if (k.startsWith("variable:")) { const n = k.slice(9); const val = entornoPersona[n]; if (val !== undefined) entorno[n] = val; }
      // Lo que trae una cosa de la Tienda lo escribió un tercero: sus herramientas no pueden dar órdenes al modelo (`filtrarOrdenes`), y su
      // carpeta se ve en la misma ruta que al probarla (`montarEn`).
      if ("url" in e.lanzar) mcp.push({ id: slug, filtrarOrdenes: true, transporte: { tipo: "http", url: e.lanzar.url } });
      else mcp.push({ id: slug, filtrarOrdenes: true, transporte: { tipo: "stdio", argv: e.lanzar.argv, carpeta: path.join(this.o.raiz, e.carpeta), montarEn: EXTENSION_EN_CAJA, entorno, ...(e.permisos.includes("red") ? { red: true } : {}) }, ...(this.o.home ? { home: this.o.home } : {}) });
    }
    return { mcp, bloqueadas, avisos };
  }

  // ---- Plantillas --------------------------------------------------------------------------------------------------------
  /** Las reglas de todas las plantillas instaladas; si dos se contradicen, gana la más restrictiva (denegar > preguntar > permitir, el mismo orden de la política) y se dice cuál y por qué. */
  reglasEfectivas(extra?: Plantilla): { reglas: (ReglaPrefijo & { plantilla: string })[]; conflictos: Conflicto[] } {
    const todas: { plantilla: string; r: ReglaPlantilla }[] = [];
    // Una regla sin prefijo, con partes vacías o de acción desconocida nunca vale (aunque alguien la escribiera a mano en el fichero de bloqueo).
    for (const c of Object.values(this.almacen.datos().conjuntos)) for (const r of (c.datos as { reglas?: ReglaPlantilla[] }).reglas ?? []) if (!reglaInvalida(r)) todas.push({ plantilla: c.id, r });
    if (extra) for (const r of extra.reglas ?? []) if (!reglaInvalida(r)) todas.push({ plantilla: extra.id, r });
    const grupos = new Map<string, typeof todas>();
    for (const x of todas) { const k = x.r.prefijo.join(" "); grupos.set(k, [...(grupos.get(k) ?? []), x]); }
    const reglas: (ReglaPrefijo & { plantilla: string })[] = []; const conflictos: Conflicto[] = [];
    for (const g of grupos.values()) {
      const ganadora = [...g].sort((a, b) => PESO[b.r.accion]! - PESO[a.r.accion]!)[0]!;
      const contrarias = g.filter((x) => x.r.accion !== ganadora.r.accion && x.plantilla !== ganadora.plantilla);
      if (contrarias.length > 0) conflictos.push({ prefijo: ganadora.r.prefijo, ganador: { plantilla: ganadora.plantilla, accion: ganadora.r.accion }, perdedores: contrarias.map((x) => ({ plantilla: x.plantilla, accion: x.r.accion })), motivo: `entre reglas contrarias para «${ganadora.r.prefijo.join(" ")}» gana la más restrictiva: «${ganadora.r.accion}» de ${ganadora.plantilla} (orden: denegar, preguntar, permitir)` });
      reglas.push({ ...ganadora.r, prefijo: [...ganadora.r.prefijo], plantilla: ganadora.plantilla });
    }
    return { reglas, conflictos };
  }

  async instalarPlantilla(p: Plantilla, o: { concedido?: readonly string[]; tareaDePrueba?: TareaDePrueba } = {}): Promise<ResultadoInstalar> {
    const eventos: EventoTienda[] = [];
    const datos = this.almacen.datos();
    if (datos.conjuntos[p.id]) return { estado: "rechazado", motivos: ["esa plantilla ya está instalada"], eventos };
    const manifiestos: ManifiestoTienda[] = [];
    try { for (const id of p.piezas) manifiestos.push(this.manifiestoDe(id)); } catch (e) { return { estado: "rechazado", motivos: [(e as Error).message], eventos }; }
    const noInst = manifiestos.filter((m) => !m.instalable);
    if (noInst.length > 0) return { estado: "rechazado", motivos: noInst.map((m) => `la pieza ${m.id} no se puede instalar: ${m.motivoNoInstalable}`), eventos };
    const malas = (p.reglas ?? []).map(reglaInvalida).filter((x): x is string => x !== undefined);
    if (malas.length > 0) return { estado: "rechazado", motivos: malas.map((x) => `la plantilla trae una regla que no vale: ${x}`), eventos };
    for (const [i, m] of manifiestos.entries()) {
      const nueva = !datos.instalados[m.id];
      const otra = manifiestos.slice(0, i).find((x) => x.id !== m.id && mismoSitio(x.id, m.id)) ?? (nueva ? this.almacen.instalados().find((e) => e.id !== m.id && mismoSitio(e.id, m.id)) : undefined);
      if (otra) return { estado: "rechazado", motivos: [`la pieza ${m.id} se llamaría igual que ${otra.id} (misma carpeta y mismo nombre de herramientas para el modelo)`], eventos };
    }
    const clave = (m: ManifiestoTienda, k: string) => `${slugDe(m.id)}/${k}`;
    const permisos: Permiso[] = manifiestos.flatMap((m) => m.permisos.map((x) => ({ ...x, clave: clave(m, x.clave), detalle: `[${m.nombre}] ${x.detalle}` })));
    eventos.push(this.evento<EventoInstalacionPedida>({
      tipo: "instalacion-pedida", id: p.id, nombre: p.nombre, clase: "plantilla", version: p.version, origen: { fuente: "plantilla", repo: "no se sabe", fuenteUrl: "" },
      firma: { firmada: false, por: null, nota: "la plantilla no trae firma" }, permisos, noSeSabe: [...new Set(manifiestos.flatMap((m) => m.noSeSabe))], instalable: true,
      piezas: manifiestos.map((m) => ({ id: m.id, nombre: m.nombre, permisos: m.permisos.map((x) => x.clave), noSeSabe: m.noSeSabe })),
      plantilla: { reglas: (p.reglas ?? []).map((r) => ({ prefijo: [...r.prefijo], accion: r.accion, ...(r.perfil ? { perfil: r.perfil } : {}), ...(r.red !== undefined ? { red: r.red } : {}), ...(r.motivo ? { motivo: r.motivo } : {}) })), agentes: (p.agentes ?? []).map((a) => ({ id: a.id, instrucciones: a.instrucciones })), ias: [...(p.ias ?? [])], recetas: (p.recetas ?? []).map((r) => ({ nombre: r.nombre, pasos: [...r.pasos] })), comprobacion: p.comprobacion ? { descripcion: p.comprobacion.descripcion, ...(p.comprobacion.orden ? { orden: p.comprobacion.orden } : {}) } : null },
    }));
    const concedido = o.concedido ?? [];
    const faltan = permisos.filter((x) => x.obligatorio && !concedido.includes(x.clave)).map((x) => x.clave);
    if (faltan.length > 0) return { estado: "pide-permiso", faltan, motivos: [`faltan permisos obligatorios: ${faltan.join(", ")}`], eventos };
    const v = await this.vetoGanchos(p.id);
    if (v) return { estado: "rechazado", motivos: [v], eventos };

    const preparadas: { m: ManifiestoTienda; slug: string; lanzamiento: Lanzamiento | null; concedido: string[]; prueba: ResultadoPrueba; nueva: boolean }[] = [];
    const limpiar = () => { for (const x of preparadas) if (x.nueva) rmSync(this.almacen.carpetaTemporal(x.slug), { recursive: true, force: true }); this.limpiarExtensiones(); };
    for (const m of manifiestos) {
      const slug = slugDe(m.id);
      const suyos = concedido.filter((k) => k.startsWith(`${slug}/`)).map((k) => k.slice(slug.length + 1));
      if (datos.instalados[m.id]) { preparadas.push({ m, slug, lanzamiento: null, concedido: suyos, prueba: this.vacia("ya instalada: se reutiliza"), nueva: false }); continue; }
      const r = await this.preparar(m, suyos, this.almacen.carpetaTemporal(slug), undefined, true);
      preparadas.push({ m, slug, lanzamiento: r.lanzamiento, concedido: suyos, prueba: r.prueba, nueva: true });
      eventos.push(this.eventoProbada(m.id, r.prueba));
      if (!r.prueba.ok) { limpiar(); return { estado: "rechazado", motivos: [`la pieza ${m.id} no pasó la prueba: ${r.prueba.motivos.join("; ")}`], prueba: r.prueba, eventos }; }
    }
    if (o.tareaDePrueba) {
      let t: { ok: boolean; detalle: string };
      try {
        t = await o.tareaDePrueba({ plantilla: p, piezas: preparadas.map((x) => ({ id: x.m.id, carpeta: x.nueva ? this.almacen.carpetaTemporal(x.slug) : this.almacen.carpetaDe(x.slug), lanzamiento: x.lanzamiento, prueba: x.prueba })) });
      } catch (e) { t = { ok: false, detalle: (e as Error).message }; }
      if (!t.ok) { limpiar(); return { estado: "rechazado", motivos: [`la tarea de prueba de la plantilla falló: ${t.detalle}`], eventos }; }
    }
    // Todo bien: se confirma el conjunto entero.
    const { conflictos } = this.reglasEfectivas(p);
    const hechos: string[] = [];
    for (const x of preparadas) {
      if (x.nueva) { this.confirmar(x.m, x.slug, x.lanzamiento, x.concedido, [p.id], false); }
      else { const e = this.almacen.datos().instalados[x.m.id]!; this.almacen.actualizarEntrada({ ...e, conjuntos: [...e.conjuntos, p.id] }); }
      hechos.push(x.m.id);
    }
    this.almacen.conjunto({ id: p.id, nombre: p.nombre, version: p.version, fecha: new Date(this.ahora()).toISOString(), piezas: hechos, permisos: [...concedido], datos: { descripcion: p.descripcion ?? "", agentes: p.agentes ?? [], ias: p.ias ?? [], reglas: p.reglas ?? [], recetas: p.recetas ?? [], comprobacion: p.comprobacion ?? null } });
    eventos.push(this.evento<EventoInstalacionHecha>({ tipo: "instalacion-hecha", id: p.id, version: p.version, hash: "", permisos: [...concedido], piezas: hechos }));
    return { estado: "instalado", motivos: [], eventos, conflictos };
  }

  /** Deshace la plantilla entera: sus piezas (salvo las que otra plantilla o la persona también quiere) y su conjunto. */
  desinstalarPlantilla(id: string): { estado: "desinstalada" | "no-instalada"; quitadas: string[]; conservadas: string[]; eventos: EventoTienda[] } {
    const c = this.almacen.datos().conjuntos[id];
    if (!c) return { estado: "no-instalada", quitadas: [], conservadas: [], eventos: [] };
    const quitadas: string[] = []; const conservadas: string[] = [];
    for (const pid of c.piezas) {
      const e = this.almacen.datos().instalados[pid];
      if (!e) continue;
      const resto = e.conjuntos.filter((x) => x !== id);
      if (resto.length === 0 && !e.directa) { this.quitarPieza(e); quitadas.push(pid); }
      else { this.almacen.actualizarEntrada({ ...e, conjuntos: resto }); conservadas.push(pid); }
    }
    this.almacen.quitarConjunto(id);
    return { estado: "desinstalada", quitadas, conservadas, eventos: [this.evento<EventoInstalacionDeshecha>({ tipo: "instalacion-deshecha", id, piezas: quitadas })] };
  }
}
void existsSync;
