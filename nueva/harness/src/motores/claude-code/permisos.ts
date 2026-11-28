// Cómo ve Esme una llamada a herramienta de Claude Code: sus efectos, las rutas que toca y la orden real, para que la MISMA política
// de Esme (src/politica) decida, y la misma aprobación por eventos (src/nucleo/permisos.ts) pregunte a la persona.
// Garantiza: una herramienta que Esme no conoce cuenta como «ejecuta algo que no se puede leer» (la política real pregunta);
// las rutas de Read, Write y Edit llegan ya absolutas (hooks.md: «tool_input.file_path is always absolute»); las demás se resuelven
// contra la copia.
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { Efecto, Herramienta } from "../../contratos/index.js";
import { SECRETOS_BASH_POR_DEFECTO } from "./argumentos.js";
import type { Json } from "./protocolo.js";

const LEER = new Set(["Read", "Glob", "Grep", "LS", "NotebookRead", "LSP", "ToolSearch", "ListMcpResourcesTool", "ReadMcpResourceTool", "TaskOutput", "BashOutput", "TodoWrite", "TaskCreate", "TaskUpdate", "TaskList", "TaskGet"]);
const ESCRIBIR = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const EJECUTAR = new Set(["Bash", "PowerShell"]);
const RED = new Set(["WebFetch", "WebSearch"]);
/** Parar lo que la propia tarea lanzó de fondo: no toca nada fuera. */
const PARAR = new Set(["TaskStop", "KillShell"]);

export type LlamadaClaude = {
  readonly herramienta: string;
  readonly efectos: readonly Efecto[];
  readonly rutas: readonly string[];
  readonly orden?: string;
  /** Si la llamada intenta acceder a una ruta protegida de `SECRETOS_BASH_POR_DEFECTO`, cuál patrón coincidió. */
  readonly secretoBloqueado?: string;
};

export type OpcionesLlamadaClaude = {
  readonly home?: string;
  readonly secretos?: readonly string[];
};

const cadena = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);
const escaparRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Normaliza comillas, escapes, barras repetidas, segmentos `/./` y `seg/../` simples para evitar bypasses en shell. */
function normalizarOrdenParaSecretos(orden: string): string {
  let s = orden
    .replace(/\\\r?\n/g, "")
    .replace(/["']/g, "")
    .replace(/\\([^\\])/g, "$1")
    .replace(/\/{2,}/g, "/");
  let prev = "";
  while (s !== prev) {
    prev = s;
    s = s
      .replace(/\/\.\//g, "/")
      .replace(/\/(?!\.\.(?:\/|$))[^/\s`;|&><()=:?*[]+\/\.\.(?=\/|$|[\s`;|&><()\]:?*[])/g, "");
  }
  return s;
}

function resolverSecretoAbsoluto(patron: string, home: string): string {
  const base = home.replace(/\/+$/, "");
  if (patron.startsWith("~/")) return path.resolve(base, patron.slice(2));
  return path.resolve(patron);
}

/** Resuelve `realpathSync` de una ruta si existe o del ancestro existente más profundo (para detectar symlinks locales a secretos). */
function resolverRealConAncestro(ruta: string): string | undefined {
  let actual = path.resolve(ruta);
  const cola: string[] = [];
  for (;;) {
    try {
      const real = realpathSync(actual);
      return cola.length === 0 ? real : path.join(real, ...cola.reverse());
    } catch {
      const padre = path.dirname(actual);
      if (padre === actual) return undefined;
      cola.push(path.basename(actual));
      actual = padre;
    }
  }
}

function expandirRutaHerramienta(ruta: string, home: string, carpeta: string): string {
  const base = home.replace(/\/+$/, "");
  if (ruta === "~") return path.resolve(base);
  if (ruta.startsWith("~/")) return path.resolve(base, ruta.slice(2));
  if (ruta === "$HOME" || ruta === "${HOME}") return path.resolve(base);
  if (ruta.startsWith("$HOME/")) return path.resolve(base, ruta.slice(6));
  if (ruta.startsWith("${HOME}/")) return path.resolve(base, ruta.slice(8));
  return path.isAbsolute(ruta) ? path.resolve(ruta) : path.resolve(carpeta, ruta);
}

/** Comprueba si una ruta de fichero (p. ej. de Read/Write/Edit) cae dentro de alguno de los `SECRETOS_BASH_POR_DEFECTO`, resolviendo también symlinks. */
export function detectarRutaSecreta(ruta: string, o: OpcionesLlamadaClaude = {}): string | undefined {
  const home = (o.home ?? homedir()).replace(/\/+$/, "");
  const secretos = o.secretos ?? SECRETOS_BASH_POR_DEFECTO;
  const expandida = expandirRutaHerramienta(ruta, home, process.cwd());
  const realExpandida = resolverRealConAncestro(expandida);
  const candidatas = realExpandida && realExpandida !== expandida ? [expandida, realExpandida] : [expandida];

  for (const s of secretos) {
    const objetivo = resolverSecretoAbsoluto(s, home);
    const realObjetivo = resolverRealConAncestro(objetivo);
    const objetivos = realObjetivo && realObjetivo !== objetivo ? [objetivo, realObjetivo] : [objetivo];
    for (const c of candidatas) {
      for (const obj of objetivos) {
        if (c === obj || c.startsWith(`${obj}${path.sep}`)) return s;
      }
    }
  }
  return undefined;
}

/**
 * Bloqueo determinista estricto de `SECRETOS_BASH_POR_DEFECTO` para comandos de Bash/PowerShell.
 * Detecta accesos por `~/...`, `~usuario/...`, `$HOME/...`, `${HOME}/...`, ruta absoluta de `HOME`, rutas con `/./`, `//`,
 * comodines glob (`*`, `?`, `[`) y traversal relativo hacia ficheros/carpetas de credenciales con punto (`.ssh`, `.aws`,
 * `.claude/.credentials.json`, `.gnupg`, etc.) sin falsos positivos sobre palabras normales del código (p. ej. `read` o `create` frente a `~/rea`).
 */
export function detectarAccesoSecretoBash(orden: string, o: OpcionesLlamadaClaude = {}): string | undefined {
  if (!orden.trim()) return undefined;
  const home = (o.home ?? homedir()).replace(/\/+$/, "");
  const secretos = o.secretos ?? SECRETOS_BASH_POR_DEFECTO;
  const variantes = [orden, normalizarOrdenParaSecretos(orden)];
  const prefijoHome = `(?:~[A-Za-z0-9._-]*|\\$\\{?HOME\\}?${home ? `|${escaparRegExp(home)}` : ""})`;
  const bordeIzq = "(?:^|[\\s\"'`=:;(,<>{}\\[\\]])";
  const bordeDer = "(?=$|[\\s\"'`;|&)><\\]\\/*?\\[])";

  for (const secreto of secretos) {
    const sufijo = secreto.startsWith("~/") ? secreto.slice(2) : secreto.replace(/^\/+/, "");
    if (!sufijo) continue;
    const sufEsc = escaparRegExp(sufijo);
    const reHome = new RegExp(`${bordeIzq}${prefijoHome}\\/+${sufEsc}${bordeDer}`);
    // Para rutas que empiezan por punto (`.ssh`, `.aws`, `.claude.json`, `.netrc`...) también bloqueamos rutas relativas/traversal
    // (p. ej. `cat ../../.ssh/id_rsa` o `cat /home/otro/.aws/credentials`), evitando falsos positivos en nombres comunes como `rea`.
    const esSecretoConPunto = sufijo.startsWith(".");
    const reRel = esSecretoConPunto ? new RegExp(`(?:^|[\\s\"'\`=:;(,<>\\/])(?:\\.\\.\\/)*${sufEsc}${bordeDer}`) : undefined;

    for (const v of variantes) {
      if (reHome.test(v)) return secreto;
      if (reRel && reRel.test(v)) return secreto;
    }
  }
  return undefined;
}

export function llamadaDeClaude(nombre: string, entrada: Json, carpeta: string, o: OpcionesLlamadaClaude = {}): LlamadaClaude {
  const home = o.home ?? homedir();
  const ruta = cadena(entrada.file_path) ?? cadena(entrada.notebook_path) ?? cadena(entrada.path);
  const abs = ruta ? expandirRutaHerramienta(ruta, home, carpeta) : undefined;
  const rutas = abs ? [abs] : [];
  const secretoRuta = abs ? detectarRutaSecreta(abs, { ...o, home }) : undefined;
  if (ESCRIBIR.has(nombre)) return { herramienta: nombre, efectos: ["escribir"], rutas, ...(secretoRuta ? { secretoBloqueado: secretoRuta } : {}) };
  if (LEER.has(nombre) || PARAR.has(nombre)) return { herramienta: nombre, efectos: ["leer"], rutas: LEER.has(nombre) && rutas.length === 0 && (nombre === "Glob" || nombre === "Grep") ? [carpeta] : rutas, ...(secretoRuta ? { secretoBloqueado: secretoRuta } : {}) };
  if (EJECUTAR.has(nombre)) {
    const orden = cadena(entrada.command);
    const secretoOrden = orden ? detectarAccesoSecretoBash(orden, { ...o, home }) : undefined;
    const rutasOrden = secretoOrden ? [resolverSecretoAbsoluto(secretoOrden, home)] : [];
    return {
      herramienta: nombre,
      efectos: ["ejecutar"],
      rutas: rutasOrden,
      ...(orden !== undefined ? { orden } : {}),
      ...(secretoOrden ? { secretoBloqueado: secretoOrden } : {}),
    };
  }
  if (RED.has(nombre)) return { herramienta: nombre, efectos: ["red"], rutas: [] };
  // MCP (mcp__servidor__herramienta) y todo lo desconocido: no se sabe qué hace.
  return { herramienta: nombre, efectos: ["ejecutar"], rutas: [] };
}

/** Una «herramienta» de Esme que describe la de Claude Code (no ejecuta nada: la ejecuta el binario). Solo sirve para que
 *  `evaluarPermiso` decida y pregunte con la forma de siempre. */
export function herramientaDescrita(l: LlamadaClaude): Herramienta<Record<string, unknown>> {
  return {
    nombre: l.herramienta,
    descripcion: `herramienta de Claude Code: ${l.herramienta}`,
    parametros: { type: "object", properties: {} },
    efectos: l.efectos,
    ...(l.orden !== undefined ? { orden: () => l.orden } : {}),
    async ejecutar() { return { ok: false, salida: "la ejecuta Claude Code, no Esme" }; },
  };
}
