// Herramientas de serie: las de pi-coding-agent (leer, escribir, editar, ejecutar) envueltas en el contrato de Esme.
// Esme añade lo que pi no tiene: `efectos` y `rutas`, para que la política decida sin heurísticas.
// El modelo ve nombres en español y el esquema de parámetros de pi (path, content, edits, command).
import "./sin-telemetria.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { access as accesoLeer, constants as C } from "node:fs";
import { createBashTool, createEditTool, createReadTool, createWriteTool, detectSupportedImageMimeTypeFromFile, type BashOperations } from "@earendil-works/pi-coding-agent";
import type { ContextoEjecucion, Efecto, Herramienta, ResultadoHerramienta } from "../../contratos/index.js";
import { crearEjecutorOrden, crearGuardaSecretos, type EjecutorOrden } from "../../aislamiento/index.js";
import { accesoSeguro, crearCarpetaSegura, escribirSeguro, leerSeguro } from "./ficheros-seguros.js";
import { rutaCruda } from "../../falsos/politica-falsa.js";
import { textoDe } from "./mensajes.js";

type ToolPi = {
  parameters: object;
  description: string;
  execute: (id: string, params: never, signal?: AbortSignal, onUpdate?: (p: never) => void) => Promise<{ content: { type: string; text?: string }[]; isError?: boolean }>;
};

const ESPACIOS_UNICODE = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

/**
 * La ruta tal como la resolverá la herramienta de pi (leído en pi-coding-agent 1.5.2, `utils/paths.js` y
 * `core/tools/path-utils.js`): espacios Unicode a espacio normal, `@` inicial fuera, `~` y `~/` al HOME, `file://` a ruta.
 * La política tiene que ver ESA ruta, no la que escribió el modelo: si no, `~/.ssh/id_rsa` parecería un fichero de la copia.
 * Para lecturas, pi prueba además variantes de macOS (AM/PM, NFD, comilla curva); se devuelven todas.
 */
export function rutasComoPi(ruta: string, carpeta: string, conVariantes: boolean): string[] {
  let n = ruta.replace(ESPACIOS_UNICODE, " ");
  if (n.startsWith("@")) n = n.slice(1);
  if (n === "~") n = homedir();
  else if (n.startsWith("~/")) n = path.join(homedir(), n.slice(2));
  if (/^file:\/\//.test(n)) { try { n = fileURLToPath(n); } catch { /* se deja como está: la política la verá fuera o inexistente */ } }
  const base = [n];
  if (conVariantes) {
    const amPm = n.replace(/ (AM|PM)\./gi, "\u202F$1.");
    const nfd = n.normalize("NFD");
    const curly = (x: string) => x.replace(/'/g, "\u2019");
    base.push(amPm, nfd, curly(n), curly(nfd));
  }
  return [...new Set(base)].map((x) => rutaCruda(carpeta, x));
}

function envolver(nombre: string, tool: ToolPi, efectos: readonly Efecto[], conRuta: boolean): Herramienta<Record<string, unknown>> {
  return {
    nombre,
    descripcion: tool.description,
    parametros: tool.parameters as Herramienta["parametros"],
    efectos,
    rutas: conRuta ? (a, carpeta) => (typeof a.path === "string" ? rutasComoPi(a.path, carpeta, efectos.includes("leer")) : []) : undefined,
    async ejecutar(args: Record<string, unknown>, ctx: ContextoEjecucion): Promise<ResultadoHerramienta> {
      try {
        const r = await tool.execute(`esme-${nombre}-${Date.now()}`, args as never, ctx.senal);
        return { ok: !r.isError, salida: textoDe(r.content) };
      } catch (e) {
        return { ok: false, salida: (e as Error).message };
      }
    },
  };
}

/**
 * La herramienta de shell de pi admite un ejecutor propio (`BashToolOptions.operations`, leído en los .d.ts de
 * pi-coding-agent 1.5.2): se usa, de modo que pi sigue dando formato, truncado y plazos, pero la orden corre a través
 * del aislamiento con el perfil que decidió la política para ESTA llamada (llega por AsyncLocalStorage).
 */
function herramientaEjecutar(carpeta: string, ejecutor: EjecutorOrden): Herramienta<Record<string, unknown>> {
  const almacen = new AsyncLocalStorage<ContextoEjecucion>();
  const operations: BashOperations = {
    async exec(command, _cwd, { onData, signal, timeout }) {
      const ctx = almacen.getStore();
      const r = await ejecutor(
        command,
        { carpeta: ctx?.carpeta ?? carpeta, senal: signal ?? ctx?.senal ?? new AbortController().signal, perfil: ctx?.perfil, red: ctx?.red },
        { plazoMs: typeof timeout === "number" && timeout > 0 ? timeout * 1000 : undefined, alDato: onData },
      );
      if (r.noEjecutada) { onData(Buffer.from(`no se ejecutó: ${r.noEjecutada}\n`)); return { exitCode: 126 }; }
      if (r.abortado) throw new Error("aborted");
      if (r.vencio) throw new Error(`timeout:${typeof timeout === "number" ? timeout : Math.round(r.ms / 1000)}`);
      if (r.truncada) { onData(Buffer.from("\n[salida cortada en el tope: se mató la orden]\n")); return { exitCode: 137 }; }
      if (r.aislado && /Read-only file system|EROFS/.test(r.salida)) onData(Buffer.from("\n[el aislamiento bloqueó una escritura fuera de la copia]\n"));
      return { exitCode: r.codigo ?? (r.senal ? 137 : null) };
    },
  };
  const tool = createBashTool(carpeta, { operations, exposeSessionEnvironment: false }) as unknown as ToolPi;
  const base = envolver("ejecutar", tool, ["ejecutar"], false);
  return {
    ...base,
    orden: (a) => (typeof a.command === "string" ? a.command : undefined),
    ejecutar: (args, ctx) => almacen.run(ctx, () => base.ejecutar(args, ctx)),
  };
}

export type OpcionesHerramientasPi = {
  readonly ejecutor?: EjecutorOrden;
  /** HOME, secretos y zócalos con los que `leer` rechaza lo protegido al abrir (por defecto, los del equipo). */
  readonly home?: string;
  readonly secretos?: readonly string[];
  readonly zocalos?: readonly string[];
};

const accesoDeLectura = (p: string): Promise<void> => new Promise((res, rej) => accesoLeer(p, C.R_OK, (e) => (e ? rej(e) : res())));

/**
 * Las cuatro herramientas de trabajo, ancladas a `carpeta` (la copia aislada en uso real). La de órdenes siempre pasa por el
 * aislamiento. Las de ficheros corren fuera de él, así que abren los ficheros con comprobación propia (`ficheros-seguros.ts`):
 * escribir y editar no siguen enlaces ni salen de la copia aunque la carpeta cambie entre la decisión y la escritura; leer
 * rechaza un secreto aunque un enlace puesto después lo disfrace.
 */
export function crearHerramientasPi(carpeta: string, opciones: OpcionesHerramientasPi = {}): readonly Herramienta<never>[] {
  const esSecreto = crearGuardaSecretos({ home: opciones.home, secretos: opciones.secretos, zocalos: opciones.zocalos });
  const leer = leerSeguro(esSecreto);
  const escribir = escribirSeguro(carpeta);
  const leerTool = createReadTool(carpeta, {
    operations: { readFile: leer, access: accesoDeLectura, detectImageMimeType: detectSupportedImageMimeTypeFromFile },
  });
  const escribirTool = createWriteTool(carpeta, { operations: { writeFile: escribir, mkdir: crearCarpetaSegura(carpeta) } });
  const editarTool = createEditTool(carpeta, { operations: { readFile: leer, writeFile: escribir, access: accesoSeguro(carpeta) } });
  return [
    envolver("leer", leerTool as unknown as ToolPi, ["leer"], true),
    envolver("escribir", escribirTool as unknown as ToolPi, ["escribir"], true),
    envolver("editar", editarTool as unknown as ToolPi, ["leer", "escribir"], true),
    herramientaEjecutar(carpeta, opciones.ejecutor ?? crearEjecutorOrden()),
  ] as unknown as readonly Herramienta<never>[];
}
