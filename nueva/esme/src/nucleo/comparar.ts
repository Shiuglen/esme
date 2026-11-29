// Comparar lo que hicieron varias IAs con la misma tarea, con hechos: qué archivos cambió cada una, dónde coinciden línea a línea y
// dónde no, y cuál pasó la comprobación de Esme. Nada de esto lo opina un modelo: sale de los cambios reales y de los recibos.
import type { Planes, Sesion } from "./estado";
import { enMarcha } from "./estado";

export type CambioDeArchivo = { ruta: string; mas: number; menos: number; /** Las líneas añadidas y quitadas, sin números de línea: dos cambios con la misma huella son el mismo cambio. */ huella: string };

/** Lee un parche (el de `copia.diferencia`) y lo parte por archivo. */
export function cambiosDe(parche: string): CambioDeArchivo[] {
  const fuera: CambioDeArchivo[] = [];
  for (const trozo of parche.split(/^diff --git /m).slice(1)) {
    const cabecera = /^a\/(.+?) b\/(.+)$/m.exec(trozo.split("\n", 1)[0] ?? "");
    const lineas = trozo.split("\n").filter((l) => (l.startsWith("+") && !l.startsWith("+++")) || (l.startsWith("-") && !l.startsWith("---")));
    fuera.push({ ruta: cabecera?.[2] ?? "?", mas: lineas.filter((l) => l[0] === "+").length, menos: lineas.filter((l) => l[0] === "-").length, huella: lineas.map((l) => l[0] + l.slice(1).trimEnd()).join("\n") });
  }
  return fuera;
}

export type Participante = { id: string; nombre: string; veredicto?: "comprobado" | "no-paso" | "sin-comprobar" | undefined; conAviso?: boolean; ms?: number | undefined; /** Veces que Esme tuvo que devolverle el fallo antes de que pasara (0 = a la primera). */ arreglos?: number | undefined; cambios: CambioDeArchivo[] | null; termino: boolean; fallo?: string | undefined };
export type ArchivoComparado = { ruta: string; quienes: string[]; igual: boolean; todas: boolean };

/** Por archivo: quién lo tocó y si todas las que lo tocaron hicieron exactamente lo mismo. Primero, donde difieren. */
export function archivosComparados(ps: readonly Participante[]): ArchivoComparado[] {
  const con = ps.filter((p) => p.cambios);
  const rutas = [...new Set(con.flatMap((p) => p.cambios!.map((c) => c.ruta)))];
  return rutas.map((ruta) => {
    const los = con.flatMap((p) => { const c = p.cambios!.find((x) => x.ruta === ruta); return c ? [{ id: p.id, huella: c.huella }] : []; });
    const todas = los.length === con.length;
    return { ruta, quienes: los.map((x) => x.id), todas, igual: todas && los.every((x) => x.huella === los[0]!.huella) };
  }).sort((a, b) => Number(a.igual) - Number(b.igual) || a.ruta.localeCompare(b.ruta));
}

const lineas = (p: Participante) => (p.cambios ?? []).reduce((n, c) => n + c.mas + c.menos, 0);
const lista = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`);

/** La sugerencia de Esme: una REGLA a la vista, no una opinión. Entre las que pasaron la comprobación (sin avisos), el cambio más
 *  corto; a igualdad, la que pasó a la primera y, después, la más rápida. Si ninguna pasó, no se sugiere ninguna. */
export function sugerencia(ps: readonly Participante[]): { id: string; motivo: string } | { id: null; motivo: string } {
  if (ps.some((p) => !p.termino)) return { id: null, motivo: "" };
  const buenas = ps.filter((p) => p.veredicto === "comprobado" && !p.conAviso && p.cambios && lineas(p) > 0);
  if (buenas.length === 0) return { id: null, motivo: ps.some((p) => p.veredicto === "comprobado") ? "Las que pasaron tienen avisos o no cambiaron nada: míralas antes de aplicar." : "Ninguna pasó la comprobación: no conviene aplicar ninguna tal cual." };
  const orden = [...buenas].sort((a, b) => lineas(a) - lineas(b) || (a.arreglos ?? 0) - (b.arreglos ?? 0) || (a.ms ?? Infinity) - (b.ms ?? Infinity));
  const g = orden[0]!;
  if (buenas.length === 1) return { id: g.id, motivo: ps.length > 1 ? `${g.nombre} es la única que pasó la comprobación.` : `${g.nombre} pasó la comprobación.` };
  const otra = orden[1]!;
  const iguales = orden.every((p) => p.cambios!.map((c) => `${c.ruta}\n${c.huella}`).sort().join("\n") === g.cambios!.map((c) => `${c.ruta}\n${c.huella}`).sort().join("\n"));
  if (iguales) return { id: g.id, motivo: `Hicieron exactamente el mismo cambio: da igual cuál apliques.` };
  return { id: g.id, motivo: lineas(g) < lineas(otra) ? `${g.nombre} pasó la comprobación con el cambio más corto (${lineas(g)} líneas frente a ${lineas(otra)}).` : (g.arreglos ?? 0) < (otra.arreglos ?? 0) ? `${g.nombre} pasó la comprobación a la primera; ${otra.nombre} necesitó que Esme le devolviera el fallo. El tamaño del cambio es el mismo.` : `${g.nombre} pasó la comprobación y fue la más rápida; el tamaño del cambio es el mismo.` };
}

/** Lo que se sabe, en dos o tres frases: quién pasó, y dónde coinciden y dónde no. */
export function frases(ps: readonly Participante[]): string[] {
  const n = ps.length;
  const faltan = ps.filter((p) => !p.termino);
  if (faltan.length > 0) return [faltan.length === n ? `Las ${n} están trabajando.` : `${lista(ps.filter((p) => p.termino).map((p) => p.nombre))} ya terminó; falta ${lista(faltan.map((p) => p.nombre))}.`];
  const f: string[] = [];
  const pasaron = ps.filter((p) => p.veredicto === "comprobado");
  const fallaron = ps.filter((p) => p.fallo !== undefined);
  if (pasaron.length === n) f.push(n === 2 ? "Las dos pasaron la comprobación." : `Las ${n} pasaron la comprobación.`);
  else if (pasaron.length === 0) f.push(fallaron.length === n ? "Ninguna terminó." : "Ninguna pasó la comprobación.");
  else f.push(`${pasaron.length === 1 ? "Pasó" : "Pasaron"} la comprobación ${lista(pasaron.map((p) => p.nombre))}; ${lista(ps.filter((p) => p.veredicto !== "comprobado").map((p) => p.nombre))} no.`);
  const arch = archivosComparados(ps);
  const con = ps.filter((p) => p.cambios && p.cambios.length > 0);
  if (con.length >= 2 && arch.length > 0) {
    const distintos = arch.filter((a) => !a.igual);
    if (distintos.length === 0) f.push(`Hicieron exactamente el mismo cambio en ${arch.length === 1 ? "el mismo archivo" : `los mismos ${arch.length} archivos`}.`);
    else {
      const iguales = arch.filter((a) => a.igual);
      f.push(`${iguales.length > 0 ? `Coinciden en ${lista(iguales.map((a) => a.ruta))} y difieren` : "Difieren"} en ${lista(distintos.map((a) => a.ruta))}.`);
    }
  }
  return f;
}

export type EstadoIA = { texto: string; tono: "vivo" | "necesita" | "bien" | "mal" | "quieto" };
const HACIENDO: Readonly<Record<string, string>> = { leer: "Leyendo", escribir: "Escribiendo", editar: "Cambiando", ejecutar: "Ejecutando", buscar: "Buscando" };

/** Qué está pasando con una IA ahora mismo, en una frase corta. */
export function estadoDeIA(s: Sesion): EstadoIA {
  if (s.aprobaciones.length > 0) return { texto: "Te necesita: espera tu permiso", tono: "necesita" };
  if (s.estado === "creando") return { texto: "Preparando su copia", tono: "vivo" };
  if (enMarcha(s)) {
    const u = s.hilo.at(-1);
    if (u?.t === "reintento") return { texto: `Esperando: la IA está saturada (${u.intento} de ${u.maximo})`, tono: "vivo" };
    if (u?.t === "arreglo") return { texto: `Arreglándolo sola (intento ${u.intento} de ${u.de})`, tono: "vivo" };
    if (u?.t === "accion" && u.ok === undefined) {
      const p = (u.parametros ?? {}) as Record<string, unknown>;
      const que = typeof p.path === "string" ? p.path : typeof p.command === "string" ? p.command : "";
      return { texto: `${HACIENDO[u.nombre] ?? "Usando"} ${que}`.trim().slice(0, 60), tono: "vivo" };
    }
    return { texto: s.arreglo && !s.arreglo.fin ? `Arreglándolo sola (intento ${s.arreglo.intento} de ${s.arreglo.de})` : "Pensando", tono: "vivo" };
  }
  if (s.estado === "error") return { texto: "No terminó", tono: "mal" };
  if (s.estado === "cancelada") return { texto: "La paraste", tono: "quieto" };
  if (s.estado === "cortada") return { texto: "Se quedó a medias", tono: "quieto" };
  if (s.estado === "aplicada") return { texto: "Aplicada a tu carpeta", tono: "bien" };
  if (s.estado === "descartada") return { texto: "Deshecha", tono: "quieto" };
  const fin = s.arreglo?.fin;
  if (fin?.resultado === "comprobado") return { texto: `Comprobado al intento ${fin.intentos + 1}`, tono: "bien" };
  if (fin?.resultado === "atascado") return { texto: "No pasó, y se atascó", tono: "mal" };
  const v = s.verificacion?.veredicto;
  if (v === "comprobado") return { texto: (s.verificacion?.avisos.length ?? 0) > 0 ? "Pasó, con avisos" : "Comprobado", tono: "bien" };
  if (v === "no-paso") return { texto: "No pasó la comprobación", tono: "mal" };
  return { texto: "Terminó, sin comprobar", tono: "quieto" };
}

const VENTANA: Readonly<Record<string, string>> = { five_hour: "la ventana de 5 horas", seven_day: "la semana", seven_day_opus: "la semana de Opus", seven_day_sonnet: "la semana de Sonnet" };
/** Lo que queda del plan de la persona con el proveedor de ese modelo, si su programa lo dijo. */
export function planDe(planes: Planes, idModelo: string, ahora = Date.now()): string | undefined {
  const prov = idModelo.startsWith("claude-code/") ? "claude" : undefined;
  if (!prov) return undefined;
  const v = Object.values(planes[prov] ?? {}).sort((a, b) => (b.usado ?? -1) - (a.usado ?? -1))[0];
  if (!v) return undefined;
  const cuando = v.renueva && v.renueva > ahora ? `; se renueva a las ${new Date(v.renueva).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}` : "";
  if (v.estado === "cortado") return `Tu plan de Claude llegó a su límite${cuando}`;
  if (v.usado === undefined) return v.estado === "aviso" ? `Tu plan de Claude está cerca del límite${cuando}` : cuando ? `Tu plan de Claude va dentro del límite${cuando}` : undefined;
  return `Tu plan de Claude: ${Math.round(v.usado * 100)} % de ${VENTANA[v.ventana] ?? "la ventana"} gastado${cuando}`;
}
