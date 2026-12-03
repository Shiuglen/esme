// Ronda 32 (v3.32.0) — Tipos de inteligencia, Rust, R32, R33 y contrato ClienteVivoV3 (acíclico).
import type { CasaIA } from "../IconosCasa";
import type { LeyVueloApi } from "../paleta-estudio";
import type {
  BriefingAlDiaClienteV3,
  EntradaCadenaRecibosClienteV3,
  ResultadoCadenaRecibosClienteV3,
  ResultadoCentinelaNubeV3,
  ResultadoDesaprenderRecuerdoV3,
  ResultadoMigrarMemoriaExternaV3,
  SolicitudCentinelaNubeV3,
  SolicitudDesaprenderRecuerdoV3,
  SolicitudMigrarMemoriaExternaV3,
} from "./tipos-soberania-r33";
import type {
  RespuestaCentroModelosV3,
  RespuestaSeleccionarModeloV3,
  SolicitudSeleccionarModeloV3,
} from "./tipos-modelos-r34";
import type {
  EntradaPurificarVozV3,
  RespuestaEmergerArtefactoV3,
  ResultadoPurificarVozV3,
  SolicitudEmergerArtefactoV3,
} from "./tipos-experiencia-r35";
export type * from "./tipos-experiencia-r35";
export type * from "./tipos-modelos-r34";
export type * from "./tipos-soberania-r33";
import type {
  ModoConexionV3,
  MetricasOrganismoV3,
  EstadoVivoV3,
  ArtefactoVivoV3,
  PasoChatV3,
  RespuestaChatV3,
  EntradaArenaV3,
  RespuestaArenaV3,
  RefNavegadorV3,
  HerramientaWebMcpV3,
  RespuestaNavegarV3,
  RespuestaAccionNavV3,
  SegmentoVideoV3,
  RespuestaVideoV3,
  NivelMemoriaV3,
  NodoMenteV3,
  AristaMenteV3,
  GrafoMenteV3,
  RespuestaForjaV3,
  ArticuloTiendaVivoV3,
  RutinaVivaV3,
  SolicitudNecesitaV3,
  RegistroFdrV3,
  ResultadoVoprV3,
  EstadoAvionicaV3,
  EventoSseV3,
  CajaSomV3,
  RespuestaSomV3,
  RespuestaDiffNavV3,
  ResultadoContextoPoolV3,
  RespuestaPoolNavV3,
  SkillNavegadorV3,
  RespuestaEjecutarSkillV3,
  Vec3Mm,
  ZonaExclusionAabbV3,
  DispositivoMhsV3,
  EstadoDispositivosMhsV3,
  RespuestaSimularMhsV3,
  RespuestaEjecutarMhsV3,
  SparklineCasaV3,
  EstadoNodosV3,
  AmbitoDocumentoV3,
  DocumentoAnalizadoV3,
  RespuestaAnalizarDocumentoV3,
  RolEquipoV3,
  MiembroEquipoV3,
  InvitacionPendienteV3,
  EstadoEquipoV3,
  RespuestaInvitarEquipoV3,
  RespuestaCanjearInvitacionV3,
  EstadoActualizacionV3,
  RespuestaAplicarActualizacionV3,
  RespuestaRollbackActualizacionV3,
  EstadoMisionEnjambreV3,
  AgenteEnjambreV3,
  MensajeEnjambreV3,
  VerificacionCruzadaEnjambreV3,
  MisionEnjambreV3,
  RespuestaMisionEnjambreV3,
  ItemAbsorbidoNavV3,
  RespuestaAbsorberNavV3,
  RespuestaExportarArtefactoV3,
  RespuestaAbsorberVideoV3,
  VeredictoFoldingV3,
  RespuestaAuditarFoldingV3,
  PistaEjecucionSuperacionV3,
  OraculoEjecucionSuperacionV3,
  ArtefactoA2uiSuperacionV3,
  RespuestaSuperacionV3,
  BrechaAutocriticaV3,
  RespuestaAutodiagnosticoFronteraV3,
  ResultadoOraculoWasmV3,
  DatosConstelacionEspacioV3,
  EstadoTiendaVivaClienteV3,
  IntencionCatalogoUniversalV3,
  PiezaCatalogoUniversalV3,
  PropuestaFabricarCatalogoV3,
  RespuestaExplorarCatalogoV3,
  InvitacionHashV3,
  ResultadoLecturaArchivoV3,
  OpcionesClienteVivo,
  ResultadoHttpV3,
  ContextoClienteInternoV3,
} from "./tipos-base";

export interface ClienteVivoV3 {
  readonly obtenerModo: () => ModoConexionV3;
  readonly tieneToken: () => boolean;
  readonly establecerTokenMemoria: (token: string | null) => void;
  readonly obtenerEstado: () => Promise<EstadoVivoV3>;
  readonly conectarStream: (onEvento: (ev: EventoSseV3) => void) => () => void;
  readonly enviarChat: (req: {
    readonly mensaje: string;
    readonly proyectoId?: string;
    readonly casaPreferida?: CasaIA;
    readonly modo?: string;
    readonly usarMotorReal?: boolean;
    readonly documentoId?: string;
  }) => Promise<RespuestaChatV3>;
  readonly lanzarArena: (req: {
    readonly mensaje: string;
    readonly casas: readonly [CasaIA, CasaIA];
  }) => Promise<RespuestaArenaV3>;
  readonly votarArena: (req: {
    readonly dueloId: string;
    readonly ganadora: CasaIA;
  }) => Promise<{ readonly ok: boolean; readonly ranking: Readonly<Record<string, number>> }>;
  readonly instalarArtefacto: (req: {
    readonly id: string;
    readonly titulo: string;
    readonly html?: string;
    readonly codigo?: string;
    readonly dominio: string;
  }) => Promise<{ readonly ok: boolean; readonly appInstalada: { readonly id: string; readonly titulo: string } }>;
  readonly navegar: (req: {
    readonly url: string;
    readonly peldanoPreferido?: 0 | 1 | 2 | 3;
  }) => Promise<RespuestaNavegarV3>;
  readonly ejecutarAccionNavegador: (req: {
    readonly ref: string;
    readonly accion: "click" | "escribir";
    readonly texto?: string;
    readonly mandatoId?: string;
  }) => Promise<RespuestaAccionNavV3>;
  readonly absorberVideo: (req: { readonly url: string }) => Promise<RespuestaVideoV3>;
  readonly obtenerGrafoMente: () => Promise<GrafoMenteV3>;
  readonly recordar: (req: {
    readonly texto: string;
    readonly nivel: NivelMemoriaV3;
    readonly dominio?: string;
  }) => Promise<{ readonly ok: boolean; readonly nodo: NodoMenteV3 }>;
  readonly ejecutarSuenio: () => Promise<{ readonly ok: boolean; readonly informe: string }>;
  readonly forjarCapacidad: (req: {
    readonly nombre: string;
    readonly descripcion: string;
    readonly capacidades: readonly string[];
  }) => Promise<RespuestaForjaV3>;
  readonly listarTienda: () => Promise<{ readonly ok: boolean; readonly articulos: readonly ArticuloTiendaVivoV3[] }>;
  readonly instalarTienda: (id: string) => Promise<{ readonly ok: boolean; readonly id: string; readonly error?: string }>;
  readonly autorizarTienda: (id: string) => Promise<{ readonly ok: boolean; readonly id: string; readonly error?: string }>;
  readonly listarRutinas: () => Promise<{ readonly ok: boolean; readonly rutinas: readonly RutinaVivaV3[] }>;
  readonly ejecutarRutina: (id: string) => Promise<{ readonly ok: boolean; readonly resumen: string; readonly error?: string }>;
  readonly listarNecesita: () => Promise<{ readonly ok: boolean; readonly solicitudes: readonly SolicitudNecesitaV3[] }>;
  readonly resolverNecesita: (
    id: string,
    decision: "permitir" | "rechazar",
  ) => Promise<{ readonly ok: boolean; readonly estado: "permitida" | "rechazada"; readonly error?: string }>;
  readonly obtenerAvionica: () => Promise<EstadoAvionicaV3>;
  readonly ejecutarVopr: (semillas: number) => Promise<ResultadoVoprV3>;
  // Ronda 13 — Navegador IA SOTA
  readonly navegarSom: (req: { readonly url?: string; readonly modoTurbo?: boolean }) => Promise<RespuestaSomV3>;
  readonly obtenerDiffNavegador: (req: { readonly url?: string }) => Promise<RespuestaDiffNavV3>;
  readonly ejecutarPoolNavegador: (req: {
    readonly urls: readonly string[];
    readonly modoTurbo?: boolean;
  }) => Promise<RespuestaPoolNavV3>;
  readonly listarSkillsNavegador: () => Promise<{ readonly ok: boolean; readonly skills: readonly SkillNavegadorV3[]; readonly error?: string }>;
  readonly compilarSkillNavegador: (req: {
    readonly nombre: string;
    readonly dominio: string;
    readonly pasos: readonly string[];
  }) => Promise<{ readonly ok: boolean; readonly skill?: SkillNavegadorV3; readonly error?: string }>;
  readonly ejecutarSkillNavegador: (req: {
    readonly skillId: string;
    readonly simularCambioLayout?: boolean;
  }) => Promise<RespuestaEjecutarSkillV3>;
  // Ronda 13 — ESME MHS+ (Hardware Seguro)
  readonly obtenerDispositivosMhs: () => Promise<EstadoDispositivosMhsV3>;
  readonly simularMhs: (req: {
    readonly dispositivoId: string;
    readonly comando: string;
    readonly parametros: Readonly<Record<string, unknown>>;
  }) => Promise<RespuestaSimularMhsV3>;
  readonly ejecutarMhs: (req: {
    readonly dispositivoId: string;
    readonly simulacionId: string;
    readonly mandatoId?: string;
  }) => Promise<RespuestaEjecutarMhsV3>;
  readonly activarEstopMhs: (req: {
    readonly motivo: string;
  }) => Promise<{ readonly ok: boolean; readonly estopActivo: boolean; readonly motivo: string; readonly error?: string }>;
  readonly rearmarMhs: (req: {
    readonly confirmacionHumana1: string;
    readonly confirmacionHumana2: string;
    readonly operador: string;
  }) => Promise<{ readonly ok: boolean; readonly estopActivo: boolean; readonly error?: string }>;
  // Ronda 13 — Topología Nodos y Sparklines
  readonly obtenerNodos: () => Promise<EstadoNodosV3>;
  // Ronda 14 — Documentos Reales + Equipo Empresa (Ed25519) + Actualizaciones 1-Clic
  readonly listarDocumentos: () => Promise<{ readonly ok: boolean; readonly documentos: readonly DocumentoAnalizadoV3[]; readonly error?: string }>;
  readonly analizarDocumento: (req: {
    readonly nombre: string;
    readonly contenidoTexto?: string;
    readonly contenidoBase64?: string;
    readonly ambito?: AmbitoDocumentoV3;
  }) => Promise<RespuestaAnalizarDocumentoV3>;
  readonly obtenerEquipo: () => Promise<EstadoEquipoV3>;
  readonly invitarMiembro: (req: {
    readonly nombreSugerido: string;
    readonly rol: "miembro" | "invitado";
    readonly ttlHoras?: number;
  }) => Promise<RespuestaInvitarEquipoV3>;
  readonly canjearInvitacion: (req: {
    readonly invitacionId: string;
    readonly firmaEd25519: string;
    readonly nombre: string;
  }) => Promise<RespuestaCanjearInvitacionV3>;
  readonly obtenerEstadoActualizacion: () => Promise<EstadoActualizacionV3>;
  readonly comprobarActualizacion: () => Promise<EstadoActualizacionV3>;
  readonly aplicarActualizacion: () => Promise<RespuestaAplicarActualizacionV3>;
  readonly revertirActualizacion: () => Promise<RespuestaRollbackActualizacionV3>;
  // Ronda 15 — Enjambre Nativo Multi-Casa + Absorbedor Web Paginado + Exportador HTML SHA-256
  readonly listarMisionesEnjambre: () => Promise<{
    readonly ok: boolean;
    readonly misiones: readonly MisionEnjambreV3[];
    readonly error?: string;
  }>;
  readonly lanzarMisionEnjambre: (req: {
    readonly objetivo: string;
    readonly numAgentes?: 2 | 3 | 4;
    readonly usarMotoresReales?: boolean;
  }) => Promise<RespuestaMisionEnjambreV3>;
  readonly cancelarMisionEnjambre: (req: { readonly misionId: string }) => Promise<RespuestaMisionEnjambreV3>;
  readonly absorberPaginaNavegador: (req: {
    readonly url: string;
    readonly maxPaginas?: number;
    readonly guardarEnMente?: boolean;
  }) => Promise<RespuestaAbsorberNavV3>;
  readonly exportarArtefactoSeguro: (req: {
    readonly titulo: string;
    readonly html: string;
    readonly formato?: "html-aislado";
  }) => Promise<RespuestaExportarArtefactoV3>;
  // Ronda 17 — Radar YouTube Innertube + Auditor Empírico de Folding y Skills
  readonly absorberVideoYoutube: (req: {
    readonly urlOId: string;
    readonly idiomaPreferido?: string;
    readonly guardarEnMente?: boolean;
  }) => Promise<RespuestaAbsorberVideoV3>;
  readonly auditarFolding: (req: {
    readonly subagentes: readonly {
      readonly id: string;
      readonly rol: string;
      readonly esVerificadorIndependiente?: boolean;
      readonly ambitoArchivos: readonly string[];
      readonly dependeDe?: readonly string[];
      readonly cantidadHerramientas: number;
      readonly tokensPromedioPorLlamada: number;
      readonly requiereContextoPrincipal?: boolean;
    }[];
    readonly skills: readonly {
      readonly id: string;
      readonly tokensDescripcion: number;
      readonly usosUltimos30Dias: number;
      readonly solapaCon?: string;
    }[];
  }) => Promise<RespuestaAuditarFoldingV3>;
  // Ronda 18 — Tienda Oficial Ed25519 (90 activos) + Pulso Real del Espacio + Checkpoints SHA-256
  readonly obtenerRegistroTiendaOficial: () => Promise<Record<string, unknown>>;
  readonly obtenerSaludEspacio: () => Promise<Record<string, unknown>>;
  readonly listarCheckpoints: () => Promise<Record<string, unknown>>;
  readonly crearCheckpoint: (req: {
    readonly etiqueta: string;
    readonly snapshot?: Readonly<Record<string, unknown>>;
  }) => Promise<Record<string, unknown>>;
  readonly restaurarCheckpoint: (id: string) => Promise<Record<string, unknown>>;
  // Ronda 19 — Plantillas Estructurales Vivas y Perfiles Sociales
  readonly obtenerPlantillasYPerfiles: () => Promise<Record<string, unknown>>;
  readonly aplicarPlantillaViva: (plantillaId: string) => Promise<Record<string, unknown>>;
  readonly tomarControlPlantillaViva: (req: { readonly plantillaId?: string; readonly nombre?: string }) => Promise<Record<string, unknown>>;
  readonly activarModoSeguroPlantillas: () => Promise<Record<string, unknown>>;
  // Ronda 20 — Superación Recursiva Global de 4 fases
  readonly ejecutarSuperacion: (req: {
    readonly mensaje: string;
    readonly usarMotoresReales?: boolean;
    readonly plantillaId?: string;
  }) => Promise<RespuestaSuperacionV3>;
  readonly obtenerHistorialSuperacion: () => Promise<{
    readonly ok: boolean;
    readonly historial: readonly RespuestaSuperacionV3[];
    readonly error?: string;
  }>;
  // Ronda 21 — Catálogo Universal Curado en 3 bandas (`GET /api/v3/tienda/explorar`)
  readonly explorarCatalogoUniversal: (req?: {
    readonly intencion?: string;
    readonly q?: string;
  }) => Promise<RespuestaExplorarCatalogoV3>;
  // Ronda 22 — Autodiagnóstico Honesto de Frontera (`GET /api/v3/organismo/autodiagnostico`)
  readonly obtenerAutodiagnosticoFrontera: () => Promise<RespuestaAutodiagnosticoFronteraV3>;
  // Ronda 23 — Oráculo QuickJS-WASM, Constelación y Tienda Privada Viva
  readonly ejecutarOraculoWasm?: (req: {
    readonly archivos?: Readonly<Record<string, string>>;
    readonly entrada?: string;
    readonly codigo?: string;
    readonly pruebas?: readonly { readonly nombre: string; readonly codigo: string }[];
  }) => Promise<ResultadoOraculoWasmV3>;
  readonly obtenerConstelacionEspacio?: () => Promise<DatosConstelacionEspacioV3>;
  readonly obtenerEstadoTiendaViva?: () => Promise<EstadoTiendaVivaClienteV3>;
  readonly publicarEnTiendaViva?: (req: {
    readonly nombre: string;
    readonly tipo: "app" | "plantilla" | "skill";
    readonly intencion?: string;
    readonly descripcion: string;
    readonly permisos?: readonly string[];
    readonly configuracion?: string;
    readonly alcance?: "privada_empresa" | "publica";
  }) => Promise<{ readonly ok: boolean; readonly error?: string; readonly hallazgosSeguridad?: readonly string[]; readonly estado?: EstadoTiendaVivaClienteV3 }>;
  readonly sincronizarTiendaViva?: () => Promise<EstadoTiendaVivaClienteV3>;
  readonly cambiarVisibilidadTiendaViva?: (
    visibilidad: "privada_empresa" | "publica",
  ) => Promise<EstadoTiendaVivaClienteV3>;
  // Ronda 24 — Sandbox Políglota (QuickJS-WASM + Python 3 confinado + SQLite :memory:)
  readonly obtenerCapacidadesOraculo?: () => Promise<CapacidadesOraculoPoliglotaClienteV3>;
  readonly ejecutarOraculoPoliglota?: (req: {
    readonly lenguaje: "javascript" | "python" | "sql";
    readonly codigo?: string;
    readonly archivos?: Readonly<Record<string, string>>;
    readonly entrada?: string;
    readonly pruebas?: readonly { readonly nombre: string; readonly codigo: string }[];
    readonly timeoutMs?: number;
  }) => Promise<ResultadoOraculoPoliglotaClienteV3>;
  // Ronda 25 — Motor de Razonamiento Profundo Verificable (`POST /api/v3/inteligencia/razonar`)
  readonly razonarProfundo?: (req: {
    readonly pregunta: string;
    readonly ejecutarCodigo?: boolean;
    readonly buscarWeb?: boolean;
    readonly usarMotoresReales?: boolean;
  }) => Promise<RespuestaRazonamientoProfundoClienteV3>;
  // Ronda 26 — Streaming SSE AG-UI + Bucle Autorreparable + Autoevolución ACE + Descubrimiento de Motores
  readonly razonarProfundoStream?: (
    req: {
      readonly pregunta: string;
      readonly ejecutarCodigo?: boolean;
      readonly buscarWeb?: boolean;
      readonly usarMotoresReales?: boolean;
    },
    onEvento: (ev: EventoStreamInteligenciaClienteV3) => void,
  ) => Promise<RespuestaRazonamientoProfundoClienteV3>;
  readonly ejecutarAutoevolucion?: () => Promise<ResultadoAutoevolucionClienteV3>;
  readonly obtenerPlaybookAce?: () => Promise<ResumenPlaybookAceClienteV3>;
  readonly obtenerMotoresReales?: () => Promise<ResumenMotoresUniversalesClienteV3>;
  // Ronda 27 — Memoria Cognitiva SQLite 4 Niveles + Escalera Best-of-N + Co-STORM + Artefactos Vivos
  readonly obtenerMemoriaCognitiva?: () => Promise<ResumenMemoriaCognitivaClienteV3>;
  readonly ejecutarEscalera?: (req: {
    readonly pregunta: string;
    readonly forzarBestOfN?: boolean;
  }) => Promise<ResultadoEscaleraClienteV3>;
  readonly investigarStorm?: (req: {
    readonly tema: string;
    readonly buscarWeb?: boolean;
  }) => Promise<ResultadoInvestigacionStormClienteV3>;
  readonly compilarArtefactoInteractivo?: (req: {
    readonly tipo:
      | "simulador-financiero"
      | "matriz-investigacion"
      | "tablero-comparativo"
      | "explorador-evolucion-mcts"
      | "explorador-swe-diff";
    readonly titulo: string;
    readonly datos: Readonly<Record<string, unknown>>;
  }) => Promise<ArtefactoInteractivoClienteV3>;
  // Ronda 28 — Núcleo Nativo Rust + AlphaEvolve MCTS + Grafo Cognitivo 60fps + Artefactos Per-Nonce
  readonly obtenerEstadoRust?: () => Promise<EstadoNucleoRustClienteV3>;
  readonly ejecutarEvolucionMcts?: (req: {
    readonly pregunta: string;
    readonly dominio?: "finanzas" | "codigo" | "sql" | "algoritmo" | "general";
    readonly generaciones?: number;
  }) => Promise<ResultadoEvolucionMctsClienteV3>;
  readonly obtenerGrafoCognitivoRust?: (
    consulta?: string,
  ) => Promise<ResultadoGrafoCognitivoRustClienteV3>;
  // Ronda 29 — Rust Daemon + Agente SWE Multiarchivo + Automejora Recursiva + Torneo Nube (0 GPU local)
  readonly ejecutarSweAutonomo?: (req: {
    readonly tarea: string;
    readonly lenguaje?: "python" | "javascript";
    readonly archivos?: readonly { readonly ruta: string; readonly contenido: string }[];
  }) => Promise<ResultadoSweAutonomoClienteV3>;
  readonly ejecutarAutomejoraEsme?: () => Promise<ReporteAutomejoraEsmeClienteV3>;
  readonly ejecutarTorneoNube?: (req: {
    readonly pregunta: string;
  }) => Promise<ResultadoTorneoNubeClienteV3>;
  // Ronda 30 — Material System v4 + APCA Perceptual Rust + Router Streaming Nube (0 GPU local)
  readonly obtenerEstadoNube?: () => Promise<EstadoNubeProveedoresClienteV3>;
  readonly auditarContrasteRust?: (req: {
    readonly pares: readonly {
      readonly id: string;
      readonly frente: string;
      readonly fondo: string;
      readonly esGrande?: boolean;
    }[];
  }) => Promise<ResultadoContrasteUiRustClienteV3>;
  // Ronda 31 — DAG Paralelo Rust + Compresor Semántico AST + Búsqueda Federada Sub-ms
  readonly ejecutarDagParalelo?: (req: {
    readonly tareas?: readonly {
      readonly id: string;
      readonly nombre: string;
      readonly motor: string;
      readonly dependencias?: readonly string[];
      readonly archivosEscritura?: readonly string[];
      readonly duracionEstimadaMs?: number;
      readonly entrada?: Readonly<Record<string, unknown>>;
    }[];
    readonly simularColision?: boolean;
    readonly permitirAutoSerializarConflictos?: boolean;
  }) => Promise<ResultadoEjecucionDagClienteV3>;
  readonly comprimirContextoAst?: (req: {
    readonly consulta: string;
    readonly presupuestoTokens: number;
    readonly archivos: readonly { readonly ruta: string; readonly contenido: string }[];
  }) => Promise<ResultadoCompresionAstClienteV3>;
  readonly buscarFederadoRust?: (consulta: string) => Promise<RespuestaBusquedaFederadaClienteV3>;
  // Ronda 32 — Dial «Esfuerzo Total» Pareto Rust #12, Catálogo models.dev/BYOK, A2A v1.0 y MCP 2025-06-18
  readonly evaluarEsfuerzoPareto?: (req: {
    readonly nivelEsfuerzo: NivelEsfuerzoTotalV3;
    readonly tokensEntrada?: number;
    readonly complejidad?: number;
    readonly presupuestoMaxUsd?: number;
    readonly requiereHerramientas?: boolean;
    readonly requiereRazonamiento?: boolean;
    readonly requiereCodigo?: boolean;
    readonly soloNube?: boolean;
  }) => Promise<PlanEsfuerzoParetoClienteV3>;
  readonly obtenerCatalogoModelosNube?: () => Promise<CatalogoModelosNubeClienteV3>;
  readonly registrarModeloByokNube?: (req: {
    readonly id: string;
    readonly nombre: string;
    readonly proveedor: string;
    readonly endpointBase: string;
    readonly apiKey?: string;
    readonly costoEntradaPor1M?: number;
    readonly costoSalidaPor1M?: number;
    readonly costoPensamientoPor1M?: number;
    readonly contextoMax?: number;
    readonly salidaMax?: number;
    readonly calidadBase?: number;
    readonly latenciaBaseMs?: number;
    readonly soportaRazonamiento?: boolean;
    readonly soportaHerramientas?: boolean;
    readonly soportaCodigo?: boolean;
  }) => Promise<{
    readonly ok: boolean;
    readonly sinGpuLocal: true;
    readonly modelo?: PerfilModeloCatalogoNubeV3;
    readonly catalogo?: CatalogoModelosNubeClienteV3;
    readonly error?: string;
  }>;
  readonly obtenerAgentCardA2a?: () => Promise<AgentCardA2aClienteV3>;
  readonly invocarMcpEsme?: (req: {
    readonly method: string;
    readonly params?: Readonly<Record<string, unknown>>;
    readonly id?: string | number;
  }) => Promise<ResultadoMcpJsonRpcClienteV3>;
  // Ronda 33 — Soberanía: Al Día (0 tokens), Migración Día-1, Desaprendizaje, Centinela Nube y Cadena SHA-256 (#13)
  readonly obtenerBriefingAlDia?: () => Promise<BriefingAlDiaClienteV3>;
  readonly migrarMemoriaExterna?: (
    req: SolicitudMigrarMemoriaExternaV3,
  ) => Promise<ResultadoMigrarMemoriaExternaV3>;
  readonly desaprenderRecuerdo?: (
    req: SolicitudDesaprenderRecuerdoV3,
  ) => Promise<ResultadoDesaprenderRecuerdoV3>;
  readonly evaluarCentinelaNube?: (
    req: SolicitudCentinelaNubeV3,
  ) => Promise<ResultadoCentinelaNubeV3>;
  readonly verificarCadenaRecibos?: (
    req?: EntradaCadenaRecibosClienteV3,
  ) => Promise<ResultadoCadenaRecibosClienteV3>;
  // Ronda 34 — Centro de Modelos, Esfuerzo por Modelo y Suscripciones
  readonly obtenerCentroModelos?: () => Promise<RespuestaCentroModelosV3>;
  readonly seleccionarModeloYEsfuerzo?: (
    req: SolicitudSeleccionarModeloV3,
  ) => Promise<RespuestaSeleccionarModeloV3>;
  // Ronda 35 — Voz Natural Inteligente y Artefactos Emergentes
  readonly purificarIntencionVoz?: (
    req: EntradaPurificarVozV3,
  ) => Promise<ResultadoPurificarVozV3>;
  readonly emergerArtefacto?: (
    req: SolicitudEmergerArtefactoV3,
  ) => Promise<RespuestaEmergerArtefactoV3>;
}

export interface ResultadoEjecucionDagClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly motorPlanificacion: "rust-nativo" | "ts-respaldo";
  readonly latenciaPlanRustUs: number;
  readonly sinGpuLocal: true;
  readonly oleadas: readonly (readonly string[])[];
  readonly rutaCritica: readonly string[];
  readonly duracionCriticaEstimadaMs: number;
  readonly duracionSecuencialEstimadaMs: number;
  readonly duracionRealMs: number;
  readonly factorAceleracionTeorico: number;
  readonly factorAceleracionReal: number;
  readonly conflictosEscritura: readonly {
    readonly oleada: number;
    readonly tareaA: string;
    readonly tareaB: string;
    readonly rutaConflicto: string;
  }[];
  readonly nodos: readonly {
    readonly id: string;
    readonly nombre: string;
    readonly motor: string;
    readonly oleada: number;
    readonly inicioTempranoMs: number;
    readonly finTempranoMs: number;
    readonly holguraMs: number;
    readonly enRutaCritica: boolean;
    readonly duracionRealMs?: number;
    readonly ok?: boolean;
    readonly resumen?: string;
  }[];
  readonly reciboSha256: string;
  readonly error?: string;
}

export interface ResultadoCompresionAstClienteV3 {
  readonly ok: boolean;
  readonly version?: string;
  readonly motorCompresion?: "rust-nativo" | "ts-respaldo";
  readonly latenciaUs: number;
  readonly tokensAntes: number;
  readonly tokensDespues: number;
  readonly ahorroTokensPct: number;
  readonly simbolosTotalesPreservados: number;
  readonly contextoComprimido: string;
  readonly sha256: string;
  readonly error?: string;
}

export interface RespuestaBusquedaFederadaClienteV3 {
  readonly ok: boolean;
  readonly consulta: string;
  readonly motorBusqueda: "rust-nativo" | "ts-respaldo";
  readonly latenciaRustUs: number;
  readonly totalCandidatos: number;
  readonly resultados: readonly {
    readonly id: string;
    readonly categoria:
      | "regla-ace"
      | "episodio"
      | "hecho"
      | "hecho-semantico"
      | "archivo"
      | "archivo-proyecto"
      | "accion"
      | "accion-rapida";
    readonly titulo: string;
    readonly subtitulo: string;
    readonly ruta?: string;
    readonly puntajeRrf: number;
    readonly accionSugerida?: string;
  }[];
  readonly sha256?: string;
  readonly error?: string;
}

export interface EstadoNubeProveedoresClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly sinGpuLocal: true;
  readonly politicaHardware?: "cero-gpu-local";
  readonly totalListos: number;
  readonly recomendacion?: string;
  readonly proveedores: readonly {
    readonly proveedor: string;
    readonly nombre: string;
    readonly hostOficial: string;
    readonly variableEnv: string;
    readonly listo: boolean;
    readonly modeloDefecto: string;
  }[];
  readonly error?: string;
}

export interface ResultadoContrasteParRustClienteV3 {
  readonly id: string;
  readonly frente: string;
  readonly fondo: string;
  readonly esGrande: boolean;
  readonly luminanciaFrente: number;
  readonly luminanciaFondo: number;
  readonly ratioWcag: number;
  readonly apcaLc: number;
  readonly apcaLcConSigno: number;
  readonly polaridad: string;
  readonly aprobadoAa: boolean;
  readonly aprobadoAaa: boolean;
  readonly aprobadoApca: boolean;
  readonly sugerenciaFrente: string | null;
}

export interface ResultadoContrasteUiRustClienteV3 {
  readonly ok: boolean;
  readonly version?: string;
  readonly motorContraste?: "rust-nativo" | "ts-respaldo";
  readonly resultados: readonly ResultadoContrasteParRustClienteV3[];
  readonly totalPares: number;
  readonly aprobadosAa: number;
  readonly aprobadosAaa: number;
  readonly aprobadosApca: number;
  readonly tasaAprobacionPct: number;
  readonly sha256: string;
  readonly latenciaUs: number;
  readonly error?: string;
}

export interface EstadoNucleoRustClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly disponible: boolean;
  readonly motorActivo: "rust-nativo" | "ts-respaldo";
  readonly modoConexion?: "daemon-persistente" | "one-shot" | "ts-respaldo";
  readonly latenciaRustUs: number;
  readonly capacidades: readonly string[];
  readonly sha256Prueba: string;
  readonly sha256Valido: boolean;
}

export interface ResultadoSweAutonomoClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly tarea: string;
  readonly lenguaje: string;
  readonly motorRust: "rust-nativo" | "ts-respaldo";
  readonly modoConexionRust?: "daemon-persistente" | "one-shot" | "ts-respaldo";
  readonly latenciaRustUs: number;
  readonly duracionTotalMs: number;
  readonly sinGpuLocal: boolean;
  readonly copiaEfimeraAislada: boolean;
  readonly pruebasAntes: { readonly pasadas: number; readonly totales: number; readonly resumen: string };
  readonly pruebasDespues: { readonly pasadas: number; readonly totales: number; readonly resumen: string };
  readonly grafoImpacto: {
    readonly archivosAnalizados: number;
    readonly aristasDependencia: number;
    readonly ciclosDetectados: number;
    readonly archivosImpactados: readonly string[];
  };
  readonly parches: readonly {
    readonly ruta: string;
    readonly lineasAgregadas: number;
    readonly lineasEliminadas: number;
    readonly sha256Antes: string;
    readonly sha256Despues: string;
    readonly diffUnificado: string;
  }[];
  readonly totalAgregadas: number;
  readonly totalEliminadas: number;
  readonly auditoriaSeguridad: { readonly seguro: boolean; readonly hallazgosCount: number };
  readonly reglaAceCurada?: string | null;
  readonly manifiestoSha256: string;
  readonly artefactoInteractivo?: ArtefactoInteractivoClienteV3 | null;
  readonly error?: string;
}

export interface ReporteAutomejoraEsmeClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly motorRust: "rust-nativo" | "ts-respaldo";
  readonly latenciaRustUs: number;
  readonly archivosAuditados: number;
  readonly ciclosDetectados: number;
  readonly hotspotsCodigo: readonly {
    readonly ruta: string;
    readonly puntajeRiesgo: number;
    readonly motivo: string;
  }[];
  readonly reglasAntes: number;
  readonly reglasDespues: number;
  readonly reglasSintetizadas: readonly string[];
  readonly propuestasPrioritarias: readonly {
    readonly titulo: string;
    readonly impacto: string;
    readonly rutaObjetivo: string;
  }[];
  readonly mejoraAproxPct: number;
  readonly soloLecturaRepo: boolean;
  readonly selloSha256: string;
  readonly error?: string;
}

export interface ResultadoTorneoNubeClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly sinGpuLocal: boolean;
  readonly ganadorId: string;
  readonly consensoPct: number;
  readonly motorElo: "rust-nativo" | "ts-respaldo";
  readonly latenciaRustUs: number;
  readonly ranking: readonly {
    readonly id: string;
    readonly casa: string;
    readonly elo: number;
    readonly wilsonInferior: number;
    readonly puntajePareto: number;
    readonly enFronteraPareto: boolean;
    readonly descalificado: boolean;
  }[];
  readonly sha256: string;
  readonly error?: string;
}

export interface ResultadoEvolucionMctsClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly pregunta: string;
  readonly dominio: string;
  readonly motorSeleccion: "rust-nativo" | "ts-respaldo";
  readonly latenciaRustUs: number;
  readonly duracionTotalMs: number;
  readonly generacionesEjecutadas: number;
  readonly historialGeneraciones: readonly {
    readonly generacion: number;
    readonly mejorFitness: number;
    readonly fitnessPromedio: number;
    readonly candidatosEvaluados: number;
    readonly ganadorId: string;
  }[];
  readonly candidatos: readonly {
    readonly id: string;
    readonly padreId: string;
    readonly generacion: number;
    readonly estrategia: string;
    readonly lenguaje: string;
    readonly pruebasPasadas: number;
    readonly pruebasTotales: number;
    readonly puntuacionFitness: number;
    readonly ucb1: number;
    readonly enFronteraPareto: boolean;
    readonly dominado: boolean;
    readonly latenciaSandboxMs: number;
    readonly mutacionAplicada?: string;
    readonly errorDetectado?: string;
  }[];
  readonly ganador: {
    readonly id: string;
    readonly generacion: number;
    readonly estrategia: string;
    readonly lenguaje: string;
    readonly puntuacionFitness: number;
    readonly pruebasPasadas: number;
    readonly pruebasTotales: number;
    readonly codigoVerificado: string;
    readonly salidaVerificada: string;
  };
  readonly auditoriaRust: {
    readonly seguro: boolean;
    readonly hallazgosCount: number;
    readonly entropiaMaxima: number;
  };
  readonly mejoraNetoPts: number;
  readonly costeUsd: number;
  readonly reglaAceCurada?: string | null;
  readonly reciboSha256: string;
  readonly artefactoInteractivo?: ArtefactoInteractivoClienteV3 | null;
  readonly error?: string;
}

export interface ResultadoGrafoCognitivoRustClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly motorFisica: "rust-nativo" | "ts-respaldo";
  readonly latenciaRustUs: number;
  readonly consulta: string;
  readonly nodos: readonly {
    readonly id: string;
    readonly tipo:
      | "regla-ace"
      | "episodio"
      | "hecho-semantico"
      | "hecho-sustituido"
      | "memoria-viva";
    readonly titulo: string;
    readonly detalle: string;
    readonly dominio: string;
    readonly x: number;
    readonly y: number;
    readonly peso: number;
    readonly confianzaWilson: number;
    readonly puntajeRrf?: number;
    readonly activo: boolean;
  }[];
  readonly aristas: readonly {
    readonly origen: string;
    readonly destino: string;
    readonly tipo: "causa" | "contradice" | "refuerza" | "dominio";
    readonly peso: number;
  }[];
  readonly estadisticas: {
    readonly totalNodos: number;
    readonly totalAristas: number;
    readonly reglasAce: number;
    readonly episodios: number;
    readonly hechosActivos: number;
    readonly contradiccionesResueltas: number;
  };
  readonly selloSha256: string;
}

export interface ArtefactoInteractivoClienteV3 {
  readonly id: string;
  readonly tipo:
    | "simulador-financiero"
    | "matriz-investigacion"
    | "tablero-comparativo"
    | "explorador-evolucion-mcts"
    | "explorador-swe-diff";
  readonly titulo: string;
  readonly descripcion: string;
  readonly html: string;
  readonly vistaUrl?: string;
  readonly veredictoDominio: string;
  readonly sha256: string;
  readonly cspEstricta: boolean;
}

export interface ResumenMemoriaCognitivaClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly motorPersistencia: "sqlite-wal" | "json-atomico" | "memoria";
  readonly rutaPersistida: string | null;
  readonly totales: {
    readonly reglasProcedimentales: number;
    readonly curadasAutomaticamente: number;
    readonly episodiosRegistrados: number;
    readonly tasaExitoEpisodicaPct: number;
    readonly hechosActivos: number;
    readonly contradiccionesResueltas: number;
  };
  readonly episodiosRecientes: readonly {
    readonly id: string;
    readonly pregunta: string;
    readonly dominio: string;
    readonly exito: boolean;
    readonly autorreparado: boolean;
    readonly duracionMs: number;
    readonly ahorroPct: number;
  }[];
  readonly hechosActivos: readonly {
    readonly id: string;
    readonly entidad: string;
    readonly atributo: string;
    readonly valor: string;
    readonly confianza: number;
  }[];
}

export interface RegistroPeldanoClienteV3 {
  readonly peldano: 0 | 1 | 2 | 3;
  readonly nombre: string;
  readonly motor: string;
  readonly estado: "aprobado" | "escalado" | "omitido" | "fallido";
  readonly motivo: string;
  readonly verificadoPorSandbox: boolean;
  readonly pruebasPasadas: number;
  readonly pruebasCorridas: number;
  readonly costeUsd: number;
  readonly duracionMs: number;
}

export interface CandidatoBestOfNClienteV3 {
  readonly id: string;
  readonly etiqueta: string;
  readonly casa: string;
  readonly estrategia: string;
  readonly codigo?: string;
  readonly respuestaResumen: string;
  readonly pruebasPasadas: number;
  readonly pruebasCorridas: number;
  readonly puntajeVerificado: number;
  readonly ganador: boolean;
  readonly duracionMs: number;
}

export interface ResultadoEscaleraClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly pregunta: string;
  readonly peldanoGanador: 0 | 1 | 2 | 3;
  readonly nombrePeldanoGanador: string;
  readonly respuestaMarkdown: string;
  readonly codigoGanador?: string;
  readonly lenguajeGanador?: "python" | "javascript" | "sql";
  readonly trazaEscalera: readonly RegistroPeldanoClienteV3[];
  readonly candidatosBestOfN: readonly CandidatoBestOfNClienteV3[];
  readonly economia: {
    readonly costeRealUsd: number;
    readonly costeBaseFronteraUsd: number;
    readonly ahorroPct: number;
    readonly peldanosAhorrados: number;
  };
  readonly duracionTotalMs: number;
  readonly reciboSha256: string;
  readonly error?: string;
}

export interface PerspectivaStormClienteV3 {
  readonly id: string;
  readonly rol: string;
  readonly enfoque: "tecnica" | "economica" | "riesgos" | "usuario";
  readonly preguntasClave: readonly string[];
  readonly hallazgos: readonly string[];
  readonly citasIndices: readonly number[];
}

export interface ContradiccionStormClienteV3 {
  readonly id: string;
  readonly tema: string;
  readonly posturaA: string;
  readonly fuenteA: string;
  readonly posturaB: string;
  readonly fuenteB: string;
  readonly severidad: "alta" | "media";
  readonly criterioResolucion: string;
}

export interface ResultadoInvestigacionStormClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly investigacionId: string;
  readonly tema: string;
  readonly estadoWeb: "web-vivo" | "sin-red" | "no-solicitada";
  readonly perspectivas: readonly PerspectivaStormClienteV3[];
  readonly contradiccionesDetectadas: readonly ContradiccionStormClienteV3[];
  readonly citasWeb: readonly CitaWebClienteV3[];
  readonly respuestaMarkdown: string;
  readonly artefactoInteractivo: ArtefactoInteractivoClienteV3 | null;
  readonly duracionTotalMs: number;
  readonly reciboSha256: string;
  readonly error?: string;
}

export interface ReglaPlaybookAceClienteV3 {
  readonly id: string;
  readonly dominio: "finanzas" | "codigo" | "sql" | "seguridad" | "investigacion" | "general";
  readonly estrategia: string;
  readonly origen: "semilla-verificada" | "curada-por-autorreparacion" | "curada-por-benchmark";
  readonly exitos: number;
  readonly fallos: number;
  readonly creadaEn: string;
  readonly ultimoUsoEn: string;
}

export interface IntentoAutorreparacionClienteV3 {
  readonly intento: number;
  readonly lenguaje: "python" | "javascript" | "sql";
  readonly ok: boolean;
  readonly error?: string;
  readonly diagnostico?: string;
  readonly parcheAplicado?: string;
  readonly duracionMs: number;
  readonly pruebasPasadas: number;
  readonly pruebasCorridas: number;
}

export interface DatosGraficoGenerativoClienteV3 {
  readonly titulo: string;
  readonly unidad: string;
  readonly barras: readonly { readonly etiqueta: string; readonly valor: number }[];
}

export interface ReciboCostePruebaClienteV3 {
  readonly costeEstimadoUsd: number;
  readonly fichasEntrada: number;
  readonly fichasSalida: number;
  readonly ahorroVsSesionLargaPct: number;
  readonly verificadoPorSandbox: boolean;
  readonly reglasAceAplicadas: number;
  readonly estrategiaEscalera: string;
}

export interface EventoStreamInteligenciaClienteV3 {
  readonly tipo:
    | "fase"
    | "playbook_ace"
    | "sandbox_intento"
    | "autorreparacion"
    | "evidencia_web"
    | "grafico"
    | "recibo"
    | "resultado_final"
    | "error";
  readonly titulo: string;
  readonly detalle: string;
  readonly duracionMs?: number;
  readonly datos?: Record<string, unknown>;
}

export interface ResumenPlaybookAceClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly totalReglas: number;
  readonly curadasAutomaticamente: number;
  readonly tasaExitoGlobalPct: number;
  readonly reglas: readonly ReglaPlaybookAceClienteV3[];
}

export interface ResumenMotoresUniversalesClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly motoresLocales: readonly {
    readonly id: string;
    readonly nombre: string;
    readonly endpoint: string;
    readonly disponible: boolean;
    readonly modelosDetectados?: readonly string[];
    readonly modelos?: readonly string[];
    readonly latenciaMs: number;
  }[];
  readonly clisDetectados: readonly {
    readonly id?: string;
    readonly nombre: string;
    readonly disponible: boolean;
    readonly categoria?: string;
    readonly version?: string | null;
  }[];
  readonly apisConfiguradas: readonly {
    readonly proveedor: string;
    readonly variable: string;
    readonly listo: boolean;
  }[];
  readonly totalListos: number;
  readonly motorRecomendado: string;
  readonly medidoEn: string;
}

export interface TareaBenchmarkClienteV3 {
  readonly id: string;
  readonly nombre: string;
  readonly categoria: string;
  readonly aprobada: boolean;
  readonly duracionMs: number;
  readonly autorreparada?: boolean;
  readonly convergenciaAutorreparacion?: boolean;
  readonly detalle?: string;
  readonly resumen?: string;
}

export interface ResultadoAutoevolucionClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly ejecutadoEn: string;
  readonly duracionTotalMs: number;
  readonly tareasAprobadas: number;
  readonly tareasTotales: number;
  readonly tasaExitoPct: number;
  readonly autorreparacionesExitosas: number;
  readonly deltasAceCurados: number;
  readonly costePromedioUsd: number;
  readonly ahorroPromedioPct: number;
  readonly tareas: readonly TareaBenchmarkClienteV3[];
  readonly playbookResumen: ResumenPlaybookAceClienteV3;
  readonly reciboSha256: string;
  readonly error?: string;
}

export interface PasoPensamientoClienteV3 {
  readonly id: string;
  readonly fase: string;
  readonly titulo: string;
  readonly estado: "completado" | "omitido" | "degradado" | "fallido";
  readonly resumen: string;
  readonly duracionMs: number;
  readonly detalle?: string;
}

export interface CitaWebClienteV3 {
  readonly id: string;
  readonly indice: number;
  readonly titulo: string;
  readonly url: string;
  readonly extracto: string;
  readonly dominio: string;
  readonly fechaIso?: string;
}

export interface RespuestaRazonamientoProfundoClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly razonamientoId: string;
  readonly pregunta: string;
  readonly origenInteligencia: "modelos-reales" | "hibrido-verificado" | "local-verificado";
  readonly declaracionOrigen: string;
  readonly pasosPensamiento: readonly PasoPensamientoClienteV3[];
  readonly respuestaMarkdown: string;
  readonly citasWeb: readonly CitaWebClienteV3[];
  readonly estadoWeb: "web-vivo" | "sin-red" | "no-solicitada";
  readonly advertenciasWeb: readonly string[];
  readonly evidenciaEjecutable: {
    readonly ejecutado: boolean;
    readonly ok: boolean;
    readonly lenguaje: "python" | "javascript" | "sql";
    readonly motor: string;
    readonly capaAislamiento: string;
    readonly codigoGenerado: string;
    readonly stdout: string;
    readonly stderr: string;
    readonly pruebasCorridas: number;
    readonly pruebasPasadas: number;
    readonly duracionMs: number;
    readonly reciboSha256: string;
    readonly error?: string;
  } | null;
  readonly recuerdosUsados: readonly {
    readonly id: string;
    readonly nivel: string;
    readonly dominio: string;
    readonly texto: string;
  }[];
  readonly casasUsadas: readonly {
    readonly casa: string;
    readonly modelo: string;
    readonly rol: string;
    readonly ok: boolean;
    readonly duracionMs: number;
  }[];
  readonly duracionTotalMs: number;
  readonly reciboSha256: string;
  readonly intentosAutorreparacion?: readonly IntentoAutorreparacionClienteV3[];
  readonly convergenciaAutorreparacion?: boolean;
  readonly convergioPorAutorreparacion?: boolean;
  readonly datosGrafico?: DatosGraficoGenerativoClienteV3 | null;
  readonly reciboCostePrueba?: ReciboCostePruebaClienteV3;
  readonly reglasAceUsadas?: readonly ReglaPlaybookAceClienteV3[];
  readonly artefactoInteractivo?: ArtefactoInteractivoClienteV3 | null;
  readonly error?: string;
}

export interface CapacidadesOraculoPoliglotaClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly capacidades: {
    readonly javascript: { readonly disponible: boolean; readonly motor: string; readonly aislamiento: string };
    readonly python: { readonly disponible: boolean; readonly binario: string | null; readonly version: string | null; readonly usaBubblewrap: boolean; readonly aislamiento: string };
    readonly sql: { readonly disponible: boolean; readonly motor: string; readonly aislamiento: string };
  };
}

export interface ResultadoOraculoPoliglotaClienteV3 {
  readonly ok: boolean;
  readonly lenguaje: "javascript" | "python" | "sql";
  readonly motor: string;
  readonly capaAislamiento: string;
  readonly duracionMs: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly filasSql?: readonly Readonly<Record<string, unknown>>[];
  readonly pruebasCorridas: number;
  readonly pruebasPasadas: number;
  readonly resultadosPruebas: readonly { readonly nombre: string; readonly paso: boolean; readonly detalle: string }[];
  readonly archivosVerificados: readonly string[];
  readonly reciboSha256: string;
  readonly motivoBloqueo?: string;
  readonly error?: string;
}


// ── Contratos R32 (`v3.32.0`): Esfuerzo Total Pareto Rust #12, Catálogo Nube/BYOK, A2A v1.0 y MCP 2025-06-18 ─

export type NivelEsfuerzoTotalV3 = "rapido" | "equilibrado" | "profundo" | "sin_limite";

export interface PerfilModeloCatalogoNubeV3 {
  readonly id: string;
  readonly nombre: string;
  readonly proveedor: string;
  readonly endpointBase: string;
  readonly costoEntradaPor1M: number;
  readonly costoSalidaPor1M: number;
  readonly costoPensamientoPor1M: number;
  readonly contextoMax: number;
  readonly salidaMax: number;
  readonly calidadBase: number;
  readonly latenciaBaseMs: number;
  readonly soportaRazonamiento: boolean;
  readonly soportaHerramientas: boolean;
  readonly soportaCodigo: boolean;
  readonly origen?: "catalogo-curado" | "catalogo-models-dev" | "models-dev" | "byok" | "byok-sesion";
  readonly tieneClaveConfigurada?: boolean;
  readonly huellaClaveSha256?: string;
  readonly etiquetaClaveRedactada?: string;
}

export interface EvaluacionModeloParetoClienteV3 {
  readonly id: string;
  readonly nombre: string;
  readonly proveedor: string;
  readonly calidadEsperada: number;
  readonly costoEstimadoUsd: number;
  readonly latenciaEstimadaMs: number;
  readonly tokensSalidaEstimados: number;
  readonly tokensPensamientoEstimados: number;
  readonly puntuacionCompuesta: number;
  readonly enFronteraPareto: boolean;
  readonly cumplePresupuesto: boolean;
  readonly razonSeleccion: string;
}

export interface PlanEsfuerzoParetoClienteV3 {
  readonly ok: boolean;
  readonly version?: string;
  readonly error?: string;
  readonly motor: "rust-nativo" | "respaldo-ts" | "ts-respaldo";
  readonly sinGpuLocal: true;
  readonly nivelEsfuerzo: NivelEsfuerzoTotalV3;
  readonly parametrosRazonamiento: {
    readonly reasoningEffort: "low" | "medium" | "high" | "xhigh";
    readonly thinkingBudgetTokens: number;
    readonly maxOutputTokens: number;
    readonly temperature: number;
    readonly topP: number;
    readonly paralelismoOleadas: number;
    readonly rondasVerificacion: number;
  };
  readonly ganador: EvaluacionModeloParetoClienteV3 | null;
  readonly fallbacks: readonly EvaluacionModeloParetoClienteV3[];
  readonly fronteraPareto: readonly EvaluacionModeloParetoClienteV3[];
  readonly evaluaciones: readonly EvaluacionModeloParetoClienteV3[];
  readonly descartados: readonly { readonly id: string; readonly motivo: string }[];
  readonly sha256: string;
  readonly duracionUs: number;
}

export interface CatalogoModelosNubeClienteV3 {
  readonly ok: boolean;
  readonly version?: string;
  readonly sinGpuLocal: true;
  readonly fuente?: string;
  readonly totalModelos: number;
  readonly totalByok: number;
  readonly modelos: readonly PerfilModeloCatalogoNubeV3[];
  readonly modelosByok?: readonly PerfilModeloCatalogoNubeV3[];
  readonly sha256?: string;
  readonly error?: string;
}

export interface AgentCardA2aClienteV3 {
  readonly ok?: boolean;
  readonly name: string;
  readonly description: string;
  readonly version: string;
  readonly sinGpuLocal?: true;
  readonly provider?: { readonly organization: string; readonly url?: string };
  readonly supportedInterfaces: readonly {
    readonly url: string;
    readonly protocolBinding: string;
    readonly protocolVersion: string;
  }[];
  readonly capabilities: Readonly<Record<string, unknown>>;
  readonly defaultInputModes: readonly string[];
  readonly defaultOutputModes: readonly string[];
  readonly skills: readonly {
    readonly id: string;
    readonly name: string;
    readonly description: string;
    readonly tags?: readonly string[];
  }[];
  readonly error?: string;
}

export interface ResultadoMcpJsonRpcClienteV3 {
  readonly ok?: boolean;
  readonly jsonrpc: "2.0";
  readonly id: string | number | null;
  readonly result?: unknown;
  readonly error?: {
    readonly code: number;
    readonly message: string;
    readonly data?: unknown;
  };
}

