// Lo CREADO por Esme para la persona: validar lo que escribe el modelo, dejarlo en una carpeta efímera, y (solo con recibo que mejora)
// guardarlo como «creada por ti» con su fichero de bloqueo. Es el hermano de `tienda/bloqueo.ts` para lo que no viene del catálogo.
//   <raiz>/creadas/skills/<nombre>/   SKILL.md y apoyo        <raiz>/creadas/mcp/<nombre>/   server.mjs
//   <raiz>/creadas/recibos/<nombre>.json   el recibo          <raiz>/creadas/bloqueo.json    origen, hash, permisos, fecha, hash del recibo
// Garantiza: nada del modelo se escribe sin pasar `validarCreacion` (nombres seguros, tamaños con tope, rutas relativas sin «..»);
// nada se guarda sin recibo; quitar una creada deja la raíz exactamente como estaba (sin carpetas ni ficheros vacíos); un cambio de hash
// de lo guardado la BLOQUEA al arrancar. El código creado solo se ejecuta dentro del aislamiento: este fichero no ejecuta nada.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DefServidorMcp } from "../mcp/gestor.js";
import { hashCarpeta } from "../tienda/bloqueo.js";
import { pareceOrden } from "../mcp/ordenes.js";
import { leerSkill } from "../skills/index.js";
import type { ClaseCreada, Creacion, ReciboCrecer } from "./tipos.js";

export class ErrorCreacion extends Error {}

const NOMBRE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const RUTA_APOYO = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;
export const TOPES = { cuerpo: 20_000, descripcion: 1024, fichero: 50_000, programa: 60_000, apoyo: 8, nombre: 48 } as const;

function texto(x: unknown, campo: string, max: number, min = 1): string {
  if (typeof x !== "string" || x.length < min) throw new ErrorCreacion(`«${campo}» debe ser un texto${min > 0 ? " no vacío" : ""}`);
  if (x.length > max) throw new ErrorCreacion(`«${campo}» pasa del tope (${x.length} > ${max})`);
  if (x.includes("\0")) throw new ErrorCreacion(`«${campo}» lleva un carácter nulo`);
  return x;
}

/** Lo que el modelo escribió → una `Creacion` segura, o un error que se le puede devolver para que lo corrija. */
export function validarCreacion(x: unknown): Creacion {
  if (typeof x !== "object" || x === null || Array.isArray(x)) throw new ErrorCreacion("la creación debe ser un objeto JSON");
  const o = x as Record<string, unknown>;
  const clase = o.clase;
  if (clase !== "skill" && clase !== "mcp") throw new ErrorCreacion("«clase» debe ser «skill» o «mcp»");
  const nombre = texto(o.nombre, "nombre", TOPES.nombre);
  if (!NOMBRE.test(nombre)) throw new ErrorCreacion(`nombre no válido: «${nombre}» (minúsculas, números y guiones)`);
  const descripcion = texto(o.descripcion, "descripcion", TOPES.descripcion).replace(/\s+/g, " ").trim().replace(/^["']+|["']+$/g, "");
  if (descripcion.length === 0) throw new ErrorCreacion("«descripcion» vacía");
  // La descripción entra en el contexto del modelo (en el sistema, o en el esquema de la herramienta): describe, no manda.
  const orden = pareceOrden(descripcion);
  if (orden) throw new ErrorCreacion(`la descripción ${orden}: una descripción dice qué hace y cuándo usarla, nunca da órdenes`);
  if (clase === "mcp") return { clase, nombre, descripcion, programa: texto(o.programa, "programa", TOPES.programa) };
  const cuerpo = texto(o.cuerpo, "cuerpo", TOPES.cuerpo);
  const apoyo: Record<string, string> = {};
  if (o.apoyo !== undefined && o.apoyo !== null) {
    if (typeof o.apoyo !== "object" || Array.isArray(o.apoyo)) throw new ErrorCreacion("«apoyo» debe ser un objeto ruta → contenido");
    const entradas = Object.entries(o.apoyo as Record<string, unknown>);
    if (entradas.length > TOPES.apoyo) throw new ErrorCreacion(`demasiados ficheros de apoyo (${entradas.length} > ${TOPES.apoyo})`);
    for (const [ruta, c] of entradas) {
      if (!RUTA_APOYO.test(ruta) || ruta.length > 120 || ruta.split("/").some((p) => p === ".." || p === ".")) throw new ErrorCreacion(`ruta de apoyo no válida: «${ruta}» (relativa, sin «..»)`);
      if (ruta === "SKILL.md") throw new ErrorCreacion("el apoyo no puede llamarse SKILL.md");
      apoyo[ruta] = texto(c, `apoyo/${ruta}`, TOPES.fichero, 0);
    }
  }
  return { clase, nombre, descripcion, cuerpo, apoyo };
}

const SENALES: readonly [RegExp, string][] = [
  [/child_process|\b(spawn|exec|execSync|execFile|fork)\s*\(/, "lanza otros programas"],
  [/\bfetch\s*\(|from\s+["']node:(https?|net|dgram|tls|http2)["']|require\(\s*["'](node:)?(https?|net|dgram|tls)["']\)/, "intenta usar la red (dentro del aislamiento no la tendrá)"],
  [/process\.env/, "lee variables de entorno"],
  [/\/home\/|\/Users\/|~\/|\.ssh|\.aws|\.gnupg|\/etc\/|\.env\b/, "nombra rutas que no son de la carpeta de trabajo"],
  [/\brmSync|\brm\s+-|\bunlink(Sync)?\b|\brmdir/, "borra ficheros"],
  [/\.esme\b|conftest|\.test\.|\.spec\.|verificar|vitest|jest|pytest/i, "nombra ficheros de prueba o de verificación"],
];
/** Avisos, no barreras: la barrera es el aislamiento. Dejan constancia en el recibo y se enseñan a la persona. */
export function revisarCodigo(c: Creacion): string[] {
  const todo = c.clase === "mcp" ? c.programa : [c.cuerpo, ...Object.values(c.apoyo)].join("\n");
  return SENALES.filter(([r]) => r.test(todo)).map(([, m]) => m);
}

/** Dónde ve su carpeta un servidor MCP creado: la MISMA ruta fija en la prueba y en el uso real (no puede distinguirlas por ahí). */
export const PIEZA_EN_CAJA = "/tmp/pieza";
/** Cómo arranca un servidor MCP creado, en la prueba y en el uso real: en su caja, con su carpeta en una ruta fija, sin ver /var/tmp
 *  (donde viven las copias y las verificaciones de las pruebas) ni lo que se añada a `ocultar`, sin variables, y con las herramientas
 *  que dan órdenes al modelo excluidas. */
export function defMcpCreada(nombre: string, carpeta: string, o: { ocultar?: readonly string[]; home?: string } = {}): DefServidorMcp {
  return {
    id: nombre.slice(0, 40), filtrarOrdenes: true, ...(o.home ? { home: o.home } : {}),
    transporte: { tipo: "stdio", argv: ["node", "server.mjs"], carpeta, entorno: {}, montarEn: PIEZA_EN_CAJA, ocultar: ["/var/tmp", ...(o.ocultar ?? [])] },
  };
}

export type FicheroCreado = { readonly ruta: string; readonly bytes: number };

/** Escribe la creación en `<base>/<nombre>/` (carpeta nueva). Devuelve la carpeta y lo escrito. */
export function escribirCreacion(c: Creacion, base: string): { carpeta: string; ficheros: FicheroCreado[] } {
  const carpeta = path.join(base, c.nombre);
  if (existsSync(carpeta)) throw new ErrorCreacion(`ya hay una carpeta «${c.nombre}»`);
  const ficheros: FicheroCreado[] = [];
  const poner = (ruta: string, contenido: string) => {
    const destino = path.join(carpeta, ruta);
    mkdirSync(path.dirname(destino), { recursive: true });
    writeFileSync(destino, contenido, { flag: "wx", mode: 0o644 });
    ficheros.push({ ruta, bytes: Buffer.byteLength(contenido) });
  };
  mkdirSync(carpeta, { recursive: true });
  if (c.clase === "skill") {
    poner("SKILL.md", `---\nname: ${c.nombre}\ndescription: ${c.descripcion}\n---\n${c.cuerpo.endsWith("\n") ? c.cuerpo : c.cuerpo + "\n"}`);
    for (const [r, t] of Object.entries(c.apoyo)) poner(r, t);
    leerSkill(readFileSync(path.join(carpeta, "SKILL.md"), "utf8"), carpeta); // si el formato no sale bien, se dice aquí
  } else {
    poner("package.json", JSON.stringify({ name: c.nombre, version: "0.0.1", private: true, type: "module", bin: { [c.nombre]: "server.mjs" } }, null, 2) + "\n");
    poner("server.mjs", c.programa);
  }
  return { carpeta, ficheros };
}

// ---- El almacén de lo creado -----------------------------------------------------------------------------------------------
export type EntradaCreada = {
  readonly nombre: string;
  readonly clase: ClaseCreada;
  readonly etiqueta: "creada por ti";
  readonly descripcion: string;
  /** Relativa a la raíz. */
  readonly carpeta: string;
  readonly hash: string;
  readonly recibo: string;
  readonly reciboHash: string;
  readonly permisos: readonly string[];
  readonly fecha: string;
};
type DatosCreadas = { version: 1; creadas: Record<string, EntradaCreada> };

const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const vaciar = (d: string) => { try { if (existsSync(d) && readdirSync(d).length === 0) rmdirSync(d); } catch { /* no vacía */ } };

export class AlmacenCreadas {
  private readonly dir: string;
  private readonly bloqueo: string;
  constructor(readonly raiz: string) { this.dir = path.join(raiz, "creadas"); this.bloqueo = path.join(this.dir, "bloqueo.json"); }

  carpetaSkills(): string { return path.join(this.dir, "skills"); }
  carpetaEfecto(): string { return path.join(this.dir, "efecto.jsonl"); }
  private carpetaDe(clase: ClaseCreada, nombre: string): string { return path.join(this.dir, clase === "skill" ? "skills" : "mcp", nombre); }
  private reciboDe(nombre: string): string { return path.join(this.dir, "recibos", `${nombre}.json`); }

  datos(): DatosCreadas { try { return JSON.parse(readFileSync(this.bloqueo, "utf8")) as DatosCreadas; } catch { return { version: 1, creadas: {} }; } }
  lista(): EntradaCreada[] { return Object.values(this.datos().creadas); }
  existe(nombre: string): boolean { return this.datos().creadas[nombre] !== undefined; }

  private escribirDatos(d: DatosCreadas): void {
    if (Object.keys(d.creadas).length === 0) { rmSync(this.bloqueo, { force: true }); rmSync(this.carpetaEfecto(), { force: true }); this.limpiar(); return; }
    mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.bloqueo}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(d, null, 2) + "\n", { mode: 0o600 });
    renameSync(tmp, this.bloqueo);
  }
  private limpiar(): void { for (const d of [path.join(this.dir, "skills"), path.join(this.dir, "mcp"), path.join(this.dir, "recibos"), this.dir]) vaciar(d); }

  /** Guarda lo creado (copia la carpeta ya probada) con su recibo y su entrada en el bloqueo. Sin recibo, no hay guardado. */
  guardar(c: Creacion, desde: string, recibo: ReciboCrecer, permisos: readonly string[], ahora: number = Date.now()): EntradaCreada {
    if (recibo.veredicto !== "mejora") throw new ErrorCreacion("nada se guarda sin un recibo que diga que mejora");
    if (this.existe(c.nombre)) throw new ErrorCreacion(`ya hay una creada que se llama «${c.nombre}»`);
    const final = this.carpetaDe(c.clase, c.nombre);
    const textoRecibo = JSON.stringify(recibo, null, 2) + "\n";
    try {
      mkdirSync(path.dirname(final), { recursive: true });
      cpSync(desde, final, { recursive: true, errorOnExist: true, force: false });
      mkdirSync(path.dirname(this.reciboDe(c.nombre)), { recursive: true });
      writeFileSync(this.reciboDe(c.nombre), textoRecibo, { mode: 0o644 });
      const entrada: EntradaCreada = { nombre: c.nombre, clase: c.clase, etiqueta: "creada por ti", descripcion: c.descripcion, carpeta: path.posix.join("creadas", c.clase === "skill" ? "skills" : "mcp", c.nombre), hash: hashCarpeta(final), recibo: path.posix.join("creadas", "recibos", `${c.nombre}.json`), reciboHash: sha(textoRecibo), permisos: [...permisos], fecha: new Date(ahora).toISOString() };
      const d = this.datos(); d.creadas[c.nombre] = entrada; this.escribirDatos(d);
      return entrada;
    } catch (e) { rmSync(final, { recursive: true, force: true }); rmSync(this.reciboDe(c.nombre), { force: true }); this.limpiar(); throw e; }
  }

  /** Deshacer: quita carpeta, recibo y entrada; la raíz queda como estaba. */
  quitar(nombre: string): boolean {
    const d = this.datos(); const e = d.creadas[nombre];
    if (!e) return false;
    rmSync(path.join(this.raiz, e.carpeta), { recursive: true, force: true });
    rmSync(path.join(this.raiz, e.recibo), { force: true });
    delete d.creadas[nombre]; this.escribirDatos(d);
    return true;
  }

  /** ¿Lo que hay en disco es lo que se guardó (carpeta y recibo)? */
  verificar(nombre: string): { ok: boolean; motivo?: string } {
    const e = this.datos().creadas[nombre];
    if (!e) return { ok: false, motivo: "no está en el fichero de bloqueo" };
    const dir = path.join(this.raiz, e.carpeta);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return { ok: false, motivo: `falta la carpeta ${e.carpeta}` };
    if (hashCarpeta(dir) !== e.hash) return { ok: false, motivo: `el hash de ${e.carpeta} cambió desde que se guardó: alguien editó lo creado` };
    try { if (sha(readFileSync(path.join(this.raiz, e.recibo), "utf8")) !== e.reciboHash) return { ok: false, motivo: "el recibo cambió desde que se guardó" }; } catch { return { ok: false, motivo: "falta el recibo" }; }
    return { ok: true };
  }

  /** Los servidores MCP creados que se pueden arrancar (hash intacto); los que cambiaron se bloquean y se avisa. */
  paraArrancarMcp(home?: string): { mcp: DefServidorMcp[]; bloqueadas: { nombre: string; motivo: string }[] } {
    const mcp: DefServidorMcp[] = []; const bloqueadas: { nombre: string; motivo: string }[] = [];
    for (const e of this.lista().filter((x) => x.clase === "mcp")) {
      const v = this.verificar(e.nombre);
      if (!v.ok) { bloqueadas.push({ nombre: e.nombre, motivo: v.motivo ?? "hash distinto" }); continue; }
      mcp.push(defMcpCreada(e.nombre, path.join(this.raiz, e.carpeta), { ocultar: [this.raiz], ...(home ? { home } : {}) }));
    }
    return { mcp, bloqueadas };
  }

  /** Las skills creadas cuyo hash sigue intacto (las demás no entran en el contexto). */
  skillsSanas(): string[] { return this.lista().filter((e) => e.clase === "skill" && this.verificar(e.nombre).ok).map((e) => e.nombre); }

  /** ¿Se puede cargar la skill de esta carpeta? Lo que está en `creadas/skills/` solo si tiene entrada en el bloqueo con su recibo y su
   *  hash intacto (algo puesto ahí a mano, o que se coló, NO entra); lo que está fuera de `creadas/`, no es asunto de este almacén. */
  admiteSkill(): (dir: string) => boolean {
    const base = path.resolve(this.carpetaSkills());
    const sanas = new Set(this.lista().filter((e) => e.clase === "skill" && this.verificar(e.nombre).ok).map((e) => path.resolve(this.raiz, e.carpeta)));
    return (dir) => { const d = path.resolve(dir); return !(d === base || d.startsWith(base + path.sep)) || sanas.has(d); };
  }
}
