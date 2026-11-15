// De los nombres del motor a palabras de calle. Nada de jerga en pantalla: lo literal va aparte, en «detalle».
import type { EstadoTarea } from "./tipos";

type Params = Record<string, unknown> | undefined;
const texto = (p: Params, ...claves: string[]): string | undefined => {
  for (const k of claves) { const v = p?.[k]; if (typeof v === "string" && v.trim()) return v; }
  return undefined;
};
const recortar = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export const rutaDe = (p: Params): string | undefined => texto(p, "ruta", "path", "file_path", "archivo");
export const ordenDe = (p: Params): string | undefined => texto(p, "orden", "command", "comando");

export function nombreFichero(ruta: string): string {
  const partes = ruta.split("/").filter(Boolean);
  return partes[partes.length - 1] ?? ruta;
}

/** La frase de un paso, en presente: «Lee LEEME.md». */
export function fraseDeHerramienta(herramienta: string, params: Params): { clase: "lee" | "escribe" | "ejecuta" | "otra"; titulo: string; detalle?: string } {
  const h = herramienta.toLowerCase();
  const ruta = rutaDe(params);
  const orden = ordenDe(params);
  if (/^(leer|read|ver|abrir)/.test(h)) return { clase: "lee", titulo: ruta ? `Lee ${nombreFichero(ruta)}` : "Lee un archivo", ...(ruta ? { detalle: ruta } : {}) };
  if (/^(escribir|write|crear|editar|edit|modificar)/.test(h)) return { clase: "escribe", titulo: ruta ? `Escribe ${nombreFichero(ruta)}` : "Escribe un archivo", ...(ruta ? { detalle: ruta } : {}) };
  if (/^(ejecutar|run|bash|shell|orden)/.test(h)) return { clase: "ejecuta", titulo: orden ? `Ejecuta «${recortar(orden, 48)}»` : "Ejecuta una orden", ...(orden ? { detalle: orden } : {}) };
  return { clase: "otra", titulo: `Usa una herramienta (${herramienta})`, ...(ruta ?? orden ? { detalle: (ruta ?? orden) as string } : {}) };
}

export type PerfilAislamiento = "solo-lectura" | "escritura-en-copia" | "completo";

/** Qué pide Esme y qué pasa si dices que sí, en llano. */
export function describirAprobacion(a: { herramienta: string; parametros?: unknown; orden?: string; perfil?: string; red?: boolean; motivo?: string }): { que: string; consecuencia: string; porQue?: string; literal?: string; usaRed: boolean } {
  const params = (a.parametros && typeof a.parametros === "object" ? a.parametros : undefined) as Params;
  const orden = a.orden ?? ordenDe(params);
  const ruta = rutaDe(params);
  const f = fraseDeHerramienta(a.herramienta, params);
  const usaRed = a.red === true;
  let que: string;
  if (orden) que = "Quiere ejecutar una orden en tu ordenador";
  else if (f.clase === "escribe") que = ruta ? `Quiere escribir el archivo ${nombreFichero(ruta)}` : "Quiere escribir un archivo";
  else if (f.clase === "lee") que = ruta ? `Quiere leer el archivo ${nombreFichero(ruta)}` : "Quiere leer un archivo";
  else que = "Quiere hacer algo que antes tienes que aprobar";
  const partes: string[] = [];
  const perfil = a.perfil as PerfilAislamiento | undefined;
  if (perfil === "solo-lectura") partes.push("Solo mira: no cambia nada.");
  else if (perfil === "completo") partes.push("Actúa directamente sobre tu ordenador, sin copia de seguridad.");
  else partes.push("Lo hace en una copia de tu carpeta. Tus archivos no cambian hasta que tú apliques el resultado.");
  if (usaRed) partes.push("Puede conectarse a internet.");
  const porQue = a.motivo?.trim() ? a.motivo.trim() : undefined;
  const literal = orden ?? ruta;
  return { que, consecuencia: partes.join(" "), ...(porQue ? { porQue } : {}), ...(literal ? { literal } : {}), usaRed };
}

export const ESTADO_EN_LLANO: Record<EstadoTarea, string> = {
  creando: "Empezando",
  "en-marcha": "En marcha",
  terminada: "Terminada",
  cancelada: "Cancelada",
  cortada: "Se cortó",
  error: "Con un fallo",
  aplicada: "Aplicada a tu carpeta",
  descartada: "Descartada",
  cerrada: "Cerrada",
};

export const SELLO_EN_LLANO = {
  comprobado: { titulo: "Comprobado", explica: "Una orden de tu proyecto lo comprobó y pasó." },
  "no-paso": { titulo: "No pasó", explica: "Se comprobó y algo falló. Míralo antes de aplicar." },
  "sin-comprobar": { titulo: "Sin comprobar", explica: "Nadie lo comprobó: tendrás que mirarlo tú." },
} as const;

/** Hora corta para «tienes hasta las 14:05». */
export function horaCorta(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function hace(ms: number, ahora: number): string {
  const s = Math.max(0, Math.round((ahora - ms) / 1000));
  if (s < 45) return "ahora mismo";
  const m = Math.round(s / 60);
  if (m < 60) return m === 1 ? "hace un minuto" : `hace ${m} minutos`;
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? "hace una hora" : `hace ${h} horas`;
  const d = Math.round(h / 24);
  return d === 1 ? "ayer" : `hace ${d} días`;
}

/** Una cifra siempre con su origen. */
export function dinero(usd: number): string {
  const v = usd < 0.01 ? usd.toFixed(4) : usd.toFixed(2);
  return `${v.replace(".", ",")} US$`;
}
