// Lo que el puente guarda en disco (carpeta propia, 0700; ficheros 0600): su clave fija, los teléfonos emparejados, el código
// de emparejar pendiente, las carpetas permitidas para el móvil y el estado visible del puente en marcha.
// Nada de esto contiene la ficha del harness. La clave secreta del puente no sale nunca de aquí.
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import path from "node:path";
import { aBase64, aHex, deBase64, aBase64Url } from "./bytes.js";
import { huella, nuevoPar, parDeSecreta, type ParDeClaves } from "./canal.js";
import nacl from "tweetnacl";

export const CADUCIDAD_CODIGO_MS = 5 * 60_000;
export const MAX_INTENTOS_CODIGO = 5;

export type Telefono = { readonly id: string; readonly nombre: string; readonly publica: string; readonly emparejado: string; readonly ultimaConexion?: string };
export type Pendiente = { readonly codigo: string; readonly caduca: number; readonly intentos: number };
export type EstadoPuente = { readonly pid: number; readonly host: string; readonly puerto: number; readonly direcciones: readonly string[]; readonly nombre: string; readonly desde: string };

export const idDeTelefono = (publica: Uint8Array): string => aHex(nacl.hash(publica).subarray(0, 8));

function escribirAtomico(ruta: string, contenido: string): void {
  const tmp = `${ruta}.${process.pid}.${randomBytes(3).toString("hex")}`;
  writeFileSync(tmp, contenido, { flag: "wx", mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, ruta);
}
function leerJson<T>(ruta: string, porDefecto: T): T {
  try { return JSON.parse(readFileSync(ruta, "utf8")) as T; } catch { return porDefecto; }
}

export function carpetaPorDefecto(): string {
  return process.env.ESME_MOVIL_DATOS ?? path.join(homedir(), ".local", "share", "esme-movil");
}

export class Almacen {
  private readonly cacheTel: { firma: string; valor: Telefono[] } = { firma: "", valor: [] };
  private identidadCache: ParDeClaves | undefined;

  constructor(readonly datos: string) {
    mkdirSync(datos, { recursive: true, mode: 0o700 });
    chmodSync(datos, 0o700);
  }
  private ruta(n: string) { return path.join(this.datos, n); }

  // ---- Clave fija del puente ----
  identidad(): ParDeClaves {
    if (this.identidadCache) return this.identidadCache;
    const r = this.ruta("identidad.json");
    if (existsSync(r)) {
      const st = statSync(r);
      if ((st.mode & 0o077) !== 0) throw new Error(`${r} tiene permisos abiertos: debe ser 0600`);
      const j = JSON.parse(readFileSync(r, "utf8")) as { secreta: string };
      this.identidadCache = parDeSecreta(deBase64(j.secreta));
    } else {
      const par = nuevoPar();
      escribirAtomico(r, JSON.stringify({ version: 1, secreta: aBase64(par.secreta), publica: aBase64(par.publica) }));
      this.identidadCache = par;
    }
    return this.identidadCache;
  }
  huellaPuente(): string { return huella(this.identidad().publica); }

  // ---- Teléfonos emparejados ----
  /** Lee la lista; se rehace sola si otro proceso la cambió (revocar desde la orden mientras el puente corre). */
  telefonos(): Telefono[] {
    const r = this.ruta("telefonos.json");
    let firma = "vacio";
    try { const st = statSync(r); firma = `${st.ino}:${st.size}:${st.mtimeMs}`; } catch { /* aún no existe */ }
    if (firma === this.cacheTel.firma) return this.cacheTel.valor;
    const valor = leerJson<Telefono[]>(r, []);
    this.cacheTel.firma = firma;
    this.cacheTel.valor = valor;
    return valor;
  }
  telefono(id: string): Telefono | undefined { return this.telefonos().find((t) => t.id === id); }
  registrar(nombre: string, publica: Uint8Array): Telefono {
    const id = idDeTelefono(publica);
    const lista = leerJson<Telefono[]>(this.ruta("telefonos.json"), []).filter((t) => t.id !== id);
    const nuevo: Telefono = { id, nombre: nombre.trim() || "Teléfono", publica: aBase64(publica), emparejado: new Date().toISOString() };
    lista.push(nuevo);
    escribirAtomico(this.ruta("telefonos.json"), JSON.stringify(lista, null, 1));
    return nuevo;
  }
  revocar(idONombre: string): Telefono | undefined {
    const lista = leerJson<Telefono[]>(this.ruta("telefonos.json"), []);
    const t = lista.find((x) => x.id === idONombre) ?? lista.find((x) => x.nombre === idONombre);
    if (!t) return undefined;
    escribirAtomico(this.ruta("telefonos.json"), JSON.stringify(lista.filter((x) => x.id !== t.id), null, 1));
    return t;
  }
  anotarConexion(id: string): void {
    const lista = leerJson<Telefono[]>(this.ruta("telefonos.json"), []);
    const i = lista.findIndex((t) => t.id === id);
    if (i < 0) return;
    lista[i] = { ...lista[i]!, ultimaConexion: new Date().toISOString() };
    escribirAtomico(this.ruta("telefonos.json"), JSON.stringify(lista, null, 1));
  }

  // ---- Código de un solo uso ----
  /** Crea un código nuevo (128 bits) y anula el anterior. Caduca en 5 minutos. */
  nuevoCodigo(ahora = Date.now(), caducidadMs = CADUCIDAD_CODIGO_MS): { codigo: Uint8Array; caduca: number } {
    const codigo = randomBytes(16);
    const caduca = ahora + caducidadMs;
    escribirAtomico(this.ruta("pendiente.json"), JSON.stringify({ codigo: aBase64Url(codigo), caduca, intentos: 0 } satisfies Pendiente));
    return { codigo: new Uint8Array(codigo), caduca };
  }
  pendiente(): Pendiente | undefined { return existsSync(this.ruta("pendiente.json")) ? leerJson<Pendiente | undefined>(this.ruta("pendiente.json"), undefined) : undefined; }
  anotarIntentoFallido(): number {
    const p = this.pendiente();
    if (!p) return 0;
    const intentos = p.intentos + 1;
    if (intentos >= MAX_INTENTOS_CODIGO) this.quitarPendiente();
    else escribirAtomico(this.ruta("pendiente.json"), JSON.stringify({ ...p, intentos } satisfies Pendiente));
    return intentos;
  }
  quitarPendiente(): void { try { unlinkSync(this.ruta("pendiente.json")); } catch { /* ya no está */ } }

  // ---- Carpetas permitidas para el móvil ----
  carpetas(): string[] { return leerJson<string[]>(this.ruta("carpetas.json"), []); }
  permitirCarpeta(carpeta: string): string {
    const real = realpathSync(path.resolve(carpeta));
    if (!lstatSync(real).isDirectory()) throw new Error(`${real} no es una carpeta`);
    if (real === path.parse(real).root || real === realpathSync(homedir())) throw new Error("por seguridad no se puede permitir la raíz ni toda tu carpeta personal: elige una carpeta de proyecto");
    const lista = this.carpetas();
    if (!lista.includes(real)) escribirAtomico(this.ruta("carpetas.json"), JSON.stringify([...lista, real], null, 1));
    return real;
  }
  quitarCarpeta(carpeta: string): boolean {
    let real = path.resolve(carpeta);
    try { real = realpathSync(real); } catch { /* ya no existe: se quita tal cual */ }
    const lista = this.carpetas();
    if (!lista.includes(real)) return false;
    escribirAtomico(this.ruta("carpetas.json"), JSON.stringify(lista.filter((c) => c !== real), null, 1));
    return true;
  }
  /** La ruta real de `carpeta` si es una de las permitidas o está dentro de una; si no, `undefined`. */
  resolverCarpeta(carpeta: string): string | undefined {
    let real: string;
    try { real = realpathSync(path.resolve(carpeta)); if (!lstatSync(real).isDirectory()) return undefined; } catch { return undefined; }
    for (const c of this.carpetas()) { if (real === c || real.startsWith(c + path.sep)) return real; }
    return undefined;
  }

  // ---- Estado visible del puente en marcha (sin secretos) ----
  escribirEstado(e: EstadoPuente): void { escribirAtomico(this.ruta("puente.json"), JSON.stringify(e)); }
  leerEstado(): EstadoPuente | undefined {
    const e = leerJson<EstadoPuente | undefined>(this.ruta("puente.json"), undefined);
    if (!e) return undefined;
    try { process.kill(e.pid, 0); } catch { return undefined; }
    return e;
  }
  borrarEstado(): void { try { const e = leerJson<EstadoPuente | undefined>(this.ruta("puente.json"), undefined); if (e?.pid === process.pid) unlinkSync(this.ruta("puente.json")); } catch { /* ya no está */ } }
}
