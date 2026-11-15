// El fichero de conexión: `<datos>/servidor.json` con la dirección, el puerto y la ficha de acceso, con permisos 0600
// (para que la app y el cliente locales lo lean). La ficha NUNCA va en los argumentos de un proceso (se verían en
// /proc/<pid>/cmdline) ni en registros.
import { chmodSync, lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { duenoVivo } from "../sesiones/index.js";

export type FichaConexion = { readonly version: 1; readonly pid: number; readonly ws: string; readonly host: string; readonly puerto: number; readonly ficha: string; readonly creado: number };

export const rutaFichaConexion = (datos: string) => path.join(datos, "servidor.json");

export function escribirFichaConexion(datos: string, f: FichaConexion): string {
  const ruta = rutaFichaConexion(datos);
  const tmp = `${ruta}.${process.pid}.${randomBytes(3).toString("hex")}`;
  writeFileSync(tmp, JSON.stringify(f), { flag: "wx", mode: 0o600 }); // nace con 0600: no hay instante con otros permisos
  chmodSync(tmp, 0o600);
  renameSync(tmp, ruta);
  return ruta;
}

export function borrarFichaConexion(datos: string): void {
  const ruta = rutaFichaConexion(datos);
  try { if ((JSON.parse(readFileSync(ruta, "utf8")) as FichaConexion).pid === process.pid) unlinkSync(ruta); } catch { /* ya no está */ }
}

/** Lee el fichero de conexión. Rechaza uno con permisos abiertos a otros o de un servidor que ya no vive. */
export function leerFichaConexion(datos: string): FichaConexion {
  const ruta = rutaFichaConexion(datos);
  let st;
  try { st = lstatSync(ruta); } catch { throw new Error(`no hay servidor en ${datos} (no existe ${ruta})`); }
  if (!st.isFile()) throw new Error(`${ruta} no es un fichero normal`);
  if ((st.mode & 0o077) !== 0) throw new Error(`${ruta} tiene permisos abiertos (${(st.mode & 0o777).toString(8)}): no me fío de su ficha; debe ser 0600`);
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) throw new Error(`${ruta} no es de este usuario`);
  const f = JSON.parse(readFileSync(ruta, "utf8")) as FichaConexion;
  if (!duenoVivo({ pid: f.pid, en: f.creado })) throw new Error(`el servidor de ${datos} (pid ${f.pid}) ya no vive`);
  return f;
}
