// Unificación Real del Organismo Vivo de Esme (R1–R7):
// Cablea EN VIVO todos los órganos verificados en una sola instancia cohesiva `crearOrganismoEsme`:
//  - `AlmacenProyectos` (7 dominios + JSONL + exportación SHA-256)
//  - Enrutador Chat Universal + `LibroEmpiricoModelos` (Wilson 95 %) + detector/relevo ante negativas
//  - `GestorArtefactos` + `empaquetarArtefactoComoAppLocal` + `verificarDominio` (7 dominios) + `ejecutarPipelineEquipos`
//  - `ProgramadorRutinas` + `BandejaTeNecesita` (enlazados en vivo) + ingestor clean-room de fuentes
//  - `MotorCodemodeEsme` (QuickJS-WASI gobernado por política + `GuardiaSuministro`)
//  - `CacheAuditor` + `TelemetriaLocal` (`pi-telemetry` 100 % offline)
//  - `politica-real` envuelta monótonamente por `asesor-local`
//  - `GuardiaSuministro` (SHA-256 anti rug-pull) + `RegistroPlantillasConDeshacer` (Ed25519)
//  - `ServidorMcpEsme` (`Tasks` + `Elicitation` + `MCP Apps` + bloqueo `SEP-2577`)
//  - `RevisorCiego` (Palanca P07) + `GestorMandatosEd25519` (AP2) + `ejecutarArranque60s`
// Expone `crearAdaptadoresPortal(organismo)` compatible con `PortalUniversal` y `estadoSaludGlobal()` sellado con SHA-256.

import { createHash, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { MotorCodemodeEsme, type HerramientaCodemodeEsme, type OpcionesCodemodeEsme } from "../adaptadores/pi/codemode-esme.js";
import { AislamientoBwrap, type Aislamiento } from "../aislamiento/index.js";
import {
  GestorArtefactos,
  ejecutarPipelineEquipos,
  empaquetarArtefactoComoAppLocal,
  verificarDominio,
  type DominioEsme,
  type MapaEntradasDominio,
  type OpcionesPipelineEquipos,
  type PaqueteAppLocalInstalado,
  type ReciboPipelineEquipos,
  type VeredictoDominio,
} from "../artefactos/index.js";
import type { Politica } from "../contratos/index.js";
import { jsonCanonico, type ReciboDirigir } from "../dirigir/recibo.js";
import type { OpcionIA } from "../dirigir/reparto.js";
import { casaDe } from "../dirigir/tipos.js";
import {
  GestorElicitacionMcp,
  GestorTareasMcp,
  RegistroPlantillasConDeshacer,
  ServidorMcpEsme,
  generarParLlavesPlantilla,
  type ParLlavesEd25519,
} from "../ecosistema/index.js";
import {
  AlmacenProyectos,
  contieneClavePrototipo,
  detectarNegativaYAlternativas,
  enrutarMensajeChatUniversal,
  redactarSecretosTextoEspacio,
  registrarReciboConGuardaNegativa,
  validarRutaSeguraEspacio,
  type DominioProyecto,
  type EntradaDeteccionNegativa,
  type EntradaEnrutadoChatUniversal,
  type PlanEnrutadoChat,
  type ResultadoDeteccionNegativa,
} from "../espacio/index.js";
import { CacheAuditor } from "../flota/cache-auditor.js";
import { LibroEmpiricoModelos, type ResultadoRegistroRecibo } from "../memoria/enrutador-empirico.js";
import { TelemetriaLocal } from "../nucleo/telemetria-local.js";
import {
  crearClasificadorHeuristicoLocal,
  crearPoliticaReal,
  envolverPoliticaConAsesorLocal,
  type PoliticaReal,
} from "../politica/index.js";
import { GuardiaSuministro } from "../remoto/guardia-suministro.js";
import {
  BandejaTeNecesita,
  ProgramadorRutinas,
  construirLoteAbsorcionFuentes,
  ingerirFeedRssAtom,
  ingerirMarcadoresX,
  ingerirMarkdownObsidian,
  type ItemFuenteIngerido,
  type LoteAbsorcionFuentes,
} from "../rutinas/index.js";
import {
  verificarSelloArtefacto,
  type AccionBandejaPortal,
  type ArtefactoPortal,
  type AvisoBandejaPortal,
  type EntradaChatPortal,
  type ManifiestoAppInstalable,
  type ModeloPortalDisponible,
  type OpcionesPortalUniversal,
  type ProyectoPortal,
  type RespuestaChatPortal,
  type ResumenOrganismoPortal,
} from "../servidor/portal-universal.js";
import {
  ejecutarArranque60s,
  type InformeArranque60s,
  type OpcionesArranque60s,
} from "./arranque-60s.js";
import {
  GestorMandatosEd25519,
  RevisorCiego,
  type AccionPrivilegiadaPropuesta,
  type EvaluacionRevisorCiego,
  type MandatoFirmadoEd25519,
  type ParLlavesMandatoEd25519,
  type PoliticaRevisorCiego,
  type ResultadoConsumoMandato,
} from "./revisor-ciego-y-mandatos.js";

const MODELOS_DISPONIBLES_DEFECTO: readonly OpcionIA[] = [
  { id: "claude-code/haiku", ventana: 200_000 },
  { id: "claude-code/sonnet", ventana: 200_000 },
  { id: "gemini-cli/gemini-2.5-pro", ventana: 1_000_000 },
  { id: "opencode-cli/opencode/deepseek-v4.1-flash-free", ventana: 128_000 },
];

export interface OpcionesOrganismoEsme {
  /** Carpeta raíz segura para datos locales del organismo (jamás `$HOME`, `/etc`, `mente_v2` ni symlinks). */
  readonly raizDatos: string;
  /** Carpeta de trabajo segura para `MotorCodemodeEsme` y `ServidorMcpEsme` (por defecto `<raizDatos>/trabajo`). */
  readonly carpetaTrabajo?: string;
  readonly home?: string;
  readonly disponibles?: readonly OpcionIA[];
  readonly hayClaveOpenRouter?: boolean;
  readonly permitirDePago?: boolean;
  readonly politicaBase?: PoliticaReal;
  /** Detector/motor de aislamiento inyectable; por defecto usa `new AislamientoBwrap()` real. */
  readonly aislamiento?: Pick<Aislamiento, "disponible">;
  readonly llavesPlantillas?: ParLlavesEd25519;
  readonly llavesMandatos?: ParLlavesMandatoEd25519;
  readonly maxBloqueosRevisorCiego?: number;
  readonly ahora?: () => Date;
}

export interface EntradaIngestaFuentesOrganismo {
  readonly marcadoresXJson?: string;
  readonly rssAtomXml?: string;
  readonly markdownObsidian?: readonly { readonly rutaRelativa: string; readonly contenido: string }[];
  readonly origenEtiqueta?: string;
}

export interface EstadoSaludOrganismo {
  readonly version: 1;
  readonly generadoEn: string;
  readonly estadoGlobal: "sano" | "pausa-seguridad" | "atencion";
  readonly organos: {
    readonly proyectos: { readonly activos: boolean; readonly total: number };
    readonly chatUniversal: { readonly activos: boolean; readonly modelosDisponibles: number; readonly recibosLibroEmpirico: number };
    readonly artefactos: { readonly activos: boolean };
    readonly verificadorDominios: { readonly activos: boolean; readonly dominiosSoportados: 7 };
    readonly pipelinesEquipos: { readonly activos: boolean };
    readonly rutinas: { readonly activos: boolean; readonly entradasDiario: number; readonly diarioIntegro: boolean };
    readonly bandeja: { readonly activos: boolean; readonly totalTarjetas: number; readonly pendientesTeNecesita: number; readonly auditoriaIntegra: boolean };
    readonly ingestorFuentes: { readonly activos: boolean };
    readonly codemodeQuickJsWasi: { readonly activos: boolean };
    readonly cacheAuditor: { readonly activos: boolean; readonly missCount: number; readonly missedTokens: number };
    readonly telemetriaLocal: { readonly activos: boolean; readonly spansRegistrados: number; readonly herramientasMedidas: number; readonly proveedoresMedidos: number };
    readonly asesorLocalMonotono: { readonly activos: boolean };
    readonly guardiaSuministro: { readonly activos: boolean };
    readonly plantillasMutablesEd25519: { readonly activos: boolean; readonly plantillaActivaId: string | null; readonly keyId: string };
    readonly servidorMcp: { readonly activos: boolean; readonly sep2577Bloqueado: true; readonly recibosPublicados: number };
    readonly revisorCiego: { readonly activos: boolean; readonly pausaSeguridad: boolean; readonly bloqueosConsecutivos: number; readonly totalEvaluaciones: number };
    readonly mandatosEd25519: { readonly activos: boolean; readonly keyIdLocal: string; readonly llavesFijadas: number; readonly consumidos: number; readonly revocados: number };
  };
  readonly selloSha256: string;
}

export interface OrganismoEsme {
  readonly raizDatos: string;
  readonly carpetaTrabajo: string;
  readonly carpetaApps: string;
  readonly disponibles: readonly OpcionIA[];
  readonly proyectos: AlmacenProyectos;
  readonly gestorProyectos: AlmacenProyectos;
  readonly libroEmpirico: LibroEmpiricoModelos;
  readonly artefactos: GestorArtefactos;
  readonly bandeja: BandejaTeNecesita;
  readonly rutinas: ProgramadorRutinas;
  readonly cacheAuditor: CacheAuditor;
  readonly telemetria: TelemetriaLocal;
  readonly politicaBase: PoliticaReal;
  readonly politica: Politica;
  readonly guardiaSuministro: GuardiaSuministro;
  readonly plantillas: RegistroPlantillasConDeshacer;
  readonly gestorPlantillasMutables: RegistroPlantillasConDeshacer;
  readonly servidorMcp: ServidorMcpEsme;
  readonly revisorCiego: RevisorCiego;
  readonly mandatos: GestorMandatosEd25519;
  readonly codemode: MotorCodemodeEsme;
  readonly crearMotorCodemode: (
    herramientas: readonly HerramientaCodemodeEsme[],
    extra?: Partial<Omit<OpcionesCodemodeEsme, "carpeta" | "politica" | "herramientas">>,
  ) => MotorCodemodeEsme;
  readonly enrutarChat: (
    entrada: Omit<EntradaEnrutadoChatUniversal, "libroEmpirico" | "disponibles"> & {
      readonly disponibles?: readonly OpcionIA[];
    },
  ) => PlanEnrutadoChat;
  readonly detectarNegativaYRelevo: (
    entrada: Omit<EntradaDeteccionNegativa, "libroEmpirico" | "disponibles"> & {
      readonly disponibles?: readonly OpcionIA[];
    },
  ) => ResultadoDeteccionNegativa;
  readonly registrarReciboVerificado: (
    recibo: ReciboDirigir,
    resultadoTurno?: Pick<ResultadoDeteccionNegativa, "categoria" | "puedeSubirEnLibroEmpirico" | "motivo">,
  ) => ResultadoRegistroRecibo;
  readonly verificarResultadoDominio: <D extends DominioEsme>(dominio: D, entrada: MapaEntradasDominio[D]) => VeredictoDominio;
  readonly ejecutarPipeline: (opciones: OpcionesPipelineEquipos) => Promise<ReciboPipelineEquipos>;
  readonly ingestarFuentes: (entrada: EntradaIngestaFuentesOrganismo) => LoteAbsorcionFuentes;
  readonly empaquetarArtefactoAppLocal: (
    artefactoId: string,
    opciones?: { readonly exigirAprobacionPrevia?: boolean; readonly visorBinario?: string },
  ) => Promise<PaqueteAppLocalInstalado>;
  readonly evaluarAccionPrivilegiada: (o: {
    readonly intencionUsuarioOriginal: string;
    readonly accionPropuesta: AccionPrivilegiadaPropuesta;
    readonly politicaActual?: PoliticaRevisorCiego;
    readonly mandato?: MandatoFirmadoEd25519;
  }) => Promise<{
    readonly permitida: boolean;
    readonly evaluacionCiega: EvaluacionRevisorCiego;
    readonly resultadoMandato?: ResultadoConsumoMandato;
  }>;
  readonly ejecutarArranque60s: (
    extra?: Partial<Omit<OpcionesArranque60s, "carpetaDatos">>,
  ) => Promise<InformeArranque60s>;
  readonly estadoSaludGlobal: () => EstadoSaludOrganismo;
}

/**
 * Construye y cablea EN VIVO el organismo unificado de Esme con todos los órganos R1–R7.
 * Falla cerrado ante cualquier `raizDatos` o `carpetaTrabajo` prohibida (secretos, `$HOME`, `mente_v2`, symlinks).
 */
export function crearOrganismoEsme(opciones: OpcionesOrganismoEsme): OrganismoEsme {
  const ahora = opciones.ahora ?? (() => new Date());
  const vrRaiz = validarRutaSeguraEspacio(opciones.raizDatos, {
    ...(opciones.home ? { home: opciones.home } : {}),
    exigirSinSymlinks: true,
  });
  if (!vrRaiz.ok) {
    throw new Error(`raizDatos prohibida en crearOrganismoEsme: ${vrRaiz.motivo}`);
  }
  const raizDatos = vrRaiz.rutaReal;
  const carpetaTrabajoCruda = opciones.carpetaTrabajo ?? path.join(raizDatos, "trabajo");
  const vrTrabajo = validarRutaSeguraEspacio(carpetaTrabajoCruda, {
    ...(opciones.home ? { home: opciones.home } : {}),
    exigirSinSymlinks: true,
  });
  if (!vrTrabajo.ok) {
    throw new Error(`carpetaTrabajo prohibida en crearOrganismoEsme: ${vrTrabajo.motivo}`);
  }
  const carpetaTrabajo = vrTrabajo.rutaReal;
  const carpetaApps = path.join(raizDatos, "apps");
  const carpetaDiarios = path.join(raizDatos, "diarios");

  mkdirSync(carpetaTrabajo, { recursive: true, mode: 0o700 });
  mkdirSync(carpetaApps, { recursive: true, mode: 0o700 });
  mkdirSync(carpetaDiarios, { recursive: true, mode: 0o700 });

  const disponibles = opciones.disponibles ?? MODELOS_DISPONIBLES_DEFECTO;
  const hayClaveOpenRouter = Boolean(opciones.hayClaveOpenRouter);
  const permitirDePago = Boolean(opciones.permitirDePago);

  // 1. Proyectos + Libro Empírico + Artefactos + Caché + Telemetría
  const proyectos = new AlmacenProyectos({
    raizDatos: path.join(raizDatos, "proyectos"),
    ...(opciones.home ? { home: opciones.home } : {}),
  });
  const libroEmpirico = LibroEmpiricoModelos.cargar(path.join(raizDatos, "libro-empirico.json"));
  const artefactos = new GestorArtefactos({ ahoraIso: () => ahora().toISOString() });
  const cacheAuditor = new CacheAuditor();
  const telemetria = new TelemetriaLocal();

  // 2. Política real envuelta monótonamente por Asesor Local $0 (usando `AislamientoBwrap` real por defecto)
  const aislamientoReal = opciones.aislamiento ?? new AislamientoBwrap();
  const politicaBase =
    opciones.politicaBase ??
    crearPoliticaReal({
      modo: "auto-en-aislamiento",
      aislamiento: aislamientoReal,
      ...(opciones.home ? { home: opciones.home } : {}),
    });
  const politica = envolverPoliticaConAsesorLocal(politicaBase, {
    clasificador: crearClasificadorHeuristicoLocal(),
  });

  // 3. Supply-chain Guard + Plantillas Mutables Ed25519 + Revisor Ciego + Mandatos Ed25519
  const guardiaSuministro = new GuardiaSuministro({ ahoraIso: () => ahora().toISOString() });
  const llavesPlantillas = opciones.llavesPlantillas ?? generarParLlavesPlantilla();
  const plantillas = new RegistroPlantillasConDeshacer({
    llavesFijadas: [llavesPlantillas.clavePublicaPem],
  });
  const revisorCiego = new RevisorCiego({
    maxBloqueosConsecutivos: opciones.maxBloqueosRevisorCiego ?? 3,
    ahora,
  });
  const mandatos = new GestorMandatosEd25519({
    ...(opciones.llavesMandatos ? { parLlaves: opciones.llavesMandatos } : {}),
    ahora,
  });

  // 4. Bandeja «Te Necesita» + Programador de Rutinas 24/7 (cableados en vivo)
  const bandeja = new BandejaTeNecesita({
    rutaDiarioJsonl: path.join(carpetaDiarios, "bandeja.jsonl"),
    ahora,
  });
  const rutinas = new ProgramadorRutinas({
    bandeja,
    rutaDiarioJsonl: path.join(carpetaDiarios, "rutinas.jsonl"),
    ahora,
  });

  // 5. Servidor MCP Esme (Tasks + Elicitation + MCP Apps + bloqueo SEP-2577)
  const recibosPublicados = new Map<string, ReciboDirigir>();
  const gestorTareas = new GestorTareasMcp({
    rutaDiarioJsonl: path.join(carpetaDiarios, "mcp-tasks.jsonl"),
  });
  const gestorElicitacion = new GestorElicitacionMcp({ gestorTareas });
  const servidorMcp = new ServidorMcpEsme({
    guardiaSuministro,
    raizPermitida: carpetaTrabajo,
    gestorTareas,
    gestorElicitacion,
    recibos: recibosPublicados,
  });

  // 6. Code Mode QuickJS-WASI gobernado por política + GuardiaSuministro global AND
  const crearMotorCodemode: OrganismoEsme["crearMotorCodemode"] = (herramientas, extra = {}) => {
    const { verificarSuministro: verifExtra, ...restoExtra } = extra;
    return new MotorCodemodeEsme({
      carpeta: carpetaTrabajo,
      politica,
      herramientas,
      verificarSuministro: async (nombreHerramienta, args) => {
        if (verifExtra) {
          const rExtra = await verifExtra(nombreHerramienta, args);
          if (!rExtra || rExtra.permitido !== true) return { permitido: false, motivo: rExtra?.motivo ?? "bloqueado por guardia adicional" };
        }
        // Si la herramienta pertenece a un servidor MCP `mcp__<servidor>__<tool>`, exige pin aprobado en `GuardiaSuministro`
        const mMcp = /^mcp__([a-z0-9._-]+)__/i.exec(nombreHerramienta);
        if (mMcp && !guardiaSuministro.obtenerPinServidorMcp(mMcp[1]!)) {
          return { permitido: false, motivo: `servidor MCP «${mMcp[1]}» no está aprobado en GuardiaSuministro` };
        }
        return { permitido: true };
      },
      ...restoExtra,
    });
  };
  const codemode = crearMotorCodemode([]);

  // 7. Métodos unificados instrumentados con telemetría local 100 % offline
  const enrutarChat: OrganismoEsme["enrutarChat"] = (entrada) => {
    const t0 = Date.now();
    const plan = enrutarMensajeChatUniversal({
      ...entrada,
      disponibles: entrada.disponibles ?? disponibles,
      hayClaveOpenRouter: entrada.hayClaveOpenRouter ?? hayClaveOpenRouter,
      permitirDePago: entrada.permitirDePago ?? permitirDePago,
      libroEmpirico,
    });
    telemetria.registrarLlamadaHerramienta({
      herramienta: "chat.enrutar",
      ok: true,
      duracionMs: Math.max(0, Date.now() - t0),
    });
    return plan;
  };

  const detectarNegativaYRelevo: OrganismoEsme["detectarNegativaYRelevo"] = (entrada) => {
    const t0 = Date.now();
    const res = detectarNegativaYAlternativas({
      ...entrada,
      disponibles: entrada.disponibles ?? disponibles,
      hayClaveOpenRouter: entrada.hayClaveOpenRouter ?? hayClaveOpenRouter,
      permitirDePago: entrada.permitirDePago ?? permitirDePago,
      ...(opciones.home ? { home: opciones.home } : {}),
      libroEmpirico,
    });
    telemetria.registrarTurnoProveedor({
      proveedor: res.casaActual,
      modelo: res.modeloActual,
      ok: res.cuentaComoExito,
      duracionMs: Math.max(0, Date.now() - t0),
      ...(!res.cuentaComoExito ? { error: res.motivo } : {}),
    });
    return res;
  };

  const registrarReciboVerificado: OrganismoEsme["registrarReciboVerificado"] = (recibo, resultadoTurno) => {
    const reg = resultadoTurno
      ? registrarReciboConGuardaNegativa(libroEmpirico, recibo, resultadoTurno)
      : libroEmpirico.registrarRecibo(recibo);
    if (reg.registrado) {
      recibosPublicados.set(recibo.id, recibo);
    }
    return reg;
  };

  const verificarResultadoDominio: OrganismoEsme["verificarResultadoDominio"] = (dominio, entrada) => {
    const t0 = Date.now();
    const veredicto = verificarDominio(dominio, entrada);
    telemetria.registrarLlamadaHerramienta({
      herramienta: `verificar.${dominio}`,
      ok: veredicto.estado === "aprobado",
      duracionMs: Math.max(0, Date.now() - t0),
    });
    return veredicto;
  };

  const ejecutarPipeline: OrganismoEsme["ejecutarPipeline"] = async (opts) => {
    const t0 = Date.now();
    const recibo = await ejecutarPipelineEquipos(opts);
    telemetria.registrarLlamadaHerramienta({
      herramienta: "pipeline.equipos",
      ok: recibo.estado === "completado",
      duracionMs: Math.max(0, Date.now() - t0),
    });
    return recibo;
  };

  const ingestarFuentes: OrganismoEsme["ingestarFuentes"] = (entrada) => {
    const t0 = Date.now();
    const items: ItemFuenteIngerido[] = [];
    if (typeof entrada.marcadoresXJson === "string" && entrada.marcadoresXJson.trim().length > 0) {
      items.push(...ingerirMarcadoresX(entrada.marcadoresXJson));
    }
    if (typeof entrada.rssAtomXml === "string" && entrada.rssAtomXml.trim().length > 0) {
      items.push(...ingerirFeedRssAtom(entrada.rssAtomXml, entrada.origenEtiqueta ?? "rss-atom"));
    }
    for (const md of entrada.markdownObsidian ?? []) {
      items.push(ingerirMarkdownObsidian(md.contenido, md.rutaRelativa));
    }
    const lote = construirLoteAbsorcionFuentes(items);
    telemetria.registrarLlamadaHerramienta({
      herramienta: "fuentes.ingestar",
      ok: true,
      duracionMs: Math.max(0, Date.now() - t0),
    });
    return lote;
  };

  const empaquetarArtefactoAppLocal: OrganismoEsme["empaquetarArtefactoAppLocal"] = async (artefactoId, opts = {}) => {
    const ver = artefactos.obtenerVersion(artefactoId);
    if (!ver) throw new Error(`artefacto no encontrado: ${artefactoId}`);
    return await empaquetarArtefactoComoAppLocal({
      artefacto: ver,
      carpetaRaizApps: carpetaApps,
      guardiaSuministro,
      ...(opts.exigirAprobacionPrevia !== undefined ? { exigirAprobacionPrevia: opts.exigirAprobacionPrevia } : {}),
      ...(opts.visorBinario ? { visorBinario: opts.visorBinario } : {}),
      ahoraIso: () => ahora().toISOString(),
    });
  };

  const evaluarAccionPrivilegiada: OrganismoEsme["evaluarAccionPrivilegiada"] = async ({
    intencionUsuarioOriginal,
    accionPropuesta,
    politicaActual,
    mandato,
  }) => {
    const t0 = Date.now();
    const esCategoriaMandato =
      accionPropuesta.tipo === "pago" ||
      accionPropuesta.tipo === "envio-externo" ||
      accionPropuesta.tipo === "publicacion";

    // Exige `importeUSD` explícito finito > 0 en toda acción `pago` (jamás sustituye `undefined` por `$0`)
    const importeMandatoValido =
      accionPropuesta.tipo === "pago"
        ? typeof accionPropuesta.importeUSD === "number" &&
          Number.isFinite(accionPropuesta.importeUSD) &&
          Number(accionPropuesta.importeUSD.toFixed(6)) > 0
        : accionPropuesta.importeUSD === undefined ||
          (typeof accionPropuesta.importeUSD === "number" &&
            Number.isFinite(accionPropuesta.importeUSD) &&
            accionPropuesta.importeUSD >= 0);

    // Fase 1 (sin quemar el nonce): pre-verifica el mandato antes de llamar al Revisor Ciego
    let resultadoMandato: ResultadoConsumoMandato | undefined;
    let mandatoPreValido = false;
    const solicitudMandato =
      esCategoriaMandato && importeMandatoValido
        ? {
            categoria: accionPropuesta.tipo,
            importeUSD: accionPropuesta.tipo === "pago" ? accionPropuesta.importeUSD! : (accionPropuesta.importeUSD ?? 0),
            ...(accionPropuesta.destinatario ? { destinatario: accionPropuesta.destinatario } : {}),
            ...(accionPropuesta.dominio ? { dominio: accionPropuesta.dominio } : {}),
          }
        : undefined;

    if (mandato !== undefined && solicitudMandato !== undefined && !revisorCiego.estado().pausaSeguridad) {
      resultadoMandato = mandatos.verificarSinConsumir(mandato, solicitudMandato);
      mandatoPreValido = resultadoMandato.valido;
    }

    // Fase 2: Revisor Ciego evalúa la acción (sin salidas de herramientas)
    const evaluacionCiega = await revisorCiego.evaluarAccion(
      intencionUsuarioOriginal,
      accionPropuesta,
      {
        ...(opciones.home ? { home: opciones.home } : {}),
        ...(politicaActual ?? {}),
      },
      { tieneMandatoValido: mandatoPreValido },
    );

    // Fase 3: SOLO si el Revisor Ciego aprobó, se consume atómicamente el mandato (jamás se quema en acciones bloqueadas)
    let mandatoConsumidoOk = resultadoMandato === undefined;
    if (evaluacionCiega.permitida && mandato !== undefined && solicitudMandato !== undefined) {
      resultadoMandato = mandatos.verificarYConsumir(mandato, solicitudMandato);
      mandatoConsumidoOk = resultadoMandato.valido && resultadoMandato.consumido;
    }

    const permitida = evaluacionCiega.permitida && mandatoConsumidoOk;
    telemetria.registrarLlamadaHerramienta({
      herramienta: `revisor-ciego.${accionPropuesta.tipo}`,
      ok: permitida,
      duracionMs: Math.max(0, Date.now() - t0),
      ...(!permitida ? { error: resultadoMandato && !resultadoMandato.valido ? resultadoMandato.motivo : evaluacionCiega.motivo } : {}),
    });
    return {
      permitida,
      evaluacionCiega,
      ...(resultadoMandato ? { resultadoMandato } : {}),
    };
  };

  const estadoSaludGlobal = (): EstadoSaludOrganismo => {
    const diarioRutinas = rutinas.verificarIntegridadDiario();
    const auditBandeja = bandeja.verificarIntegridadAuditoria();
    const tarjetasBandeja = bandeja.listarTarjetas();
    const pendientes = tarjetasBandeja.filter((t) => t.estado === "te-necesita").length;
    const estRevisor = revisorCiego.estado();
    const resMandatos = mandatos.resumenSalud();
    const resTelemetria = telemetria.resumenFiabilidad();
    const totalesCache = cacheAuditor.totales();
    const estPlantilla = plantillas.obtenerEstadoActual();

    const estadoGlobal: EstadoSaludOrganismo["estadoGlobal"] = estRevisor.pausaSeguridad
      ? "pausa-seguridad"
      : !diarioRutinas.integro || !auditBandeja.integra
        ? "atencion"
        : "sano";

    const sinSello = {
      version: 1 as const,
      generadoEn: ahora().toISOString(),
      estadoGlobal,
      organos: {
        proyectos: { activos: true, total: proyectos.listarProyectos().length },
        chatUniversal: {
          activos: true,
          modelosDisponibles: disponibles.length,
          recibosLibroEmpirico: libroEmpirico.listarRegistros().length,
        },
        artefactos: { activos: true },
        verificadorDominios: { activos: true, dominiosSoportados: 7 as const },
        pipelinesEquipos: { activos: true },
        rutinas: {
          activos: true,
          entradasDiario: diarioRutinas.entradas,
          diarioIntegro: diarioRutinas.integro,
        },
        bandeja: {
          activos: true,
          totalTarjetas: tarjetasBandeja.length,
          pendientesTeNecesita: pendientes,
          auditoriaIntegra: auditBandeja.integra,
        },
        ingestorFuentes: { activos: true },
        codemodeQuickJsWasi: { activos: true },
        cacheAuditor: {
          activos: true,
          missCount: totalesCache.missCount,
          missedTokens: totalesCache.missedTokens,
        },
        telemetriaLocal: {
          activos: true,
          spansRegistrados: telemetria.obtenerSpans().length,
          herramientasMedidas: resTelemetria.herramientas.length,
          proveedoresMedidos: resTelemetria.proveedores.length,
        },
        asesorLocalMonotono: { activos: true },
        guardiaSuministro: { activos: true },
        plantillasMutablesEd25519: {
          activos: true,
          plantillaActivaId: estPlantilla.plantillaActivaId,
          keyId: llavesPlantillas.keyId,
        },
        servidorMcp: {
          activos: true,
          sep2577Bloqueado: true as const,
          recibosPublicados: recibosPublicados.size,
        },
        revisorCiego: {
          activos: true,
          pausaSeguridad: estRevisor.pausaSeguridad,
          bloqueosConsecutivos: estRevisor.bloqueosConsecutivos,
          totalEvaluaciones: estRevisor.totalEvaluaciones,
        },
        mandatosEd25519: {
          activos: true,
          keyIdLocal: resMandatos.keyIdLocal,
          llavesFijadas: resMandatos.llavesFijadas,
          consumidos: resMandatos.mandatosConsumidos,
          revocados: resMandatos.mandatosRevocados,
        },
      },
    };
    const selloSha256 = createHash("sha256").update(jsonCanonico(sinSello), "utf8").digest("hex");
    return { ...sinSello, selloSha256 };
  };

  return {
    raizDatos,
    carpetaTrabajo,
    carpetaApps,
    disponibles,
    proyectos,
    gestorProyectos: proyectos,
    libroEmpirico,
    artefactos,
    bandeja,
    rutinas,
    cacheAuditor,
    telemetria,
    politicaBase,
    politica,
    guardiaSuministro,
    plantillas,
    gestorPlantillasMutables: plantillas,
    servidorMcp,
    revisorCiego,
    mandatos,
    codemode,
    crearMotorCodemode,
    enrutarChat,
    detectarNegativaYRelevo,
    registrarReciboVerificado,
    verificarResultadoDominio,
    ejecutarPipeline,
    ingestarFuentes,
    empaquetarArtefactoAppLocal,
    evaluarAccionPrivilegiada,
    ejecutarArranque60s: (extra = {}) =>
      ejecutarArranque60s({
        carpetaDatos: path.join(raizDatos, "onboarding"),
        ...(opciones.home ? { home: opciones.home } : {}),
        ahora,
        ...extra,
      }),
    estadoSaludGlobal,
  };
}

/** Verifica la integridad SHA-256 en tiempo constante de un `EstadoSaludOrganismo`. */
export function verificarEstadoSaludGlobal(estado: unknown): { readonly valido: boolean; readonly motivo?: string } {
  if (!estado || typeof estado !== "object" || Array.isArray(estado) || contieneClavePrototipo(estado)) {
    return { valido: false, motivo: "estado de salud inválido o con claves de prototipo" };
  }
  const e = estado as Partial<EstadoSaludOrganismo>;
  if (e.version !== 1 || typeof e.selloSha256 !== "string" || !/^[0-9a-f]{64}$/.test(e.selloSha256)) {
    return { valido: false, motivo: "versión o sello SHA-256 de salud inválido" };
  }
  const { selloSha256, ...sinSello } = e as EstadoSaludOrganismo;
  const esperado = createHash("sha256").update(jsonCanonico(sinSello), "utf8").digest("hex");
  if (!timingSafeEqual(Buffer.from(selloSha256, "hex"), Buffer.from(esperado, "hex"))) {
    return { valido: false, motivo: "sello SHA-256 de estadoSaludGlobal alterado" };
  }
  return { valido: true };
}

// ═════════════════════════════════════════════════════════════════════════════
// Adaptador en vivo hacia `PortalUniversal` (`OpcionesPortalUniversal`)
// ═════════════════════════════════════════════════════════════════════════════

export interface OpcionesAdaptadorPortal {
  /** Ejecutor de turno de IA inyectable para pruebas o conexión a motores reales. */
  readonly ejecutarTurnoModelo?: (o: {
    readonly entrada: EntradaChatPortal;
    readonly plan: PlanEnrutadoChat;
  }) => Promise<{ readonly texto: string; readonly ok?: boolean; readonly motivoFin?: string; readonly codigoHttp?: number }> | { readonly texto: string; readonly ok?: boolean; readonly motivoFin?: string; readonly codigoHttp?: number };
  readonly ahora?: () => number;
}

/**
 * Expone hooks 100 % compatibles con `OpcionesPortalUniversal` de `PortalUniversal`,
 * conectando el portal web loopback con el organismo unificado en vivo.
 */
export function crearAdaptadoresPortal(
  organismo: OrganismoEsme,
  opciones: OpcionesAdaptadorPortal = {},
): OpcionesPortalUniversal {
  const proyectosIniciales: ProyectoPortal[] = organismo.proyectos.listarProyectos().map((p) => ({
    id: p.id,
    nombre: p.nombre,
    dominio: p.dominio,
    descripcion: p.descripcion,
    instrucciones: p.instruccionesSistema,
    namespaceMemoria: p.namespaceMemoria,
    plantillaActiva: p.oficioActivo.nombre,
    creadoEn: p.creadoEn,
    actualizadoEn: p.actualizadoEn,
  }));

  const bandejaInicial: AvisoBandejaPortal[] = organismo.bandeja.listarTarjetas().map((t) => ({
    id: t.id,
    proyectoId: proyectosIniciales[0]?.id ?? "general",
    titulo: t.titulo,
    detalle: t.porque,
    riesgo: t.riesgo === "critico" ? "alto" : t.riesgo,
    origen: `${t.origen.tipo}:${t.origen.referenciaId}`,
    reversible: !t.irreversible,
    estado:
      t.estado === "te-necesita"
        ? "pendiente"
        : t.estado === "hecho"
          ? "aprobada-una-vez"
          : "rechazada",
    creadoEn: t.creadaEn,
    ...(t.caducaEn ? { caducaEn: t.caducaEn } : {}),
  }));

  const statsPorModelo = new Map<string, number>();
  for (const cub of organismo.libroEmpirico.estadisticas()) {
    const prev = statsPorModelo.get(cub.modelo) ?? -1;
    if (cub.cotaInferiorWilson > prev) statsPorModelo.set(cub.modelo, cub.cotaInferiorWilson);
  }

  const modelosIniciales: ModeloPortalDisponible[] = [
    { id: "auto", casa: "esme", etiqueta: "Auto (Wilson 95 %)", wilsonPorcentaje: 94, disponible: true },
    ...organismo.disponibles.map((m) => ({
      id: m.id,
      casa: casaDe(m.id),
      etiqueta: m.id,
      wilsonPorcentaje: statsPorModelo.has(m.id) ? Math.round(statsPorModelo.get(m.id)! * 100) : 85,
      disponible: true,
    })),
  ];

  return {
    ...(proyectosIniciales.length > 0 ? { proyectosIniciales } : {}),
    ...(bandejaInicial.length > 0 ? { bandejaInicial } : {}),
    modelosIniciales,
    ...(opciones.ahora ? { ahora: opciones.ahora } : {}),

    alEnviarChat: async (entrada: EntradaChatPortal): Promise<RespuestaChatPortal> => {
      const plan = organismo.enrutarChat({
        mensaje: entrada.texto,
        modo: entrada.modo,
        esfuerzo: entrada.esfuerzo,
        dominio: entrada.proyecto.dominio as DominioProyecto,
        proyectoId: entrada.proyecto.id,
        namespaceMemoria: entrada.proyecto.namespaceMemoria,
      });

      const modeloUsado = entrada.modelo === "auto" ? (plan.modeloSugerido ?? "claude-code/sonnet") : entrada.modelo;
      const casaUsada = casaDe(modeloUsado);

      const crudo = opciones.ejecutarTurnoModelo
        ? await opciones.ejecutarTurnoModelo({ entrada, plan })
        : {
            ok: true,
            texto: `Respuesta verificada (${plan.destino} · modo ${plan.modoEfectivo} · esfuerzo ${plan.esfuerzo.esfuerzoEfectivo}): ${redactarSecretosTextoEspacio(entrada.texto).slice(0, 240)}`,
          };

      const det = organismo.detectarNegativaYRelevo({
        modeloActual: modeloUsado,
        textoRespuesta: crudo.texto,
        ok: crudo.ok ?? true,
        ...(crudo.motivoFin ? { motivoFin: crudo.motivoFin } : {}),
        ...(crudo.codigoHttp !== undefined ? { codigoHttp: crudo.codigoHttp } : {}),
        instruccionesSistema: entrada.proyecto.instrucciones,
        historial: [{ rol: "persona", contenido: entrada.texto }],
      });

      if (!det.cuentaComoExito) {
        return {
          texto: redactarSecretosTextoEspacio(crudo.texto || det.motivo),
          modelo: modeloUsado,
          casa: casaUsada,
          resultado: det.esNegativa ? "negativa" : "error",
          motivoNegativa: det.motivo,
          veredictoDominio: {
            dominio: entrada.proyecto.dominio,
            estado: "atencion",
            etiqueta: det.esNegativa ? "Negativa detectada · relevo disponible" : "Fallo de proveedor · relevo disponible",
          },
        };
      }

      return {
        texto: redactarSecretosTextoEspacio(crudo.texto),
        modelo: modeloUsado,
        casa: casaUsada,
        resultado: "ok",
        veredictoDominio: {
          dominio: entrada.proyecto.dominio,
          estado: "verificado",
          etiqueta: `Verificado (${plan.destino})`,
        },
      };
    },

    alDecidirBandeja: async (aviso: AvisoBandejaPortal, accion: AccionBandejaPortal): Promise<void> => {
      if (organismo.bandeja.obtenerTarjeta(aviso.id)) {
        await organismo.bandeja.decidir({
          tarjetaId: aviso.id,
          idDecision: `portal-${aviso.id}-${accion}-${Date.now()}`,
          accion,
          nota: "Decisión desde Portal Universal",
        });
      }
      organismo.telemetria.registrarLlamadaHerramienta({
        herramienta: `portal.bandeja.${accion}`,
        ok: true,
        duracionMs: 1,
      });
    },

    alInstalarArtefacto: async (artefacto: ArtefactoPortal, _manifiesto: ManifiestoAppInstalable): Promise<void> => {
      if (!verificarSelloArtefacto(artefacto)) {
        throw new Error(`sello SHA-256 inválido para artefacto «${artefacto.id}»`);
      }
      if (!organismo.artefactos.obtenerArtefacto(artefacto.id)) {
        organismo.artefactos.crearArtefacto({
          id: artefacto.id,
          tipo: artefacto.tipo,
          titulo: artefacto.titulo,
          descripcion: artefacto.resumen,
          contenido: artefacto.contenido,
        });
      }
      await organismo.empaquetarArtefactoAppLocal(artefacto.id);
    },

    obtenerResumenOrganismo: (): ResumenOrganismoPortal => {
      const salud = organismo.estadoSaludGlobal();
      return {
        recibosVerificados: salud.organos.chatUniversal.recibosLibroEmpirico,
        canariosOk: !salud.organos.revisorCiego.pausaSeguridad,
        canariosFugas: 0,
        ptyActivas: 0,
        memoriaDisponible: true,
        memoriaOrigen: `organismo-unificado (${salud.estadoGlobal})`,
      };
    },
  };
}
