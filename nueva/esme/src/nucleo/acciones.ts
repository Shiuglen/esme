// Lo que la persona hace: cada acción es UNA llamada del protocolo (o unas pocas) y el estado se actualiza con los eventos que vuelven.
import { ErrorHarness } from "./cliente";
import { avisar, cambiar, cliente, estado, guardarGrupos, guardarMeta, hayCopia, sesionDe, type Grupo } from "./estado";
import type { RespuestaAprobacion } from "./tipos";
import { guardar, leer } from "./ajustes";
import { nombreModelo, otraIA } from "./proveedores";

const msg = (e: unknown) => (e instanceof ErrorHarness ? e.message : e instanceof Error ? e.message : String(e));
const intentar = async <T>(f: () => Promise<T>, quePaso: string): Promise<T | undefined> => {
  try { return await f(); } catch (e) { avisar(`${quePaso}: ${msg(e)}`, "error"); return undefined; }
};

export async function carpetaVacia(): Promise<string> {
  const r = await fetch("/api/carpeta-vacia", { method: "POST" });
  return ((await r.json()) as { carpeta: string }).carpeta;
}

/** Lanza el encargo: uno por cada IA elegida (con varias, «A varias»: la misma tarea, la misma carpeta y otro modelo). */
export async function pedir(o: { tarea: string; carpeta?: string; modelos: string[] }): Promise<void> {
  const tarea = o.tarea.trim();
  if (!tarea || o.modelos.length === 0) return;
  const carpeta = o.carpeta?.trim() || (await carpetaVacia());
  const modo = leer<string>("modo", "auto-en-aislamiento");
  const creadas = await Promise.all(o.modelos.map((modelo) => intentar(() => cliente().llamar("sesion.crear", { carpeta, tarea, modelo, verificar: true, modo }), `No se pudo empezar con ${nombreModelo(modelo)}`)));
  const ids = creadas.flatMap((r, i) => (r ? [{ id: r.sesion as string, modelo: o.modelos[i]! }] : []));
  if (ids.length === 0) return;
  cambiar((e) => {
    for (const { id, modelo } of ids) { e.meta[id] = { carpeta }; const s = sesionDe(id); s.tarea = tarea; s.modelo = modelo; }
    if (ids.length > 1) {
      const g: Grupo = { id: `g-${Date.now()}`, tarea, carpeta, sesiones: ids.map((x) => x.id), creado: Date.now() };
      e.grupos = [g, ...e.grupos].slice(0, 30);
      e.foco = { tipo: "grupo", id: g.id };
      e.pantalla = "pedir";
    } else { e.foco = null; e.trabajo = ids[0]!.id; e.pantalla = "trabajo"; } // un encargo: directo a su vista de trabajo
    e.carpeta = carpeta;
  });
  guardarMeta(); guardarGrupos(); guardar("carpeta", carpeta);
}

export const aplicar = async (id: string) => { const r = await intentar(() => cliente().llamar("copia.aplicar", { sesion: id }), "No se pudo quedar con el cambio"); if (r) avisar(`Quedó en tu carpeta: ${r.aplicados.length} ${r.aplicados.length === 1 ? "fichero" : "ficheros"}.`); return r; };
export const descartar = async (id: string) => { const r = await intentar(() => cliente().llamar("copia.descartar", { sesion: id }), "No se pudo deshacer"); if (r) avisar("Deshecho. Tu carpeta nunca se tocó."); return r; };
export const responder = (sesion: string, id: string, respuesta: RespuestaAprobacion) => intentar(() => cliente().llamar("aprobacion.responder", { sesion, id, respuesta }), "No se pudo contestar");
export const cancelar = (sesion: string) => intentar(() => cliente().llamar("sesion.cancelar", { sesion }), "No se pudo parar");
export const seguir = (sesion: string, texto = "Sigue donde lo dejaste.") => intentar(() => cliente().llamar("sesion.seguir", { sesion, texto }), "No se pudo seguir");
export const dirigir = (sesion: string, texto: string) => intentar(() => cliente().llamar("sesion.dirigir", { sesion, texto }), "No se pudo decírselo");
export const quitarDeCola = (sesion: string, id?: string) => intentar(() => cliente().llamar("sesion.cola.quitar", { sesion, ...(id ? { id } : {}) }), "No se pudo quitar");
export const volverA = (sesion: string, punto: string) => intentar(() => cliente().llamar("sesion.volver", { sesion, punto }), "No se pudo volver a ese momento");
export const bifurcar = async (sesion: string, punto?: string) => {
  const r = await intentar(() => cliente().llamar("sesion.bifurcar", { sesion, ...(punto ? { punto } : {}) }), "No se pudo probar otro camino");
  if (r) { cambiar((e) => { e.meta[r.sesion] = { carpeta: e.meta[sesion]?.carpeta ?? "" }; e.foco = null; e.trabajo = r.sesion; e.pantalla = "trabajo"; }); guardarMeta(); }
  return r;
};
export const verificar = (sesion: string) => intentar(() => cliente().llamar("verificar.ejecutar", { sesion }), "No se pudo volver a comprobar");
export async function pensarMas(sesion: string) {
  const r = await intentar(() => cliente().llamar("sesion.configurar", { sesion, razonamiento: "high" }), "Este modelo no puede pensar más");
  if (r) avisar("Pensará más en el siguiente turno.");
}
export const resumir = (sesion: string) => intentar(() => cliente().llamar("sesion.compactar", { sesion }), "No se pudo resumir");

/** «Que lo intente otra»: la misma tarea en la misma carpeta con otra IA, y los dos resultados lado a lado. */
export async function queLoIntenteOtra(sesion: string): Promise<void> {
  const e = estado();
  const s = sesionDe(sesion);
  const otra = otraIA(e.modelos, s.modelo);
  if (!otra) { avisar("No hay otra IA lista para probar.", "error"); return; }
  const carpeta = e.meta[sesion]?.carpeta;
  if (!carpeta) { avisar("No recuerdo la carpeta de este encargo.", "error"); return; }
  const r = await intentar(() => cliente().llamar("sesion.crear", { carpeta, tarea: s.tarea, modelo: otra, verificar: true }), `No se pudo empezar con ${nombreModelo(otra)}`);
  if (!r) return;
  cambiar((x) => {
    x.meta[r.sesion] = { carpeta }; const n = sesionDe(r.sesion); n.tarea = s.tarea; n.modelo = otra;
    // Si la primera no llegó a hacer nada (falló), no hay nada que comparar: se abre la nueva. Si hizo algo, las dos lado a lado.
    if (s.estado === "error") { x.foco = null; x.trabajo = r.sesion; x.pantalla = "trabajo"; return; }
    const g: Grupo = { id: `g-${Date.now()}`, tarea: s.tarea, carpeta, sesiones: [sesion, r.sesion], creado: Date.now() };
    x.grupos = [g, ...x.grupos].slice(0, 30); x.foco = { tipo: "grupo", id: g.id }; x.pantalla = "pedir";
  });
  guardarMeta(); guardarGrupos();
}

/** Decirles lo mismo a todas las IAs de una comparación: a la que trabaja, se le dice sin esperar a que acabe; a la que ya acabó,
 *  es su siguiente petición sobre la misma tarea. Las que ya se aplicaron o deshicieron no reciben nada. */
export async function decirATodas(grupo: Grupo, texto: string): Promise<number> {
  let n = 0;
  for (const id of grupo.sesiones) {
    const s = sesionDe(id);
    if (s.estado === "en-marcha" || s.estado === "creando") { if (await dirigir(id, texto)) n++; }
    else if (hayCopia(s)) { if (await seguir(id, texto)) n++; }
  }
  if (n === 0) avisar("Ninguna puede recibirlo ya: sus copias están cerradas.", "error");
  return n;
}

/** «Quedarme esta»: esa copia va a tu carpeta y las demás se descartan. */
export async function quedarmeConEsta(grupo: Grupo, elegida: string): Promise<void> {
  const ok = await aplicar(elegida);
  if (!ok) return;
  for (const id of grupo.sesiones) if (id !== elegida && hayCopia(sesionDe(id))) await descartar(id);
}

export async function crecerPedir(sesion: string): Promise<void> {
  const s = sesionDe(sesion);
  const carpeta = estado().meta[sesion]?.carpeta;
  if (!carpeta) { avisar("No recuerdo la carpeta de este encargo.", "error"); return; }
  cambiar((e) => { e.crecerPara = sesion; });
  await intentar(() => cliente().llamar("crecer.pedir", { carpeta, peticion: s.tarea, licencia: "MIT" }), "No se pudo empezar a aprender");
}
