// Sesión en disco: árbol de entradas (id + padre) en JSONL que solo crece.
// Formato: línea 1 = cabecera {tipo:"sesion", version, id, en, origen?, padreSesion?}; después una línea por
// entrada {tipo: mensaje|uso|punto|compactacion|regla, id, padre, en, ...} y, al volver atrás, {tipo:"hoja", a}.
// La hoja al abrir es lo último que ocurrió: la última entrada añadida o el último «hoja».
// Mismo modelo de árbol que las sesiones de pi (id/parentId, ramas en el mismo fichero), con nombres de
// Esme; no se usa SessionManager de pi: no escribe hasta la primera respuesta y guarda mensajes de pi-ai.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, truncateSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import type { CuerpoEntrada, Entrada, Sesion, SesionPersistente } from "../contratos/index.js";
import { tomarCerrojo, type Cerrojo } from "./cerrojo.js";

const VERSION = 1;
const ID_VALIDO = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const TIPOS = new Set(["mensaje", "uso", "punto", "compactacion", "regla"]);

type Cabecera = { tipo: "sesion"; version: number; id: string; en: number; origen?: string; padreSesion?: { id: string; desde: string | null } };

export type ResumenSesion = { id: string; en: number; origen?: string; entradas: number; primera?: string; ruta: string };

export type OpcionesSesion = {
  readonly id?: string;
  readonly origen?: string;
  /** Toma el cerrojo de la sesión (`<id>.cerrojo`): mientras viva este proceso, ningún otro puede abrirla para escribir. Hay que llamar a `cerrar()`. */
  readonly cerrojo?: boolean;
};

export class SesionEnDisco implements SesionPersistente {
  readonly entradas = new Map<string, Entrada>();
  private _hoja: string | null = null;
  private contador = 0;

  private cerrojo: Cerrojo | undefined;

  private constructor(readonly dir: string, readonly id: string, readonly ruta: string, readonly origen: string | undefined) {}

  /** Suelta el cerrojo (si se tomó). Después se puede seguir leyendo, pero no hay que escribir. Es idempotente. */
  cerrar(): void { this.cerrojo?.liberar(); this.cerrojo = undefined; }

  static rutaCerrojo(dir: string, id: string): string { return path.join(dir, `${id}.cerrojo`); }

  static crear(dir: string, opciones: OpcionesSesion = {}, extra: Partial<Cabecera> = {}): SesionEnDisco {
    const id = opciones.id ?? randomBytes(4).toString("hex");
    if (!ID_VALIDO.test(id)) throw new Error(`id de sesión no válido: ${id}`);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const ruta = path.join(dir, `${id}.jsonl`);
    if (existsSync(ruta)) throw new Error(`ya existe la sesión ${id}`);
    const cerrojo = opciones.cerrojo ? tomarCerrojo(SesionEnDisco.rutaCerrojo(dir, id)) : undefined;
    const cab: Cabecera = { tipo: "sesion", version: VERSION, id, en: Date.now(), ...(opciones.origen ? { origen: opciones.origen } : {}), ...extra };
    try { writeFileSync(ruta, JSON.stringify(cab) + "\n", { flag: "wx", mode: 0o600 }); }
    catch (e) { cerrojo?.liberar(); throw e; }
    const s = new SesionEnDisco(dir, id, ruta, opciones.origen);
    s.cerrojo = cerrojo;
    return s;
  }

  static abrir(dir: string, id: string, opciones: { readonly cerrojo?: boolean } = {}): SesionEnDisco {
    if (!ID_VALIDO.test(id)) throw new Error(`id de sesión no válido: ${id}`);
    const ruta = path.join(dir, `${id}.jsonl`);
    if (!existsSync(ruta)) throw new Error(`no existe la sesión ${id}`);
    // El cerrojo se toma ANTES de leer: lo que se lee es lo último que escribió el dueño anterior.
    const cerrojo = opciones.cerrojo ? tomarCerrojo(SesionEnDisco.rutaCerrojo(dir, id)) : undefined;
    try { return SesionEnDisco.cargar(dir, id, ruta, cerrojo); }
    catch (e) { cerrojo?.liberar(); throw e; }
  }

  private static cargar(dir: string, id: string, ruta: string, cerrojo: Cerrojo | undefined): SesionEnDisco {
    const lineas = readFileSync(ruta, "utf8").split("\n");
    if (lineas.at(-1) === "") lineas.pop();
    const objs: Record<string, unknown>[] = [];
    lineas.forEach((l, i) => {
      try { objs.push(JSON.parse(l) as Record<string, unknown>); }
      catch (e) {
        if (i !== lineas.length - 1) throw new Error(`línea ${i + 1} de ${ruta} no es JSON válido`);
        // Última línea cortada: se ignora; y si tenemos el cerrojo, se recorta el fichero para que lo siguiente no se pegue a ella.
        void e;
        if (cerrojo) truncateSync(ruta, Buffer.byteLength(lineas.slice(0, i).map((x) => x + "\n").join("")));
      }
    });
    const cab = objs[0] as Cabecera | undefined;
    if (!cab || cab.tipo !== "sesion") throw new Error(`${ruta} no es una sesión de Esme`);
    if (cab.version !== VERSION) throw new Error(`versión de sesión no soportada: ${cab.version}`);
    const s = new SesionEnDisco(dir, id, ruta, cab.origen);
    s.cerrojo = cerrojo;
    for (const o of objs.slice(1)) {
      if (o.tipo === "hoja") {
        if (typeof o.a !== "string" || !s.entradas.has(o.a)) throw new Error(`«hoja» apunta a una entrada desconocida en ${ruta}`);
        s._hoja = o.a;
      } else if (typeof o.tipo === "string" && TIPOS.has(o.tipo) && typeof o.id === "string") {
        const padre = (o.padre ?? null) as string | null;
        if (padre !== null && !s.entradas.has(padre)) throw new Error(`la entrada ${o.id} apunta a un padre desconocido (${padre}) en ${ruta}`);
        s.entradas.set(o.id, o as unknown as Entrada);
        s._hoja = o.id;
        const n = /^e(\d+)$/.exec(o.id);
        if (n) s.contador = Math.max(s.contador, Number(n[1]));
      } else throw new Error(`línea desconocida en ${ruta}`);
    }
    return s;
  }

  /** De qué sesión es bifurcación (la cabecera lo guarda), sin abrirla entera. */
  static padreDe(dir: string, id: string): string | undefined {
    try { return (JSON.parse(readFileSync(path.join(dir, `${id}.jsonl`), "utf8").split("\n", 1)[0]!) as Cabecera).padreSesion?.id; } catch { return undefined; }
  }

  static listar(dir: string): ResumenSesion[] {
    if (!existsSync(dir)) return [];
    const r: ResumenSesion[] = [];
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".jsonl")).sort()) {
      const id = f.slice(0, -6);
      try {
        const s = SesionEnDisco.abrir(dir, id);
        const cab = JSON.parse(readFileSync(s.ruta, "utf8").split("\n", 1)[0]!) as Cabecera;
        const primera = [...s.entradas.values()].find((e) => e.tipo === "mensaje" && e.mensaje.rol === "usuario");
        r.push({ id, en: cab.en, origen: s.origen, entradas: s.entradas.size, ruta: s.ruta, ...(primera && primera.tipo === "mensaje" && primera.mensaje.rol === "usuario" ? { primera: primera.mensaje.texto } : {}) });
      } catch { /* sesión ilegible: no se lista */ }
    }
    return r;
  }

  private escribir(linea: unknown): void {
    appendFileSync(this.ruta, JSON.stringify(linea) + "\n");
  }

  hoja() { return this._hoja; }
  entrada(id: string) { return this.entradas.get(id); }
  dirInstantanea(punto: string) { return path.join(this.dir, `${this.id}.instantaneas`, punto); }

  anadir(cuerpo: CuerpoEntrada): Entrada {
    const e = { ...cuerpo, id: `e${this.contador + 1}`, padre: this._hoja, en: Date.now() } as Entrada;
    this.escribir(e); // si falla, la memoria no cambia
    this.contador++;
    this.entradas.set(e.id, e);
    this._hoja = e.id;
    return e;
  }

  private hasta(id: string | null): Entrada[] {
    const r: Entrada[] = [];
    for (let c = id; c; ) {
      const e = this.entradas.get(c);
      if (!e) throw new Error(`entrada desconocida: ${c}`);
      r.unshift(e);
      c = e.padre;
    }
    return r;
  }
  rama() { return this.hasta(this._hoja); }

  bifurcar(desde: string | undefined = this._hoja ?? undefined): Sesion {
    if (desde !== undefined && !this.entradas.has(desde)) throw new Error(`entrada desconocida: ${desde}`);
    const rama = this.hasta(desde ?? null);
    const nueva = SesionEnDisco.crear(this.dir, { origen: this.origen }, { padreSesion: { id: this.id, desde: desde ?? null } });
    for (const e of rama) { nueva.escribir(e); nueva.entradas.set(e.id, e); nueva._hoja = e.id; const n = /^e(\d+)$/.exec(e.id); if (n) nueva.contador = Math.max(nueva.contador, Number(n[1])); }
    return nueva;
  }

  marcarPunto(etiqueta: string) { return this.anadir({ tipo: "punto", etiqueta }).id; }

  volverA(id: string) {
    if (!this.entradas.has(id)) throw new Error(`entrada desconocida: ${id}`);
    this.escribir({ tipo: "hoja", a: id });
    this._hoja = id;
  }

  compactar(resumen: string, hasta: string): Entrada {
    if (!this.entradas.has(hasta)) throw new Error(`entrada desconocida: ${hasta}`);
    return this.anadir({ tipo: "compactacion", resumen, hasta });
  }
}
