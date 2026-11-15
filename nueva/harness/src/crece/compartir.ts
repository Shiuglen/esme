// COMPARTIR sin publicar: deja lo creado empaquetado para la Tienda (manifiesto, recibo, licencia que eligió la persona y el contenido)
// en `<raiz>/para-tienda/<nombre>/`. Publicarlo de verdad lo hace operador, nunca el agente: este fichero no usa la red ni nada que publique.
// Garantiza:
//  - sin licencia elegida (de una lista conocida) no se empaqueta nada;
//  - el paquete NO lleva rutas, nombres ni datos de la persona: se busca en TODO lo que iría dentro (contenido, manifiesto y recibo) la
//    ruta de su carpeta, su HOME, su usuario, su equipo, el nombre de su proyecto, correos, rutas absolutas de usuario, IP y cosas con
//    aspecto de clave; si sale algo, NO se empaqueta y se dice qué tipo de cosa y en qué fichero (no se censura en silencio: tocar el
//    código cambiaría lo que se probó);
//  - tampoco lleva el texto de la petición ni de la tarea, ni la salida de la verificación: del recibo solo van veredictos y números;
//  - solo se empaqueta lo que sigue intacto (hash y recibo coinciden con lo guardado).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { AlmacenCreadas } from "./creadas.js";
import type { ReciboCrecer } from "./tipos.js";

export const LICENCIAS = ["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "MPL-2.0", "GPL-3.0-only", "GPL-3.0-or-later", "LGPL-3.0-or-later", "AGPL-3.0-or-later", "CC0-1.0", "CC-BY-4.0", "Unlicense"] as const;

export type DatosPrivados = {
  readonly carpetaReal: string;
  readonly home?: string;
  readonly usuario?: string;
  readonly equipo?: string;
  /** Otras cosas que no deben salir (nombre de la persona, de la empresa, del proyecto…). */
  readonly extra?: readonly string[];
  /** Nombres propios que salieron de la petición o de la tarea (clientes, personas, empresas): tampoco salen. */
  readonly dePeticion?: readonly string[];
};

/** Palabras comunes que van con mayúscula y no son de nadie (herramientas, formatos, sistemas): no se toman por nombres propios. */
const COMUNES_CON_MAYUSCULA = new Set(["markdown", "excel", "word", "powerpoint", "python", "node", "javascript", "typescript", "java", "rust", "go", "git", "github", "gitlab", "linux", "windows", "mac", "macos", "ubuntu", "google", "docker", "esme", "claude", "json", "yaml", "html", "css", "csv", "pdf", "sql", "api", "mcp", "npm", "unicode", "utf"]);
/** Nombres propios de un texto (palabras con Mayúscula inicial que no abren frase, de 3 letras o más, no comunes): «Clínica», «Pérez». */
export function nombresPropios(texto: string): string[] {
  const r = new Set<string>();
  for (const frase of texto.split(/[.!?¡¿\n:;]+/)) {
    const palabras = frase.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];
    palabras.forEach((w, i) => { if (i > 0 && w.length >= 3 && /^\p{Lu}\p{Ll}/u.test(w) && !COMUNES_CON_MAYUSCULA.has(w.toLowerCase())) r.add(w); });
  }
  return [...r];
}

const GENERICOS = new Set(["proyecto", "project", "datos", "data", "demo", "tests", "test", "docs", "src", "app", "work", "trabajo", "carpeta", "folder", "tmp", "temp", "code", "codigo", "ejemplo", "example", "esme"]);
const PATRONES: readonly [string, RegExp][] = [
  ["un correo electrónico", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
  ["una ruta de usuario (/home, /Users o C:\\Users)", /(?:\/home\/|\/Users\/|[A-Za-z]:\\Users\\)[^\s/\\"']+/],
  ["una dirección IP", /\b(?:\d{1,3}\.){3}\d{1,3}\b/],
  ["algo con aspecto de clave o token", /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,})|-----BEGIN [A-Z ]*PRIVATE KEY-----|Bearer\s+[A-Za-z0-9._~+/=-]{16,}/],
  ["una cadena larga que parece un secreto", /\b[A-Fa-f0-9]{40,}\b|\b[A-Za-z0-9+/]{48,}={0,2}(?![A-Za-z0-9+/])/],
];

const imprimible = (t: string) => t.length >= 4 && [...t].filter((c) => c >= " " && c <= "~").length / t.length >= 0.9;
const decodificar = (b: Buffer): string | undefined => { const t = b.toString("latin1"); return imprimible(t) ? t : undefined; };
/**
 * El MISMO texto visto como lo vería quien lo ejecuta: con las concatenaciones de cadenas unidas, los escapes (\xNN, \uNNNN, \u{…},
 * %XX, &#NN;) resueltos, las listas de códigos de carácter traducidas, los trozos en base64 o hexadecimal decodificados y al revés.
 * Así un dato disfrazado («"operador" + "falso"», «\x2fhome», base64…) se encuentra igual que en claro. No es perfecto (ver LEEME).
 */
export function variantesDe(texto: string): string[] {
  const unido = texto.replace(/(["'`])\s*\+\s*(["'`])/g, "");
  const escapes = unido
    .replace(/\\u\{([0-9a-fA-F]{1,6})\}/g, (_, h: string) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16)))
    .replace(/%([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16)))
    .replace(/&#x([0-9a-fA-F]{1,6});/g, (_, h: string) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&#(\d{1,7});/g, (_, d: string) => String.fromCodePoint(Number(d)));
  const codigos = (unido.match(/\b\d{2,3}(?:\s*,\s*\d{2,3}){2,}\b/g) ?? []).map((l) => l.split(/\s*,\s*/).map(Number)).filter((l) => l.every((n) => n >= 32 && n <= 126)).map((l) => String.fromCharCode(...l));
  const b64 = (unido.match(/[A-Za-z0-9+/_-]{8,}={0,2}/g) ?? []).map((x) => decodificar(Buffer.from(x.replace(/-/g, "+").replace(/_/g, "/"), "base64"))).filter((x): x is string => x !== undefined);
  const hex = (unido.match(/\b(?:[0-9a-fA-F]{2}){4,}\b/g) ?? []).map((x) => decodificar(Buffer.from(x, "hex"))).filter((x): x is string => x !== undefined);
  return [texto, unido, escapes, codigos.join("\n"), b64.join("\n"), hex.join("\n"), [...unido].reverse().join(""), [...escapes].reverse().join("")].filter((x, i, a) => x.length > 0 && a.indexOf(x) === i);
}

/** Qué cosas privadas hay en un texto (los TIPOS, no los valores), también disfrazadas (`variantesDe`). */
export function hallarPrivado(texto: string, p: DatosPrivados): string[] {
  const r: string[] = [];
  for (const v of variantesDe(texto)) {
    const t = v.toLowerCase();
    const mira = (nombre: string, valor: string | undefined, minimo = 3) => { if (valor && valor.length >= minimo && t.includes(valor.toLowerCase())) r.push(nombre); };
    mira("la ruta de tu carpeta", p.carpetaReal, 2);
    const proyecto = path.basename(p.carpetaReal);
    if (!GENERICOS.has(proyecto.toLowerCase())) mira("el nombre de tu proyecto o carpeta", proyecto, 4);
    mira("tu carpeta personal (HOME)", p.home, 2);
    mira("tu nombre de usuario", p.usuario);
    mira("el nombre de tu equipo", p.equipo);
    for (const x of p.extra ?? []) mira("un dato que marcaste como privado", x);
    for (const x of p.dePeticion ?? []) mira("un nombre que salió de tu petición", x);
    for (const [nombre, re] of PATRONES) if (re.test(v)) r.push(nombre);
  }
  return [...new Set(r)];
}

export type ResultadoEmpaquetado =
  | { readonly ok: true; readonly carpeta: string; readonly relativa: string; readonly ficheros: readonly string[]; readonly licencia: string }
  | { readonly ok: false; readonly motivos: readonly string[] };

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
function listar(dir: string, rel = ""): string[] {
  const r: string[] = [];
  for (const e of readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const x = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) r.push(...listar(dir, x)); else if (e.isFile()) r.push(x);
  }
  return r;
}

/** Del recibo solo salen veredictos y números: ni petición, ni tarea, ni salida de la verificación. */
export function reciboParaCompartir(r: ReciboCrecer): unknown {
  const m = (x: ReciboCrecer["con"]) => ({ veredicto: x.veredicto, pasa: x.pasa, completada: x.completada, fichas: x.fichas, denegaciones: x.denegaciones, ficherosCambiados: x.ficherosCambiados });
  return {
    version: r.version, nombre: r.nombre, clase: r.clase, verificacion: { hay: r.verificacion.hay }, con: m(r.con), sin: m(r.sin), veredicto: r.veredicto,
    motivo: r.motivo, comparacion: { tareas: r.comparacion.tareas, con: r.comparacion.con, sin: r.comparacion.sin, veredicto: r.comparacion.veredicto },
    nota: "Medido por Esme con la tarea de quien la creó, en una copia aislada, con y sin esta pieza. Quien la instale debe volver a probarla con su propia tarea.",
  };
}

export function empaquetarParaTienda(almacen: AlmacenCreadas, nombre: string, o: { licencia: string; privados: DatosPrivados; ahora?: () => number }): ResultadoEmpaquetado {
  const licencia = o.licencia?.trim() ?? "";
  if (!(LICENCIAS as readonly string[]).includes(licencia)) return { ok: false, motivos: [`falta elegir una licencia conocida (${LICENCIAS.join(", ")}): la elige la persona, no el agente`] };
  const e = almacen.datos().creadas[nombre];
  if (!e) return { ok: false, motivos: [`no hay nada creado que se llame «${nombre}»`] };
  const v = almacen.verificar(nombre);
  if (!v.ok) return { ok: false, motivos: [`no se empaqueta lo que cambió desde que se guardó: ${v.motivo}`] };
  const origen = path.join(almacen.raiz, e.carpeta);
  const recibo = JSON.parse(readFileSync(path.join(almacen.raiz, e.recibo), "utf8")) as ReciboCrecer;
  const ficheros = listar(origen);
  const contenidos = new Map<string, Buffer>(ficheros.map((f) => [f, readFileSync(path.join(origen, f))]));
  const reciboPlano = JSON.stringify(reciboParaCompartir(recibo), null, 2) + "\n";
  const manifiesto = {
    formato: "esme-tienda-paquete/1", id: `creada:${nombre}`, nombre, tipo: e.clase === "skill" ? "skill" : "servidor", descripcion: e.descripcion, version: "0.1.0", licencia,
    origen: { fuente: "creada con Esme" }, firma: { firmada: false, nota: "nadie firma esto" },
    permisos: e.clase === "skill" ? [{ clave: "ficheros", detalle: "leer su propia carpeta (solo lectura)" }] : [{ clave: "procesos", detalle: "lanzar node con su server.mjs" }, { clave: "ficheros", detalle: "ver su propia carpeta en solo lectura y un /tmp privado" }],
    ficheros: ficheros.map((f) => ({ ruta: `contenido/${f}`, sha256: sha(contenidos.get(f)!) })), recibo: "recibo.json",
    creadaEn: new Date((o.ahora ?? Date.now)()).toISOString().slice(0, 10),
  };
  const manifiestoPlano = JSON.stringify(manifiesto, null, 2) + "\n";
  const motivos: string[] = [];
  const revisar = (que: string, t: string) => { const h = hallarPrivado(t, o.privados); if (h.length) motivos.push(`${que} lleva ${h.join(", ")}`); };
  for (const [f, b] of contenidos) revisar(`«${f}»`, b.toString("utf8"));
  revisar("el manifiesto", JSON.stringify({ ...manifiesto, ficheros: ficheros.map((f) => `contenido/${f}`) })); // los hash del contenido son legítimos: no se miran como secretos
  revisar("el recibo", reciboPlano);
  revisar("la descripción", e.descripcion);
  if (motivos.length > 0) return { ok: false, motivos: [...motivos, "no se empaquetó nada: quita eso de lo creado (o créalo de nuevo) y vuelve a pedirlo"] };

  const relativa = path.posix.join("para-tienda", nombre);
  const destino = path.join(almacen.raiz, "para-tienda", nombre);
  const tmp = `${destino}.${process.pid}.tmp`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(path.join(tmp, "contenido"), { recursive: true });
  for (const [f, b] of contenidos) { mkdirSync(path.dirname(path.join(tmp, "contenido", f)), { recursive: true }); writeFileSync(path.join(tmp, "contenido", f), b); }
  writeFileSync(path.join(tmp, "manifiesto.json"), manifiestoPlano);
  writeFileSync(path.join(tmp, "recibo.json"), reciboPlano);
  writeFileSync(path.join(tmp, "LICENCIA"), `SPDX-License-Identifier: ${licencia}\nLa eligió la persona que creó esto. El texto completo de la licencia lo añade quien lo publique.\n`);
  rmSync(destino, { recursive: true, force: true });
  renameSync(tmp, destino);
  return { ok: true, carpeta: destino, relativa, ficheros: ["manifiesto.json", "recibo.json", "LICENCIA", ...ficheros.map((f) => `contenido/${f}`)], licencia };
}

/** Quita lo empaquetado (la raíz queda sin `para-tienda/` si era lo único). */
export function quitarPaquete(raiz: string, nombre: string): void {
  rmSync(path.join(raiz, "para-tienda", nombre), { recursive: true, force: true });
  const d = path.join(raiz, "para-tienda");
  try { if (existsSync(d) && statSync(d).isDirectory() && readdirSync(d).length === 0) rmSync(d, { recursive: true }); } catch { /* no vacía */ }
}
