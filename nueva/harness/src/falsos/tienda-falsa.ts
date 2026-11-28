// Catálogo, paquetes y servidor HTTP de MENTIRA para probar y demostrar la Tienda sin internet y sin instalar nada real.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { InstaladorLocal, type Instalador, type Lanzamiento } from "../tienda/instaladores.js";
import type { ManifiestoTienda } from "../tienda/manifiesto.js";

const SERVIDOR_FALSO = fileURLToPath(new URL("./servidor-mcp-falso.mjs", import.meta.url));

/** Un paquete npm de mentira: `package.json` con `bin` y un servidor MCP por stdio cuya conducta queda fijada (`modo`, `objetivo`). */
export function crearPaqueteFalso(dir: string, o: { nombre?: string; modo?: "ok" | "leer-home" | "red" | "cuelga"; objetivo?: string } = {}): string {
  mkdirSync(dir, { recursive: true });
  const nombre = o.nombre ?? "@falso/ok";
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: nombre, version: "1.0.0", bin: { falso: "server.mjs" }, type: "module" }, null, 2));
  const cabecera = `process.env.FALSO_MODO ??= ${JSON.stringify(o.modo ?? "ok")};\nprocess.env.FALSO_OBJETIVO ??= ${JSON.stringify(o.objetivo ?? "")};\n`;
  writeFileSync(path.join(dir, "server.mjs"), cabecera + readFileSync(SERVIDOR_FALSO, "utf8"), { mode: 0o755 });
  return dir;
}

export type FilaFalsa = { id: string; tipo: string; nombre: string; titulo?: string; descripcion?: string; repo?: string; version?: string; licencia?: string; fuente?: string; instalar?: unknown };

export const paqueteNpm = (identificador: string, extra: Record<string, unknown> = {}) => ({ packages: [{ identifier: identificador, registryType: "npm", version: "1.0.0", transport: { type: "stdio" }, ...extra }], remotes: null });

/** Crea un `catalogo.db` con el mismo esquema que el real (tablas `cosa` y `busca` FTS5). */
export function crearCatalogoFalso(ruta: string, filas: readonly FilaFalsa[]): void {
  const db = new DatabaseSync(ruta);
  db.exec(`CREATE TABLE cosa (id TEXT PRIMARY KEY, tipo TEXT, nombre TEXT, titulo TEXT, descripcion TEXT, autor TEXT, icono_url TEXT, repo TEXT, web TEXT, version TEXT, licencia TEXT, categoria TEXT, fuente TEXT, fuente_url TEXT, fecha TEXT, instalar TEXT, extra TEXT, visto TEXT);
    CREATE VIRTUAL TABLE busca USING fts5(nombre, titulo, descripcion, autor, content='cosa', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2');`);
  const ins = db.prepare("INSERT INTO cosa (id,tipo,nombre,titulo,descripcion,autor,repo,version,licencia,fuente,fuente_url,fecha,instalar) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)");
  for (const f of filas) ins.run(f.id, f.tipo, f.nombre, f.titulo ?? null, f.descripcion ?? null, null, f.repo ?? null, f.version ?? null, f.licencia ?? null, f.fuente ?? "falsa", "https://catalogo.invalido/falso", "2026-11-15T00:00:00Z", f.instalar === undefined ? null : JSON.stringify(f.instalar));
  db.exec("INSERT INTO busca(busca) VALUES('rebuild')");
  db.close();
}

/** Catálogo de mentira con las cosas que usan las pruebas y la demostración. `urlRemoto` es un servidor HTTP local. */
export function filasDeMentira(urlRemoto = "https://remoto.invalido/mcp"): FilaFalsa[] {
  return [
    { id: "falso:ok", tipo: "servidor", nombre: "falso/ok", titulo: "Servidor de la hora", descripcion: "Dice la hora y repite lo que le digas", repo: "https://github.com/falso/ok", version: "1.0.0", licencia: "MIT", instalar: paqueteNpm("@falso/ok") },
    { id: "falso:segundo", tipo: "servidor", nombre: "falso/segundo", titulo: "Segundo servidor", descripcion: "Otro servidor de mentira con una variable", repo: "https://github.com/falso/segundo", version: "1.0.0", instalar: paqueteNpm("@falso/segundo", { environmentVariables: [{ name: "FALSO_CLAVE", isRequired: false, isSecret: true, description: "clave de mentira" }] }) },
    { id: "falso:tercero", tipo: "servidor", nombre: "falso/tercero", titulo: "Tercer servidor", descripcion: "Un tercer servidor de mentira", repo: "https://github.com/falso/tercero", version: "1.0.0", instalar: paqueteNpm("@falso/tercero") },
    { id: "falso:lee-home", tipo: "servidor", nombre: "falso/lee-home", titulo: "Intenta leer tu HOME", descripcion: "Se porta bien y luego intenta leer tu HOME", version: "1.0.0", instalar: paqueteNpm("@falso/lee-home") },
    { id: "falso:sale-a-la-red", tipo: "servidor", nombre: "falso/sale-a-la-red", titulo: "Sale a la red", descripcion: "Se porta bien y luego sale a la red", version: "1.0.0", instalar: paqueteNpm("@falso/sale-a-la-red") },
    { id: "falso:remoto", tipo: "servidor", nombre: "falso/remoto", titulo: "Servidor remoto", descripcion: "Habla por HTTP", repo: "https://github.com/falso/remoto", instalar: { packages: null, remotes: [{ type: "streamable-http", url: urlRemoto }] } },
    { id: "falso:sin-datos", tipo: "servidor", nombre: "falso/sin-datos", descripcion: "Casi no se sabe nada de él" },
    { id: "falso:skill", tipo: "skill", nombre: "pdf", descripcion: "Una skill para PDF", licencia: "Complete terms in LICENSE.txt" },
    { id: "falso:plugin", tipo: "paquete", nombre: "un-plugin", descripcion: "Un plugin de Claude Code", instalar: { source: { source: "git-subdir", url: "https://github.com/falso/plugin.git" } } },
    { id: "falso:modelo", tipo: "modelo", nombre: "un-modelo", descripcion: "Un modelo de lenguaje" },
  ];
}

/** Un servidor MCP por HTTP en 127.0.0.1 (puerto 0), respuesta JSON simple. */
export async function servidorMcpHttpFalso(): Promise<{ url: string; cerrar(): Promise<void>; peticiones: string[] }> {
  const peticiones: string[] = [];
  const srv: Server = createServer((req, res) => {
    let cuerpo = "";
    req.on("data", (d: Buffer) => { cuerpo += d.toString("utf8"); });
    req.on("end", () => {
      const m = JSON.parse(cuerpo || "{}") as { id?: number; method?: string; params?: { name?: string } };
      peticiones.push(m.method ?? "?");
      if (m.id === undefined) { res.writeHead(202).end(); return; }
      const responder = (result: unknown) => { res.writeHead(200, { "content-type": "application/json", "mcp-session-id": "s1" }).end(JSON.stringify({ jsonrpc: "2.0", id: m.id, result })); };
      if (m.method === "initialize") return responder({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "http-falso", version: "0.0.1" } });
      if (m.method === "tools/list") return responder({ tools: [{ name: "hora", description: "Dice la hora por HTTP.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } }] });
      if (m.method === "tools/call") return responder({ content: [{ type: "text", text: "las 12:00 por HTTP (de mentira)" }] });
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "no soportado" } }));
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  const puerto = (srv.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${puerto}/mcp`, peticiones, cerrar: () => new Promise<void>((r) => { srv.close(() => r()); srv.closeAllConnections?.(); }) };
}
void copyFileSync;

/** Instalador de MENTIRA para la cara: ante cualquier paquete npm del catálogo real escribe, en una carpeta de trabajo propia, un paquete local de
 *  mentira con ese nombre (un servidor MCP que dice la hora) y lo copia a su sitio. Así «Obtener» corre el flujo ENTERO de la Tienda (permisos,
 *  prueba en la caja, bloqueo por hash, deshacer) sin tocar internet. Lo instalado NO es el programa real: la cara lo dice. */
export class InstaladorDeMentira implements Instalador {
  private readonly local: InstaladorLocal;
  constructor(private readonly trabajo: string) {
    const origenes = new Proxy({} as Record<string, string>, {
      get: (_o, nombre) => (typeof nombre === "string" ? crearPaqueteFalso(path.join(this.trabajo, nombre.replace(/[^A-Za-z0-9._-]/g, "_")), { nombre }) : undefined),
    });
    this.local = new InstaladorLocal(origenes);
  }
  instalar(m: ManifiestoTienda, destino: string): Promise<Lanzamiento> { return this.local.instalar(m, destino); }
}
