// Almacén de la Tienda dentro del harness (NUNCA en la configuración de otro programa):
//   <raiz>/extensiones/<slug>/        lo instalado
//   <raiz>/tienda/bloqueo.json        el fichero de bloqueo: origen, versión, hash, permisos concedidos y fecha de cada cosa, y los conjuntos
//   <raiz>/tienda/config.json         qué cosas están activas
//   <raiz>/tienda/permisos.json       permisos concedidos por cosa
// Garantiza: escrituras atómicas (fichero temporal y renombrado); un fichero que queda vacío se borra (y la carpeta `tienda/` si se
// queda sin nada), de modo que desinstalar deja la raíz exactamente como estaba; un cambio de hash de lo instalado se detecta.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync, lstatSync, readlinkSync } from "node:fs";
import path from "node:path";

/** Hash de contenido de una carpeta: rutas ordenadas, modo ejecutable y bytes. Un enlace cuenta por su destino. */
export function hashCarpeta(dir: string): string {
  const h = createHash("sha256");
  const rec = (rel: string) => {
    for (const n of readdirSync(path.join(dir, rel)).sort()) {
      const r = rel ? `${rel}/${n}` : n;
      const p = path.join(dir, r);
      const s = lstatSync(p);
      if (s.isSymbolicLink()) h.update(`L ${r} ${readlinkSync(p)}\n`);
      else if (s.isDirectory()) { h.update(`D ${r}\n`); rec(r); }
      else { h.update(`F ${r} ${s.mode & 0o111 ? "x" : "-"} ${s.size}\n`); h.update(readFileSync(p)); h.update("\n"); }
    }
  };
  rec("");
  return h.digest("hex");
}

export type EntradaBloqueo = {
  readonly id: string;
  readonly nombre: string;
  readonly tipo: string;
  readonly origen: { readonly fuente: string; readonly repo: string; readonly fuenteUrl: string };
  readonly version: string;
  readonly hash: string;
  /** Carpeta bajo la raíz (relativa). Vacía para lo remoto. */
  readonly carpeta: string;
  readonly permisos: readonly string[];
  readonly fecha: string;
  /** Cómo se lanza (relativo a su carpeta) o la dirección remota. */
  readonly lanzar: { readonly argv: readonly string[] } | { readonly url: string };
  /** Plantillas que la traen. */
  readonly conjuntos: readonly string[];
  /** La persona la instaló por sí misma (no solo como parte de una plantilla). */
  readonly directa: boolean;
};

export type ConjuntoBloqueo = {
  readonly id: string;
  readonly nombre: string;
  readonly version: string;
  readonly fecha: string;
  readonly piezas: readonly string[];
  readonly permisos: readonly string[];
  readonly datos: unknown;
};

type DatosBloqueo = { version: 1; instalados: Record<string, EntradaBloqueo>; conjuntos: Record<string, ConjuntoBloqueo> };

class Fichero<T> {
  constructor(readonly ruta: string, private readonly vacio: () => T, private readonly estaVacio: (x: T) => boolean) {}
  leer(): T { try { return JSON.parse(readFileSync(this.ruta, "utf8")) as T; } catch { return this.vacio(); } }
  escribir(x: T): void {
    if (this.estaVacio(x)) { rmSync(this.ruta, { force: true }); try { rmdirSync(path.dirname(this.ruta)); } catch { /* aún hay otros ficheros */ } return; }
    mkdirSync(path.dirname(this.ruta), { recursive: true });
    const tmp = `${this.ruta}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(x, null, 2) + "\n", { mode: 0o600 });
    renameSync(tmp, this.ruta);
  }
}

export class AlmacenTienda {
  private readonly bloqueo: Fichero<DatosBloqueo>;
  private readonly config: Fichero<{ activos: string[] }>;
  private readonly permisos: Fichero<Record<string, string[]>>;

  constructor(readonly raiz: string) {
    const t = path.join(raiz, "tienda");
    this.bloqueo = new Fichero<DatosBloqueo>(path.join(t, "bloqueo.json"), () => ({ version: 1, instalados: {}, conjuntos: {} }), (x) => Object.keys(x.instalados).length === 0 && Object.keys(x.conjuntos).length === 0);
    this.config = new Fichero<{ activos: string[] }>(path.join(t, "config.json"), () => ({ activos: [] }), (x) => x.activos.length === 0);
    this.permisos = new Fichero<Record<string, string[]>>(path.join(t, "permisos.json"), () => ({}), (x) => Object.keys(x).length === 0);
  }

  carpetaDe(slug: string): string { return path.join(this.raiz, "extensiones", slug); }
  /** Carpeta donde se prepara lo que aún no está instalado. */
  carpetaTemporal(slug: string): string { return path.join(this.raiz, "extensiones", `.${slug}.instalando`); }

  datos(): DatosBloqueo { return this.bloqueo.leer(); }
  instalados(): EntradaBloqueo[] { return Object.values(this.datos().instalados); }
  activos(): string[] { return this.config.leer().activos; }
  permisosDe(id: string): string[] { return this.permisos.leer()[id] ?? []; }

  /** Escribe una entrada (y su permiso y su activación). */
  registrar(e: EntradaBloqueo): void {
    const d = this.datos(); d.instalados[e.id] = e; this.bloqueo.escribir(d);
    const c = this.config.leer(); if (!c.activos.includes(e.id)) c.activos.push(e.id); this.config.escribir(c);
    const p = this.permisos.leer(); p[e.id] = [...e.permisos]; this.permisos.escribir(p);
  }

  quitar(id: string): void {
    const d = this.datos(); delete d.instalados[id]; this.bloqueo.escribir(d);
    const c = this.config.leer(); c.activos = c.activos.filter((x) => x !== id); this.config.escribir(c);
    const p = this.permisos.leer(); delete p[id]; this.permisos.escribir(p);
  }

  conjunto(c: ConjuntoBloqueo): void { const d = this.datos(); d.conjuntos[c.id] = c; this.bloqueo.escribir(d); }
  quitarConjunto(id: string): void { const d = this.datos(); delete d.conjuntos[id]; this.bloqueo.escribir(d); }
  actualizarEntrada(e: EntradaBloqueo): void { const d = this.datos(); d.instalados[e.id] = e; this.bloqueo.escribir(d); }

  /** ¿Lo que hay en disco es lo que se instaló? */
  verificar(id: string): { ok: boolean; motivo?: string } {
    const e = this.datos().instalados[id];
    if (!e) return { ok: false, motivo: "no está en el fichero de bloqueo" };
    if (!e.carpeta) return { ok: true };
    const dir = path.join(this.raiz, e.carpeta);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return { ok: false, motivo: `falta la carpeta ${e.carpeta}` };
    const actual = hashCarpeta(dir);
    return actual === e.hash ? { ok: true } : { ok: false, motivo: `el hash de ${e.carpeta} cambió desde que se instaló (esperado ${e.hash.slice(0, 12)}…, hay ${actual.slice(0, 12)}…): alguien editó lo instalado` };
  }
}
