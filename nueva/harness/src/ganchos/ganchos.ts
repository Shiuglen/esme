// Ganchos del ciclo de vida (paso 7). Código de la persona o de una extensión que corre ANTES o DESPUÉS de algo y puede
// permitir, denegar, preguntar o reescribir la entrada.
// Garantiza:
//  - FALLA CERRADO: si el gancho no arranca, se pasa del plazo, sale con código distinto de 0, o responde algo que no se entiende,
//    el resultado es «denegar» (los ganchos de Cline fallan abiertos; aquí no);
//  - corren DENTRO del aislamiento (solo lectura, sin red salvo que se conceda), con el evento por la entrada estándar;
//  - el filtro usa la misma sintaxis que las reglas de la política: un prefijo de la orden («git push») o el nombre de la herramienta;
//  - un gancho de una extensión nunca aprueba por sí solo un permiso: solo los de la persona pueden contestar «permitir» a una aprobación.
// Idea: eventos y respuestas de los ganchos de Claude Code (documentación pública), Gemini CLI y Kimi (Apache-2.0); filtro `if` con la
// sintaxis de los permisos. Código propio.
import type { Aislamiento } from "../aislamiento/index.js";
import { analizarOrden } from "../politica/orden.js";
import { coincide } from "../politica/reglas.js";

export type EventoGancho = "antes-herramienta" | "despues-herramienta" | "permiso-pedido" | "turno-inicio" | "turno-fin" | "antes-compactar" | "instalacion";
export const EVENTOS_GANCHO: readonly EventoGancho[] = ["antes-herramienta", "despues-herramienta", "permiso-pedido", "turno-inicio", "turno-fin", "antes-compactar", "instalacion"];
export type AccionGancho = "permitir" | "denegar" | "preguntar" | "reescribir";

export type DatosGancho = {
  readonly herramienta?: string;
  readonly parametros?: Record<string, unknown>;
  readonly orden?: string;
  readonly salida?: string;
  readonly ok?: boolean;
  readonly tarea?: string;
  readonly turno?: number;
  readonly motivo?: string;
  /** Evento `instalacion`: qué se instala. */
  readonly id?: string;
};

export type DefGancho = {
  readonly id: string;
  readonly evento: EventoGancho;
  /** Prefijo de orden o nombre de herramienta, con la sintaxis de las reglas de la política. Sin filtro, vale para todo. */
  readonly filtro?: string;
  /** Orden de shell que se ejecuta (el evento llega por la entrada estándar como JSON). */
  readonly orden: string;
  /** Carpeta del gancho: se ve en solo lectura y es su directorio de trabajo. */
  readonly carpeta: string;
  readonly origen: "persona" | { readonly extension: string };
  readonly plazoMs?: number;
  readonly red?: boolean;
};

export type RespuestaGancho = {
  readonly accion: AccionGancho;
  readonly motivo?: string;
  /** Con «reescribir»: los parámetros nuevos. */
  readonly entrada?: Record<string, unknown>;
  /** Algún gancho pidió preguntar a la persona. */
  readonly preguntar?: boolean;
  /** Un gancho de la persona dijo «permitir» expresamente (solo cuenta para `permiso-pedido`). */
  readonly explicito?: boolean;
  readonly gancho?: string;
};

/** Lo que usa el bucle: un único método. */
export interface PuertoGanchos { ejecutar(evento: EventoGancho, datos: DatosGancho): Promise<RespuestaGancho> }

export type RegistroGancho = { readonly gancho: string; readonly evento: EventoGancho; readonly accion: AccionGancho; readonly motivo?: string; readonly ms: number };
export type OpcionesGanchos = { readonly aislamiento: Aislamiento; readonly home?: string; readonly registro?: (r: RegistroGancho) => void; readonly plazoPorDefectoMs?: number };

export const PLAZO_GANCHO_POR_DEFECTO_MS = 5_000;
const ES_PLAZO = (x: unknown): x is number => typeof x === "number" && x > 0;

export function casaFiltro(filtro: string | undefined, d: DatosGancho): boolean {
  if (!filtro || filtro.trim() === "" || filtro.trim() === "*") return true;
  const prefijo = filtro.trim().split(/\s+/);
  const nombre = d.herramienta ? [d.herramienta] : [];
  let argv: readonly string[] = nombre;
  if (d.orden !== undefined) {
    const a = analizarOrden(d.orden);
    argv = a.ok && a.partes.length > 0 ? [...a.partes.map((p) => p.argv)].find((v) => coincide({ prefijo, accion: "permitir" }, v)) ?? a.partes[0]!.argv : d.orden.split(/\s+/).filter(Boolean);
  }
  return coincide({ prefijo, accion: "permitir" }, argv) || coincide({ prefijo, accion: "permitir" }, nombre);
}

export class Ganchos implements PuertoGanchos {
  constructor(private readonly defs: readonly DefGancho[], private readonly o: OpcionesGanchos) {}

  private async uno(g: DefGancho, datos: DatosGancho): Promise<RespuestaGancho> {
    const t0 = Date.now();
    const cerrar = (accion: AccionGancho, motivo?: string, extra: Partial<RespuestaGancho> = {}): RespuestaGancho => {
      this.o.registro?.({ gancho: g.id, evento: g.evento, accion, ...(motivo ? { motivo } : {}), ms: Date.now() - t0 });
      return { accion, ...(motivo ? { motivo } : {}), gancho: g.id, ...extra };
    };
    let r;
    try {
      r = await this.o.aislamiento.ejecutar(g.orden, "solo-lectura", {
        carpeta: g.carpeta, red: g.red === true, plazoMs: g.plazoMs ?? this.o.plazoPorDefectoMs ?? PLAZO_GANCHO_POR_DEFECTO_MS, topeSalida: 256 * 1024,
        entrada: JSON.stringify({ evento: g.evento, ...datos }), ...(this.o.home ? { home: this.o.home } : {}),
      });
    } catch (e) { return cerrar("denegar", `el gancho «${g.id}» falló al lanzarse: ${(e as Error).message}`); }
    if (r.noEjecutada) return cerrar("denegar", `el gancho «${g.id}» no se ejecutó: ${r.noEjecutada}`);
    if (r.vencio) return cerrar("denegar", `el gancho «${g.id}» se pasó del plazo (falla cerrado)`);
    if (r.abortado || r.truncada) return cerrar("denegar", `el gancho «${g.id}» se cortó (falla cerrado)`);
    if (r.codigo !== 0) return cerrar("denegar", `el gancho «${g.id}» falló (código ${r.codigo ?? "?"}): ${r.salida.trim().split("\n").pop()?.slice(0, 200) ?? ""}`);
    const linea = r.salida.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("{")).pop();
    if (!linea) return cerrar("permitir"); // sin respuesta y salida 0: solo observaba
    let j: { accion?: unknown; motivo?: unknown; entrada?: unknown };
    try { j = JSON.parse(linea) as typeof j; } catch { return cerrar("denegar", `el gancho «${g.id}» respondió algo que no se entiende (falla cerrado)`); }
    const motivo = typeof j.motivo === "string" ? j.motivo : undefined;
    if (j.accion === "permitir") return cerrar("permitir", motivo, g.origen === "persona" ? { explicito: true } : {});
    if (j.accion === "denegar") return cerrar("denegar", motivo ?? `denegado por el gancho «${g.id}»`);
    if (j.accion === "preguntar") return cerrar("preguntar", motivo ?? `el gancho «${g.id}» pide preguntar`, { preguntar: true });
    if (j.accion === "reescribir" && j.entrada && typeof j.entrada === "object" && !Array.isArray(j.entrada)) return cerrar("reescribir", motivo, { entrada: j.entrada as Record<string, unknown> });
    return cerrar("denegar", `el gancho «${g.id}» dio una acción no válida (falla cerrado)`);
  }

  async ejecutar(evento: EventoGancho, datos: DatosGancho): Promise<RespuestaGancho> {
    let actual = datos;
    let final: RespuestaGancho = { accion: "permitir" };
    for (const g of this.defs) {
      if (g.evento !== evento || !casaFiltro(g.filtro, actual)) continue;
      const r = await this.uno(g, actual);
      if (r.accion === "denegar") return r;
      if (r.accion === "reescribir" && r.entrada) { actual = { ...actual, parametros: r.entrada }; final = { ...final, accion: "reescribir", entrada: r.entrada, gancho: r.gancho }; }
      if (r.preguntar) final = { ...final, preguntar: true, ...(final.accion === "permitir" ? { accion: "preguntar" as const } : {}), ...(r.motivo ? { motivo: r.motivo } : {}) };
      if (r.explicito) final = { ...final, explicito: true };
    }
    return final;
  }
}

export const sinGanchos: PuertoGanchos = { ejecutar: async () => ({ accion: "permitir" }) };
void ES_PLAZO;
