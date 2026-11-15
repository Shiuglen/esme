// Compactación del contexto con medida. Garantiza: el resumen lo hace el modelo, pero lo que se MIDE no se fía de él:
//  - fichas antes = entrada real que contó el proveedor al leer lo resumido (no una estimación);
//  - fichas después = salida real del resumen (contada por el proveedor) + la cola que se conserva (estimada: se dice);
//  - una prueba de memoria mecánica: los hechos que la tarea necesita (ficheros tocados, nombres que la persona citó entre comillas
//    invertidas) tienen que seguir en el resumen o en la cola conservada; los que no, salen en el recibo como «perdidos».
// No prueba que el modelo ENTIENDA el resumen: prueba que no se perdió un dato que se puede comprobar con una búsqueda.
import type { Coste, MensajeModelo, Proveedor, Uso } from "../contratos/index.js";
import { COSTE_CERO, USO_CERO } from "../contratos/index.js";

export const estimarFichas = (s: string): number => Math.ceil(s.length / 4);

export function textoDeMensajes(ms: readonly MensajeModelo[]): string {
  return ms.map((m) => (m.rol === "asistente" ? `${m.texto}\n${JSON.stringify(m.llamadas)}` : m.texto)).join("\n");
}

/** Hechos comprobables de lo que se va a resumir. */
export function hechosClave(ms: readonly MensajeModelo[]): string[] {
  const hechos = new Set<string>();
  for (const m of ms) {
    if (m.rol === "asistente") {
      for (const l of m.llamadas) {
        if (l.herramienta !== "escribir" && l.herramienta !== "editar") continue;
        const p = (l.parametros ?? {}) as Record<string, unknown>;
        const ruta = p.path ?? p.file_path ?? p.ruta;
        if (typeof ruta === "string" && ruta.length > 0) hechos.add(ruta);
      }
    } else if (m.rol === "usuario") {
      for (const x of m.texto.matchAll(/`([^`\n]{2,80})`/g)) hechos.add(x[1]!);
    }
  }
  return [...hechos].slice(0, 40);
}

export function comprobarMemoria(resumen: string, colaConservada: string, hechos: readonly string[]): { comprobados: number; perdidos: string[] } {
  const perdidos = hechos.filter((h) => !resumen.includes(h) && !colaConservada.includes(h));
  return { comprobados: hechos.length, perdidos };
}

export function instruccionResumen(extra?: string): string {
  return [
    "Resume la conversación anterior para poder seguir la tarea sin releerla.",
    "Conserva: el objetivo, lo decidido, los ficheros tocados (con su ruta exacta), los nombres que la persona citó entre comillas invertidas, los errores sin resolver y lo que falta.",
    "No inventes nada que no esté en la conversación.",
    ...(extra ? [`Instrucciones de la persona para este resumen: ${extra}`] : []),
  ].join("\n");
}

export type ResumenHecho = { readonly resumen: string; readonly uso: Uso; readonly coste: Coste; readonly error?: string };

/** Pide el resumen a cualquier `Proveedor` (sin herramientas) y suma el uso y el coste que contó. */
export async function resumirConProveedor(proveedor: Proveedor, a: { modelo: string; mensajes: readonly MensajeModelo[]; instruccion: string; senal: AbortSignal }): Promise<ResumenHecho> {
  let resumen = "";
  let uso: Uso = USO_CERO;
  let coste: Coste = COSTE_CERO;
  let error: string | undefined;
  for await (const e of proveedor.transmitir({ modelo: a.modelo, mensajes: [...a.mensajes, { rol: "usuario", texto: a.instruccion }], herramientas: [] }, a.senal)) {
    if (e.tipo === "texto") resumen += e.delta;
    else if (e.tipo === "fin") {
      uso = { entrada: uso.entrada + e.uso.entrada, salida: uso.salida + e.uso.salida, cacheLeida: uso.cacheLeida + e.uso.cacheLeida, cacheEscrita: uso.cacheEscrita + e.uso.cacheEscrita };
      coste = { moneda: "USD", total: coste.total + e.coste.total };
      if (e.razon === "error" || e.razon === "cancelado") error = e.error ?? e.razon;
    }
  }
  return { resumen: resumen.trim(), uso, coste, ...(error ? { error } : {}) };
}
