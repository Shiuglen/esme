// Vuelve los eventos del motor en lo que enseña la app. Función pura: mismo evento dos veces (o fuera de orden) no cambia nada.
import type { EventoMovil, ResumenTarea } from "../datos/cliente";
import { describirAprobacion, fraseDeHerramienta, limpiar } from "./palabras";
import type { Aprobacion, ClasePaso, Comprobacion, EstadoPaso, EstadoTarea, Paso, ReciboVista, Tarea, Veredicto } from "./tipos";

const ESTADOS: readonly EstadoTarea[] = ["creando", "en-marcha", "terminada", "cancelada", "cortada", "error", "aplicada", "descartada", "cerrada"];
const comoEstado = (s: unknown): EstadoTarea => (ESTADOS.includes(s as EstadoTarea) ? (s as EstadoTarea) : "en-marcha");
const MAX_DETALLE = 600;
const recortar = (s: string, n = MAX_DETALLE) => (s.length > n ? `${s.slice(0, n)}…` : s);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/** Una tarea a partir de su fila de la lista (sin pasos todavía). */
export function desdeResumen(r: ResumenTarea): Tarea {
  return {
    id: r.id, titulo: r.primera?.trim() || "Tarea sin título", ...(r.origen ? { carpeta: r.origen } : {}),
    estado: comoEstado(r.estado), pasos: [], pendientes: [], copiaPendiente: r.copiaPendiente, ultimoSeq: 0, en: r.en, completa: false,
  };
}

export function tareaVacia(id: string, en = Date.now()): Tarea {
  return { id, titulo: "Tarea nueva", estado: "creando", pasos: [], pendientes: [], copiaPendiente: false, ultimoSeq: 0, en, completa: true };
}

/** Cuando ya hay eventos, la fila de la lista solo corrige lo que los eventos no dicen. */
export function conResumen(t: Tarea, r: ResumenTarea): Tarea {
  return {
    ...t,
    titulo: t.titulo === "Tarea nueva" || t.titulo === "Tarea sin título" ? (r.primera?.trim() || t.titulo) : t.titulo,
    ...(r.origen ? { carpeta: r.origen } : {}),
    copiaPendiente: r.copiaPendiente,
    ...(t.ultimoSeq === 0 ? { estado: comoEstado(r.estado) } : {}),
  };
}

const poner = (pasos: readonly Paso[], id: string, f: (p: Paso) => Paso): readonly Paso[] => pasos.map((p) => (p.id === id ? f(p) : p));
const añadir = (pasos: readonly Paso[], p: Paso): readonly Paso[] => (pasos.some((x) => x.id === p.id) ? pasos : [...pasos, p]);

export function plegar(t: Tarea, m: EventoMovil): Tarea {
  if (m.seq <= t.ultimoSeq) return t; // ya visto (reconexión)
  const e = m.evento as Record<string, unknown> & { tipo: string };
  const en = num(e.en) ?? Date.now();
  let r: Tarea = { ...t, ultimoSeq: m.seq, en: Math.max(t.en, en), completa: true };
  const paso = (id: string, clase: ClasePaso, titulo: string, estado: EstadoPaso, detalle?: string): Paso => ({ id, clase, titulo, estado, en, ...(detalle ? { detalle } : {}) });

  switch (e.tipo) {
    case "turno.inicio": {
      const tarea = str(e.tarea);
      if (tarea && (r.titulo === "Tarea nueva" || r.titulo === "Tarea sin título")) r = { ...r, titulo: tarea };
      return { ...r, estado: "en-marcha", pasos: añadir(r.pasos, paso(`turno-${m.seq}`, "empieza", "Empieza la tarea", "hecho", tarea)) };
    }
    case "herramienta.llamada": {
      const id = str(e.idLlamada) ?? `llamada-${m.seq}`;
      const f = fraseDeHerramienta(str(e.herramienta) ?? "herramienta", e.parametros as Record<string, unknown> | undefined);
      return { ...r, pasos: añadir(r.pasos, paso(id, f.clase, f.titulo, "en-curso", f.detalle)) };
    }
    case "herramienta.resultado": {
      const id = str(e.idLlamada);
      if (!id) return r;
      const ok = e.ok === true;
      const salida = str(e.salida);
      return { ...r, pasos: poner(r.pasos, id, (p) => ({ ...p, estado: ok ? "hecho" : "fallo", ...(salida?.trim() ? { salida: recortar(limpiar(salida, true)) } : {}) })) };
    }
    case "aprobacion-pedida": {
      const id = str(e.id);
      if (!id || r.pendientes.some((a) => a.id === id)) return r;
      const d = describirAprobacion({
        herramienta: str(e.herramienta) ?? "", parametros: e.parametros, ...(str(e.orden) ? { orden: str(e.orden) as string } : {}),
        ...(str(e.perfil) ? { perfil: str(e.perfil) as string } : {}), red: e.red === true, ...(str(e.motivo) ? { motivo: str(e.motivo) as string } : {}),
      });
      const idLlamada = str(e.idLlamada) ?? "";
      const a: Aprobacion = { id, sesion: r.id, idLlamada, ...d, vence: num(e.vence) ?? en + 60_000, en };
      return { ...r, pendientes: [...r.pendientes, a], pasos: poner(r.pasos, idLlamada, (p) => ({ ...p, estado: "esperando" })) };
    }
    case "aprobacion-respondida": {
      const id = str(e.id);
      const a = r.pendientes.find((x) => x.id === id);
      const denegada = e.respuesta === "denegar";
      const idLlamada = str(e.idLlamada) ?? a?.idLlamada ?? "";
      const origen = str(e.origen);
      const nota = denegada ? (origen === "plazo" ? "Se acabó el tiempo y Esme lo tomó como un «no»" : "Dijiste que no") : "Dijiste que sí, una vez";
      return {
        ...r, pendientes: r.pendientes.filter((x) => x.id !== id),
        pasos: poner(r.pasos, idLlamada, (p) => ({ ...p, estado: denegada ? "fallo" : "en-curso", detalle: recortar([p.detalle, nota].filter(Boolean).join("\n\n")) })),
      };
    }
    case "modelo.texto": {
      const tx = str(e.texto)?.trim();
      if (!tx) return r;
      return { ...r, pasos: añadir(r.pasos, paso(`texto-${m.seq}`, "dice", `Esme dice: «${recortar(limpiar(tx.split("\n")[0] ?? tx), 80)}»`, "hecho", tx.includes("\n") || tx.length > 80 ? recortar(limpiar(tx, true)) : undefined)) };
    }
    case "modelo.reintento": {
      const i = num(e.intento) ?? 1, max = num(e.maximo) ?? i;
      return { ...r, pasos: añadir(r.pasos, paso(`reintento-${m.seq}`, "aviso", `El proveedor tardó en contestar; se reintenta (${i} de ${max})`, "hecho")) };
    }
    case "modelo.corte":
      return { ...r, pasos: añadir(r.pasos, paso(`corte-${m.seq}`, "aviso", e.relevo === true ? "Se acabó tu cuota con esta IA; sigue otra" : "Se acabó tu cuota con esta IA", "fallo")) };
    case "recibo": {
      const rc = (e.recibo ?? {}) as Record<string, unknown>;
      const coste = (rc.coste ?? {}) as Record<string, unknown>;
      const usd = coste.moneda === "USD" ? num(coste.total) : undefined;
      const recibo: ReciboVista = {
        resultado: (["completado", "denegado", "cancelado", "error"].includes(rc.resultado as string) ? rc.resultado : "completado") as ReciboVista["resultado"],
        textoFinal: str(rc.textoFinal) ?? "", ...(usd !== undefined ? { costeUsd: usd } : {}), llamadas: num(rc.llamadasAlModelo) ?? 0,
        herramientas: Array.isArray(rc.herramientasUsadas) ? (rc.herramientasUsadas as unknown[]).filter((x): x is string => typeof x === "string") : [],
        denegaciones: num(rc.denegaciones) ?? 0, ...(str(rc.error) ? { error: str(rc.error) as string } : {}),
      };
      const fin = recibo.resultado === "error" ? "Terminó con un fallo" : recibo.resultado === "cancelado" ? "Se canceló" : recibo.resultado === "denegado" ? "Paró porque no se permitió algo" : "Terminó";
      return { ...r, recibo, pasos: añadir(r.pasos, paso(`fin-${m.seq}`, "fin", fin, recibo.resultado === "completado" ? "hecho" : "fallo", recibo.textoFinal ? recortar(recibo.textoFinal) : recibo.error)) };
    }
    case "verificacion.recibo": {
      const v = (e.recibo ?? {}) as Record<string, unknown>;
      const sello = (["comprobado", "no-paso", "sin-comprobar"].includes(v.veredicto as string) ? v.veredicto : "sin-comprobar") as Veredicto["sello"];
      const comprobaciones: Comprobacion[] = Array.isArray(v.comprobaciones) ? (v.comprobaciones as Record<string, unknown>[]).map((c) => ({
        nombre: str(c.nombre) ?? "Comprobación", orden: str(c.orden) ?? "", paso: c.paso === true, estado: str(c.estado) ?? "", origen: str(c.origen) ?? "",
        ...(str(c.salida) ? { salida: str(c.salida) as string } : {}),
      })) : [];
      const avisos = [...(Array.isArray(v.avisos) ? (v.avisos as unknown[]).filter((x): x is string => typeof x === "string") : [])];
      return { ...r, veredicto: { sello, resumen: str(v.resumen) ?? "", comprobaciones, avisos } };
    }
    case "tarea.estado": {
      const estado = comoEstado(e.estado);
      const viva = estado === "creando" || estado === "en-marcha";
      return { ...r, estado, ...(viva ? {} : { copiaPendiente: estado === "terminada" ? true : r.copiaPendiente && estado !== "aplicada" && estado !== "descartada" }), ...(viva ? {} : { pendientes: [] }) };
    }
    default:
      return r;
  }
}

export const plegarTodos = (t: Tarea, es: readonly EventoMovil[]): Tarea => es.reduce(plegar, t);
