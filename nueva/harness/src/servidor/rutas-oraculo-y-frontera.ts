// Ronda 23 — Router modular de Oráculo QuickJS-WASM, Superación Recursiva, Constelación Multi-Salto,
// Autodiagnóstico de Frontera y Tienda Privada Viva (`v3.23.0`).
// Extraído de `api-estudio-vivo.ts` para reducir tamaño del monolito y mantener rutas limpias con RBAC y Ley Directa.
import type http from "node:http";
import type { ActorEmpresa } from "../equipo/cuentas-empresa.js";
import type { GestorPlantillasVivas } from "../plantillas/motor-plantillas-vivas.js";
import { diagnosticarFronteraYAutocritica } from "../organismo/autodiagnostico-frontera.js";
import { ejecutarAutoevolucionReal } from "../organismo/autoevolucion-benchmark.js";
import {
  construirConstelacionEspacio,
  ejecutarInvestigacionMultisalto,
} from "../organismo/constelacion-y-multisalto.js";
import {
  ejecutarWasmMultiarchivo,
  verificarQuickJsWasmDisponible,
  type PruebaWasmEntrada,
} from "../organismo/ejecutor-wasm-multiarchivo.js";
import {
  detectarCapacidadesPoliglotas,
  ejecutarEnSandboxPoliglota,
  type LenguajePoliglotaV3,
  type PruebaPoliglotaV3,
} from "../organismo/ejecutor-poliglota-sandbox.js";
import {
  ejecutarRazonamientoProfundo,
  type SolicitudRazonamientoProfundoV3,
} from "../organismo/motor-razonamiento-profundo.js";
import {
  MAX_HISTORIAL_SUPERACION,
  ejecutarCicloSuperacion,
  type PuertoMenteSuperacion,
  type RespuestaSuperacionV3,
} from "../organismo/motor-superacion-recursiva.js";
import { resumenPlaybookAce } from "../organismo/playbook-ace-vivo.js";
import { descubrirMotoresRealesHost } from "../organismo/puente-motores-universales.js";
import type { GestorTiendaVivaEmpresa, SolicitudPublicarTiendaV3 } from "../tienda/catalogo-vivo-empresa.js";
import {
  redactarSecretosPuenteCasas,
  type PuenteCasasReales,
} from "./puente-casas-reales.js";

export interface EntradaHistorialSuperacionV3 {
  readonly propietarioId: string;
  readonly ciclo: RespuestaSuperacionV3;
}

export interface DependenciasRutasOraculoYFrontera {
  readonly req?: http.IncomingMessage;
  readonly versionApi: string;
  readonly tokenBearer: string;
  readonly actorActual: ActorEmpresa;
  readonly estaDirectLawActiva: () => boolean;
  readonly exigirGet: () => boolean;
  readonly exigirPostJson: () => Promise<Record<string, unknown> | null>;
  readonly responderApiJson: (
    res: http.ServerResponse,
    status: number,
    payload: unknown,
    tokenOculto: string,
  ) => void;
  readonly emitirEventoSse: (
    tipo: "chat-paso",
    datos: unknown,
    alcance?: { readonly destinatarioActorId?: string; readonly incluirAdmin?: boolean },
  ) => void;
  readonly registrarFdrSilencioso: (tipo: "accion-evaluada", datos: Record<string, unknown>) => void;
  readonly menteViva: PuertoMenteSuperacion;
  readonly puenteCasas: PuenteCasasReales;
  readonly gestorPlantillas: GestorPlantillasVivas;
  readonly gestorTiendaViva: GestorTiendaVivaEmpresa;
  readonly historialSuperacion: EntradaHistorialSuperacionV3[];
  readonly ahora: () => Date;
}

/**
 * Maneja las rutas modulares `v3.23.0`:
 * - `GET  /api/v3/superar/historial`
 * - `GET  /api/v3/organismo/autodiagnostico`
 * - `GET  /api/v3/mente/constelacion`
 * - `GET  /api/v3/tienda/estado-vivo`
 * - `POST /api/v3/superar`
 * - `POST /api/v3/superar/multisalto`
 * - `POST /api/v3/oraculo/ejecutar`
 * - `POST /api/v3/tienda/publicar`
 * - `POST /api/v3/tienda/sincronizar`
 * - `POST /api/v3/tienda/visibilidad` (solo admin)
 */
export async function manejarRutasOraculoYFrontera(
  pathname: string,
  res: http.ServerResponse,
  deps: DependenciasRutasOraculoYFrontera,
): Promise<boolean> {
  const {
    req,
    versionApi,
    tokenBearer,
    actorActual,
    estaDirectLawActiva,
    exigirGet,
    exigirPostJson,
    responderApiJson,
    emitirEventoSse,
    registrarFdrSilencioso,
    menteViva,
    puenteCasas,
    gestorPlantillas,
    gestorTiendaViva,
    historialSuperacion,
    ahora,
  } = deps;

  if (pathname === "/api/v3/superar/historial") {
    if (!exigirGet()) return true;
    const visibles = historialSuperacion
      .filter((e) => actorActual.rol === "admin" || e.propietarioId === actorActual.id)
      .slice(0, MAX_HISTORIAL_SUPERACION)
      .map((e) => e.ciclo);
    responderApiJson(
      res,
      200,
      { ok: true, version: versionApi, total: visibles.length, ciclos: visibles },
      tokenBearer,
    );
    return true;
  }

  if (pathname === "/api/v3/organismo/autodiagnostico") {
    if (!exigirGet()) return true;
    const informe = await diagnosticarFronteraYAutocritica({
      detectarClis: () => puenteCasas.detectarClis(),
    });
    responderApiJson(res, 200, informe, tokenBearer);
    return true;
  }

  if (pathname === "/api/v3/mente/constelacion") {
    if (!exigirGet()) return true;
    const [estadoTienda, wasmActivo, grafoMente] = await Promise.all([
      gestorTiendaViva.obtenerEstado(),
      verificarQuickJsWasmDisponible(),
      Promise.resolve(menteViva.obtenerGrafo()),
    ]);
    const constelacion = construirConstelacionEspacio({
      clis: puenteCasas.detectarClis(),
      recuerdosActivos: grafoMente.nodos.filter((n) => !n.reemplazadoEn).length,
      estadoPlantillas: gestorPlantillas.obtenerEstado(),
      totalActivosTienda: estadoTienda.totalActivosOficialesEd25519 + estadoTienda.totalPublicacionesPropias,
      totalCatalogoIndexado: estadoTienda.totalUnificado,
      visibilidadTienda: estadoTienda.visibilidad,
      totalCiclosSuperacion: historialSuperacion.length,
      oraculoWasmActivo: wasmActivo,
      ahora,
    });
    responderApiJson(res, 200, constelacion, tokenBearer);
    return true;
  }

  if (pathname === "/api/v3/tienda/estado-vivo") {
    if (!exigirGet()) return true;
    const estado = await gestorTiendaViva.obtenerEstado();
    responderApiJson(res, 200, estado, tokenBearer);
    return true;
  }

  if (pathname === "/api/v3/tienda/sincronizar") {
    const body = await exigirPostJson();
    if (!body) return true;
    const estado = await gestorTiendaViva.sincronizarCatalogo();
    registrarFdrSilencioso("accion-evaluada", {
      resumen: `catálogo sincronizado (${estado.totalUnificado} piezas · visibilidad=${estado.visibilidad})`,
    });
    responderApiJson(res, 200, estado, tokenBearer);
    return true;
  }

  if (pathname === "/api/v3/tienda/visibilidad") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (actorActual.rol !== "admin") {
      responderApiJson(
        res,
        403,
        { ok: false, error: "Solo administración puede cambiar la visibilidad pública/privada de La Tienda." },
        tokenBearer,
      );
      return true;
    }
    const nueva = body.visibilidad === "publica" ? "publica" : "privada_empresa";
    const estado = await gestorTiendaViva.cambiarVisibilidad(nueva);
    registrarFdrSilencioso("accion-evaluada", {
      resumen: `visibilidad de La Tienda actualizada a ${estado.visibilidad}`,
    });
    responderApiJson(res, 200, estado, tokenBearer);
    return true;
  }

  if (pathname === "/api/v3/tienda/publicar") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderApiJson(res, 403, { ok: false, error: "publicación en La Tienda bloqueada en Ley Directa" }, tokenBearer);
      return true;
    }
    const solicitud: SolicitudPublicarTiendaV3 = {
      nombre: typeof body.nombre === "string" ? body.nombre : "",
      tipo: body.tipo === "plantilla" || body.tipo === "skill" ? body.tipo : "app",
      intencion: typeof body.intencion === "string" ? body.intencion : undefined,
      descripcion: typeof body.descripcion === "string" ? body.descripcion : "",
      autor: typeof body.autor === "string" ? body.autor : undefined,
      permisos: Array.isArray(body.permisos) ? body.permisos.map(String) : undefined,
      configuracion: typeof body.configuracion === "string" ? body.configuracion : undefined,
      alcance: body.alcance === "publica" ? "publica" : "privada_empresa",
      sirveEn: Array.isArray(body.sirveEn) ? body.sirveEn.map(String) : undefined,
    };
    const resultado = await gestorTiendaViva.publicarPieza(
      solicitud,
      { id: actorActual.id, nombre: actorActual.nombre },
      tokenBearer,
    );
    registrarFdrSilencioso("accion-evaluada", {
      resumen: resultado.ok
        ? `publicación en Tienda (${resultado.pieza?.alcance}): ${resultado.pieza?.id}`
        : `publicación en Tienda rechazada: ${resultado.error ?? "validación"}`,
      ok: resultado.ok,
    });
    responderApiJson(res, resultado.ok ? 200 : 400, resultado, tokenBearer);
    return true;
  }

  if (pathname === "/api/v3/oraculo/ejecutar") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderApiJson(res, 403, { ok: false, error: "ejecución en oráculo WASM bloqueada en Ley Directa" }, tokenBearer);
      return true;
    }

    let archivos: Record<string, string> | null = null;
    let entrada = "";

    if (body.archivos && typeof body.archivos === "object" && !Array.isArray(body.archivos)) {
      archivos = body.archivos as Record<string, string>;
      entrada = typeof body.entrada === "string" ? body.entrada.trim() : Object.keys(archivos)[0] ?? "";
    } else if (typeof body.codigo === "string" && body.codigo.trim().length > 0) {
      archivos = { "main.js": body.codigo };
      entrada = "main.js";
    }

    if (!archivos || !entrada) {
      responderApiJson(
        res,
        400,
        { ok: false, error: "Debes enviar `{ archivos, entrada }` o `{ codigo }` para ejecutar en el oráculo WASM." },
        tokenBearer,
      );
      return true;
    }

    const pruebas: PruebaWasmEntrada[] | undefined = Array.isArray(body.pruebas)
      ? (body.pruebas as PruebaWasmEntrada[])
      : undefined;

    const resultado = await ejecutarWasmMultiarchivo({
      archivos,
      entrada,
      pruebas,
      memoryLimitBytes: typeof body.memoryLimitBytes === "number" ? body.memoryLimitBytes : undefined,
      timeoutMs: typeof body.timeoutMs === "number" ? body.timeoutMs : undefined,
    });

    registrarFdrSilencioso("accion-evaluada", {
      resumen: `oráculo QuickJS-WASM ${resultado.entrada}: ${resultado.pruebasPasadas}/${resultado.pruebasCorridas} (${resultado.duracionMs} ms, ${resultado.memoriaPicoBytes} B)`,
      motor: resultado.motor,
      ok: resultado.ok,
      motivoBloqueo: resultado.motivoBloqueo,
      sha256: resultado.sha256Ejecucion,
    });

    const status = resultado.motivoBloqueo === "validacion" ? 400 : 200;
    responderApiJson(res, status, resultado, tokenBearer);
    return true;
  }

  if (pathname === "/api/v3/oraculo/capacidades") {
    if (!exigirGet()) return true;
    const capacidades = detectarCapacidadesPoliglotas();
    responderApiJson(res, 200, { ok: true, version: versionApi, capacidades }, tokenBearer);
    return true;
  }

  if (pathname === "/api/v3/oraculo/poliglota") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderApiJson(res, 403, { ok: false, error: "ejecución en sandbox políglota bloqueada en Ley Directa" }, tokenBearer);
      return true;
    }

    const lenguaje: LenguajePoliglotaV3 =
      body.lenguaje === "python" || body.lenguaje === "sql" ? body.lenguaje : "javascript";
    const nombreDefecto = lenguaje === "python" ? "main.py" : lenguaje === "sql" ? "consulta.sql" : "main.js";

    let archivos: Record<string, string> | null = null;
    let entrada = "";

    if (body.archivos && typeof body.archivos === "object" && !Array.isArray(body.archivos)) {
      archivos = body.archivos as Record<string, string>;
      entrada = typeof body.entrada === "string" ? body.entrada.trim() : Object.keys(archivos)[0] ?? "";
    } else if (typeof body.codigo === "string" && body.codigo.trim().length > 0) {
      archivos = { [nombreDefecto]: body.codigo };
      entrada = nombreDefecto;
    }

    if (!archivos || !entrada) {
      responderApiJson(
        res,
        400,
        { ok: false, error: "Debes enviar `{ lenguaje, archivos, entrada }` o `{ lenguaje, codigo }`." },
        tokenBearer,
      );
      return true;
    }

    const pruebas: PruebaPoliglotaV3[] | undefined = Array.isArray(body.pruebas)
      ? body.pruebas
          .filter((p): p is PruebaPoliglotaV3 => {
            if (typeof p !== "object" || p === null) return false;
            const reg = p as Record<string, unknown>;
            return typeof reg.nombre === "string" && reg.nombre.trim().length > 0 && typeof reg.codigo === "string";
          })
          .slice(0, 12)
      : undefined;

    const resultado = await ejecutarEnSandboxPoliglota({
      lenguaje,
      archivos,
      entrada,
      pruebas,
      timeoutMs: typeof body.timeoutMs === "number" ? body.timeoutMs : undefined,
    });

    registrarFdrSilencioso("accion-evaluada", {
      resumen: `sandbox políglota (${resultado.lenguaje} · ${resultado.motor}): ${resultado.pruebasPasadas}/${resultado.pruebasCorridas} (${resultado.duracionMs} ms)`,
      ok: resultado.ok,
      motor: resultado.motor,
      motivoBloqueo: resultado.motivoBloqueo,
      sha256: resultado.reciboSha256,
    });

    const status = resultado.motivoBloqueo === "validacion" ? 400 : 200;
    responderApiJson(res, status, resultado, tokenBearer);
    return true;
  }

  const parsearSolicitudRazonamiento = (
    body: Record<string, unknown>,
  ): Omit<SolicitudRazonamientoProfundoV3, "signal"> => {
    const pregunta =
      typeof body.pregunta === "string"
        ? body.pregunta
        : typeof body.mensaje === "string"
          ? body.mensaje
          : "";
    const ejecutarCodigo =
      typeof body.ejecutarCodigo === "boolean" ? body.ejecutarCodigo : undefined;
    const lenguajePreferido: LenguajePoliglotaV3 | undefined =
      body.lenguajePreferido === "python" ||
      body.lenguajePreferido === "javascript" ||
      body.lenguajePreferido === "sql"
        ? body.lenguajePreferido
        : undefined;
    const pruebasCodigo: PruebaPoliglotaV3[] | undefined = Array.isArray(body.pruebasCodigo)
      ? body.pruebasCodigo
          .filter((p): p is PruebaPoliglotaV3 => {
            if (typeof p !== "object" || p === null) return false;
            const reg = p as Record<string, unknown>;
            return typeof reg.nombre === "string" && reg.nombre.trim().length > 0 && typeof reg.codigo === "string";
          })
          .slice(0, 12)
      : undefined;
    const maxIntentosAutorreparacion =
      typeof body.maxIntentosAutorreparacion === "number" ? body.maxIntentosAutorreparacion : undefined;
    const buscarWeb = typeof body.buscarWeb === "boolean" ? body.buscarWeb : undefined;
    const urlsFuentes = Array.isArray(body.urlsFuentes)
      ? body.urlsFuentes.filter((u): u is string => typeof u === "string" && u.trim().length > 0).slice(0, 6)
      : undefined;
    const usarMotoresReales = body.usarMotoresReales === true;
    const timeoutPorProveedorMs =
      typeof body.timeoutPorProveedorMs === "number" ? body.timeoutPorProveedorMs : undefined;

    return {
      pregunta,
      ejecutarCodigo,
      lenguajePreferido,
      pruebasCodigo,
      maxIntentosAutorreparacion,
      buscarWeb,
      urlsFuentes,
      usarMotoresReales,
      timeoutPorProveedorMs,
    };
  };

  if (pathname === "/api/v3/inteligencia/playbook") {
    if (!exigirGet()) return true;
    responderApiJson(res, 200, resumenPlaybookAce(), tokenBearer);
    return true;
  }

  if (pathname === "/api/v3/inteligencia/motores") {
    if (!exigirGet()) return true;
    const resumenMotores = await descubrirMotoresRealesHost();
    responderApiJson(res, 200, resumenMotores, tokenBearer);
    return true;
  }

  if (pathname === "/api/v3/inteligencia/autoevolucionar") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderApiJson(
        res,
        403,
        { ok: false, error: "autoevolución benchmark bloqueada en Ley Directa" },
        tokenBearer,
      );
      return true;
    }
    const resultado = await ejecutarAutoevolucionReal({
      menteViva,
      tokenOculto: tokenBearer,
      ahora,
    });
    registrarFdrSilencioso("accion-evaluada", {
      resumen: `autoevolución benchmark R26: ${resultado.tareasAprobadas}/${resultado.tareasTotales} (${resultado.tasaExitoPct}% · autorreparaciones=${resultado.autorreparacionesExitosas} · deltasACE=${resultado.deltasAceCurados})`,
      ok: resultado.ok,
      sha256: resultado.reciboSha256,
    });
    responderApiJson(res, 200, resultado, tokenBearer);
    return true;
  }

  if (pathname === "/api/v3/inteligencia/stream") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderApiJson(
        res,
        403,
        { ok: false, error: "streaming de razonamiento bloqueado en Ley Directa" },
        tokenBearer,
      );
      return true;
    }

    const solicitud = parsearSolicitudRazonamiento(body);
    if (!solicitud.pregunta.trim()) {
      responderApiJson(
        res,
        400,
        { ok: false, error: "Debes enviar una pregunta concreta para iniciar el streaming de inteligencia." },
        tokenBearer,
      );
      return true;
    }
    if (solicitud.pregunta.length > 12_000) {
      responderApiJson(
        res,
        400,
        { ok: false, error: "La pregunta supera el límite máximo permitido (12.000 caracteres)." },
        tokenBearer,
      );
      return true;
    }

    const authHeader = typeof req?.headers?.authorization === "string" ? req.headers.authorization.trim() : "";
    const tokenPeticion = /^Bearer\s+(\S+)$/i.exec(authHeader)?.[1] ?? "";

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Resource-Policy": "same-origin",
    });

    const abort = new AbortController();
    let desconectado = false;
    const onClose = (): void => {
      desconectado = true;
      abort.abort();
    };
    const onResClose = (): void => {
      if (!res.writableFinished) onClose();
    };
    req?.on("aborted", onClose);
    res.on("close", onResClose);

    const escribirEvento = (tipo: string, payload: unknown): void => {
      if (desconectado || res.writableEnded || res.destroyed) return;
      const tipoSeguro = String(tipo).replace(/[\r\n\x00-\x1f]/g, "") || "evento";
      let serializado = redactarSecretosPuenteCasas(JSON.stringify(payload));
      if (tokenBearer.length >= 8 && serializado.includes(tokenBearer)) {
        serializado = serializado.split(tokenBearer).join("[SECRETO_REDACTADO]");
      }
      if (tokenPeticion.length >= 8 && serializado.includes(tokenPeticion)) {
        serializado = serializado.split(tokenPeticion).join("[SECRETO_REDACTADO]");
      }
      serializado = serializado.replace(/[\r\n\u2028\u2029]/g, " ");
      try {
        res.write(`event: ${tipoSeguro}\ndata: ${serializado}\n\n`);
      } catch {
        desconectado = true;
        abort.abort();
      }
    };

    try {
      const resultado = await ejecutarRazonamientoProfundo(
        { ...solicitud, signal: abort.signal },
        {
          menteViva,
          puenteCasas,
          enLeyDirecta: estaDirectLawActiva(),
          tokenOculto: tokenPeticion.length >= 8 ? tokenPeticion : tokenBearer,
          ahora,
          onEvento: (ev) => {
            escribirEvento(ev.tipo, ev);
          },
          onPaso: (paso) => {
            emitirEventoSse(
              "chat-paso",
              {
                paso: paso.titulo,
                herramienta: paso.fase,
                duracionMs: paso.duracionMs,
                estado: paso.estado,
                origen: "razonamiento-profundo-stream",
                actorId: actorActual.id,
              },
              { destinatarioActorId: actorActual.id, incluirAdmin: true },
            );
          },
        },
      );

      registrarFdrSilencioso("accion-evaluada", {
        resumen: `stream inteligencia ${resultado.razonamientoId} (${resultado.origenInteligencia} · intentos=${resultado.intentosAutorreparacion.length})`,
        ok: resultado.ok,
        origenInteligencia: resultado.origenInteligencia,
        sha256: resultado.reciboSha256,
      });

      escribirEvento("fin", {
        ok: resultado.ok,
        version: versionApi,
        razonamientoId: resultado.razonamientoId,
        duracionTotalMs: resultado.duracionTotalMs,
      });
    } catch (err) {
      escribirEvento("error", {
        ok: false,
        error: err instanceof Error ? err.message : "error en streaming de inteligencia",
      });
    } finally {
      req?.off("aborted", onClose);
      res.off("close", onResClose);
      if (!res.writableEnded && !res.destroyed) {
        try {
          res.end();
        } catch {
          // ignorar cierre tardío
        }
      }
    }
    return true;
  }

  if (pathname === "/api/v3/inteligencia/razonar") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderApiJson(
        res,
        403,
        { ok: false, error: "razonamiento profundo bloqueado en Ley Directa" },
        tokenBearer,
      );
      return true;
    }

    const authHeaderRazonar = typeof req?.headers?.authorization === "string" ? req.headers.authorization.trim() : "";
    const tokenPeticionRazonar = /^Bearer\s+(\S+)$/i.exec(authHeaderRazonar)?.[1] ?? "";
    const solicitud = parsearSolicitudRazonamiento(body);
    const resultado = await ejecutarRazonamientoProfundo(solicitud, {
      menteViva,
      puenteCasas,
      enLeyDirecta: estaDirectLawActiva(),
      tokenOculto: tokenPeticionRazonar.length >= 8 ? tokenPeticionRazonar : tokenBearer,
      ahora,
      onPaso: (paso) => {
        emitirEventoSse(
          "chat-paso",
          {
            paso: paso.titulo,
            herramienta: paso.fase,
            duracionMs: paso.duracionMs,
            estado: paso.estado,
            origen: "razonamiento-profundo",
            actorId: actorActual.id,
          },
          { destinatarioActorId: actorActual.id, incluirAdmin: true },
        );
      },
    });

    registrarFdrSilencioso("accion-evaluada", {
      resumen: `razonamiento profundo ${resultado.razonamientoId} (${resultado.origenInteligencia} · ${resultado.citasWeb.length} citas · sandbox=${resultado.evidenciaEjecutable?.ok ? "ok" : "n/a"})`,
      ok: resultado.ok,
      origenInteligencia: resultado.origenInteligencia,
      sha256: resultado.reciboSha256,
    });

    responderApiJson(res, resultado.ok ? 200 : 400, resultado, tokenBearer);
    return true;
  }

  if (pathname === "/api/v3/superar/multisalto") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderApiJson(res, 403, { ok: false, error: "investigación multi-salto bloqueada en Ley Directa" }, tokenBearer);
      return true;
    }
    const pregunta = typeof body.pregunta === "string" ? body.pregunta : typeof body.mensaje === "string" ? body.mensaje : "";
    const resultado = await ejecutarInvestigacionMultisalto(
      {
        pregunta,
        maxSaltos: typeof body.maxSaltos === "number" ? body.maxSaltos : undefined,
        presupuestoFichas: typeof body.presupuestoFichas === "number" ? body.presupuestoFichas : undefined,
        presupuestoMs: typeof body.presupuestoMs === "number" ? body.presupuestoMs : undefined,
      },
      { menteViva, tokenOculto: tokenBearer, ahora },
    );
    responderApiJson(res, resultado.ok ? 200 : 400, resultado, tokenBearer);
    return true;
  }

  if (pathname === "/api/v3/superar") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderApiJson(res, 403, { ok: false, error: "ciclo de superación bloqueado en Ley Directa" }, tokenBearer);
      return true;
    }
    const mensaje = typeof body.mensaje === "string" ? body.mensaje : "";
    const usarMotoresReales = body.usarMotoresReales === true;
    const plantillaId = typeof body.plantillaId === "string" ? body.plantillaId.trim() : undefined;
    const plantillaActiva = plantillaId
      ? gestorPlantillas.buscarPorId(plantillaId)
      : gestorPlantillas.buscarPorId(gestorPlantillas.obtenerEstado().plantillaActivaId);

    const resultado = await ejecutarCicloSuperacion(
      {
        mensaje,
        usarMotoresReales,
        plantillaId: plantillaActiva?.id ?? plantillaId,
      },
      {
        menteViva,
        puenteCasas,
        plantillaActiva,
        enLeyDirecta: estaDirectLawActiva(),
        tokenOculto: tokenBearer,
        ahora,
        onPaso: (paso) => {
          emitirEventoSse(
            "chat-paso",
            { ...paso, origen: "superacion-recursiva", actorId: actorActual.id },
            { destinatarioActorId: actorActual.id, incluirAdmin: true },
          );
        },
        onRegistrarFdr: (detalle) => {
          registrarFdrSilencioso("accion-evaluada", {
            resumen: `superación recursiva ${String(detalle.cicloId ?? "")} (${String(detalle.puntuacionInicial ?? "")}→${String(detalle.puntuacionSuperada ?? "")})`,
            ...detalle,
          });
        },
      },
    );

    if (!resultado.ok) {
      responderApiJson(res, 400, resultado, tokenBearer);
      return true;
    }

    historialSuperacion.unshift({ propietarioId: actorActual.id, ciclo: resultado });
    if (historialSuperacion.length > MAX_HISTORIAL_SUPERACION * 10) {
      historialSuperacion.length = MAX_HISTORIAL_SUPERACION * 10;
    }

    responderApiJson(res, 200, resultado, tokenBearer);
    return true;
  }

  return false;
}
