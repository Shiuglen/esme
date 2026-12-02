// Ronda 33 (v3.33.0) — Router modular de Soberanía: Briefing «Al Día» (0 tokens IA),
// Migración Día-1 de Historiales Externos, Desaprendizaje Criptográfico SHA-256 (Rust #13),
// Centinela Nube (negativas/deriva + tope USD «Pausa y Pregunta») y Auditoría de Cadena de Recibos.
// Garantías: < 550 L, sinGpuLocal: true fail-closed, Ley Directa 403 en mutaciones, doble redacción de tokens.

import type http from "node:http";
import type { AlmacenCognitivoAceV3 } from "../organismo/almacen-ace-persistente.js";
import {
  evaluarCentinelaNubeYPresupuesto,
  generarBriefingAlDiaCeroTokens,
  HASH_GENESIS_CADENA_RECIBOS,
  MAX_PRESUPUESTO_USD_CADENA_R33,
  MAX_RECIBOS_CADENA_R33,
  sanearTextoSoberaniaR33,
  type AlertaDerivaNubeV3,
  type ElementoPendienteBriefingV3,
  type ReciboCadenaRust,
  type ReciboCadenaSelladoRust,
} from "../organismo/centinela-y-al-dia.js";
import {
  desaprenderConCertificado,
  importarHistorialExterno,
  MAX_BYTES_MIGRACION_MEMORIA,
  type FormatoHistorialExternoV3,
} from "../organismo/migrador-memoria-y-desaprendizaje.js";
import { auditarCadenaRecibosRust } from "../organismo/puente-nucleo-rust.js";
import type { TarjetaBandeja } from "../rutinas/bandeja-decisiones.js";

const MAX_BYTES_CUERPO_MIGRACION_JSON = 3 * 1024 * 1024; // 3 MiB JSON (contenido real <= 2 MiB UTF-8)
const MAX_ALERTAS_DERIVA_ESTADO = 32;
const RE_HEX_64_ESTRICTO = /^[a-f0-9]{64}$/;
const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);

export interface EstadoSoberaniaR33 {
  readonly obtenerHashPrevioActual: () => string;
  readonly obtenerHashPrevioBase: () => string;
  readonly registrarRecibo: (recibo: ReciboCadenaSelladoRust) => void;
  readonly listarRecibos: () => readonly ReciboCadenaSelladoRust[];
  readonly registrarAlertaDeriva: (alerta: AlertaDerivaNubeV3) => void;
  readonly listarAlertasDeriva: () => readonly AlertaDerivaNubeV3[];
  readonly actualizarPresupuestoMaxUsd: (maxUsd?: number) => void;
  readonly obtenerPresupuestoMaxUsd: () => number | undefined;
}

export function crearEstadoSoberaniaR33(): EstadoSoberaniaR33 {
  const recibos: ReciboCadenaSelladoRust[] = [];
  const alertasDeriva: AlertaDerivaNubeV3[] = [];
  let hashPrevioBase: string = HASH_GENESIS_CADENA_RECIBOS;
  let presupuestoMaxUsd: number | undefined;

  return {
    obtenerHashPrevioActual: () =>
      recibos.length > 0 ? recibos[recibos.length - 1]!.hashActual : hashPrevioBase,
    obtenerHashPrevioBase: () => hashPrevioBase,
    registrarRecibo: (recibo: ReciboCadenaSelladoRust) => {
      recibos.push(recibo);
      if (recibos.length > MAX_RECIBOS_CADENA_R33) {
        const desalojado = recibos.shift();
        hashPrevioBase = desalojado?.hashActual ?? recibos[0]?.hashPrevio ?? HASH_GENESIS_CADENA_RECIBOS;
      }
    },
    listarRecibos: () => [...recibos],
    registrarAlertaDeriva: (alerta: AlertaDerivaNubeV3) => {
      alertasDeriva.unshift(alerta);
      if (alertasDeriva.length > MAX_ALERTAS_DERIVA_ESTADO) alertasDeriva.length = MAX_ALERTAS_DERIVA_ESTADO;
    },
    listarAlertasDeriva: () => [...alertasDeriva],
    actualizarPresupuestoMaxUsd: (maxUsd?: number) => {
      if (typeof maxUsd === "number" && Number.isFinite(maxUsd) && maxUsd > 0 && maxUsd <= MAX_PRESUPUESTO_USD_CADENA_R33) {
        presupuestoMaxUsd = maxUsd;
      }
    },
    obtenerPresupuestoMaxUsd: () => presupuestoMaxUsd,
  };
}

export interface DependenciasRutasSoberaniaR33 {
  readonly req?: http.IncomingMessage;
  readonly versionApi: string;
  readonly tokenBearer: string;
  readonly estaDirectLawActiva: () => boolean;
  readonly exigirGet: () => boolean;
  readonly exigirPostJson: (maxBytes?: number) => Promise<Record<string, unknown> | null>;
  readonly responderApiJson: (
    res: http.ServerResponse,
    status: number,
    payload: unknown,
    tokenOculto: string,
  ) => void;
  readonly registrarFdrSilencioso: (tipo: "accion-evaluada", datos: Record<string, unknown>) => void;
  readonly almacenAce: AlmacenCognitivoAceV3;
  readonly estadoSoberania: EstadoSoberaniaR33;
  readonly listarPendientesBandeja: () => readonly (TarjetaBandeja | ElementoPendienteBriefingV3)[];
  readonly ahora: () => Date;
}

function contieneClavePrototipo(valor: unknown, vistos = new WeakSet<object>(), prof = 0): boolean {
  if (prof > 24 || valor === null || typeof valor !== "object") return false;
  if (vistos.has(valor)) return false;
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) return valor.some((x) => contieneClavePrototipo(x, vistos, prof + 1));
    const obj = valor as Record<string, unknown>;
    return Object.getOwnPropertyNames(obj).some(
      (k) => CLAVES_PROTOTIPO.has(k) || contieneClavePrototipo(obj[k], vistos, prof + 1),
    );
  } finally {
    vistos.delete(valor);
  }
}

function redactarValorConTokens(
  valor: unknown,
  tokens: readonly string[],
  vistos = new WeakSet<object>(),
  prof = 0,
): unknown {
  if (prof > 24) return "[PROFUNDIDAD_MAXIMA]";
  if (typeof valor === "string") {
    let out = valor;
    for (const tok of tokens) {
      if (tok.length >= 6 && out.includes(tok)) out = out.split(tok).join("[TOKEN_REDACTADO]");
    }
    return out;
  }
  if (valor === null || typeof valor !== "object") return valor;
  if (vistos.has(valor)) return "[CICLO]";
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) return valor.map((x) => redactarValorConTokens(x, tokens, vistos, prof + 1));
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      if (!CLAVES_PROTOTIPO.has(k)) out[k] = redactarValorConTokens(v, tokens, vistos, prof + 1);
    }
    return out;
  } finally {
    vistos.delete(valor);
  }
}

function extraerTokenPeticion(req?: http.IncomingMessage): string {
  const auth = typeof req?.headers?.authorization === "string" ? req.headers.authorization.trim() : "";
  return auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
}

/**
 * Despacha las 5 rutas de Soberanía R33 (`v3.33.0`):
 * - `GET  /api/v3/soberania/al-dia`
 * - `POST /api/v3/soberania/migrar-memoria`
 * - `POST /api/v3/soberania/desaprender`
 * - `POST /api/v3/soberania/centinela/evaluar`
 * - `POST /api/v3/soberania/verificar-cadena`
 */
export async function manejarRutasSoberaniaR33(
  pathname: string,
  res: http.ServerResponse,
  deps: DependenciasRutasSoberaniaR33,
): Promise<boolean> {
  if (!pathname.startsWith("/api/v3/soberania/")) return false;

  const {
    req,
    versionApi,
    tokenBearer,
    estaDirectLawActiva,
    exigirGet,
    exigirPostJson,
    responderApiJson,
    registrarFdrSilencioso,
    almacenAce,
    estadoSoberania,
    listarPendientesBandeja,
    ahora,
  } = deps;

  const tokenPeticion = extraerTokenPeticion(req);
  const tokensOcultos = [tokenBearer, tokenPeticion].filter((t): t is string => t.length >= 6);
  const responder = (status: number, payload: unknown): void => {
    const limpio = redactarValorConTokens(payload, tokensOcultos);
    responderApiJson(res, status, limpio, tokenBearer);
  };

  // ── 1. GET /api/v3/soberania/al-dia (0 tokens IA) ─────────────────────────
  if (pathname === "/api/v3/soberania/al-dia") {
    if (!exigirGet()) return true;
    let presupuestoMaxUsd = estadoSoberania.obtenerPresupuestoMaxUsd();
    if (typeof req?.url === "string") {
      try {
        const parsed = new URL(req.url, "http://127.0.0.1");
        const rawMax = parsed.searchParams.get("presupuestoMaxUsd");
        if (rawMax !== null && rawMax.trim().length > 0) {
          const num = Number(rawMax);
          if (!Number.isFinite(num) || num <= 0 || num > MAX_PRESUPUESTO_USD_CADENA_R33) {
            responder(400, {
              ok: false,
              version: versionApi,
              sinGpuLocal: true,
              error: `presupuestoMaxUsd debe ser finito en (0, ${MAX_PRESUPUESTO_USD_CADENA_R33}].`,
            });
            return true;
          }
          presupuestoMaxUsd = num;
        }
      } catch {
        responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: "URL malformada en al-dia." });
        return true;
      }
    }

    const briefing = await generarBriefingAlDiaCeroTokens({
      almacenAce,
      recibos: estadoSoberania.listarRecibos(),
      hashPrevioBase: estadoSoberania.obtenerHashPrevioBase(),
      bandejaPendientes: listarPendientesBandeja(),
      alertasDeriva: estadoSoberania.listarAlertasDeriva(),
      presupuestoMaxUsd,
      tokensOcultos,
      ahora,
    });
    const elementosWire = briefing.elementos.map((el) => ({
      ...el,
      tipo: el.categoria,
      prioridad: el.severidad === "critica" ? "alta" : el.severidad === "atencion" ? "media" : "baja",
    }));
    responder(200, { ...briefing, version: versionApi, elementos: elementosWire });
    return true;
  }

  // ── 2. POST /api/v3/soberania/migrar-memoria (Ley Directa 403) ────────────
  if (pathname === "/api/v3/soberania/migrar-memoria") {
    const body = await exigirPostJson(MAX_BYTES_CUERPO_MIGRACION_JSON);
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responder(403, {
        ok: false,
        version: versionApi,
        sinGpuLocal: true,
        error: "Migración de memoria bloqueada en Ley Directa (solo lectura).",
      });
      return true;
    }
    if (contieneClavePrototipo(body)) {
      responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: "Claves de prototipo prohibidas." });
      return true;
    }
    if (typeof body.contenido === "string" && Buffer.byteLength(body.contenido, "utf8") > MAX_BYTES_MIGRACION_MEMORIA) {
      responder(400, {
        ok: false,
        version: versionApi,
        sinGpuLocal: true,
        error: `contenido excede el techo seguro de ${MAX_BYTES_MIGRACION_MEMORIA} bytes (2 MiB).`,
      });
      return true;
    }
    if (
      body.maxHechos !== undefined &&
      (typeof body.maxHechos !== "number" || !Number.isInteger(body.maxHechos) || body.maxHechos < 1 || body.maxHechos > 64)
    ) {
      responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: "maxHechos debe ser entero en [1, 64]." });
      return true;
    }

    const resMig = await importarHistorialExterno(
      {
        formato: body.formato as FormatoHistorialExternoV3,
        contenido: typeof body.contenido === "string" ? body.contenido : "",
        ...(body.soloPrevisualizar !== undefined ? { soloPrevisualizar: body.soloPrevisualizar as boolean } : {}),
        ...(typeof body.maxHechos === "number" ? { maxHechos: body.maxHechos } : {}),
      },
      {
        almacenAce,
        ahora,
        tokensOcultos,
        hashPrevioActual: estadoSoberania.obtenerHashPrevioActual,
        registrarRecibo: estadoSoberania.registrarRecibo,
      },
    );
    if (!resMig.ok) {
      responder(400, { ...resMig, version: versionApi });
      return true;
    }

    const hechosWire = resMig.hechos.map((h, idx) => ({
      ...h,
      id: h.id ?? `prev-${resMig.formato}-${idx + 1}`,
      texto: `${h.entidad} · ${h.atributo}: ${h.valor}`,
      categoria: h.atributo,
      procedencia: `${h.procedencia.formato} · ${h.procedencia.conversacionTitulo}`,
      procedenciaDetalle: h.procedencia,
    }));
    registrarFdrSilencioso("accion-evaluada", {
      ruta: "/api/v3/soberania/migrar-memoria",
      formato: resMig.formato,
      soloPrevisualizar: resMig.soloPrevisualizar,
      extraidos: resMig.extraidos,
      guardados: resMig.guardados,
      neutralizadosInyeccion: resMig.neutralizadosInyeccion,
      secretosRedactados: resMig.secretosRedactados,
    });
    responder(200, { ...resMig, version: versionApi, hechos: hechosWire });
    return true;
  }

  // ── 3. POST /api/v3/soberania/desaprender (Ley Directa 403) ───────────────
  if (pathname === "/api/v3/soberania/desaprender") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responder(403, {
        ok: false,
        version: versionApi,
        sinGpuLocal: true,
        error: "Desaprendizaje de memoria bloqueado en Ley Directa (solo lectura).",
      });
      return true;
    }
    if (contieneClavePrototipo(body)) {
      responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: "Claves de prototipo prohibidas." });
      return true;
    }
    if (body.motivo !== undefined && typeof body.motivo !== "string") {
      responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: "motivo debe ser texto." });
      return true;
    }

    const resDes = await desaprenderConCertificado(
      {
        objetivoId: typeof body.objetivoId === "string" ? body.objetivoId : "",
        ...(typeof body.motivo === "string" ? { motivo: body.motivo } : {}),
      },
      {
        almacenAce,
        ahora,
        tokensOcultos,
        hashPrevioActual: estadoSoberania.obtenerHashPrevioActual,
        registrarRecibo: estadoSoberania.registrarRecibo,
      },
    );
    if (resDes.ok) {
      registrarFdrSilencioso("accion-evaluada", {
        ruta: "/api/v3/soberania/desaprender",
        objetivoId: resDes.objetivoId,
        eliminadoDeMemoria: resDes.eliminadoDeMemoria,
        certificadoId: resDes.certificado?.id ?? null,
      });
    }
    responder(resDes.ok ? 200 : 400, { ...resDes, version: versionApi });
    return true;
  }

  // ── 4. POST /api/v3/soberania/centinela/evaluar (0 GPU local) ─────────────
  if (pathname === "/api/v3/soberania/centinela/evaluar") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (contieneClavePrototipo(body)) {
      responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: "Claves de prototipo prohibidas." });
      return true;
    }
    if (body.sinGpuLocal === false || body.soloNube === false) {
      responder(400, {
        ok: false,
        version: versionApi,
        sinGpuLocal: true,
        error: "Política cero GPU local inquebrantable: sinGpuLocal/soloNube no puede ser false.",
      });
      return true;
    }
    const camposNum = [
      "latenciaMs",
      "latenciaBaseMs",
      "tasaErrorReciente",
      "costoAcumuladoUsd",
      "costoEstimadoPasoUsd",
      "presupuestoMaxUsd",
    ] as const;
    for (const campo of camposNum) {
      if (body[campo] !== undefined && typeof body[campo] !== "number") {
        responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: `Campo '${campo}' debe ser numérico.` });
        return true;
      }
    }
    if (body.textoRespuesta !== undefined && typeof body.textoRespuesta !== "string") {
      responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: "textoRespuesta debe ser texto." });
      return true;
    }
    if (body.trabajoParcialResumen !== undefined && typeof body.trabajoParcialResumen !== "string") {
      responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: "trabajoParcialResumen debe ser texto." });
      return true;
    }

    const resCent = await evaluarCentinelaNubeYPresupuesto(
      {
        proveedor: typeof body.proveedor === "string" ? body.proveedor : "",
        modelo: typeof body.modelo === "string" ? body.modelo : "",
        ...(typeof body.textoRespuesta === "string" ? { textoRespuesta: body.textoRespuesta } : {}),
        ...(typeof body.trabajoParcialResumen === "string" ? { trabajoParcialResumen: body.trabajoParcialResumen } : {}),
        ...(typeof body.latenciaMs === "number" ? { latenciaMs: body.latenciaMs } : {}),
        ...(typeof body.latenciaBaseMs === "number" ? { latenciaBaseMs: body.latenciaBaseMs } : {}),
        ...(typeof body.tasaErrorReciente === "number" ? { tasaErrorReciente: body.tasaErrorReciente } : {}),
        ...(typeof body.costoAcumuladoUsd === "number" ? { costoAcumuladoUsd: body.costoAcumuladoUsd } : {}),
        ...(typeof body.costoEstimadoPasoUsd === "number" ? { costoEstimadoPasoUsd: body.costoEstimadoPasoUsd } : {}),
        ...(typeof body.presupuestoMaxUsd === "number" ? { presupuestoMaxUsd: body.presupuestoMaxUsd } : {}),
      },
      {
        ahora,
        tokensOcultos,
        hashPrevioActual: estadoSoberania.obtenerHashPrevioActual,
        registrarRecibo: estadoSoberania.registrarRecibo,
      },
    );
    if (!resCent.ok || !resCent.reciboSellado) {
      responder(400, {
        ...resCent,
        ok: false,
        error: resCent.error ?? "No se pudo sellar el recibo de centinela con Rust #13.",
        version: versionApi,
      });
      return true;
    }

    if (typeof body.presupuestoMaxUsd === "number") {
      estadoSoberania.actualizarPresupuestoMaxUsd(body.presupuestoMaxUsd);
    }
    if (resCent.derivaDetectada || resCent.negativaDetectada) {
      estadoSoberania.registrarAlertaDeriva({
        id: resCent.reciboSellado?.id ?? `alerta-${ahora().getTime()}`,
        proveedor: resCent.proveedor,
        modelo: resCent.modelo,
        motivo: sanearTextoSoberaniaR33(
          resCent.motivoNegativa ?? resCent.motivoDeriva ?? "Alerta de centinela nube.",
          tokensOcultos,
          200,
        ),
        casaRelevoSugerida: resCent.casaRelevoSugerida,
        enIso: ahora().toISOString(),
      });
    }

    const tarjetaPausaWire = resCent.tarjetaPausa
      ? {
          ...resCent.tarjetaPausa,
          motivo: resCent.tarjetaPausa.porque,
          trabajoParcialPreservado: resCent.tarjetaPausa.preservaTrabajoParcial,
          opciones: ["continuar", "detener"] as const,
          opcionesDetalle: resCent.tarjetaPausa.opciones,
        }
      : null;

    responder(200, { ...resCent, version: versionApi, tarjetaPausa: tarjetaPausaWire });
    return true;
  }

  // ── 5. POST /api/v3/soberania/verificar-cadena (Rust #13) ─────────────────
  if (pathname === "/api/v3/soberania/verificar-cadena") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (contieneClavePrototipo(body)) {
      responder(400, { ok: false, version: versionApi, sinGpuLocal: true, error: "Claves de prototipo prohibidas." });
      return true;
    }
    const modoRaw = body.modo === undefined ? "verificar" : body.modo;
    if (modoRaw !== "verificar" && modoRaw !== "sellar") {
      responder(400, { ok: false, version: versionApi, error: "modo debe ser 'verificar' o 'sellar'." });
      return true;
    }
    let presupuestoMaxUsd: number | undefined;
    if (body.presupuestoMaxUsd !== undefined && body.presupuestoMaxUsd !== null) {
      if (
        typeof body.presupuestoMaxUsd !== "number" ||
        !Number.isFinite(body.presupuestoMaxUsd) ||
        body.presupuestoMaxUsd <= 0 ||
        body.presupuestoMaxUsd > MAX_PRESUPUESTO_USD_CADENA_R33
      ) {
        responder(400, {
          ok: false,
          version: versionApi,
          error: `presupuestoMaxUsd debe ser finito en (0, ${MAX_PRESUPUESTO_USD_CADENA_R33}].`,
        });
        return true;
      }
      presupuestoMaxUsd = body.presupuestoMaxUsd;
    }
    let hashPrevioBase: string | undefined;
    if (body.hashPrevioBase !== undefined) {
      if (typeof body.hashPrevioBase !== "string" || !RE_HEX_64_ESTRICTO.test(body.hashPrevioBase)) {
        responder(400, { ok: false, version: versionApi, error: "hashPrevioBase debe ser SHA-256 hex de 64 caracteres." });
        return true;
      }
      hashPrevioBase = body.hashPrevioBase;
    }
    let recibos: readonly ReciboCadenaRust[];
    if (body.recibos !== undefined) {
      if (!Array.isArray(body.recibos) || body.recibos.length > MAX_RECIBOS_CADENA_R33) {
        responder(400, {
          ok: false,
          version: versionApi,
          error: `recibos debe ser arreglo de 0..${MAX_RECIBOS_CADENA_R33} elementos.`,
        });
        return true;
      }
      recibos = body.recibos as readonly ReciboCadenaRust[];
    } else {
      recibos = estadoSoberania.listarRecibos();
      if (!hashPrevioBase) hashPrevioBase = estadoSoberania.obtenerHashPrevioBase();
    }

    const resCadena = await auditarCadenaRecibosRust({
      modo: modoRaw,
      ...(presupuestoMaxUsd !== undefined ? { presupuestoMaxUsd } : {}),
      ...(hashPrevioBase !== undefined ? { hashPrevioBase } : {}),
      recibos,
    });
    responder(resCadena.ok ? 200 : 400, { ...resCadena, version: versionApi });
    return true;
  }

  return false;
}
