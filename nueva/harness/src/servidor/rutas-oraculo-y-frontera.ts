// Ronda 23 — Router modular de Oráculo QuickJS-WASM, Superación Recursiva, Constelación Multi-Salto,
// Autodiagnóstico de Frontera y Tienda Privada Viva (`v3.23.0`).
// Extraído de `api-estudio-vivo.ts` para reducir tamaño del monolito y mantener rutas limpias con RBAC y Ley Directa.
import type http from "node:http";
import type { ActorEmpresa } from "../equipo/cuentas-empresa.js";
import type { GrafoMenteViva, NodoMenteViva } from "../memoria/puente-mente-viva.js";
import type { GestorPlantillasVivas } from "../plantillas/motor-plantillas-vivas.js";
import {
  crearAlmacenCognitivoAce,
  type AlmacenCognitivoAceV3,
} from "../organismo/almacen-ace-persistente.js";
import {
  ejecutarAgenteSweAutonomo,
  type ArchivoProyectoSweV3,
  type LenguajeSweV3,
} from "../organismo/agente-swe-autonomo.js";
import type { AlmacenArtefactosVivosV3 } from "../organismo/almacen-artefactos-vivos.js";
import { diagnosticarFronteraYAutocritica } from "../organismo/autodiagnostico-frontera.js";
import { ejecutarAutoevolucionReal } from "../organismo/autoevolucion-benchmark.js";
import {
  compilarArtefactoInteractivoSeguro,
  type ArtefactoInteractivoCompiladoV3,
  type BarraTableroComparativoV3,
  type CitaArtefactoV3,
  type ContradiccionArtefactoV3,
  type PerspectivaArtefactoStormV3,
} from "../organismo/compilador-artefacto-vivo.js";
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
import { ejecutarEscaleraVerificada } from "../organismo/escalera-modelos-verificada.js";
import { construirGrafoCognitivoUnificado } from "../organismo/grafo-cognitivo-rust.js";
import {
  ejecutarInvestigacionProfundaStorm,
  type FuenteTextoComparadoV3,
} from "../organismo/investigacion-profunda-storm.js";
import { ejecutarAutomejoraRecursivaEsme } from "../organismo/motor-automejora-recursiva.js";
import { ejecutarEvolucionMcts } from "../organismo/motor-evolucion-mcts.js";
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
import {
  obtenerPlaybookAceGlobal,
  type DominioPlaybookAceV3,
  type GestorPlaybookAceV3,
} from "../organismo/playbook-ace-vivo.js";
import { descubrirMotoresRealesHost } from "../organismo/puente-motores-universales.js";
import {
  MAX_CHARS_CONSULTA_FEDERADA,
  buscarFederadoRust,
} from "../organismo/buscador-federado-rust.js";
import {
  MAX_CHARS_PROMPT_STREAM_NUBE,
  detectarProveedoresNubeActivos,
  ejecutarStreamingNubeVerificado,
  validarDestinoNubeSinGpuLocal,
} from "../organismo/motor-streaming-nube.js";
import {
  ejecutarPlanDagParalelo,
  type NodoEntradaOrquestadorDagV3,
  type ResultadoOrquestadorDagV3,
} from "../organismo/orquestador-dag-paralelo.js";
import {
  crearGestorEsfuerzoYCatalogo,
  MAX_MODELOS_EVALUACION_PARETO,
  MAX_PRESUPUESTO_USD_PARETO,
  MAX_TOKENS_ENTRADA_PARETO,
  MIN_TOKENS_ENTRADA_PARETO,
  type GestorEsfuerzoYCatalogoV3,
  type NivelEsfuerzoTotal,
  type PerfilModeloNubeRust,
} from "../organismo/dial-esfuerzo-y-catalogo.js";
import {
  despacharJsonRpcMcpVivo,
  generarAgentCardA2aVivo,
} from "../organismo/puente-a2a-mcp-vivo.js";
import {
  MAX_ARCHIVOS_COMPRESOR_RUST,
  MAX_PRESUPUESTO_TOKENS_COMPRESOR_RUST,
  MIN_PRESUPUESTO_TOKENS_COMPRESOR_RUST,
  SHA256_VECTOR_NIST_ABC,
  auditarContrasteUiRust,
  calcularEsfuerzoParetoNubeRust,
  comprimirContextoCodigoRust,
  verificarNucleoRust,
  type ArchivoCodigoEntradaRustV3,
  type ParContrasteUiEntradaRustV3,
} from "../organismo/puente-nucleo-rust.js";
import { esRutaParcheProhibida } from "../organismo/rust-respaldos-ts.js";
import { ejecutarTorneoMultimodeloNube } from "../organismo/torneo-multimodelo-nube.js";
import type { GestorTiendaVivaEmpresa, SolicitudPublicarTiendaV3 } from "../tienda/catalogo-vivo-empresa.js";
import type { ElementoPendienteBriefingV3 } from "../organismo/centinela-y-al-dia.js";
import type { EstadoSoberaniaR33 } from "./rutas-soberania-r33.js";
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
  readonly almacenAce?: AlmacenCognitivoAceV3;
  readonly playbookAce?: GestorPlaybookAceV3;
  readonly almacenArtefactosVivos?: AlmacenArtefactosVivosV3;
  readonly gestorEsfuerzo?: GestorEsfuerzoYCatalogoV3;
  readonly estadoSoberania?: EstadoSoberaniaR33;
  readonly listarPendientesBandeja?: () => readonly ElementoPendienteBriefingV3[];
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
    almacenAce,
    playbookAce,
    almacenArtefactosVivos,
    gestorEsfuerzo,
    estadoSoberania,
    listarPendientesBandeja,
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

  const playbookActivo = playbookAce ?? obtenerPlaybookAceGlobal();
  const gestorEsfuerzoActivo =
    gestorEsfuerzo ??
    crearGestorEsfuerzoYCatalogo({
      ahora,
      calcularEsfuerzoPareto: calcularEsfuerzoParetoNubeRust,
    });

  const obtenerTokenPeticion = (): string => {
    const auth = typeof req?.headers?.authorization === "string" ? req.headers.authorization.trim() : "";
    return /^Bearer\s+(\S+)$/i.exec(auth)?.[1] ?? "";
  };

  const redactarTokensTexto = (txt: string, tokenPeticion: string): string => {
    let limpio = redactarSecretosPuenteCasas(txt);
    if (tokenBearer.length >= 8 && limpio.includes(tokenBearer)) {
      limpio = limpio.split(tokenBearer).join("[SECRETO_REDACTADO]");
    }
    if (tokenPeticion.length >= 8 && limpio.includes(tokenPeticion)) {
      limpio = limpio.split(tokenPeticion).join("[SECRETO_REDACTADO]");
    }
    return limpio;
  };

  const redactarValorConTokenPeticion = (valor: unknown, tokenPeticion: string, prof = 0): unknown => {
    if (tokenPeticion.length < 8 || tokenPeticion === tokenBearer || prof > 14) return valor;
    if (typeof valor === "string") {
      return valor.includes(tokenPeticion) ? valor.split(tokenPeticion).join("[SECRETO_REDACTADO]") : valor;
    }
    if (Array.isArray(valor)) {
      return valor.map((item) => redactarValorConTokenPeticion(item, tokenPeticion, prof + 1));
    }
    if (valor && typeof valor === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
        out[k] = redactarValorConTokenPeticion(v, tokenPeticion, prof + 1);
      }
      return out;
    }
    return valor;
  };

  const responderJsonAmbosTokens = (
    codigo: number,
    payload: unknown,
    tokenPeticion = obtenerTokenPeticion(),
  ): void => {
    const sinTokenPeticion = redactarValorConTokenPeticion(payload, tokenPeticion);
    responderApiJson(res, codigo, sinTokenPeticion, tokenBearer);
  };

  const inferirDominioEpisodio = (texto: string, lenguaje?: LenguajePoliglotaV3): DominioPlaybookAceV3 => {
    if (lenguaje === "sql" || /\b(sql|sqlite|select|group\s+by)\b/i.test(texto)) return "sql";
    if (/\b(ingresos?|costos?|gastos?|margen|utilidad|roi|inter[eé]s|pr[eé]stamo|runway)\b/i.test(texto)) {
      return "finanzas";
    }
    if (/\b(ssrf|seguridad|red-?team|bomba)\b/i.test(texto)) return "seguridad";
    if (/\b(investiga|compara|evidencia|fuentes?|storm)\b/i.test(texto)) return "investigacion";
    if (lenguaje === "python" || lenguaje === "javascript" || /```/.test(texto)) return "codigo";
    return "general";
  };

  type ArtefactoInteractivoConVistaV3 = ArtefactoInteractivoCompiladoV3 & {
    readonly vistaUrl?: string;
  };

  const adjuntarVistaUrlArtefacto = (
    artefacto: ArtefactoInteractivoCompiladoV3 | null | undefined,
  ): ArtefactoInteractivoConVistaV3 | null => {
    if (!artefacto) return null;
    if (!almacenArtefactosVivos) return artefacto;
    const reg = almacenArtefactosVivos.registrarArtefacto(artefacto);
    if (!reg.ok) return artefacto;
    return {
      ...artefacto,
      vistaUrl: `/api/v3/inteligencia/artefactos/${reg.id}/vista?t=${reg.ticket}`,
    };
  };

  if (pathname === "/api/v3/inteligencia/rust/estado") {
    if (!exigirGet()) return true;
    const estadoRust = await verificarNucleoRust();
    responderJsonAmbosTokens(200, {
      ok: true,
      version: versionApi,
      disponible: estadoRust.disponibleRust,
      motorActivo: estadoRust.motorActivo,
      modoConexion: estadoRust.modoConexion,
      latenciaRustUs: estadoRust.latenciaRustUs,
      capacidades: estadoRust.capacidades,
      sha256Prueba: estadoRust.sha256Prueba,
      sha256Valido: estadoRust.sha256Prueba === SHA256_VECTOR_NIST_ABC,
    });
    return true;
  }

  if (pathname === "/api/v3/inteligencia/nube/estado") {
    if (!exigirGet()) return true;
    const estadoNube = detectarProveedoresNubeActivos();
    responderJsonAmbosTokens(200, {
      ...estadoNube,
      version: versionApi,
      totalConfigurados: estadoNube.totalListos,
      totalSoportados: estadoNube.proveedores.length,
      proveedores: estadoNube.proveedores.map((p) => ({
        ...p,
        casa: p.proveedor,
        modeloRecomendado: p.modeloDefecto,
      })),
    });
    return true;
  }

  if (pathname === "/api/v3/ecosistema/agent-card") {
    if (!exigirGet()) return true;
    const hostHeader = typeof req?.headers?.host === "string" ? req.headers.host.trim() : "";
    const urlBase = hostHeader ? `http://${hostHeader}` : "http://127.0.0.1:3840";
    const card = generarAgentCardA2aVivo({ urlBase });
    responderJsonAmbosTokens(200, { ok: true, ...card });
    return true;
  }

  if (pathname === "/api/v3/inteligencia/modelos-catalogo") {
    if (!exigirGet()) return true;
    const cat = gestorEsfuerzoActivo.obtenerCatalogo();
    const modelosByok = cat.modelos.filter((m) => m.origen === "byok-sesion");
    responderJsonAmbosTokens(200, {
      ...cat,
      version: versionApi,
      fuente: cat.fuenteCatalogo,
      modelosByok,
    });
    return true;
  }

  if (pathname === "/api/v3/inteligencia/modelos-byok") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderJsonAmbosTokens(403, {
        ok: false,
        error: "registro de modelos BYOK bloqueado en Ley Directa",
      });
      return true;
    }

    const tokenPeticion = obtenerTokenPeticion();
    const claveCruda =
      typeof body.claveApi === "string"
        ? body.claveApi
        : typeof body.apiKey === "string"
          ? body.apiKey
          : undefined;
    const claveSecretaParaRedaccion =
      typeof claveCruda === "string" && claveCruda.trim().length >= 4 ? claveCruda.trim() : "";

    const redactarClaveExtra = (valor: unknown, prof = 0): unknown => {
      if (!claveSecretaParaRedaccion || prof > 14) return valor;
      if (typeof valor === "string") {
        return valor.includes(claveSecretaParaRedaccion)
          ? valor.split(claveSecretaParaRedaccion).join("[SECRET_REDACTED]")
          : valor;
      }
      if (Array.isArray(valor)) {
        return valor.map((v) => redactarClaveExtra(v, prof + 1));
      }
      if (valor && typeof valor === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
          out[k] = redactarClaveExtra(v, prof + 1);
        }
        return out;
      }
      return valor;
    };

    const responderByokSeguro = (status: number, payload: unknown): void => {
      responderJsonAmbosTokens(status, redactarClaveExtra(payload), tokenPeticion);
    };

    if (
      typeof body.id !== "string" ||
      typeof body.proveedor !== "string" ||
      typeof body.endpointBase !== "string"
    ) {
      responderByokSeguro(400, {
        ok: false,
        sinGpuLocal: true,
        error: "Debes enviar `id`, `proveedor` y `endpointBase` HTTPS nube válidos.",
      });
      return true;
    }

    const leerNumeroOpcional = (
      val: unknown,
      defecto: number,
      nombreCampo: string,
    ): { readonly ok: true; readonly valor: number } | { readonly ok: false; readonly error: string } => {
      if (val === undefined) return { ok: true, valor: defecto };
      if (typeof val !== "number" || !Number.isFinite(val)) {
        return { ok: false, error: `Campo numérico inválido: \`${nombreCampo}\`.` };
      }
      return { ok: true, valor: val };
    };

    const cEnt = leerNumeroOpcional(body.costoEntradaPor1M, 1.5, "costoEntradaPor1M");
    const cSal = leerNumeroOpcional(body.costoSalidaPor1M, 6.0, "costoSalidaPor1M");
    const cPen = leerNumeroOpcional(body.costoPensamientoPor1M, cSal.ok ? cSal.valor : 6.0, "costoPensamientoPor1M");
    const ctxMax = leerNumeroOpcional(body.contextoMax, 128_000, "contextoMax");
    const salMax = leerNumeroOpcional(body.salidaMax, 16_384, "salidaMax");
    const calBase = leerNumeroOpcional(body.calidadBase, 0.85, "calidadBase");
    const latMs = leerNumeroOpcional(body.latenciaBaseMs, 900, "latenciaBaseMs");

    for (const rNum of [cEnt, cSal, cPen, ctxMax, salMax, calBase, latMs]) {
      if (!rNum.ok) {
        responderByokSeguro(400, { ok: false, sinGpuLocal: true, error: rNum.error });
        return true;
      }
    }

    if (
      !cEnt.ok ||
      !cSal.ok ||
      !cPen.ok ||
      !ctxMax.ok ||
      !salMax.ok ||
      !calBase.ok ||
      !latMs.ok
    ) {
      return true;
    }

    const nombreModelo =
      typeof body.nombre === "string" && body.nombre.trim().length > 0
        ? redactarTokensTexto(body.nombre, tokenPeticion)
        : redactarTokensTexto(body.id, tokenPeticion);

    const reg = gestorEsfuerzoActivo.registrarModeloByok({
      id: body.id,
      nombre: nombreModelo,
      proveedor: body.proveedor,
      endpointBase: body.endpointBase,
      costoEntradaPor1M: cEnt.valor,
      costoSalidaPor1M: cSal.valor,
      costoPensamientoPor1M: cPen.valor,
      contextoMax: ctxMax.valor,
      salidaMax: salMax.valor,
      calidadBase: calBase.valor,
      latenciaBaseMs: latMs.valor,
      soportaRazonamiento: body.soportaRazonamiento !== false,
      soportaHerramientas: body.soportaHerramientas !== false,
      soportaCodigo: body.soportaCodigo !== false,
      esLocal: body.esLocal === true,
      familia: typeof body.familia === "string" ? body.familia : undefined,
      claveApi: claveCruda,
    });

    if (!reg.ok) {
      responderByokSeguro(400, { ...reg, version: versionApi });
      return true;
    }

    registrarFdrSilencioso("accion-evaluada", {
      resumen: `modelo BYOK registrado (${reg.modelo.proveedor}/${reg.modelo.id} · clave=${reg.modelo.tieneClaveConfigurada ? "configurada" : "sin-clave"})`,
      ok: true,
      sha256: reg.sha256,
    });

    const catDespues = gestorEsfuerzoActivo.obtenerCatalogo();
    responderByokSeguro(200, {
      ...reg,
      version: versionApi,
      catalogo: {
        ...catDespues,
        version: versionApi,
        fuente: catDespues.fuenteCatalogo,
        modelosByok: catDespues.modelos.filter((m) => m.origen === "byok-sesion"),
      },
    });
    return true;
  }

  if (pathname === "/api/v3/inteligencia/esfuerzo") {
    const body = await exigirPostJson();
    if (!body) return true;

    if (body.soloNube === false) {
      responderJsonAmbosTokens(400, {
        ok: false,
        version: versionApi,
        sinGpuLocal: true,
        error: "Política sinGpuLocal: soloNube=false rechazado fail-closed.",
      });
      return true;
    }

    const nivelRaw = body.nivelEsfuerzo;
    if (
      nivelRaw !== "rapido" &&
      nivelRaw !== "equilibrado" &&
      nivelRaw !== "profundo" &&
      nivelRaw !== "sin_limite"
    ) {
      responderJsonAmbosTokens(400, {
        ok: false,
        version: versionApi,
        sinGpuLocal: true,
        error: "`nivelEsfuerzo` debe ser `rapido`, `equilibrado`, `profundo` o `sin_limite`.",
      });
      return true;
    }
    const nivelEsfuerzo: NivelEsfuerzoTotal = nivelRaw;

    const tokensEntradaRaw = body.tokensEntrada ?? 4_000;
    if (
      typeof tokensEntradaRaw !== "number" ||
      !Number.isInteger(tokensEntradaRaw) ||
      tokensEntradaRaw < MIN_TOKENS_ENTRADA_PARETO ||
      tokensEntradaRaw > MAX_TOKENS_ENTRADA_PARETO
    ) {
      responderJsonAmbosTokens(400, {
        ok: false,
        version: versionApi,
        sinGpuLocal: true,
        error: `\`tokensEntrada\` debe ser un entero en [${MIN_TOKENS_ENTRADA_PARETO}..${MAX_TOKENS_ENTRADA_PARETO}].`,
      });
      return true;
    }

    let complejidad: number | undefined;
    if (body.complejidad !== undefined) {
      if (
        typeof body.complejidad !== "number" ||
        !Number.isFinite(body.complejidad) ||
        body.complejidad < 0 ||
        body.complejidad > 1
      ) {
        responderJsonAmbosTokens(400, {
          ok: false,
          version: versionApi,
          sinGpuLocal: true,
          error: "`complejidad` debe ser un número finito en [0..1].",
        });
        return true;
      }
      complejidad = body.complejidad;
    }

    let presupuestoMaxUsd: number | undefined;
    if (body.presupuestoMaxUsd !== undefined && body.presupuestoMaxUsd !== null) {
      if (
        typeof body.presupuestoMaxUsd !== "number" ||
        !Number.isFinite(body.presupuestoMaxUsd) ||
        body.presupuestoMaxUsd <= 0 ||
        body.presupuestoMaxUsd > MAX_PRESUPUESTO_USD_PARETO
      ) {
        responderJsonAmbosTokens(400, {
          ok: false,
          version: versionApi,
          sinGpuLocal: true,
          error: `\`presupuestoMaxUsd\` debe ser > 0 y <= ${MAX_PRESUPUESTO_USD_PARETO}.`,
        });
        return true;
      }
      presupuestoMaxUsd = body.presupuestoMaxUsd;
    }

    const tokenPeticion = obtenerTokenPeticion();

    if (body.modelos !== undefined) {
      if (
        !Array.isArray(body.modelos) ||
        body.modelos.length === 0 ||
        body.modelos.length > MAX_MODELOS_EVALUACION_PARETO
      ) {
        responderJsonAmbosTokens(400, {
          ok: false,
          version: versionApi,
          sinGpuLocal: true,
          error: `\`modelos\` debe contener entre 1 y ${MAX_MODELOS_EVALUACION_PARETO} perfiles nube.`,
        });
        return true;
      }
      const resCustom = await calcularEsfuerzoParetoNubeRust({
        nivelEsfuerzo,
        tokensEntrada: tokensEntradaRaw,
        complejidad,
        presupuestoMaxUsd,
        requiereHerramientas: body.requiereHerramientas === true,
        requiereRazonamiento: body.requiereRazonamiento === true,
        requiereCodigo: body.requiereCodigo === true,
        soloNube: true,
        modelos: body.modelos as PerfilModeloNubeRust[],
      });
      responderJsonAmbosTokens(
        resCustom.ok ? 200 : 400,
        { ...resCustom, version: versionApi },
        tokenPeticion,
      );
      return true;
    }

    if (
      body.modelosExtra !== undefined &&
      (!Array.isArray(body.modelosExtra) || body.modelosExtra.length > MAX_MODELOS_EVALUACION_PARETO)
    ) {
      responderJsonAmbosTokens(400, {
        ok: false,
        version: versionApi,
        sinGpuLocal: true,
        error: `\`modelosExtra\` debe ser un arreglo de máx. ${MAX_MODELOS_EVALUACION_PARETO} perfiles.`,
      });
      return true;
    }

    const resultadoEsfuerzo = await gestorEsfuerzoActivo.evaluarEsfuerzo({
      nivelEsfuerzo,
      tokensEntrada: tokensEntradaRaw,
      complejidad,
      presupuestoMaxUsd,
      requiereHerramientas: body.requiereHerramientas === true,
      requiereRazonamiento: body.requiereRazonamiento === true,
      requiereCodigo: body.requiereCodigo === true,
      soloNube: true,
      modelosExtra: Array.isArray(body.modelosExtra)
        ? (body.modelosExtra as PerfilModeloNubeRust[])
        : undefined,
      soloConClaveConfigurada: body.soloConClaveConfigurada === true,
    });

    responderJsonAmbosTokens(
      resultadoEsfuerzo.ok ? 200 : 400,
      { ...resultadoEsfuerzo, version: versionApi },
      tokenPeticion,
    );
    return true;
  }

  if (pathname === "/api/v3/mcp") {
    const body = await exigirPostJson();
    if (!body) return true;

    const tokenPeticion = obtenerTokenPeticion();
    const tokensOcultosMcp = [tokenBearer, tokenPeticion].filter(
      (t): t is string => Boolean(t && t.length > 0),
    );

    // En Ley Directa se permite MCP de solo lectura (initialize, ping, tools/list, resources/* y herramientas puras)
    // pero se bloquea cualquier invocación que pudiera escribir o auditar/mutar memoria.
    if (estaDirectLawActiva() && body.method === "tools/call") {
      const pCall =
        body.params && typeof body.params === "object" && !Array.isArray(body.params)
          ? (body.params as Record<string, unknown>)
          : {};
      const nombreTool = typeof pCall.name === "string" ? pCall.name : "";
      if (nombreTool === "esme_automejorar_grafo") {
        responderJsonAmbosTokens(
          403,
          {
            ok: false,
            error: "herramienta MCP restringida bloqueada en Ley Directa",
          },
          tokenPeticion,
        );
        return true;
      }
    }

    const hostHeader = typeof req?.headers?.host === "string" ? req.headers.host.trim() : "";
    const urlBase = hostHeader ? `http://${hostHeader}` : "http://127.0.0.1:3840";

    const respRpc = await despacharJsonRpcMcpVivo(body, {
      urlBase,
      almacenAce,
      playbookAce: playbookActivo,
      gestorEsfuerzo: gestorEsfuerzoActivo,
      tokensOcultos: tokensOcultosMcp,
      ...(estadoSoberania
        ? {
            recibosCadena: estadoSoberania.listarRecibos(),
            hashPrevioBaseCadena: estadoSoberania.obtenerHashPrevioBase(),
            obtenerHashPrevioBaseCadena: estadoSoberania.obtenerHashPrevioBase,
            alertasDeriva: estadoSoberania.listarAlertasDeriva(),
          }
        : {}),
      ...(listarPendientesBandeja ? { bandejaPendientes: listarPendientesBandeja() } : {}),
    });

    responderJsonAmbosTokens(200, respRpc, tokenPeticion);
    return true;
  }

  if (pathname === "/api/v3/inteligencia/buscar-federado") {
    if (!exigirGet()) return true;
    let qRaw = "";
    let limiteParam: number | undefined;
    if (typeof req?.url === "string") {
      try {
        const parsed = new URL(req.url, "http://127.0.0.1");
        qRaw = parsed.searchParams.get("q") ?? "";
        const limStr = parsed.searchParams.get("limite");
        if (limStr !== null && limStr.length > 0) {
          const limNum = Number(limStr);
          if (!Number.isInteger(limNum) || limNum < 1 || limNum > 25) {
            responderJsonAmbosTokens(400, {
              ok: false,
              error: "El parámetro `limite` debe ser un entero entre 1 y 25.",
            });
            return true;
          }
          limiteParam = limNum;
        }
      } catch {
        responderJsonAmbosTokens(400, { ok: false, error: "URL de búsqueda federada malformada." });
        return true;
      }
    }

    const RE_CONTROL_FED = /[\x00-\x1f\x7f]/;
    if (qRaw.length > MAX_CHARS_CONSULTA_FEDERADA || RE_CONTROL_FED.test(qRaw)) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error: `El parámetro \`q\` supera ${MAX_CHARS_CONSULTA_FEDERADA} caracteres o contiene caracteres de control prohibidos.`,
      });
      return true;
    }

    const tokenPeticion = obtenerTokenPeticion();
    const tokensOcultosFed = [tokenBearer, tokenPeticion].filter(
      (t): t is string => Boolean(t && t.length > 0),
    );
    const consultaLimpia = redactarTokensTexto(qRaw.trim(), tokenPeticion);

    let tmpAlmacenFed: AlmacenCognitivoAceV3 | null = null;
    try {
      const almacenEfectivo =
        almacenAce ?? (tmpAlmacenFed = crearAlmacenCognitivoAce({ ahora }));
      const resFed = await buscarFederadoRust({
        consulta: consultaLimpia,
        almacenAce: almacenEfectivo,
        reglasAce: playbookActivo.resumenPlaybookAce().reglas,
        limite: limiteParam,
        tokensOcultos: tokensOcultosFed,
      });

      responderJsonAmbosTokens(
        200,
        {
          ok: true,
          version: versionApi,
          consulta: resFed.consulta,
          motorBusqueda: resFed.motorBusqueda,
          latenciaRustUs: resFed.latenciaRustUs,
          totalCandidatos: resFed.totalCandidatos,
          resultados: resFed.resultados,
          sha256: resFed.sha256,
        },
        tokenPeticion,
      );
    } finally {
      tmpAlmacenFed?.cerrar();
    }
    return true;
  }

  if (pathname === "/api/v3/inteligencia/contexto/comprimir") {
    const body = await exigirPostJson();
    if (!body) return true;

    const RE_CONTROL_COMP = /[\x00-\x1f\x7f]/;
    const consultaRaw = typeof body.consulta === "string" ? body.consulta : "";
    if (
      (body.consulta !== undefined && typeof body.consulta !== "string") ||
      consultaRaw.length > 2_000 ||
      RE_CONTROL_COMP.test(consultaRaw)
    ) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error: "`consulta` debe ser una cadena <= 2.000 caracteres sin caracteres de control.",
      });
      return true;
    }

    const presupuestoRaw = body.presupuestoTokens;
    if (
      typeof presupuestoRaw !== "number" ||
      !Number.isInteger(presupuestoRaw) ||
      presupuestoRaw < MIN_PRESUPUESTO_TOKENS_COMPRESOR_RUST ||
      presupuestoRaw > MAX_PRESUPUESTO_TOKENS_COMPRESOR_RUST
    ) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error: `\`presupuestoTokens\` debe ser un entero entre ${MIN_PRESUPUESTO_TOKENS_COMPRESOR_RUST} y ${MAX_PRESUPUESTO_TOKENS_COMPRESOR_RUST}.`,
      });
      return true;
    }

    if (
      !Array.isArray(body.archivos) ||
      body.archivos.length === 0 ||
      body.archivos.length > MAX_ARCHIVOS_COMPRESOR_RUST
    ) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error: `\`archivos\` debe ser un arreglo con entre 1 y ${MAX_ARCHIVOS_COMPRESOR_RUST} elementos.`,
      });
      return true;
    }

    const tokenPeticion = obtenerTokenPeticion();
    const archivosValidados: ArchivoCodigoEntradaRustV3[] = [];
    for (let i = 0; i < body.archivos.length; i++) {
      const item = body.archivos[i];
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: `El archivo en índice ${i} debe ser un objeto \`{ ruta, contenido }\`.`,
        });
        return true;
      }
      const rec = item as Record<string, unknown>;
      if (typeof rec.ruta !== "string" || typeof rec.contenido !== "string") {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: `El archivo en índice ${i} requiere cadenas \`ruta\` y \`contenido\`.`,
        });
        return true;
      }
      const rutaCruda = rec.ruta;
      if (
        rutaCruda.length === 0 ||
        rutaCruda.length > 260 ||
        RE_CONTROL_COMP.test(rutaCruda) ||
        rutaCruda !== rutaCruda.trim() ||
        rutaCruda.includes("..") ||
        rutaCruda.startsWith("/") ||
        rutaCruda.startsWith("~") ||
        rutaCruda.includes("/home/") ||
        rutaCruda.includes("/Users/") ||
        esRutaParcheProhibida(rutaCruda) !== null
      ) {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: `Ruta de archivo inválida o bloqueada en índice ${i}.`,
        });
        return true;
      }
      if (Buffer.byteLength(rec.contenido, "utf8") > 128 * 1024) {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: `El contenido del archivo en índice ${i} supera 128 KiB.`,
        });
        return true;
      }
      archivosValidados.push({
        ruta: redactarTokensTexto(rutaCruda, tokenPeticion),
        contenido: redactarTokensTexto(rec.contenido, tokenPeticion),
      });
    }

    const resComp = await comprimirContextoCodigoRust({
      consulta: redactarTokensTexto(consultaRaw.trim(), tokenPeticion),
      presupuestoTokens: presupuestoRaw,
      archivos: archivosValidados,
    });

    if (!resComp.ok) {
      responderJsonAmbosTokens(
        400,
        { ok: false, error: resComp.error ?? "Compresión AST rechazada fail-closed." },
        tokenPeticion,
      );
      return true;
    }

    responderJsonAmbosTokens(
      200,
      {
        ok: true,
        version: versionApi,
        motorCompresion: resComp.motorActivo,
        latenciaUs: resComp.latenciaRustUs,
        tokensAntes: resComp.tokensAntes,
        tokensDespues: resComp.tokensDespues,
        ahorroTokensPct: resComp.ahorroTokensPct,
        simbolosTotalesPreservados: resComp.simbolosTotalesPreservados,
        contextoComprimido: resComp.contextoComprimido,
        archivosIncluidos: resComp.archivosIncluidos,
        sha256: resComp.sha256,
      },
      tokenPeticion,
    );
    return true;
  }

  if (pathname === "/api/v3/inteligencia/dag/ejecutar") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderJsonAmbosTokens(403, {
        ok: false,
        error: "orquestador DAG paralelo bloqueado en Ley Directa",
      });
      return true;
    }

    const RE_CONTROL_DAG = /[\x00-\x1f\x7f]/;
    if (
      body.titulo !== undefined &&
      (typeof body.titulo !== "string" || body.titulo.length > 200 || RE_CONTROL_DAG.test(body.titulo))
    ) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error: "`titulo` debe ser una cadena <= 200 caracteres sin caracteres de control.",
      });
      return true;
    }

    if (!Array.isArray(body.tareas) || body.tareas.length === 0 || body.tareas.length > 32) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error: "Debes enviar `tareas` con entre 1 y 32 nodos DAG.",
      });
      return true;
    }

    const tokenPeticion = obtenerTokenPeticion();
    const tokenEfectivo = tokenPeticion.length >= 8 ? tokenPeticion : tokenBearer;
    const tokensOcultosDag = [tokenBearer, tokenPeticion].filter(
      (t): t is string => Boolean(t && t.length > 0),
    );

    const tareasValidas: NodoEntradaOrquestadorDagV3[] = [];
    for (let i = 0; i < body.tareas.length; i++) {
      const item = body.tareas[i];
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: `La tarea en índice ${i} debe ser un objeto JSON plano.`,
        });
        return true;
      }
      const RE_ID_DAG_PROHIBIDO = /[\s\x00-\x1f\x7f]/;
      const rec = item as Record<string, unknown>;
      if (
        typeof rec.id !== "string" ||
        rec.id.length === 0 ||
        rec.id.length > 80 ||
        RE_ID_DAG_PROHIBIDO.test(rec.id)
      ) {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: `\`id\` inválido, vacío o con espacios/caracteres de control en tarea ${i}.`,
        });
        return true;
      }
      if (
        rec.nombre !== undefined &&
        (typeof rec.nombre !== "string" || rec.nombre.length > 160 || RE_CONTROL_DAG.test(rec.nombre))
      ) {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: `\`nombre\` inválido o con caracteres de control en tarea '${rec.id}'.`,
        });
        return true;
      }
      if (
        typeof rec.motor !== "string" ||
        rec.motor.trim().length === 0 ||
        rec.motor.length > 48 ||
        RE_CONTROL_DAG.test(rec.motor)
      ) {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: `\`motor\` inválido o con caracteres de control en tarea '${rec.id}'.`,
        });
        return true;
      }

      let dependencias: string[] | undefined;
      if (rec.dependencias !== undefined) {
        if (!Array.isArray(rec.dependencias) || rec.dependencias.length > 32) {
          responderJsonAmbosTokens(400, {
            ok: false,
            error: `\`dependencias\` en tarea '${rec.id}' debe ser un arreglo de máx. 32 IDs.`,
          });
          return true;
        }
        dependencias = [];
        for (const dep of rec.dependencias) {
          if (
            typeof dep !== "string" ||
            dep.length === 0 ||
            dep.length > 80 ||
            RE_ID_DAG_PROHIBIDO.test(dep)
          ) {
            responderJsonAmbosTokens(400, {
              ok: false,
              error: `Dependencia inválida o con espacios/caracteres de control en tarea '${rec.id}'.`,
            });
            return true;
          }
          dependencias.push(dep);
        }
      }

      let archivosEscritura: string[] | undefined;
      if (rec.archivosEscritura !== undefined) {
        if (!Array.isArray(rec.archivosEscritura) || rec.archivosEscritura.length > 16) {
          responderJsonAmbosTokens(400, {
            ok: false,
            error: `\`archivosEscritura\` en tarea '${rec.id}' debe ser un arreglo de máx. 16 rutas.`,
          });
          return true;
        }
        archivosEscritura = [];
        for (const rutaEsc of rec.archivosEscritura) {
          if (
            typeof rutaEsc !== "string" ||
            rutaEsc.trim().length === 0 ||
            rutaEsc.length > 240 ||
            RE_CONTROL_DAG.test(rutaEsc)
          ) {
            responderJsonAmbosTokens(400, {
              ok: false,
              error: `Ruta en \`archivosEscritura\` inválida o con caracteres de control en tarea '${rec.id}'.`,
            });
            return true;
          }
          archivosEscritura.push(rutaEsc.trim());
        }
      }

      if (
        rec.duracionEstimadaMs !== undefined &&
        (typeof rec.duracionEstimadaMs !== "number" ||
          !Number.isFinite(rec.duracionEstimadaMs) ||
          rec.duracionEstimadaMs <= 0 ||
          rec.duracionEstimadaMs > 600_000)
      ) {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: `\`duracionEstimadaMs\` debe ser un número > 0 y <= 600.000 ms en tarea '${rec.id}'.`,
        });
        return true;
      }

      if (
        rec.casa !== undefined &&
        (typeof rec.casa !== "string" || rec.casa.length > 120 || RE_CONTROL_DAG.test(rec.casa))
      ) {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: `\`casa\` inválida en tarea '${rec.id}'.`,
        });
        return true;
      }

      if (
        rec.entrada !== undefined &&
        (!rec.entrada || typeof rec.entrada !== "object" || Array.isArray(rec.entrada))
      ) {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: `\`entrada\` debe ser un objeto JSON plano en tarea '${rec.id}'.`,
        });
        return true;
      }

      // Defensa en profundidad contra path traversal en nodos `compresor-contexto` dentro del DAG
      if (rec.motor.trim() === "compresor-contexto" && rec.entrada) {
        const entComp = rec.entrada as Record<string, unknown>;
        if (Array.isArray(entComp.archivos)) {
          for (const archItem of entComp.archivos) {
            if (!archItem || typeof archItem !== "object" || Array.isArray(archItem)) continue;
            const rArch = (archItem as Record<string, unknown>).ruta;
            if (
              typeof rArch !== "string" ||
              rArch.length === 0 ||
              rArch.length > 260 ||
              RE_CONTROL_DAG.test(rArch) ||
              rArch !== rArch.trim() ||
              rArch.includes("..") ||
              rArch.startsWith("/") ||
              rArch.startsWith("~") ||
              rArch.includes("/home/") ||
              rArch.includes("/Users/") ||
              esRutaParcheProhibida(rArch) !== null
            ) {
              responderJsonAmbosTokens(400, {
                ok: false,
                error: `Ruta de archivo inválida o prohibida en nodo compresor-contexto '${rec.id}'.`,
              });
              return true;
            }
          }
        }
      }

      tareasValidas.push({
        id: rec.id,
        ...(typeof rec.nombre === "string" && rec.nombre.trim().length > 0
          ? { nombre: redactarTokensTexto(rec.nombre.trim(), tokenPeticion) }
          : {}),
        motor: rec.motor.trim(),
        ...(dependencias ? { dependencias } : {}),
        ...(archivosEscritura ? { archivosEscritura } : {}),
        ...(typeof rec.duracionEstimadaMs === "number" ? { duracionEstimadaMs: rec.duracionEstimadaMs } : {}),
        ...(typeof rec.casa === "string" && rec.casa.trim().length > 0 ? { casa: rec.casa.trim() } : {}),
        ...(rec.entrada ? { entrada: rec.entrada as Record<string, unknown> } : {}),
      });
    }

    const construirPayloadDag = (resDag: ResultadoOrquestadorDagV3) => {
      const mapaPlan = new Map(resDag.plan.nodos.map((n) => [n.id, n]));
      const nodosUi = resDag.resultadosPorNodo.map((r) => {
        const p = mapaPlan.get(r.id);
        return {
          id: r.id,
          nombre: r.nombre,
          motor: r.motor,
          oleada: p?.oleada ?? r.oleada,
          inicioTempranoMs: p?.inicioTempranoMs ?? 0,
          finTempranoMs: p?.finTempranoMs ?? r.duracionMs,
          holguraMs: p?.holguraMs ?? 0,
          enRutaCritica: p?.enRutaCritica ?? r.enRutaCritica,
          duracionRealMs: r.duracionMs,
          ok: r.ok,
          resumen: r.resumen,
          ...(r.error ? { error: r.error } : {}),
        };
      });
      return {
        ok: resDag.ok,
        version: versionApi,
        motorPlanificacion: resDag.motorPlanificador,
        modoConexionRust: resDag.modoConexionRust,
        latenciaPlanRustUs: resDag.plan.latenciaRustUs,
        sinGpuLocal: true as const,
        oleadas: resDag.plan.oleadas,
        rutaCritica: resDag.plan.rutaCritica,
        duracionCriticaEstimadaMs: resDag.plan.duracionCriticaMs,
        duracionSecuencialEstimadaMs: resDag.plan.duracionSecuencialMs,
        duracionRealMs: resDag.duracionRealMs,
        factorAceleracionTeorico: resDag.plan.factorAceleracion,
        factorAceleracionReal: resDag.factorAceleracionReal,
        conflictosEscritura: resDag.plan.conflictosEscritura,
        conflictosResueltos: resDag.plan.conflictosResueltos,
        ...(resDag.plan.nodosEnCiclo && resDag.plan.nodosEnCiclo.length > 0
          ? { nodosEnCiclo: resDag.plan.nodosEnCiclo }
          : {}),
        nodos: nodosUi,
        reciboSha256: resDag.reciboSha256,
        ...(resDag.error ? { error: resDag.error } : {}),
      };
    };

    const tituloLimpio =
      typeof body.titulo === "string" && body.titulo.trim().length > 0
        ? redactarTokensTexto(body.titulo.trim(), tokenPeticion)
        : undefined;
    const permitirAutoSerializarConflictos = body.permitirAutoSerializarConflictos === true;
    const continuarAnteFallo = body.continuarAnteFallo === true;
    const timeoutPorNodoMs =
      typeof body.timeoutPorNodoMs === "number" && Number.isFinite(body.timeoutPorNodoMs)
        ? Math.max(200, Math.min(15_000, Math.floor(body.timeoutPorNodoMs)))
        : undefined;

    const acceptDag = typeof req?.headers?.accept === "string" ? req.headers.accept.toLowerCase() : "";
    const usarSseDag = acceptDag.includes("text/event-stream");

    if (usarSseDag) {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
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

      const escribirEventoDag = (tipo: string, payload: unknown): void => {
        if (desconectado || res.writableEnded || res.destroyed) return;
        const tipoSeguro = String(tipo).replace(/[\r\n\x00-\x1f]/g, "") || "evento";
        let serializado = redactarTokensTexto(JSON.stringify(payload), tokenPeticion);
        serializado = serializado.replace(/[\r\n\u2028\u2029]/g, " ");
        try {
          res.write(`event: ${tipoSeguro}\ndata: ${serializado}\n\n`);
        } catch {
          desconectado = true;
          abort.abort();
        }
      };

      try {
        const resDag = await ejecutarPlanDagParalelo(
          {
            titulo: tituloLimpio,
            tareas: tareasValidas,
            permitirAutoSerializarConflictos,
            continuarAnteFallo,
            timeoutPorNodoMs,
            signal: abort.signal,
            tokenOculto: tokenEfectivo,
            tokensOcultos: tokensOcultosDag,
          },
          {
            playbookAce: playbookActivo,
            tokenOculto: tokenEfectivo,
            tokensOcultos: tokensOcultosDag,
            ahora,
            onEvento: (ev) => {
              escribirEventoDag(ev.tipo, ev);
            },
          },
        );

        registrarFdrSilencioso("accion-evaluada", {
          resumen: `DAG paralelo SSE (${resDag.motorPlanificador} · ${resDag.plan.oleadas.length} oleadas · ${resDag.nodosExitosos}/${tareasValidas.length} OK)`,
          ok: resDag.ok,
          sha256: resDag.reciboSha256,
        });

        escribirEventoDag("resultado_final", construirPayloadDag(resDag));
      } catch (err) {
        escribirEventoDag("error", {
          ok: false,
          error: err instanceof Error ? err.message : "error en ejecución DAG SSE",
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

    const resDag = await ejecutarPlanDagParalelo(
      {
        titulo: tituloLimpio,
        tareas: tareasValidas,
        permitirAutoSerializarConflictos,
        continuarAnteFallo,
        timeoutPorNodoMs,
        tokenOculto: tokenEfectivo,
        tokensOcultos: tokensOcultosDag,
      },
      {
        playbookAce: playbookActivo,
        tokenOculto: tokenEfectivo,
        tokensOcultos: tokensOcultosDag,
        ahora,
      },
    );

    const payloadDag = construirPayloadDag(resDag);
    const esConflictoOCiclo =
      resDag.plan.conflictosEscritura.length > 0 ||
      (Array.isArray(resDag.plan.nodosEnCiclo) && resDag.plan.nodosEnCiclo.length > 0);
    const codigoHttp = resDag.ok ? 200 : esConflictoOCiclo ? 409 : 400;

    almacenAce?.registrarEpisodio({
      pregunta: (tituloLimpio ?? `DAG paralelo (${tareasValidas.length} tareas)`).slice(0, 600),
      dominio: "general",
      exito: resDag.ok,
      autorreparado: resDag.plan.conflictosResueltos.length > 0,
      intentos: Math.max(1, resDag.plan.oleadas.length),
      costeUsd: 0,
      ahorroPct: 100,
      duracionMs: resDag.duracionRealMs,
      reciboSha256: resDag.reciboSha256,
    });

    registrarFdrSilencioso("accion-evaluada", {
      resumen: `DAG paralelo (${resDag.motorPlanificador} · ${resDag.plan.oleadas.length} oleadas · conflictos=${resDag.plan.conflictosEscritura.length} · ${resDag.nodosExitosos}/${tareasValidas.length} OK)`,
      ok: resDag.ok,
      sha256: resDag.reciboSha256,
    });

    responderJsonAmbosTokens(codigoHttp, payloadDag, tokenPeticion);
    return true;
  }

  if (pathname === "/api/v3/inteligencia/contraste-rust") {
    const body = await exigirPostJson();
    if (!body) return true;

    if (!Array.isArray(body.pares) || body.pares.length === 0 || body.pares.length > 64) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error: "Debes enviar `pares` con entre 1 y 64 pares de color `{ id, frente, fondo }`.",
      });
      return true;
    }

    const RE_CONTROL_CONTRASTE_HTTP = /[\x00-\x1f\x7f]/;
    const RE_HEX_COLOR_ESTRICTO_HTTP = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
    const paresValidados: ParContrasteUiEntradaRustV3[] = [];
    for (let i = 0; i < body.pares.length; i++) {
      const item = body.pares[i];
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: `El par en índice ${i} debe ser un objeto JSON plano.`,
        });
        return true;
      }
      const rec = item as Record<string, unknown>;
      if (typeof rec.frente !== "string" || typeof rec.fondo !== "string") {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: `El par en índice ${i} requiere cadenas \`frente\` y \`fondo\`.`,
        });
        return true;
      }
      if (
        RE_CONTROL_CONTRASTE_HTTP.test(rec.frente) ||
        RE_CONTROL_CONTRASTE_HTTP.test(rec.fondo)
      ) {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: `El par en índice ${i} contiene caracteres de control prohibidos en \`frente\` o \`fondo\`.`,
        });
        return true;
      }
      if (
        !RE_HEX_COLOR_ESTRICTO_HTTP.test(rec.frente) ||
        !RE_HEX_COLOR_ESTRICTO_HTTP.test(rec.fondo)
      ) {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: `Los colores \`frente\` y \`fondo\` del par ${i} deben cumplir formato hexadecimal estricto #RGB o #RRGGBB.`,
        });
        return true;
      }
      let id = `par-${i + 1}`;
      if (rec.id !== undefined) {
        if (
          typeof rec.id !== "string" ||
          RE_CONTROL_CONTRASTE_HTTP.test(rec.id) ||
          rec.id.trim().length === 0 ||
          rec.id.length > 80
        ) {
          responderJsonAmbosTokens(400, {
            ok: false,
            error: `El campo \`id\` del par ${i} debe ser una cadena no vacía sin caracteres de control (máx. 80 chars).`,
          });
          return true;
        }
        id = rec.id.trim();
      }
      paresValidados.push({
        id,
        frente: rec.frente,
        fondo: rec.fondo,
        esGrande: rec.esGrande === true,
      });
    }

    const resultado = await auditarContrasteUiRust({ pares: paresValidados });
    if (!resultado.ok) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error: resultado.error ?? "Parámetros de contraste rechazados fail-closed.",
      });
      return true;
    }
    responderJsonAmbosTokens(200, {
      ...resultado,
      ok: true,
      version: versionApi,
      motorContraste: resultado.motorActivo,
      latenciaUs: resultado.latenciaRustUs,
    });
    return true;
  }

  if (pathname === "/api/v3/inteligencia/nube/stream") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderJsonAmbosTokens(403, {
        ok: false,
        error: "streaming multi-casa en nube bloqueado en Ley Directa",
      });
      return true;
    }

    const promptRaw =
      typeof body.prompt === "string"
        ? body.prompt
        : typeof body.pregunta === "string"
          ? body.pregunta
          : typeof body.mensaje === "string"
            ? body.mensaje
            : "";
    const promptTrim = promptRaw.trim();
    if (promptTrim.length < 1 || promptTrim.length > MAX_CHARS_PROMPT_STREAM_NUBE) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error: `Debes enviar \`prompt\` no vacío (máximo ${MAX_CHARS_PROMPT_STREAM_NUBE} caracteres).`,
      });
      return true;
    }

    if (body.sistema !== undefined && (typeof body.sistema !== "string" || body.sistema.length > 4_000)) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error: "`sistema` debe ser una cadena de máximo 4.000 caracteres.",
      });
      return true;
    }

    // Validación fail-closed 0 GPU local sobre cualquier destino/proveedor/URL declarado
    const casaPreferidaRaw =
      typeof body.casaPreferida === "string"
        ? body.casaPreferida.trim()
        : typeof body.proveedor === "string"
          ? body.proveedor.trim()
          : "";
    if (casaPreferidaRaw.length > 0) {
      const valCasa = validarDestinoNubeSinGpuLocal(casaPreferidaRaw);
      if (!valCasa.permitido) {
        responderJsonAmbosTokens(400, { ok: false, error: valCasa.motivo });
        return true;
      }
    }

    const endpointRaw =
      typeof body.endpointPersonalizado === "string"
        ? body.endpointPersonalizado.trim()
        : typeof body.endpoint === "string"
          ? body.endpoint.trim()
          : typeof body.url === "string"
            ? body.url.trim()
            : "";
    if (endpointRaw.length > 0) {
      const valEnd = validarDestinoNubeSinGpuLocal(endpointRaw);
      if (!valEnd.permitido) {
        responderJsonAmbosTokens(400, { ok: false, error: valEnd.motivo });
        return true;
      }
    }

    let casasOrdenValidas: string[] | undefined;
    if (body.casasOrden !== undefined) {
      if (!Array.isArray(body.casasOrden) || body.casasOrden.length > 8) {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: "`casasOrden` debe ser un arreglo de máximo 8 proveedores.",
        });
        return true;
      }
      casasOrdenValidas = [];
      for (const item of body.casasOrden) {
        if (typeof item !== "string" || item.trim().length === 0) {
          responderJsonAmbosTokens(400, {
            ok: false,
            error: "Cada entrada de `casasOrden` debe ser un nombre o URL HTTPS válida de nube.",
          });
          return true;
        }
        const valOrden = validarDestinoNubeSinGpuLocal(item.trim());
        if (!valOrden.permitido) {
          responderJsonAmbosTokens(400, { ok: false, error: valOrden.motivo });
          return true;
        }
        casasOrdenValidas.push(valOrden.proveedor);
      }
    }

    const tokenPeticion = obtenerTokenPeticion();
    const tokenEfectivo = tokenPeticion.length >= 8 ? tokenPeticion : tokenBearer;
    const tokensOcultosNube = [tokenBearer, tokenPeticion].filter(
      (t): t is string => Boolean(t && t.length > 0),
    );
    const promptSeguro = redactarTokensTexto(promptTrim, tokenPeticion);
    const sistemaSeguro =
      typeof body.sistema === "string" && body.sistema.trim().length > 0
        ? redactarTokensTexto(body.sistema.trim(), tokenPeticion)
        : undefined;
    const temperatura =
      typeof body.temperatura === "number" && Number.isFinite(body.temperatura)
        ? Math.max(0, Math.min(2, body.temperatura))
        : undefined;
    const maxTokens =
      typeof body.maxTokens === "number" && Number.isFinite(body.maxTokens)
        ? Math.max(16, Math.min(16_384, Math.floor(body.maxTokens)))
        : undefined;
    const timeoutMs =
      typeof body.timeoutMs === "number" && Number.isFinite(body.timeoutMs)
        ? Math.max(500, Math.min(8_000, Math.floor(body.timeoutMs)))
        : undefined;

    const acceptHeader = typeof req?.headers?.accept === "string" ? req.headers.accept.toLowerCase() : "";
    const prefiereJson =
      acceptHeader.includes("application/json") && !acceptHeader.includes("text/event-stream");

    if (prefiereJson) {
      const resultado = await ejecutarStreamingNubeVerificado(
        {
          prompt: promptSeguro,
          sistema: sistemaSeguro,
          casaPreferida: casaPreferidaRaw || undefined,
          casasOrden: casasOrdenValidas,
          endpointPersonalizado: endpointRaw || undefined,
          temperatura,
          maxTokens,
          timeoutMs,
        },
        {
          playbookAce: playbookActivo,
          tokenOculto: tokenEfectivo,
          tokensOcultos: tokensOcultosNube,
          ahora,
        },
      );

      registrarFdrSilencioso("accion-evaluada", {
        resumen: `streaming nube JSON (${resultado.modo} · casa=${resultado.casaGanadora} · fragmentos=${resultado.fragmentosEmitidos})`,
        ok: resultado.ok,
        sha256: resultado.reciboSha256,
      });

      responderJsonAmbosTokens(
        resultado.ok ? 200 : 400,
        { ...resultado, version: versionApi },
        tokenPeticion,
      );
      return true;
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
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

    const escribirEventoNube = (tipo: string, payload: unknown): void => {
      if (desconectado || res.writableEnded || res.destroyed) return;
      const tipoSeguro = String(tipo).replace(/[\r\n\x00-\x1f]/g, "") || "evento";
      let serializado = redactarTokensTexto(JSON.stringify(payload), tokenPeticion);
      serializado = serializado.replace(/[\r\n\u2028\u2029]/g, " ");
      try {
        res.write(`event: ${tipoSeguro}\ndata: ${serializado}\n\n`);
      } catch {
        desconectado = true;
        abort.abort();
      }
    };

    try {
      const resultado = await ejecutarStreamingNubeVerificado(
        {
          prompt: promptSeguro,
          sistema: sistemaSeguro,
          casaPreferida: casaPreferidaRaw || undefined,
          casasOrden: casasOrdenValidas,
          endpointPersonalizado: endpointRaw || undefined,
          temperatura,
          maxTokens,
          timeoutMs,
          signal: abort.signal,
        },
        {
          playbookAce: playbookActivo,
          tokenOculto: tokenEfectivo,
          tokensOcultos: tokensOcultosNube,
          ahora,
          onEvento: (ev) => {
            escribirEventoNube(ev.tipo, ev);
          },
        },
      );

      registrarFdrSilencioso("accion-evaluada", {
        resumen: `streaming nube SSE (${resultado.modo} · casa=${resultado.casaGanadora} · fragmentos=${resultado.fragmentosEmitidos})`,
        ok: resultado.ok,
        sha256: resultado.reciboSha256,
      });

      escribirEventoNube("resultado_final", { ...resultado, version: versionApi });
    } catch (err) {
      escribirEventoNube("error", {
        ok: false,
        error: err instanceof Error ? err.message : "error en streaming multi-casa nube",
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

  if (pathname === "/api/v3/inteligencia/swe-autonomo") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderJsonAmbosTokens(403, { ok: false, error: "agente SWE autónomo bloqueado en Ley Directa" });
      return true;
    }

    const tareaRaw =
      typeof body.tarea === "string"
        ? body.tarea
        : typeof body.objetivo === "string"
          ? body.objetivo
          : typeof body.mensaje === "string"
            ? body.mensaje
            : "";
    const tarea = tareaRaw.trim();
    if (tarea.length < 1 || tarea.length > 4_000) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error: "Debes enviar `tarea` de entre 1 y 4.000 caracteres.",
      });
      return true;
    }

    let lenguaje: LenguajeSweV3 | undefined;
    if (body.lenguaje !== undefined) {
      if (body.lenguaje === "python" || body.lenguaje === "javascript") {
        lenguaje = body.lenguaje;
      } else {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: "`lenguaje` debe ser `python` o `javascript`.",
        });
        return true;
      }
    }

    const tokenPeticion = obtenerTokenPeticion();
    const tokenEfectivo = tokenPeticion.length >= 8 ? tokenPeticion : tokenBearer;
    const tareaSegura = redactarTokensTexto(tarea, tokenPeticion);

    let archivosSeguros: ArchivoProyectoSweV3[] | undefined;
    if (body.archivos !== undefined) {
      if (!Array.isArray(body.archivos) || body.archivos.length > 16) {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: "`archivos` debe ser un arreglo de máximo 16 archivos.",
        });
        return true;
      }
      archivosSeguros = [];
      for (const item of body.archivos) {
        if (!item || typeof item !== "object" || Array.isArray(item)) {
          responderJsonAmbosTokens(400, {
            ok: false,
            error: "Cada elemento de `archivos` debe ser un objeto `{ ruta, contenido }`.",
          });
          return true;
        }
        const rec = item as Record<string, unknown>;
        if (typeof rec.ruta !== "string" || typeof rec.contenido !== "string") {
          responderJsonAmbosTokens(400, {
            ok: false,
            error: "Cada archivo requiere cadenas `ruta` y `contenido`.",
          });
          return true;
        }
        const rutaLimpia = rec.ruta.trim();
        if (rutaLimpia.length === 0 || rutaLimpia.length > 240) {
          responderJsonAmbosTokens(400, {
            ok: false,
            error: "La `ruta` de cada archivo debe tener entre 1 y 240 caracteres.",
          });
          return true;
        }
        if (Buffer.byteLength(rec.contenido, "utf8") > 64 * 1024) {
          responderJsonAmbosTokens(400, {
            ok: false,
            error: `El archivo \`${rutaLimpia}\` supera el límite de 64 KB.`,
          });
          return true;
        }
        archivosSeguros.push({
          ruta: redactarTokensTexto(rutaLimpia, tokenPeticion),
          contenido: redactarTokensTexto(rec.contenido, tokenPeticion),
        });
      }
    }

    const resSwe = await ejecutarAgenteSweAutonomo(
      {
        objetivo: tareaSegura,
        lenguaje,
        archivos: archivosSeguros,
        compilarArtefacto: true,
      },
      {
        playbookAce: playbookActivo,
        tokenOculto: tokenEfectivo,
        ahora,
      },
    );

    const artefactoConVista = adjuntarVistaUrlArtefacto(resSwe.artefactoInteractivo);
    const impactadosSet = new Set<string>();
    for (const [k, deps] of Object.entries(resSwe.grafoDependencias.impacto)) {
      if (deps.length > 0) impactadosSet.add(k);
      for (const d of deps) impactadosSet.add(d);
    }
    for (const a of resSwe.parcheGanador?.archivos ?? []) {
      impactadosSet.add(a.ruta);
    }
    const archivosImpactados = [...impactadosSet].slice(0, 24);

    const parchesUi = (resSwe.parcheGanador?.archivos ?? []).map((a) => ({
      ruta: a.ruta,
      lineasAgregadas: a.lineasAgregadas,
      lineasEliminadas: a.lineasEliminadas,
      sha256Antes: a.sha256Antes,
      sha256Despues: a.sha256Despues,
      diffUnificado: a.diffUnificado,
    }));

    const pruebasAntesUi = {
      pasadas: resSwe.verificacionAntes.pruebasPasadas,
      totales: resSwe.verificacionAntes.pruebasTotales,
      resumen:
        resSwe.verificacionAntes.detallesFallos[0] ??
        resSwe.verificacionAntes.error ??
        `${resSwe.verificacionAntes.pruebasPasadas}/${resSwe.verificacionAntes.pruebasTotales} pruebas antes del parche`,
    };
    const pruebasDespuesUi = {
      pasadas: resSwe.verificacionDespues.pruebasPasadas,
      totales: resSwe.verificacionDespues.pruebasTotales,
      resumen: resSwe.verificacionDespues.ok
        ? `${resSwe.verificacionDespues.pruebasPasadas}/${resSwe.verificacionDespues.pruebasTotales} pruebas aprobadas en ${resSwe.verificacionDespues.motorSandbox}`
        : (resSwe.verificacionDespues.detallesFallos[0] ??
            resSwe.verificacionDespues.error ??
            `${resSwe.verificacionDespues.pruebasPasadas}/${resSwe.verificacionDespues.pruebasTotales} pruebas tras parche`),
    };

    almacenAce?.registrarEpisodio({
      pregunta: tareaSegura.slice(0, 600),
      dominio: "codigo",
      exito: resSwe.ok,
      autorreparado:
        resSwe.verificacionDespues.pruebasPasadas > resSwe.verificacionAntes.pruebasPasadas,
      intentos: Math.max(1, resSwe.candidatosEvaluados.length),
      costeUsd: 0,
      ahorroPct: 100,
      duracionMs: resSwe.duracionTotalMs,
      reciboSha256: resSwe.manifiestoSha256,
    });

    registrarFdrSilencioso("accion-evaluada", {
      resumen: `agente SWE autónomo (${resSwe.motorRust}/${resSwe.modoConexionRust} · ${pruebasAntesUi.pasadas}/${pruebasAntesUi.totales}→${pruebasDespuesUi.pasadas}/${pruebasDespuesUi.totales} · parches=${parchesUi.length})`,
      ok: resSwe.ok,
      sha256: resSwe.manifiestoSha256,
    });

    responderJsonAmbosTokens(
      resSwe.ok ? 200 : 400,
      {
        ok: resSwe.ok,
        version: versionApi,
        tarea: tareaSegura,
        lenguaje: resSwe.lenguaje,
        motorRust: resSwe.motorRust,
        modoConexionRust: resSwe.modoConexionRust,
        latenciaRustUs: resSwe.latenciaRustUs,
        duracionTotalMs: resSwe.duracionTotalMs,
        sinGpuLocal: true,
        copiaEfimeraAislada: true,
        pruebasAntes: pruebasAntesUi,
        pruebasDespues: pruebasDespuesUi,
        grafoImpacto: {
          archivosAnalizados: resSwe.grafoDependencias.archivosAnalizados,
          aristasDependencia: resSwe.grafoDependencias.aristas.length,
          ciclosDetectados: resSwe.grafoDependencias.ciclos.length,
          archivosImpactados,
        },
        parches: parchesUi,
        totalAgregadas: resSwe.parcheGanador?.totalAgregadas ?? 0,
        totalEliminadas: resSwe.parcheGanador?.totalEliminadas ?? 0,
        auditoriaSeguridad: {
          seguro: resSwe.parcheGanador
            ? resSwe.parcheGanador.seguro
            : resSwe.hallazgosSeguridad.length === 0,
          hallazgosCount: resSwe.hallazgosSeguridad.length,
        },
        reglaAceCurada: resSwe.deltaAceCurado?.regla?.estrategia ?? null,
        manifiestoSha256: resSwe.manifiestoSha256,
        artefactoInteractivo: artefactoConVista,
      },
      tokenPeticion,
    );
    return true;
  }

  if (pathname === "/api/v3/inteligencia/automejorar") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderJsonAmbosTokens(403, {
        ok: false,
        error: "automejora recursiva bloqueada en Ley Directa",
      });
      return true;
    }

    const tokenPeticion = obtenerTokenPeticion();
    const normalizarRiesgo = (v: number): number => {
      if (!Number.isFinite(v) || v <= 0) return 0;
      const norm = v > 1 ? v / 100 : v;
      return Math.min(1, Math.round(norm * 1000) / 1000);
    };

    let tmpAlmacenAuto: AlmacenCognitivoAceV3 | null = null;
    try {
      const almacenEfectivo =
        almacenAce ?? (tmpAlmacenAuto = crearAlmacenCognitivoAce({ ahora }));
      const rep = await ejecutarAutomejoraRecursivaEsme({
        almacenAce: almacenEfectivo,
        playbookAce: playbookActivo,
        ahora,
      });

      registrarFdrSilencioso("accion-evaluada", {
        resumen: `automejora recursiva (${rep.motorRust} · ${rep.archivosAuditados} archivos · reglas ${rep.reglasAntes}→${rep.reglasDespues} · mejora=${rep.mejoraAproxPct}%)`,
        ok: true,
        sha256: rep.selloSha256,
      });

      responderJsonAmbosTokens(
        200,
        {
          ok: true,
          version: versionApi,
          motorRust: rep.motorRust,
          latenciaRustUs: rep.latenciaRustUs,
          archivosAuditados: rep.archivosAuditados,
          ciclosDetectados: rep.ciclosDetectados,
          hotspotsCodigo: rep.hotspotsCodigo.map((h) => ({
            ruta: h.ruta,
            puntajeRiesgo: normalizarRiesgo(h.puntajeRiesgo),
            motivo: h.motivo,
          })),
          reglasAntes: rep.reglasAntes,
          reglasDespues: rep.reglasDespues,
          reglasSintetizadas: rep.reglasSintetizadas.map((r) => r.estrategia),
          propuestasPrioritarias: rep.propuestasPrioritarias.map((p) => ({
            titulo: p.titulo,
            impacto: `${p.prioridad} (+${p.impactoEstimadoPct}%)`,
            rutaObjetivo: p.rutaObjetivo ?? "",
          })),
          mejoraAproxPct: rep.mejoraAproxPct,
          soloLecturaRepo: rep.soloLecturaRepoVerificado,
          selloSha256: rep.selloSha256,
        },
        tokenPeticion,
      );
    } finally {
      tmpAlmacenAuto?.cerrar();
    }
    return true;
  }

  if (pathname === "/api/v3/inteligencia/torneo") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderJsonAmbosTokens(403, {
        ok: false,
        error: "torneo multimodelo en nube bloqueado en Ley Directa",
      });
      return true;
    }

    const preguntaRaw =
      typeof body.pregunta === "string"
        ? body.pregunta
        : typeof body.mensaje === "string"
          ? body.mensaje
          : "";
    const pregunta = preguntaRaw.trim();
    if (pregunta.length < 1 || pregunta.length > 4_000) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error: "Debes enviar `pregunta` de entre 1 y 4.000 caracteres.",
      });
      return true;
    }

    let lenguajeTorneo: LenguajePoliglotaV3 | undefined;
    if (body.lenguaje !== undefined) {
      if (body.lenguaje === "python" || body.lenguaje === "javascript" || body.lenguaje === "sql") {
        lenguajeTorneo = body.lenguaje;
      } else {
        responderJsonAmbosTokens(400, {
          ok: false,
          error: "`lenguaje` debe ser `python`, `javascript` o `sql`.",
        });
        return true;
      }
    }

    const tokenPeticion = obtenerTokenPeticion();
    const tokenEfectivo = tokenPeticion.length >= 8 ? tokenPeticion : tokenBearer;
    const preguntaSegura = redactarTokensTexto(pregunta, tokenPeticion);

    const resTorneo = await ejecutarTorneoMultimodeloNube(
      {
        pregunta: preguntaSegura,
        lenguaje: lenguajeTorneo,
        permitirLlmNube: body.permitirLlmNube === true,
      },
      {
        playbookAce: playbookActivo,
        tokenOculto: tokenEfectivo,
        ahora,
      },
    );

    const artefactoCompConVista = adjuntarVistaUrlArtefacto(resTorneo.artefactoComparativo);
    const rankingUi = resTorneo.participantes.map((p) => ({
      id: p.id,
      casa: p.casa,
      elo: p.elo,
      wilsonInferior: p.wilsonInferior,
      puntajePareto: p.puntajePareto,
      enFronteraPareto: p.enFronteraPareto,
      descalificado: p.descalificado,
    }));

    almacenAce?.registrarEpisodio({
      pregunta: preguntaSegura.slice(0, 600),
      dominio: resTorneo.dominio,
      exito: resTorneo.ok,
      autorreparado: false,
      intentos: Math.max(1, resTorneo.participantes.length),
      costeUsd: resTorneo.costeTotalUsd,
      ahorroPct: resTorneo.costeTotalUsd === 0 ? 100 : 85,
      duracionMs: resTorneo.duracionTotalMs,
      reciboSha256: resTorneo.reciboSha256,
    });

    registrarFdrSilencioso("accion-evaluada", {
      resumen: `torneo nube (${resTorneo.motorTorneoRust} · ganador=${resTorneo.ganadorId ?? "n/a"} · consenso=${resTorneo.consensoPct}%)`,
      ok: resTorneo.ok,
      sha256: resTorneo.reciboSha256,
    });

    responderJsonAmbosTokens(
      resTorneo.ok ? 200 : 400,
      {
        ok: resTorneo.ok,
        version: versionApi,
        sinGpuLocal: true,
        ganadorId: resTorneo.ganadorId ?? "",
        consensoPct: resTorneo.consensoPct,
        motorElo: resTorneo.motorTorneoRust,
        latenciaRustUs: resTorneo.latenciaRustUs,
        ranking: rankingUi,
        sha256: resTorneo.reciboSha256,
        artefactoComparativo: artefactoCompConVista,
      },
      tokenPeticion,
    );
    return true;
  }

  if (pathname === "/api/v3/inteligencia/grafo-cognitivo") {
    if (!exigirGet()) return true;
    let consultaRaw = "";
    if (typeof req?.url === "string") {
      try {
        const parsed = new URL(req.url, "http://127.0.0.1");
        consultaRaw = parsed.searchParams.get("q") ?? "";
      } catch {
        consultaRaw = "";
      }
    }
    if (consultaRaw.length > 512) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error: "El parámetro `q` supera el máximo permitido (512 caracteres).",
      });
      return true;
    }

    const tokenPeticion = obtenerTokenPeticion();
    const consultaLimpia = redactarTokensTexto(consultaRaw.trim(), tokenPeticion);

    const adaptadorMenteViva = {
      obtenerGrafo: async (): Promise<GrafoMenteViva> => {
        const crudo = await Promise.resolve(menteViva.obtenerGrafo());
        const ahoraIso = ahora().toISOString();
        const nodosConvertidos: NodoMenteViva[] = crudo.nodos.map((n, idx) => ({
          id: n.id,
          texto: n.texto,
          nivel:
            n.nivel === "hold" || n.nivel === "constraint" || n.nivel === "context"
              ? n.nivel
              : "context",
          validoDesde: ahoraIso,
          ...(n.reemplazadoEn ? { reemplazadoEn: n.reemplazadoEn } : {}),
          confianza:
            typeof n.confianza === "number" && Number.isFinite(n.confianza) ? n.confianza : 0.85,
          dominio: typeof n.dominio === "string" && n.dominio.trim() ? n.dominio : "general",
          origen: "mente-viva",
          sha256: `mv-${idx}-${n.id}`,
        }));
        const activos = nodosConvertidos.filter((n) => !n.reemplazadoEn).length;
        return {
          nodos: nodosConvertidos,
          aristas: [],
          estadisticas: {
            totalNodos: nodosConvertidos.length,
            activos,
            reemplazados: nodosConvertidos.length - activos,
            archivados: 0,
            porNivel: {
              hold: nodosConvertidos.filter((n) => n.nivel === "hold").length,
              constraint: nodosConvertidos.filter((n) => n.nivel === "constraint").length,
              context: nodosConvertidos.filter((n) => n.nivel === "context").length,
            },
            totalAristas: 0,
            cargaSinapticaActiva: activos,
          },
          ultimoSuenio: null,
        };
      },
    };

    let tmpAlmacen: AlmacenCognitivoAceV3 | null = null;
    try {
      const almacenEfectivo = almacenAce ?? (tmpAlmacen = crearAlmacenCognitivoAce({ ahora }));
      const grafo = await construirGrafoCognitivoUnificado({
        almacenAce: almacenEfectivo,
        menteViva: adaptadorMenteViva,
        consulta: consultaLimpia || undefined,
        ancho: 760,
        alto: 360,
        ahora,
      });

      const nodosUi = grafo.nodos.map((n) => ({
        id: n.id,
        tipo:
          n.nivel === "procedimental"
            ? ("regla-ace" as const)
            : n.nivel === "episodica"
              ? ("episodio" as const)
              : n.nivel === "semantica"
                ? n.activo
                  ? ("hecho-semantico" as const)
                  : ("hecho-sustituido" as const)
                : ("memoria-viva" as const),
        titulo: n.etiqueta,
        detalle: n.resumen,
        dominio: n.dominio,
        x: n.x,
        y: n.y,
        peso: n.peso,
        confianzaWilson: n.confianza,
        ...(n.relevanciaBusqueda > 0 ? { puntajeRrf: n.relevanciaBusqueda } : {}),
        activo: n.activo,
      }));
      const aristasUi = grafo.aristas.map((a) => ({
        origen: a.origen,
        destino: a.destino,
        tipo: a.tipo,
        peso: a.peso,
      }));
      const hechosActivos = grafo.nodos.filter((n) => n.nivel === "semantica" && n.activo).length;

      responderJsonAmbosTokens(
        200,
        {
          ok: true,
          version: versionApi,
          motorFisica: grafo.motorFisica,
          latenciaRustUs: grafo.latenciaRustUs,
          consulta: grafo.consulta ?? "",
          nodos: nodosUi,
          aristas: aristasUi,
          estadisticas: {
            totalNodos: grafo.estadisticas.totalNodos,
            totalAristas: grafo.estadisticas.totalAristas,
            reglasAce: grafo.estadisticas.porNivel.procedimental,
            episodios: grafo.estadisticas.porNivel.episodica,
            hechosActivos,
            contradiccionesResueltas: grafo.estadisticas.contradiccionesVisibles,
          },
          selloSha256: grafo.selloSha256,
        },
        tokenPeticion,
      );
    } finally {
      tmpAlmacen?.cerrar();
    }
    return true;
  }

  if (pathname === "/api/v3/inteligencia/evolucionar") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderJsonAmbosTokens(403, { ok: false, error: "evolución MCTS bloqueada en Ley Directa" });
      return true;
    }

    const preguntaRaw =
      typeof body.pregunta === "string"
        ? body.pregunta
        : typeof body.objetivo === "string"
          ? body.objetivo
          : typeof body.mensaje === "string"
            ? body.mensaje
            : "";
    const pregunta = preguntaRaw.trim();
    if (pregunta.length < 1 || pregunta.length > 4_000) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error: "Debes enviar `pregunta` de entre 1 y 4.000 caracteres.",
      });
      return true;
    }

    if (body.codigoSemilla !== undefined && (typeof body.codigoSemilla !== "string" || body.codigoSemilla.length > 32_768)) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error: "`codigoSemilla` debe ser una cadena de máximo 32.768 caracteres.",
      });
      return true;
    }

    const tokenPeticion = obtenerTokenPeticion();
    const tokenEfectivo = tokenPeticion.length >= 8 ? tokenPeticion : tokenBearer;
    const preguntaSegura = redactarTokensTexto(pregunta, tokenPeticion);
    const codigoSemillaSegura =
      typeof body.codigoSemilla === "string" && body.codigoSemilla.trim().length > 0
        ? redactarTokensTexto(body.codigoSemilla, tokenPeticion)
        : undefined;
    const lenguajeRaw = body.lenguaje ?? body.lenguajePreferido;
    const lenguajeSolicitado: LenguajePoliglotaV3 | undefined =
      lenguajeRaw === "python" || lenguajeRaw === "javascript" || lenguajeRaw === "sql"
        ? lenguajeRaw
        : undefined;
    const generaciones =
      typeof body.generaciones === "number" && Number.isFinite(body.generaciones)
        ? Math.max(2, Math.min(3, Math.floor(body.generaciones)))
        : 2;
    const permitirLlm = body.permitirLlm === true;
    const dominioExplicit =
      typeof body.dominio === "string" && body.dominio.trim().length > 0
        ? redactarTokensTexto(body.dominio.trim().slice(0, 64), tokenPeticion)
        : undefined;

    const resEvo = await ejecutarEvolucionMcts(
      {
        objetivo: preguntaSegura,
        lenguaje: lenguajeSolicitado,
        codigoSemilla: codigoSemillaSegura,
        generaciones,
        permitirLlm,
        compilarArtefacto: true,
      },
      {
        playbookAce: playbookActivo,
        tokenOculto: tokenEfectivo,
        ahora,
      },
    );

    const dominioEfectivo = dominioExplicit ?? inferirDominioEpisodio(preguntaSegura, resEvo.lenguaje);
    const artefactoConVista = adjuntarVistaUrlArtefacto(resEvo.artefactoInteractivo);
    const costeUsd =
      Math.round(resEvo.nodos.reduce((acc, n) => acc + n.costeUsd, 0) * 1_000_000) / 1_000_000;

    const historialGeneraciones = resEvo.generaciones.map((g) => {
      const nodosGen = resEvo.nodos.filter((n) => n.generacion === g.generacion);
      const fitnessPromedio =
        nodosGen.length > 0
          ? Math.round(
              (nodosGen.reduce((acc, n) => acc + Math.min(100, n.fitnessPareto * 100), 0) /
                nodosGen.length) *
                10,
            ) / 10
          : 0;
      return {
        generacion: g.generacion,
        mejorFitness: g.mejorPuntajePct,
        fitnessPromedio,
        candidatosEvaluados: g.candidatosEvaluados,
        ganadorId: g.mejorId ?? "",
      };
    });

    const candidatos = resEvo.nodos.map((n) => ({
      id: n.id,
      padreId: n.padreId ?? "",
      generacion: n.generacion,
      estrategia: n.estrategia,
      lenguaje: n.lenguaje,
      pruebasPasadas: n.pruebasPasadas,
      pruebasTotales: n.pruebasCorridas,
      puntuacionFitness: Math.min(100, Math.round(n.fitnessPareto * 1000) / 10),
      ucb1: Math.round(n.ucb1 * 1000) / 1000,
      enFronteraPareto: n.enFronteraPareto,
      dominado: n.dominado,
      latenciaSandboxMs: n.latenciaMs,
      ...(n.mutacionAplicada ? { mutacionAplicada: n.mutacionAplicada } : {}),
      ...(n.diagnostico ? { errorDetectado: n.diagnostico } : {}),
    }));

    const ganadorObj = resEvo.ganador
      ? {
          id: resEvo.ganador.id,
          generacion: resEvo.ganador.generacion,
          estrategia: resEvo.ganador.estrategia,
          lenguaje: resEvo.ganador.lenguaje,
          puntuacionFitness: Math.min(100, Math.round(resEvo.ganador.fitnessPareto * 1000) / 10),
          pruebasPasadas: resEvo.ganador.pruebasPasadas,
          pruebasTotales: resEvo.ganador.pruebasCorridas,
          codigoVerificado: resEvo.ganador.codigo,
          salidaVerificada: resEvo.ganador.stdout ?? "",
        }
      : {
          id: "",
          generacion: 0,
          estrategia: "sin-ganador",
          lenguaje: resEvo.lenguaje,
          puntuacionFitness: 0,
          pruebasPasadas: 0,
          pruebasTotales: 0,
          codigoVerificado: "",
          salidaVerificada: "",
        };

    const auditoriaRust = {
      seguro: resEvo.auditoriaGanador?.seguro ?? false,
      hallazgosCount: resEvo.auditoriaGanador?.hallazgos.length ?? 0,
      entropiaMaxima: resEvo.auditoriaGanador?.entropiaMaxima ?? 0,
    };

    almacenAce?.registrarEpisodio({
      pregunta: preguntaSegura.slice(0, 600),
      dominio: inferirDominioEpisodio(preguntaSegura, resEvo.lenguaje),
      exito: resEvo.ok,
      autorreparado: resEvo.mejoraFitnessPct > 0,
      intentos: Math.max(1, resEvo.nodos.length),
      costeUsd,
      ahorroPct: costeUsd === 0 ? 100 : 85,
      duracionMs: resEvo.duracionTotalMs,
      reciboSha256: resEvo.reciboSha256,
    });

    registrarFdrSilencioso("accion-evaluada", {
      resumen: `evolución MCTS (${resEvo.motorNucleo} · ${resEvo.generacionesEjecutadas} gen · ${resEvo.nodos.length} nodos · ganador=${ganadorObj.id || "n/a"})`,
      ok: resEvo.ok,
      sha256: resEvo.reciboSha256,
    });

    responderJsonAmbosTokens(
      resEvo.ok ? 200 : 400,
      {
        ok: resEvo.ok,
        version: versionApi,
        pregunta: preguntaSegura,
        dominio: dominioEfectivo,
        motorSeleccion: resEvo.motorNucleo,
        latenciaRustUs: resEvo.latenciaRustUs,
        duracionTotalMs: resEvo.duracionTotalMs,
        generacionesEjecutadas: resEvo.generacionesEjecutadas,
        historialGeneraciones,
        candidatos,
        ganador: ganadorObj,
        auditoriaRust,
        mejoraNetoPts: Math.round(resEvo.mejoraFitnessPct * 10) / 10,
        costeUsd,
        reglaAceCurada: resEvo.deltaAceCurado?.regla?.estrategia ?? null,
        reciboSha256: resEvo.reciboSha256,
        artefactoInteractivo: artefactoConVista,
      },
      tokenPeticion,
    );
    return true;
  }

  if (pathname === "/api/v3/inteligencia/playbook") {
    if (!exigirGet()) return true;
    responderJsonAmbosTokens(200, playbookActivo.resumenPlaybookAce());
    return true;
  }

  if (pathname === "/api/v3/inteligencia/motores") {
    if (!exigirGet()) return true;
    const resumenMotores = await descubrirMotoresRealesHost();
    responderJsonAmbosTokens(200, resumenMotores);
    return true;
  }

  if (pathname === "/api/v3/inteligencia/memoria-cognitiva") {
    if (!exigirGet()) return true;
    let resumen;
    if (almacenAce) {
      resumen = almacenAce.obtenerResumenCognitivo();
    } else {
      const tmp = crearAlmacenCognitivoAce({ ahora });
      try {
        resumen = tmp.obtenerResumenCognitivo();
      } finally {
        tmp.cerrar();
      }
    }
    responderJsonAmbosTokens(200, resumen);
    return true;
  }

  if (pathname === "/api/v3/inteligencia/escalera") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderJsonAmbosTokens(403, { ok: false, error: "escalera de modelos verificada bloqueada en Ley Directa" });
      return true;
    }

    const preguntaRaw =
      typeof body.pregunta === "string"
        ? body.pregunta
        : typeof body.mensaje === "string"
          ? body.mensaje
          : "";
    const pregunta = preguntaRaw.trim();
    if (pregunta.length < 1 || pregunta.length > 12_000) {
      responderJsonAmbosTokens(400, { ok: false, error: "Debes enviar `pregunta` de entre 1 y 12.000 caracteres." });
      return true;
    }

    const tokenPeticion = obtenerTokenPeticion();
    const tokenEfectivo = tokenPeticion.length >= 8 ? tokenPeticion : tokenBearer;
    const forzarBestOfN = body.forzarBestOfN === true;
    const lenguajePreferido: LenguajePoliglotaV3 | undefined =
      body.lenguajePreferido === "python" ||
      body.lenguajePreferido === "javascript" ||
      body.lenguajePreferido === "sql"
        ? body.lenguajePreferido
        : undefined;
    const numeroCandidatos: 2 | 3 | undefined =
      body.numeroCandidatos === 2 || body.numeroCandidatos === 3 ? body.numeroCandidatos : undefined;
    const permitirNube = body.permitirNube === true;
    const timeoutMs = typeof body.timeoutMs === "number" ? body.timeoutMs : undefined;

    const resultado = await ejecutarEscaleraVerificada(
      {
        pregunta: redactarTokensTexto(pregunta, tokenPeticion),
        forzarBestOfN,
        lenguajePreferido,
        numeroCandidatos,
        permitirNube,
        timeoutMs,
      },
      {
        playbookAce: playbookActivo,
        puenteCasas,
        tokenOculto: tokenEfectivo,
        ahora,
      },
    );

    almacenAce?.registrarEpisodio({
      pregunta: redactarTokensTexto(pregunta, tokenPeticion).slice(0, 600),
      dominio: inferirDominioEpisodio(pregunta, resultado.lenguajeGanador),
      exito: resultado.ok,
      autorreparado: false,
      intentos: Math.max(1, resultado.trazaEscalera.length),
      costeUsd: resultado.economia.costeRealUsd,
      ahorroPct: resultado.economia.ahorroPct,
      duracionMs: resultado.duracionTotalMs,
      reciboSha256: resultado.reciboSha256,
    });

    registrarFdrSilencioso("accion-evaluada", {
      resumen: `escalera verificada P${resultado.peldanoGanador} (${resultado.nombrePeldanoGanador} · $${resultado.economia.costeRealUsd} · ahorro=${resultado.economia.ahorroPct}%)`,
      ok: resultado.ok,
      sha256: resultado.reciboSha256,
    });

    responderJsonAmbosTokens(resultado.ok ? 200 : 400, resultado, tokenPeticion);
    return true;
  }

  if (pathname === "/api/v3/inteligencia/investigar") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderJsonAmbosTokens(403, { ok: false, error: "investigación Co-STORM bloqueada en Ley Directa" });
      return true;
    }

    const temaRaw =
      typeof body.tema === "string"
        ? body.tema
        : typeof body.pregunta === "string"
          ? body.pregunta
          : typeof body.mensaje === "string"
            ? body.mensaje
            : "";
    const tema = temaRaw.trim();
    if (tema.length < 1 || tema.length > 4_000) {
      responderJsonAmbosTokens(400, { ok: false, error: "Debes enviar `tema` (o `pregunta`) de entre 1 y 4.000 caracteres." });
      return true;
    }

    if (body.urlsFuentes !== undefined && (!Array.isArray(body.urlsFuentes) || body.urlsFuentes.length > 12)) {
      responderJsonAmbosTokens(400, { ok: false, error: "`urlsFuentes` debe ser un arreglo de máximo 12 URLs." });
      return true;
    }
    if (
      body.textosComparados !== undefined &&
      (!Array.isArray(body.textosComparados) || body.textosComparados.length > 16)
    ) {
      responderJsonAmbosTokens(400, { ok: false, error: "`textosComparados` debe ser un arreglo de máximo 16 elementos." });
      return true;
    }

    const tokenPeticion = obtenerTokenPeticion();
    const tokenEfectivo = tokenPeticion.length >= 8 ? tokenPeticion : tokenBearer;
    const buscarWeb = typeof body.buscarWeb === "boolean" ? body.buscarWeb : undefined;
    const idioma: "es" | "en" | "ambos" | undefined =
      body.idioma === "es" || body.idioma === "en" || body.idioma === "ambos" ? body.idioma : undefined;
    const maxFuentes = typeof body.maxFuentes === "number" ? body.maxFuentes : undefined;
    const urlsFuentes = Array.isArray(body.urlsFuentes)
      ? body.urlsFuentes.filter((u): u is string => typeof u === "string" && u.trim().length > 0).slice(0, 6)
      : undefined;
    const textosComparados: (string | FuenteTextoComparadoV3)[] | undefined = Array.isArray(body.textosComparados)
      ? body.textosComparados
          .slice(0, 8)
          .map((item): string | FuenteTextoComparadoV3 | null => {
            if (typeof item === "string" && item.trim().length > 0) {
              return redactarTokensTexto(item, tokenPeticion);
            }
            if (item && typeof item === "object" && !Array.isArray(item)) {
              const r = item as Record<string, unknown>;
              if (typeof r.titulo === "string" && typeof r.extracto === "string") {
                return {
                  ...(typeof r.id === "string" ? { id: r.id } : {}),
                  titulo: redactarTokensTexto(r.titulo, tokenPeticion),
                  extracto: redactarTokensTexto(r.extracto, tokenPeticion),
                };
              }
            }
            return null;
          })
          .filter((x): x is string | FuenteTextoComparadoV3 => x !== null)
      : undefined;

    const resultado = await ejecutarInvestigacionProfundaStorm(
      {
        tema: redactarTokensTexto(tema, tokenPeticion),
        buscarWeb,
        idioma,
        maxFuentes,
        urlsFuentes,
        textosComparados,
      },
      {
        tokenOculto: tokenEfectivo,
        ahora,
      },
    );

    almacenAce?.registrarEpisodio({
      pregunta: redactarTokensTexto(tema, tokenPeticion).slice(0, 600),
      dominio: "investigacion",
      exito: resultado.ok,
      autorreparado: false,
      intentos: 1,
      costeUsd: 0,
      ahorroPct: 92,
      duracionMs: resultado.duracionTotalMs,
      reciboSha256: resultado.reciboSha256,
    });

    registrarFdrSilencioso("accion-evaluada", {
      resumen: `investigación Co-STORM ${resultado.investigacionId} (${resultado.estadoWeb} · ${resultado.perspectivas.length} perspectivas · ${resultado.contradiccionesDetectadas.length} contradicciones)`,
      ok: resultado.ok,
      sha256: resultado.reciboSha256,
    });

    const artefactoConVista = adjuntarVistaUrlArtefacto(resultado.artefactoInteractivo);
    const payloadInvestigacion = artefactoConVista
      ? { ...resultado, artefactoInteractivo: artefactoConVista }
      : resultado;

    responderJsonAmbosTokens(resultado.ok ? 200 : 400, payloadInvestigacion, tokenPeticion);
    return true;
  }

  if (pathname === "/api/v3/inteligencia/artefacto") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderJsonAmbosTokens(403, { ok: false, error: "compilación de artefacto interactivo bloqueada en Ley Directa" });
      return true;
    }

    const tipo = body.tipo;
    if (
      tipo !== "simulador-financiero" &&
      tipo !== "matriz-investigacion" &&
      tipo !== "tablero-comparativo"
    ) {
      responderJsonAmbosTokens(400, {
        ok: false,
        error:
          "Debes indicar `tipo` válido: `simulador-financiero`, `matriz-investigacion` o `tablero-comparativo`.",
      });
      return true;
    }

    const titulo = typeof body.titulo === "string" ? body.titulo.trim() : "";
    if (!titulo || titulo.length > 240) {
      responderJsonAmbosTokens(400, { ok: false, error: "Debes enviar `titulo` no vacío (máximo 240 caracteres)." });
      return true;
    }

    if (body.datos !== undefined && (!body.datos || typeof body.datos !== "object" || Array.isArray(body.datos))) {
      responderJsonAmbosTokens(400, { ok: false, error: "`datos` debe ser un objeto JSON plano." });
      return true;
    }

    const tokenPeticion = obtenerTokenPeticion();
    const tokenEfectivo = tokenPeticion.length >= 8 ? tokenPeticion : tokenBearer;
    const tituloSeguro = redactarTokensTexto(titulo, tokenPeticion);
    const src: Record<string, unknown> =
      body.datos && typeof body.datos === "object" && !Array.isArray(body.datos)
        ? (body.datos as Record<string, unknown>)
        : body;
    const descripcionSegura =
      typeof src.descripcion === "string" ? redactarTokensTexto(src.descripcion, tokenPeticion) : undefined;

    let compilado;
    if (tipo === "simulador-financiero") {
      const ingresos = Number(src.ingresos ?? 100_000);
      const costos = Number(src.costos ?? 60_000);
      const impuestoPct =
        src.impuestoPct !== undefined && Number.isFinite(Number(src.impuestoPct))
          ? Number(src.impuestoPct)
          : undefined;
      if (!Number.isFinite(ingresos) || !Number.isFinite(costos)) {
        responderJsonAmbosTokens(400, { ok: false, error: "`ingresos` y `costos` deben ser números finitos." }, tokenPeticion);
        return true;
      }
      compilado = compilarArtefactoInteractivoSeguro({
        tipo: "simulador-financiero",
        titulo: tituloSeguro,
        descripcion: descripcionSegura,
        moneda: typeof src.moneda === "string" ? redactarTokensTexto(src.moneda, tokenPeticion) : undefined,
        ingresos,
        costos,
        impuestoPct,
        tokenOculto: tokenEfectivo,
      });
    } else if (tipo === "matriz-investigacion") {
      if (
        (src.perspectivas !== undefined && (!Array.isArray(src.perspectivas) || src.perspectivas.length > 16)) ||
        (src.contradicciones !== undefined &&
          (!Array.isArray(src.contradicciones) || src.contradicciones.length > 32)) ||
        (src.citas !== undefined && (!Array.isArray(src.citas) || src.citas.length > 32))
      ) {
        responderJsonAmbosTokens(
          400,
          { ok: false, error: "`perspectivas` (máx. 16), `contradicciones` (máx. 32) y `citas` (máx. 32) deben ser arreglos acotados." },
          tokenPeticion,
        );
        return true;
      }
      const temaArt =
        typeof src.tema === "string" && src.tema.trim() ? redactarTokensTexto(src.tema.trim(), tokenPeticion) : tituloSeguro;
      const perspectivas: PerspectivaArtefactoStormV3[] = Array.isArray(src.perspectivas)
        ? src.perspectivas
            .slice(0, 8)
            .filter((p): p is PerspectivaArtefactoStormV3 => Boolean(p) && typeof p === "object" && !Array.isArray(p))
        : [];
      const contradicciones: ContradiccionArtefactoV3[] = Array.isArray(src.contradicciones)
        ? src.contradicciones
            .slice(0, 12)
            .filter((c): c is ContradiccionArtefactoV3 => Boolean(c) && typeof c === "object" && !Array.isArray(c))
        : [];
      const citas: CitaArtefactoV3[] = Array.isArray(src.citas)
        ? src.citas
            .slice(0, 12)
            .filter((c): c is CitaArtefactoV3 => Boolean(c) && typeof c === "object" && !Array.isArray(c))
        : [];
      compilado = compilarArtefactoInteractivoSeguro({
        tipo: "matriz-investigacion",
        titulo: tituloSeguro,
        descripcion: descripcionSegura,
        tema: temaArt,
        perspectivas,
        contradicciones,
        citas,
        tokenOculto: tokenEfectivo,
      });
    } else {
      if (src.barras !== undefined && (!Array.isArray(src.barras) || src.barras.length > 64)) {
        responderJsonAmbosTokens(
          400,
          { ok: false, error: "`barras` debe ser un arreglo de máximo 64 elementos." },
          tokenPeticion,
        );
        return true;
      }
      const unidad = typeof src.unidad === "string" ? redactarTokensTexto(src.unidad, tokenPeticion) : "";
      const barras: BarraTableroComparativoV3[] = Array.isArray(src.barras)
        ? src.barras
            .slice(0, 24)
            .filter((b): b is BarraTableroComparativoV3 => {
              if (!b || typeof b !== "object" || Array.isArray(b)) return false;
              const r = b as Record<string, unknown>;
              return typeof r.etiqueta === "string" && typeof r.valor === "number" && Number.isFinite(r.valor);
            })
            .map((b) => ({
              etiqueta: redactarTokensTexto(b.etiqueta, tokenPeticion),
              valor: b.valor,
              ...(typeof b.categoria === "string" ? { categoria: redactarTokensTexto(b.categoria, tokenPeticion) } : {}),
            }))
        : [];
      compilado = compilarArtefactoInteractivoSeguro({
        tipo: "tablero-comparativo",
        titulo: tituloSeguro,
        descripcion: descripcionSegura,
        unidad,
        barras,
        tokenOculto: tokenEfectivo,
      });
    }

    registrarFdrSilencioso("accion-evaluada", {
      resumen: `artefacto interactivo compilado (${compilado.tipo} · ${compilado.id} · CSP estricta)`,
      ok: true,
      sha256: compilado.sha256,
    });

    const compiladoConVista = adjuntarVistaUrlArtefacto(compilado) ?? compilado;
    responderJsonAmbosTokens(200, { ok: true, version: versionApi, ...compiladoConVista }, tokenPeticion);
    return true;
  }

  if (pathname === "/api/v3/inteligencia/autoevolucionar") {
    const body = await exigirPostJson();
    if (!body) return true;
    if (estaDirectLawActiva()) {
      responderJsonAmbosTokens(403, { ok: false, error: "autoevolución benchmark bloqueada en Ley Directa" });
      return true;
    }
    const resultado = await ejecutarAutoevolucionReal({
      menteViva,
      playbookAce: playbookActivo,
      almacenAce,
      tokenOculto: tokenBearer,
      ahora,
    });
    almacenAce?.registrarEpisodio({
      pregunta: `Autoevolución benchmark ${versionApi} (${resultado.tareasAprobadas}/${resultado.tareasTotales})`,
      dominio: "general",
      exito: resultado.tareasAprobadas === resultado.tareasTotales,
      autorreparado: resultado.autorreparacionesExitosas > 0,
      intentos: resultado.tareasTotales,
      costeUsd: resultado.costePromedioUsd,
      ahorroPct: resultado.ahorroPromedioPct,
      duracionMs: resultado.duracionTotalMs,
      reciboSha256: resultado.reciboSha256,
    });
    registrarFdrSilencioso("accion-evaluada", {
      resumen: `autoevolución benchmark ${versionApi}: ${resultado.tareasAprobadas}/${resultado.tareasTotales} (${resultado.tasaExitoPct}% · autorreparaciones=${resultado.autorreparacionesExitosas} · deltasACE=${resultado.deltasAceCurados})`,
      ok: resultado.ok,
      sha256: resultado.reciboSha256,
    });
    responderJsonAmbosTokens(200, resultado);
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

    const tokenPeticion = obtenerTokenPeticion();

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
      let serializado = redactarTokensTexto(JSON.stringify(payload), tokenPeticion);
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
          playbookAce: playbookActivo,
          enLeyDirecta: estaDirectLawActiva(),
          tokenOculto: tokenPeticion.length >= 8 ? tokenPeticion : tokenBearer,
          ahora,
          onEvento: (ev) => {
            if (ev.tipo === "resultado_final" && ev.datos && typeof ev.datos === "object") {
              const rawArt = ev.datos.artefactoInteractivo;
              if (rawArt && typeof rawArt === "object" && !Array.isArray(rawArt)) {
                const art = rawArt as ArtefactoInteractivoCompiladoV3;
                if (typeof art.html === "string" && typeof art.tipo === "string") {
                  const artConVista = adjuntarVistaUrlArtefacto(art);
                  if (artConVista) {
                    escribirEvento(ev.tipo, {
                      ...ev,
                      datos: { ...ev.datos, artefactoInteractivo: artConVista },
                    });
                    return;
                  }
                }
              }
            }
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

      almacenAce?.registrarEpisodio({
        pregunta: redactarTokensTexto(solicitud.pregunta, tokenPeticion).slice(0, 600),
        dominio: inferirDominioEpisodio(solicitud.pregunta, resultado.evidenciaEjecutable?.lenguaje),
        exito: resultado.ok && (resultado.evidenciaEjecutable ? resultado.evidenciaEjecutable.ok : true),
        autorreparado: resultado.convergioPorAutorreparacion,
        intentos: Math.max(1, resultado.intentosAutorreparacion.length),
        costeUsd: resultado.reciboCostePrueba.costeEstimadoUsd,
        ahorroPct: resultado.reciboCostePrueba.ahorroVsSesionLargaPct,
        duracionMs: resultado.duracionTotalMs,
        reciboSha256: resultado.reciboSha256,
      });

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

    const tokenPeticionRazonar = obtenerTokenPeticion();
    const solicitud = parsearSolicitudRazonamiento(body);
    const resultado = await ejecutarRazonamientoProfundo(solicitud, {
      menteViva,
      puenteCasas,
      playbookAce: playbookActivo,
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

    if (resultado.ok) {
      almacenAce?.registrarEpisodio({
        pregunta: redactarTokensTexto(solicitud.pregunta, tokenPeticionRazonar).slice(0, 600),
        dominio: inferirDominioEpisodio(solicitud.pregunta, resultado.evidenciaEjecutable?.lenguaje),
        exito: resultado.evidenciaEjecutable ? resultado.evidenciaEjecutable.ok : true,
        autorreparado: resultado.convergioPorAutorreparacion,
        intentos: Math.max(1, resultado.intentosAutorreparacion.length),
        costeUsd: resultado.reciboCostePrueba.costeEstimadoUsd,
        ahorroPct: resultado.reciboCostePrueba.ahorroVsSesionLargaPct,
        duracionMs: resultado.duracionTotalMs,
        reciboSha256: resultado.reciboSha256,
      });
    }

    registrarFdrSilencioso("accion-evaluada", {
      resumen: `razonamiento profundo ${resultado.razonamientoId} (${resultado.origenInteligencia} · ${resultado.citasWeb.length} citas · sandbox=${resultado.evidenciaEjecutable?.ok ? "ok" : "n/a"})`,
      ok: resultado.ok,
      origenInteligencia: resultado.origenInteligencia,
      sha256: resultado.reciboSha256,
    });

    const artefactoConVistaRazonar = adjuntarVistaUrlArtefacto(resultado.artefactoInteractivo);
    const payloadRazonar =
      artefactoConVistaRazonar !== null
        ? { ...resultado, artefactoInteractivo: artefactoConVistaRazonar }
        : resultado;

    responderJsonAmbosTokens(resultado.ok ? 200 : 400, payloadRazonar, tokenPeticionRazonar);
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
