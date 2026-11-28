// Dónde corre el código que se mide. Se mide código escrito por una IA (sus pruebas) y código roto a propósito: no debe correr con la
// casa de la persona, con red ni con las variables de su entorno. Por defecto corre dentro del aislamiento del motor (bwrap): sin red,
// con un HOME vacío, con el entorno en lista blanca y con el sistema en solo lectura (solo la copia se puede escribir).
// Si no hay aislamiento disponible NO se esconde: la medición corre con el entorno en lista blanca y HOME vacío, y el estado lo dice
// (va al recibo).
import { homedir } from "node:os";
import { AislamientoBwrap, type Aislamiento } from "../aislamiento/index.js";
import { correrProceso, type ResultadoProceso } from "./proceso.js";
import { entornoDeMedicion, type CopiaDeMedicion } from "./copias.js";

export type EstadoAislamientoMedicion = {
  /** ¿Corrió dentro de un aislamiento del sistema? */
  readonly aislado: boolean;
  readonly nombre: string;
  /** ¿Tenían red las pruebas? */
  readonly red: boolean;
  readonly hogar: "vacio" | "real";
  readonly entorno: "lista-blanca" | "lista-negra";
  /** Si no se aisló: por qué. */
  readonly motivo?: string;
};

export type AislamientoResuelto = { readonly aislamiento?: Aislamiento; readonly estado: EstadoAislamientoMedicion };

/** `false` = sin aislamiento a propósito (solo para quien lo pide); `undefined` = el de siempre (bwrap) si está. */
export async function resolverAislamiento(o: { readonly aislamiento?: Aislamiento | false; readonly aislarHome: boolean }): Promise<AislamientoResuelto> {
  const hogar = o.aislarHome ? "vacio" : "real";
  if (o.aislamiento === false) return { estado: { aislado: false, nombre: "ninguno", red: true, hogar, entorno: "lista-blanca", motivo: "se pidió medir sin aislamiento" } };
  const a = o.aislamiento ?? new AislamientoBwrap();
  const e = await a.disponible();
  if (!e.disponible) return { estado: { aislado: false, nombre: e.nombre, red: true, hogar, entorno: "lista-blanca", motivo: `no hay aislamiento disponible (${e.motivo ?? "sin motivo"}): las pruebas corren sin red cortada ni sistema de ficheros protegido` } };
  return { aislamiento: a, estado: { aislado: true, nombre: e.nombre, red: false, hogar, entorno: "lista-blanca" } };
}

const comillas = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;
const HOGAR_VACIO = "/tmp/hogar-de-la-medicion";

export type ContextoLanzamiento = {
  readonly copia: CopiaDeMedicion;
  readonly plazoMs: number;
  readonly entorno: Readonly<Record<string, string>>;
  readonly aislarHome?: boolean;
  readonly aislamiento?: Aislamiento;
  /** Carpetas de dependencias de la carpeta real (rutas reales): las copias las enlazan, así que dentro del aislamiento deben verse (solo lectura). */
  readonly dependenciasReales?: readonly string[];
  readonly senal?: AbortSignal;
};

/** Lanza una orden de pruebas en la copia, dentro del aislamiento si lo hay. */
export async function lanzarEnCopia(orden: string | readonly string[], c: ContextoLanzamiento): Promise<ResultadoProceso> {
  if (!c.aislamiento) {
    return correrProceso(orden, { cwd: c.copia.proyecto, env: entornoDeMedicion(c.copia, c.entorno, c.aislarHome), plazoMs: c.plazoMs, ...(c.senal ? { senal: c.senal } : {}) });
  }
  const texto = typeof orden === "string" ? orden : orden.map(comillas).join(" ");
  const hogar: Record<string, string> = c.aislarHome
    ? { HOME: HOGAR_VACIO, XDG_CACHE_HOME: `${HOGAR_VACIO}/.cache`, XDG_CONFIG_HOME: `${HOGAR_VACIO}/.config`, npm_config_cache: `${HOGAR_VACIO}/.npm` }
    : {};
  const preparar = c.aislarHome ? `mkdir -p ${HOGAR_VACIO}/.cache ${HOGAR_VACIO}/.config ${HOGAR_VACIO}/.npm; ` : "";
  const r = await c.aislamiento.ejecutar(`${preparar}${texto}`, "escritura-en-copia", {
    carpeta: c.copia.proyecto, red: false, plazoMs: c.plazoMs, home: process.env["HOME"] ?? homedir(), soloLectura: c.dependenciasReales ?? [],
    ...(c.senal ? { senal: c.senal } : {}),
    entornoExtra: {
      TMPDIR: "/tmp", CI: "1", NO_COLOR: "1", FORCE_COLOR: "0", PYTHONDONTWRITEBYTECODE: "1",
      npm_config_update_notifier: "false", npm_config_audit: "false", npm_config_fund: "false",
      ...hogar, ...c.entorno,
    },
  });
  return { codigo: r.codigo, senal: (r.senal as NodeJS.Signals | null) ?? null, vencio: r.vencio, abortado: r.abortado, salida: r.salida, ms: r.ms, ...(r.noEjecutada ? { errorAlLanzar: r.noEjecutada } : {}) };
}

