// Esme v4.0.0 — Router HTTP/SSE para el Motor Agéntico Real (`/api/v4/*`).
// Garantías: < 480 L, RBAC (`invitado` 403 en todo, `admin` para bóveda/config, `miembro`/`admin` para chat/hilos/proyectos/artefactos),
// Ley Directa 403 en mutaciones, anti-prototype-pollution, `sinGpuLocal: true`, doble redacción de secretos y AbortController en cierre SSE.

import type http from "node:http";
import type {
  AlmacenConversacionesV4,
  ArchivoProyectoV4,
  ArtefactoV4,
  CategoriaMemoriaV4,
  HiloResumenV4,
  MemoriaPortableV4,
  MensajeV4,
  ProyectoV4,
  TipoArtefactoV4,
} from "../motor-real/almacen-conversaciones-v4.js";
import { esProveedorNubeV4, validarClaveEntradaV4, VERSION_MOTOR_REAL_V4, type BovedaLlavesNubeV4, type EstadoProveedorV4 } from "../motor-real/boveda-llaves-nube.js";
import { ejecutarTurnoAgenteV4, registrarArtefactoV4, type EventoSseV4 } from "../motor-real/bucle-agente-v4.js";
import { inspeccionarDestinoRoamV4, obtenerGestorEjecucionesV4 } from "../motor-real/ejecutor-persistente-v4.js";
import { esModeloApiSeguroV4, probarClaveProveedorV4 } from "../motor-real/streaming-nube-v4.js";
import type { AlmacenArtefactosVivosV3 } from "../organismo/almacen-artefactos-vivos.js";
import { CATALOGO_FRONTERA_13_R34, type EstadoConexionModeloV3, type ModeloCentroV3 } from "../organismo/perfiles-modelos-y-suscripciones.js";
import type { PuenteCasasReales } from "./puente-casas-reales.js";

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const RE_ID_RUTA_V4 = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{1,95}$/;
const RE_ESFUERZO_V4 = /^[a-zA-Z0-9_-]{1,48}$/;
const MAX_BYTES_JSON_V4 = 256 * 1024;
const MAX_BYTES_JSON_LARGO_V4 = 512 * 1024;

function validarModeloYEsfuerzoV4(body: Record<string, unknown>): string | null {
  if (body.modeloId !== undefined && (typeof body.modeloId !== "string" || !esModeloApiSeguroV4(body.modeloId))) {
    return "Campo 'modeloId' inválido o prohibido por política cero GPU local / seguridad.";
  }
  if (
    body.esfuerzoId !== undefined &&
    (typeof body.esfuerzoId !== "string" || !RE_ESFUERZO_V4.test(body.esfuerzoId) || !esModeloApiSeguroV4(body.esfuerzoId))
  ) {
    return "Campo 'esfuerzoId' inválido o prohibido.";
  }
  return null;
}

export interface DependenciasRutasMotorV4 {
  readonly rolActor: "admin" | "miembro" | "invitado";
  readonly tokenBearer: string;
  readonly estaDirectLawActiva: () => boolean;
  readonly responderApiJson: (
    res: http.ServerResponse,
    status: number,
    payload: unknown,
    tokenOculto: string,
    cabecerasExtra?: Record<string, string>,
  ) => void;
  readonly registrarFdrSilencioso: (tipo: "accion-evaluada", datos: Record<string, unknown>) => void;
  readonly bovedaLlavesV4: BovedaLlavesNubeV4;
  readonly almacenV4: AlmacenConversacionesV4;
  readonly almacenArtefactosVivos: AlmacenArtefactosVivosV3;
  readonly puenteCasas?: PuenteCasasReales;
  readonly fetchImpl?: typeof fetch;
  readonly ahora: () => Date;
}

function contieneClavePrototipo(valor: unknown, vistos = new WeakSet<object>(), prof = 0): boolean {
  if (prof > 24 || valor === null || typeof valor !== "object" || vistos.has(valor)) return false;
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) return valor.some((x) => contieneClavePrototipo(x, vistos, prof + 1));
    const obj = valor as Record<string, unknown>;
    return Object.getOwnPropertyNames(obj).some((k) => CLAVES_PROTOTIPO.has(k) || contieneClavePrototipo(obj[k], vistos, prof + 1));
  } finally {
    vistos.delete(valor);
  }
}

function redactarProfundoV4(valor: unknown, tokens: readonly string[], vistos = new WeakSet<object>(), prof = 0): unknown {
  if (prof > 24) return "[PROFUNDIDAD_MAXIMA]";
  if (typeof valor === "string") {
    let out = valor;
    for (const tok of tokens) if (tok.length >= 6 && out.includes(tok)) out = out.split(tok).join("[SECRET_REDACTED]");
    return out;
  }
  if (valor === null || typeof valor !== "object") return valor;
  if (vistos.has(valor)) return "[CICLO]";
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) return valor.map((x) => redactarProfundoV4(x, tokens, vistos, prof + 1));
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      if (!CLAVES_PROTOTIPO.has(k)) out[k] = redactarProfundoV4(v, tokens, vistos, prof + 1);
    }
    return out;
  } finally {
    vistos.delete(valor);
  }
}

async function leerCuerpoJsonV4(
  req: http.IncomingMessage,
  maxBytes: number,
): Promise<{ readonly ok: true; readonly datos: Record<string, unknown> } | { readonly ok: false; readonly codigo: number; readonly error: string }> {
  const ct = typeof req.headers["content-type"] === "string" ? req.headers["content-type"].toLowerCase() : "";
  if (!ct.includes("application/json")) return { ok: false, codigo: 415, error: "Content-Type debe ser application/json." };
  const trozos: Buffer[] = [];
  let bytes = 0;
  try {
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buf.byteLength;
      if (bytes > maxBytes) return { ok: false, codigo: 413, error: `Cuerpo excede límite de ${maxBytes} bytes.` };
      trozos.push(buf);
    }
  } catch {
    return { ok: false, codigo: 400, error: "Error leyendo cuerpo HTTP." };
  }
  const crudo = Buffer.concat(trozos).toString("utf8").trim();
  if (!crudo) return { ok: true, datos: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(crudo);
  } catch {
    return { ok: false, codigo: 400, error: "JSON inválido." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, codigo: 400, error: "El cuerpo JSON debe ser un objeto." };
  }
  if (contieneClavePrototipo(parsed)) return { ok: false, codigo: 400, error: "Claves de prototipo prohibidas." };
  const obj = parsed as Record<string, unknown>;
  if (obj.sinGpuLocal === false || obj.soloNube === false) {
    return { ok: false, codigo: 400, error: "Política cero GPU local inquebrantable: sinGpuLocal/soloNube no puede ser false." };
  }
  return { ok: true, datos: obj };
}

function proyectarModelosV4(proveedores: readonly EstadoProveedorV4[]): readonly ModeloCentroV3[] {
  const mapa = new Map<string, EstadoProveedorV4>(proveedores.map((p) => [p.proveedor, p]));
  const total = proveedores.filter((p) => p.configurada).length;
  return CATALOGO_FRONTERA_13_R34.map((m) => {
    if (m.casa === "esme") {
      const estadoConexion: EstadoConexionModeloV3 = total > 0 ? "api-conectada" : "sin-conectar";
      return { ...m, estadoConexion, etiquetaAcceso: total > 0 ? `Auto · ${total} proveedor${total === 1 ? "" : "es"}` : "Sin conectar" };
    }
    const est = mapa.get(m.casa);
    if (!est || !est.configurada) return { ...m, estadoConexion: "sin-conectar", etiquetaAcceso: "Sin conectar" };
    if (est.origen === "cli") return { ...m, estadoConexion: "suscripcion-activa", etiquetaAcceso: "CLI oficial" };
    return { ...m, estadoConexion: "api-conectada", etiquetaAcceso: est.origen === "boveda" ? "Bóveda cifrada" : "API entorno" };
  });
}

const proyectarHiloV4 = (h: HiloResumenV4): Record<string, unknown> => ({ ...h, creadaEnIso: h.creadoEn, actualizadaEnIso: h.actualizadoEn });
const proyectarProyectoV4 = (p: ProyectoV4): Record<string, unknown> => ({ ...p, actualizadaEnIso: p.actualizadoEn });
const proyectarArtefactoV4 = (a: ArtefactoV4): Record<string, unknown> => ({ ...a, creadoEnIso: a.creadoEn });
const proyectarMemoriaV4 = (m: MemoriaPortableV4): Record<string, unknown> => ({ ...m, creadaEnIso: m.creadoEn, actualizadaEnIso: m.actualizadoEn });
const proyectarMensajeV4 = (m: MensajeV4, mapaArt: ReadonlyMap<string, ArtefactoV4>): Record<string, unknown> => {
  const art = m.artefactoId ? mapaArt.get(m.artefactoId) : undefined;
  return {
    ...m,
    creadoEnIso: m.creadoEn,
    ...(m.herramientas ? { herramientas: m.herramientas.map((h) => ({ ...h, estado: h.ok ? "ok" : "error" })) } : {}),
    ...(art ? { artefacto: proyectarArtefactoV4(art) } : {}),
  };
};

function parsearArchivosAdjuntos(raw: unknown): readonly ArchivoProyectoV4[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ArchivoProyectoV4[] = [];
  for (const item of raw.slice(0, 24)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.nombre === "string" && typeof obj.contenido === "string") out.push({ nombre: obj.nombre, contenido: obj.contenido });
  }
  return out;
}

function decodificarIdRuta(seg: string): string | null {
  try {
    const dec = decodeURIComponent(seg);
    return RE_ID_RUTA_V4.test(dec) ? dec : null;
  } catch {
    return null;
  }
}

/** Despacha todo el contrato `/api/v4/*` (bóveda AES-256-GCM, SQLite conversaciones/proyectos/artefactos y streaming agéntico SSE). */
export async function manejarRutasMotorV4(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  pathname: string,
  deps: DependenciasRutasMotorV4,
): Promise<boolean> {
  if (pathname !== "/api/v4" && !pathname.startsWith("/api/v4/")) return false;

  const metodo = (req.method ?? "GET").toUpperCase();
  const {
    rolActor, tokenBearer, estaDirectLawActiva, responderApiJson, registrarFdrSilencioso,
    bovedaLlavesV4, almacenV4, almacenArtefactosVivos, puenteCasas, fetchImpl, ahora,
  } = deps;
  const auth = typeof req.headers.authorization === "string" ? req.headers.authorization.trim() : "";
  const tokenPeticion = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const obtenerTokensOcultos = (): readonly string[] =>
    [tokenBearer, tokenPeticion, ...bovedaLlavesV4.listarTokensOcultos()].filter((t) => t.length >= 6);
  const fin = (status: number, payload: unknown, extra?: Record<string, string>): true => {
    responderApiJson(res, status, redactarProfundoV4(payload, obtenerTokensOcultos()), tokenBearer, extra);
    return true;
  };
  const err = (status: number, mensaje: string, extra?: Record<string, string>): true =>
    fin(status, { ok: false, sinGpuLocal: true, error: mensaje }, extra);

  // 1. RBAC fail-closed (`invitado` prohibido en todo `/api/v4/*`; `claves` y `config` exclusivos de `admin`)
  if (rolActor === "invitado") return err(403, `RBAC: rol «invitado» no autorizado en ${metodo} ${pathname}.`);
  const esRutaAdmin = pathname === "/api/v4/claves" || pathname.startsWith("/api/v4/claves/") || pathname === "/api/v4/config";
  if (esRutaAdmin && rolActor !== "admin") return err(403, `RBAC: solo «admin» puede gestionar ${pathname}.`);

  // 2. Ley Directa fail-closed en todas las mutaciones (POST/PATCH/DELETE)
  if (metodo !== "GET" && estaDirectLawActiva()) return err(403, "Mutación bloqueada en Ley Directa (solo lectura).");

  const exigirMetodo = (permitidos: readonly string[]): boolean => {
    if (permitidos.includes(metodo)) return true;
    err(405, `Método ${metodo} no permitido.`, { Allow: permitidos.join(", ") });
    return false;
  };
  const leerJson = async (maxBytes = MAX_BYTES_JSON_V4): Promise<Record<string, unknown> | null> => {
    const r = await leerCuerpoJsonV4(req, maxBytes);
    if (!r.ok) { err(r.codigo, r.error); return null; }
    return r.datos;
  };

  // GET /api/v4/estado
  if (pathname === "/api/v4/estado") {
    if (!exigirMetodo(["GET"])) return true;
    const proveedores = bovedaLlavesV4.listarEstadosProveedores();
    return fin(200, {
      ok: true, version: VERSION_MOTOR_REAL_V4, sinGpuLocal: true, proveedores,
      modelos: proyectarModelosV4(proveedores), totalConectados: proveedores.filter((p) => p.configurada).length,
      gasto: almacenV4.obtenerResumenGasto(), conteos: almacenV4.obtenerConteos(),
    });
  }

  // POST /api/v4/claves
  if (pathname === "/api/v4/claves") {
    if (!exigirMetodo(["POST"])) return true;
    const body = await leerJson();
    if (!body) return true;
    const r = bovedaLlavesV4.guardarClave(body.proveedor, body.clave);
    if (!r.ok) return err(400, r.error);
    registrarFdrSilencioso("accion-evaluada", { ruta: "/api/v4/claves", proveedor: r.proveedor, huellaUltimos4: r.huellaUltimos4 });
    return fin(200, { ...r, sinGpuLocal: true });
  }

  // POST /api/v4/claves/probar
  if (pathname === "/api/v4/claves/probar") {
    if (!exigirMetodo(["POST"])) return true;
    const body = await leerJson();
    if (!body) return true;
    if (!esProveedorNubeV4(body.proveedor)) return err(400, "Proveedor nube no soportado.");
    let claveDirecta: string | null = null;
    if (body.clave !== undefined) {
      const vClave = validarClaveEntradaV4(body.clave);
      if (!vClave.ok) return err(400, vClave.error);
      claveDirecta = vClave.limpia;
    }
    const clave = claveDirecta ?? bovedaLlavesV4.resolverCredencial(body.proveedor).clave;
    if (!clave) return fin(200, { ok: false, proveedor: body.proveedor, latenciaMs: 0, detalle: `No hay clave API configurada para ${body.proveedor}.` });
    const rPrueba = await probarClaveProveedorV4({ proveedor: body.proveedor, clave, fetchImpl });
    responderApiJson(res, 200, redactarProfundoV4(rPrueba, [...obtenerTokensOcultos(), ...(claveDirecta ? [claveDirecta] : [])]), tokenBearer);
    return true;
  }

  // DELETE /api/v4/claves/:proveedor
  const mClaveDel = /^\/api\/v4\/claves\/([^/]+)$/.exec(pathname);
  if (mClaveDel) {
    if (!exigirMetodo(["DELETE"])) return true;
    const rDel = bovedaLlavesV4.eliminarClave(decodificarIdRuta(mClaveDel[1] ?? ""));
    if (!rDel.ok) return err(400, rDel.error);
    registrarFdrSilencioso("accion-evaluada", { ruta: "/api/v4/claves", accion: "eliminar", proveedor: rDel.proveedor });
    return fin(200, { ...rDel, sinGpuLocal: true });
  }

  // PATCH /api/v4/config
  if (pathname === "/api/v4/config") {
    if (!exigirMetodo(["PATCH"])) return true;
    const body = await leerJson();
    if (!body) return true;
    if (body.limiteDiarioUsd !== undefined && typeof body.limiteDiarioUsd !== "number") return err(400, "limiteDiarioUsd debe ser numérico.");
    if (body.limiteMensualUsd !== undefined && typeof body.limiteMensualUsd !== "number") return err(400, "limiteMensualUsd debe ser numérico.");
    const rCfg = almacenV4.actualizarLimitesGasto({
      ...(typeof body.limiteDiarioUsd === "number" ? { limiteDiarioUsd: body.limiteDiarioUsd } : {}),
      ...(typeof body.limiteMensualUsd === "number" ? { limiteMensualUsd: body.limiteMensualUsd } : {}),
    });
    return rCfg.ok ? fin(200, { ok: true, sinGpuLocal: true, gasto: rCfg.gasto }) : err(400, rCfg.error);
  }

  // GET / POST /api/v4/hilos
  if (pathname === "/api/v4/hilos") {
    if (!exigirMetodo(["GET", "POST"])) return true;
    if (metodo === "GET") {
      const q = parsedUrl.searchParams.get("q") ?? undefined;
      const proyectoId = parsedUrl.searchParams.get("proyectoId") ?? undefined;
      return fin(200, { ok: true, hilos: almacenV4.listarHilos({ q, proyectoId }).map(proyectarHiloV4) });
    }
    const body = await leerJson();
    if (!body) return true;
    const errMod = validarModeloYEsfuerzoV4(body);
    if (errMod) return err(400, errMod);
    const hilo = almacenV4.crearHilo({
      ...(typeof body.titulo === "string" ? { titulo: body.titulo } : {}),
      ...(typeof body.proyectoId === "string" || body.proyectoId === null ? { proyectoId: body.proyectoId } : {}),
      ...(typeof body.padreHiloId === "string" || body.padreHiloId === null ? { padreHiloId: body.padreHiloId } : {}),
      ...(typeof body.modeloId === "string" ? { modeloId: body.modeloId } : {}),
      ...(typeof body.esfuerzoId === "string" ? { esfuerzoId: body.esfuerzoId } : {}),
    });
    return fin(200, { ok: true, hilo: proyectarHiloV4(hilo) });
  }

  // POST /api/v4/hilos/:id/ramificar
  const mRam = /^\/api\/v4\/hilos\/([^/]+)\/ramificar$/.exec(pathname);
  if (mRam) {
    if (!exigirMetodo(["POST"])) return true;
    const id = decodificarIdRuta(mRam[1] ?? "");
    if (!id) return err(400, "Identificador de hilo inválido.");
    const body = await leerJson();
    if (!body) return true;
    if (typeof body.hastaMensajeId !== "string" || !body.hastaMensajeId.trim()) return err(400, "Campo 'hastaMensajeId' requerido.");
    const rRam = almacenV4.ramificarHilo(id, body.hastaMensajeId.trim());
    if (!rRam.ok) return err(404, rRam.error);
    const mapaArt = new Map(almacenV4.listarArtefactos().map((a) => [a.id, a]));
    return fin(200, { ok: true, hilo: proyectarHiloV4(rRam.hilo), mensajes: rRam.mensajes.map((m) => proyectarMensajeV4(m, mapaArt)) });
  }

  // GET / PATCH / DELETE /api/v4/hilos/:id
  const mHilo = /^\/api\/v4\/hilos\/([^/]+)$/.exec(pathname);
  if (mHilo) {
    if (!exigirMetodo(["GET", "PATCH", "DELETE"])) return true;
    const id = decodificarIdRuta(mHilo[1] ?? "");
    if (!id) return err(400, "Identificador de hilo inválido.");
    if (metodo === "GET") {
      const hilo = almacenV4.obtenerHilo(id);
      if (!hilo) return err(404, "Hilo no encontrado.");
      const mapaArt = new Map(almacenV4.listarArtefactos().map((a) => [a.id, a]));
      return fin(200, { ok: true, hilo: proyectarHiloV4(hilo), mensajes: almacenV4.listarMensajes(id).map((m) => proyectarMensajeV4(m, mapaArt)) });
    }
    if (metodo === "PATCH") {
      const body = await leerJson();
      if (!body) return true;
      const errMod = validarModeloYEsfuerzoV4(body);
      if (errMod) return err(400, errMod);
      const hilo = almacenV4.actualizarHilo(id, {
        ...(typeof body.titulo === "string" ? { titulo: body.titulo } : {}),
        ...(typeof body.proyectoId === "string" || body.proyectoId === null ? { proyectoId: body.proyectoId } : {}),
        ...(typeof body.modeloId === "string" ? { modeloId: body.modeloId } : {}),
        ...(typeof body.esfuerzoId === "string" ? { esfuerzoId: body.esfuerzoId } : {}),
      });
      return hilo ? fin(200, { ok: true, hilo: proyectarHiloV4(hilo) }) : err(404, "Hilo no encontrado.");
    }
    return almacenV4.eliminarHilo(id) ? fin(200, { ok: true, id }) : err(404, "Hilo no encontrado.");
  }

  // GET / POST /api/v4/proyectos
  if (pathname === "/api/v4/proyectos") {
    if (!exigirMetodo(["GET", "POST"])) return true;
    if (metodo === "GET") return fin(200, { ok: true, proyectos: almacenV4.listarProyectos().map(proyectarProyectoV4) });
    const body = await leerJson(MAX_BYTES_JSON_LARGO_V4);
    if (!body) return true;
    if (typeof body.nombre !== "string" || !body.nombre.trim()) return err(400, "Campo 'nombre' requerido.");
    const rProy = almacenV4.crearProyecto({
      nombre: body.nombre,
      ...(typeof body.descripcion === "string" ? { descripcion: body.descripcion } : {}),
      ...(typeof body.instrucciones === "string" ? { instrucciones: body.instrucciones } : {}),
      ...(body.archivos !== undefined ? { archivos: parsearArchivosAdjuntos(body.archivos) } : {}),
    });
    return rProy.ok ? fin(200, { ok: true, proyecto: proyectarProyectoV4(rProy.proyecto) }) : err(400, rProy.error);
  }

  // PATCH / DELETE /api/v4/proyectos/:id
  const mProy = /^\/api\/v4\/proyectos\/([^/]+)$/.exec(pathname);
  if (mProy) {
    if (!exigirMetodo(["PATCH", "DELETE"])) return true;
    const id = decodificarIdRuta(mProy[1] ?? "");
    if (!id) return err(400, "Identificador de proyecto inválido.");
    if (metodo === "PATCH") {
      const body = await leerJson(MAX_BYTES_JSON_LARGO_V4);
      if (!body) return true;
      const rUpd = almacenV4.actualizarProyecto(id, {
        ...(typeof body.nombre === "string" ? { nombre: body.nombre } : {}),
        ...(typeof body.descripcion === "string" ? { descripcion: body.descripcion } : {}),
        ...(typeof body.instrucciones === "string" ? { instrucciones: body.instrucciones } : {}),
        ...(body.archivos !== undefined ? { archivos: parsearArchivosAdjuntos(body.archivos) } : {}),
      });
      return rUpd.ok ? fin(200, { ok: true, proyecto: proyectarProyectoV4(rUpd.proyecto) }) : err(/no encontrado/i.test(rUpd.error) ? 404 : 400, rUpd.error);
    }
    return almacenV4.eliminarProyecto(id) ? fin(200, { ok: true, id }) : err(404, "Proyecto no encontrado.");
  }

  // GET /api/v4/artefactos & POST /api/v4/artefactos/registrar
  if (pathname === "/api/v4/artefactos") {
    if (!exigirMetodo(["GET"])) return true;
    const hiloId = parsedUrl.searchParams.get("hiloId") ?? undefined;
    return fin(200, { ok: true, artefactos: almacenV4.listarArtefactos(hiloId).map(proyectarArtefactoV4) });
  }
  if (pathname === "/api/v4/artefactos/registrar") {
    if (!exigirMetodo(["POST"])) return true;
    const body = await leerJson(MAX_BYTES_JSON_LARGO_V4);
    if (!body) return true;
    if (
      body.versionBase !== undefined &&
      (typeof body.versionBase !== "number" || !Number.isInteger(body.versionBase) || body.versionBase < 1 || body.versionBase > 1_000)
    ) {
      return err(400, "Campo 'versionBase' debe ser entero en [1, 1000].");
    }
    const rArt = registrarArtefactoV4(
      {
        titulo: typeof body.titulo === "string" ? body.titulo : "",
        tipo: body.tipo as TipoArtefactoV4,
        ...(typeof body.lenguaje === "string" ? { lenguaje: body.lenguaje } : {}),
        codigo: typeof body.codigo === "string" ? body.codigo : "",
        ...(typeof body.hiloId === "string" || body.hiloId === null ? { hiloId: body.hiloId } : {}),
        ...(typeof body.versionBase === "number" ? { versionBase: body.versionBase } : {}),
      },
      { almacen: almacenV4, almacenArtefactos: almacenArtefactosVivos, boveda: bovedaLlavesV4, ahora },
    );
    return rArt.ok ? fin(200, { ok: true, sinGpuLocal: true, artefacto: proyectarArtefactoV4(rArt.artefacto) }) : err(400, rArt.error);
  }

  // GET / POST /api/v4/memorias y PATCH / DELETE /api/v4/memorias/:id (Memoria Portable Multi-Modelo)
  if (pathname === "/api/v4/memorias") {
    if (!exigirMetodo(["GET", "POST"])) return true;
    if (metodo === "GET") {
      const proyectoId = parsedUrl.searchParams.get("proyectoId") ?? undefined;
      const soloActivas = parsedUrl.searchParams.get("soloActivas") === "1";
      return fin(200, { ok: true, memorias: almacenV4.listarMemorias({ proyectoId, soloActivas }).map(proyectarMemoriaV4) });
    }
    const body = await leerJson();
    if (!body) return true;
    if (typeof body.contenido !== "string" || !body.contenido.trim()) return err(400, "Campo 'contenido' requerido.");
    const rMem = almacenV4.guardarMemoria({
      contenido: body.contenido,
      ...(typeof body.categoria === "string" ? { categoria: body.categoria as CategoriaMemoriaV4 } : {}),
      ...(typeof body.proyectoId === "string" || body.proyectoId === null ? { proyectoId: body.proyectoId } : {}),
      ...(typeof body.origenModelo === "string" ? { origenModelo: body.origenModelo } : {}),
    });
    return rMem.ok ? fin(200, { ok: true, sinGpuLocal: true, memoria: proyectarMemoriaV4(rMem.memoria) }) : err(400, rMem.error);
  }

  const mMem = /^\/api\/v4\/memorias\/([^/]+)$/.exec(pathname);
  if (mMem) {
    if (!exigirMetodo(["PATCH", "DELETE"])) return true;
    const id = decodificarIdRuta(mMem[1] ?? "");
    if (!id) return err(400, "Identificador de memoria inválido.");
    if (metodo === "PATCH") {
      const body = await leerJson();
      if (!body) return true;
      const rUpd = almacenV4.actualizarMemoria(id, {
        ...(typeof body.activa === "boolean" ? { activa: body.activa } : {}),
        ...(typeof body.contenido === "string" ? { contenido: body.contenido } : {}),
        ...(typeof body.categoria === "string" ? { categoria: body.categoria as CategoriaMemoriaV4 } : {}),
      });
      return rUpd.ok ? fin(200, { ok: true, memoria: proyectarMemoriaV4(rUpd.memoria) }) : err(/no encontrada/i.test(rUpd.error) ? 404 : 400, rUpd.error);
    }
    return almacenV4.eliminarMemoria(id) ? fin(200, { ok: true, id }) : err(404, "Nota de memoria no encontrada.");
  }

  // POST /api/v4/roam/inspeccionar (Super-Navegador Espacial anti-SSRF)
  if (pathname === "/api/v4/roam/inspeccionar") {
    if (!exigirMetodo(["POST"])) return true;
    const body = await leerJson();
    if (!body) return true;
    const entrada = typeof body.entrada === "string" ? body.entrada : typeof body.url === "string" ? body.url : "";
    if (!entrada.trim()) return err(400, "Campo 'entrada' o 'url' requerido.");
    const rRoam = await inspeccionarDestinoRoamV4(entrada, { fetchImpl, tokensOcultos: obtenerTokensOcultos() });
    return rRoam.ok ? fin(200, { ok: true, sinGpuLocal: true, nodo: rRoam }) : err(400, rRoam.error);
  }

  // GET / POST /api/v4/ejecuciones (Ejecutor persistente en Faro)
  const gestorEjec = obtenerGestorEjecucionesV4(almacenV4);
  if (pathname === "/api/v4/ejecuciones") {
    if (!exigirMetodo(["GET", "POST"])) return true;
    if (metodo === "GET") return fin(200, { ok: true, sinGpuLocal: true, ejecuciones: gestorEjec.listar() });
    const body = await leerJson(MAX_BYTES_JSON_LARGO_V4);
    if (!body) return true;
    if (typeof body.mensaje !== "string" || !body.mensaje.trim()) return err(400, "Campo 'mensaje' requerido y no vacío.");
    const errMod = validarModeloYEsfuerzoV4(body);
    if (errMod) return err(400, errMod);
    const lanzada = gestorEjec.iniciar(
      {
        ...(typeof body.hiloId === "string" && body.hiloId.trim() ? { hiloId: body.hiloId.trim() } : {}),
        mensaje: body.mensaje,
        ...(typeof body.modeloId === "string" && body.modeloId.trim() ? { modeloId: body.modeloId.trim() } : {}),
        ...(typeof body.esfuerzoId === "string" && body.esfuerzoId.trim() ? { esfuerzoId: body.esfuerzoId.trim() } : {}),
        ...(typeof body.proyectoId === "string" && body.proyectoId.trim() ? { proyectoId: body.proyectoId.trim() } : {}),
        ...(typeof body.habilitarWeb === "boolean" ? { habilitarWeb: body.habilitarWeb } : {}),
        ...(typeof body.soloComparar === "boolean" ? { soloComparar: body.soloComparar } : {}),
        ...(body.adjuntos !== undefined ? { adjuntos: parsearArchivosAdjuntos(body.adjuntos) } : {}),
      },
      { boveda: bovedaLlavesV4, almacen: almacenV4, almacenArtefactos: almacenArtefactosVivos, puenteCasas, fetchImpl, ahora },
      ejecutarTurnoAgenteV4,
    );
    return fin(202, { ok: true, sinGpuLocal: true, ejecucion: lanzada.resumen });
  }

  // POST /api/v4/ejecuciones/:id/steer (Redirección en vivo sin abortar)
  const mEjecSteer = /^\/api\/v4\/ejecuciones\/([^/]+)\/steer$/.exec(pathname);
  if (mEjecSteer) {
    if (!exigirMetodo(["POST"])) return true;
    const id = decodificarIdRuta(mEjecSteer[1] ?? "");
    if (!id) return err(400, "Identificador de ejecución inválido.");
    const body = await leerJson();
    if (!body) return true;
    if (typeof body.instruccion !== "string" || !body.instruccion.trim()) return err(400, "Campo 'instruccion' requerido.");
    const rSt = gestorEjec.inyectarSteer(id, body.instruccion, obtenerTokensOcultos());
    return rSt.ok ? fin(200, { ok: true, sinGpuLocal: true, pendientes: rSt.pendientes, ejecucion: rSt.resumen }) : err(/no encontrada/i.test(rSt.error) ? 404 : 400, rSt.error);
  }

  // POST /api/v4/ejecuciones/:id/detener
  const mEjecDet = /^\/api\/v4\/ejecuciones\/([^/]+)\/detener$/.exec(pathname);
  if (mEjecDet) {
    if (!exigirMetodo(["POST"])) return true;
    const id = decodificarIdRuta(mEjecDet[1] ?? "");
    if (!id) return err(400, "Identificador de ejecución inválido.");
    const rDet = gestorEjec.detener(id);
    return rDet.ok ? fin(200, { ok: true, sinGpuLocal: true, ejecucion: rDet.resumen }) : err(404, rDet.error);
  }

  // GET /api/v4/ejecuciones/:id/stream?desde=N (Reconexión SSE sin abortar el job en Faro al cerrar cliente)
  const mEjecStream = /^\/api\/v4\/ejecuciones\/([^/]+)\/stream$/.exec(pathname);
  if (mEjecStream) {
    if (!exigirMetodo(["GET"])) return true;
    const id = decodificarIdRuta(mEjecStream[1] ?? "");
    if (!id) return err(400, "Identificador de ejecución inválido.");
    const desde = Number(parsedUrl.searchParams.get("desde") ?? "0") || 0;
    const actual = gestorEjec.obtener(id);
    if (!actual) return err(404, "Ejecución no encontrada.");
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "X-Content-Type-Options": "nosniff",
    });
    res.flushHeaders?.();
    await new Promise<void>((resolve) => {
      let terminado = false;
      const cerrar = () => {
        if (terminado) return;
        terminado = true;
        susc.ok && susc.cancelar();
        res.off("close", cerrar);
        if (!res.writableEnded) res.end();
        resolve();
      };
      const susc = gestorEjec.suscribir(id, desde, (evNum) => {
        if (res.writableEnded || res.destroyed) { cerrar(); return; }
        const datos = evNum.evento.evento === "artefacto" ? { artefacto: proyectarArtefactoV4(evNum.evento.datos.artefacto) } : evNum.evento.datos;
        res.write(`id: ${evNum.seq}\nevent: ${evNum.evento.evento}\ndata: ${JSON.stringify(redactarProfundoV4(datos, obtenerTokensOcultos()))}\n\n`);
        if (evNum.evento.evento === "fin") cerrar();
      });
      if (!susc.ok || susc.yaTerminada) { cerrar(); return; }
      res.on("close", cerrar);
    });
    return true;
  }

  // POST /api/v4/chat/stream (SSE Agéntico Real + AbortController)
  if (pathname === "/api/v4/chat/stream") {
    if (!exigirMetodo(["POST"])) return true;
    const body = await leerJson(MAX_BYTES_JSON_LARGO_V4);
    if (!body) return true;
    if (typeof body.mensaje !== "string" || !body.mensaje.trim()) return err(400, "Campo 'mensaje' requerido y no vacío.");
    const errMod = validarModeloYEsfuerzoV4(body);
    if (errMod) return err(400, errMod);

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "X-Content-Type-Options": "nosniff",
    });
    res.flushHeaders?.();

    const abortador = new AbortController();
    const abortar = (): void => { if (!abortador.signal.aborted) abortador.abort(); };
    const alCerrarRes = (): void => { if (!res.writableEnded) abortar(); };
    const alCerrarReq = (): void => { if (!req.complete) abortar(); };
    res.on("close", alCerrarRes);
    req.on("aborted", abortar);
    req.on("close", alCerrarReq);

    const emitir = (ev: EventoSseV4): void => {
      if (res.writableEnded || res.destroyed) return;
      const datos = ev.evento === "artefacto" ? { artefacto: proyectarArtefactoV4(ev.datos.artefacto) } : ev.datos;
      res.write(`event: ${ev.evento}\ndata: ${JSON.stringify(redactarProfundoV4(datos, obtenerTokensOcultos()))}\n\n`);
    };

    try {
      await ejecutarTurnoAgenteV4(
        {
          ...(typeof body.hiloId === "string" && body.hiloId.trim() ? { hiloId: body.hiloId.trim() } : {}),
          mensaje: body.mensaje,
          ...(typeof body.modeloId === "string" && body.modeloId.trim() ? { modeloId: body.modeloId.trim() } : {}),
          ...(typeof body.esfuerzoId === "string" && body.esfuerzoId.trim() ? { esfuerzoId: body.esfuerzoId.trim() } : {}),
          ...(typeof body.proyectoId === "string" && body.proyectoId.trim() ? { proyectoId: body.proyectoId.trim() } : {}),
          ...(typeof body.habilitarWeb === "boolean" ? { habilitarWeb: body.habilitarWeb } : {}),
          ...(typeof body.soloComparar === "boolean" ? { soloComparar: body.soloComparar } : {}),
          ...(body.adjuntos !== undefined ? { adjuntos: parsearArchivosAdjuntos(body.adjuntos) } : {}),
          signal: abortador.signal,
          onEvento: emitir,
        },
        { boveda: bovedaLlavesV4, almacen: almacenV4, almacenArtefactos: almacenArtefactosVivos, puenteCasas, fetchImpl, ahora },
      );
    } finally {
      res.off("close", alCerrarRes);
      req.off("aborted", abortar);
      req.off("close", alCerrarReq);
      if (!res.writableEnded) res.end();
    }
    return true;
  }

  return err(404, `Endpoint no encontrado en /api/v4: ${pathname}`);
}
