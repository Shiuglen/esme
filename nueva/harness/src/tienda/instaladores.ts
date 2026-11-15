// Instaladores: ponen el contenido de una cosa en una carpeta que se les da. Son el ÚNICO punto que toca la red al instalar.
//  - `InstaladorNpm`: `npm install --prefix <destino> --ignore-scripts` DENTRO del aislamiento con red (nunca ejecuta los scripts de
//    instalación del paquete). Sin probar contra el registro real en este paso (sin internet en las pruebas).
//  - `InstaladorLocal`: copia carpetas locales de mentira (para pruebas y para la demostración).
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync } from "node:fs";
import path from "node:path";
import { AislamientoBwrap } from "../aislamiento/bwrap.js";
import type { ManifiestoTienda } from "./manifiesto.js";

export type Lanzamiento = { readonly argv: readonly string[] };
export interface Instalador {
  /** Deja la cosa lista en `destino` (carpeta nueva y vacía) y dice cómo se lanza (rutas relativas a `destino`). */
  instalar(m: ManifiestoTienda, destino: string): Promise<Lanzamiento>;
}

// Lo que el catálogo dice (nombre, versión, registro) es DATO de fuera: antes de pasarlo a un sistema de ficheros o a una orden se valida.
/** Nombre de paquete npm: `nombre` o `@ámbito/nombre`, sin `..`, barras de más, `:` ni opciones. */
export const NOMBRE_NPM = /^(@[A-Za-z0-9][A-Za-z0-9._~-]*\/)?[A-Za-z0-9][A-Za-z0-9._~-]*$/;
/** Versión, rango o etiqueta (1.2.3, ^1.2, >=1 <2, latest…): nada que empiece por «-» ni con «:» o «/» (URL, git, file, alias). */
export const VERSION_NPM = /^[A-Za-z0-9^~<>=*][A-Za-z0-9._+~^<>=|* -]{0,63}$/;

export function validarNombreNpm(paquete: string): string {
  if (!NOMBRE_NPM.test(paquete) || paquete.length > 214) throw new Error(`el nombre de paquete «${paquete.slice(0, 80)}» no es un nombre de npm válido`);
  return paquete;
}
export function validarVersionNpm(version: string): string {
  if (!VERSION_NPM.test(version)) throw new Error(`la versión «${version.slice(0, 80)}» no es una versión, rango ni etiqueta de npm válida (no se aceptan opciones, URL ni rutas)`);
  return version;
}
export function validarRegistroNpm(registro: string): string {
  let u: URL;
  try { u = new URL(registro); } catch { throw new Error(`el registro «${registro.slice(0, 80)}» no es una dirección válida`); }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && /^(127\.0\.0\.1|localhost|\[::1\])$/.test(u.hostname))) throw new Error(`el registro «${u.host}» debe ser https`);
  if (/['"\s\\`$;&|<>()]/.test(registro) || registro.startsWith("-")) throw new Error("el registro lleva caracteres no permitidos");
  return registro;
}

/** Lo que ocupa una ruta relativa respecto a una carpeta: ¿cae dentro (sin salir con `..`)? */
export const estaDentro = (carpeta: string, ruta: string): boolean => {
  const r = path.relative(path.resolve(carpeta), path.resolve(carpeta, ruta));
  return r !== "" && r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r);
};

/** Lo instalado no puede apuntar fuera de su carpeta: un enlace cuyo destino sale de ella se hasheaba solo por su texto, y cambiar lo de
 *  fuera después no se notaba. Devuelve los enlaces que salen (vacío si todo está dentro). */
export function enlacesQueSalen(dir: string): string[] {
  const salen: string[] = [];
  const raiz = path.resolve(dir);
  const rec = (rel: string) => {
    for (const n of readdirSync(path.join(raiz, rel))) {
      const r = rel ? `${rel}/${n}` : n;
      const p = path.join(raiz, r);
      const s = lstatSync(p);
      if (s.isSymbolicLink()) {
        const destino = path.resolve(path.dirname(p), readlinkSync(p));
        const d = path.relative(raiz, destino);
        if (d === ".." || d.startsWith(".." + path.sep) || path.isAbsolute(d)) salen.push(`${r} → ${readlinkSync(p)}`);
      } else if (s.isDirectory()) rec(r);
    }
  };
  rec("");
  return salen;
}

/** El programa de un paquete npm: la primera entrada de `bin` (o `main`), como `node <ruta>`. El paquete y su programa tienen que
 *  quedarse DENTRO de `destino`: lo que el hash de la carpeta no cubre no puede ser lo que se ejecuta. */
export function lanzamientoNode(destino: string, paquete: string): Lanzamiento {
  validarNombreNpm(paquete);
  const dir = path.join(destino, "node_modules", paquete);
  const pj = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as { bin?: string | Record<string, string>; main?: string };
  const bin = typeof pj.bin === "string" ? pj.bin : pj.bin ? Object.values(pj.bin)[0] : pj.main;
  if (!bin) throw new Error(`el paquete ${paquete} no declara ningún programa (bin ni main)`);
  const rel = path.posix.join("node_modules", paquete, bin);
  if (typeof bin !== "string" || path.isAbsolute(bin) || !estaDentro(dir, bin) || !estaDentro(destino, rel)) throw new Error(`el programa de ${paquete} («${String(bin).slice(0, 80)}») sale de la carpeta del paquete: no se instala`);
  return { argv: ["node", rel] };
}

export class InstaladorLocal implements Instalador {
  /** identificador del paquete → carpeta local con su contenido (un `package.json` y su programa). */
  constructor(private readonly origenes: Readonly<Record<string, string>>) {}
  async instalar(m: ManifiestoTienda, destino: string): Promise<Lanzamiento> {
    if (m.instalacion.metodo !== "npm") throw new Error(`el instalador local solo entiende paquetes npm (esto es ${m.instalacion.metodo})`);
    validarNombreNpm(m.instalacion.paquete);
    const origen = this.origenes[m.instalacion.paquete];
    if (!origen) throw new Error(`no hay paquete local para ${m.instalacion.paquete}`);
    const dest = path.join(destino, "node_modules", m.instalacion.paquete);
    mkdirSync(path.dirname(dest), { recursive: true });
    cpSync(origen, dest, { recursive: true });
    return lanzamientoNode(destino, m.instalacion.paquete);
  }
}

export class InstaladorNpm implements Instalador {
  constructor(private readonly aislamiento: AislamientoBwrap = new AislamientoBwrap(), private readonly home?: string) {}
  async instalar(m: ManifiestoTienda, destino: string): Promise<Lanzamiento> {
    if (m.instalacion.metodo !== "npm") throw new Error(`solo se instalan paquetes npm con este instalador (esto es ${m.instalacion.metodo}; PyPI aún no está soportado)`);
    const { paquete, version, registro } = m.instalacion;
    // Lo que dice el catálogo se valida ANTES de armar la orden: un nombre o una versión que parecen una opción (--ignore-scripts=false), una
    // URL, una ruta o git no llegan a npm; y el `--` impide que lo que venga después se lea como opción aunque se colara algo.
    validarNombreNpm(paquete);
    if (version !== undefined) validarVersionNpm(version);
    if (registro !== undefined) validarRegistroNpm(registro);
    mkdirSync(destino, { recursive: true });
    const orden = `npm install --prefix . --ignore-scripts --no-audit --no-fund --no-save ${registro ? `--registry '${registro.replace(/'/g, "")}' ` : ""}-- '${paquete}${version ? `@${version}` : ""}'`;
    const r = await this.aislamiento.ejecutar(orden, "escritura-en-copia", { carpeta: destino, red: true, plazoMs: 180_000, entornoExtra: { npm_config_cache: "/tmp/npm-cache", npm_config_update_notifier: "false" }, ...(this.home ? { home: this.home } : {}) });
    if (r.noEjecutada || r.codigo !== 0) throw new Error(`npm no pudo instalar ${paquete}: ${r.noEjecutada ?? r.salida.trim().split("\n").slice(-3).join(" | ")}`);
    if (!existsSync(path.join(destino, "node_modules", paquete))) throw new Error(`npm terminó pero no dejó ${paquete}`);
    return lanzamientoNode(destino, paquete);
  }
}
