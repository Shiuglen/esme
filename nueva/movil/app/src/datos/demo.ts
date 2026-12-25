// Un «ordenador de muestra» para ver la app en el navegador, sin iPhone ni ordenador al lado. Reproduce tareas REALES del modelo
// falso del harness (grabadas con `ESME_GRABAR=1 npm run e2e -- grabar`): los eventos son los de verdad, solo se desplazan en el
// tiempo para que parezcan de hace unos minutos. No es un modo de la app de iPhone: solo se usa con `?demo` en la versión web.
import type { CambioArchivo, EventoMovil, ResumenTarea } from "./cliente";
import type { ClienteLike } from "../logica/mando";
import muestra from "./muestra.json";

type Grabada = {
  id: string; etiqueta: string; haceMs: number; resumen: ResumenTarea; eventos: EventoMovil[];
  diferencia?: { archivos: CambioArchivo[]; parche: string; truncado: boolean }; avisos?: string[];
};
// Las tareas grabadas del modelo falso salen todas iguales («escribí NOTA-ESME.md»). Para que la muestra sea creíble y variada se cambian el
// nombre del fichero y las frases finales; los eventos, sus tipos y su orden siguen siendo los reales.
const RETOQUES: Record<string, { fichero?: string; contenido: string; final: string }> = {
  comprobada: { contenido: "Hoy: se arregló el menú móvil y se actualizó el pie de página.", final: "Anoté en NOTA-ESME.md lo que se hizo hoy en la web." },
  "no-paso": { fichero: "PEDIDOS.md", contenido: "Pedidos de hoy: 3 por enviar, 1 pendiente de pago.", final: "Dejé los pedidos de hoy en PEDIDOS.md." },
  "sin-comprobar": { fichero: "PENDIENTES.md", contenido: "Pendientes de la semana: llamar al proveedor y revisar el presupuesto.", final: "Escribí los pendientes de la semana en PENDIENTES.md." },
};
function retocar(g: Grabada): Grabada {
  const r = RETOQUES[g.etiqueta];
  if (!r) return g;
  let t = JSON.stringify(g);
  t = t.split(`Tarea: ${g.resumen.primera}`).join(r.contenido);
  t = t.split("Listo (modelo falso): escribí NOTA-ESME.md.").join(r.final);
  if (r.fichero) t = t.split("NOTA-ESME.md").join(r.fichero);
  return JSON.parse(t) as Grabada;
}
const grabadas = (muestra as unknown as { tareas: Grabada[] }).tareas.map(retocar);

function desplazar(g: Grabada, ahora: number): { eventos: EventoMovil[]; fin: number } {
  const ultimo = Math.max(...g.eventos.map((e) => Number((e.evento as { en?: number }).en ?? 0)));
  const d = ahora - g.haceMs - ultimo;
  const eventos = g.eventos.map((e) => {
    const ev = { ...(e.evento as Record<string, unknown>) } as Record<string, unknown> & { tipo: string };
    for (const k of ["en", "vence"]) if (typeof ev[k] === "number") ev[k] = (ev[k] as number) + d;
    return { ...e, evento: ev } as EventoMovil;
  });
  return { eventos, fin: ahora - g.haceMs };
}

export function clienteDeMuestra(): ClienteLike {
  const ahora = Date.now();
  const tareas = new Map(grabadas.map((g) => [g.id, { g, ...desplazar(g, ahora) }]));
  const oyentes = new Set<(e: EventoMovil) => void>();
  const emitir = (e: EventoMovil) => { for (const f of [...oyentes]) f(e); };
  const cerradas = new Map<string, "aplicada" | "descartada">();
  const siguiente = new Map<string, number>(grabadas.map((g) => [g.id, g.eventos.length]));
  const evento = (sesion: string, ev: Record<string, unknown>): EventoMovil => {
    const seq = (siguiente.get(sesion) ?? 0) + 1;
    siguiente.set(sesion, seq);
    return { sesion, seq, evento: { ...ev, sesion, en: Date.now() } as unknown as EventoMovil["evento"] };
  };

  return {
    estado: "conectado",
    async lista() {
      return { sesiones: [...tareas.values()].map(({ g, fin }) => ({ ...g.resumen, en: fin, estado: cerradas.get(g.id) ?? g.resumen.estado, copiaPendiente: !cerradas.has(g.id) && g.resumen.estado !== "en-marcha" && g.resumen.copiaPendiente })) };
    },
    async suscribir(sesion, desde = 0) {
      const t = tareas.get(sesion);
      if (!t) return { reenviados: 0, cabeza: {} };
      const pendientes = t.eventos.filter((e) => e.seq > desde);
      setTimeout(() => { for (const e of pendientes) emitir(e); }, 0);
      return { reenviados: pendientes.length, cabeza: { [sesion]: t.eventos.length } };
    },
    alEvento(f) { oyentes.add(f); return () => { oyentes.delete(f); }; },
    async responderAprobacion(sesion, id, respuesta) {
      setTimeout(() => {
        emitir(evento(sesion, { tipo: "aprobacion-respondida", id, idLlamada: "f1", respuesta, origen: "persona" }));
        if (respuesta === "denegar") emitir(evento(sesion, { tipo: "herramienta.resultado", idLlamada: "f1", ok: false, salida: "La persona no lo permitió." }));
      }, 120);
      return { ok: true };
    },
    async crearSesion(p) {
      const id = `nueva${Math.random().toString(16).slice(2, 8)}`;
      tareas.set(id, { g: { id, etiqueta: "nueva", haceMs: 0, resumen: { id, en: Date.now(), entradas: 0, primera: p.tarea, estado: "creando", copiaPendiente: false, seq: 0, origen: p.carpeta }, eventos: [] }, eventos: [], fin: Date.now() });
      siguiente.set(id, 0);
      setTimeout(() => {
        emitir(evento(id, { tipo: "tarea.estado", estado: "en-marcha" }));
        emitir(evento(id, { tipo: "turno.inicio", tarea: p.tarea, modelo: "falso" }));
        emitir(evento(id, { tipo: "herramienta.llamada", idLlamada: "n1", herramienta: "leer", parametros: { ruta: "LEEME.md" } }));
      }, 200);
      return { sesion: id, copia: {} as never };
    },
    async diferencia(sesion) { return tareas.get(sesion)?.g.diferencia ?? { archivos: [], parche: "", truncado: false }; },
    async avisos(sesion) { return { avisos: tareas.get(sesion)?.g.avisos ?? [] }; },
    async aplicar(sesion) { cerradas.set(sesion, "aplicada"); return { aplicados: tareas.get(sesion)?.g.diferencia?.archivos ?? [] }; },
    async descartar(sesion) { cerradas.set(sesion, "descartada"); return { ok: true }; },
    async cerrar() { oyentes.clear(); },
  };
}
