// Esme v5.0 Lab — Ejecutor Persistente en Servidor Faro + Steer en Vivo + Reconexión SSE + Inspector Espacial Roam.
// Permite que los turnos multi-hilo sigan corriendo en Faro aunque el navegador cierre o cambie de dispositivo,
// inyectar instrucciones `Steer` entre pasos ReAct sin abortar, reconectar desde cualquier `seq` y poblar nodos web/YouTube anti-SSRF.

import { randomBytes } from "node:crypto";
import { validarUrlPublicaAntiSsrf } from "../investigacion/deep-research.js";
import { buscarEvidenciaWebSegura } from "../organismo/buscador-evidencia-real.js";
import type { AlmacenConversacionesV4 } from "./almacen-conversaciones-v4.js";
import { sanearTextoSinSecretosV4 } from "./boveda-llaves-nube.js";
import type { DependenciasAgenteV4, EventoSseV4, SolicitudTurnoAgenteV4 } from "./bucle-agente-v4.js";

export type EstadoEjecucionPersistenteV4 = "ejecutando" | "completado" | "abortado" | "error";

export interface EventoNumeradoEjecucionV4 {
  readonly seq: number;
  readonly marcaMs: number;
  readonly evento: EventoSseV4;
}

export interface ResumenEjecucionPersistenteV4 {
  readonly id: string;
  readonly hiloId: string | null;
  readonly titulo: string;
  readonly modeloId: string;
  readonly estado: EstadoEjecucionPersistenteV4;
  readonly pasoActual: string;
  readonly iniciadoEnIso: string;
  readonly actualizadoEnIso: string;
  readonly totalEventos: number;
  readonly steersAplicados: number;
}

export interface NodoRoamInspeccionadoV4 {
  readonly ok: true;
  readonly tipo: "youtube" | "web";
  readonly url: string;
  readonly dominio: string;
  readonly titulo: string;
  readonly resumen: string;
  readonly youtubeVideoId?: string;
  readonly embedSeguroUrl?: string;
  readonly enlacesSalientes: readonly { readonly titulo: string; readonly url: string }[];
}

interface RegistroEjecucionInterno {
  readonly id: string;
  hiloId: string | null;
  readonly titulo: string;
  modeloId: string;
  estado: EstadoEjecucionPersistenteV4;
  pasoActual: string;
  readonly iniciadoEnIso: string;
  actualizadoEnIso: string;
  readonly abortador: AbortController;
  readonly eventos: EventoNumeradoEjecucionV4[];
  readonly suscriptores: Set<(ev: EventoNumeradoEjecucionV4) => void>;
  readonly colaSteer: string[];
  steersAplicados: number;
}

const MAX_EJECUCIONES_HISTORIAL = 40;
const MAX_EVENTOS_POR_EJECUCION = 2_400;
const RE_CTRL_BIDI = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;

export class GestorEjecucionesPersistentesV4 {
  private readonly registros = new Map<string, RegistroEjecucionInterno>();

  private podar(): void {
    if (this.registros.size <= MAX_EJECUCIONES_HISTORIAL) return;
    for (const [id, reg] of this.registros) {
      if (reg.estado !== "ejecutando") {
        this.registros.delete(id);
        if (this.registros.size <= MAX_EJECUCIONES_HISTORIAL) break;
      }
    }
  }

  private proyectar(reg: RegistroEjecucionInterno): ResumenEjecucionPersistenteV4 {
    return {
      id: reg.id,
      hiloId: reg.hiloId,
      titulo: reg.titulo,
      modeloId: reg.modeloId,
      estado: reg.estado,
      pasoActual: reg.pasoActual,
      iniciadoEnIso: reg.iniciadoEnIso,
      actualizadoEnIso: reg.actualizadoEnIso,
      totalEventos: reg.eventos.length,
      steersAplicados: reg.steersAplicados,
    };
  }

  iniciar(
    entrada: Omit<SolicitudTurnoAgenteV4, "onEvento" | "signal" | "drenarSteer"> & { readonly persistente?: boolean },
    deps: DependenciasAgenteV4,
    ejecutarFn: (sol: SolicitudTurnoAgenteV4, d: DependenciasAgenteV4) => Promise<void>,
  ): { readonly id: string; readonly resumen: ResumenEjecucionPersistenteV4; readonly promesa: Promise<void> } {
    this.podar();
    const ahora = (deps.ahora ?? (() => new Date()))().toISOString();
    const id = `run-${randomBytes(6).toString("hex")}`;
    const tokens = deps.boveda.listarTokensOcultos();
    const reg: RegistroEjecucionInterno = {
      id,
      hiloId: entrada.hiloId ?? null,
      titulo: sanearTextoSinSecretosV4(entrada.mensaje, tokens, 72) || "Ejecución agéntica",
      modeloId: entrada.modeloId ?? "esme/auto",
      estado: "ejecutando",
      pasoActual: "Iniciando turno en Faro…",
      iniciadoEnIso: ahora,
      actualizadoEnIso: ahora,
      abortador: new AbortController(),
      eventos: [],
      suscriptores: new Set(),
      colaSteer: [],
      steersAplicados: 0,
    };
    this.registros.set(id, reg);

    const emitir = (ev: EventoSseV4): void => {
      const marcaMs = Date.now();
      reg.actualizadoEnIso = new Date(marcaMs).toISOString();
      if (ev.evento === "inicio") {
        reg.hiloId = ev.datos.hiloId || reg.hiloId;
        reg.modeloId = ev.datos.modeloId || reg.modeloId;
        reg.pasoActual = "Razonando en la nube…";
      } else if (ev.evento === "pensamiento") {
        reg.pasoActual = "Razonando paso a paso…";
      } else if (ev.evento === "herramienta_inicio") {
        reg.pasoActual = `Ejecutando ${ev.datos.nombre}…`;
      } else if (ev.evento === "delta") {
        reg.pasoActual = "Escribiendo respuesta…";
      } else if (ev.evento === "steer_aplicado") {
        reg.steersAplicados += 1;
        reg.pasoActual = "Redirigido en vivo (Steer)…";
      } else if (ev.evento === "error") {
        reg.pasoActual = "Error en ejecución";
      } else if (ev.evento === "fin") {
        reg.estado = ev.datos.abortado ? "abortado" : ev.datos.ok ? "completado" : "error";
        reg.pasoActual = ev.datos.abortado ? "Detenido" : ev.datos.ok ? "Completado" : "Finalizado con aviso";
      }
      const numerado: EventoNumeradoEjecucionV4 = { seq: reg.eventos.length + 1, marcaMs, evento: ev };
      if (reg.eventos.length < MAX_EVENTOS_POR_EJECUCION) reg.eventos.push(numerado);
      for (const fn of reg.suscriptores) {
        try { fn(numerado); } catch { /* aislar suscriptor */ }
      }
    };

    const promesa = ejecutarFn(
      {
        ...entrada,
        signal: reg.abortador.signal,
        onEvento: emitir,
        drenarSteer: () => {
          if (reg.colaSteer.length === 0) return [];
          return reg.colaSteer.splice(0, reg.colaSteer.length);
        },
      },
      deps,
    ).catch((err) => {
      if (reg.estado === "ejecutando") {
        emitir({ evento: "error", datos: { mensaje: err instanceof Error ? err.message : "Error inesperado en ejecutor persistente." } });
        emitir({ evento: "fin", datos: { ok: false, hiloId: reg.hiloId ?? "", mensajeId: "" } });
      }
    });

    return { id, resumen: this.proyectar(reg), promesa };
  }

  listar(): readonly ResumenEjecucionPersistenteV4[] {
    return Array.from(this.registros.values())
      .map((r) => this.proyectar(r))
      .sort((a, b) => b.iniciadoEnIso.localeCompare(a.iniciadoEnIso));
  }

  obtener(id: string): ResumenEjecucionPersistenteV4 | null {
    const reg = this.registros.get(id);
    return reg ? this.proyectar(reg) : null;
  }

  inyectarSteer(
    id: string,
    instruccion: string,
    tokensOcultos: readonly string[] = [],
  ): { readonly ok: true; readonly pendientes: number; readonly resumen: ResumenEjecucionPersistenteV4 } | { readonly ok: false; readonly error: string } {
    const reg = this.registros.get(id);
    if (!reg) return { ok: false, error: "Ejecución no encontrada." };
    if (reg.estado !== "ejecutando") return { ok: false, error: "Solo se puede redirigir (Steer) una ejecución activa." };
    if (RE_CTRL_BIDI.test(instruccion)) return { ok: false, error: "Instrucción Steer rechazada por caracteres de control o bidi." };
    const limpia = sanearTextoSinSecretosV4(instruccion, tokensOcultos, 600).trim();
    if (!limpia) return { ok: false, error: "Instrucción Steer vacía." };
    if (reg.colaSteer.length >= 8) return { ok: false, error: "Cola Steer llena para esta ejecución." };
    reg.colaSteer.push(limpia);
    reg.pasoActual = "Steer en cola para el siguiente paso…";
    reg.actualizadoEnIso = new Date().toISOString();
    return { ok: true, pendientes: reg.colaSteer.length, resumen: this.proyectar(reg) };
  }

  detener(id: string): { readonly ok: true; readonly resumen: ResumenEjecucionPersistenteV4 } | { readonly ok: false; readonly error: string } {
    const reg = this.registros.get(id);
    if (!reg) return { ok: false, error: "Ejecución no encontrada." };
    if (!reg.abortador.signal.aborted) reg.abortador.abort();
    if (reg.estado === "ejecutando") {
      reg.estado = "abortado";
      reg.pasoActual = "Detenido por el usuario";
      reg.actualizadoEnIso = new Date().toISOString();
    }
    return { ok: true, resumen: this.proyectar(reg) };
  }

  suscribir(
    id: string,
    desdeSeq: number,
    onEvento: (ev: EventoNumeradoEjecucionV4) => void,
  ): { readonly ok: true; readonly cancelar: () => void; readonly yaTerminada: boolean } | { readonly ok: false; readonly error: string } {
    const reg = this.registros.get(id);
    if (!reg) return { ok: false, error: "Ejecución no encontrada." };
    const inicio = Math.max(0, Math.floor(desdeSeq));
    for (const ev of reg.eventos) {
      if (ev.seq > inicio) onEvento(ev);
    }
    if (reg.estado !== "ejecutando") {
      return { ok: true, cancelar: () => {}, yaTerminada: true };
    }
    reg.suscriptores.add(onEvento);
    return {
      ok: true,
      yaTerminada: false,
      cancelar: () => {
        reg.suscriptores.delete(onEvento);
      },
    };
  }
}

const gestoresPorAlmacen = new WeakMap<AlmacenConversacionesV4, GestorEjecucionesPersistentesV4>();

export function obtenerGestorEjecucionesV4(almacen: AlmacenConversacionesV4): GestorEjecucionesPersistentesV4 {
  let g = gestoresPorAlmacen.get(almacen);
  if (!g) {
    g = new GestorEjecucionesPersistentesV4();
    gestoresPorAlmacen.set(almacen, g);
  }
  return g;
}

export function extraerYoutubeVideoIdV4(urlRaw: string): string | null {
  try {
    const u = new URL(urlRaw);
    const host = u.hostname.toLowerCase();
    if (host === "youtu.be") {
      const id = u.pathname.replace(/^\/+/, "").split("/")[0] ?? "";
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host.endsWith("youtube.com") || host.endsWith("youtube-nocookie.com")) {
      const v = u.searchParams.get("v");
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = /^\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})/.exec(u.pathname);
      if (m?.[1]) return m[1];
    }
  } catch {
    return null;
  }
  return null;
}

/** Inspecciona una URL pública (YouTube o web) de forma anti-SSRF para poblar tarjetas vivas en Esme Roam. */
export async function inspeccionarDestinoRoamV4(
  entrada: string,
  opts: { readonly fetchImpl?: typeof fetch; readonly tokensOcultos?: readonly string[] } = {},
): Promise<NodoRoamInspeccionadoV4 | { readonly ok: false; readonly error: string }> {
  const tokens = opts.tokensOcultos ?? [];
  const limpia = entrada.trim();
  if (!limpia || limpia.length > 1024 || RE_CTRL_BIDI.test(limpia)) {
    return { ok: false, error: "URL o consulta Roam inválida." };
  }

  // Si es una URL directa http/https, validarla fail-closed anti-SSRF
  if (/^https?:\/\//i.test(limpia)) {
    const val = await validarUrlPublicaAntiSsrf(limpia);
    if (!val.permitida || !val.urlNormalizada) {
      return { ok: false, error: `Destino bloqueado por seguridad anti-SSRF: ${val.motivo ?? "origen prohibido"}` };
    }
    const urlSegura = val.urlNormalizada;
    const u = new URL(urlSegura);
    const ytId = extraerYoutubeVideoIdV4(urlSegura);
    if (ytId) {
      let titulo = `YouTube · ${ytId}`;
      const fetchFn = opts.fetchImpl ?? globalThis.fetch;
      if (typeof fetchFn === "function") {
        try {
          const oe = await fetchFn(
            `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${ytId}`)}&format=json`,
            { redirect: "error", signal: AbortSignal.timeout(4_500) },
          );
          if (oe.ok) {
            const j = (await oe.json()) as { title?: unknown; author_name?: unknown };
            if (typeof j.title === "string" && j.title.trim()) {
              titulo = sanearTextoSinSecretosV4(
                j.author_name && typeof j.author_name === "string" ? `${j.title.trim()} — ${j.author_name.trim()}` : j.title.trim(),
                tokens,
                120,
              );
            }
          }
        } catch { /* oEmbed opcional */ }
      }
      return {
        ok: true,
        tipo: "youtube",
        url: `https://www.youtube.com/watch?v=${ytId}`,
        dominio: "youtube.com",
        titulo,
        resumen: "Video interactivo listo en el lienzo espacial. Puedes redimensionarlo, tomar notas conectadas o enviarlo al Consejo ×3.",
        youtubeVideoId: ytId,
        embedSeguroUrl: `https://www.youtube-nocookie.com/embed/${ytId}`,
        enlacesSalientes: [
          { titulo: "Abrir transcripción y análisis", url: `https://www.youtube.com/watch?v=${ytId}` },
        ],
      };
    }

    const rWeb = await buscarEvidenciaWebSegura(`${u.hostname} ${u.pathname.replace(/\//g, " ")}`.trim(), {
      idioma: "ambos",
      maxFuentes: 4,
      fetchImpl: opts.fetchImpl,
    });
    const principal = rWeb.fuentes[0];
    const enlaces = rWeb.fuentes
      .slice(0, 4)
      .filter((f) => f.url && f.url !== urlSegura)
      .map((f) => ({ titulo: sanearTextoSinSecretosV4(f.titulo, tokens, 72), url: f.url }));
    return {
      ok: true,
      tipo: "web",
      url: urlSegura,
      dominio: u.hostname,
      titulo: sanearTextoSinSecretosV4(principal?.titulo || u.hostname, tokens, 110),
      resumen: sanearTextoSinSecretosV4(
        principal?.extracto || `Página fijada en el lienzo espacial (${u.hostname}). Usa «Sacar al lienzo» para ramificar enlaces.`,
        tokens,
        280,
      ),
      enlacesSalientes: enlaces,
    };
  }

  // Consulta libre de exploración espacial
  const rBusq = await buscarEvidenciaWebSegura(limpia, { idioma: "ambos", maxFuentes: 5, fetchImpl: opts.fetchImpl });
  const top = rBusq.fuentes[0];
  return {
    ok: true,
    tipo: "web",
    url: top?.url || `https://es.wikipedia.org/wiki/${encodeURIComponent(limpia)}`,
    dominio: top?.url ? (() => { try { return new URL(top.url).hostname; } catch { return "web"; } })() : "web",
    titulo: sanearTextoSinSecretosV4(top?.titulo || limpia, tokens, 110),
    resumen: sanearTextoSinSecretosV4(
      top?.extracto || `Exploración espacial sobre «${limpia}». Arrastra enlaces salientes al lienzo para ramificar.`,
      tokens,
      280,
    ),
    enlacesSalientes: rBusq.fuentes.slice(1, 5).map((f) => ({
      titulo: sanearTextoSinSecretosV4(f.titulo, tokens, 72),
      url: f.url,
    })),
  };
}
