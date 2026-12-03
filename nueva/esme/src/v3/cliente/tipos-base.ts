// Ronda 32 (v3.32.0) — Tipos base de cliente-vivo (0 imports dentro de cliente/, 0 ciclos AST).
import type { CasaIA } from "../IconosCasa";
import type { LeyVueloApi } from "../paleta-estudio";

export type ModoConexionV3 = "vivo" | "demostracion";

export interface MetricasOrganismoV3 {
  readonly pruebasVerdes: number;
  readonly compresionCodemode: number;
  readonly ahorroCachePct: number;
  readonly rssNativoMb: number;
  readonly arranqueNativoMs: number;
  readonly pendientesNecesita: number;
  readonly cacheHitPrefijoPct?: number;
  readonly skillsActivasVerificadas?: number;
  readonly documentosIndexados?: number;
  readonly miembrosEquipo?: number;
}

export interface EstadoVivoV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly leyVuelo: LeyVueloApi;
  readonly estopActivo?: boolean;
  readonly motivoEstop?: string;
  readonly saludSha256: string;
  readonly modoMotor: string;
  readonly casasDisponibles: readonly CasaIA[];
  readonly metricas: MetricasOrganismoV3;
  readonly navegador: {
    readonly motoresDetectados: readonly string[];
    readonly sesionActiva: boolean;
    readonly peldanoActivo: 0 | 1 | 2 | 3;
  };
}

export interface ArtefactoVivoV3 {
  readonly id: string;
  readonly titulo: string;
  readonly tipo: "html" | "codigo" | "diff";
  readonly html?: string;
  readonly vistaUrl?: string;
  readonly codigo?: string;
  readonly diff?: string;
  readonly dominio?: string;
  readonly veredictoDominio: string;
}

export interface PasoChatV3 {
  readonly paso: string;
  readonly herramienta: string;
  readonly duracionMs: number;
  readonly ahorroPct?: number;
  readonly veredicto?: string;
}

export interface RespuestaChatV3 {
  readonly ok: boolean;
  readonly turnoId: string;
  readonly casaUsada: CasaIA;
  readonly modeloEtiqueta?: string;
  readonly respuesta: string;
  readonly reciboSha256: string;
  readonly duracionMs: number;
  readonly tokensAhorrados: number;
  readonly modoEjecucion?: "real" | "local";
  readonly verificadoEnSandbox?: boolean;
  readonly pasos?: readonly PasoChatV3[];
  readonly artefacto?: ArtefactoVivoV3;
  readonly memoriaActualizada?: {
    readonly guardada: boolean;
    readonly resumen: string;
    readonly hechoId: string;
  } | null;
  readonly relevoSugerido?: {
    readonly motivo: string;
    readonly alternativas: readonly CasaIA[];
  };
}

export interface EntradaArenaV3 {
  readonly casa: CasaIA;
  readonly modelo: string;
  readonly respuesta: string;
  readonly latenciaMs: number;
  readonly tokens: number;
  readonly puntuacionWilson: number;
  readonly veredicto: string;
}

export interface RespuestaArenaV3 {
  readonly ok: boolean;
  readonly dueloId: string;
  readonly entradas: readonly EntradaArenaV3[];
  readonly recomendada: CasaIA;
}

export interface RefNavegadorV3 {
  readonly ref: string;
  readonly rol: string;
  readonly nombre: string;
  readonly sensible?: boolean;
  readonly destructiva?: boolean;
  readonly ejecutada?: boolean;
}

export interface HerramientaWebMcpV3 {
  readonly nombre: string;
  readonly descripcion: string;
  readonly mutaEstado: boolean;
}

export interface RespuestaNavegarV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly urlFinal: string;
  readonly titulo: string;
  readonly peldanoUsado: 0 | 1 | 2 | 3;
  readonly webmcpTools: readonly HerramientaWebMcpV3[];
  readonly refs: readonly RefNavegadorV3[];
  readonly ocultosBloqueados: number;
  readonly capturaBase64?: string;
  readonly traspasoHumano?: {
    readonly requerido: boolean;
    readonly motivo: string;
    readonly solicitudId: string;
  };
}

export interface RespuestaAccionNavV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly mensaje: string;
  readonly requiereMandato?: boolean;
  readonly solicitudId?: string;
}

export interface SegmentoVideoV3 {
  readonly marca: string;
  readonly texto: string;
}

export interface RespuestaVideoV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly url: string;
  readonly titulo: string;
  readonly sha256: string;
  readonly inyeccionesNeutralizadas: number;
  readonly segmentos: readonly SegmentoVideoV3[];
}

export type NivelMemoriaV3 = "hold" | "constraint" | "context";

export interface NodoMenteV3 {
  readonly id: string;
  readonly texto: string;
  readonly nivel: NivelMemoriaV3;
  readonly validoDesde: string;
  readonly reemplazadoEn?: string;
  readonly confianza: number;
  readonly dominio: string;
  readonly sha256: string;
}

export interface AristaMenteV3 {
  readonly origen: string;
  readonly destino: string;
  readonly tipo: "sostiene" | "reemplaza" | "contexto" | "relaciona";
}

export interface GrafoMenteV3 {
  readonly ok: boolean;
  readonly nodos: readonly NodoMenteV3[];
  readonly aristas: readonly AristaMenteV3[];
  readonly ultimoSuenio: string;
}

export interface RespuestaForjaV3 {
  readonly ok: boolean;
  readonly capacidad: {
    readonly id: string;
    readonly nombre: string;
    readonly descripcion: string;
    readonly permisos: readonly string[];
  };
  readonly contratoWit: string;
  readonly pruebaCanario: {
    readonly pasada: boolean;
    readonly vectores: number;
    readonly fugas: number;
    readonly duracionMs: number;
  };
  readonly firmaSha256: string;
}

export interface ArticuloTiendaVivoV3 {
  readonly id: string;
  readonly nombre: string;
  readonly autor: string;
  readonly categoria: string;
  readonly descripcion: string;
  readonly wilson95: number;
  readonly firmasInToto: number;
  readonly impactoTokens: number;
  readonly permisos: readonly string[];
  readonly probadoEnMemoria: boolean;
  readonly instalado: boolean;
  readonly autorizado: boolean;
}

export interface RutinaVivaV3 {
  readonly id: string;
  readonly nombre: string;
  readonly origen: "canarios" | "suenio" | "x-radar" | "rss" | "repos" | "obsidian";
  readonly cron: string;
  readonly ultimaEjecucion: string;
  readonly resumen: string;
  readonly activa: boolean;
}

export interface SolicitudNecesitaV3 {
  readonly id: string;
  readonly titulo: string;
  readonly motivo: string;
  readonly irreversible: boolean;
  readonly energiaLibre: number;
  readonly mandatoAp2: string;
  readonly estado: "pendiente" | "permitida" | "rechazada";
}

export interface RegistroFdrV3 {
  readonly seq: number;
  readonly marcaTiempo: string;
  readonly subsistema: string;
  readonly evento: string;
  readonly sha256: string;
  readonly previoSha256: string;
}

export interface ResultadoVoprV3 {
  readonly ok: boolean;
  readonly semillasEjecutadas: number;
  readonly invariantesRotas: number;
  readonly determinismoBitABit: boolean;
  readonly duracionMs: number;
  readonly semillaBase: number;
  readonly huellaSha256: string;
}

export interface EstadoAvionicaV3 {
  readonly ok: boolean;
  readonly leyVuelo: LeyVueloApi;
  readonly sensores: readonly {
    readonly nombre: string;
    readonly valor: string;
    readonly estado: "ok" | "aviso" | "alerta";
  }[];
  readonly cadenaFdrIntegra: boolean;
  readonly registrosFdr: readonly RegistroFdrV3[];
  readonly faro133: {
    readonly nodo: string;
    readonly estado: "sincronizado" | "en-espera";
    readonly crdtCifrado: boolean;
    readonly invitacionesActivas: number;
    readonly ultimoPinEd25519: string;
  };
}

export interface EventoSseV3 {
  readonly tipo:
    | "estado"
    | "orbe"
    | "fdr"
    | "necesita"
    | "navegador"
    | "mhs"
    | "latido"
    | "chat-paso"
    | "chat-delta"
    | "enjambre-evento";
  readonly datos: unknown;
}

// --- Contratos Ronda 13: Navegador SOTA (SoM, Diff, Pool, Skills) + ESME MHS+ + Topología Nodos ---

export interface CajaSomV3 {
  readonly ref: string;
  readonly rol: string;
  readonly nombre: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly destructiva?: boolean;
  readonly sensible?: boolean;
}

export interface RespuestaSomV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly url: string;
  readonly titulo: string;
  readonly cajas: readonly CajaSomV3[];
  readonly anchoViewport: number;
  readonly altoViewport: number;
  readonly capturaBase64?: string;
  readonly ocultosBloqueados: number;
  readonly compresionPct: number;
}

export interface RespuestaDiffNavV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly snapshotIdAnterior: string;
  readonly snapshotIdNuevo: string;
  readonly anadidos: number;
  readonly eliminados: number;
  readonly modificados: number;
  readonly tokensAntes: number;
  readonly tokensDelta: number;
  readonly ahorroIncrementalPct: number;
}

export interface ResultadoContextoPoolV3 {
  readonly url: string;
  readonly ok: boolean;
  readonly titulo: string;
  readonly refsCount: number;
  readonly ocultosBloqueados: number;
  readonly duracionMs: number;
  readonly cookiesAisladas: true;
}

export interface RespuestaPoolNavV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly contextosAislados: number;
  readonly duracionTotalMs: number;
  readonly resultados: readonly ResultadoContextoPoolV3[];
}

export interface SkillNavegadorV3 {
  readonly id: string;
  readonly nombre: string;
  readonly dominio: string;
  readonly pasosCount: number;
  readonly sha256: string;
  readonly ejecucionesCeroTokens: number;
  readonly autocuraciones: number;
  readonly ultimaEjecucion?: string;
}

export interface RespuestaEjecutarSkillV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly skillId: string;
  readonly tokensConsumidos: number;
  readonly autocurado: boolean;
  readonly detalle: string;
}

export type Vec3Mm = readonly [number, number, number];

export interface ZonaExclusionAabbV3 {
  readonly id: string;
  readonly etiqueta: string;
  readonly minMm: Vec3Mm;
  readonly maxMm: Vec3Mm;
}

export interface DispositivoMhsV3 {
  readonly id: string;
  readonly nombre: string;
  readonly protocolo: string;
  readonly categoria: string;
  readonly firmaEd25519: string;
  readonly latidoOk: boolean;
  readonly telemetria: {
    readonly tempC: number;
    readonly potenciaW: number;
    readonly posicionMm: Vec3Mm;
  };
  readonly envelope: {
    readonly maxTempC: number;
    readonly maxPotenciaW: number;
    readonly limitesMm: { readonly min: Vec3Mm; readonly max: Vec3Mm };
    readonly zonasExclusion: readonly ZonaExclusionAabbV3[];
  };
}

export interface EstadoDispositivosMhsV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly codigoHttp?: number;
  readonly permisoHardware?: "ok" | "desconocido";
  readonly estopActivo: boolean;
  readonly motivoEstop?: string;
  readonly dispositivos: readonly DispositivoMhsV3[];
}

export interface RespuestaSimularMhsV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly simulacionId: string;
  readonly seguro: boolean;
  readonly margenColisionMm: number;
  readonly energiaEstimadaWh: number;
  readonly trayectoriaMm: readonly Vec3Mm[];
  readonly motivoRechazo?: string;
  readonly sha256: string;
}

export interface RespuestaEjecutarMhsV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly ejecutado: boolean;
  readonly ticketSha256: string;
  readonly nuevaPosicionMm?: Vec3Mm;
  readonly requiereMandato?: boolean;
  readonly mensaje: string;
}

export interface SparklineCasaV3 {
  readonly casa: CasaIA;
  readonly latenciasMs: readonly number[];
  readonly wilsonPct: number;
  readonly turnos: number;
}

export interface EstadoNodosV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly local: {
    readonly host: string;
    readonly clisDetectados: readonly { readonly nombre: string; readonly ruta: string; readonly disponible: boolean }[];
    readonly mcpsPropios: readonly string[];
  };
  readonly remotos: readonly {
    readonly id: string;
    readonly ip: string;
    readonly usuario: string;
    readonly rol: string;
    readonly estado: string;
    readonly comandoPreparacion: string;
  }[];
  readonly sparklinesCasas: readonly SparklineCasaV3[];
}

// --- Contratos Ronda 14: Documentos Reales + Equipo Empresa (Ed25519) + Actualizaciones 1-Clic ---

export type AmbitoDocumentoV3 = "privado" | "empresa";

export interface DocumentoAnalizadoV3 {
  readonly id: string;
  readonly nombre: string;
  readonly tipo: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly ambito: AmbitoDocumentoV3;
  readonly resumen: string;
  readonly estadisticas: Readonly<Record<string, string | number>>;
  readonly cuarentenaLimpia: boolean;
  readonly alertasInyeccion: number;
  readonly creadoEn: string;
}

export interface RespuestaAnalizarDocumentoV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly documento?: DocumentoAnalizadoV3;
  readonly contextoCompactadoTokens?: number;
}

export type RolEquipoV3 = "admin" | "miembro" | "invitado";

export interface MiembroEquipoV3 {
  readonly id: string;
  readonly nombre: string;
  readonly rol: RolEquipoV3;
  readonly estado: "activo" | "invitado";
  readonly ultimoAcceso?: string;
}

export interface InvitacionPendienteV3 {
  readonly id: string;
  readonly rol: "miembro" | "invitado";
  readonly expiraEn: string;
  readonly usada: boolean;
}

export interface EstadoEquipoV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly espacioActual: AmbitoDocumentoV3;
  readonly miembros: readonly MiembroEquipoV3[];
  readonly invitacionesPendientes: readonly InvitacionPendienteV3[];
}

export interface RespuestaInvitarEquipoV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly invitacionId: string;
  readonly enlaceInvitacion: string;
  readonly firmaEd25519: string;
  readonly expiraEn: string;
}

export interface RespuestaCanjearInvitacionV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly miembro?: MiembroEquipoV3;
  readonly tokenSesionUsuario?: string;
}

export interface EstadoActualizacionV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly versionActual: string;
  readonly canal: "empresa-estable" | "frontera";
  readonly canalConfigurado?: boolean;
  readonly motivoEstado?: string;
  readonly ultimaComprobacion: string;
  readonly disponible?: {
    readonly version: string;
    readonly notas: string;
    readonly sha256: string;
    readonly firmaValida: boolean;
  };
  readonly puedeRollback: boolean;
  readonly versionAnterior?: string;
  readonly totalRespaldos?: number;
}

export interface RespuestaAplicarActualizacionV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly versionActiva: string;
  readonly versionAnterior?: string;
  readonly respaldoId?: string;
  readonly sha256?: string;
}

export interface RespuestaRollbackActualizacionV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly versionActiva: string;
  readonly restauradaDesde?: string;
}

// --- Contratos Ronda 15: Enjambre Nativo Multi-Casa + Absorbedor Web Paginado + Exportador HTML SHA-256 ---

export type EstadoMisionEnjambreV3 = "ejecutando" | "verificando" | "completada" | "cancelada" | "fallida";

export interface AgenteEnjambreV3 {
  readonly id: string;
  readonly rol: string;
  readonly casa: CasaIA;
  readonly estado: string;
  readonly propiedadExclusiva: readonly string[];
  readonly duracionMs: number;
  readonly tokens: number;
}

export interface MensajeEnjambreV3 {
  readonly seq: number;
  readonly agente: string;
  readonly tipo: string;
  readonly texto: string;
  readonly en: string;
}

export interface VerificacionCruzadaEnjambreV3 {
  readonly casaVerificador: CasaIA;
  readonly aprobada: boolean;
  readonly hallazgos: readonly string[];
}

export interface MisionEnjambreV3 {
  readonly id: string;
  readonly objetivo: string;
  readonly estado: EstadoMisionEnjambreV3;
  readonly agentes: readonly AgenteEnjambreV3[];
  readonly mensajes: readonly MensajeEnjambreV3[];
  readonly verificacionCruzada?: VerificacionCruzadaEnjambreV3;
  readonly reciboSha256?: string;
  readonly iniciadaEn: string;
  readonly finalizadaEn?: string;
}

export interface RespuestaMisionEnjambreV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly mision?: MisionEnjambreV3;
}

export interface ItemAbsorbidoNavV3 {
  readonly id: string;
  readonly titulo: string;
  readonly resumen: string;
  readonly dominio: string;
  readonly sha256: string;
  readonly origenNoConfiable: true;
}

export interface RespuestaAbsorberNavV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly url: string;
  readonly items: readonly ItemAbsorbidoNavV3[];
  readonly ocultosBloqueados: number;
  readonly guardadosEnMente: number;
  readonly traspasoHumano?: {
    readonly requerido: boolean;
    readonly motivo: string;
    readonly solicitudId?: string;
  };
}

export interface RespuestaExportarArtefactoV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly nombreArchivo: string;
  readonly contenidoHtmlSeguro: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface RespuestaAbsorberVideoV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly origenNoConfiable?: true;
  readonly videoId: string;
  readonly url: string;
  readonly titulo: string;
  readonly canal: string;
  readonly duracionSeg: number;
  readonly idioma: string;
  readonly totalSegmentos: number;
  readonly puntosClave: readonly string[];
  readonly transcripcionCompacta?: string;
  readonly sha256: string;
  readonly guardadoEnMente?: boolean;
  readonly nodoMenteId?: string;
}

export interface VeredictoFoldingV3 {
  readonly id: string;
  readonly rol: string;
  readonly accion: "mantener-subagente" | "plegar-en-principal" | "convertir-en-fork" | "fusionar-par-acoplado";
  readonly ahorroTokensEstimado: number;
  readonly ahorroLatenciaPct: number;
  readonly motivo: string;
}

export interface RespuestaAuditarFoldingV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly fecha: string;
  readonly veredictosAgentes: readonly VeredictoFoldingV3[];
  readonly skillsParaPodar: readonly { readonly id: string; readonly tokensLiberados: number; readonly motivo: string }[];
  readonly ahorroTokensTotalPorTurno: number;
  readonly reduccionLatenciaGlobalPct: number;
  readonly resumen: string;
}

// Ronda 20 — Superación Recursiva de 4 fases (Memoria → A varias → Juez Ajeno → Síntesis + Recibo)
export interface PistaEjecucionSuperacionV3 {
  readonly proveedor: "anthropic" | "google" | "deepseek" | "openai";
  readonly rol: "autor" | "contraste" | "sintesis" | "juez-ajeno";
  readonly inicioMs: number;
  readonly finMs: number;
  readonly tipoTramo: "leer" | "probar" | "cambiar";
  readonly postura: string;
  readonly hallazgoClave: string;
}

export interface OraculoEjecucionSuperacionV3 {
  readonly ejecutado: boolean;
  readonly modo: "sandbox-aislado" | "invariantes-estructurales";
  readonly pruebasCorridas: number;
  readonly pruebasPasadas: number;
  readonly resumen: string;
}

export interface ArtefactoA2uiSuperacionV3 {
  readonly id: string;
  readonly titulo: string;
  readonly html: string;
  readonly veredictoDominio: string;
}

export interface RespuestaSuperacionV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly cicloId: string;
  readonly objetivoAmpliado: string;
  readonly recuerdosAplicados: readonly string[];
  readonly pistas: readonly PistaEjecucionSuperacionV3[];
  readonly coincidencias: readonly string[];
  readonly discrepanciasResueltas: readonly string[];
  readonly criticaJuezAjeno: {
    readonly proveedorJuez: "anthropic" | "google" | "deepseek" | "openai";
    readonly debilidadesCazadas: readonly string[];
    readonly mejorasAplicadas: readonly string[];
    readonly puntuacionInicial: number;
    readonly puntuacionSuperada: number;
  };
  readonly oraculoEjecucion?: OraculoEjecucionSuperacionV3;
  readonly artefactoA2ui?: ArtefactoA2uiSuperacionV3;
  readonly respuestaSuperada: string;
  readonly leccionGuardadaEnMemoria: string;
  readonly reciboSha256: string;
  readonly duracionTotalMs: number;
}

// Ronda 22 — Autodiagnóstico Honesto de Frontera (`GET /api/v3/organismo/autodiagnostico`)
export interface BrechaAutocriticaV3 {
  readonly id: string;
  readonly titulo: string;
  readonly realidadActual: string;
  readonly referenteFrontera: string;
  readonly siguienteAccion: string;
  readonly promptAtaque: string;
}

export interface RespuestaAutodiagnosticoFronteraV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly origen: "vivo" | "local";
  readonly version: string;
  readonly medidoEnIso: string;
  readonly medidas: {
    readonly memoriaRssMb: number;
    readonly pesoInterfazKb: number;
    readonly entradaInicialKb?: number | null;
    readonly totalDiferidoKb?: number | null;
    readonly activosVerificados: number;
    readonly casasActivas: number;
    readonly oraculoActivo: boolean;
    readonly motorOraculo?: "quickjs-wasm" | "evaluador-aislado";
  };
  readonly fortalezasMedidas: readonly string[];
  readonly autocriticaAbierta: readonly BrechaAutocriticaV3[];
}

// Ronda 23 — Oráculo QuickJS-WASM Multi-Archivo, Constelación Viva y Tienda Privada de Empresa
export interface ResultadoOraculoWasmV3 {
  readonly ok: boolean;
  readonly motor: "quickjs-wasm" | "evaluador-aislado";
  readonly entrada: string;
  readonly archivosVerificados: readonly string[];
  readonly pruebasCorridas: number;
  readonly pruebasPasadas: number;
  readonly salidaEntrada?: string;
  readonly memoriaPicoBytes: number;
  readonly duracionMs: number;
  readonly motivoBloqueo?: string;
  readonly error?: string;
  readonly sha256Ejecucion: string;
}

export interface DatosConstelacionEspacioV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly generadoEn: string;
  readonly nodos: readonly {
    readonly id: string;
    readonly titulo: string;
    readonly subtitulo?: string;
    readonly tipo: "proveedor" | "memoria" | "plantilla" | "oraculo" | "tienda" | "sintesis";
    readonly estado?: "activo" | "verificado" | "alerta" | "reposo";
    readonly detalle?: string;
    readonly casa?: CasaIA;
    readonly metrica?: string;
  }[];
  readonly aristas: readonly {
    readonly id: string;
    readonly origen: string;
    readonly destino: string;
    readonly etiqueta?: string;
    readonly animada?: boolean;
  }[];
}

export interface EstadoTiendaVivaClienteV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly visibilidad: "privada_empresa" | "publica";
  readonly ultimaSincronizacionIso: string;
  readonly totalIndexadasCatalogoDb: number;
  readonly totalActivosOficialesEd25519: number;
  readonly firmasEd25519Validas: boolean;
  readonly totalPublicacionesPropias: number;
  readonly totalUnificado: number;
  readonly fuentesActivas: readonly string[];
  readonly publicacionesPropias: readonly {
    readonly id: string;
    readonly nombre: string;
    readonly descripcion: string;
    readonly autor: string;
    readonly tipoPublicacion: "app" | "plantilla" | "skill";
    readonly intencion: Exclude<IntencionCatalogoUniversalV3, "todas">;
    readonly alcance: "privada_empresa" | "publica";
    readonly publicadoEnIso: string;
    readonly sha256?: string;
  }[];
  readonly error?: string;
}

// Ronda 21 — Catálogo Universal Curado y Destilado (`GET /api/v3/tienda/explorar`)
export type IntencionCatalogoUniversalV3 =
  | "todas"
  | "programar"
  | "disenar"
  | "documentos"
  | "investigar"
  | "automatizar"
  | "tus-ias";

export interface PiezaCatalogoUniversalV3 {
  readonly id: string;
  readonly nombre: string;
  readonly resumen: string;
  readonly autor: string;
  readonly intencion: Exclude<IntencionCatalogoUniversalV3, "todas">;
  readonly origen: string;
  readonly probada: boolean;
  readonly funciona: string;
  readonly pesaFichas: number;
  readonly cuesta: string;
  readonly tocaHumano: string;
  readonly sirveEn: readonly CasaIA[];
  readonly licencia: string;
  readonly url?: string;
}

export interface PropuestaFabricarCatalogoV3 {
  readonly consulta: string;
  readonly tiempoEstimadoSeg: number;
  readonly pesoEstimadoFichas: number;
  readonly descripcion: string;
}

export interface RespuestaExplorarCatalogoV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly origenDatos: "catalogo-universal" | "local-curado";
  readonly intencion: IntencionCatalogoUniversalV3;
  readonly consulta: string;
  readonly totalCuradas: number;
  readonly funcionan: readonly PiezaCatalogoUniversalV3[];
  readonly sinProbar: readonly PiezaCatalogoUniversalV3[];
  readonly catalogo: readonly PiezaCatalogoUniversalV3[];
  readonly propuestaFabricar: PropuestaFabricarCatalogoV3;
}


export interface InvitacionHashV3 {
  readonly invitacionId: string;
  readonly firmaEd25519: string;
}


export type ResultadoLecturaArchivoV3 =
  | {
      readonly ok: true;
      readonly nombre: string;
      readonly contenidoTexto?: string;
      readonly contenidoBase64?: string;
      readonly bytes: number;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };


export interface OpcionesClienteVivo {
  readonly baseUrl?: string;
  readonly tokenInicial?: string | null;
  readonly fetchImpl?: typeof fetch;
}

export type ResultadoHttpV3<T> =
  | { readonly tipo: "ok"; readonly datos: T }
  | {
      readonly tipo: "error-http";
      readonly status: number;
      readonly error: string;
      readonly cuerpo?: Record<string, unknown>;
    }
  | { readonly tipo: "sin-token" }
  | { readonly tipo: "sin-conexion"; readonly error: string };

export interface ContextoClienteInternoV3 {
  readonly baseUrl: string;
  readonly fetchFn: typeof fetch | null;
  readonly obtenerToken: () => string | null;
  readonly establecerToken: (token: string | null) => void;
  readonly obtenerModo: () => ModoConexionV3;
  readonly establecerModo: (modo: ModoConexionV3) => void;
  readonly wilsonLocal: Record<string, number>;
  readonly obtenerHistorialSuperacion: () => RespuestaSuperacionV3[];
  readonly establecerHistorialSuperacion: (lista: RespuestaSuperacionV3[]) => void;
  readonly solicitarJson: <T>(
    metodo: "GET" | "POST",
    ruta: string,
    cuerpo?: unknown,
    opts?: { readonly sinAuth?: boolean },
  ) => Promise<ResultadoHttpV3<T>>;
}
