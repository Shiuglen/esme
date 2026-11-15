// Lector del catálogo local de la Tienda (SQLite, solo lectura): `catalogo/catalogo.db`, tablas `cosa` y `busca` (FTS5).
// Todo texto que sale de aquí es DATO de la fuente (descripciones, nombres, direcciones): nunca instrucciones.
import { DatabaseSync } from "node:sqlite";

export type TipoCosa = "servidor" | "skill" | "paquete" | "modelo";
export type Cosa = {
  readonly id: string;
  readonly tipo: TipoCosa;
  readonly nombre: string;
  readonly titulo: string;
  readonly descripcion: string;
  readonly autor: string;
  readonly repo: string;
  readonly web: string;
  readonly version: string;
  readonly licencia: string;
  readonly fuente: string;
  readonly fuenteUrl: string;
  readonly fecha: string;
  /** JSON de la columna `instalar` ya leído (o undefined si no hay). */
  readonly instalar: unknown;
};

const COLUMNAS = "c.id, c.tipo, c.nombre, c.titulo, c.descripcion, c.autor, c.repo, c.web, c.version, c.licencia, c.fuente, c.fuente_url, c.fecha, c.instalar";
type Fila = Record<string, string | null>;
const t = (x: string | null | undefined) => (x === null || x === undefined || x === "None" ? "" : x);

function aCosa(f: Fila): Cosa {
  let instalar: unknown;
  try { instalar = f.instalar ? JSON.parse(f.instalar) : undefined; } catch { instalar = undefined; }
  return {
    id: t(f.id), tipo: t(f.tipo) as TipoCosa, nombre: t(f.nombre), titulo: t(f.titulo), descripcion: t(f.descripcion), autor: t(f.autor),
    repo: t(f.repo), web: t(f.web), version: t(f.version), licencia: t(f.licencia), fuente: t(f.fuente), fuenteUrl: t(f.fuente_url), fecha: t(f.fecha), instalar,
  };
}

export class Catalogo {
  private readonly db: DatabaseSync;
  constructor(ruta: string) { this.db = new DatabaseSync(ruta, { readOnly: true }); }

  /** Búsqueda por palabras (todas deben aparecer). Las palabras se entrecomillan: nada de lo escrito llega a la sintaxis de FTS5. */
  buscar(consulta: string, o: { tipo?: TipoCosa; limite?: number } = {}): Cosa[] {
    const palabras = consulta.match(/[\p{L}\p{N}]+/gu)?.slice(0, 8) ?? [];
    if (palabras.length === 0) return [];
    const q = palabras.map((p) => `"${p}"`).join(" ");
    const limite = Math.min(Math.max(o.limite ?? 20, 1), 50);
    const sql = `SELECT ${COLUMNAS} FROM busca b JOIN cosa c ON c.rowid = b.rowid WHERE busca MATCH ?${o.tipo ? " AND c.tipo = ?" : ""} ORDER BY bm25(busca) LIMIT ?`;
    const filas = this.db.prepare(sql).all(...(o.tipo ? [q, o.tipo, limite] : [q, limite])) as Fila[];
    return filas.map(aCosa);
  }

  /** Búsqueda «cualquiera de las palabras» (con prefijo), ordenada por bm25: para encontrar candidatos a una petición larga. Las palabras
   *  se limpian igual que en `buscar`: nada de lo escrito llega a la sintaxis de FTS5. */
  buscarCualquiera(palabras: readonly string[], o: { tipo?: TipoCosa; limite?: number } = {}): Cosa[] {
    const limpias = [...new Set(palabras.flatMap((p) => p.match(/[\p{L}\p{N}]+/gu) ?? []).filter((p) => p.length >= 2))].slice(0, 12);
    if (limpias.length === 0) return [];
    const q = limpias.map((p) => `"${p}"*`).join(" OR ");
    const limite = Math.min(Math.max(o.limite ?? 20, 1), 50);
    const sql = `SELECT ${COLUMNAS} FROM busca b JOIN cosa c ON c.rowid = b.rowid WHERE busca MATCH ?${o.tipo ? " AND c.tipo = ?" : ""} ORDER BY bm25(busca) LIMIT ?`;
    const filas = this.db.prepare(sql).all(...(o.tipo ? [q, o.tipo, limite] : [q, limite])) as Fila[];
    return filas.map(aCosa);
  }

  ficha(id: string): Cosa | undefined {
    const f = this.db.prepare(`SELECT ${COLUMNAS} FROM cosa c WHERE c.id = ?`).get(id) as Fila | undefined;
    return f ? aCosa(f) : undefined;
  }

  cerrar(): void { this.db.close(); }
}
