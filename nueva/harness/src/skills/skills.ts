// Skills (paso 6D). Formato SKILL.md compatible con el abierto (Agent Skills): un fichero con cabecera YAML (`name`, `description`) y
// cuerpo en Markdown, más ficheros de apoyo en su carpeta.
//  - Carga por necesidad: en el contexto va SOLO la descripción de cada skill; el cuerpo entra entero cuando el modelo la usa
//    (`usar_skill`), y los ficheros de apoyo se leen aparte, uno a uno, dentro de la carpeta de la skill.
//  - Una skill solo se queda activa si DEMUESTRA que ayuda (ver `efecto.ts`): las que no aportan se marcan para retirar con su motivo.
// Idea: formato y carga progresiva de las Agent Skills de Anthropic (especificación abierta, `anthropics/skills`); la medida con y sin
// skill y el juez determinista son diseño propio (Library Drift midió +0,0 para las skills escritas por un modelo). Código propio.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import type { Herramienta } from "../contratos/index.js";

export type Skill = {
  readonly nombre: string;
  readonly descripcion: string;
  readonly cuerpo: string;
  readonly carpeta: string;
  /** Ficheros de apoyo (rutas relativas a la carpeta, sin SKILL.md). */
  readonly apoyo: readonly string[];
  readonly hash: string;
};

const NOMBRE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Cabecera mínima: `clave: valor`, comillas, y bloques `>` o `|`. Lo demás se ignora. */
export function leerSkill(texto: string, carpeta: string): Skill {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(texto);
  if (!m) throw new Error("SKILL.md sin cabecera `---`");
  const campos: Record<string, string> = {};
  const lineas = m[1]!.split(/\r?\n/);
  for (let i = 0; i < lineas.length; i++) {
    const x = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lineas[i]!);
    if (!x) continue;
    let v = x[2]!.trim();
    if (v === ">" || v === "|" || v === ">-" || v === "|-") {
      const bloque: string[] = [];
      while (i + 1 < lineas.length && /^\s+\S/.test(lineas[i + 1]!)) bloque.push(lineas[++i]!.trim());
      v = bloque.join(v.startsWith(">") ? " " : "\n");
    } else v = v.replace(/^(["'])(.*)\1$/, "$2");
    campos[x[1]!] = v;
  }
  const nombre = campos.name ?? "";
  const descripcion = campos.description ?? "";
  if (!NOMBRE.test(nombre) || nombre.length > 64) throw new Error(`nombre de skill no válido: «${nombre}» (minúsculas, números y guiones, hasta 64)`);
  if (descripcion.length === 0 || descripcion.length > 1024) throw new Error("la descripción debe tener entre 1 y 1024 caracteres");
  const apoyo: string[] = [];
  const rec = (rel: string) => {
    for (const e of readdirSync(path.join(carpeta, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) rec(r); else if (e.isFile() && r !== "SKILL.md") apoyo.push(r);
    }
  };
  try { rec(""); } catch { /* sin carpeta legible */ }
  const hash = createHash("sha256").update(texto).digest("hex");
  return { nombre, descripcion, cuerpo: m[2]!, carpeta, apoyo: apoyo.sort(), hash };
}

export class AlmacenSkills {
  private readonly porNombre = new Map<string, Skill>();
  readonly errores: string[] = [];

  /** Lee cada subcarpeta con un SKILL.md. Una skill con errores no entra, y se dice por qué. */
  /** `admitir`: si se da, solo se leen las carpetas que acepta (p. ej. las creadas con recibo y hash intacto). */
  constructor(carpetas: readonly string[], private readonly retiradas: ReadonlySet<string> = new Set(), admitir?: (dir: string) => boolean) {
    for (const base of carpetas) {
      let nombres: string[] = [];
      try { nombres = readdirSync(base); } catch { continue; }
      for (const n of nombres) {
        const dir = path.join(base, n);
        if (admitir && !admitir(dir)) continue;
        try {
          if (!statSync(dir).isDirectory()) continue;
          const s = leerSkill(readFileSync(path.join(dir, "SKILL.md"), "utf8"), dir);
          if (!this.porNombre.has(s.nombre)) this.porNombre.set(s.nombre, s);
        } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") this.errores.push(`${n}: ${(e as Error).message}`); }
      }
    }
  }

  lista(): Skill[] { return [...this.porNombre.values()].filter((s) => !this.retiradas.has(s.nombre)); }
  obtener(nombre: string): Skill | undefined { return this.lista().find((s) => s.nombre === nombre); }

  /** Lo único que va SIEMPRE en el contexto: una línea por skill. */
  descripciones(): string {
    const l = this.lista();
    return l.length === 0 ? "" : `Skills disponibles (usa \`usar_skill\` con el nombre para cargar la que haga falta):\n${l.map((s) => `- ${s.nombre}: ${s.descripcion}`).join("\n")}`;
  }

  /** Cuerpo entero + lista de ficheros de apoyo, cuando el modelo la usa. */
  cargar(nombre: string): string | undefined {
    const s = this.obtener(nombre);
    if (!s) return undefined;
    return `# Skill ${s.nombre}\n\n${s.cuerpo}${s.apoyo.length ? `\n\nFicheros de apoyo (pídelos con \`usar_skill\` y \`apoyo\`): ${s.apoyo.join(", ")}` : ""}`;
  }

  /** Un fichero de apoyo, solo dentro de la carpeta de la skill (sin salir por «..» ni por enlaces). */
  leerApoyo(nombre: string, ruta: string, tope = 100_000): string | undefined {
    const s = this.obtener(nombre);
    if (!s || !s.apoyo.includes(ruta)) return undefined;
    const real = realpathSync(path.join(s.carpeta, ruta));
    if (!real.startsWith(realpathSync(s.carpeta) + path.sep)) return undefined;
    return readFileSync(real, "utf8").slice(0, tope);
  }

  herramienta(): Herramienta<{ nombre?: string; apoyo?: string }> {
    return {
      nombre: "usar_skill", descripcion: "Carga una skill por su nombre (el cuerpo entero), o un fichero de apoyo suyo con `apoyo`.",
      parametros: { type: "object", properties: { nombre: { type: "string" }, apoyo: { type: "string" } }, required: ["nombre"] }, efectos: ["leer"],
      ejecutar: async (a) => {
        const n = String(a.nombre ?? "");
        const t = a.apoyo ? this.leerApoyo(n, String(a.apoyo)) : this.cargar(n);
        return t === undefined ? { ok: false, salida: `no hay ninguna skill «${n}»${a.apoyo ? ` con el fichero «${String(a.apoyo)}»` : ""}` } : { ok: true, salida: t };
      },
    };
  }
}
