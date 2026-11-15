// Herramientas falsas mínimas con fs: leer y escribir. Declaran efectos y rutas como exige el contrato.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Herramienta } from "../contratos/index.js";
import { formatearResultado, type EjecutorOrden } from "../aislamiento/index.js";
import { rutaCruda } from "./politica-falsa.js";

type ArgsRuta = { ruta: string };
type ArgsEscribir = { ruta: string; contenido: string };

// Sin normalizar: la política resuelve la ruta real y la herramienta usa la misma ruta con la semántica del sistema.
const resolver = rutaCruda;

export const leerFalsa: Herramienta<ArgsRuta> = {
  nombre: "leer",
  descripcion: "Lee un fichero de texto.",
  parametros: { type: "object", properties: { ruta: { type: "string" } }, required: ["ruta"] },
  efectos: ["leer"],
  rutas: (a, carpeta) => [resolver(carpeta, a.ruta)],
  async ejecutar(a, ctx) {
    try {
      return { ok: true, salida: await readFile(resolver(ctx.carpeta, a.ruta), "utf8") };
    } catch (e) {
      return { ok: false, salida: (e as Error).message };
    }
  },
};

export const escribirFalsa: Herramienta<ArgsEscribir> = {
  nombre: "escribir",
  descripcion: "Escribe (crea o sustituye) un fichero de texto.",
  parametros: {
    type: "object",
    properties: { ruta: { type: "string" }, contenido: { type: "string" } },
    required: ["ruta", "contenido"],
  },
  efectos: ["escribir"],
  rutas: (a, carpeta) => [resolver(carpeta, a.ruta)],
  async ejecutar(a, ctx) {
    try {
      const destino = resolver(ctx.carpeta, a.ruta);
      await mkdir(path.dirname(destino), { recursive: true });
      await writeFile(destino, a.contenido, "utf8");
      return { ok: true, salida: `Escrito ${a.contenido.length} caracteres.` };
    } catch (e) {
      return { ok: false, salida: (e as Error).message };
    }
  },
};

type ArgsOrden = { orden: string; plazo?: number };

/** Herramienta de órdenes falsa: corre SIEMPRE a través del ejecutor (aislamiento del sistema). */
export function crearEjecutarFalsa(ejecutor: EjecutorOrden): Herramienta<ArgsOrden> {
  return {
    nombre: "ejecutar",
    descripcion: "Ejecuta una orden de shell en la copia de trabajo (aislada). `plazo` en segundos.",
    parametros: { type: "object", properties: { orden: { type: "string" }, plazo: { type: "number" } }, required: ["orden"] },
    efectos: ["ejecutar"],
    orden: (a) => (typeof a.orden === "string" ? a.orden : undefined),
    async ejecutar(a, ctx) {
      if (typeof a.orden !== "string") return { ok: false, salida: "falta el argumento «orden»" };
      const r = await ejecutor(a.orden, ctx, { plazoMs: typeof a.plazo === "number" ? a.plazo * 1000 : undefined });
      return formatearResultado(r);
    },
  };
}

export const herramientasFalsas = [leerFalsa, escribirFalsa] as unknown as readonly Herramienta<never>[];
