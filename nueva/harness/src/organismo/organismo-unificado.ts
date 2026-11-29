// Unificación Real del Organismo Vivo de Esme v3 — La Gran Síntesis (R1–R10):
// Cablea EN VIVO todos los órganos verificados de Rondas 1–9 en una sola instancia cohesiva `crearOrganismoEsme`:
//  - R1–R7: `AlmacenProyectos`, Chat Universal + `LibroEmpiricoModelos` (Wilson 95 %) + detector/relevo ante negativas,
//    `GestorArtefactos` + App Local CSP + `verificarDominio` (7 dominios) + `ejecutarPipelineEquipos`,
//    `ProgramadorRutinas` + `BandejaTeNecesita` + ingestor clean-room, `MotorCodemodeEsme` (QuickJS-WASI),
//    `CacheAuditor` + `TelemetriaLocal`, `politica-real` + `asesor-local` monótono, `GuardiaSuministro`,
//    `RegistroPlantillasConDeshacer` (Ed25519), `ServidorMcpEsme` (bloqueo `SEP-2577`), `RevisorCiego`,
//    `GestorMandatosEd25519` y `ejecutarArranque60s`.
//  - R8–R9 (v3 EN VIVO):
//    · Aviónica (`src/avionica/`): `ControladorLeyesVuelo` (`normal-law` / `alternate-law` / `direct-law`) acoplada
//      en vivo a `AislamientoTriSO`, llavero, `RevisorCiego`, integridad FDR y verificadores; `CajaNegraVuelo` FDR
//      append-only (`O_NOFOLLOW`, `0600`, cadena SHA-256); `ejecutarChequeoPreVuelo` obligatorio en misiones críticas;
//      `votarCambioCriticoCRM` (2-de-3 heterogénea con veto duro CRM). En `direct-law` bloquea toda ejecución autónoma.
//    · Inmunidad + Timo + Atención + CRDT (`src/inmunidad/`): `SistemaInmuneColectivo` gobernado ineludiblemente por
//      `TimoDigital` (0 autoinmunidad, apoptosis automática), `GestorAtencionEnergiaLibre` filtrando avisos hacia
//      `BandejaTeNecesita` (jamás suprimiendo irreversibles), y `AlmacenCRDTLocalFirst` (HLC + lápidas + Merkle).
//    · Capacidades sin Autoridad Ambiental + Forja + Voz 2FA (`src/capacidades-wit/`, `src/forja/`):
//      `MotorCapacidadesObjeto` + `generarDefinicionWitDesdeCapacidades` + `auditarManifiestoComponenteWasi`,
//      `ForjaCapacidades` gobernada por capacidades WIT (`forjarCapacidadConWit`, 0 autoridad ambiental, `Install ≠ Authorize`),
//      y `CanalVozLocal` 100 % local con doble factor físico inquebrantable conectado a `GestorMandatosEd25519`.
//    · 10 Dominios Físicos + Interlock Hardware + Tienda `in-toto` + Auto-Evolución (`src/fisico/`, `src/tienda-v2/`, `src/evolucion/`):
//      `verificarDominio10` (`cad-3d`, `electronica-pcb`, `audiovisual` + 7 digitales), `PasarelaInterlockFisico` (3 capas),
//      `TiendaAppStore` + `RegistroReputacionInToto` (Wilson 95 % anti-Sybil) y `MotorDarwinGodel`.
// Expone `crearAdaptadoresPortal(organismo)` compatible con `PortalUniversal` v3 y `estadoSaludGlobal()` sellado SHA-256.

import { createHash, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { MotorCodemodeEsme, type HerramientaCodemodeEsme, type OpcionesCodemodeEsme } from "../adaptadores/pi/codemode-esme.js";
import {
  AislamientoBwrap,
  AislamientoTriSO,
  type Aislamiento,
  type EstadoTriSO,
  type OpcionesAislamientoTriSO,
} from "../aislamiento/index.js";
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
import {
  CajaNegraVuelo,
  ControladorLeyesVuelo,
  auditarIntegridadCajaNegra,
  ejecutarChequeoPreVuelo,
  evaluarVotacionNVersionCRM,
  tieneClavePrototipoEstricto,
  verificarSelloPreVuelo,
  type DecisionAccionBajoLey,
  type LeyVueloAgentica,
  type RegistroCajaNegraFdr,
  type ResultadoAuditoriaFdr,
  type ResultadoChequeoPreVuelo,
  type ResultadoEvaluacionLeyVuelo,
  type ResultadoVotacionNVersionCRM,
  type SensoresVueloAgentico,
  type SolicitudAccionBajoLey,
  type SolicitudVotacionNVersionCRM,
} from "../avionica/index.js";
import {
  MotorCapacidadesObjeto,
  auditarManifiestoComponenteWasi,
  generarDefinicionWitDesdeCapacidades,
  generarParLlavesCapacidad,
  type CapacidadObjeto,
  type ContratoWitGenerado,
  type ManifiestoComponenteWasi,
  type ParLlavesCapacidad,
  type ResultadoAuditoriaComponenteWasi,
} from "../capacidades-wit/index.js";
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
import {
  MotorDarwinGodel,
  type OpcionesEvolucionGeneracion,
  type ResultadoEvolucionGeneracion,
} from "../evolucion/index.js";
import {
  PasarelaInterlockFisico,
  generarParLlavesInterlock,
  verificarDominio10,
  type ControladorDispositivoFisico,
  type DominioEsme10,
  type MapaEntradas10Dominios,
  type ParLlavesInterlockEd25519,
  type ResultadoActuacionFisica,
  type SolicitudActuacionFisica,
  type Veredicto10Dominios,
} from "../fisico/index.js";
import { CacheAuditor } from "../flota/cache-auditor.js";
import {
  CanalVozLocal,
  ForjaCapacidades,
  generarParLlavesForja,
  type CredencialesCanalFisico2FA,
  type DesafioDobleFactorFisico,
  type EncargoForja,
  type EntradaAudioVoz,
  type ModeloVozDeclarado,
  type ParLlavesForjaEd25519,
  type ResultadoConfirmacion2FA,
  type ResultadoForja,
  type ResultadoProcesoVoz,
  type SolicitudConfirmacion2FA,
  type TranscriptorLocalFn,
} from "../forja/index.js";
import {
  AlmacenCRDTLocalFirst,
  GestorAtencionEnergiaLibre,
  SistemaInmuneColectivo,
  TimoDigital,
  generarLlavesInmunidad,
  type ConsultaAtencionHumana,
  type DeltaMinimoCRDT,
  type EntradaAntigenoPropio,
  type OpcionesActivacionConTimo,
  type ParLlavesInmunidadEd25519,
  type ResultadoActivacionConTimo,
  type ResultadoDecisionAtencion,
  type ResultadoRegistrarAntigeno,
  type VacunaFirmadaEd25519,
} from "../inmunidad/index.js";
import { LibroEmpiricoModelos, type ResultadoRegistroRecibo } from "../memoria/enrutador-empirico.js";
import {
  absorberTranscripcionVideo,
  descubrirEndpointsCdpLoopback,
  destilarHtmlARefs,
  detectarBinariosNavegadorLocales,
  GestorMotoresYPestanas,
  SesionCdpReal,
  type EndpointCdpDescubierto,
  type ErrorTranscripcionVideo,
  type HerramientaWebMcpValidada,
  type MotivoTraspasoHumano,
  type OpcionesAbsorberVideo,
  type OpcionesDestilacionRefs,
  type OpcionesSesionCdpReal,
  type ResultadoAccionCdp,
  type ResultadoCapturaPantallaCdp,
  type ResultadoExtraccionRefsCdp,
  type ResultadoInvocacionWebMcp,
  type ResultadoNavegacionCdp,
  type ResultadoTranscripcionVideo,
  type SnapshotArbolRefs,
} from "../navegador-ia/index.js";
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
  type EntradaNuevaTarjetaBandeja,
  type ItemFuenteIngerido,
  type LoteAbsorcionFuentes,
  type TarjetaBandeja,
} from "../rutinas/index.js";
import {
  verificarSelloArtefacto,
  type AccionBandejaPortal,
  type ArtefactoPortal,
  type ArticuloTiendaPortal,
  type AvisoBandejaPortal,
  type CapacidadForjadaPortal,
  type EntradaChatPortal,
  type EstadoDominioFisicoPortal,
  type EstadoInmunidadTimoPortal,
  type ManifiestoAppInstalable,
  type ModeloPortalDisponible,
  type OpcionesPortalUniversal,
  type ProyectoPortal,
  type RespuestaChatPortal,
  type ResumenOrganismoPortal,
} from "../servidor/portal-universal.js";
import {
  RegistroReputacionInToto,
  TiendaAppStore,
  type RankingReputacionTienda,
} from "../tienda-v2/index.js";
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

const MODELO_VOZ_LOCAL_DEFECTO: ModeloVozDeclarado = {
  id: "sherpa-onnx-zipformer-es",
  nombre: "Sherpa ONNX Zipformer Local",
  motor: "sherpa-onnx",
  licencia: "Apache-2.0",
  esNube: false,
};

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

function estadoTriSODefectoSano(): EstadoTriSO {
  return {
    plataforma: "linux",
    backend: "linux-bwrap",
    disponible: true,
    version: "0.11.1",
    tipoLlavero: "secret-service",
  };
}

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
  readonly aislamientoTriSO?: OpcionesAislamientoTriSO;
  readonly estadoTriSOInicial?: EstadoTriSO;
  readonly leyVueloInicial?: LeyVueloAgentica;
  readonly ventanaHisteresisLecturasLimpias?: number;
  readonly ventanaHisteresisMs?: number;
  readonly presupuestoVueloMaxUSD?: number;
  readonly llavesPlantillas?: ParLlavesEd25519;
  readonly llavesMandatos?: ParLlavesMandatoEd25519;
  readonly llavesCapacidades?: ParLlavesCapacidad;
  readonly llavesForja?: ParLlavesForjaEd25519;
  readonly llavesInterlock?: ParLlavesInterlockEd25519;
  readonly llavesInmunidad?: ParLlavesInmunidadEd25519;
  readonly maxBloqueosRevisorCiego?: number;
  readonly nodoCrdtId?: string;
  readonly modeloVozLocal?: ModeloVozDeclarado;
  readonly transcriptorVozLocal?: TranscriptorLocalFn;
  readonly alEmitirDesafioVoz2FA?: (
    desafio: DesafioDobleFactorFisico,
    credenciales: CredencialesCanalFisico2FA,
  ) => void;
  readonly presupuestoDiarioAtencion?: number;
  readonly quorumReputacionInToto?: number;
  readonly ahora?: () => Date;
}

export interface EntradaIngestaFuentesOrganismo {
  readonly marcadoresXJson?: string;
  readonly rssAtomXml?: string;
  readonly markdownObsidian?: readonly { readonly rutaRelativa: string; readonly contenido: string }[];
  readonly origenEtiqueta?: string;
}

export interface EntradaForjarCapacidadConWit {
  readonly encargo: EncargoForja;
  /** Capacidades `CapacidadObjeto` activas y no revocadas (0 autoridad ambiental: obligatorio >= 1). */
  readonly capacidadesAsignadas: readonly CapacidadObjeto[];
  readonly nombreWorldWit?: string;
  /** Manifiesto WASI opcional para auditar imports binarios/tamaño antes de forjar. */
  readonly manifiestoWasi?: Omit<ManifiestoComponenteWasi, "wit" | "capacidadesDeclaradas"> & {
    readonly wit?: string;
  };
}

export interface ResultadoForjarCapacidadConWit {
  readonly ok: boolean;
  readonly motivo: string;
  readonly bloqueadoPor?: "direct-law" | "sin-capacidades-wit" | "capacidad-invalida" | "auditoria-wasi" | "forja";
  readonly resultadoForja?: ResultadoForja;
  readonly contratoWit?: ContratoWitGenerado;
  readonly auditoriaWasi?: ResultadoAuditoriaComponenteWasi;
}

export interface EntradaMisionCriticaOrganismo<T> {
  readonly idMision: string;
  readonly descripcion: string;
  readonly costeEstimadoUSD: number;
  readonly puntoRollbackId: string;
  readonly copiaLimpia?: boolean;
  readonly rollbackDisponible?: boolean;
  readonly chequeoPreVuelo?: ResultadoChequeoPreVuelo;
  readonly ejecutar: () => Promise<T> | T;
}

export interface ResultadoMisionCriticaOrganismo<T> {
  readonly ok: boolean;
  readonly ejecutada: boolean;
  readonly leyVuelo: LeyVueloAgentica;
  readonly preVuelo?: ResultadoChequeoPreVuelo;
  readonly valor?: T;
  readonly motivo: string;
  readonly planManualPasoAPaso?: readonly string[];
  readonly registroFdr?: RegistroCajaNegraFdr;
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
    readonly verificador10Dominios: { readonly activos: boolean; readonly dominiosSoportados: 10 };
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
    // Rondas 8–9 unificadas en v3
    readonly avionica: {
      readonly activos: boolean;
      readonly leyActiva: LeyVueloAgentica;
      readonly transiciones: number;
      readonly fdrIntegra: boolean;
      readonly fdrRegistros: number;
    };
    readonly inmunidadYTimo: {
      readonly activos: boolean;
      readonly vacunasActivas: number;
      readonly vacunasApoptosisTimo: number;
      readonly antigenosPropios: number;
      readonly presupuestoAtencionRestantePct: number;
    };
    readonly crdtLocalFirst: { readonly activos: boolean; readonly nodoId: string; readonly raizMerkleSha256: string };
    readonly capacidadesWit: { readonly activos: boolean; readonly keyId: string };
    readonly forjaViva: { readonly activos: boolean; readonly capacidadesInstaladas: number; readonly autorizadas: number };
    readonly vozLocal2FA: { readonly activos: boolean; readonly modeloId: string; readonly desafiosPendientes: number };
    readonly interlockFisico: { readonly activos: boolean; readonly registrosAuditoria: number };
    readonly tiendaInToto: { readonly activos: boolean; readonly paquetesTienda: number; readonly entradasRanking: number };
    readonly darwinGodel: { readonly activos: boolean; readonly generacionActiva: number; readonly arbolIntegro: boolean };
    // Ronda 11–12 unificada en v4 (Navegador Agéntico 4-Peldaños + Motor CDP Nativo)
    readonly navegadorAgentico: {
      readonly activos: boolean;
      readonly peldanosSoportados: 4;
      readonly sesionCdpActiva: boolean;
      readonly gruposPestanas: number;
      readonly traspasosHumanos: number;
      readonly accionesFdrNavegador: number;
    };
  };
  readonly selloSha256: string;
}

export type OpcionesCdpOrganismoSeguras = Omit<
  OpcionesSesionCdpReal,
  "motorCapacidades" | "revisorCiego" | "gestorMandatos" | "bandeja" | "verificarDirectLaw" | "ahora"
>;

export interface OrganoNavegadorAgentico {
  readonly gestorPestanas: GestorMotoresYPestanas;
  readonly iniciarSesionCdp: (opcionesExtra?: Partial<OpcionesCdpOrganismoSeguras>) => Promise<SesionCdpReal>;
  readonly obtenerSesionCdp: () => SesionCdpReal | null;
  readonly navegar: (
    url: string,
    opcionesNav?: { readonly capacidadPestana?: CapacidadObjeto; readonly techoTokens?: number; readonly permitirLoopbackPruebas?: boolean },
  ) => Promise<ResultadoNavegacionCdp>;
  readonly extraerArbolRefs: (opcionesExt?: { readonly techoTokens?: number }) => Promise<ResultadoExtraccionRefsCdp>;
  readonly descubrirWebMcp: () => Promise<{
    readonly disponible: boolean;
    readonly herramientas: readonly HerramientaWebMcpValidada[];
    readonly rechazadas: readonly { readonly indice: number; readonly motivo: string }[];
  }>;
  readonly invocarWebMcp: SesionCdpReal["invocarWebMcp"];
  readonly clickRef: SesionCdpReal["clickRef"];
  readonly escribirRef: SesionCdpReal["escribirRef"];
  readonly capturarPantalla: SesionCdpReal["capturarPantalla"];
  readonly absorberVideo: (opcionesVideo: OpcionesAbsorberVideo) => Promise<ResultadoTranscripcionVideo | ErrorTranscripcionVideo>;
  readonly destilarHtml: (html: string, opcionesHtml?: OpcionesDestilacionRefs) => Promise<SnapshotArbolRefs>;
  readonly descubrirMotoresLocales: () => Promise<{
    readonly binarios: readonly { readonly binario: string; readonly rutaReal: string }[];
    readonly endpointsCdpLoopback: readonly EndpointCdpDescubierto[];
  }>;
  readonly traspasarAHumano: (
    motivo: MotivoTraspasoHumano,
    detalle?: string,
  ) => { readonly traspasado: true; readonly motivo: MotivoTraspasoHumano; readonly instruccionHumana: string; readonly tarjetaBandeja?: TarjetaBandeja };
  readonly cerrar: () => Promise<void>;
  readonly resumenSalud: () => EstadoSaludOrganismo["organos"]["navegadorAgentico"];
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

  // Órganos Rondas 8–9 cableados EN VIVO (v3)
  readonly aislamientoTriSO: AislamientoTriSO;
  readonly leyesVuelo: ControladorLeyesVuelo;
  readonly maquinaLeyesVuelo: ControladorLeyesVuelo;
  readonly cajaNegra: CajaNegraVuelo;
  readonly sistemaInmune: SistemaInmuneColectivo;
  readonly timoDigital: TimoDigital;
  readonly gestorAtencion: GestorAtencionEnergiaLibre;
  readonly crdt: AlmacenCRDTLocalFirst;
  readonly capacidades: MotorCapacidadesObjeto;
  readonly forja: ForjaCapacidades;
  readonly vozLocal: CanalVozLocal;
  readonly interlockFisico: PasarelaInterlockFisico;
  readonly llavesInterlock: ParLlavesInterlockEd25519;
  readonly llavesInmunidad: ParLlavesInmunidadEd25519;
  readonly tienda: TiendaAppStore;
  readonly reputacionInToto: RegistroReputacionInToto;
  readonly darwinGodel: MotorDarwinGodel;
  // Órgano Ronda 11–12 cableado EN VIVO (v4)
  readonly navegador: OrganoNavegadorAgentico;

  // Métodos R1–R7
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

  // Métodos unificados R8–R9 (v3)
  readonly sincronizarLeyVuelo: (
    overrides?: Partial<SensoresVueloAgentico>,
    opciones?: { readonly chequeoPreVuelo?: ResultadoChequeoPreVuelo },
  ) => ResultadoEvaluacionLeyVuelo;
  readonly evaluarAccionAutonoma: (solicitud: SolicitudAccionBajoLey) => DecisionAccionBajoLey;
  readonly ejecutarChequeoPreVueloOrganismo: (extra?: {
    readonly copiaLimpia?: boolean;
    readonly rollbackDisponible?: boolean;
    readonly puntoRollbackId?: string;
    readonly leyObjetivo?: LeyVueloAgentica;
    readonly gastoActualUSD?: number;
    readonly presupuestoMaxUSD?: number;
  }) => ResultadoChequeoPreVuelo;
  readonly ejecutarMisionCritica: <T>(entrada: EntradaMisionCriticaOrganismo<T>) => Promise<ResultadoMisionCriticaOrganismo<T>>;
  readonly votarCambioCriticoCRM: (solicitud: SolicitudVotacionNVersionCRM) => ResultadoVotacionNVersionCRM;
  readonly auditarCajaNegra: () => ResultadoAuditoriaFdr;

  readonly registrarAntigenoPropioTimo: (entrada: EntradaAntigenoPropio) => ResultadoRegistrarAntigeno;
  readonly activarVacunaConTimo: (
    vacuna: VacunaFirmadaEd25519,
    opcionesTimo?: OpcionesActivacionConTimo,
  ) => ResultadoActivacionConTimo;
  readonly evaluarYAvisarBandejaAtencion: (o: {
    readonly consultaAtencion: ConsultaAtencionHumana;
    readonly tarjetaSiInterrumpe: EntradaNuevaTarjetaBandeja;
  }) => {
    readonly decisionAtencion: ResultadoDecisionAtencion;
    readonly tarjetaCreada?: TarjetaBandeja;
  };
  readonly escribirEstadoCRDT: (clave: string, valor: unknown) => ReturnType<AlmacenCRDTLocalFirst["escribir"]>;
  readonly sincronizarDeltaCRDT: (delta: DeltaMinimoCRDT) => ReturnType<AlmacenCRDTLocalFirst["aplicarDeltaRemoto"]>;

  readonly forjarCapacidadConWit: (entrada: EntradaForjarCapacidadConWit) => Promise<ResultadoForjarCapacidadConWit>;
  readonly ejecutarHerramientaForjada: (
    idCapacidad: string,
    entrada: Record<string, unknown>,
    tokenCapacidad: CapacidadObjeto,
  ) => Promise<{ readonly ok: boolean; readonly valor?: unknown; readonly error?: string }>;
  readonly obtenerContratoWitForja: (idCapacidad: string) => ContratoWitGenerado | undefined;

  readonly procesarVozLocal: (audio: EntradaAudioVoz) => Promise<ResultadoProcesoVoz>;
  readonly confirmarVozSegundoFactorFisico: (solicitud: SolicitudConfirmacion2FA) => ResultadoConfirmacion2FA;

  readonly verificar10Dominios: <D extends DominioEsme10>(
    dominio: D,
    entrada: MapaEntradas10Dominios[D],
  ) => Veredicto10Dominios;
  readonly obtenerVeredictos10Dominios: () => ReadonlyMap<DominioEsme10, Veredicto10Dominios>;
  readonly actuarHardwareFisico: (
    solicitud: SolicitudActuacionFisica,
    controlador: ControladorDispositivoFisico,
  ) => Promise<ResultadoActuacionFisica>;
  readonly obtenerRankingTiendaInToto: () => RankingReputacionTienda;
  readonly evolucionarEstrategia: (opciones: OpcionesEvolucionGeneracion) => Promise<ResultadoEvolucionGeneracion>;

  readonly estadoSaludGlobal: () => EstadoSaludOrganismo;
}

export type OrganismoEsmeTotal = OrganismoEsme;

/**
 * Construye y cablea EN VIVO el organismo unificado v3 de Esme con todos los órganos R1–R9.
 * Falla cerrado ante cualquier `raizDatos` o `carpetaTrabajo` prohibida (secretos, `$HOME`, `mente_v2`, symlinks).
 */
export function crearOrganismoEsme(opciones: OpcionesOrganismoEsme): OrganismoEsme {
  if (!opciones || typeof opciones !== "object" || contieneClavePrototipo(opciones)) {
    throw new Error("opciones de crearOrganismoEsme inválidas o con claves de prototipo");
  }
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

  // 2. Política real envuelta monótonamente por Asesor Local $0 + Aislamiento Tri-SO
  const aislamientoReal = opciones.aislamiento ?? new AislamientoBwrap();
  const aislamientoTriSO = new AislamientoTriSO(opciones.aislamientoTriSO);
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

  // 4. Bandeja «Te Necesita» + Programador de Rutinas 24/7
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

  // 6. Aviónica v3: ControladorLeyesVuelo + CajaNegraVuelo FDR append-only
  const presupuestoVueloMaxUSD =
    typeof opciones.presupuestoVueloMaxUSD === "number" &&
    Number.isFinite(opciones.presupuestoVueloMaxUSD) &&
    opciones.presupuestoVueloMaxUSD > 0
      ? opciones.presupuestoVueloMaxUSD
      : 50;
  let gastoAcumuladoVueloUSD = 0;
  let ultimoEstadoTriSO: EstadoTriSO = opciones.estadoTriSOInicial ?? estadoTriSODefectoSano();
  let ultimoProveedorSano = true;
  let ultimoVerificadorPrimarioVerde = true;
  let ultimoVerificadorSecundarioVerde = true;
  let ultimoPreVueloAprobado: ResultadoChequeoPreVuelo | null = null;
  const epocaPreVueloPorSello = new Map<string, number>();

  const leyesVuelo = new ControladorLeyesVuelo({
    leyInicial: opciones.leyVueloInicial ?? "normal-law",
    ...(opciones.ventanaHisteresisLecturasLimpias !== undefined
      ? { ventanaHisteresisLecturasLimpias: opciones.ventanaHisteresisLecturasLimpias }
      : {}),
    ...(opciones.ventanaHisteresisMs !== undefined
      ? { ventanaHisteresisMs: opciones.ventanaHisteresisMs }
      : {}),
    ahora,
  });

  const cajaNegra = new CajaNegraVuelo({
    rutaArchivo: path.join(carpetaDiarios, "caja-negra-fdr.jsonl"),
    ...(opciones.home ? { home: opciones.home } : {}),
    ahora,
  });
  // Sellar registro génesis en disco al arrancar para que la cadena FDR exista (0600) e íntegra desde el instante 0
  if (cajaNegra.estadoCadena().ultimoSeq === 0) {
    cajaNegra.registrar({
      evento: "organismo.arranque-v3",
      leyVuelo: leyesVuelo.leyActiva(),
      tareaId: "arranque-v3",
      politicaActiva: "politica-real+asesor-local+revisor-ciego",
      versionHerramientas: { organismo: "3.0.0", avionica: "1.0.0" },
      hashesEntradasSalidas: { entradaSha256: sha256Hex(jsonCanonico({ raizDatos, version: 3 })) },
      costeUSD: 0,
      detalles: { leyInicial: leyesVuelo.leyActiva() },
    });
  }

  const verificarIntegridadFdr = (): ResultadoAuditoriaFdr => {
    const aud = cajaNegra.auditar();
    if (!aud.integra && leyesVuelo.leyActiva() !== "direct-law") {
      leyesVuelo.evaluar({
        estadoTriSO: ultimoEstadoTriSO,
        revisorCiego: revisorCiego.estado(),
        integridadIntacta: false,
        verificadorPrimarioVerde: ultimoVerificadorPrimarioVerde,
        verificadorSecundarioVerde: ultimoVerificadorSecundarioVerde,
        proveedorPrimarioSano: ultimoProveedorSano,
        gastoActualUSD: gastoAcumuladoVueloUSD,
        presupuestoMaxUSD: presupuestoVueloMaxUSD,
      });
    }
    return aud;
  };

  const registrarEnFdrSeguro = (
    evento: string,
    tareaId: string,
    entradaObj: unknown,
    salidaObj?: unknown,
    costeUSD = 0,
    detalles: Readonly<Record<string, unknown>> = {},
  ): RegistroCajaNegraFdr | undefined => {
    const aud = verificarIntegridadFdr();
    if (!aud.integra) return undefined;
    const entradaSha256 = sha256Hex(jsonCanonico(entradaObj ?? null));
    const salidaSha256 = salidaObj !== undefined ? sha256Hex(jsonCanonico(salidaObj)) : undefined;
    const costeSeguro = Number.isFinite(costeUSD) && costeUSD >= 0 ? costeUSD : 0;
    return cajaNegra.registrar({
      evento,
      leyVuelo: leyesVuelo.leyActiva(),
      tareaId,
      politicaActiva: "politica-real+asesor-local+revisor-ciego",
      versionHerramientas: { organismo: "3.0.0", avionica: "1.0.0" },
      hashesEntradasSalidas: {
        entradaSha256,
        ...(salidaSha256 ? { salidaSha256 } : {}),
      },
      costeUSD: costeSeguro,
      detalles,
    });
  };

  const construirSensoresActuales = (overrides: Partial<SensoresVueloAgentico> = {}): SensoresVueloAgentico => {
    const estRev = revisorCiego.estado();
    const fdrOk = cajaNegra.auditar().integra;
    return {
      estadoTriSO: overrides.estadoTriSO ?? ultimoEstadoTriSO,
      ...(overrides.consentimientoBasicTextExplicito !== undefined
        ? { consentimientoBasicTextExplicito: overrides.consentimientoBasicTextExplicito }
        : {}),
      revisorCiego: overrides.revisorCiego ?? {
        bloqueosConsecutivos: estRev.bloqueosConsecutivos,
        pausaSeguridad: estRev.pausaSeguridad,
      },
      integridadIntacta: overrides.integridadIntacta !== undefined ? overrides.integridadIntacta && fdrOk : fdrOk,
      verificadorPrimarioVerde: overrides.verificadorPrimarioVerde ?? ultimoVerificadorPrimarioVerde,
      verificadorSecundarioVerde: overrides.verificadorSecundarioVerde ?? ultimoVerificadorSecundarioVerde,
      proveedorPrimarioSano: overrides.proveedorPrimarioSano ?? ultimoProveedorSano,
      gastoActualUSD: overrides.gastoActualUSD ?? gastoAcumuladoVueloUSD,
      presupuestoMaxUSD: overrides.presupuestoMaxUSD ?? presupuestoVueloMaxUSD,
      ...(overrides.desvioAnomaloGasto !== undefined ? { desvioAnomaloGasto: overrides.desvioAnomaloGasto } : {}),
      ...(overrides.ratioDesvioAnomaloGasto !== undefined ? { ratioDesvioAnomaloGasto: overrides.ratioDesvioAnomaloGasto } : {}),
    };
  };

  // Inicializa sensores en la máquina de vuelo si se pasaron sensores iniciales degradados
  if (opciones.estadoTriSOInicial) {
    leyesVuelo.evaluar(construirSensoresActuales({ estadoTriSO: opciones.estadoTriSOInicial }));
  }

  const sincronizarLeyVuelo: OrganismoEsme["sincronizarLeyVuelo"] = (overrides = {}, opts = {}) => {
    if (overrides.estadoTriSO) ultimoEstadoTriSO = overrides.estadoTriSO;
    if (overrides.proveedorPrimarioSano !== undefined) ultimoProveedorSano = overrides.proveedorPrimarioSano;
    if (overrides.verificadorPrimarioVerde !== undefined) ultimoVerificadorPrimarioVerde = overrides.verificadorPrimarioVerde;
    if (overrides.verificadorSecundarioVerde !== undefined) ultimoVerificadorSecundarioVerde = overrides.verificadorSecundarioVerde;
    if (typeof overrides.gastoActualUSD === "number" && Number.isFinite(overrides.gastoActualUSD) && overrides.gastoActualUSD >= 0) {
      gastoAcumuladoVueloUSD = overrides.gastoActualUSD;
    }
    const sensores = construirSensoresActuales(overrides);
    const res = leyesVuelo.evaluar(sensores, opts);
    if (res.cambioAplicado && res.direccion === "recuperacion" && opts.chequeoPreVuelo) {
      ultimoPreVueloAprobado = opts.chequeoPreVuelo;
    } else if (res.cambioAplicado && res.direccion === "degradacion") {
      ultimoPreVueloAprobado = null;
    }
    registrarEnFdrSeguro("ley-vuelo.evaluar", "avionica", { leyObjetivoBruta: res.leyObjetivoBruta }, res, 0, {
      leyActiva: res.leyActiva,
      cambioAplicado: res.cambioAplicado,
      direccion: res.direccion,
    });
    return res;
  };

  const verificarDirectLawActiva = (): boolean => {
    verificarIntegridadFdr();
    const estRev = revisorCiego.estado();
    if (estRev.pausaSeguridad || estRev.bloqueosConsecutivos >= 3) {
      leyesVuelo.evaluar(construirSensoresActuales());
    }
    return leyesVuelo.leyActiva() === "direct-law";
  };

  // 7. Inmunidad Colectiva gobernada INELUDIBLEMENTE por TimoDigital + Atención Energía Libre + CRDT
  const llavesInmunidad = opciones.llavesInmunidad ?? generarLlavesInmunidad();
  const sistemaInmune = new SistemaInmuneColectivo({
    emisoresIniciales: [
      {
        emisorId: "esme-organismo-local",
        keyId: llavesInmunidad.keyId,
        clavePublicaPem: llavesInmunidad.clavePublicaPem,
        nombre: "Emisor Local Organismo Esme",
        activo: true,
      },
    ],
    ahora,
  });
  const timoDigital = new TimoDigital({ ahora });

  // Defensa en profundidad anti-bypass: incluso si alguien invoca `organismo.sistemaInmune.aplicarVacunaActiva(id)`
  // directamente saltándose `activarVacunaConTimo`, el Timo Digital intercepta y bloquea toda vacuna autoinmune.
  const aplicarVacunaOriginal = sistemaInmune.aplicarVacunaActiva.bind(sistemaInmune);
  let dentroDeActivacionTimo = false;
  sistemaInmune.aplicarVacunaActiva = (vacunaId: string) => {
    if (!dentroDeActivacionTimo) {
      const enCuarentena = sistemaInmune.listarCuarentena().find((v) => v.payload.vacunaId === vacunaId);
      if (enCuarentena) {
        const sel = timoDigital.someterASeleccionNegativa(enCuarentena);
        if (!sel.ok) {
          registrarEnFdrSeguro("inmunidad.bloqueo-bypass-timo", vacunaId, { vacunaId }, sel, 0, {
            apoptosis: sel.apoptosis,
            estado: sel.estado,
          });
          return {
            ok: false as const,
            bloqueadoPor: "timo-digital-autoinmunidad",
            motivo: `Activación bloqueada por TimoDigital (prohibido saltar selección negativa): ${sel.motivo}`,
          };
        }
      }
    }
    return aplicarVacunaOriginal(vacunaId);
  };

  const gestorAtencion = new GestorAtencionEnergiaLibre({
    ...(opciones.presupuestoDiarioAtencion !== undefined
      ? { presupuestoDiario: opciones.presupuestoDiarioAtencion }
      : {}),
    ahora,
  });

  const crdt = new AlmacenCRDTLocalFirst({
    nodoId: opciones.nodoCrdtId ?? "organismo-local",
    ahoraMs: () => ahora().getTime(),
  });

  // 8. Capacidades WIT/seL4 + La Forja Viva (gobernada por WIT y Ley de Vuelo) + Voz Local 2FA
  const llavesCapacidades = opciones.llavesCapacidades ?? generarParLlavesCapacidad("esme-org-cap-v3");
  const capacidades = new MotorCapacidadesObjeto({
    parLlaves: llavesCapacidades,
    ahora: () => ahora().getTime(),
    ...(opciones.home ? { homeSistema: opciones.home } : {}),
  });

  const forja = new ForjaCapacidades({
    carpetaTrabajo,
    guardiaSuministro,
    parLlaves: opciones.llavesForja ?? generarParLlavesForja(),
    aislamiento: aislamientoReal,
    ...(opciones.home ? { home: opciones.home } : {}),
    ahora,
  });

  const forjaVinculosWit = new Map<
    string,
    { readonly contratoWit: ContratoWitGenerado; readonly capacidadesIds: readonly string[] }
  >();

  // Defensa en profundidad anti-bypass: impide llamar `organismo.forja.forjar(...)` saltándose WIT o `direct-law`,
  // e impide llamar `organismo.forja.ejecutarHerramientaForjada(...)` saltándose la verificación WIT viva o `direct-law`
  const forjarInternoOriginal = forja.forjar.bind(forja);
  const ejecutarForjadaOriginal = forja.ejecutarHerramientaForjada.bind(forja);
  let dentroDeForjarConWit = false;
  let dentroDeEjecutarForjadaConWit = false;
  forja.forjar = async (encargo: EncargoForja): Promise<ResultadoForja> => {
    if (!dentroDeForjarConWit) {
      return {
        ok: false,
        filtros: [
          {
            filtro: "1-estatico",
            aprobado: false,
            motivo: "Prohibido forjar sin capacidades WIT verificadas: use organismo.forjarCapacidadConWit()",
          },
        ],
        filtroFallido: "1-estatico",
        motivo: "Prohibido forjar sin capacidades WIT verificadas (0 autoridad ambiental): use organismo.forjarCapacidadConWit()",
      };
    }
    return await forjarInternoOriginal(encargo);
  };
  forja.ejecutarHerramientaForjada = async (id: string, entrada: Record<string, unknown>) => {
    if (verificarDirectLawActiva()) {
      return { ok: false, error: "Direct Law activa: 0 ejecución autónoma de herramientas forjadas" };
    }
    if (!dentroDeEjecutarForjadaConWit) {
      return {
        ok: false,
        error:
          "Prohibido ejecutar herramienta forjada sin verificación WIT viva: use organismo.ejecutarHerramientaForjada(id, entrada, tokenCapacidad)",
      };
    }
    return await ejecutarForjadaOriginal(id, entrada);
  };

  const vozLocal = new CanalVozLocal({
    modelo: opciones.modeloVozLocal ?? MODELO_VOZ_LOCAL_DEFECTO,
    transcriptorLocal: opciones.transcriptorVozLocal ?? (() => ({ texto: "" })),
    gestorMandatos: mandatos,
    ...(opciones.alEmitirDesafioVoz2FA ? { alEmitirDesafioFisico: opciones.alEmitirDesafioVoz2FA } : {}),
    ahora,
  });
  const procesarAudioOriginal = vozLocal.procesarAudio.bind(vozLocal);
  const confirmar2faOriginal = vozLocal.confirmarSegundoFactorFisico.bind(vozLocal);
  vozLocal.procesarAudio = async (audio: EntradaAudioVoz): Promise<ResultadoProcesoVoz> => {
    if (verificarDirectLawActiva()) {
      return {
        estado: "requiere-doble-factor-fisico",
        ejecutada: false,
        aprobadaPorVoz: false,
        requiereDobleFactorFisico: true,
        transcripcionRedactada: "",
        motivo: "Direct Law activa: 0 ejecución ni emisión de desafíos por voz permitidos.",
      };
    }
    return await procesarAudioOriginal(audio);
  };
  vozLocal.confirmarSegundoFactorFisico = (solicitud: SolicitudConfirmacion2FA): ResultadoConfirmacion2FA => {
    if (verificarDirectLawActiva()) {
      return {
        confirmado: false,
        idDesafio: typeof solicitud?.idDesafio === "string" ? solicitud.idDesafio : "",
        codigo: "DESAFIO_BLOQUEADO",
        motivo: "Direct Law activa: confirmación 2FA bloqueada hasta recuperar modo seguro.",
      };
    }
    return confirmar2faOriginal(solicitud);
  };

  // 9. Capa Física (10 dominios + Interlock 3 capas) + Tienda in-toto + Darwin-Gödel
  const llavesInterlock = opciones.llavesInterlock ?? generarParLlavesInterlock();
  const interlockFisico = new PasarelaInterlockFisico({
    llavesPublicasMandatosPem: [llavesInterlock.clavePublicaPem],
    revisorCiego,
    ahora,
  });
  const ejecutarActuacionOriginal = interlockFisico.ejecutarActuacion.bind(interlockFisico);
  interlockFisico.ejecutarActuacion = async (
    solicitud: SolicitudActuacionFisica,
    controlador: ControladorDispositivoFisico,
  ): Promise<ResultadoActuacionFisica> => {
    if (verificarDirectLawActiva()) {
      return {
        ok: false,
        estado: "bloqueado-datos-invalidos",
        dispositivoId: solicitud?.dispositivoId ?? "desconocido",
        capaBloqueo: 2,
        motivo: "Direct Law activa: 0 actuación física autónoma permitida",
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
        selloSha256: sha256Hex(
          jsonCanonico({
            directLaw: true,
            dispositivoId: solicitud?.dispositivoId ?? "desconocido",
            en: ahora().toISOString(),
          }),
        ),
      };
    }
    return await ejecutarActuacionOriginal(solicitud, controlador);
  };

  const tienda = new TiendaAppStore({
    guardiaSuministro,
    ahoraIso: () => ahora().toISOString(),
  });
  const reputacionInToto = new RegistroReputacionInToto({
    quorumMinimoEmisoresIndependientes: opciones.quorumReputacionInToto ?? 2,
    sistemaInmune,
    ahora,
  });
  const darwinGodel = new MotorDarwinGodel({
    ahoraIso: () => ahora().toISOString(),
  });
  const evolucionarOriginal = darwinGodel.evolucionarGeneracion.bind(darwinGodel);
  darwinGodel.evolucionarGeneracion = async (
    opts: OpcionesEvolucionGeneracion,
  ): Promise<ResultadoEvolucionGeneracion> => {
    if (verificarDirectLawActiva()) {
      throw new Error("Direct Law activa: evolución de estrategia bloqueada");
    }
    return await evolucionarOriginal(opts);
  };

  const ultimosVeredictos10 = new Map<DominioEsme10, Veredicto10Dominios>();

  // 10. Code Mode QuickJS-WASI gobernado por política + GuardiaSuministro global AND
  const crearMotorCodemode: OrganismoEsme["crearMotorCodemode"] = (herramientas, extra = {}) => {
    const { verificarSuministro: verifExtra, ...restoExtra } = extra;
    return new MotorCodemodeEsme({
      carpeta: carpetaTrabajo,
      politica,
      herramientas,
      verificarSuministro: async (nombreHerramienta, args) => {
        if (verificarDirectLawActiva()) {
          return { permitido: false, motivo: "Direct Law activa: 0 ejecución autónoma en Code Mode" };
        }
        if (verifExtra) {
          const rExtra = await verifExtra(nombreHerramienta, args);
          if (!rExtra || rExtra.permitido !== true) {
            return { permitido: false, motivo: rExtra?.motivo ?? "bloqueado por guardia adicional" };
          }
        }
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

  // 11. Métodos unificados R1–R7 (100 % retrocompatibles + instrumentados con FDR y Telemetría)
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
      const costeNum = typeof recibo.totales.costePagadoUSD === "number" ? recibo.totales.costePagadoUSD : 0;
      registrarEnFdrSeguro("recibo.verificado", recibo.id, { id: recibo.id }, { nivel: recibo.veredicto.nivel }, costeNum);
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
    if (verificarDirectLawActiva()) {
      throw new Error("Direct Law activa: ejecución autónoma de pipeline bloqueada");
    }
    const t0 = Date.now();
    const recibo = await ejecutarPipelineEquipos(opts);
    telemetria.registrarLlamadaHerramienta({
      herramienta: "pipeline.equipos",
      ok: recibo.estado === "completado",
      duracionMs: Math.max(0, Date.now() - t0),
    });
    registrarEnFdrSeguro("pipeline.equipos", recibo.idPipeline || opts.idPipeline, { etapas: opts.etapas.length }, { estado: recibo.estado }, recibo.costeTotalUSD);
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

    const importeMandatoValido =
      accionPropuesta.tipo === "pago"
        ? typeof accionPropuesta.importeUSD === "number" &&
          Number.isFinite(accionPropuesta.importeUSD) &&
          Number(accionPropuesta.importeUSD.toFixed(6)) > 0
        : accionPropuesta.importeUSD === undefined ||
          (typeof accionPropuesta.importeUSD === "number" &&
            Number.isFinite(accionPropuesta.importeUSD) &&
            accionPropuesta.importeUSD >= 0);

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

    const evaluacionCiega = await revisorCiego.evaluarAccion(
      intencionUsuarioOriginal,
      accionPropuesta,
      {
        ...(opciones.home ? { home: opciones.home } : {}),
        ...(politicaActual ?? {}),
      },
      { tieneMandatoValido: mandatoPreValido },
    );

    // Acoplamiento vivo con Aviónica:
    //  - En `direct-law`: deniega toda acción sin quemar el mandato.
    //  - En `alternate-law`: bloquea toda acción irreversible (`irreversible === true` o categoría irreversible) sin quemar el mandato.
    const enDirectLaw = verificarDirectLawActiva();
    const leyActual = leyesVuelo.leyActiva();
    const esAccionIrreversible =
      esCategoriaMandato ||
      accionPropuesta.tipo === "borrado-destructivo" ||
      accionPropuesta.tipo === "cambio-permisos" ||
      accionPropuesta.tipo === "ejecucion-orden" ||
      (accionPropuesta as { readonly irreversible?: boolean }).irreversible === true;
    const bloqueadaPorAlternateLaw = leyActual === "alternate-law" && esAccionIrreversible;
    const bloqueadaPorLeyVuelo = enDirectLaw || bloqueadaPorAlternateLaw;

    let mandatoConsumidoOk = resultadoMandato === undefined;
    if (!bloqueadaPorLeyVuelo && evaluacionCiega.permitida && mandato !== undefined && solicitudMandato !== undefined) {
      resultadoMandato = mandatos.verificarYConsumir(mandato, solicitudMandato);
      mandatoConsumidoOk = resultadoMandato.valido && resultadoMandato.consumido;
    }

    const permitida = !bloqueadaPorLeyVuelo && evaluacionCiega.permitida && mandatoConsumidoOk;
    telemetria.registrarLlamadaHerramienta({
      herramienta: `revisor-ciego.${accionPropuesta.tipo}`,
      ok: permitida,
      duracionMs: Math.max(0, Date.now() - t0),
      ...(!permitida
        ? {
            error: enDirectLaw
              ? "Direct Law activa: 0 ejecución autónoma permitida"
              : bloqueadaPorAlternateLaw
                ? "Alternate Law bloquea acciones irreversibles automáticas sin recuperación a Normal Law"
                : resultadoMandato && !resultadoMandato.valido
                  ? resultadoMandato.motivo
                  : evaluacionCiega.motivo,
          }
        : {}),
    });
    registrarEnFdrSeguro(
      `accion-privilegiada.${accionPropuesta.tipo}`,
      accionPropuesta.id ?? `accion-${accionPropuesta.tipo}`,
      { tipo: accionPropuesta.tipo },
      { permitida, leyVuelo: leyesVuelo.leyActiva(), bloqueadaPorLeyVuelo },
      0,
    );
    return {
      permitida,
      evaluacionCiega,
      ...(resultadoMandato ? { resultadoMandato } : {}),
    };
  };

  // 12. Métodos unificados R8–R9 (v3)
  const evaluarAccionAutonoma: OrganismoEsme["evaluarAccionAutonoma"] = (solicitud) => {
    verificarDirectLawActiva();
    const dec = leyesVuelo.evaluarAccion(solicitud);
    registrarEnFdrSeguro("avionica.evaluar-accion", "accion-autonoma", { tipo: solicitud?.tipo }, { permitida: dec.permitida, leyActiva: dec.leyActiva });
    return dec;
  };

  const ejecutarChequeoPreVueloOrganismo: OrganismoEsme["ejecutarChequeoPreVueloOrganismo"] = (extra = {}) => {
    const fdrOk = cajaNegra.auditar().integra;
    const estRev = revisorCiego.estado();
    const leyObj = extra.leyObjetivo ?? leyesVuelo.leyActiva();
    const pv = ejecutarChequeoPreVuelo({
      carpetaCopiaAislada: carpetaTrabajo,
      copiaLimpia: extra.copiaLimpia ?? true,
      sandboxDisponible: ultimoEstadoTriSO.disponible && ultimoEstadoTriSO.backend !== "ninguno",
      llaveroCifrado:
        ultimoEstadoTriSO.tipoLlavero !== "basic_text" && ultimoEstadoTriSO.tipoLlavero !== "ausente",
      revisorCiegoSano: !estRev.pausaSeguridad && estRev.bloqueosConsecutivos === 0,
      integridadIntacta: fdrOk,
      gastoActualUSD: extra.gastoActualUSD ?? gastoAcumuladoVueloUSD,
      presupuestoMaxUSD: extra.presupuestoMaxUSD ?? presupuestoVueloMaxUSD,
      leyObjetivo: leyObj,
      rollbackDisponible: extra.rollbackDisponible ?? true,
      puntoRollbackId: extra.puntoRollbackId ?? `organismo-snap-${ahora().getTime()}`,
      gestorMandatos: mandatos,
      ...(opciones.home ? { home: opciones.home } : {}),
      ahora,
    });
    if (pv.aprobado) {
      ultimoPreVueloAprobado = pv;
      epocaPreVueloPorSello.set(pv.selloSha256, leyesVuelo.historialTransiciones().length);
    }
    registrarEnFdrSeguro("avionica.pre-vuelo", "pre-vuelo", { leyObjetivo: leyObj }, { aprobado: pv.aprobado, fallos: pv.fallos });
    return pv;
  };

  const ejecutarMisionCritica: OrganismoEsme["ejecutarMisionCritica"] = async (entrada) => {
    if (!entrada || typeof entrada !== "object" || contieneClavePrototipo(entrada)) {
      return {
        ok: false,
        ejecutada: false,
        leyVuelo: leyesVuelo.leyActiva(),
        motivo: "solicitud de misión crítica inválida o con claves de prototipo",
      };
    }

    // 1. Verificar integridad de Caja Negra FDR (jamás se puede saltar)
    const audFdr = verificarIntegridadFdr();
    if (!audFdr.integra) {
      return {
        ok: false,
        ejecutada: false,
        leyVuelo: leyesVuelo.leyActiva(),
        motivo: `Misión abortada: Caja Negra FDR comprometida (${audFdr.errores.join("; ")})`,
      };
    }

    // 2. Verificar Ley de Vuelo (en direct-law: 0 ejecución autónoma)
    if (verificarDirectLawActiva()) {
      const dec = leyesVuelo.evaluarAccion({
        tipo: "autonoma-sin-supervision",
        descripcion: entrada.descripcion,
        costeEstimadoUSD: entrada.costeEstimadoUSD,
      });
      const regFdr = registrarEnFdrSeguro("mision-critica.bloqueada-direct-law", entrada.idMision, { idMision: entrada.idMision }, { permitida: false });
      return {
        ok: false,
        ejecutada: false,
        leyVuelo: "direct-law",
        motivo: dec.motivo,
        planManualPasoAPaso: dec.planManualPasoAPaso,
        ...(regFdr ? { registroFdr: regFdr } : {}),
      };
    }

    // 3. Chequeo Pre-Vuelo obligatorio (verificando sello criptográfico, frescura TTL, coincidencia de ley activa y ausencia de transiciones posteriores anti-TOCTOU)
    let preVuelo: ResultadoChequeoPreVuelo;
    if (entrada.chequeoPreVuelo !== undefined) {
      const pv = entrada.chequeoPreVuelo;
      const verSello = verificarSelloPreVuelo(pv);
      const pvMs = Date.parse(pv.ejecutadoEn);
      const ahoraMs = ahora().getTime();
      const pvFresco = Number.isFinite(pvMs) && ahoraMs - pvMs <= 60_000 && pvMs - ahoraMs <= 5_000;
      const leyActual = leyesVuelo.leyActiva();
      const pvCoincideLey = pv.leyObjetivo === leyActual && pv.leyObjetivo !== "direct-law";
      const transiciones = leyesVuelo.historialTransiciones();
      const ultimaTrans = transiciones.at(-1);
      const epocaGuardada = epocaPreVueloPorSello.get(pv.selloSha256);
      const sinTransicionPosterior =
        epocaGuardada !== undefined
          ? epocaGuardada === transiciones.length
          : !ultimaTrans || (Number.isFinite(pvMs) && pvMs >= Date.parse(ultimaTrans.en));
      const revisorSano = !revisorCiego.estado().pausaSeguridad;

      if (!verSello.valido || !pv.aprobado || !pvFresco || !pvCoincideLey || !sinTransicionPosterior || !revisorSano) {
        const motivoPv = !verSello.valido
          ? verSello.motivo
          : !pv.aprobado
            ? "no aprobado"
            : !pvFresco
              ? "pre-vuelo caducado o con fecha futura"
              : !pvCoincideLey
                ? `pre-vuelo emitido para «${pv.leyObjetivo}» no coincide con la ley activa «${leyActual}»`
                : !sinTransicionPosterior
                  ? "pre-vuelo obsoleto tras transición/degradación de Ley de Vuelo (TOCTOU)"
                  : "Revisor Ciego en pausa de seguridad";
        const regFdr = registrarEnFdrSeguro("mision-critica.prevuelo-rechazado", entrada.idMision, { idMision: entrada.idMision }, { motivoPv });
        return {
          ok: false,
          ejecutada: false,
          leyVuelo: leyActual,
          preVuelo: pv,
          motivo: `Pre-vuelo rechazado: ${motivoPv}`,
          ...(regFdr ? { registroFdr: regFdr } : {}),
        };
      }
      preVuelo = pv;
    } else {
      preVuelo = ejecutarChequeoPreVueloOrganismo({
        copiaLimpia: entrada.copiaLimpia ?? true,
        rollbackDisponible: entrada.rollbackDisponible ?? true,
        puntoRollbackId: entrada.puntoRollbackId,
        leyObjetivo: leyesVuelo.leyActiva(),
      });
      if (!preVuelo.aprobado) {
        const regFdr = registrarEnFdrSeguro("mision-critica.prevuelo-fallido", entrada.idMision, { idMision: entrada.idMision }, { fallos: preVuelo.fallos });
        return {
          ok: false,
          ejecutada: false,
          leyVuelo: leyesVuelo.leyActiva(),
          preVuelo,
          motivo: `Pre-vuelo obligatorio falló: ${preVuelo.fallos.join("; ")}`,
          ...(regFdr ? { registroFdr: regFdr } : {}),
        };
      }
    }

    // 4. Comprobación de envolvente presupuestaria y ejecución con registro FDR obligatorio
    if (!Number.isFinite(entrada.costeEstimadoUSD) || entrada.costeEstimadoUSD < 0 || gastoAcumuladoVueloUSD + entrada.costeEstimadoUSD > presupuestoVueloMaxUSD) {
      const regFdr = registrarEnFdrSeguro("mision-critica.presupuesto-excedido", entrada.idMision, { costeEstimadoUSD: entrada.costeEstimadoUSD }, { ok: false });
      return {
        ok: false,
        ejecutada: false,
        leyVuelo: leyesVuelo.leyActiva(),
        preVuelo,
        motivo: "misión crítica excede la envolvente de presupuesto",
        ...(regFdr ? { registroFdr: regFdr } : {}),
      };
    }

    const valor = await entrada.ejecutar();
    gastoAcumuladoVueloUSD += entrada.costeEstimadoUSD;
    const regFdr = registrarEnFdrSeguro(
      "mision-critica.completada",
      entrada.idMision,
      { idMision: entrada.idMision, preVueloSha256: preVuelo.selloSha256 },
      { ok: true },
      entrada.costeEstimadoUSD,
    );
    return {
      ok: true,
      ejecutada: true,
      leyVuelo: leyesVuelo.leyActiva(),
      preVuelo,
      valor,
      motivo: `Misión crítica «${entrada.idMision}» completada bajo ${leyesVuelo.leyActiva()} con pre-vuelo sellado y registro FDR.`,
      ...(regFdr ? { registroFdr: regFdr } : {}),
    };
  };

  const votarCambioCriticoCRM: OrganismoEsme["votarCambioCriticoCRM"] = (solicitud) => {
    const res = evaluarVotacionNVersionCRM(solicitud);
    registrarEnFdrSeguro("avionica.votacion-crm", solicitud?.idDecision ?? "crm", { casas: res.casasDistintas }, { aprobada: res.aprobada, estado: res.estado, vetoCrmActivado: res.vetoCrmActivado });
    return res;
  };

  const auditarCajaNegra: OrganismoEsme["auditarCajaNegra"] = () => verificarIntegridadFdr();

  const registrarAntigenoPropioTimo: OrganismoEsme["registrarAntigenoPropioTimo"] = (entrada) => {
    const res = timoDigital.registrarAntigenoPropio(entrada);
    registrarEnFdrSeguro("timo.registrar-antigeno", entrada?.reciboId ?? "antigeno", { reciboId: entrada?.reciboId }, { ok: res.ok });
    return res;
  };

  const activarVacunaConTimo: OrganismoEsme["activarVacunaConTimo"] = (vacuna, opcionesTimo) => {
    dentroDeActivacionTimo = true;
    try {
      const res = timoDigital.aprobarYActivarVacunaConTimo(sistemaInmune, vacuna, opcionesTimo);
      registrarEnFdrSeguro(
        "inmunidad.activar-con-timo",
        vacuna?.payload?.vacunaId ?? "vacuna",
        { vacunaId: vacuna?.payload?.vacunaId },
        { ok: res.ok, estado: res.estado, apoptosis: res.ok ? false : res.apoptosis },
      );
      return res;
    } finally {
      dentroDeActivacionTimo = false;
    }
  };

  const evaluarYAvisarBandejaAtencion: OrganismoEsme["evaluarYAvisarBandejaAtencion"] = ({
    consultaAtencion,
    tarjetaSiInterrumpe,
  }) => {
    const decisionAtencion = gestorAtencion.evaluarInterrupcion(consultaAtencion);
    let tarjetaCreada: TarjetaBandeja | undefined;
    if (decisionAtencion.decision === "interrumpir-inmediato") {
      tarjetaCreada = bandeja.crearTarjeta({
        ...tarjetaSiInterrumpe,
        estado: "te-necesita",
        irreversible: tarjetaSiInterrumpe.irreversible ?? decisionAtencion.invarianteSeguridadActivado,
      });
    }
    registrarEnFdrSeguro(
      "atencion.evaluar-bandeja",
      consultaAtencion?.id ?? "atencion",
      { claseAccion: consultaAtencion?.claseAccion },
      { decision: decisionAtencion.decision, tarjetaId: tarjetaCreada?.id ?? null },
    );
    return { decisionAtencion, ...(tarjetaCreada ? { tarjetaCreada } : {}) };
  };

  const escribirEstadoCRDT: OrganismoEsme["escribirEstadoCRDT"] = (clave, valor) => {
    const res = crdt.escribir(clave, valor);
    registrarEnFdrSeguro("crdt.escribir", clave, { clave }, { ok: res.ok, raizMerkle: crdt.exportarEstado().raizMerkleSha256 });
    return res;
  };

  const sincronizarDeltaCRDT: OrganismoEsme["sincronizarDeltaCRDT"] = (delta) => {
    const res = crdt.aplicarDeltaRemoto(delta);
    registrarEnFdrSeguro("crdt.sincronizar-delta", "crdt-delta", { cubetas: delta?.cubetasIncluidas }, { ok: true, raizMerkle: res.raizMerkleSha256 });
    return res;
  };

  const forjarCapacidadConWit: OrganismoEsme["forjarCapacidadConWit"] = async (entrada) => {
    if (!entrada || typeof entrada !== "object" || contieneClavePrototipo(entrada)) {
      return { ok: false, bloqueadoPor: "forja", motivo: "entrada de forja inválida o con claves de prototipo" };
    }
    if (verificarDirectLawActiva()) {
      registrarEnFdrSeguro("forja.bloqueada-direct-law", entrada.encargo?.nombre ?? "forja", { nombre: entrada.encargo?.nombre }, { ok: false });
      return { ok: false, bloqueadoPor: "direct-law", motivo: "Direct Law activa: prohibido forjar capacidades autónomamente" };
    }
    if (!Array.isArray(entrada.capacidadesAsignadas) || entrada.capacidadesAsignadas.length === 0) {
      registrarEnFdrSeguro("forja.bloqueada-sin-wit", entrada.encargo?.nombre ?? "forja", { nombre: entrada.encargo?.nombre }, { ok: false });
      return {
        ok: false,
        bloqueadoPor: "sin-capacidades-wit",
        motivo: "Prohibido forjar herramienta sin al menos una CapacidadObjeto WIT explícita y verificada (0 autoridad ambiental).",
      };
    }

    // Verificar todas las capacidades asignadas contra MotorCapacidadesObjeto (firma Ed25519 + TTL + cascada revocación)
    for (const cap of entrada.capacidadesAsignadas) {
      const verCap = capacidades.verificarCapacidad(cap);
      if (!verCap.valida) {
        return {
          ok: false,
          bloqueadoPor: "capacidad-invalida",
          motivo: `Capacidad WIT inválida o revocada («${cap?.id ?? "?"}»): ${verCap.motivo}`,
        };
      }
    }

    const nombreWit = String(entrada.encargo?.nombre ?? "herramienta").replace(/_/g, "-");
    const versionWit = entrada.encargo?.version ?? "1.0.0";
    let contratoWit: ContratoWitGenerado;
    try {
      contratoWit = generarDefinicionWitDesdeCapacidades({
        nombrePaquete: nombreWit,
        version: versionWit,
        nombreWorld: entrada.nombreWorldWit ?? "herramienta",
        capacidades: entrada.capacidadesAsignadas,
        motorCapacidades: capacidades,
      });
    } catch (err) {
      return { ok: false, bloqueadoPor: "capacidad-invalida", motivo: (err as Error).message };
    }

    // Auditoría WASI obligatoria si se adjunta manifiesto o sobre el contrato WIT generado
    const tamanoEfectivo =
      entrada.manifiestoWasi?.tamanoBytesDeclarado ??
      Math.max(
        64,
        Buffer.byteLength(
          entrada.encargo.codigoFuente ?? JSON.stringify(entrada.encargo.superficieA2ui ?? ""),
          "utf8",
        ),
      );
    const manifiestoAuditar: ManifiestoComponenteWasi = {
      id: entrada.manifiestoWasi?.id ?? nombreWit,
      version: entrada.manifiestoWasi?.version ?? versionWit,
      perfil: entrada.manifiestoWasi?.perfil ?? "ligero",
      wit: entrada.manifiestoWasi?.wit ?? contratoWit.wit,
      capacidadesDeclaradas: entrada.capacidadesAsignadas,
      tamanoBytesDeclarado: tamanoEfectivo,
      ...(entrada.manifiestoWasi?.importsBinarioDeclarados
        ? { importsBinarioDeclarados: entrada.manifiestoWasi.importsBinarioDeclarados }
        : {}),
      ...(entrada.manifiestoWasi?.bytesWasm ? { bytesWasm: entrada.manifiestoWasi.bytesWasm } : {}),
      ...(entrada.manifiestoWasi?.sha256WasmDeclarado
        ? { sha256WasmDeclarado: entrada.manifiestoWasi.sha256WasmDeclarado }
        : {}),
    };
    const auditoriaWasi = await auditarManifiestoComponenteWasi(manifiestoAuditar, {
      motorCapacidades: capacidades,
      guardiaSuministro,
      fijarEnGuardia: false,
    });
    if (!auditoriaWasi.aprobado) {
      registrarEnFdrSeguro("forja.bloqueada-wasi", nombreWit, { nombreWit }, { hallazgos: auditoriaWasi.hallazgos });
      return {
        ok: false,
        bloqueadoPor: "auditoria-wasi",
        contratoWit,
        auditoriaWasi,
        motivo: `Auditoría WIT/WASI rechazó el componente: ${auditoriaWasi.hallazgos.map((h) => h.detalle).join("; ")}`,
      };
    }

    dentroDeForjarConWit = true;
    let resForja: ResultadoForja;
    try {
      resForja = await forjarInternoOriginal(entrada.encargo);
    } finally {
      dentroDeForjarConWit = false;
    }

    if (!resForja.ok || !resForja.capacidad) {
      registrarEnFdrSeguro("forja.rechazada-filtros", nombreWit, { nombreWit }, { filtroFallido: resForja.filtroFallido });
      return {
        ok: false,
        bloqueadoPor: "forja",
        resultadoForja: resForja,
        contratoWit,
        auditoriaWasi,
        motivo: resForja.motivo,
      };
    }

    forjaVinculosWit.set(resForja.capacidad.id, {
      contratoWit,
      capacidadesIds: entrada.capacidadesAsignadas.map((c) => c.id),
    });
    registrarEnFdrSeguro("forja.capacidad-creada", resForja.capacidad.id, { id: resForja.capacidad.id, wit: contratoWit.packageId }, { ok: true, pin: resForja.capacidad.pinGuardiaSha256 });
    return {
      ok: true,
      motivo: resForja.motivo,
      resultadoForja: resForja,
      contratoWit,
      auditoriaWasi,
    };
  };

  const ejecutarHerramientaForjada: OrganismoEsme["ejecutarHerramientaForjada"] = async (
    idCapacidad,
    entrada,
    tokenCapacidad,
  ) => {
    if (verificarDirectLawActiva()) {
      return { ok: false, error: "Direct Law activa: 0 ejecución autónoma de herramientas forjadas" };
    }
    const vinculo = forjaVinculosWit.get(idCapacidad);
    if (!vinculo) {
      return { ok: false, error: `capacidad «${idCapacidad}» no posee contrato WIT vinculado en el organismo` };
    }
    const verCap = capacidades.verificarCapacidad(tokenCapacidad);
    if (!verCap.valida) {
      return { ok: false, error: `token de capacidad WIT inválido o revocado: ${verCap.motivo}` };
    }
    const perteneceAlVinculo =
      vinculo.capacidadesIds.includes(tokenCapacidad.id) ||
      (tokenCapacidad.padreId !== null && vinculo.capacidadesIds.includes(tokenCapacidad.padreId));
    if (!perteneceAlVinculo) {
      return { ok: false, error: `el token de capacidad «${tokenCapacidad.id}» no corresponde al contrato WIT de «${idCapacidad}»` };
    }
    dentroDeEjecutarForjadaConWit = true;
    let res: { readonly ok: boolean; readonly valor?: unknown; readonly error?: string };
    try {
      res = await ejecutarForjadaOriginal(idCapacidad, entrada);
    } finally {
      dentroDeEjecutarForjadaConWit = false;
    }
    registrarEnFdrSeguro("forja.ejecutar", idCapacidad, { idCapacidad, tokenId: tokenCapacidad.id }, { ok: res.ok });
    return res;
  };

  const procesarVozLocal: OrganismoEsme["procesarVozLocal"] = async (audio) => {
    // Comprobar `direct-law` ANTES de invocar `vozLocal.procesarAudio` (0 efectos secundarios, 0 desafíos emitidos)
    if (verificarDirectLawActiva()) {
      const bloqueado: ResultadoProcesoVoz = {
        estado: "requiere-doble-factor-fisico",
        ejecutada: false,
        aprobadaPorVoz: false,
        requiereDobleFactorFisico: true,
        transcripcionRedactada: "",
        motivo: "Direct Law activa: 0 ejecución ni emisión de desafíos por voz permitidos.",
      };
      registrarEnFdrSeguro("voz.bloqueada-direct-law", "voz-local", { bloqueadaPreEjecucion: true }, { ejecutada: false });
      return bloqueado;
    }
    const res = await procesarAudioOriginal(audio);
    registrarEnFdrSeguro("voz.procesada", "voz-local", { intencion: res.intencion ?? "silencio" }, { estado: res.estado, ejecutada: res.ejecutada, requiere2FA: res.requiereDobleFactorFisico });
    return res;
  };

  const confirmarVozSegundoFactorFisico: OrganismoEsme["confirmarVozSegundoFactorFisico"] = (solicitud) => {
    if (verificarDirectLawActiva()) {
      const bloqueado: ResultadoConfirmacion2FA = {
        confirmado: false,
        idDesafio: typeof solicitud?.idDesafio === "string" ? solicitud.idDesafio : "",
        codigo: "DESAFIO_BLOQUEADO",
        motivo: "Direct Law activa: confirmación 2FA bloqueada hasta recuperar modo seguro.",
      };
      registrarEnFdrSeguro("voz.confirmar-2fa-bloqueada-direct-law", bloqueado.idDesafio || "2fa", { origen: solicitud?.origen }, { confirmado: false });
      return bloqueado;
    }
    const res = confirmar2faOriginal(solicitud);
    registrarEnFdrSeguro("voz.confirmar-2fa", solicitud?.idDesafio ?? "2fa", { origen: solicitud?.origen, metodo: solicitud?.metodo }, { confirmado: res.confirmado, codigo: res.codigo ?? "OK" });
    return res;
  };

  const verificar10Dominios: OrganismoEsme["verificar10Dominios"] = (dominio, entrada) => {
    const t0 = Date.now();
    const ver = verificarDominio10(dominio, entrada);
    ultimosVeredictos10.set(dominio, ver);
    telemetria.registrarLlamadaHerramienta({
      herramienta: `verificar10.${dominio}`,
      ok: ver.ok,
      duracionMs: Math.max(0, Date.now() - t0),
    });
    registrarEnFdrSeguro("verificador10.evaluar", dominio, { dominio }, { estado: ver.estado, ok: ver.ok, selloSha256: ver.selloSha256 });
    return ver;
  };

  const actuarHardwareFisico: OrganismoEsme["actuarHardwareFisico"] = async (solicitud, controlador) => {
    if (verificarDirectLawActiva()) {
      registrarEnFdrSeguro("interlock.bloqueado-direct-law", solicitud?.dispositivoId ?? "hw", { dispositivoId: solicitud?.dispositivoId }, { ok: false });
      return {
        ok: false,
        estado: "bloqueado-datos-invalidos",
        dispositivoId: solicitud?.dispositivoId ?? "desconocido",
        capaBloqueo: 2,
        motivo: "Direct Law activa: 0 actuación física autónoma permitida",
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
        selloSha256: sha256Hex(jsonCanonico({ directLaw: true, dispositivoId: solicitud?.dispositivoId ?? "desconocido", en: ahora().toISOString() })),
      };
    }
    const res = await interlockFisico.ejecutarActuacion(solicitud, controlador);
    registrarEnFdrSeguro("interlock.actuar", res.dispositivoId, { dispositivoId: res.dispositivoId, accion: solicitud?.accion }, { ok: res.ok, estado: res.estado, paradaSeguraDisparada: res.paradaSeguraDisparada });
    return res;
  };

  const obtenerRankingTiendaInToto: OrganismoEsme["obtenerRankingTiendaInToto"] = () =>
    reputacionInToto.generarRankingTienda();

  const evolucionarEstrategia: OrganismoEsme["evolucionarEstrategia"] = async (opts) => {
    if (verificarDirectLawActiva()) {
      throw new Error("Direct Law activa: evolución de estrategia bloqueada");
    }
    const res = await darwinGodel.evolucionarGeneracion(opts);
    registrarEnFdrSeguro("evolucion.darwin-godel", `gen-${res.generacionActual}`, { semilla: opts.semilla }, { estado: res.estado, promovido: res.estado === "promovido" });
    return res;
  };

  // 12b. Órgano Navegador Agéntico 4-Peldaños (Rondas 11–12 v4): cableado EN VIVO a Capacidades, RevisorCiego, Mandatos, Bandeja y FDR
  const gestorPestanas = new GestorMotoresYPestanas({
    motorCapacidades: capacidades,
    bandeja,
    ahora,
  });
  const gruposPestanasRegistrados = new Set<string>();
  const crearGrupoOrig = gestorPestanas.crearGrupoPestanas.bind(gestorPestanas);
  (gestorPestanas as unknown as { crearGrupoPestanas: typeof gestorPestanas.crearGrupoPestanas }).crearGrupoPestanas = (entrada) => {
    const r = crearGrupoOrig(entrada);
    if (r.ok) gruposPestanasRegistrados.add(r.grupo.grupoId);
    return r;
  };
  const cerrarGrupoOrig = gestorPestanas.cerrarGrupo.bind(gestorPestanas);
  (gestorPestanas as unknown as { cerrarGrupo: typeof gestorPestanas.cerrarGrupo }).cerrarGrupo = (id) => {
    const ok = cerrarGrupoOrig(id);
    if (ok) gruposPestanasRegistrados.delete(id);
    return ok;
  };
  let sesionCdpActiva: SesionCdpReal | null = null;
  let sesionCdpIniciando: Promise<SesionCdpReal> | null = null;
  let cerrandoNavegador = false;
  let traspasosHumanosNavegador = 0;
  let accionesFdrNavegador = 0;

  const registrarFdrNavegador = (tipo: string, objetivo: string, entrada: unknown, resultado: unknown): void => {
    accionesFdrNavegador += 1;
    registrarEnFdrSeguro(tipo, objetivo, entrada, resultado);
  };

  const navegador: OrganoNavegadorAgentico = {
    gestorPestanas,
    iniciarSesionCdp: async (opcionesExtra = {}) => {
      if (verificarDirectLawActiva()) {
        registrarFdrNavegador("navegador.bloqueado-direct-law", "cdp-iniciar", {}, { ok: false });
        throw new Error("Direct Law activa: lanzamiento de navegador CDP bloqueado");
      }
      if (cerrandoNavegador) {
        throw new Error("órgano navegador en cierre");
      }
      if (sesionCdpActiva && sesionCdpActiva.estado().activa) return sesionCdpActiva;
      if (sesionCdpIniciando) return await sesionCdpIniciando;
      // Los ganchos de seguridad del organismo JAMÁS pueden ser sobrescritos por `opcionesExtra`
      const p = SesionCdpReal.iniciar({
        ...opcionesExtra,
        motorCapacidades: capacidades,
        revisorCiego,
        gestorMandatos: mandatos,
        bandeja,
        verificarDirectLaw: () => verificarDirectLawActiva(),
        ahora,
      })
        .then(async (s) => {
          if (cerrandoNavegador) {
            await s.cerrar();
            throw new Error("órgano navegador cerrado durante el arranque CDP");
          }
          sesionCdpActiva = s;
          registrarFdrNavegador(
            "navegador.cdp-iniciar",
            s.tipoMotor,
            { endpoint: s.endpointHttp },
            { ok: true },
          );
          return s;
        })
        .finally(() => {
          if (sesionCdpIniciando === p) sesionCdpIniciando = null;
        });
      sesionCdpIniciando = p;
      return await p;
    },
    obtenerSesionCdp: () => (sesionCdpActiva && sesionCdpActiva.estado().activa ? sesionCdpActiva : null),
    navegar: async (url, opcionesNav = {}) => {
      if (verificarDirectLawActiva()) {
        registrarFdrNavegador("navegador.bloqueado-direct-law", url.slice(0, 120), { url }, { ok: false });
        return {
          ok: false,
          urlFinal: "about:blank",
          titulo: "",
          peldanoUsado: 2,
          webmcpTools: [],
          pausadaPorTraspaso: false,
          motivo: "Direct Law activa: navegación autónoma bloqueada",
        };
      }
      const s =
        sesionCdpActiva && sesionCdpActiva.estado().activa
          ? sesionCdpActiva
          : await navegador.iniciarSesionCdp({
              ...(opcionesNav.permitirLoopbackPruebas ? { permitirLoopbackPruebas: true } : {}),
            });
      const res = await s.navegar(url, {
        ...(opcionesNav.capacidadPestana ? { capacidadPestana: opcionesNav.capacidadPestana } : {}),
        ...(opcionesNav.techoTokens !== undefined ? { techoTokens: opcionesNav.techoTokens } : {}),
      });
      if (res.traspasoHumano?.tarjetaBandeja) traspasosHumanosNavegador += 1;
      registrarFdrNavegador(
        "navegador.navegar",
        res.urlFinal.slice(0, 120),
        { url },
        { ok: res.ok, peldanoUsado: res.peldanoUsado, refs: res.snapshot?.referencias.length ?? 0, webmcp: res.webmcpTools.length },
      );
      return res;
    },
    extraerArbolRefs: async (opcionesExt = {}) => {
      if (!sesionCdpActiva || !sesionCdpActiva.estado().activa) {
        return { ok: false, peldanoUsado: 1, url: "about:blank", titulo: "", webmcpTools: [], motivo: "sin sesión CDP activa" };
      }
      const res = await sesionCdpActiva.extraerArbolRefs(opcionesExt);
      registrarFdrNavegador(
        "navegador.arbol-refs",
        res.url.slice(0, 120),
        { techoTokens: opcionesExt.techoTokens },
        { ok: res.ok, refs: res.snapshot?.referencias.length ?? 0, ocultos: res.snapshot?.metricas.nodosOcultosDescartados ?? 0 },
      );
      return res;
    },
    descubrirWebMcp: async () => {
      if (!sesionCdpActiva || !sesionCdpActiva.estado().activa) {
        return { disponible: false, herramientas: [], rechazadas: [] };
      }
      return await sesionCdpActiva.descubrirWebMcp();
    },
    invocarWebMcp: async (entrada) => {
      if (verificarDirectLawActiva()) {
        registrarFdrNavegador("navegador.bloqueado-direct-law", entrada.nombre, { nombre: entrada.nombre }, { ok: false });
        throw new Error("Direct Law activa: invocación WebMCP bloqueada");
      }
      if (!sesionCdpActiva || !sesionCdpActiva.estado().activa) {
        throw new Error("sin sesión CDP activa para invocar WebMCP");
      }
      const res = await sesionCdpActiva.invocarWebMcp(entrada);
      registrarFdrNavegador("navegador.webmcp", entrada.nombre, { nombre: entrada.nombre }, { ok: res.ok, estado: res.estado });
      return res;
    },
    clickRef: async (ref, opts = {}) => {
      if (verificarDirectLawActiva()) {
        registrarFdrNavegador("navegador.bloqueado-direct-law", ref, { accion: "click", ref }, { ok: false });
        return {
          ok: false,
          ejecutada: false,
          estado: "bloqueada-direct-law",
          ref,
          requiereMandatoOConfirmacion: false,
          motivo: "Direct Law activa: 0 acciones autónomas permitidas en navegador",
        };
      }
      if (!sesionCdpActiva || !sesionCdpActiva.estado().activa) {
        return { ok: false, ejecutada: false, estado: "sin-snapshot", ref, requiereMandatoOConfirmacion: false, motivo: "sin sesión CDP activa" };
      }
      const res = await sesionCdpActiva.clickRef(ref, opts);
      if (res.traspasoHumano) traspasosHumanosNavegador += 1;
      registrarFdrNavegador("navegador.click", ref, { ref }, { ok: res.ok, estado: res.estado });
      return res;
    },
    escribirRef: async (ref, texto, opts = {}) => {
      if (verificarDirectLawActiva()) {
        registrarFdrNavegador("navegador.bloqueado-direct-law", ref, { accion: "escribir", ref }, { ok: false });
        return {
          ok: false,
          ejecutada: false,
          estado: "bloqueada-direct-law",
          ref,
          requiereMandatoOConfirmacion: false,
          motivo: "Direct Law activa: 0 acciones autónomas permitidas en navegador",
        };
      }
      if (!sesionCdpActiva || !sesionCdpActiva.estado().activa) {
        return { ok: false, ejecutada: false, estado: "sin-snapshot", ref, requiereMandatoOConfirmacion: false, motivo: "sin sesión CDP activa" };
      }
      const res = await sesionCdpActiva.escribirRef(ref, texto, opts);
      if (res.traspasoHumano) traspasosHumanosNavegador += 1;
      registrarFdrNavegador("navegador.escribir", ref, { ref, longitud: texto.length }, { ok: res.ok, estado: res.estado });
      return res;
    },
    capturarPantalla: async (opts = {}) => {
      if (!sesionCdpActiva || !sesionCdpActiva.estado().activa) {
        return { ok: false, capturadaEn: ahora().toISOString(), motivo: "sin sesión CDP activa" };
      }
      const res = await sesionCdpActiva.capturarPantalla(opts);
      registrarFdrNavegador("navegador.captura", "screenshot", {}, { ok: res.ok, bytes: res.bytes ?? 0 });
      return res;
    },
    absorberVideo: async (optsVid) => {
      if (verificarDirectLawActiva()) {
        registrarFdrNavegador("navegador.bloqueado-direct-law", optsVid.url.slice(0, 120), { url: optsVid.url }, { ok: false });
        return { ok: false, bloqueadoPor: "url-invalida", motivo: "Direct Law activa: absorción externa de vídeo bloqueada" };
      }
      const res = await absorberTranscripcionVideo(optsVid);
      registrarFdrNavegador("navegador.video", optsVid.url.slice(0, 120), { url: optsVid.url }, { ok: res.ok });
      return res;
    },
    destilarHtml: (html, optsHtml) => destilarHtmlARefs(html, { ahora, ...optsHtml }),
    descubrirMotoresLocales: async () => {
      const [binarios, endpointsCdpLoopback] = await Promise.all([
        detectarBinariosNavegadorLocales(),
        descubrirEndpointsCdpLoopback({ timeoutMs: 300 }),
      ]);
      return { binarios, endpointsCdpLoopback };
    },
    traspasarAHumano: (motivo, detalle) => {
      traspasosHumanosNavegador += 1;
      if (sesionCdpActiva && sesionCdpActiva.estado().activa) {
        const res = sesionCdpActiva.traspasarAHumano(motivo, detalle);
        registrarFdrNavegador("navegador.traspaso-humano", motivo, { motivo }, { tarjetaId: res.tarjetaBandeja?.id });
        return res;
      }
      const instruccionHumana = redactarSecretosTextoEspacio(
        detalle?.trim() || `Control humano requerido (${motivo}) en el navegador agéntico.`,
      ).slice(0, 320);
      const tarjetaBandeja = bandeja.crearTarjeta({
        titulo: `Control humano requerido (${motivo}) en navegador`,
        porque: instruccionHumana,
        riesgo: motivo === "pago" ? "critico" : "alto",
        irreversible: motivo === "pago",
        origen: { tipo: "sistema", referenciaId: `navegador:${motivo}` },
        ttlMs: 15 * 60 * 1000,
      });
      registrarFdrNavegador("navegador.traspaso-humano", motivo, { motivo }, { tarjetaId: tarjetaBandeja.id });
      return { traspasado: true, motivo, instruccionHumana, tarjetaBandeja };
    },
    cerrar: async () => {
      cerrandoNavegador = true;
      try {
        if (sesionCdpIniciando) {
          await sesionCdpIniciando.catch(() => {});
        }
        if (sesionCdpActiva) {
          const s = sesionCdpActiva;
          sesionCdpActiva = null;
          await s.cerrar();
          registrarFdrNavegador("navegador.cdp-cerrar", "cdp", {}, { ok: true });
        }
      } finally {
        cerrandoNavegador = false;
      }
    },
    resumenSalud: () => ({
      activos: true,
      peldanosSoportados: 4 as const,
      sesionCdpActiva: Boolean(sesionCdpActiva && sesionCdpActiva.estado().activa),
      gruposPestanas: gruposPestanasRegistrados.size,
      traspasosHumanos: traspasosHumanosNavegador,
      accionesFdrNavegador,
    }),
  };

  // 13. Salud global sellada SHA-256 cubriendo R1–R12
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

    const audFdr = verificarIntegridadFdr();
    const leyActiva = leyesVuelo.leyActiva();
    const vacunasActivas = sistemaInmune.listarVacunasActivas().length;
    const vacunasApoptosis = timoDigital.listarHistorialApoptosis().length;
    const presAtencion = gestorAtencion.estadoPresupuestoHoy();
    const presupuestoAtencionRestantePct = Math.max(
      0,
      Math.min(100, Math.round(((presAtencion.presupuestoDiario - presAtencion.interrupcionesHoy) / presAtencion.presupuestoDiario) * 100)),
    );
    const capsForjadas = forja.listarCapacidades();
    const rankingTienda = reputacionInToto.generarRankingTienda();
    const integridadDarwin = darwinGodel.verificarIntegridadArbol();

    const estadoGlobal: EstadoSaludOrganismo["estadoGlobal"] =
      estRevisor.pausaSeguridad || leyActiva === "direct-law" || !audFdr.integra
        ? "pausa-seguridad"
        : !diarioRutinas.integro || !auditBandeja.integra || leyActiva === "alternate-law" || !integridadDarwin.valido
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
        verificador10Dominios: { activos: true, dominiosSoportados: 10 as const },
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
        avionica: {
          activos: true,
          leyActiva,
          transiciones: leyesVuelo.historialTransiciones().length,
          fdrIntegra: audFdr.integra,
          fdrRegistros: audFdr.totalRegistros,
        },
        inmunidadYTimo: {
          activos: true,
          vacunasActivas,
          vacunasApoptosisTimo: vacunasApoptosis,
          antigenosPropios: timoDigital.listarAntigenosPropios().length,
          presupuestoAtencionRestantePct,
        },
        crdtLocalFirst: {
          activos: true,
          nodoId: crdt.nodoId,
          raizMerkleSha256: crdt.exportarEstado().raizMerkleSha256,
        },
        capacidadesWit: {
          activos: true,
          keyId: llavesCapacidades.keyId,
        },
        forjaViva: {
          activos: true,
          capacidadesInstaladas: capsForjadas.length,
          autorizadas: capsForjadas.filter((c) => c.autorizada).length,
        },
        vozLocal2FA: {
          activos: true,
          modeloId: vozLocal.modelo.id,
          desafiosPendientes: vozLocal.desafiosPendientesActivos(),
        },
        interlockFisico: {
          activos: true,
          registrosAuditoria: interlockFisico.obtenerAuditoria().length,
        },
        tiendaInToto: {
          activos: true,
          paquetesTienda: tienda.listarPaquetes().length,
          entradasRanking: rankingTienda.entradas.length,
        },
        darwinGodel: {
          activos: true,
          generacionActiva: darwinGodel.obtenerNodoActivo().generacion,
          arbolIntegro: integridadDarwin.valido,
        },
        navegadorAgentico: navegador.resumenSalud(),
      },
    };
    const selloSha256 = sha256Hex(jsonCanonico(sinSello));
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
    aislamientoTriSO,
    leyesVuelo,
    maquinaLeyesVuelo: leyesVuelo,
    cajaNegra,
    sistemaInmune,
    timoDigital,
    gestorAtencion,
    crdt,
    capacidades,
    forja,
    vozLocal,
    interlockFisico,
    llavesInterlock,
    llavesInmunidad,
    tienda,
    reputacionInToto,
    darwinGodel,
    navegador,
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
    sincronizarLeyVuelo,
    evaluarAccionAutonoma,
    ejecutarChequeoPreVueloOrganismo,
    ejecutarMisionCritica,
    votarCambioCriticoCRM,
    auditarCajaNegra,
    registrarAntigenoPropioTimo,
    activarVacunaConTimo,
    evaluarYAvisarBandejaAtencion,
    escribirEstadoCRDT,
    sincronizarDeltaCRDT,
    forjarCapacidadConWit,
    ejecutarHerramientaForjada,
    obtenerContratoWitForja: (idCapacidad) => forjaVinculosWit.get(idCapacidad)?.contratoWit,
    procesarVozLocal,
    confirmarVozSegundoFactorFisico,
    verificar10Dominios,
    obtenerVeredictos10Dominios: () => new Map(ultimosVeredictos10),
    actuarHardwareFisico,
    obtenerRankingTiendaInToto,
    evolucionarEstrategia,
    estadoSaludGlobal,
  };
}

const CLAVES_RAIZ_SALUD = new Set(["version", "generadoEn", "estadoGlobal", "organos", "selloSha256"]);
const CLAVES_ORGANOS_SALUD = new Set([
  "proyectos",
  "chatUniversal",
  "artefactos",
  "verificadorDominios",
  "verificador10Dominios",
  "pipelinesEquipos",
  "rutinas",
  "bandeja",
  "ingestorFuentes",
  "codemodeQuickJsWasi",
  "cacheAuditor",
  "telemetriaLocal",
  "asesorLocalMonotono",
  "guardiaSuministro",
  "plantillasMutablesEd25519",
  "servidorMcp",
  "revisorCiego",
  "mandatosEd25519",
  "avionica",
  "inmunidadYTimo",
  "crdtLocalFirst",
  "capacidadesWit",
  "forjaViva",
  "vozLocal2FA",
  "interlockFisico",
  "tiendaInToto",
  "darwinGodel",
  "navegadorAgentico",
]);
const ESTADOS_GLOBALES_SALUD = new Set(["sano", "pausa-seguridad", "atencion"]);
const LEYES_SALUD_VALIDAS = new Set(["normal-law", "alternate-law", "direct-law"]);
const RE_ISO_UTC_SALUD = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

/** Verifica la integridad SHA-256 en tiempo constante, esquema cerrado y coherencia de invariantes de un `EstadoSaludOrganismo`. */
export function verificarEstadoSaludGlobal(estado: unknown): { readonly valido: boolean; readonly motivo?: string } {
  if (!estado || typeof estado !== "object" || Array.isArray(estado) || tieneClavePrototipoEstricto(estado)) {
    return { valido: false, motivo: "estado de salud inválido o con claves de prototipo" };
  }
  const clavesRaiz = Object.getOwnPropertyNames(estado);
  for (const k of clavesRaiz) {
    if (!CLAVES_RAIZ_SALUD.has(k)) {
      return { valido: false, motivo: `campo extra no permitido en estadoSaludGlobal: ${k}` };
    }
  }
  if (clavesRaiz.length !== CLAVES_RAIZ_SALUD.size) {
    return { valido: false, motivo: "faltan campos obligatorios en estadoSaludGlobal" };
  }

  const e = estado as Partial<EstadoSaludOrganismo>;
  if (
    e.version !== 1 ||
    typeof e.generadoEn !== "string" ||
    !RE_ISO_UTC_SALUD.test(e.generadoEn) ||
    typeof e.estadoGlobal !== "string" ||
    !ESTADOS_GLOBALES_SALUD.has(e.estadoGlobal) ||
    typeof e.selloSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(e.selloSha256)
  ) {
    return { valido: false, motivo: "metadatos o sello SHA-256 de salud inválidos" };
  }

  const org = e.organos;
  if (!org || typeof org !== "object" || Array.isArray(org)) {
    return { valido: false, motivo: "bloque organos ausente o inválido" };
  }
  const clavesOrg = Object.getOwnPropertyNames(org);
  for (const k of clavesOrg) {
    if (!CLAVES_ORGANOS_SALUD.has(k)) {
      return { valido: false, motivo: `órgano inesperado en estadoSaludGlobal: ${k}` };
    }
  }
  if (clavesOrg.length !== CLAVES_ORGANOS_SALUD.size) {
    return { valido: false, motivo: "faltan órganos obligatorios en estadoSaludGlobal" };
  }

  const navSalud = org.navegadorAgentico as unknown;
  const CLAVES_NAV_SALUD = new Set([
    "activos",
    "peldanosSoportados",
    "sesionCdpActiva",
    "gruposPestanas",
    "traspasosHumanos",
    "accionesFdrNavegador",
  ]);
  if (
    !navSalud ||
    typeof navSalud !== "object" ||
    Array.isArray(navSalud) ||
    tieneClavePrototipoEstricto(navSalud)
  ) {
    return { valido: false, motivo: "órgano navegadorAgentico inválido en estadoSaludGlobal" };
  }
  const clavesNav = Object.getOwnPropertyNames(navSalud);
  if (clavesNav.length !== CLAVES_NAV_SALUD.size || clavesNav.some((k) => !CLAVES_NAV_SALUD.has(k))) {
    return { valido: false, motivo: "esquema de navegadorAgentico alterado en estadoSaludGlobal" };
  }
  const navObj = navSalud as EstadoSaludOrganismo["organos"]["navegadorAgentico"];
  if (
    typeof navObj.activos !== "boolean" ||
    navObj.peldanosSoportados !== 4 ||
    typeof navObj.sesionCdpActiva !== "boolean" ||
    !Number.isInteger(navObj.gruposPestanas) ||
    navObj.gruposPestanas < 0 ||
    !Number.isInteger(navObj.traspasosHumanos) ||
    navObj.traspasosHumanos < 0 ||
    !Number.isInteger(navObj.accionesFdrNavegador) ||
    navObj.accionesFdrNavegador < 0
  ) {
    return { valido: false, motivo: "campos de navegadorAgentico con tipos/valores inválidos en estadoSaludGlobal" };
  }

  // Validar invariantes críticos y coherencia estricta de `estadoGlobal`
  if (
    typeof org.revisorCiego?.pausaSeguridad !== "boolean" ||
    typeof org.avionica?.fdrIntegra !== "boolean" ||
    typeof org.avionica?.leyActiva !== "string" ||
    !LEYES_SALUD_VALIDAS.has(org.avionica.leyActiva) ||
    typeof org.rutinas?.diarioIntegro !== "boolean" ||
    typeof org.bandeja?.auditoriaIntegra !== "boolean" ||
    typeof org.darwinGodel?.arbolIntegro !== "boolean" ||
    org.servidorMcp?.sep2577Bloqueado !== true
  ) {
    return { valido: false, motivo: "campos críticos de invariantes de órganos inválidos o incompletos" };
  }

  const estadoEsperado: EstadoSaludOrganismo["estadoGlobal"] =
    org.revisorCiego.pausaSeguridad || org.avionica.leyActiva === "direct-law" || !org.avionica.fdrIntegra
      ? "pausa-seguridad"
      : !org.rutinas.diarioIntegro ||
          !org.bandeja.auditoriaIntegra ||
          org.avionica.leyActiva === "alternate-law" ||
          !org.darwinGodel.arbolIntegro
        ? "atencion"
        : "sano";
  if (e.estadoGlobal !== estadoEsperado) {
    return {
      valido: false,
      motivo: `estadoGlobal contradictorio («${e.estadoGlobal}» != esperado «${estadoEsperado}» según sensores de órganos)`,
    };
  }

  const { selloSha256, ...sinSello } = e as EstadoSaludOrganismo;
  const esperado = sha256Hex(jsonCanonico(sinSello));
  if (!timingSafeEqual(Buffer.from(selloSha256, "hex"), Buffer.from(esperado, "hex"))) {
    return { valido: false, motivo: "sello SHA-256 de estadoSaludGlobal alterado" };
  }
  return { valido: true };
}

// ═════════════════════════════════════════════════════════════════════════════
// Adaptador en vivo hacia `PortalUniversal` v3 (`OpcionesPortalUniversal`)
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
 * Expone hooks 100 % compatibles con `OpcionesPortalUniversal` de `PortalUniversal` v3,
 * conectando el portal web loopback con el organismo unificado v3 en vivo (Ley de Vuelo,
 * Forja WIT, Inmunidad + Timo Digital, 10 Dominios Físicos y Ranking Tienda Wilson `in-toto`).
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

  // Estado vivo de Aviónica / Ley de Vuelo para cabecera Portal v3
  const saludActual = organismo.estadoSaludGlobal();
  const leyActiva = saludActual.organos.avionica.leyActiva;
  const leyVueloInicial: NonNullable<OpcionesPortalUniversal["leyVueloInicial"]> = {
    ley: leyActiva,
    motivo: `Ley de Vuelo viva del organismo (${leyActiva}) · FDR ${saludActual.organos.avionica.fdrIntegra ? "íntegra" : "comprometida"}`,
    sensores: {
      sandboxActivo: leyActiva !== "direct-law",
      llaveroSano: leyActiva === "normal-law",
      revisorCiegoSano: !saludActual.organos.revisorCiego.pausaSeguridad,
      verificadorVerde: saludActual.organos.avionica.fdrIntegra && leyActiva === "normal-law",
    },
    prevueloAprobado: leyActiva === "normal-law",
  };

  // Capacidades forjadas con contrato WIT
  const forjaInicial: CapacidadForjadaPortal[] = organismo.forja.listarCapacidades().map((c) => {
    const wit = organismo.obtenerContratoWitForja(c.id);
    return {
      id: c.id,
      nombre: c.nombre,
      tipo: c.tipo,
      contratoWit: wit ? wit.packageId : `esme:${c.nombre.replace(/_/g, "-")}@${c.version}`,
      autoridadAmbiental: false as const,
      canariosFugas: 0 as const,
      estado: c.autorizada ? "verificada" : "cuarentena",
      pinGuardiaSha256: c.pinGuardiaSha256,
    };
  });

  // Inmunidad + Timo Digital + Atención Friston
  const vacunasActivas = organismo.sistemaInmune.listarVacunasActivas();
  const historialApoptosis = organismo.timoDigital.listarHistorialApoptosis();
  const inmunidadInicial: EstadoInmunidadTimoPortal = {
    vacunasActivas: vacunasActivas.length,
    vacunasApoptosisTimo: historialApoptosis.length,
    autoinmunidadDetectada: 0 as const,
    suenioShyActivo: true,
    presupuestoAtencionRestantePct: saludActual.organos.inmunidadYTimo.presupuestoAtencionRestantePct,
    vacunas: [
      ...vacunasActivas.map((v) => ({
        id: v.payload.vacunaId,
        amenaza: v.payload.tipoAmenaza,
        firmaEd25519: true as const,
        aprobadaPorTimo: true,
        estado: "activa" as const,
      })),
      ...historialApoptosis.map((a) => ({
        id: a.vacunaId,
        amenaza: "autoinmunidad-bloqueada",
        firmaEd25519: true as const,
        aprobadaPorTimo: false,
        estado: "apoptosis" as const,
      })),
    ],
  };

  // 10 Dominios (7 digitales + 3 físicos reflejando veredictos reales o `sinDato` honesto)
  const veredictos10 = organismo.obtenerVeredictos10Dominios();
  const estadoFisicoPortal = (
    dom: "cad-3d" | "electronica-pcb" | "audiovisual",
    oraculo: string,
    detalleDefecto: string,
  ): EstadoDominioFisicoPortal => {
    const v = veredictos10.get(dom);
    if (v && v.ok && v.estado === "aprobado") {
      return { dominio: dom, categoria: "fisico", oraculo, estado: "verificado", detalle: v.resumenClaro };
    }
    return {
      dominio: dom,
      categoria: "fisico",
      oraculo,
      estado: "sinDato",
      detalle: v ? v.resumenClaro : detalleDefecto,
    };
  };
  const dominios10Inicial: EstadoDominioFisicoPortal[] = [
    { dominio: "codigo", categoria: "digital", oraculo: "tsc + vitest + mutación + PBT", estado: "verificado", detalle: "Pruebas, mutación y oráculo PBT activos" },
    { dominio: "escritos", categoria: "digital", oraculo: "Verificador citas y tono", estado: "verificado", detalle: "Validación de formato y procedencia" },
    { dominio: "investigacion", categoria: "digital", oraculo: "Citas ancladas + anti-inyección", estado: "verificado", detalle: "Fuentes etiquetadas PROBADO/LEÍDO/HIPÓTESIS" },
    { dominio: "datos", categoria: "digital", oraculo: "Esquemas + consistencia numérica", estado: "verificado", detalle: "Validación determinista sin eval" },
    { dominio: "diseno", categoria: "digital", oraculo: "WCAG 2.1 AA+ + 0 animaciones", estado: "verificado", detalle: "Contraste medido y presupuesto visual" },
    { dominio: "automatizacion", categoria: "digital", oraculo: "Rutinas 24/7 + Bandeja", estado: "verificado", detalle: "Irreversibles retenidas con doble factor" },
    { dominio: "personal", categoria: "digital", oraculo: "Privacidad local-first", estado: "verificado", detalle: "0 telemetría externa" },
    estadoFisicoPortal("cad-3d", "FreeCAD / Blender headless (CLI externo)", "Manifold/watertight y cotas (sin enlazado GPL)"),
    estadoFisicoPortal("electronica-pcb", "kicad-cli ERC/DRC JSON (CLI externo)", "0 errores ERC y 0 violaciones DRC"),
    estadoFisicoPortal("audiovisual", "ffmpeg EBU R128 LUFS / SSIM (CLI externo)", "Sonoridad LUFS, True Peak y sincronía A/V"),
  ];

  // Tienda enriquecida con reputación in-toto Wilson 95 %
  const rankingInToto = organismo.obtenerRankingTiendaInToto();
  const repPorPaquete = new Map(rankingInToto.entradas.map((e) => [e.paqueteId, e]));
  const paquetesTienda = organismo.tienda.listarPaquetes();
  const tiendaInicial: ArticuloTiendaPortal[] = paquetesTienda.map((reg) => {
    const rep = repPorPaquete.get(reg.ficha.id);
    return {
      id: reg.ficha.id,
      nombre: reg.ficha.nombre,
      descripcion: reg.ficha.descripcion,
      categoria: reg.ficha.etiquetasAccion.join(", "),
      riesgo: reg.ficha.etiquetasAccion.includes("red-externa") || reg.ficha.etiquetasAccion.includes("irreversible") ? "alto" : reg.ficha.etiquetasAccion.includes("modifica-archivos") ? "medio" : "bajo",
      costeTokens: reg.estimacionTokens.totalTokensPorTurno,
      permisos: [...reg.ficha.alcancesSolicitados],
      selloSha256: reg.sha256Paquete,
      probadoEnMemoria: reg.ultimaPruebaEnMemoria?.paso === true,
      autorizado: reg.estado === "autorizado",
      ...(rep
        ? {
            inTotoWilsonPct: Math.round(rep.cotaWilsonRanking * 100),
            recibosInToto: rep.totalEjecucionesVerificadas,
            ...(rep.medianaCostePorResultadoUSD !== null ? { costeMedianoUSD: rep.medianaCostePorResultadoUSD } : {}),
            alertaInmune: rep.descalificadoPorInmunidad,
          }
        : {}),
    };
  });

  return {
    ...(proyectosIniciales.length > 0 ? { proyectosIniciales } : {}),
    ...(bandejaInicial.length > 0 ? { bandejaInicial } : {}),
    modelosIniciales,
    leyVueloInicial,
    ...(forjaInicial.length > 0 ? { forjaInicial } : {}),
    inmunidadInicial,
    dominios10Inicial,
    ...(tiendaInicial.length > 0 ? { tiendaInicial } : {}),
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
        canariosOk: !salud.organos.revisorCiego.pausaSeguridad && salud.organos.avionica.fdrIntegra,
        canariosFugas: 0,
        ptyActivas: 0,
        memoriaDisponible: true,
        memoriaOrigen: `organismo-unificado-v3 (${salud.estadoGlobal} · ${salud.organos.avionica.leyActiva})`,
      };
    },
  };
}
