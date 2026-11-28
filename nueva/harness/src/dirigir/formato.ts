// Cómo se escriben las cifras: igual en el recibo, en la página y en las líneas que imprime la orden. Español neutro.
import { esSinDato, type Dato, type Uso } from "./tipos.js";

export const porcentaje = (x: number | null | undefined, decimales = 0): string => (x === null || x === undefined ? "sin dato" : `${(x * 100).toFixed(decimales).replace(".", ",")} %`);

export function duracion(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, "0")} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

export function dinero(usd: Dato<number>): string {
  if (esSinDato(usd)) return "sin dato";
  if (usd === 0) return "0 $";
  return `${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(2)} $`.replace(".", ",");
}

export const miles = (n: number): string => n.toLocaleString("es-ES").replace(/\u00a0/g, " ");

export function fichas(u: Dato<Uso>): string {
  if (esSinDato(u)) return "sin dato";
  return `${miles(u.entrada)} entrada · ${miles(u.salida)} salida · ${miles(u.cacheLeida)} caché leída`;
}

export const kDeN = (k: number, n: number): string => `${k} de ${n}`;
