// Lo que lleva el QR de emparejar. TypeScript puro: lo escribe el puente y lo lee la app.
// El código es de UN solo uso y caduca; la clave pública del puente no es secreta pero ata el emparejamiento a ESTE ordenador.
import { aBase64Url, aUtf8, deBase64Url, deUtf8 } from "./bytes.js";

export const PREFIJO_QR = "esme-movil:";
export type ContenidoQr = {
  readonly v: 1;
  /** Direcciones del puente en la red local: «192.168.1.20:47480». */
  readonly a: readonly string[];
  /** Clave pública del puente (X25519, base64url). */
  readonly k: string;
  /** Código de un solo uso (128 bits, base64url). */
  readonly c: string;
  /** Nombre del ordenador, para mostrarlo. */
  readonly n: string;
  /** Hora (ms desde 1970) en que caduca el código. */
  readonly x: number;
};

export const construirQr = (q: ContenidoQr): string => PREFIJO_QR + aBase64Url(aUtf8(JSON.stringify(q)));

export class ErrorQr extends Error { constructor(m: string) { super(m); this.name = "ErrorQr"; } }

export function leerQr(texto: string): ContenidoQr {
  if (typeof texto !== "string" || !texto.startsWith(PREFIJO_QR)) throw new ErrorQr("Este código no es de Esme.");
  let q: Partial<ContenidoQr>;
  try { q = JSON.parse(deUtf8(deBase64Url(texto.slice(PREFIJO_QR.length)))) as Partial<ContenidoQr>; } catch { throw new ErrorQr("No se pudo leer el código."); }
  if (q.v !== 1) throw new ErrorQr("Este código es de una versión que esta aplicación no entiende.");
  if (!Array.isArray(q.a) || q.a.length === 0 || q.a.length > 8 || !q.a.every((d) => typeof d === "string" && /^[\w.:[\]-]{1,100}$/.test(d))) throw new ErrorQr("El código no trae direcciones válidas.");
  if (typeof q.k !== "string" || typeof q.c !== "string" || typeof q.n !== "string" || typeof q.x !== "number") throw new ErrorQr("El código está incompleto.");
  return q as ContenidoQr;
}
