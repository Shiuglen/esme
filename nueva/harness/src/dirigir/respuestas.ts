// Leer lo que contestan las IAs sin fiarse de su forma. Cada función devuelve lo que entendió o dice que no entendió: una respuesta
// ilegible nunca se toma por «todo bien».
import type { Rotura } from "../fuerza/index.js";
import type { RoturaEtiquetada } from "./tipos.js";

export const etiquetarRoturas = (roturas: readonly Rotura[]): RoturaEtiquetada[] => roturas.map((rotura, i) => ({ etiqueta: `R${i + 1}`, rotura }));

/** Lo que la autora declara equivalente: «EQUIVALENTE R3: razón». Sin razón no vale; una etiqueta solo cuenta una vez. */
export function parsearEquivalentes(texto: string, etiquetasValidas: readonly string[]): { etiqueta: string; razon: string }[] {
  const validas = new Set(etiquetasValidas);
  const vistas = new Set<string>();
  const r: { etiqueta: string; razon: string }[] = [];
  for (const linea of texto.split("\n")) {
    const m = /^\s*(?:[-*•]\s*)?EQUIVALENTE\s+(R\d+)\s*[:\-–—]\s*(\S.*?)\s*$/i.exec(linea);
    if (!m) continue;
    const etiqueta = m[1]!.toUpperCase();
    if (!validas.has(etiqueta) || vistas.has(etiqueta)) continue;
    vistas.add(etiqueta);
    r.push({ etiqueta, razon: m[2]! });
  }
  return r;
}

/** Las respuestas de la autora a las objeciones del lector: «RESPUESTA O1: …». */
export function parsearRespuestasALector(texto: string, idsValidos: readonly string[]): Record<string, string> {
  const validos = new Set(idsValidos);
  const r: Record<string, string> = {};
  for (const linea of texto.split("\n")) {
    const m = /^\s*(?:[-*•]\s*)?RESPUESTA\s+(O\d+)\s*[:\-–—]\s*(\S.*?)\s*$/i.exec(linea);
    if (!m) continue;
    const id = m[1]!.toUpperCase();
    if (validos.has(id) && r[id] === undefined) r[id] = m[2]!;
  }
  return r;
}

/** El primer objeto JSON de un texto: dentro de una valla ``` o suelto, con llaves dentro de cadenas bien contadas. */
export function extraerJson(texto: string): unknown {
  const candidatos: string[] = [];
  const valla = /```(?:json)?\s*\n([\s\S]*?)```/i.exec(texto);
  if (valla) candidatos.push(valla[1]!);
  candidatos.push(texto);
  for (const c of candidatos) {
    for (let i = c.indexOf("{"); i >= 0; i = c.indexOf("{", i + 1)) {
      let profundidad = 0, dentro = false, escapado = false;
      for (let j = i; j < c.length; j++) {
        const ch = c[j]!;
        if (dentro) { if (escapado) escapado = false; else if (ch === "\\") escapado = true; else if (ch === "\"") dentro = false; continue; }
        if (ch === "\"") dentro = true;
        else if (ch === "{") profundidad++;
        else if (ch === "}" && --profundidad === 0) {
          try { return JSON.parse(c.slice(i, j + 1)); } catch { break; }
        }
      }
    }
  }
  return undefined;
}

export type ObjecionLector = { readonly id?: string; readonly archivo: string; readonly linea: number; readonly texto: string };
export type AcuerdoEquivalente = { readonly etiqueta: string; readonly deAcuerdo: boolean; readonly razon: string };
export type RespuestaLector =
  | { readonly ok: true; readonly objeciones: readonly ObjecionLector[]; readonly equivalentes: readonly AcuerdoEquivalente[]; /** Objeciones sin archivo, línea o texto: no cuentan. */ readonly descartadas: number }
  | { readonly ok: false; readonly motivo: string };

/** La respuesta del lector: JSON con `objeciones` (archivo, línea, texto) y `equivalentes` (etiqueta, deAcuerdo, razón). */
export function parsearLector(texto: string, etiquetasValidas: readonly string[]): RespuestaLector {
  const j = extraerJson(texto);
  if (j === undefined || typeof j !== "object" || j === null || Array.isArray(j)) return { ok: false, motivo: "la respuesta no trae un objeto JSON" };
  const o = j as Record<string, unknown>;
  if (!Array.isArray(o["objeciones"])) return { ok: false, motivo: "el JSON no trae la lista «objeciones»" };
  const objeciones: ObjecionLector[] = [];
  let descartadas = 0;
  for (const x of o["objeciones"]) {
    const d = (x ?? {}) as Record<string, unknown>;
    const archivo = typeof d["archivo"] === "string" ? d["archivo"].trim() : "";
    const linea = typeof d["linea"] === "number" ? d["linea"] : typeof d["linea"] === "string" ? Number(d["linea"]) : NaN;
    const t = typeof d["texto"] === "string" ? d["texto"].trim() : "";
    if (!archivo || !Number.isInteger(linea) || linea < 1 || !t) { descartadas++; continue; }
    const id = typeof d["id"] === "string" && /^O\d+$/i.test(d["id"].trim()) ? d["id"].trim().toUpperCase() : undefined;
    objeciones.push({ ...(id ? { id } : {}), archivo, linea, texto: t });
  }
  const validas = new Set(etiquetasValidas);
  const equivalentes: AcuerdoEquivalente[] = [];
  const lista = Array.isArray(o["equivalentes"]) ? o["equivalentes"] : [];
  for (const x of lista) {
    const d = (x ?? {}) as Record<string, unknown>;
    const etiqueta = typeof d["etiqueta"] === "string" ? d["etiqueta"].trim().toUpperCase() : "";
    if (!validas.has(etiqueta) || typeof d["deAcuerdo"] !== "boolean") continue;
    equivalentes.push({ etiqueta, deAcuerdo: d["deAcuerdo"], razon: typeof d["razon"] === "string" ? d["razon"].trim() : "" });
  }
  return { ok: true, objeciones, equivalentes, descartadas };
}

/** Etiquetas que no cambian entre rondas: la misma rotura es siempre la misma «R3», aunque cambie la lista. */
export class EtiquetasEstables {
  private readonly porId = new Map<string, string>();
  private readonly porEtiqueta = new Map<string, Rotura>();
  asignar(roturas: readonly Rotura[]): RoturaEtiquetada[] {
    return roturas.map((rotura) => {
      let etiqueta = this.porId.get(rotura.id);
      if (!etiqueta) { etiqueta = `R${this.porId.size + 1}`; this.porId.set(rotura.id, etiqueta); this.porEtiqueta.set(etiqueta, rotura); }
      return { etiqueta, rotura };
    });
  }
  roturaDe(etiqueta: string): Rotura | undefined { return this.porEtiqueta.get(etiqueta.toUpperCase()); }
  etiquetaDe(id: string): string | undefined { return this.porId.get(id); }
  get todas(): readonly string[] { return [...this.porEtiqueta.keys()]; }
}
