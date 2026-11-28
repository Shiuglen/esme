// El registro de eventos de una tarea, leído para el recibo: cuánto pasó en cada turno (modelo, llamadas, fichas, duración), las
// decisiones de permisos y cuándo el servidor terminó de verdad (el trabajo, la comprobación y los arreglos). Puro.
import type { EventoProtocolo } from "../protocolo/esquemas.js";
import type { ReciboVerificacion } from "../verificacion/esquema.js";
import { USO_VACIO, sumarUso, type Uso } from "./tipos.js";

export type RegistroEvento = { readonly seq: number; readonly evento: EventoProtocolo };

export type RolTurno = "encargo" | "arreglo" | "refuerzo" | "respuesta-al-lector";

export type TurnoAnalizado = {
  readonly rol: RolTurno;
  readonly modelo: string;
  readonly llamadas: number;
  readonly uso: Uso;
  /** El motor no dio fichas aunque hubo llamadas: el recibo dirá «sin dato». */
  readonly fichasSinDato: boolean;
  /** Lo que el proveedor cobró por este turno (cero con suscripción o con modelos gratis). */
  readonly costePagadoUSD: number;
  readonly inicio: number;
  readonly fin: number;
  readonly ms: number;
  readonly resultado: "completado" | "denegado" | "cancelado" | "error";
  readonly error?: string;
  readonly textoFinal: string;
  readonly herramientasUsadas: readonly string[];
};

export type Episodio = {
  readonly turnos: readonly TurnoAnalizado[];
  readonly verificaciones: readonly { readonly recibo: ReciboVerificacion; readonly en: number }[];
  readonly arreglos: readonly { readonly intento: number; readonly de: number; readonly fallan: readonly string[]; readonly modelo: string }[];
  readonly arregloFin?: { readonly resultado: string; readonly intentos: number; readonly motivo: string };
  readonly permisos: { readonly politica: number; readonly persona: number; readonly denegadas: number };
  readonly estadoFinal?: string;
  readonly motivoEstado?: string;
};

/** Un episodio es lo que pasa entre un `sesion.crear` o un `sesion.seguir` y el fin de su comprobación. */
export function analizarEpisodio(registros: readonly RegistroEvento[], rolPrimero: RolTurno): Episodio {
  const turnos: TurnoAnalizado[] = [];
  const verificaciones: { recibo: ReciboVerificacion; en: number }[] = [];
  const arreglos: { intento: number; de: number; fallan: readonly string[]; modelo: string }[] = [];
  let arregloFin: Episodio["arregloFin"];
  let estadoFinal: string | undefined, motivoEstado: string | undefined;
  const permisos = { politica: 0, persona: 0, denegadas: 0 };

  let modelo = "sin dato";
  let rolSiguiente: RolTurno = rolPrimero;
  let abierto: { inicio: number; rol: RolTurno; modelo: string; uso: Uso; llamadas: number; costePagado: number } | undefined;

  for (const { evento: e } of registros) {
    switch (e.tipo) {
      case "tarea.estado":
        if (e.modelo) modelo = e.modelo;
        estadoFinal = e.estado; if (e.motivo) motivoEstado = e.motivo;
        break;
      case "turno.inicio":
        abierto = { inicio: e.en, rol: rolSiguiente, modelo, uso: USO_VACIO, llamadas: 0, costePagado: 0 };
        break;
      case "coste.turno":
        if (abierto) { abierto = { ...abierto, uso: e.uso, llamadas: e.llamadasAlModelo, costePagado: e.coste.total }; }
        break;
      case "permiso.decision":
        if (e.resueltoPor === "politica") permisos.politica++; else permisos.persona++;
        if (e.decision.accion === "denegar") permisos.denegadas++;
        break;
      case "recibo":
        if (abierto) {
          const r = e.recibo;
          const uso = abierto.uso;
          const sinFichas = abierto.llamadas > 0 && uso.entrada + uso.salida + uso.cacheLeida + uso.cacheEscrita === 0;
          turnos.push({
            rol: abierto.rol, modelo: abierto.modelo, llamadas: abierto.llamadas || r.llamadasAlModelo, uso, fichasSinDato: sinFichas, costePagadoUSD: abierto.costePagado,
            inicio: abierto.inicio, fin: e.en, ms: Math.max(0, e.en - abierto.inicio), resultado: r.resultado,
            ...(r.error ? { error: r.error } : {}), textoFinal: r.textoFinal, herramientasUsadas: [...r.herramientasUsadas],
          });
          abierto = undefined;
        }
        break;
      case "verificacion.recibo": verificaciones.push({ recibo: e.recibo as ReciboVerificacion, en: e.en }); break;
      case "arreglo.intento": arreglos.push({ intento: e.intento, de: e.de, fallan: e.fallan, modelo: e.modelo }); rolSiguiente = "arreglo"; break;
      case "arreglo.fin": arregloFin = { resultado: e.resultado, intentos: e.intentos, motivo: e.motivo }; break;
      default: break;
    }
  }
  return { turnos, verificaciones, arreglos, ...(arregloFin ? { arregloFin } : {}), permisos, ...(estadoFinal ? { estadoFinal } : {}), ...(motivoEstado ? { motivoEstado } : {}) };
}

export const usoTotal = (turnos: readonly Pick<TurnoAnalizado, "uso">[]): Uso => turnos.reduce((a, t) => sumarUso(a, t.uso), USO_VACIO);

// ------------------------------------------------------------------------------------------------ cuándo acabó el servidor

export type FinDeTarea = {
  readonly motivo: "comprobado" | "no-paso" | "sin-comprobar" | "atascado" | "error" | "cancelada" | "cortada" | "terminada-sin-comprobar" | "interrumpido";
  readonly detalle?: string;
};

/**
 * El servidor no dice «he acabado»: acaba cuando termina el turno, se comprueba y, si no pasa, se arregla. Este seguidor lo deduce de
 * los eventos, en el orden en que llegan:
 *  - un turno que falla (error, cancelada, cortada) acaba la tarea sin esperar comprobación;
 *  - sin verificar, acaba al terminar el turno;
 *  - un recibo que pasa, o «sin comprobar», acaba (si hubo intentos de arreglo, espera su «arreglo.fin», que llega justo después);
 *  - un recibo que no pasa acaba si no hay arreglos; con arreglos, espera el siguiente intento o el «arreglo.fin».
 */
export class SeguidorDeTarea {
  private recibos = 0;
  private intentos = 0;
  private ultimo: "comprobado" | "no-paso" | "sin-comprobar" | undefined;
  constructor(private readonly o: { readonly arreglos: number; readonly verificar: boolean }) {}

  ver(e: EventoProtocolo): FinDeTarea | undefined {
    if (e.tipo === "tarea.estado") {
      if (e.estado === "error" || e.estado === "cancelada" || e.estado === "cortada") return { motivo: e.estado, ...(e.motivo ? { detalle: e.motivo } : {}) };
      if (e.estado === "terminada" && !this.o.verificar) return { motivo: "terminada-sin-comprobar" };
      return undefined;
    }
    if (e.tipo === "arreglo.intento") { this.intentos++; return undefined; }
    if (e.tipo === "arreglo.fin") return { motivo: e.resultado === "atascado" ? "atascado" : e.resultado === "interrumpido" ? "interrumpido" : e.resultado === "sin-comprobar" ? "sin-comprobar" : this.ultimo === "no-paso" ? "no-paso" : "comprobado", detalle: e.motivo };
    if (e.tipo === "verificacion.recibo") {
      this.recibos++;
      this.ultimo = e.recibo.veredicto;
      if (e.recibo.veredicto === "no-paso") return this.o.arreglos === 0 ? { motivo: "no-paso", detalle: e.recibo.resumen } : undefined;
      // pasó o no hay con qué comprobar: si ya hubo intentos de arreglo, el «arreglo.fin» llega enseguida
      return this.intentos > 0 ? undefined : { motivo: e.recibo.veredicto, detalle: e.recibo.resumen };
    }
    return undefined;
  }
}
