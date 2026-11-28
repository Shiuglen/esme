// Cómo se imprime un evento en el terminal. Lo comparten `esme-run` y `esme-cliente`.
import type { Evento } from "../contratos/index.js";
import type { EventoProtocolo } from "../protocolo/esquemas.js";

export const corto = (s: string, n = 160) => (s.length > n ? s.slice(0, n) + "…" : s).replace(/\n/g, "⏎");
const usd = (n: number) => `$${n.toFixed(6)}`;

export function formatear(e: Evento): string {
  switch (e.tipo) {
    case "turno.inicio": return `[turno ${e.turno}] inicio · modelo ${e.modelo} · tarea: ${corto(e.tarea, 100)}`;
    case "modelo.texto": return `  modelo: ${corto(e.texto, 300)}`;
    case "herramienta.llamada": return `  → ${e.herramienta} ${corto(JSON.stringify(e.parametros), 120)}`;
    case "aprobacion-pedida": return `  ? APROBACIÓN PEDIDA [${e.id}] ${e.herramienta}${e.orden !== undefined ? ` · orden: ${corto(e.orden, 200)}` : ""} · motivo: ${corto(e.motivo, 240)} · perfil ${e.perfil}${e.red ? " + red" : ""} · respuestas: ${e.respuestasPosibles.join(" | ")}`;
    case "aprobacion-respondida": return `  ← aprobación [${e.id}]: ${e.respuesta} (${e.origen}${e.razon ? `: ${e.razon}` : ""})`;
    case "permiso.pedido": return `  ? permiso pedido para ${e.herramienta}: ${e.motivo}`;
    case "permiso.decision": return `  ${e.decision.accion === "permitir" ? "✓" : "✗"} ${e.decision.accion} (${e.resueltoPor}, perfil ${e.decision.perfil}): ${e.decision.motivo}`;
    case "herramienta.resultado": return `  ← ${e.ok ? "ok" : "ERROR"}: ${corto(e.salida)}`;
    case "coste.turno": return `[coste del turno] ${usd(e.coste.total)} · ${e.llamadasAlModelo} llamada(s) · entrada ${e.uso.entrada}, salida ${e.uso.salida}, caché leída ${e.uso.cacheLeida}`;
    case "rumbo.entregado": return `  ↪ rumbo cambiado por la persona en el paso ${e.paso}: ${corto(e.texto, 160)}`;
    case "modelo.reintento": return `  ⟳ reintento ${e.intento}/${e.maximo} en ${e.esperaMs} ms (${e.clase}): ${corto(e.error, 160)} · ese intento costó ${usd(e.coste.total)}`;
    case "plan.ventana": return `  plan de ${e.proveedor} (${e.ventana}): ${e.usado !== undefined ? `${Math.round(e.usado * 100)} % gastado` : e.estado}`;
    case "modelo.corte": return `  ✗ el proveedor cortó por ${e.clase}${e.relevo ? " (conviene otro proveedor)" : ""}: ${corto(e.error, 160)}`;
    case "sesion.punto": return `[punto de sesión] ${e.punto}`;
    case "recibo": return `[recibo] ${e.recibo.resultado} · herramientas: ${e.recibo.herramientasUsadas.join(", ") || "ninguna"} · denegaciones: ${e.recibo.denegaciones}${e.recibo.error ? ` · error: ${e.recibo.error}` : ""}`;
  }
}


/** Evento del protocolo (incluye los que añade el servidor). */
export function formatearProtocolo(e: EventoProtocolo): string {
  if (e.tipo === "tarea.estado") return `[tarea] ${e.estado}${e.motivo ? ` · ${e.motivo}` : ""}`;
  if (e.tipo === "rumbo.encolado") return `[rumbo] en cola (${e.modo}, posición ${e.posicion}): ${corto(e.texto, 120)}`;
  if (e.tipo === "rumbo.quitado") return `[rumbo] quitado de la cola (${e.ids.length}): ${e.motivo}`;
  if (e.tipo === "sesion.compactada") return `[compactada${e.auto ? " sola" : ""}] ${e.antes.fichas} → ${e.despues.fichas} fichas · resumen costó $${e.coste.total.toFixed(6)}${e.memoria.perdidos.length ? ` · PERDIDOS: ${e.memoria.perdidos.join(", ")}` : ""}`;
  if (e.tipo === "sesion.bifurcada") return `[bifurcada] ${e.padre} → ${e.hija} en ${e.punto}`;
  if (e.tipo === "sesion.configurada") return `[configurada] modelo ${e.modelo}${e.razonamiento ? ` · razonamiento ${e.razonamiento}` : ""}${e.motivo ? ` · ${e.motivo}` : ""}`;
  if (e.tipo === "verificacion.recibo") return `[verificación] ${e.recibo.resumen}`;
  return formatear(e as Evento);
}
