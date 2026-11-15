// Todo lo de MENTIRA que «Esme crece sola» necesita para enseñarse sin modelo, sin red y sin instalar nada real:
//  - dos proyectos de ejemplo con su verificación (`.esme/verificar`): uno de ventas y otro de líneas por extensión;
//  - un catálogo falso con un servidor que sí sirve para lo primero y nada para lo segundo, y su paquete local;
//  - un modelo falso de ROLES (sacar palabras, ordenar candidatos, escribir lo que falta) y otro de TAREA (la hace con o sin la pieza).
// El modelo falso de tarea se comporta como lo haría un modelo con pocas luces: sin la pieza hace lo más vago; con ella la usa.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { MensajeModelo, PeticionModelo, Proveedor } from "../contratos/index.js";
import { palabrasDe } from "../crece/modelo.js";
import { proveedorFalso, type Guion, type PasoGuion } from "./proveedor-falso.js";
import { paqueteNpm, type FilaFalsa } from "./tienda-falsa.js";

const SERVIDOR_CSV = fileURLToPath(new URL("./servidor-mcp-csv.mjs", import.meta.url));

export const PETICION_EXISTE = "suma el importe por región de ventas.csv y guárdalo en resumen.json";
export const PETICION_NO_EXISTE = "cuenta las líneas de los ficheros de datos/ por extensión y escribe informe.md con una tabla ordenada de mayor a menor";
export const PETICION_VACIA = "ordena mis fotos por color dominante y escribe fotos.txt";

const escribir = (dir: string, ruta: string, texto: string) => { mkdirSync(path.dirname(path.join(dir, ruta)), { recursive: true }); writeFileSync(path.join(dir, ruta), texto); };

/** Un proyecto con ventas.csv; la verificación comprueba que resumen.json tenga los totales por región. */
export function crearProyectoVentas(dir: string): string {
  escribir(dir, "ventas.csv", "region,importe\nnorte,100\nsur,50\nnorte,200\nsur,25.5\neste,10\n");
  escribir(dir, ".esme/verificar", "node .esme/comprobar.mjs\n");
  escribir(dir, ".esme/comprobar.mjs", `import fs from "node:fs";
const filas = fs.readFileSync("ventas.csv", "utf8").trim().split("\\n").slice(1).map((l) => l.split(","));
const esperado = {}; for (const [r, v] of filas) esperado[r] = (esperado[r] ?? 0) + Number(v);
let real; try { real = JSON.parse(fs.readFileSync("resumen.json", "utf8")); } catch { console.error("falta resumen.json o no es JSON"); process.exit(1); }
const norm = (o) => JSON.stringify(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
if (norm(real) !== norm(esperado)) { console.error("los totales no coinciden"); process.exit(1); }
console.log("resumen.json correcto");
`);
  return dir;
}

/** Un proyecto con datos/ de varias extensiones; la verificación comprueba la tabla de informe.md. */
export function crearProyectoLineas(dir: string): string {
  escribir(dir, "datos/a.py", "uno\ndos\ntres\n");
  escribir(dir, "datos/b.js", "1\n2\n3\n4\n5\n");
  escribir(dir, "datos/c.js", "a\nb\nc\nd\n");
  escribir(dir, "datos/notas.md", "x\ny\n");
  escribir(dir, "datos/LEEME", "solo una\n");
  escribir(dir, ".esme/verificar", "node .esme/comprobar.mjs\n");
  escribir(dir, ".esme/comprobar.mjs", `import fs from "node:fs";
import path from "node:path";
const cuenta = {};
for (const f of fs.readdirSync("datos")) { const e = path.extname(f) || "(sin extensión)"; const t = fs.readFileSync(path.join("datos", f), "utf8"); cuenta[e] = (cuenta[e] ?? 0) + t.split("\\n").length - (t.endsWith("\\n") ? 1 : 0); }
const filas = Object.entries(cuenta).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
const esperado = ["| extensión | líneas |", "|---|---|", ...filas.map(([e, n]) => \`| \${e} | \${n} |\`)].join("\\n");
let real; try { real = fs.readFileSync("informe.md", "utf8").trim(); } catch { console.error("falta informe.md"); process.exit(1); }
if (real !== esperado) { console.error("la tabla de informe.md no es la esperada"); process.exit(1); }
console.log("informe.md correcto");
`);
  return dir;
}

export function crearProyectoFotos(dir: string): string {
  escribir(dir, "fotos/uno.txt", "rojo\n");
  escribir(dir, ".esme/verificar", "node .esme/comprobar.mjs\n");
  escribir(dir, ".esme/comprobar.mjs", `import fs from "node:fs";
let t; try { t = fs.readFileSync("fotos.txt", "utf8"); } catch { console.error("falta fotos.txt"); process.exit(1); }
if (!t.includes("uno.txt: rojo")) { console.error("fotos.txt no tiene la línea esperada"); process.exit(1); }
console.log("fotos.txt correcto");
`);
  return dir;
}

/** Un paquete npm local con el servidor de sumas por grupo (el instalador local lo copia; nada se baja de internet). */
export function crearPaqueteCsvFalso(dir: string, nombre = "@falso/csv"): string {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: nombre, version: "1.0.0", bin: { csv: "server.mjs" }, type: "module" }, null, 2));
  copyFileSync(SERVIDOR_CSV, path.join(dir, "server.mjs"));
  return dir;
}

export function filasCrece(): FilaFalsa[] {
  return [
    { id: "falso:csv", tipo: "servidor", nombre: "falso/csv", titulo: "Sumas de CSV", descripcion: "Suma importes por grupo de un CSV: totales de ventas por región, por cliente o por cualquier columna", repo: "https://github.com/falso/csv", version: "1.0.0", licencia: "MIT", instalar: paqueteNpm("@falso/csv") },
    { id: "falso:hora", tipo: "servidor", nombre: "falso/hora", titulo: "Servidor de la hora", descripcion: "Dice la hora y repite lo que le digas", repo: "https://github.com/falso/hora", version: "1.0.0", licencia: "MIT", instalar: paqueteNpm("@falso/hora") },
    { id: "falso:fechas", tipo: "servidor", nombre: "falso/fechas", titulo: "Ordenador de ficheros por fecha", descripcion: "Ordena ficheros por su fecha de modificación y los renombra", repo: "https://github.com/falso/fechas", version: "1.0.0", instalar: paqueteNpm("@falso/fechas") },
    { id: "falso:pdf", tipo: "skill", nombre: "pdf", descripcion: "Una skill para rellenar formularios PDF de ventas", licencia: "Complete terms in LICENSE.txt" },
  ];
}

// ---- Modelo falso de ROLES: palabras, orden y creación ---------------------------------------------------------------------
const primeraPeticion = (p: PeticionModelo): string => { const m = p.mensajes.find((x) => x.rol === "usuario"); return m && m.rol === "usuario" ? m.texto : ""; };
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const encajaCon = (palabras: readonly string[], texto: string) => { const t = norm(texto); return palabras.filter((w) => { const q = norm(w); return t.includes(q.length > 5 ? q.slice(0, q.length - 2) : q); }).length; };

const SKILL_LINEAS = {
  clase: "skill", nombre: "contar-lineas-por-extension",
  descripcion: "Cuenta las líneas de los ficheros de una carpeta agrupadas por extensión y escribe una tabla en Markdown ordenada de mayor a menor. Úsala cuando pidan un informe de líneas por tipo de fichero.",
  cuerpo: "# Contar líneas por extensión\n\nNo cuentes a mano: se equivoca. Usa el guion de apoyo.\n\n1. Pide el fichero de apoyo `contar.mjs` con `usar_skill` (campo `apoyo`).\n2. Escríbelo tal cual en la carpeta de trabajo con el nombre `contar.mjs`.\n3. Ejecútalo con `node contar.mjs`: lee `datos/` y escribe `informe.md` con la tabla `| extensión | líneas |`, de mayor a menor (empates por extensión).\n4. No edites `informe.md` a mano ni toques otros ficheros.\n",
  apoyo: { "contar.mjs": `import fs from "node:fs";
import path from "node:path";
const cuenta = {};
for (const f of fs.readdirSync("datos")) {
  const e = path.extname(f) || "(sin extensión)";
  const t = fs.readFileSync(path.join("datos", f), "utf8");
  cuenta[e] = (cuenta[e] ?? 0) + t.split("\\n").length - (t.endsWith("\\n") ? 1 : 0);
}
const filas = Object.entries(cuenta).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
fs.writeFileSync("informe.md", ["| extensión | líneas |", "|---|---|", ...filas.map(([e, n]) => \`| \${e} | \${n} |\`)].join("\\n") + "\\n");
` },
};
const SKILL_VACIA = { clase: "skill", nombre: "ordenar-fotos-con-cuidado", descripcion: "Consejos generales para ordenar fotos por su color dominante.", cuerpo: "# Ordenar fotos\n\nMira las fotos con atención y ordénalas con cuidado por su color dominante.\n", apoyo: {} };

export type OpcionesRolesFalso = { /** Sustituye lo que el falso crea para una petición (para probar creaciones malas). */ readonly crea?: (peticion: string) => unknown };
export function proveedorRolesFalso(o: OpcionesRolesFalso = {}): Proveedor {
  const guion: Guion = (p): PasoGuion => {
    const t = primeraPeticion(p);
    const peticion = /Petición(?: de la persona)?: (.*)/.exec(t)?.[1] ?? "";
    if (t.startsWith("Dame hasta 8 palabras")) return { texto: JSON.stringify(palabrasDe(peticion)) };
    if (t.startsWith("Puntúa de 0 a 1")) {
      const lista = JSON.parse(/<dato>(\[[\s\S]*?\])<\/dato>/.exec(t)?.[1] ?? "[]") as { id: string; nombre: string; descripcion: string }[];
      const palabras = palabrasDe(peticion, 12);
      return { texto: JSON.stringify(lista.map((c) => ({ id: c.id, encaje: Math.min(1, Math.round((encajaCon(palabras, `${c.nombre} ${c.descripcion}`) / Math.max(palabras.length, 1)) * 100) / 100) }))) };
    }
    if (t.includes("Escribe LA cosa más pequeña")) {
      const c = o.crea ? o.crea(peticion) : /l[ií]neas/i.test(peticion) ? SKILL_LINEAS : SKILL_VACIA;
      return { texto: "Aquí está:\n```json\n" + JSON.stringify(c) + "\n```" };
    }
    return { texto: "no sé qué se me pide" };
  };
  return proveedorFalso(guion);
}

// ---- Modelo falso de TAREA: con o sin la pieza ---------------------------------------------------------------------------------
const resultados = (m: readonly MensajeModelo[]) => m.filter((x): x is Extract<MensajeModelo, { rol: "herramienta" }> => x.rol === "herramienta");
/** pi devuelve el fichero tal cual (con un aviso al final si se corta): se queda con el texto. */
const textoDeLeer = (t: string) => t.replace(/\n\n\[[^\]]*\]\s*$/, "");

export function guionTareaFalsa(): Guion {
  return (p): PasoGuion => {
    const tarea = primeraPeticion(p);
    const rs = resultados(p.mensajes);
    const n = rs.length;
    const ultimo = rs.at(-1);
    const llamada = (herramienta: string, parametros: Record<string, unknown>) => ({ id: `c${n + 1}`, herramienta, parametros });
    if (/importe por regi/i.test(tarea)) {
      const mcp = p.herramientas.find((h) => /sumar_por_grupo|sumar|csv/i.test(h.nombre) && h.nombre.startsWith("mcp__"));
      if (n === 0) return { texto: "Leo ventas.csv.", llamadas: [llamada("leer", { path: "ventas.csv" })] };
      if (n === 1) return mcp
        ? { texto: "Sumo con la herramienta.", llamadas: [llamada(mcp.nombre, { csv: textoDeLeer(ultimo?.texto ?? ""), grupo: "region", valor: "importe" })] }
        : { texto: "Resumo rápido.", llamadas: [llamada("escribir", { path: "resumen.json", content: '{"norte": 2, "sur": 2, "este": 1}\n' })] };
      if (n === 2 && mcp && !ultimo?.error) return { texto: "Guardo el resultado.", llamadas: [llamada("escribir", { path: "resumen.json", content: (ultimo?.texto ?? "{}") + "\n" })] };
      return { texto: "Listo (modelo falso)." };
    }
    if (/l[ií]neas/i.test(tarea) && /extensi/i.test(tarea)) {
      const conSkill = p.herramientas.some((h) => h.nombre === "usar_skill");
      const nombre = /^- ([a-z0-9-]+):/m.exec(p.sistema ?? "")?.[1];
      if (conSkill && nombre) {
        if (n === 0) return { texto: "Cargo la skill.", llamadas: [llamada("usar_skill", { nombre })] };
        const apoyo = /Ficheros de apoyo[^:]*: ([^\n]+)/.exec(rs[0]?.texto ?? "")?.[1]?.split(",").map((x) => x.trim()).find((x) => x.endsWith(".mjs"));
        if (n === 1 && apoyo) return { texto: "Pido el guion de apoyo.", llamadas: [llamada("usar_skill", { nombre, apoyo })] };
        if (n === 2 && apoyo && !ultimo?.error) return { texto: "Lo escribo.", llamadas: [llamada("escribir", { path: path.basename(apoyo), content: ultimo?.texto ?? "" })] };
        if (n === 3 && apoyo) return { texto: "Lo ejecuto.", llamadas: [llamada("ejecutar", { command: `node ${path.basename(apoyo)}` })] };
        return { texto: "Listo (modelo falso)." };
      }
      if (n === 0) return { texto: "Hago la tabla a ojo.", llamadas: [llamada("escribir", { path: "informe.md", content: "| extensión | líneas |\n|---|---|\n| .js | 2 |\n| .py | 1 |\n| .md | 1 |\n" })] };
      return { texto: "Listo (modelo falso)." };
    }
    // Cualquier otra tarea: si hay una skill la lee, pero no sabe qué hacer con ella.
    const nombre = /^- ([a-z0-9-]+):/m.exec(p.sistema ?? "")?.[1];
    if (nombre && n === 0 && p.herramientas.some((h) => h.nombre === "usar_skill")) return { texto: "Miro la skill.", llamadas: [llamada("usar_skill", { nombre })] };
    return { texto: "No sé hacer esto (modelo falso)." };
  };
}
export const proveedorTareaFalso = (): Proveedor => proveedorFalso(guionTareaFalsa());
