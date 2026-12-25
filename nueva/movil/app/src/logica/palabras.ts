// De los nombres del motor a palabras de calle. Nada de jerga en pantalla: lo literal va aparte, en «detalle».
import type { EstadoTarea } from "./tipos";

type Params = Record<string, unknown> | undefined;

/** Caracteres que no se ven o que dan la vuelta al texto (U+200B-200F, 2028-202E, 2060-2069, FEFF, 061C, 180E, 00AD) y los de control. */
const OCULTOS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g;
const OCULTOS_SALVO_SALTOS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g;
const marca = (c: string): string => `⟨U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}⟩`;
/** Lo que llega del agente se pinta con una marca visible donde haya un carácter oculto o de control. */
export const limpiar = (s: string, conservarSaltos = false): string => s.replace(conservarSaltos ? OCULTOS_SALVO_SALTOS : OCULTOS, marca);

const valores = (p: Params, claves: string[], conservarSaltos: boolean): string[] => {
  const vistos: string[] = [];
  for (const k of claves) {
    const v = p?.[k];
    if (typeof v !== "string" || !v.trim()) continue;
    const l = limpiar(v, conservarSaltos);
    if (!vistos.includes(l)) vistos.push(l);
  }
  return vistos;
};
const RUTAS = ["ruta", "path", "file_path", "archivo"];
const ORDENES = ["orden", "command", "comando"];
const recortar = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Todas las rutas distintas que traen los datos (si hay más de una, no se elige una: se enseñan todas). */
export const rutasDe = (p: Params): string[] => valores(p, RUTAS, false);
export const ordenesDe = (p: Params): string[] => valores(p, ORDENES, true);
export const rutaDe = (p: Params): string | undefined => { const r = rutasDe(p); return r.length ? r.join(" | ") : undefined; };
export const ordenDe = (p: Params): string | undefined => { const o = ordenesDe(p); return o.length ? o.join(" | ") : undefined; };

export function nombreFichero(ruta: string): string {
  const partes = limpiar(ruta).split("/").filter(Boolean);
  return partes[partes.length - 1] ?? limpiar(ruta);
}

/** Nombre llano de las herramientas que se conocen; el nombre interno solo va en el detalle. */
const OTRAS: readonly [RegExp, string][] = [
  [/^(buscar|search|grep|glob|find)/, "Busca en los archivos"],
  [/^(listar|list|ls|dir)/, "Mira qué archivos hay"],
  [/^(web|fetch|navegar|http|curl|descargar)/, "Consulta una página de internet"],
  [/^(borrar|delete|remove|rm)/, "Borra un archivo"],
  [/^(mover|move|renombrar|rename|copiar|copy)/, "Mueve o copia un archivo"],
];

/** La frase de un paso, en presente: «Lee LEEME.md». La orden o el nombre interno van aparte, en el detalle. */
export function fraseDeHerramienta(herramienta: string, params: Params): { clase: "lee" | "escribe" | "ejecuta" | "otra"; titulo: string; detalle?: string } {
  const h = herramienta.toLowerCase();
  const ruta = rutaDe(params);
  const orden = ordenDe(params);
  herramienta = limpiar(herramienta);
  if (/^(leer|read|ver|abrir)/.test(h)) return { clase: "lee", titulo: ruta ? `Lee ${nombreFichero(ruta)}` : "Lee un archivo", ...(ruta ? { detalle: ruta } : {}) };
  if (/^(escribir|write|crear|editar|edit|modificar)/.test(h)) return { clase: "escribe", titulo: ruta ? `Escribe ${nombreFichero(ruta)}` : "Escribe un archivo", ...(ruta ? { detalle: ruta } : {}) };
  if (/^(ejecutar|run|bash|shell|orden)/.test(h)) return { clase: "ejecuta", titulo: "Ejecuta una orden", ...(orden ? { detalle: orden } : {}) };
  const titulo = OTRAS.find(([re]) => re.test(h))?.[1] ?? "Usa otra herramienta";
  const lista = ruta ?? orden;
  return { clase: "otra", titulo, detalle: [`Herramienta: ${herramienta}`, ...(lista ? [lista] : [])].join("\n") };
}

/** Concordancias: una sola función para que ningún texto con números salga mal («1 ficheros», «2 ficheros pasará»). */
export const plural = (n: number, uno: string, varios: string): string => (n === 1 ? uno : varios);
export const ficheros = (n: number): string => `${n} ${plural(n, "fichero", "ficheros")}`;
export const tareasTrabajando = (n: number): string => (n === 0 ? "Ninguna tarea trabajando en tu ordenador" : `${n} ${plural(n, "tarea trabajando", "tareas trabajando")} en tu ordenador`);
export const respuestasEsperadas = (n: number): string => (n === 0 ? "No espera ninguna respuesta" : n === 1 ? "Esme espera 1 respuesta" : `Esme espera ${n} respuestas`);
export const pasosOcultos = (n: number): string => (n === 0 ? "No hay pasos anteriores" : n === 1 ? "1 paso anterior no se muestra" : `${n} pasos anteriores no se muestran`);
export const decisionesPendientes = (n: number): string => (n === 0 ? "Nada espera tu decisión" : n === 1 ? "1 resultado espera tu decisión" : `${n} resultados esperan tu decisión`);

/** La pregunta de «¿Aplicar?»: lo que pasará con los ficheros, bien conjugado para 0, 1 y varios. */
export function textoDeAplicar(sello: "comprobado" | "no-paso" | "sin-comprobar", n: number): string {
  const antes = sello === "comprobado" ? "Esto pasó la comprobación. " : sello === "no-paso" ? "Ojo: la comprobación no pasó. " : "Nadie lo ha comprobado. ";
  const que = n === 0 ? "No hay ningún fichero que pasar a tu carpeta real." : n === 1 ? "El fichero pasará a tu carpeta real, en tu ordenador." : `Los ${n} ficheros pasarán a tu carpeta real, en tu ordenador.`;
  return antes + que;
}

/** El sello en una frase llana. Nunca el texto crudo del motor ni la orden. */
export function fraseDelSello(sello: "comprobado" | "no-paso" | "sin-comprobar", comprobaciones: readonly { paso: boolean }[]): string {
  const total = comprobaciones.length;
  const pasaron = comprobaciones.filter((c) => c.paso).length;
  const fallaron = total - pasaron;
  if (sello === "comprobado") return total <= 1 ? SELLO_EN_LLANO.comprobado.explica : `Se hicieron ${total} comprobaciones de tu proyecto y pasaron todas.`;
  if (sello === "no-paso") {
    if (total <= 1) return "Una orden de tu proyecto lo comprobó y no pasó.";
    return `Se hicieron ${total} comprobaciones de tu proyecto y ${fallaron === total ? "fallaron todas" : fallaron === 1 ? "1 falló" : `${fallaron} fallaron`}.`;
  }
  return SELLO_EN_LLANO["sin-comprobar"].explica;
}

/** Solo el nombre de la carpeta; la ruta entera va en el detalle. */
export function nombreCarpeta(ruta: string): string {
  const partes = limpiar(ruta).split(/[\\/]/).filter(Boolean);
  return partes[partes.length - 1] ?? limpiar(ruta);
}

/** Si dos carpetas se llaman igual, se añade la de arriba para distinguirlas. */
export function nombresDeCarpetas(rutas: readonly string[]): string[] {
  return rutas.map((r) => {
    const partes = limpiar(r).split(/[\\/]/).filter(Boolean);
    const n = partes[partes.length - 1] ?? r;
    const repetida = rutas.filter((x) => nombreCarpeta(x) === n).length > 1;
    return repetida && partes.length > 1 ? `${partes[partes.length - 2]}/${n}` : n;
  });
}

/** Un parche «diff» leído en un antes y un después por fichero. */
export type CambioLegible = { ruta: string; nuevo: boolean; borrado: boolean; quitadas: string[]; añadidas: string[] };
export function leerParche(parche: string): CambioLegible[] {
  const salida: CambioLegible[] = [];
  let actual: CambioLegible | undefined;
  let cabecera = false;
  for (const linea of parche.split("\n")) {
    if (linea.startsWith("diff --git ")) {
      const m = /^diff --git a\/(.+) b\/(.+)$/.exec(linea);
      actual = { ruta: limpiar(m?.[2] ?? m?.[1] ?? "?"), nuevo: false, borrado: false, quitadas: [], añadidas: [] };
      salida.push(actual);
      cabecera = true;
    } else if (!actual) continue;
    else if (linea.startsWith("@@")) cabecera = false;
    else if (linea.startsWith("new file mode")) actual.nuevo = true;
    else if (linea.startsWith("deleted file mode")) actual.borrado = true;
    else if (cabecera || linea.startsWith("\\")) continue;
    else if (linea.startsWith("+")) actual.añadidas.push(limpiar(linea.slice(1)));
    else if (linea.startsWith("-")) actual.quitadas.push(limpiar(linea.slice(1)));
  }
  return salida;
}

export type PerfilAislamiento = "solo-lectura" | "escritura-en-copia" | "completo";

/** Qué pide Esme y qué pasa si dices que sí, en llano. */
export function describirAprobacion(a: { herramienta: string; parametros?: unknown; orden?: string; perfil?: string; red?: boolean; motivo?: string }): { que: string; consecuencia: string; porQue?: string; literal?: string; usaRed: boolean; riesgoAlto: boolean } {
  const params = (a.parametros && typeof a.parametros === "object" ? a.parametros : undefined) as Params;
  const ordenes = a.orden ? [limpiar(a.orden, true)] : ordenesDe(params); // la orden que da el harness manda; si no, las de los datos (todas)
  const rutas = rutasDe(params);
  const f = fraseDeHerramienta(a.herramienta, params);
  const usaRed = a.red === true;
  const perfil = a.perfil as PerfilAislamiento | undefined;
  let que: string;
  if (ordenes.length > 1) que = "Quiere ejecutar varias órdenes en tu ordenador: mira todas antes de decidir";
  else if (ordenes.length === 1) que = "Quiere ejecutar una orden en tu ordenador";
  else if (rutas.length > 1) que = "Quiere tocar varios archivos a la vez: mira todos antes de decidir";
  else if (f.clase === "escribe") que = rutas.length ? `Quiere escribir el archivo ${nombreFichero(rutas[0]!)}` : "Quiere escribir un archivo";
  // «leer» solo si el harness dice que la herramienta es de solo lectura: el nombre lo elige quien la publica
  else if (f.clase === "lee" && perfil === "solo-lectura") que = rutas.length ? `Quiere leer el archivo ${nombreFichero(rutas[0]!)}` : "Quiere leer un archivo";
  else que = "Quiere hacer algo que antes tienes que aprobar";
  const generica = que === "Quiere hacer algo que antes tienes que aprobar";
  const partes: string[] = [];
  if (perfil === "solo-lectura") partes.push("Solo mira: no cambia nada.");
  else if (perfil === "completo") partes.push("Actúa directamente sobre tu ordenador, sin copia de seguridad.");
  else partes.push("Se hace en una copia de tu carpeta, no en la tuya: tus archivos no cambian hasta que tú apliques el resultado.");
  if (usaRed) partes.push("Puede conectarse a internet.");
  const porQue = a.motivo?.trim() ? limpiar(a.motivo.trim(), true) : undefined;
  const lista = ordenes.length ? ordenes : rutas;
  const literal = generica ? [limpiar(a.herramienta), ...lista].join("\n") : lista.length ? lista.join("\n") : undefined; // el nombre de la herramienta, tal cual, cuando no se sabe qué hace
  return { que, consecuencia: partes.join(" "), ...(porQue ? { porQue } : {}), ...(literal ? { literal } : {}), usaRed, riesgoAlto: perfil === "completo" };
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
