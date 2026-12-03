import {
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  Code2,
  Command as CommandIcon,
  Compass,
  Cpu,
  Download,
  Eye,
  FileDown,
  FileSearch,
  FileText,
  Folder,
  GitBranch,
  GitCompare,
  Globe,
  Hand,
  Layers,
  Lock,
  Mic,
  MicOff,
  Network,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Swords,
  Terminal,
  Trophy,
  X,
} from "lucide-react";
import type React from "react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Diff, Hunk, parseDiff } from "react-diff-view";
import "react-diff-view/style/index.css";
import { Group, Panel, Separator } from "react-resizable-panels";
import type { MundoVisual } from "../AtmosferaDither";
import { CifraViva } from "../CifraViva";
import {
  sonarDetent,
  sonarPulsoEvolucion,
  sonarSelloVerificado,
} from "../acustica-tactil";
import {
  ACCEPT_DOCUMENTOS_V3,
  CODIGO_ARTEFACTO_INICIAL,
  DIFF_EJEMPLO_VERIFICADO,
  HTML_ARTEFACTO_INICIAL,
  leerArchivoSeguroParaAnalisis,
  type AmbitoDocumentoV3,
  type ArtefactoEmergenteV3,
  type ArtefactoInteractivoClienteV3,
  type ArtefactoVivoV3,
  type ClienteVivoV3,
  type DocumentoAnalizadoV3,
  type EventoStreamInteligenciaClienteV3,
  type MemoriaActualizadaV3,
  type MisionEnjambreV3,
  type ModeloCentroV3,
  type NivelEsfuerzoTotalV3,
  type PasoChatV3,
  type PlanEsfuerzoParetoClienteV3,
  type RefNavegadorV3,
  type RespuestaArenaV3,
  type RespuestaRazonamientoProfundoClienteV3,
  type RespuestaSuperacionV3,
  type ResultadoEscaleraClienteV3,
  type ResultadoEvolucionMctsClienteV3,
  type ResultadoInvestigacionStormClienteV3,
  type ResultadoOraculoWasmV3,
  type ResultadoSweAutonomoClienteV3,
} from "../cliente-vivo";
import { CASAS_IA, ETIQUETA_CASA, IconoCasa, type CasaIA } from "../IconosCasa";
import type { EstadoOrbe } from "../OrbePresencia";
import { BloqueMensajeRico } from "../componentes/BloqueMensajeRico";
import { CapsulaVozNatural } from "../componentes/CapsulaVozNatural";
import { CronoTurnoVivo, formatearDuracionTurno } from "../componentes/CronoTurnoVivo";
import { InsigniaProveedorReal } from "../componentes/InsigniaProveedorReal";
import { PanelArtefactoEmergente } from "../componentes/PanelArtefactoEmergente";
import {
  PortadaVivaChat,
  SUGERENCIAS_PORTADA_DESTILADAS,
  type SugerenciaPortada,
} from "../componentes/PortadaVivaChat";
import type { ArtefactoVersionadoV3 } from "../extractor-artefactos-emergentes";

const GrafoTopologiaViva = lazy(() => import("../componentes/GrafoTopologiaViva"));
const LaboratorioCodigoVivo = lazy(() => import("../componentes/LaboratorioCodigoVivo"));
const BloqueRespuestaGenerativa = lazy(() => import("../componentes/BloqueRespuestaGenerativa"));
const TarjetaRazonamientoProfundo = lazy(() => import("../componentes/TarjetaRazonamientoProfundo"));
const TarjetaInvestigacionStorm = lazy(() => import("../componentes/TarjetaInvestigacionStorm"));
const TarjetaEscaleraBestOfN = lazy(() => import("../componentes/TarjetaEscaleraBestOfN"));
const TarjetaEvolucionMCTS = lazy(() => import("../componentes/TarjetaEvolucionMCTS"));
const TarjetaSweAutonomo = lazy(() => import("../componentes/TarjetaSweAutonomo"));
const EstudioMultiArchivoVivo = lazy(() => import("../componentes/EstudioMultiArchivoVivo"));
import {
  SelectorModeloNyx,
  type NivelEsfuerzoNyx,
  type OpcionModeloV3,
  type VelocidadNyx,
} from "../componentes/SelectorModeloNyx";
import { TarjetaRelevoVivo } from "../componentes/TarjetaRelevoVivo";
import type { LeyVueloVista, ModoInterfazV3, PaletaMundoEstudio } from "../paleta-estudio";

export type ModoPanelDerechoChat = null | "artefacto" | "lienzo" | "arena" | "navegador" | "enjambre" | "laboratorio";

export interface MensajeEstudioV3 {
  readonly id: string;
  readonly rol: "usuario" | "asistente";
  readonly texto: string;
  readonly casa?: CasaIA;
  readonly modelo?: string;
  readonly esfuerzoUsado?: string;
  readonly duracionMs?: number;
  readonly artefactoId?: string;
  readonly memoriaActualizada?: MemoriaActualizadaV3 | null;
  readonly veredicto?: string;
  readonly reciboSha256?: string;
  readonly modoEjecucion?: "real" | "local";
  readonly pasos?: readonly PasoChatV3[];
  readonly enlacePanel?: { readonly modo: Exclude<ModoPanelDerechoChat, null>; readonly etiqueta: string };
  readonly relevo?: {
    readonly casaOriginal: CasaIA;
    readonly modeloOriginal: string;
    readonly motivo: string;
    readonly resueltoCon?: string;
    readonly alternativas: readonly {
      readonly casa: CasaIA;
      readonly modelo: string;
      readonly etiqueta: string;
      readonly wilsonPct: number;
    }[];
  };
}

export type { OpcionModeloV3 } from "../componentes/SelectorModeloNyx";

export interface OraculoEjecucionSuperacionV3 {
  readonly ejecutado: boolean;
  readonly modo: "sandbox-aislado" | "invariantes-estructurales" | string;
  readonly pruebasCorridas: number;
  readonly pruebasPasadas: number;
  readonly resumen: string;
}

export interface ArtefactoA2uiSuperacionV3 {
  readonly id: string;
  readonly titulo: string;
  readonly html: string;
  readonly vistaUrl?: string;
  readonly veredictoDominio: string;
}

export type RespuestaSuperacionExtendidaV3 = RespuestaSuperacionV3 & {
  readonly oraculoEjecucion?: OraculoEjecucionSuperacionV3;
  readonly artefactoA2ui?: ArtefactoA2uiSuperacionV3;
};

export interface PropsVistaEstudioChat {
  readonly mundo: MundoVisual;
  readonly pal: PaletaMundoEstudio;
  readonly estadoOrbe: EstadoOrbe;
  readonly proyectoActivo: string;
  readonly leyVuelo: LeyVueloVista;
  readonly infoLey: { readonly activas: number; readonly etiqueta: string; readonly corta: string };
  readonly mensajes: readonly MensajeEstudioV3[];
  readonly borrador: string;
  readonly onBorradorChange: (v: string) => void;
  readonly onEnviar: (textoOpcional?: string) => void;
  readonly onDeshacerUltimoTurno?: () => void;
  readonly onRegistrarTurnoProfundo?: (
    pregunta: string,
    respuestaMarkdown: string,
    opts?: { readonly reciboSha256?: string; readonly verificadoEnSandbox?: boolean; readonly duracionMs?: number },
  ) => void;
  readonly modelosCentro?: readonly ModeloCentroV3[];
  readonly esfuerzoModeloId?: string;
  readonly onSeleccionarModeloYEsfuerzo?: (modeloId: string, esfuerzoId: string) => void;
  readonly onAbrirSuscripciones?: () => void;
  readonly trabajando?: boolean;
  readonly turnoInicioMs?: number | null;
  readonly modelos: readonly OpcionModeloV3[];
  readonly modeloActual: OpcionModeloV3;
  readonly onSeleccionarModelo: (id: string) => void;
  readonly onRotarLey: () => void;
  readonly vozActiva: boolean;
  readonly onToggleVoz: () => void;
  readonly usarMotorReal: boolean;
  readonly onToggleMotorReal: () => void;
  readonly pasosStreaming: readonly PasoChatV3[];
  readonly onAbrirPaleta: () => void;
  readonly onRelevo: (mensajeId: string, alt: { casa: CasaIA; modelo: string; etiqueta: string }) => void;
  readonly panelDerecho: ModoPanelDerechoChat;
  readonly onCambiarPanelDerecho: (modo: ModoPanelDerechoChat) => void;
  readonly artefacto: ArtefactoVivoV3;
  readonly onArtefactoInstalado: (titulo: string) => void;
  readonly refsNav: readonly RefNavegadorV3[];
  readonly avisoNav: string | null;
  readonly controlHumanoNav: boolean;
  readonly onToggleControlHumanoNav: () => void;
  readonly onEjecutarRefNav: (ref: RefNavegadorV3) => void;
  readonly onAbrirNavegadorCompleto: () => void;
  readonly cliente: ClienteVivoV3;
  readonly textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  readonly documentoAdjunto?: DocumentoAnalizadoV3 | null;
  readonly onDocumentoAnalizado?: (doc: DocumentoAnalizadoV3) => void;
  readonly onQuitarDocumentoAdjunto?: () => void;
  readonly ambitoDefecto?: AmbitoDocumentoV3;
  readonly modoInterfaz?: ModoInterfazV3;
  readonly misionesEnjambre?: readonly MisionEnjambreV3[];
  readonly onAbrirEnjambreCompleto?: () => void;
  readonly nombreAdn?: string;
  readonly onAbrirEstudioAdn?: () => void;
  readonly plantillaActivaId?: string;
  readonly ultimaSuperacion?: RespuestaSuperacionV3 | null;
  readonly onResultadoSuperacion?: (res: RespuestaSuperacionV3) => void;
  readonly onAbrirMultipista?: (res?: RespuestaSuperacionV3) => void;
  readonly onAbrirArtefactoEnLienzo?: (artefacto: ArtefactoA2uiSuperacionV3) => void;
  readonly sugerenciasPlantilla?: readonly SugerenciaPortada[];
  readonly subtituloPortada?: string;
  readonly artefactosGaleria?: readonly ArtefactoVersionadoV3[];
  readonly artefactoEmergenteActivo?: ArtefactoVersionadoV3 | null;
  readonly onAbrirArtefactoId?: (id: string) => void;
  readonly onPromoverBloqueAArtefacto?: (art: ArtefactoEmergenteV3) => void;
  readonly onCambiarVersionArtefacto?: (id: string, version: number) => void;
  readonly onGuardarNuevaVersionArtefacto?: (id: string, nuevoCodigo: string, nota?: string) => void;
  readonly onCerrarArtefactoEmergente?: () => void;
  readonly onOlvidarMemoria?: (hechoId: string) => void;
  readonly onRamificarDesdeMensaje?: (mensajeId: string) => void;
}

const CASAS_DUELO = CASAS_IA.filter((c): c is Exclude<CasaIA, "esme"> => c !== "esme");

export const META_CSP_LIENZO_ESTRICTA =
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none';" />`;

/**
 * Envuelve el HTML de un artefacto con una política CSP estricta anti-red dentro de `srcDoc`
 * y elimina cualquier etiqueta `<meta http-equiv="Content-Security-Policy">` o `<base>` previa.
 */
export function envolverHtmlSandboxSeguro(htmlCrudo: string): string {
  const sinCspOBase = htmlCrudo
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, "")
    .replace(/<base\b[^>]*>/gi, "");
  if (/<head\b[^>]*>/i.test(sinCspOBase)) {
    return sinCspOBase.replace(/<head\b[^>]*>/i, (m) => `${m}\n${META_CSP_LIENZO_ESTRICTA}`);
  }
  return `<!doctype html><html lang="es"><head><meta charset="utf-8" />${META_CSP_LIENZO_ESTRICTA}</head><body>${sinCspOBase}</body></html>`;
}

/**
 * Valida estrictamente que una `vistaUrl` de artefacto vivo sea una ruta relativa canónica
 * hacia `/api/v3/inteligencia/artefactos/<id>/vista?t=<48-hex>` sin traversal (`..`),
 * protocolo relativo (`//`) ni parámetros arbitrarios.
 */
const RE_VISTA_URL_ARTEFACTO_SEGURA =
  /^\/api\/v3\/inteligencia\/artefactos\/[a-z0-9][a-z0-9_-]{3,79}\/vista\?t=[a-f0-9]{48}$/;

export function esVistaUrlArtefactoSegura(url: string | undefined): url is string {
  return typeof url === "string" && RE_VISTA_URL_ARTEFACTO_SEGURA.test(url);
}

/**
 * Sanea el atributo `download` de un artefacto exportado dejando solo un basename seguro `[a-zA-Z0-9._-]`.
 */
export function sanearNombreArchivoDescarga(raw: string | undefined): string {
  if (typeof raw !== "string") return "artefacto-esme.html";
  const sinRutas = raw.split(/[\\/]/).pop() ?? "";
  const limpio = sinRutas
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/^\.+/, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 80);
  if (!limpio || limpio === ".html") return "artefacto-esme.html";
  return limpio.toLowerCase().endsWith(".html") ? limpio : `${limpio}.html`;
}

export function VistaEstudioChat({
  mundo,
  pal,
  estadoOrbe,
  proyectoActivo,
  leyVuelo,
  infoLey,
  mensajes,
  borrador,
  onBorradorChange,
  onEnviar,
  onDeshacerUltimoTurno,
  onRegistrarTurnoProfundo,
  modelosCentro,
  esfuerzoModeloId,
  onSeleccionarModeloYEsfuerzo,
  onAbrirSuscripciones,
  trabajando = false,
  turnoInicioMs = null,
  modelos,
  modeloActual,
  onSeleccionarModelo,
  onRotarLey,
  vozActiva,
  onToggleVoz,
  usarMotorReal,
  onToggleMotorReal,
  pasosStreaming,
  onAbrirPaleta,
  onRelevo,
  panelDerecho,
  onCambiarPanelDerecho,
  artefacto,
  onArtefactoInstalado,
  refsNav,
  avisoNav,
  controlHumanoNav,
  onToggleControlHumanoNav,
  onEjecutarRefNav,
  onAbrirNavegadorCompleto,
  cliente,
  textareaRef,
  documentoAdjunto,
  onDocumentoAnalizado,
  onQuitarDocumentoAdjunto,
  ambitoDefecto = "privado",
  modoInterfaz = "cabina",
  misionesEnjambre = [],
  onAbrirEnjambreCompleto,
  nombreAdn = "Nyx Cósmico",
  onAbrirEstudioAdn,
  plantillaActivaId,
  ultimaSuperacion,
  onResultadoSuperacion,
  onAbrirMultipista,
  onAbrirArtefactoEnLienzo,
  sugerenciasPlantilla,
  subtituloPortada,
  artefactosGaleria,
  artefactoEmergenteActivo,
  onAbrirArtefactoId,
  onPromoverBloqueAArtefacto,
  onCambiarVersionArtefacto,
  onGuardarNuevaVersionArtefacto,
  onCerrarArtefactoEmergente,
  onOlvidarMemoria,
  onRamificarDesdeMensaje,
}: PropsVistaEstudioChat): React.JSX.Element {
  const [modoSuperacion, setModoSuperacion] = useState(false);
  const [superando, setSuperando] = useState(false);
  const [superacionLocal, setSuperacionLocal] = useState<RespuestaSuperacionV3 | null>(null);
  const [errorSuperacion, setErrorSuperacion] = useState<string | null>(null);
  const [esfuerzoNyx, setEsfuerzoNyx] = useState<NivelEsfuerzoNyx>("alto");
  const [planEsfuerzoChat, setPlanEsfuerzoChat] = useState<PlanEsfuerzoParetoClienteV3 | null>(null);
  const [velocidadNyx, setVelocidadNyx] = useState<VelocidadNyx>("profundo");

  const mapearEsfuerzoATotal = (nivel: NivelEsfuerzoNyx): NivelEsfuerzoTotalV3 =>
    nivel === "bajo"
      ? "rapido"
      : nivel === "medio"
        ? "equilibrado"
        : nivel === "maximo"
          ? "sin_limite"
          : "profundo";

  const actualizarEsfuerzoConPareto = (nuevoNivel: NivelEsfuerzoNyx): void => {
    setEsfuerzoNyx(nuevoNivel);
    if (!cliente.evaluarEsfuerzoPareto) return;
    const tokensEst = Math.max(128, Math.ceil((borrador.length + 1_200) / 4));
    void cliente
      .evaluarEsfuerzoPareto({
        nivelEsfuerzo: mapearEsfuerzoATotal(nuevoNivel),
        tokensEntrada: tokensEst,
        soloNube: true,
      })
      .then((res) => {
        if (res.ok) setPlanEsfuerzoChat(res);
      })
      .catch(() => undefined);
  };
  const [tituloLienzoEdit, setTituloLienzoEdit] = useState<string>("");
  const [acentoLienzoEdit, setAcentoLienzoEdit] = useState<string | null>(null);
  const [verAntesLienzo, setVerAntesLienzo] = useState(false);
  const [tabLienzo, setTabLienzo] = useState<"preview" | "codigo" | "diff">("preview");
  const [instalandoApp, setInstalandoApp] = useState(false);
  const [appInstaladaTexto, setAppInstaladaTexto] = useState<string | null>(null);
  const [exportandoHtml, setExportandoHtml] = useState(false);
  const [exportadoInfo, setExportadoInfo] = useState<{ readonly texto: string; readonly esError: boolean } | null>(
    null,
  );
  const [timelinesAbiertas, setTimelinesAbiertas] = useState<Readonly<Record<string, boolean>>>({});

  // Estado subida real y drag-and-drop de documentos
  const [docAdjuntoLocal, setDocAdjuntoLocal] = useState<DocumentoAnalizadoV3 | null>(null);
  const [arrastrandoArchivo, setArrastrandoArchivo] = useState(false);
  const [analizandoArchivo, setAnalizandoArchivo] = useState(false);
  const [errorAdjunto, setErrorAdjunto] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const docAdjunto = documentoAdjunto !== undefined ? documentoAdjunto : docAdjuntoLocal;

  // Estado Arena Multi-Casa en Vivo
  const [casaA, setCasaA] = useState<CasaIA>("anthropic");
  const [casaB, setCasaB] = useState<CasaIA>("google");
  const [promptArena, setPromptArena] = useState("Diseña un parser JSON seguro con 0 autoridad ambiental");
  const [duelo, setDuelo] = useState<RespuestaArenaV3 | null>(null);
  const [ganadoraVotada, setGanadoraVotada] = useState<CasaIA | null>(null);
  const [wilsonRanking, setWilsonRanking] = useState<Readonly<Record<string, number>>>({
    anthropic: 95.1,
    google: 96.2,
    openai: 94.0,
    deepseek: 93.4,
    qwen: 91.5,
    xai: 90.2,
  });
  const [animarCifras, setAnimarCifras] = useState(false);
  const [mostrarGrafoSuperacion, setMostrarGrafoSuperacion] = useState(false);
  const [ejecutandoWasmVivo, setEjecutandoWasmVivo] = useState(false);
  const [resultadoWasmVivo, setResultadoWasmVivo] = useState<ResultadoOraculoWasmV3 | null>(null);
  const [casasOrquesta, setCasasOrquesta] = useState<readonly CasaIA[]>([
    "anthropic",
    "google",
    "deepseek",
    "qwen",
  ]);
  const [lenguajeLabActivo, setLenguajeLabActivo] = useState<"python" | "javascript" | "sql">("python");
  const [codigoLabInicial, setCodigoLabInicial] = useState<string | undefined>(undefined);
  const [modoProfundo, setModoProfundo] = useState(true);
  const [modoEvolucionar, setModoEvolucionar] = useState(false);
  const [modoSwe, setModoSwe] = useState(false);
  const [modoInvestigar, setModoInvestigar] = useState(false);
  const [modoEscalera, setModoEscalera] = useState(false);
  const [razonandoProfundo, setRazonandoProfundo] = useState(false);
  const [ejecutandoEvolucion, setEjecutandoEvolucion] = useState(false);
  const [ejecutandoSwe, setEjecutandoSwe] = useState(false);
  const [investigandoStorm, setInvestigandoStorm] = useState(false);
  const [ejecutandoEscalera, setEjecutandoEscalera] = useState(false);
  const [inicioTrabajoLocalMs, setInicioTrabajoLocalMs] = useState<number | null>(null);
  const trabajandoLocal =
    razonandoProfundo ||
    investigandoStorm ||
    ejecutandoEscalera ||
    ejecutandoEvolucion ||
    ejecutandoSwe ||
    superando;
  useEffect(() => {
    if (trabajandoLocal) {
      setInicioTrabajoLocalMs((prev) => prev ?? (typeof performance !== "undefined" ? performance.now() : Date.now()));
    } else {
      setInicioTrabajoLocalMs(null);
    }
  }, [trabajandoLocal]);
  const [eventosStreamProfundo, setEventosStreamProfundo] = useState<
    readonly EventoStreamInteligenciaClienteV3[]
  >([]);
  const [ultimaPreguntaProfunda, setUltimaPreguntaProfunda] = useState<string>("");
  const [resultadoRazonamiento, setResultadoRazonamiento] =
    useState<RespuestaRazonamientoProfundoClienteV3 | null>(null);
  const [resultadoEvolucion, setResultadoEvolucion] =
    useState<ResultadoEvolucionMctsClienteV3 | null>(null);
  const [resultadoSwe, setResultadoSwe] = useState<ResultadoSweAutonomoClienteV3 | null>(null);
  const [resultadoStorm, setResultadoStorm] =
    useState<ResultadoInvestigacionStormClienteV3 | null>(null);
  const [resultadoEscalera, setResultadoEscalera] =
    useState<ResultadoEscaleraClienteV3 | null>(null);

  const alternarCasaOrquesta = (casa: CasaIA) => {
    setCasasOrquesta((prev) => {
      const existe = prev.includes(casa);
      if (existe && prev.length <= 1) {
        toast.info("Mantén al menos 1 IA activa en tu consejo");
        return prev;
      }
      const next = existe ? prev.filter((c) => c !== casa) : [...prev, casa];
      toast.success(
        existe ? `${ETIQUETA_CASA[casa]} pausada en el consejo` : `${ETIQUETA_CASA[casa]} añadida al consejo`,
      );
      return next;
    });
  };

  const abrirLaboratorioEnSplit = (
    lenguaje: "python" | "javascript" | "sql" = "python",
    codigoPrecargado?: string,
  ) => {
    setLenguajeLabActivo(lenguaje);
    setCodigoLabInicial(codigoPrecargado);
    onCambiarPanelDerecho("laboratorio");
  };

  const archivosDiff = useMemo(() => {
    try {
      return parseDiff(artefacto.diff ?? DIFF_EJEMPLO_VERIFICADO);
    } catch {
      return [];
    }
  }, [artefacto.diff]);

  const conversacionActiva = mensajes.length > 0;
  const mostrarSplit = conversacionActiva || panelDerecho !== null;

  const activarSugerenciaPortada = (sug: (typeof SUGERENCIAS_PORTADA_DESTILADAS)[number]) => {
    sonarDetent();
    if (sug.abreLaboratorio) {
      abrirLaboratorioEnSplit(sug.abreLaboratorio);
      return;
    }
    onBorradorChange(sug.prompt);
    textareaRef.current?.focus();
  };

  const lanzarDuelo = async () => {
    const limpio = promptArena.trim();
    if (!limpio) return;
    setAnimarCifras(true);
    setGanadoraVotada(null);
    try {
      const res = await cliente.lanzarArena({ mensaje: limpio, casas: [casaA, casaB] });
      if (res.ok) setDuelo(res);
    } catch {
      // Mantiene estado previo intacto
    }
  };

  const votarGanadora = async (casa: CasaIA) => {
    if (!duelo) return;
    setAnimarCifras(true);
    try {
      const res = await cliente.votarArena({ dueloId: duelo.dueloId, ganadora: casa });
      if (res.ok) {
        setGanadoraVotada(casa);
        setWilsonRanking(res.ranking);
      }
    } catch {
      // No altera ranking si falla
    }
  };

  const instalarComoApp = async () => {
    setInstalandoApp(true);
    try {
      const res = await cliente.instalarArtefacto({
        id: artefacto.id,
        titulo: artefacto.titulo,
        html: artefacto.html ?? HTML_ARTEFACTO_INICIAL,
        codigo: artefacto.codigo ?? CODIGO_ARTEFACTO_INICIAL,
        dominio: artefacto.dominio ?? "interfaz-local",
      });
      if (res.ok) {
        setAppInstaladaTexto(`Instalada como App en Esme: ${res.appInstalada.titulo}`);
        onArtefactoInstalado(res.appInstalada.titulo);
      } else {
        setAppInstaladaTexto(`No se pudo instalar: ${res.appInstalada.titulo}`);
      }
    } finally {
      setInstalandoApp(false);
    }
  };

  const exportarHtmlSeguro = async () => {
    setExportandoHtml(true);
    setExportadoInfo(null);
    try {
      const res = await cliente.exportarArtefactoSeguro({
        titulo: artefacto.titulo,
        html: artefacto.html ?? HTML_ARTEFACTO_INICIAL,
        formato: "html-aislado",
      });
      if (!res.ok) {
        setExportadoInfo({
          texto: res.error ?? "No se pudo exportar el HTML seguro.",
          esError: true,
        });
        return;
      }
      const nombreSeguro = sanearNombreArchivoDescarga(res.nombreArchivo);
      if (typeof document !== "undefined" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        let urlBlob: string | null = null;
        try {
          const blob = new Blob([res.contenidoHtmlSeguro], { type: "text/html;charset=utf-8" });
          urlBlob = URL.createObjectURL(blob);
          const enlace = document.createElement("a");
          enlace.href = urlBlob;
          enlace.download = nombreSeguro;
          if (typeof navigator === "undefined" || !/jsdom/i.test(navigator.userAgent)) {
            enlace.click();
          }
          // Diferimos la revocación para que Chrome complete la lectura del Blob antes de liberarlo
          if (typeof URL.revokeObjectURL === "function") {
            const urlARevocar = urlBlob;
            setTimeout(() => {
              try {
                URL.revokeObjectURL(urlARevocar);
              } catch {
                // Ignora si el entorno ya se desmontó
              }
            }, 1000);
          }
        } catch {
          if (urlBlob && typeof URL.revokeObjectURL === "function") {
            URL.revokeObjectURL(urlBlob);
          }
        }
      }
      setExportadoInfo({
        texto: `Exportado ${nombreSeguro} (${res.bytes} B · sha256:${res.sha256.slice(0, 16)})`,
        esError: false,
      });
    } finally {
      setExportandoHtml(false);
    }
  };

  const procesarArchivoAdjunto = async (archivo: File) => {
    setAnalizandoArchivo(true);
    setErrorAdjunto(null);
    try {
      const leido = await leerArchivoSeguroParaAnalisis(archivo);
      if (!leido.ok) {
        setErrorAdjunto(leido.error);
        return;
      }
      const res = await cliente.analizarDocumento({
        nombre: leido.nombre,
        contenidoTexto: leido.contenidoTexto,
        contenidoBase64: leido.contenidoBase64,
        ambito: ambitoDefecto,
      });
      if (!res.ok || !res.documento) {
        setErrorAdjunto(res.error ?? "No se pudo analizar el archivo en cuarentena.");
        return;
      }
      setDocAdjuntoLocal(res.documento);
      onDocumentoAnalizado?.(res.documento);
    } finally {
      setAnalizandoArchivo(false);
    }
  };

  const quitarAdjunto = () => {
    setDocAdjuntoLocal(null);
    setErrorAdjunto(null);
    onQuitarDocumentoAdjunto?.();
  };

  const superacionActiva: RespuestaSuperacionExtendidaV3 | null =
    superacionLocal ?? ultimaSuperacion ?? null;

  const sugerenciasPortadaActivas =
    !mostrarSplit &&
    borrador.length === 0 &&
    !superacionActiva &&
    !resultadoRazonamiento &&
    !resultadoStorm &&
    !resultadoEscalera &&
    !resultadoEvolucion &&
    !resultadoSwe &&
    !investigandoStorm &&
    !ejecutandoEscalera &&
    !ejecutandoEvolucion &&
    !ejecutandoSwe;

  useEffect(() => {
    if (!sugerenciasPortadaActivas) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          target.closest?.('[role="dialog"]'))
      ) {
        return;
      }
      if (e.key === "1" || e.key === "2" || e.key === "3" || e.key === "4") {
        const sug = SUGERENCIAS_PORTADA_DESTILADAS[Number(e.key) - 1];
        if (!sug) return;
        e.preventDefault();
        activarSugerenciaPortada(sug);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const nombreProveedorCorto = (prov: "anthropic" | "google" | "deepseek" | "openai"): string => {
    if (prov === "anthropic") return "Claude";
    if (prov === "google") return "Gemini";
    if (prov === "deepseek") return "DeepSeek";
    return "ChatGPT";
  };

  const formatearNotaEs = (nota: number): string =>
    (Number.isFinite(nota) ? nota : 0).toFixed(1).replace(".", ",");

  const segmentarRespuestaEditorial = (texto: string): {
    readonly cabecera: string;
    readonly puntos: readonly { readonly indice: string; readonly cuerpo: string }[];
  } => {
    const limpio = texto.trim();
    const partes = limpio.split(/\s+(?=[1-6]\.\s+)/);
    if (partes.length <= 1) {
      return { cabecera: limpio, puntos: [] };
    }
    const [cabecera = "", ...resto] = partes;
    const puntos = resto
      .map((bloque) => {
        const m = /^([1-6])\.\s+([\s\S]+)$/.exec(bloque.trim());
        return m ? { indice: m[1]!, cuerpo: m[2]!.trim() } : { indice: "•", cuerpo: bloque.trim() };
      })
      .filter((p) => p.cuerpo.length > 0);
    return { cabecera: cabecera.replace(/:\s*$/, ""), puntos };
  };

  const ejecutarPruebaWasmVivo = async () => {
    if (!cliente.ejecutarOraculoWasm) return;
    setEjecutandoWasmVivo(true);
    try {
      const res = await cliente.ejecutarOraculoWasm({
        archivos: {
          "calculo.js": "export const evaluarBalance = (a, b, c) => (a + b + c) / 4;",
          "main.js":
            'import { evaluarBalance } from "./calculo.js"; globalThis.__ESME_RESULT = { promedio: evaluarBalance(420, 380, 200), sinFugas: typeof globalThis.process === "undefined" };',
        },
        entrada: "main.js",
        pruebas: [
          { nombre: "balance-exacto", codigo: "globalThis.__ESME_RESULT.promedio === 250" },
          { nombre: "aislamiento-wasm", codigo: "globalThis.__ESME_RESULT.sinFugas === true" },
        ],
      });
      setResultadoWasmVivo(res);
    } finally {
      setEjecutandoWasmVivo(false);
    }
  };

  const ultimoMensajeUsuario = useMemo(() => {
    for (let i = mensajes.length - 1; i >= 0; i--) {
      if (mensajes[i]?.rol === "usuario" && mensajes[i]?.texto.trim()) {
        return mensajes[i]!.texto.trim();
      }
    }
    return "";
  }, [mensajes]);

  const ejecutarSuperacionDesdeEstudio = async (textoOpcional?: string) => {
    const objetivo =
      textoOpcional?.trim() ||
      borrador.trim() ||
      (docAdjunto ? `Analiza el documento adjunto ${docAdjunto.nombre}` : "") ||
      ultimoMensajeUsuario;
    if (!objetivo) {
      setErrorSuperacion("Escribe primero una instrucción para superarla entre varias IAs.");
      textareaRef.current?.focus();
      return;
    }
    setSuperando(true);
    setErrorSuperacion(null);
    setAnimarCifras(true);
    try {
      const res = await cliente.ejecutarSuperacion({
        mensaje: objetivo,
        usarMotoresReales: usarMotorReal,
        plantillaId: plantillaActivaId,
      });
      if (!res.ok) {
        setErrorSuperacion(res.error ?? "No se pudo completar el ciclo de superación.");
        return;
      }
      setSuperacionLocal(res);
      onResultadoSuperacion?.(res);
      if (borrador.trim()) {
        onBorradorChange("");
      }
      setDocAdjuntoLocal(null);
    } catch {
      setErrorSuperacion("Error de comunicación al ejecutar el ciclo de superación.");
    } finally {
      setSuperando(false);
    }
  };

  const ejecutarRazonamientoProfundoDesdeEstudio = async (textoOpcional?: string) => {
    if (!cliente.razonarProfundo && !cliente.razonarProfundoStream) return;
    const pregunta = textoOpcional?.trim() || borrador.trim();
    if (!pregunta) return;
    const t0Prof = typeof performance !== "undefined" ? performance.now() : Date.now();
    setRazonandoProfundo(true);
    setEventosStreamProfundo([]);
    setErrorSuperacion(null);
    setUltimaPreguntaProfunda(pregunta);
    try {
      const req = {
        pregunta,
        ejecutarCodigo: true,
        buscarWeb: true,
        usarMotoresReales: usarMotorReal,
      };
      const res = cliente.razonarProfundoStream
        ? await cliente.razonarProfundoStream(req, (ev) => {
            setEventosStreamProfundo((prev) => [...prev.slice(-7), ev]);
          })
        : await cliente.razonarProfundo!(req);
      if (!res.ok) {
        setErrorSuperacion(res.error ?? "No se pudo completar el razonamiento profundo.");
        return;
      }
      setResultadoRazonamiento(res);
      const tFinProf = typeof performance !== "undefined" ? performance.now() : Date.now();
      onRegistrarTurnoProfundo?.(pregunta, res.respuestaMarkdown, {
        reciboSha256: res.reciboSha256,
        verificadoEnSandbox: Boolean(res.evidenciaEjecutable?.ejecutado && res.evidenciaEjecutable?.ok),
        duracionMs: Math.max(1, Math.round(tFinProf - t0Prof)),
      });
      if (borrador.trim()) onBorradorChange("");
      setDocAdjuntoLocal(null);
    } catch {
      setErrorSuperacion("Error de comunicación al ejecutar el razonamiento profundo.");
    } finally {
      setRazonandoProfundo(false);
    }
  };

  const abrirArtefactoInteractivoEnLienzo = (art: {
    readonly id?: string;
    readonly titulo: string;
    readonly html: string;
    readonly vistaUrl?: string;
    readonly veredictoDominio?: string;
  }) => {
    if (onAbrirArtefactoEnLienzo) {
      onAbrirArtefactoEnLienzo({
        id: art.id ?? `art-vivo-${Date.now()}`,
        titulo: art.titulo,
        html: art.html,
        vistaUrl: art.vistaUrl,
        veredictoDominio: art.veredictoDominio ?? "CSP per-nonce · 0 red externa",
      });
    } else {
      onCambiarPanelDerecho("lienzo");
    }
  };

  const ejecutarEvolucionDesdeEstudio = async (textoOpcional?: string) => {
    if (!cliente.ejecutarEvolucionMcts) return;
    const pregunta = textoOpcional?.trim() || borrador.trim();
    if (!pregunta) return;
    setEjecutandoEvolucion(true);
    setErrorSuperacion(null);
    setUltimaPreguntaProfunda(pregunta);
    try {
      const res = await cliente.ejecutarEvolucionMcts({ pregunta, generaciones: 3 });
      if (!res.ok) {
        setErrorSuperacion(res.error ?? "No se pudo completar la evolución AlphaEvolve MCTS.");
        return;
      }
      setResultadoEvolucion(res);
      setResultadoSwe(null);
      setResultadoRazonamiento(null);
      setResultadoStorm(null);
      setResultadoEscalera(null);
      sonarPulsoEvolucion();
      if (borrador.trim()) onBorradorChange("");
      setDocAdjuntoLocal(null);
    } catch {
      setErrorSuperacion("Error de comunicación al ejecutar evolución MCTS en Rust.");
    } finally {
      setEjecutandoEvolucion(false);
    }
  };

  const ejecutarSweDesdeEstudio = async (textoOpcional?: string) => {
    if (!cliente.ejecutarSweAutonomo) return;
    const tarea = textoOpcional?.trim() || borrador.trim();
    if (!tarea) return;
    setEjecutandoSwe(true);
    setErrorSuperacion(null);
    setUltimaPreguntaProfunda(tarea);
    try {
      const res = await cliente.ejecutarSweAutonomo({ tarea });
      if (!res.ok) {
        setErrorSuperacion(res.error ?? "No se pudo completar el Agente SWE multiarchivo.");
        return;
      }
      setResultadoSwe(res);
      setResultadoEvolucion(null);
      setResultadoRazonamiento(null);
      setResultadoStorm(null);
      setResultadoEscalera(null);
      sonarSelloVerificado();
      if (borrador.trim()) onBorradorChange("");
      setDocAdjuntoLocal(null);
    } catch {
      setErrorSuperacion("Error de comunicación al ejecutar el Agente SWE multiarchivo.");
    } finally {
      setEjecutandoSwe(false);
    }
  };

  const ejecutarInvestigacionStormDesdeEstudio = async (textoOpcional?: string) => {
    if (!cliente.investigarStorm) return;
    const tema = textoOpcional?.trim() || borrador.trim();
    if (!tema) return;
    setInvestigandoStorm(true);
    setErrorSuperacion(null);
    setUltimaPreguntaProfunda(tema);
    try {
      const res = await cliente.investigarStorm({ tema, buscarWeb: true });
      if (!res.ok) {
        setErrorSuperacion(res.error ?? "No se pudo completar la investigación Co-STORM.");
        return;
      }
      setResultadoStorm(res);
      setResultadoRazonamiento(null);
      setResultadoEscalera(null);
      setResultadoEvolucion(null);
      sonarSelloVerificado();
      if (borrador.trim()) onBorradorChange("");
      setDocAdjuntoLocal(null);
    } catch {
      setErrorSuperacion("Error de comunicación al ejecutar investigación Co-STORM.");
    } finally {
      setInvestigandoStorm(false);
    }
  };

  const ejecutarEscaleraDesdeEstudio = async (textoOpcional?: string) => {
    if (!cliente.ejecutarEscalera) return;
    const pregunta = textoOpcional?.trim() || borrador.trim();
    if (!pregunta) return;
    setEjecutandoEscalera(true);
    setErrorSuperacion(null);
    setUltimaPreguntaProfunda(pregunta);
    try {
      const res = await cliente.ejecutarEscalera({ pregunta, forzarBestOfN: true });
      if (!res.ok) {
        setErrorSuperacion(res.error ?? "No se pudo completar la Escalera verificada.");
        return;
      }
      setResultadoEscalera(res);
      setResultadoRazonamiento(null);
      setResultadoStorm(null);
      setResultadoEvolucion(null);
      sonarSelloVerificado();
      if (borrador.trim()) onBorradorChange("");
      setDocAdjuntoLocal(null);
    } catch {
      setErrorSuperacion("Error de comunicación al ejecutar la Escalera verificada.");
    } finally {
      setEjecutandoEscalera(false);
    }
  };

  const enviarDesdeComposer = () => {
    if (modoSuperacion && (borrador.trim() || docAdjunto)) {
      void ejecutarSuperacionDesdeEstudio();
      return;
    }
    if (docAdjunto) {
      if (!borrador.trim()) {
        onEnviar(`Analiza el documento adjunto ${docAdjunto.nombre}`);
      } else {
        onEnviar();
      }
      setDocAdjuntoLocal(null);
      return;
    }
    if (modoSwe && borrador.trim() && cliente.ejecutarSweAutonomo) {
      void ejecutarSweDesdeEstudio();
      return;
    }
    if (modoEvolucionar && borrador.trim() && cliente.ejecutarEvolucionMcts) {
      void ejecutarEvolucionDesdeEstudio();
      return;
    }
    if (modoInvestigar && borrador.trim() && cliente.investigarStorm) {
      void ejecutarInvestigacionStormDesdeEstudio();
      return;
    }
    if (modoEscalera && borrador.trim() && cliente.ejecutarEscalera) {
      void ejecutarEscaleraDesdeEstudio();
      return;
    }
    if (modoProfundo && borrador.trim() && (cliente.razonarProfundoStream || cliente.razonarProfundo)) {
      setResultadoStorm(null);
      setResultadoEscalera(null);
      setResultadoEvolucion(null);
      setResultadoSwe(null);
      void ejecutarRazonamientoProfundoDesdeEstudio();
      return;
    }
    onEnviar();
    setDocAdjuntoLocal(null);
  };

  const bloqueSuperacionEditorial = (superacionActiva || errorSuperacion) && (
    <div className="w-full space-y-4">
      {errorSuperacion && (
        <div
          data-testid="superacion-error"
          role="alert"
          className="flex items-center justify-between gap-3 border-y py-3 text-[13px]"
          style={{ borderColor: pal.alerta, color: pal.alerta }}
        >
          <span>{errorSuperacion}</span>
          <button
            type="button"
            onClick={() => setErrorSuperacion(null)}
            aria-label="Cerrar aviso de superación"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {superacionActiva && (() => {
        const respuestaEstructurada = segmentarRespuestaEditorial(superacionActiva.respuestaSuperada);
        const proveedoresParticipantes = Array.from(
          new Set(superacionActiva.pistas.map((p) => p.proveedor)),
        );
        return (
        <section
          data-testid="panel-superacion-resultado"
          aria-label="Resultado de superación con varias IAs"
          className="esme-superficie-nivel-dios space-y-5 rounded-2xl border p-5 text-left sm:p-6"
          style={{
            borderColor: pal.lineaFuerte,
            backgroundColor: pal.fondoPanel,
            boxShadow: pal.sombraPanel,
          }}
        >
          {/* Cabecera protagonista: Veredicto + Proveedores SVG reales + Salto animado */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4" style={{ borderColor: pal.linea }}>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="esme-editorial text-[24px] font-medium leading-tight tracking-[-0.02em]" style={{ color: pal.tinta }}>
                  Respuesta superada con varias IAs
                </h2>
                {superacionActiva.oraculoEjecucion && (
                  <span
                    data-testid="superacion-oraculo-badge"
                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium"
                    style={{
                      borderColor:
                        superacionActiva.oraculoEjecucion.ejecutado &&
                        superacionActiva.oraculoEjecucion.pruebasPasadas ===
                          superacionActiva.oraculoEjecucion.pruebasCorridas
                          ? pal.exito
                          : pal.aviso,
                      color:
                        superacionActiva.oraculoEjecucion.ejecutado &&
                        superacionActiva.oraculoEjecucion.pruebasPasadas ===
                          superacionActiva.oraculoEjecucion.pruebasCorridas
                          ? pal.exito
                          : pal.aviso,
                    }}
                  >
                    <CheckCircle2 className="size-3.5" />
                    <span>
                      {superacionActiva.oraculoEjecucion.pruebasCorridas > 0
                        ? `Comprobado en caja aislada · ${superacionActiva.oraculoEjecucion.pruebasPasadas}/${superacionActiva.oraculoEjecucion.pruebasCorridas} pruebas`
                        : "Invariantes comprobadas en caja aislada"}
                    </span>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ color: pal.tintaSecundaria }}>
                {proveedoresParticipantes.map((prov) => (
                  <InsigniaProveedorReal
                    key={prov}
                    casa={prov}
                    pal={pal}
                    compacto
                    estado={prov === superacionActiva.criticaJuezAjeno.proveedorJuez ? "juez" : "activo"}
                    rol={prov === superacionActiva.criticaJuezAjeno.proveedorJuez ? "Juez ajeno" : undefined}
                  />
                ))}
                <span className="inline-flex items-center gap-1 text-[12px]" style={{ color: pal.exito }}>
                  <ShieldCheck className="size-3.5" />
                  <span>Crítica ajena por {nombreProveedorCorto(superacionActiva.criticaJuezAjeno.proveedorJuez)} · Recibo comprobado</span>
                </span>
              </div>
            </div>

            <div className="flex flex-col items-end gap-1">
              <span className="text-[11px] font-medium" style={{ color: pal.tintaSuave }}>
                Salto tras crítica ajena
              </span>
              <div
                data-testid="superacion-salto-calidad"
                className="esme-tabular inline-flex items-baseline gap-1.5 font-mono text-[24px] font-semibold leading-none"
                style={{ color: pal.exito }}
              >
                <span style={{ color: pal.tintaSuave, fontSize: 17 }}>
                  {formatearNotaEs(superacionActiva.criticaJuezAjeno.puntuacionInicial)}
                </span>{" "}
                <span aria-hidden="true">→</span>{" "}
                <span>{formatearNotaEs(superacionActiva.criticaJuezAjeno.puntuacionSuperada)}</span>
              </div>
            </div>
          </div>

          {/* Barra de acciones de alto valor: Comprobar WASM en vivo · Grafo interactivo · Lienzo · Multipista */}
          <div className="flex flex-wrap items-center gap-2">
            {cliente.ejecutarOraculoWasm && (
              <button
                type="button"
                data-testid="btn-ejecutar-wasm-vivo"
                disabled={ejecutandoWasmVivo}
                onClick={() => void ejecutarPruebaWasmVivo()}
                className="esme-micro-eleva inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12.5px] font-medium disabled:opacity-60"
                style={{
                  borderColor: resultadoWasmVivo?.ok ? pal.exito : pal.lineaFuerte,
                  backgroundColor: pal.fondoHover,
                  color: pal.tinta,
                }}
              >
                <Play className="size-3.5" style={{ color: pal.exito }} />
                <span>{ejecutandoWasmVivo ? "Ejecutando en caja aislada..." : "Comprobar prueba en vivo"}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="btn-toggle-grafo-superacion"
              onClick={() => setMostrarGrafoSuperacion((v) => !v)}
              className="esme-micro-eleva inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12.5px] font-medium"
              style={{
                borderColor: mostrarGrafoSuperacion ? pal.acento : pal.lineaFuerte,
                backgroundColor: mostrarGrafoSuperacion ? pal.acentoSuave : "transparent",
                color: mostrarGrafoSuperacion ? pal.acentoTexto : pal.tinta,
              }}
            >
              <Network className="size-3.5" style={{ color: pal.acentoTexto }} />
              <span>{mostrarGrafoSuperacion ? "Ocultar grafo" : "Ver grafo de trabajo"}</span>
            </button>

            {superacionActiva.artefactoA2ui && (
              <button
                type="button"
                data-testid="btn-abrir-lienzo-superacion"
                onClick={() => {
                  const art = superacionActiva.artefactoA2ui;
                  if (!art) return;
                  onAbrirArtefactoEnLienzo?.(art);
                  onCambiarPanelDerecho("lienzo");
                }}
                className="esme-micro-eleva inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12.5px] font-medium"
                style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
              >
                <Code2 className="size-3.5" style={{ color: pal.acentoTexto }} />
                <span>Abrir vista interactiva en Lienzo</span>
              </button>
            )}

            {onAbrirMultipista && (
              <button
                type="button"
                data-testid="btn-ver-en-multipista"
                onClick={() => onAbrirMultipista(superacionActiva)}
                className="esme-micro-eleva ml-auto inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-semibold"
                style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
              >
                <Layers className="size-3.5" />
                <span>Ver en Estudio Multipista</span>
                <ArrowRight className="size-3.5" />
              </button>
            )}
          </div>

          {/* Resultado en vivo de la caja aislada multi-archivo */}
          {resultadoWasmVivo && (
            <div
              data-testid="superacion-wasm-resultado-vivo"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-[12.5px]"
              style={{
                borderColor: resultadoWasmVivo.ok ? pal.exito : pal.alerta,
                backgroundColor: pal.esClaro ? "rgba(15,118,110,0.06)" : "rgba(52,211,153,0.08)",
                color: pal.tinta,
              }}
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <Cpu className="size-4" style={{ color: resultadoWasmVivo.ok ? pal.exito : pal.alerta }} />
                <span>
                  {resultadoWasmVivo.ok
                    ? `Prueba comprobada en caja aislada · ${resultadoWasmVivo.pruebasPasadas}/${resultadoWasmVivo.pruebasCorridas} aprobadas`
                    : `Prueba detenida de forma segura (${resultadoWasmVivo.error ?? "bloqueo"})`}
                </span>
              </span>
              <span className="esme-tabular font-mono text-[11.5px]" style={{ color: pal.tintaSecundaria }}>
                {resultadoWasmVivo.duracionMs} ms · {Math.max(1, Math.round(resultadoWasmVivo.memoriaPicoBytes / 1024))} KB memoria aislada · {resultadoWasmVivo.archivosVerificados.length} archivo(s)
              </span>
            </div>
          )}

          {/* Grafo interactivo @xyflow/react bajo demanda */}
          {mostrarGrafoSuperacion && (
            <Suspense
              fallback={
                <div className="rounded-xl border px-4 py-6 text-center text-[12.5px]" style={{ borderColor: pal.linea, color: pal.tintaSuave }}>
                  Cargando mapa de trabajo...
                </div>
              }
            >
              <GrafoTopologiaViva
                pal={pal}
                modo="superacion"
                superacion={superacionActiva}
                alturaPx={290}
              />
            </Suspense>
          )}

          {/* Bloque Generativo Rico R24: Anillo Radial + NumberFlow + Markdown GFM + Debate Mentes + Recharts Radar */}
          <Suspense
            fallback={
              <div className="rounded-xl border px-4 py-4 text-center text-[12px]" style={{ borderColor: pal.linea, color: pal.tintaSuave }}>
                Preparando vista generativa...
              </div>
            }
          >
            <BloqueRespuestaGenerativa
              superacion={superacionActiva}
              pal={pal}
              onAbrirLaboratorio={(lang) => abrirLaboratorioEnSplit(lang ?? "python")}
              onAbrirGrafo={() => setMostrarGrafoSuperacion(true)}
            />
          </Suspense>

          {/* Síntesis superada estructurada (cero muro plano de texto) */}
          <div data-testid="superacion-respuesta" className="space-y-3.5">
            <p
              className="max-w-[68ch] border-l-2 pl-3.5 text-[15px] font-medium leading-[1.62]"
              style={{ borderColor: pal.acento, color: pal.tinta }}
            >
              {respuestaEstructurada.cabecera}
            </p>
            {respuestaEstructurada.puntos.length > 0 && (
              <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {respuestaEstructurada.puntos.map((pt, i) => (
                  <li
                    key={`pt-${i}`}
                    className="flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13.5px] leading-[1.58]"
                    style={{
                      borderColor: pal.linea,
                      backgroundColor: pal.esClaro ? "rgba(255,255,255,0.58)" : "rgba(255,255,255,0.03)",
                      color: pal.tintaSecundaria,
                    }}
                  >
                    <span
                      className="esme-tabular mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold"
                      style={{ backgroundColor: pal.acentoSuave, color: pal.acentoTexto }}
                    >
                      {pt.indice}
                    </span>
                    <span style={{ color: pal.tinta }}>{pt.cuerpo}</span>
                  </li>
                ))}
              </ol>
            )}
            {superacionActiva.objetivoAmpliado && (
              <p className="max-w-[68ch] text-[12.5px] leading-relaxed" style={{ color: pal.tintaSuave }}>
                Enfoque ampliado: {superacionActiva.objetivoAmpliado}
              </p>
            )}
          </div>

          {/* Memoria consultada */}
          <div data-testid="superacion-memoria" className="space-y-2 border-t pt-4" style={{ borderColor: pal.linea }}>
            <h3 className="flex items-center gap-1.5 text-[14px] font-semibold" style={{ color: pal.tinta }}>
              <Brain className="size-4" style={{ color: pal.acentoTexto }} />
              <span>Memoria consultada</span>
            </h3>
            <ul className="space-y-1 text-[13px]" style={{ color: pal.tintaSecundaria }}>
              {superacionActiva.recuerdosAplicados.map((rec, idx) => (
                <li key={`rec-${idx}`} className="flex items-start gap-2">
                  <Check className="mt-0.5 size-3.5 shrink-0" style={{ color: pal.exito }} />
                  <span>{rec}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Coincidencias, discrepancias resueltas y crítica del juez ajeno */}
          <div
            data-testid="superacion-contraste"
            className="grid grid-cols-1 gap-5 border-t pt-4 sm:grid-cols-2"
            style={{ borderColor: pal.linea }}
          >
            <div className="space-y-2">
              <h3 className="text-[14px] font-semibold" style={{ color: pal.tinta }}>
                Coincidencias y discrepancias
              </h3>
              <ul className="space-y-1.5 text-[13px]" style={{ color: pal.tintaSecundaria }}>
                {superacionActiva.coincidencias.map((c, idx) => (
                  <li key={`coinc-${idx}`} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" style={{ color: pal.exito }} />
                    <span>{c}</span>
                  </li>
                ))}
                {superacionActiva.discrepanciasResueltas.map((d, idx) => (
                  <li key={`disc-${idx}`} className="flex items-start gap-2">
                    <GitCompare className="mt-0.5 size-3.5 shrink-0" style={{ color: pal.acentoTexto }} />
                    <span>{d}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2 border-t pt-3 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0" style={{ borderColor: pal.linea }}>
              <h3 className="text-[14px] font-semibold" style={{ color: pal.tinta }}>
                Corregido por el juez ajeno
              </h3>
              <ul className="space-y-1.5 text-[13px]" style={{ color: pal.tintaSecundaria }}>
                {superacionActiva.criticaJuezAjeno.debilidadesCazadas.map((deb, idx) => (
                  <li key={`deb-${idx}`} className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" style={{ color: pal.aviso }} />
                    <span>{deb}</span>
                  </li>
                ))}
                {superacionActiva.criticaJuezAjeno.mejorasAplicadas.map((mej, idx) => (
                  <li key={`mej-${idx}`} className="flex items-start gap-2">
                    <Sparkles className="mt-0.5 size-3.5 shrink-0" style={{ color: pal.exito }} />
                    <span>{mej}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Lección aprendida en Memoria */}
          <div
            data-testid="superacion-leccion"
            className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[13px]"
            style={{ borderColor: pal.linea }}
          >
            <span style={{ color: pal.tintaSecundaria }}>
              <strong style={{ color: pal.tinta }}>Lección aprendida en Memoria:</strong>{" "}
              {superacionActiva.leccionGuardadaEnMemoria}
            </span>
          </div>

          {/* Detalles técnicos plegados (recibo SHA-256, tiempos y pistas crudas) */}
          <details
            data-testid="superacion-detalles-tecnicos"
            className="border-t pt-3 text-[12px]"
            style={{ borderColor: pal.linea, color: pal.tintaSuave }}
          >
            <summary className="inline-flex cursor-pointer items-center gap-1.5 font-medium" style={{ color: pal.tintaSecundaria }}>
              <ChevronDown className="size-3.5" />
              <span>Detalles técnicos</span>
            </summary>
            <div className="mt-2.5 space-y-1.5 font-mono text-[11.5px]">
              <div>
                Ciclo: {superacionActiva.cicloId} · Duración: {superacionActiva.duracionTotalMs} ms
              </div>
              <div>Recibo SHA-256: {superacionActiva.reciboSha256}</div>
              {superacionActiva.oraculoEjecucion && (
                <div>
                  Oráculo ({superacionActiva.oraculoEjecucion.modo}):{" "}
                  {superacionActiva.oraculoEjecucion.pruebasPasadas}/
                  {superacionActiva.oraculoEjecucion.pruebasCorridas} —{" "}
                  {superacionActiva.oraculoEjecucion.resumen}
                </div>
              )}
              <div className="space-y-1 pt-1">
                {superacionActiva.pistas.map((pista, idx) => (
                  <div key={`pista-${idx}`}>
                    {pista.proveedor} [{pista.rol} · {pista.tipoTramo}] {pista.inicioMs}–{pista.finMs} ms: {pista.hallazgoClave}
                  </div>
                ))}
              </div>
            </div>
          </details>
        </section>
        );
      })()}
    </div>
  );

  const esSimple = modoInterfaz === "simple";
  const puedeEnviar = Boolean(borrador.trim() || docAdjunto);

  const composer = (
    <div
      data-testid="barra-composer"
      data-activo={modoSuperacion || superando || puedeEnviar ? "true" : "false"}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--esme-mx", `${Math.round(e.clientX - rect.left)}px`);
        e.currentTarget.style.setProperty("--esme-my", `${Math.round(e.clientY - rect.top)}px`);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setArrastrandoArchivo(true);
      }}
      onDragLeave={() => setArrastrandoArchivo(false)}
      onDrop={(e) => {
        e.preventDefault();
        setArrastrandoArchivo(false);
        const archivo = e.dataTransfer?.files?.[0];
        if (archivo) void procesarArchivoAdjunto(archivo);
      }}
      data-trabajando={
        superando ||
        razonandoProfundo ||
        ejecutandoEvolucion ||
        ejecutandoSwe ||
        investigandoStorm ||
        ejecutandoEscalera
          ? "true"
          : "false"
      }
      className="esme-barco-comando relative w-full rounded-[22px] border transition-colors"
      style={{
        backgroundColor: pal.fondoComposer,
        borderColor: arrastrandoArchivo ? pal.acento : pal.lineaFuerte,
        boxShadow: pal.sombraComposer,
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        data-testid="chat-file-input"
        accept={ACCEPT_DOCUMENTOS_V3}
        className="hidden"
        onChange={(e) => {
          const archivo = e.target.files?.[0];
          e.target.value = "";
          if (archivo) void procesarArchivoAdjunto(archivo);
        }}
      />

      {(docAdjunto || analizandoArchivo || errorAdjunto || arrastrandoArchivo) && (
        <div className="space-y-1.5 border-b px-4 py-2" style={{ borderColor: pal.linea }}>
          {arrastrandoArchivo && (
            <p className="text-[12.5px] font-medium" style={{ color: pal.acentoTexto }}>
              Suelta el archivo aquí para analizarlo en cuarentena automática
            </p>
          )}
          {analizandoArchivo && (
            <p className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
              Analizando archivo en cuarentena...
            </p>
          )}
          {errorAdjunto && (
            <p data-testid="chat-doc-error" role="alert" className="text-[12.5px]" style={{ color: pal.alerta }}>
              {errorAdjunto}
            </p>
          )}
          {docAdjunto && (
            <div
              data-testid="chat-doc-adjunto"
              className="flex items-center justify-between gap-2 text-[12.5px]"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <FileText className="size-3.5 shrink-0" strokeWidth={1.75} style={{ color: pal.acentoTexto }} />
                <span className="truncate font-medium" style={{ color: pal.tinta }}>
                  {docAdjunto.nombre}
                </span>
                <span className="truncate text-[12px]" style={{ color: pal.tintaSecundaria }}>
                  {docAdjunto.resumen}
                </span>
                {docAdjunto.cuarentenaLimpia ? (
                  <span className="inline-flex items-center gap-1 text-[11.5px]" style={{ color: pal.exito }}>
                    <ShieldCheck className="size-3" strokeWidth={1.8} />
                    <span>Cuarentena limpia</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11.5px]" style={{ color: pal.alerta }}>
                    <AlertTriangle className="size-3" strokeWidth={1.8} />
                    <span>
                      {docAdjunto.alertasInyeccion}{" "}
                      {docAdjunto.alertasInyeccion === 1 ? "alerta" : "alertas"}
                    </span>
                  </span>
                )}
              </div>
              <button
                type="button"
                data-testid="chat-doc-quitar"
                onClick={quitarAdjunto}
                aria-label="Quitar archivo adjunto"
                className="shrink-0 rounded-md p-1 transition-opacity hover:opacity-100"
                style={{ color: pal.tintaSuave }}
              >
                <X className="size-3.5" strokeWidth={1.8} />
              </button>
            </div>
          )}
        </div>
      )}

      <CapsulaVozNatural
        abierta={vozActiva}
        cliente={cliente}
        pal={pal}
        onInsertarTexto={(textoLimpio) => onBorradorChange(textoLimpio)}
        onEnviarTexto={(textoLimpio) => {
          onBorradorChange("");
          onEnviar(textoLimpio);
        }}
        onCerrar={() => {
          if (vozActiva) onToggleVoz();
        }}
      />

      <div className="px-4 pt-3.5 pb-2">
        <textarea
          ref={textareaRef}
          rows={conversacionActiva ? 2 : 3}
          value={borrador}
          onChange={(e) => onBorradorChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              enviarDesdeComposer();
            }
          }}
          aria-label="Escribe una instrucción para Esme"
          placeholder={
            esSimple
              ? "Escribe qué necesitas o arrastra un documento aquí..."
              : "Describe una tarea o pregunta lo que sea..."
          }
          className="w-full resize-none bg-transparent text-[15px] leading-relaxed outline-none placeholder:opacity-60"
          style={{ color: pal.tinta }}
        />
        {/* Resaltado semántico inline de tokens (@archivo, /comando, #modelo, $skill) */}
        {(() => {
          const tokens = borrador.match(/(?:^|\s)([@/#$][a-zA-Z0-9._-]{2,})/g)?.map((t) => t.trim()) ?? [];
          if (tokens.length === 0) return null;
          return (
            <div data-testid="composer-tokens-vivos" className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {Array.from(new Set(tokens)).slice(0, 6).map((tok) => {
                const pref = tok[0];
                const col =
                  pref === "@"
                    ? pal.acento
                    : pref === "/"
                      ? pal.exito
                      : pref === "$"
                        ? pal.aviso
                        : pal.acentoSecundario;
                return (
                  <span
                    key={tok}
                    className="esme-mono-dato inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      borderColor: `${col}66`,
                      backgroundColor: `${col}1c`,
                      color: col,
                    }}
                  >
                    {tok}
                  </span>
                );
              })}
            </div>
          );
        })()}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 px-3 pt-1 pb-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="chat-adjuntar-boton"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Adjuntar archivo para analizar"
            title="Adjuntar archivo"
            className="inline-flex size-7 items-center justify-center rounded-lg transition-colors hover:opacity-85"
            style={{ color: pal.tintaSecundaria }}
          >
            <Plus className="size-4" strokeWidth={1.75} />
          </button>

          {/* Ronda 34: Selector de Modelo protagonista visible directamente en la barra del compositor */}
          <SelectorModeloNyx
            modelosCentro={modelosCentro}
            modelos={modelos}
            modeloId={modeloActual.id}
            esfuerzoModeloId={esfuerzoModeloId}
            esfuerzo={esfuerzoNyx}
            velocidad={velocidadNyx}
            paleta={pal}
            abrirHaciaAbajo={!mostrarSplit}
            onSeleccionarModeloYEsfuerzo={onSeleccionarModeloYEsfuerzo}
            onCambiarModelo={onSeleccionarModelo}
            onCambiarEsfuerzo={actualizarEsfuerzoConPareto}
            onCambiarVelocidad={setVelocidadNyx}
            onAbrirSuscripciones={onAbrirSuscripciones}
          />

          {/* Ronda 34: Modos especializados agrupados en popover limpio (siempre en DOM para 0 regresiones) */}
          <details data-testid="selector-modo-trabajo" className="relative">
            <summary
              className="esme-control-tactil inline-flex h-8 cursor-pointer list-none items-center gap-1.5 rounded-xl border px-2.5 text-[12px] font-medium transition-colors [&::-webkit-details-marker]:hidden"
              style={{
                borderColor: pal.linea,
                backgroundColor:
                  modoProfundo || modoEvolucionar || modoSwe || modoInvestigar || modoEscalera || modoSuperacion
                    ? pal.fondoHover
                    : "transparent",
                color: pal.tintaSecundaria,
              }}
            >
              <Brain className="size-3.5" strokeWidth={1.75} style={{ color: pal.acentoTexto }} />
              <span>
                {razonandoProfundo
                  ? "Razonando..."
                  : ejecutandoEvolucion
                    ? "MCTS..."
                    : ejecutandoSwe
                      ? "SWE..."
                      : investigandoStorm
                        ? "Storm..."
                        : ejecutandoEscalera
                          ? "Escala..."
                          : modoSwe
                            ? "SWE"
                            : modoEvolucionar
                              ? "MCTS"
                              : modoInvestigar
                                ? "Storm"
                                : modoEscalera
                                  ? "Escala"
                                  : modoSuperacion
                                    ? "Multi-IA"
                                    : modoProfundo
                                      ? "Profundo"
                                      : "Chat"}
              </span>
              <ChevronDown className="size-3 opacity-70" />
            </summary>

            <div
              data-testid="selector-modo-trabajo-popover"
              className={`esme-hoja-editorial absolute left-0 z-30 w-[264px] space-y-1 rounded-2xl border p-2 text-left ${
                mostrarSplit ? "bottom-full mb-2" : "top-full mt-2"
              }`}
              style={{
                position: "absolute",
                backgroundColor: pal.fondoMenu,
                borderColor: pal.lineaFuerte,
                boxShadow: pal.sombraComposer,
              }}
            >
              <p className="px-2 py-1 text-[11px] font-medium" style={{ color: pal.tintaSuave }}>
                Modo de trabajo
              </p>
              <button
                type="button"
                role="switch"
                aria-checked={modoProfundo}
                data-testid="toggle-razonamiento-profundo"
                onClick={() => {
                  sonarDetent();
                  setModoProfundo((v) => {
                    const next = !v;
                    if (next) {
                      setModoEvolucionar(false);
                      setModoSwe(false);
                      setModoSuperacion(false);
                      setModoInvestigar(false);
                      setModoEscalera(false);
                    }
                    return next;
                  });
                }}
                title="Razonamiento profundo verificable: ejecuta código Python/JS/SQL real y consulta fuentes citables"
                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[12px] font-medium transition-colors"
                style={{
                  backgroundColor: modoProfundo ? pal.fondoActivo : "transparent",
                  color: modoProfundo ? pal.tinta : pal.tintaSecundaria,
                }}
              >
                <span className="inline-flex items-center gap-2">
                  <Brain className="size-3.5" strokeWidth={1.75} />
                  <span>{razonandoProfundo ? "Razonando..." : "Profundo"}</span>
                </span>
                <span className="text-[10.5px]" style={{ color: modoProfundo ? pal.exito : pal.tintaSuave }}>
                  {modoProfundo ? "Activo" : ""}
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={modoEvolucionar}
                data-testid="toggle-evolucion-mcts"
                onClick={() => {
                  sonarDetent();
                  setModoEvolucionar((v) => {
                    const next = !v;
                    if (next) {
                      setModoProfundo(false);
                      setModoSwe(false);
                      setModoSuperacion(false);
                      setModoInvestigar(false);
                      setModoEscalera(false);
                    }
                    return next;
                  });
                }}
                title="AlphaEvolve MCTS sobre Núcleo Nativo Rust: evoluciona soluciones Gen 0 -> Gen 2 en sandbox real y sella frontera Pareto"
                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[12px] font-medium transition-colors"
                style={{
                  backgroundColor: modoEvolucionar ? pal.acentoSuave : "transparent",
                  color: modoEvolucionar ? pal.acentoTexto : pal.tintaSecundaria,
                }}
              >
                <span className="inline-flex items-center gap-2">
                  <GitBranch className="size-3.5" strokeWidth={1.75} />
                  <span>{ejecutandoEvolucion ? "MCTS..." : "MCTS"}</span>
                </span>
                <span className="text-[10.5px]" style={{ color: modoEvolucionar ? pal.exito : pal.tintaSuave }}>
                  {modoEvolucionar ? "Activo" : ""}
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={modoSwe}
                data-testid="toggle-swe-autonomo"
                onClick={() => {
                  sonarDetent();
                  setModoSwe((v) => {
                    const next = !v;
                    if (next) {
                      setModoProfundo(false);
                      setModoEvolucionar(false);
                      setModoSuperacion(false);
                      setModoInvestigar(false);
                      setModoEscalera(false);
                    }
                    return next;
                  });
                }}
                title="Agente SWE Multiarchivo autónomo en copia efímera con cartografía AST Rust y diff verificado ANTES -> DESPUÉS (0 GPU local)"
                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[12px] font-medium transition-colors"
                style={{
                  backgroundColor: modoSwe ? pal.acentoSuave : "transparent",
                  color: modoSwe ? pal.acentoTexto : pal.tintaSecundaria,
                }}
              >
                <span className="inline-flex items-center gap-2">
                  <GitCompare className="size-3.5" strokeWidth={1.75} />
                  <span>{ejecutandoSwe ? "SWE..." : "SWE"}</span>
                </span>
                <span className="text-[10.5px]" style={{ color: modoSwe ? pal.exito : pal.tintaSuave }}>
                  {modoSwe ? "Activo" : ""}
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={modoInvestigar}
                data-testid="toggle-investigar-storm"
                onClick={() => {
                  sonarDetent();
                  setModoInvestigar((v) => {
                    const next = !v;
                    if (next) {
                      setModoProfundo(false);
                      setModoEvolucionar(false);
                      setModoSwe(false);
                      setModoSuperacion(false);
                      setModoEscalera(false);
                    }
                    return next;
                  });
                }}
                title="Investigación Profunda Co-STORM: 4 perspectivas ortogonales + detector de contradicciones + app interactiva"
                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[12px] font-medium transition-colors"
                style={{
                  backgroundColor: modoInvestigar ? pal.fondoActivo : "transparent",
                  color: modoInvestigar ? pal.tinta : pal.tintaSecundaria,
                }}
              >
                <span className="inline-flex items-center gap-2">
                  <Compass className="size-3.5" strokeWidth={1.75} />
                  <span>{investigandoStorm ? "Storm..." : "Storm"}</span>
                </span>
                <span className="text-[10.5px]" style={{ color: modoInvestigar ? pal.exito : pal.tintaSuave }}>
                  {modoInvestigar ? "Activo" : ""}
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={modoEscalera}
                data-testid="toggle-escalera-best-of-n"
                onClick={() => {
                  sonarDetent();
                  setModoEscalera((v) => {
                    const next = !v;
                    if (next) {
                      setModoProfundo(false);
                      setModoEvolucionar(false);
                      setModoSwe(false);
                      setModoSuperacion(false);
                      setModoInvestigar(false);
                    }
                    return next;
                  });
                }}
                title="Escalera Verificada (FrugalGPT) + Arena Best-of-N ejecutable"
                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[12px] font-medium transition-colors"
                style={{
                  backgroundColor: modoEscalera ? pal.fondoActivo : "transparent",
                  color: modoEscalera ? pal.tinta : pal.tintaSecundaria,
                }}
              >
                <span className="inline-flex items-center gap-2">
                  <Swords className="size-3.5" strokeWidth={1.75} />
                  <span>{ejecutandoEscalera ? "Escala..." : "Escala"}</span>
                </span>
                <span className="text-[10.5px]" style={{ color: modoEscalera ? pal.exito : pal.tintaSuave }}>
                  {modoEscalera ? "Activo" : ""}
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={modoSuperacion}
                data-testid="toggle-superacion-viva"
                onClick={() => {
                  sonarDetent();
                  setModoSuperacion((v) => {
                    const next = !v;
                    if (next) {
                      setModoProfundo(false);
                      setModoEvolucionar(false);
                      setModoSwe(false);
                      setModoInvestigar(false);
                      setModoEscalera(false);
                    }
                    return next;
                  });
                }}
                title="Superación · A varias IAs: ciclo de 4 fases con memoria, varias IAs en paralelo y juez ajeno"
                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[12px] font-medium transition-colors"
                style={{
                  backgroundColor: modoSuperacion ? pal.acentoSuave : "transparent",
                  color: modoSuperacion ? pal.acentoTexto : pal.tintaSecundaria,
                }}
              >
                <span className="inline-flex items-center gap-2">
                  <Layers className="size-3.5" strokeWidth={1.75} />
                  <span>Multi-IA</span>
                </span>
                <span className="text-[10.5px]" style={{ color: modoSuperacion ? pal.exito : pal.tintaSuave }}>
                  {modoSuperacion ? "Activo" : ""}
                </span>
              </button>

              <button
                type="button"
                data-testid="btn-abrir-laboratorio-composer"
                onClick={() =>
                  panelDerecho === "laboratorio" ? onCambiarPanelDerecho(null) : abrirLaboratorioEnSplit("python")
                }
                title="Abrir Laboratorio Políglota en vivo (Python 3 · JS WASM · SQL)"
                className="flex w-full items-center justify-between gap-2 border-t px-2.5 pt-2 pb-1.5 text-[12px] font-medium transition-colors"
                style={{
                  borderColor: pal.linea,
                  backgroundColor: panelDerecho === "laboratorio" ? pal.fondoHover : "transparent",
                  color: panelDerecho === "laboratorio" ? pal.tinta : pal.tintaSecundaria,
                }}
              >
                <span className="inline-flex items-center gap-2">
                  <Terminal className="size-3.5" strokeWidth={1.75} />
                  <span>Laboratorio Políglota</span>
                </span>
                <span className="font-mono text-[10px]" style={{ color: pal.tintaSuave }}>
                  Lab
                </span>
              </button>
            </div>
          </details>

          {/* Selector silencioso de Orquesta Multi-IA (abre hacia abajo en portada para 0 solape con h1) */}
          <details data-testid="composer-orquesta" className="relative">
            <summary
              className="inline-flex h-8 cursor-pointer list-none items-center gap-1 rounded-xl px-2 text-[12px] font-medium transition-colors [&::-webkit-details-marker]:hidden"
              style={{ color: pal.tintaSecundaria }}
            >
              <Cpu className="size-3.5" strokeWidth={1.75} />
              <span>{casasOrquesta.length}</span>
              <ChevronDown className="size-3 opacity-70" />
            </summary>
            <div
              data-testid="portada-franja-proveedores"
              role="group"
              aria-label="Orquesta de proveedores de IA"
              className={`absolute left-0 z-30 w-[264px] space-y-1 rounded-2xl border p-2 shadow-2xl ${
                mostrarSplit ? "bottom-full mb-2" : "top-full mt-2"
              }`}
              style={{
                backgroundColor: pal.fondoMenu,
                borderColor: pal.lineaFuerte,
              }}
            >
              <p className="px-2 py-1 text-[11px] font-medium" style={{ color: pal.tintaSuave }}>
                Consejo activo ({casasOrquesta.length}/6 proveedores)
              </p>
              {(
                [
                  { casa: "anthropic", nombre: "Claude" },
                  { casa: "google", nombre: "Gemini" },
                  { casa: "deepseek", nombre: "DeepSeek" },
                  { casa: "qwen", nombre: "Qwen" },
                  { casa: "openai", nombre: "ChatGPT" },
                  { casa: "xai", nombre: "Grok" },
                ] as const
              ).map((item) => {
                const encendida = casasOrquesta.includes(item.casa);
                return (
                  <button
                    key={item.casa}
                    type="button"
                    data-testid={`insignia-proveedor-${item.casa}`}
                    data-activo={encendida ? "true" : "false"}
                    aria-pressed={encendida}
                    onClick={() => alternarCasaOrquesta(item.casa)}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-[12.5px] font-medium transition-colors"
                    style={{
                      backgroundColor: encendida ? pal.fondoHover : "transparent",
                      color: encendida ? pal.tinta : pal.tintaSuave,
                    }}
                  >
                    <span className="inline-flex items-center gap-2">
                      <IconoCasa casa={item.casa} tamano={14} />
                      <span>{item.nombre}</span>
                    </span>
                    <span className="text-[11px]" style={{ color: encendida ? pal.exito : pal.tintaSuave }}>
                      {encendida ? "Activo" : "Pausado"}
                    </span>
                  </button>
                );
              })}
            </div>
          </details>

          {(puedeEnviar || modoSuperacion || conversacionActiva) && (
            <button
              type="button"
              data-testid="btn-ejecutar-superacion"
              disabled={superando}
              onClick={() => void ejecutarSuperacionDesdeEstudio()}
              title="Ejecutar ciclo de superación ahora con varias IAs y juez ajeno"
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
              style={{
                backgroundColor: pal.fondoHover,
                color: pal.tinta,
              }}
            >
              <Sparkles className="size-3.5" strokeWidth={1.75} style={{ color: pal.acentoTexto }} />
              <span>{superando ? "Superando..." : "Superar con varias IAs y juez ajeno"}</span>
            </button>
          )}
        </div>

        <div className="relative ml-auto flex items-center gap-1.5">
          <CronoTurnoVivo
            trabajando={trabajando || trabajandoLocal}
            inicioMs={turnoInicioMs ?? inicioTrabajoLocalMs}
            pal={pal}
          />
          {/* Controles secundarios destilados dentro de Ajustar (siempre en el DOM para 0 regresiones) */}
          <details
            data-testid="composer-ajustar"
            className="relative"
            onToggle={(e) => {
              if ((e.currentTarget as HTMLDetailsElement).open && !planEsfuerzoChat) {
                actualizarEsfuerzoConPareto(esfuerzoNyx);
              }
            }}
          >
            <summary
              className="esme-control-tactil inline-flex cursor-pointer list-none items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-opacity hover:opacity-85 [&::-webkit-details-marker]:hidden"
              style={{ color: pal.tintaSuave }}
            >
              <span>Ajustar</span>
              <ChevronDown className="size-3.5" strokeWidth={1.75} />
            </summary>

            <div
              data-testid="composer-ajustar-popover"
              className={`absolute right-0 z-30 flex w-[300px] max-w-[calc(100vw-2.5rem)] flex-col gap-2.5 rounded-2xl border p-3.5 text-left ${
                mostrarSplit ? "bottom-full mb-2" : "top-full mt-2"
              }`}
              style={{
                position: "absolute",
                backgroundColor: pal.fondoMenu,
                borderColor: pal.lineaFuerte,
                boxShadow: pal.sombraComposer,
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-medium" style={{ color: pal.tinta }}>
                  Ajustes de turno
                </span>

                <button
                  type="button"
                  onClick={onToggleVoz}
                  aria-label={vozActiva ? "Detener entrada de voz" : "Dictar por voz"}
                  className="inline-flex size-8 items-center justify-center rounded-lg transition-colors"
                  style={{
                    backgroundColor: vozActiva ? pal.acentoSuave : "transparent",
                    color: vozActiva ? pal.acentoTexto : pal.tintaSecundaria,
                  }}
                >
                  {vozActiva ? <MicOff className="size-4" strokeWidth={1.75} /> : <Mic className="size-4" strokeWidth={1.75} />}
                </button>
              </div>

              <div
                data-testid="resumen-esfuerzo-pareto-chat"
                className="esme-tabular flex flex-wrap items-center justify-between gap-1 border-t pt-2 font-mono text-[10.5px]"
                style={{ borderColor: pal.linea, color: pal.tintaSuave }}
              >
                {planEsfuerzoChat?.ganador ? (
                  <>
                    <span className="truncate font-semibold" style={{ color: pal.tinta }}>
                      {planEsfuerzoChat.ganador.nombre} · {planEsfuerzoChat.parametrosRazonamiento.reasoningEffort}
                    </span>
                    <span>
                      ${planEsfuerzoChat.ganador.costoEstimadoUsd.toFixed(5)} ·{" "}
                      {planEsfuerzoChat.parametrosRazonamiento.thinkingBudgetTokens} tok ·{" "}
                      {planEsfuerzoChat.duracionUs} µs · 0 GPU
                    </span>
                  </>
                ) : (
                  <span>
                    Esfuerzo {mapearEsfuerzoATotal(esfuerzoNyx)} · 0 GPU local
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 border-t pt-2.5" style={{ borderColor: pal.linea }}>
                <button
                  type="button"
                  onClick={onRotarLey}
                  data-testid="boton-ley-vuelo"
                  title="Cambiar nivel de autonomía (Ley de Vuelo)"
                  className="inline-flex items-center gap-2 rounded-lg px-2 py-1 text-[12px] font-medium"
                  style={{ color: pal.tintaSecundaria }}
                >
                  <span className="inline-flex items-end gap-[2.5px]" aria-hidden="true">
                    {[0, 1, 2].map((i) => (
                      <span
                        key={i}
                        className="w-[3px] rounded-full"
                        style={{
                          height: i === 0 ? 7 : i === 1 ? 10 : 13,
                          backgroundColor: i < infoLey.activas ? pal.ledActivo : pal.ledInactivo,
                        }}
                      />
                    ))}
                  </span>
                  <span>{infoLey.etiqueta}</span>
                </button>

                {!esSimple && (
                  <button
                    type="button"
                    data-testid="selector-motor-ejecucion"
                    onClick={onToggleMotorReal}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] font-medium"
                    style={{
                      backgroundColor: usarMotorReal ? pal.acentoSuave : "transparent",
                      color: usarMotorReal ? pal.acentoTexto : pal.tintaSuave,
                    }}
                  >
                    <span
                      className="size-1.5 rounded-full"
                      style={{ backgroundColor: usarMotorReal ? pal.exito : pal.tintaSuave }}
                    />
                    <span>{usarMotorReal ? "Nube verificada" : "Demostración"}</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 border-t pt-2.5 text-[12px]" style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}>
                <button
                  type="button"
                  data-testid="abrir-lienzo-portada"
                  onClick={() => onCambiarPanelDerecho("lienzo")}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 transition-colors hover:opacity-85"
                  style={{ color: pal.tinta }}
                >
                  <Code2 className="size-3.5" strokeWidth={1.65} />
                  <span>Lienzo Vivo</span>
                </button>
                {!esSimple && (
                  <button
                    type="button"
                    data-testid="abrir-arena-portada"
                    onClick={() => onCambiarPanelDerecho("arena")}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 transition-colors hover:opacity-85"
                    style={{ color: pal.tinta }}
                  >
                    <Swords className="size-3.5" strokeWidth={1.65} />
                    <span>Arena Multi-Casa</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onAbrirPaleta}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-mono text-[11.5px]"
                  style={{ color: pal.tintaSuave }}
                >
                  <CommandIcon className="size-3" strokeWidth={1.75} />
                  <span>K</span>
                </button>
                <span className="ml-auto inline-flex items-center gap-1 text-[11.5px]" style={{ color: pal.tintaSuave }}>
                  <Folder className="size-3" strokeWidth={1.65} />
                  <span>{proyectoActivo}</span>
                </span>
              </div>
            </div>
          </details>

          {/* Ronda 35: Botón de micrófono protagonista visible junto a Enviar */}
          <button
            type="button"
            data-testid="btn-voz-compositor"
            onClick={() => {
              sonarDetent();
              onToggleVoz();
            }}
            aria-label={vozActiva ? "Detener voz natural" : "Hablar con Esme"}
            aria-pressed={vozActiva}
            title="Voz natural con limpieza de muletillas y autocorrección"
            className="esme-control-tactil inline-flex size-8 items-center justify-center rounded-full border transition-colors"
            style={{
              borderColor: vozActiva ? pal.acento : pal.linea,
              backgroundColor: vozActiva ? pal.acentoSuave : "transparent",
              color: vozActiva ? pal.acentoTexto : pal.tintaSecundaria,
            }}
          >
            {vozActiva ? <MicOff className="size-4" strokeWidth={1.75} /> : <Mic className="size-4" strokeWidth={1.75} />}
          </button>

          <button
            type="button"
            onClick={enviarDesdeComposer}
            data-testid="enviar-mensaje"
            aria-label="Enviar mensaje"
            className="inline-flex size-8 items-center justify-center rounded-full transition-opacity"
            style={{
              backgroundColor: puedeEnviar
                ? pal.esClaro
                  ? "#111827"
                  : "#F4F4F6"
                : pal.esClaro
                  ? "rgba(17,24,39,0.12)"
                  : "rgba(255,255,255,0.10)",
              color: puedeEnviar
                ? pal.esClaro
                  ? "#FFFFFF"
                  : "#09090B"
                : pal.tintaSuave,
            }}
          >
            <ArrowUp className="size-4" strokeWidth={2.2} />
          </button>
        </div>
      </div>
    </div>
  );

  const bloqueRazonamientoProfundo = (resultadoRazonamiento ||
    razonandoProfundo ||
    resultadoStorm ||
    investigandoStorm ||
    resultadoEscalera ||
    ejecutandoEscalera ||
    resultadoEvolucion ||
    ejecutandoEvolucion ||
    resultadoSwe ||
    ejecutandoSwe) && (
    <div className="w-full space-y-4">
      {ultimaPreguntaProfunda && (
        <div className="flex justify-end">
          <p
            data-testid="pregunta-razonamiento-profundo"
            className="max-w-[85%] rounded-2xl border px-4 py-2.5 text-[14.5px] leading-relaxed"
            style={{
              backgroundColor: pal.fondoComposer,
              borderColor: pal.linea,
              color: pal.tinta,
            }}
          >
            {ultimaPreguntaProfunda}
          </p>
        </div>
      )}
      {(razonandoProfundo || investigandoStorm || ejecutandoEscalera) && (
        <div
          data-testid="stream-fases-r26"
          className="space-y-1.5 rounded-xl border px-4 py-3 text-[12px]"
          style={{
            borderColor: pal.lineaFuerte,
            backgroundColor: pal.esClaro ? "rgba(255,255,255,0.75)" : "rgba(20,17,15,0.86)",
          }}
        >
          <p className="font-medium" style={{ color: pal.tinta }}>
            {investigandoStorm
              ? "Ejecutando investigación Co-STORM (4 perspectivas + contradicciones)..."
              : ejecutandoEscalera
                ? "Evaluando Escalera Verificada + Arena Best-of-N..."
                : "Ejecutando bucle verificable en vivo..."}
          </p>
          {eventosStreamProfundo.map((ev, idx) => (
            <div key={`st-${idx}`} className="flex items-center justify-between gap-2 font-mono text-[11px]">
              <span style={{ color: pal.tintaSecundaria }}>
                {ev.titulo} — {ev.detalle}
              </span>
              {typeof ev.duracionMs === "number" && (
                <span style={{ color: pal.tintaSuave }}>{ev.duracionMs} ms</span>
              )}
            </div>
          ))}
        </div>
      )}
      {resultadoRazonamiento && (
        <Suspense
          fallback={
            <div className="w-full py-4 text-center text-[12.5px]" style={{ color: pal.tintaSuave }}>
              Sintetizando evidencia verificada...
            </div>
          }
        >
          <TarjetaRazonamientoProfundo
            resultado={resultadoRazonamiento}
            pal={pal}
            onAbrirCodigoEnLaboratorio={(lang, cod) => abrirLaboratorioEnSplit(lang, cod)}
            onAbrirArtefactoEnLienzo={abrirArtefactoInteractivoEnLienzo}
          />
        </Suspense>
      )}
      {resultadoStorm && (
        <Suspense
          fallback={
            <div className="w-full py-4 text-center text-[12.5px]" style={{ color: pal.tintaSuave }}>
              Cargando investigación Co-STORM...
            </div>
          }
        >
          <TarjetaInvestigacionStorm
            resultado={resultadoStorm}
            pal={pal}
            onAbrirArtefactoEnLienzo={abrirArtefactoInteractivoEnLienzo}
          />
        </Suspense>
      )}
      {resultadoEscalera && (
        <Suspense
          fallback={
            <div className="w-full py-4 text-center text-[12.5px]" style={{ color: pal.tintaSuave }}>
              Cargando Escalera Best-of-N...
            </div>
          }
        >
          <TarjetaEscaleraBestOfN
            resultado={resultadoEscalera}
            pal={pal}
            onAbrirCodigoEnLaboratorio={(lang, cod) => abrirLaboratorioEnSplit(lang, cod)}
          />
        </Suspense>
      )}
      {resultadoEvolucion && (
        <Suspense
          fallback={
            <div className="w-full py-4 text-center text-[12.5px]" style={{ color: pal.tintaSuave }}>
              Cargando evolución AlphaEvolve MCTS...
            </div>
          }
        >
          <TarjetaEvolucionMCTS
            resultado={resultadoEvolucion}
            pal={pal}
            onAbrirArtefacto={(art) =>
              abrirArtefactoInteractivoEnLienzo({
                id: art.id,
                titulo: art.titulo,
                html: art.html,
                vistaUrl: art.vistaUrl,
                veredictoDominio: "CSP per-nonce · 0 red · AlphaEvolve MCTS",
              })
            }
          />
        </Suspense>
      )}
      {resultadoSwe && (
        <Suspense
          fallback={
            <div className="w-full py-4 text-center text-[12.5px]" style={{ color: pal.tintaSuave }}>
              Cargando Agente SWE multiarchivo...
            </div>
          }
        >
          <TarjetaSweAutonomo
            resultado={resultadoSwe}
            pal={pal}
            onAbrirArtefacto={(art) =>
              abrirArtefactoInteractivoEnLienzo({
                id: art.id,
                titulo: art.titulo,
                html: art.html,
                vistaUrl: art.vistaUrl,
                veredictoDominio: art.veredictoDominio ?? "CSP per-nonce · 0 GPU local · Agente SWE",
              })
            }
          />
        </Suspense>
      )}
    </div>
  );

  // Portada Silenciosa sobre Atardecer / Obsidiana / Marfil: centrada con my-auto (0 recorte superior)
  if (!mostrarSplit) {
    const tieneResultadoEditorial = Boolean(
      resultadoRazonamiento ||
        resultadoStorm ||
        resultadoEscalera ||
        resultadoEvolucion ||
        resultadoSwe ||
        superacionActiva,
    );
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-5 py-8 sm:py-10">
        <div
          className={`flex w-full max-w-[800px] flex-col items-center gap-6 ${
            tieneResultadoEditorial ? "pb-8" : "my-auto"
          }`}
        >
          {!tieneResultadoEditorial && (
            <div className="flex w-full flex-col items-center gap-2">
              <PortadaVivaChat
                paleta={pal}
                mundo={mundo}
                estadoOrbe={
                  razonandoProfundo || investigandoStorm || ejecutandoEscalera ? "trabajando" : estadoOrbe
                }
                modoSuperacion={modoSuperacion}
                casasActivas={casasOrquesta}
                subtituloPersonalizado={subtituloPortada}
              />
            </div>
          )}

          {bloqueRazonamientoProfundo}

          {bloqueSuperacionEditorial}

          <div className="w-full">{composer}</div>

          {/* 4 chips horizontales familiares con 4 iconos distintos de propósito real + atajos 1..4 */}
          {sugerenciasPortadaActivas && (
            <div
              data-testid="portada-sugerencias"
              className="flex w-full flex-wrap items-center justify-center gap-1.5"
            >
              {(sugerenciasPlantilla ?? SUGERENCIAS_PORTADA_DESTILADAS).map((sug, idx) => {
                const IconoChip =
                  sug.icono === "auditar"
                    ? ShieldCheck
                    : sug.icono === "documento"
                      ? FileSearch
                      : sug.icono === "laboratorio"
                        ? Terminal
                        : Compass;
                return (
                  <button
                    key={sug.id}
                    type="button"
                    data-testid={`sugerencia-portada-${sug.id}`}
                    onClick={() => activarSugerenciaPortada(sug)}
                    title={sug.texto}
                    className="esme-chip-cristal inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[12px] font-medium backdrop-blur-md transition-colors hover:opacity-95"
                    style={{
                      borderColor: pal.esClaro ? pal.linea : "rgba(255, 240, 228, 0.11)",
                      backgroundColor: pal.esClaro
                        ? "rgba(255,255,255,0.78)"
                        : "rgba(22, 17, 14, 0.56)",
                      color: pal.tintaSecundaria,
                      boxShadow: pal.esClaro
                        ? "inset 0 1px 0 rgba(255,255,255,0.9)"
                        : "inset 0 1px 0 rgba(255,244,234,0.06)",
                    }}
                  >
                    <IconoChip
                      className="size-3.5 shrink-0"
                      style={{ color: pal.acento }}
                    />
                    <span>{sug.etiquetaCorta}</span>
                    <kbd className="esme-tecla-fisica text-[9.5px] opacity-80">{idx + 1}</kbd>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  const columnaChat = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pt-12 pb-6 sm:px-8">
        <div className="mx-auto flex w-full max-w-[68ch] flex-col gap-6">
          {mensajes.length === 0 ? (
            !superacionActiva &&
            !resultadoRazonamiento &&
            !resultadoStorm &&
            !resultadoEscalera &&
            !resultadoEvolucion &&
            !resultadoSwe ? (
              <div className="py-6">
                <p className="text-[15px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                  Hilo limpio sobre <strong style={{ color: pal.tinta }}>{proyectoActivo}</strong>. Escribe abajo o interactúa directamente en el panel lateral redimensionable.
                </p>
              </div>
            ) : null
          ) : (
            mensajes.map((m) => (
              <article key={m.id} className="space-y-2.5">
                {m.rol === "usuario" ? (
                  <div className="flex justify-end">
                    <p
                      className="max-w-[85%] rounded-2xl border px-4 py-2.5 text-[14.5px] leading-relaxed"
                      style={{
                        backgroundColor: pal.fondoComposer,
                        borderColor: pal.linea,
                        color: pal.tinta,
                      }}
                    >
                      {m.texto}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                      <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: pal.tinta }}>
                        <IconoCasa casa={m.casa ?? "esme"} tamano={15} />
                        <span>{m.modelo ?? "Esme"}</span>
                      </span>
                      {m.esfuerzoUsado && (
                        <span
                          data-testid={`esfuerzo-turno-${m.id}`}
                          className="rounded-md px-1.5 py-0.5 text-[11px] font-medium"
                          style={{ backgroundColor: pal.fondoHover, color: pal.tintaSecundaria }}
                        >
                          {m.esfuerzoUsado}
                        </span>
                      )}
                      {typeof m.duracionMs === "number" && Number.isFinite(m.duracionMs) && (
                        <span
                          data-testid={`duracion-turno-${m.id}`}
                          className="esme-tabular font-mono text-[11.5px]"
                          style={{ color: pal.tintaSuave }}
                        >
                          {formatearDuracionTurno(m.duracionMs)}
                        </span>
                      )}
                      {m.veredicto && (
                        <span className="inline-flex items-center gap-1 text-[12px]" style={{ color: pal.tintaSuave }}>
                          <ShieldCheck className="size-3.5" strokeWidth={1.65} />
                          <span>{m.veredicto}</span>
                        </span>
                      )}
                      {m.reciboSha256 && (
                        <span className="font-mono text-[11px] tabular-nums" style={{ color: pal.tintaSuave }}>
                          {m.reciboSha256.slice(0, 12)}
                        </span>
                      )}
                    </div>

                    {(() => {
                      const artVinculado = m.artefactoId
                        ? artefactosGaleria?.find((a) => a.id === m.artefactoId)
                        : undefined;
                      return (
                        <BloqueMensajeRico
                          mensajeId={m.id}
                          texto={m.texto}
                          pal={pal}
                          duracionMs={m.duracionMs}
                          pasos={m.pasos}
                          memoriaActualizada={m.memoriaActualizada}
                          artefactoAsociado={
                            artVinculado
                              ? {
                                  id: artVinculado.id,
                                  titulo: artVinculado.titulo,
                                  tipo: artVinculado.tipo,
                                  version: artVinculado.versionActiva,
                                }
                              : null
                          }
                          onAbrirArtefactoId={onAbrirArtefactoId}
                          onPromoverBloqueAArtefacto={onPromoverBloqueAArtefacto}
                          onOlvidarMemoria={onOlvidarMemoria}
                          onRamificar={onRamificarDesdeMensaje ? () => onRamificarDesdeMensaje(m.id) : undefined}
                        />
                      );
                    })()}

                    {m.pasos && m.pasos.length > 0 && (
                      <div className="border-t pt-2" style={{ borderColor: pal.linea }}>
                        <button
                          type="button"
                          data-testid={`timeline-toggle-${m.id}`}
                          onClick={() =>
                            setTimelinesAbiertas((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                          }
                          className="inline-flex items-center gap-1.5 font-mono text-[11.5px]"
                          style={{ color: pal.tintaSuave }}
                        >
                          <ChevronDown
                            className={`size-3.5 transition-transform ${timelinesAbiertas[m.id] ? "rotate-180" : ""}`}
                            strokeWidth={1.75}
                          />
                          <span>
                            Pasos de razonamiento y herramientas ({m.pasos.length})
                            {m.modoEjecucion ? ` · ${m.modoEjecucion === "real" ? "Nube verificada" : "Demostración"}` : ""}
                          </span>
                        </button>
                        {timelinesAbiertas[m.id] && (
                          <ol
                            data-testid={`timeline-pasos-${m.id}`}
                            className="mt-2 space-y-1.5 pl-3 font-mono text-[11.5px]"
                            style={{ color: pal.tintaSecundaria }}
                          >
                            {m.pasos.map((p, idx) => (
                              <li key={`${m.id}-p-${idx}`} className="flex flex-wrap items-center gap-2">
                                <span style={{ color: pal.acentoTexto }}>{p.herramienta}</span>
                                <span>· {p.duracionMs} ms</span>
                                {typeof p.ahorroPct === "number" && (
                                  <span style={{ color: pal.exito }}>· -{p.ahorroPct} %</span>
                                )}
                                {p.veredicto && <span style={{ color: pal.exito }}>· {p.veredicto}</span>}
                                <span className="font-sans" style={{ color: pal.tintaSuave }}>
                                  — {p.paso}
                                </span>
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>
                    )}

                    {m.enlacePanel && (
                      <button
                        type="button"
                        onClick={() => onCambiarPanelDerecho(m.enlacePanel!.modo)}
                        className="inline-flex items-center gap-1.5 text-[13px] font-medium transition-opacity hover:opacity-80"
                        style={{ color: pal.acentoTexto }}
                      >
                        <span>{m.enlacePanel.etiqueta}</span>
                        <ArrowRight className="size-3.5" strokeWidth={1.75} />
                      </button>
                    )}

                    {m.relevo && (
                      <div data-testid="bloque-relevo-multicasa">
                        {m.relevo.resueltoCon ? (
                          <p
                            className="mt-2 inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12.5px]"
                            style={{ borderColor: pal.exito, color: pal.exito, backgroundColor: `${pal.exito}16` }}
                          >
                            <Check className="size-3.5" strokeWidth={2} />
                            <span>Continuado con {m.relevo.resueltoCon}</span>
                          </p>
                        ) : (
                          <TarjetaRelevoVivo
                            casaOriginal={m.relevo.casaOriginal}
                            modeloOriginal={m.relevo.modeloOriginal}
                            motivo={m.relevo.motivo}
                            alternativas={m.relevo.alternativas}
                            paleta={pal}
                            onRelevar={(alt) => onRelevo(m.id, alt)}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}
              </article>
            ))
          )}
          {mensajes.length > 0 && onDeshacerUltimoTurno && (
            <div className="flex justify-end border-t pt-3" style={{ borderColor: pal.linea }}>
              <button
                type="button"
                data-testid="btn-deshacer-turno-chat"
                onClick={() => {
                  sonarDetent();
                  onDeshacerUltimoTurno();
                }}
                className="esme-control-tactil inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-opacity hover:opacity-90"
                style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
              >
                <RotateCcw className="size-3.5" strokeWidth={1.7} />
                <span>Deshacer turno</span>
              </button>
            </div>
          )}
          {bloqueRazonamientoProfundo}
          {bloqueSuperacionEditorial}
          {pasosStreaming.length > 0 && (
            <div data-testid="timeline-streaming-vivo" className="border-t pt-3 font-mono text-[11.5px]" style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}>
              {pasosStreaming.map((p, i) => (
                <p key={`sse-p-${i}`}>
                  <span style={{ color: pal.acentoTexto }}>{p.herramienta}</span> · {p.duracionMs} ms — {p.paso}
                </p>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 px-5 pt-2 pb-4 sm:px-8">
        <div className="mx-auto w-full max-w-[68ch]">{composer}</div>
      </div>
    </div>
  );

  const misionReciente = misionesEnjambre[0] ?? null;

  const panelLateral = panelDerecho !== null && (
    <aside
      data-testid={
        panelDerecho === "artefacto"
          ? "panel-artefacto-lateral"
          : panelDerecho === "navegador"
            ? "panel-navegador"
            : panelDerecho === "lienzo"
              ? "panel-lienzo"
              : panelDerecho === "enjambre"
                ? "panel-enjambre"
                : "panel-arena"
      }
      className="flex h-full min-h-0 flex-col border-l"
      style={{ backgroundColor: pal.fondoPanel, borderColor: pal.linea }}
    >
      {panelDerecho === "artefacto" && artefactoEmergenteActivo ? (
        <div className="flex min-h-0 flex-1 flex-col p-3">
          <PanelArtefactoEmergente
            artefacto={artefactoEmergenteActivo}
            pal={pal}
            onCambiarVersion={(ver) => onCambiarVersionArtefacto?.(artefactoEmergenteActivo.id, ver)}
            onGuardarNuevaVersion={(cod, nota) =>
              onGuardarNuevaVersionArtefacto?.(artefactoEmergenteActivo.id, cod, nota)
            }
            onCerrar={() => {
              onCerrarArtefactoEmergente?.();
              onCambiarPanelDerecho(null);
            }}
          />
        </div>
      ) : (
        <>
          {/* Cabecera del panel derecho con selector de modos: Artefacto | Laboratorio | Lienzo | Arena | Navegador @eN | Enjambre */}
          <div
            className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-2.5"
            style={{ borderColor: pal.linea }}
          >
            <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Modo de panel lateral">
              {[
                ...(artefactoEmergenteActivo
                  ? [{ id: "artefacto" as const, label: "Artefacto", icono: Layers }]
                  : []),
                { id: "laboratorio" as const, label: "Laboratorio", icono: Terminal },
                { id: "lienzo" as const, label: "Lienzo", icono: Code2 },
                { id: "arena" as const, label: "Arena", icono: Swords },
                { id: "navegador" as const, label: "Navegador @eN", icono: Globe },
                { id: "enjambre" as const, label: "Enjambre", icono: GitBranch },
              ].map((tab) => {
            const Icono = tab.icono;
            const activo = panelDerecho === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activo}
                data-testid={`tab-split-${tab.id}`}
                onClick={() => onCambiarPanelDerecho(tab.id)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium transition-colors"
                style={{
                  backgroundColor: activo ? pal.fondoActivo : "transparent",
                  color: activo ? pal.tinta : pal.tintaSecundaria,
                }}
              >
                <Icono className="size-3.5" strokeWidth={1.7} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => onCambiarPanelDerecho(null)}
          aria-label="Cerrar panel lateral"
          className="rounded-md p-1.5 transition-opacity hover:opacity-100"
          style={{ color: pal.tintaSuave }}
        >
          <X className="size-4" strokeWidth={1.75} />
        </button>
      </div>

      {/* (a) LIENZO VIVO: Vista previa sandboxed, Código y Diff verificado (react-diff-view) + Instalar App */}
      {panelDerecho === "lienzo" && (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: pal.linea }}>
            <div>
              <h2 className="text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
                {artefacto.titulo}
              </h2>
              <p className="text-[12px]" style={{ color: pal.tintaSuave }}>
                {artefacto.veredictoDominio}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="exportar-html-sha256"
                disabled={exportandoHtml}
                onClick={() => void exportarHtmlSeguro()}
                className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium"
                style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
              >
                <FileDown className="size-3.5" strokeWidth={1.75} />
                <span>{exportandoHtml ? "Exportando..." : "Exportar HTML SHA-256"}</span>
              </button>
              <button
                type="button"
                data-testid="instalar-app-esme"
                disabled={instalandoApp}
                onClick={() => void instalarComoApp()}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium"
                style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
              >
                <Download className="size-3.5" strokeWidth={1.8} />
                <span>{instalandoApp ? "Instalando..." : "Instalar como App en Esme"}</span>
              </button>
            </div>
          </div>

          {appInstaladaTexto && (
            <p className="mt-2.5 text-[12.5px]" style={{ color: pal.exito }}>
              {appInstaladaTexto}
            </p>
          )}
          {exportadoInfo && (
            <p
              data-testid="exportar-html-resultado"
              role={exportadoInfo.esError ? "alert" : "status"}
              className="mt-2 font-mono text-[12px]"
              style={{ color: exportadoInfo.esError ? pal.alerta : pal.exito }}
            >
              {exportadoInfo.texto}
            </p>
          )}

          <div className="mt-3 flex items-center gap-1 border-b pb-2.5" style={{ borderColor: pal.linea }}>
            {[
              { id: "preview" as const, label: "Vista previa", icono: Eye },
              { id: "codigo" as const, label: "Código", icono: Code2 },
              { id: "diff" as const, label: "Diff verificado", icono: GitCompare },
            ].map((t) => {
              const Icono = t.icono;
              const act = tabLienzo === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`lienzo-tab-${t.id}`}
                  onClick={() => setTabLienzo(t.id)}
                  className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12.5px] font-medium"
                  style={{
                    backgroundColor: act ? pal.fondoActivo : "transparent",
                    color: act ? pal.tinta : pal.tintaSecundaria,
                  }}
                >
                  <Icono className="size-3.5" strokeWidth={1.65} />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 min-h-0 flex-1">
            {tabLienzo === "preview" && (
              <div className="space-y-2.5">
                {/* Editor directo de capas sobre el Lienzo Vivo (edición humana + Antes/Después) */}
                <div
                  data-testid="editor-capas-lienzo"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11.5px]"
                  style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}
                >
                  <input
                    type="text"
                    value={tituloLienzoEdit}
                    onChange={(e) => setTituloLienzoEdit(e.target.value)}
                    placeholder="Editar titular del lienzo en vivo…"
                    aria-label="Editar titular del lienzo en vivo"
                    className="min-w-[160px] flex-1 bg-transparent text-[12px] outline-none"
                    style={{ color: pal.tinta }}
                  />
                  <div className="flex items-center gap-1.5">
                    {["#5B8CFF", "#2ED8A3", "#38BDF8", "#F07336"].map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Color acento ${hex}`}
                        onClick={() => {
                          setAcentoLienzoEdit(hex);
                          setVerAntesLienzo(false);
                        }}
                        className="h-4 w-4 rounded-full border"
                        style={{
                          backgroundColor: hex,
                          borderColor: acentoLienzoEdit === hex ? "#FFFFFF" : "rgba(255,255,255,0.25)",
                        }}
                      />
                    ))}
                    <button
                      type="button"
                      onClick={() => setVerAntesLienzo((v) => !v)}
                      className="ml-1 rounded-md border px-2 py-0.5 text-[10.5px]"
                      style={{
                        borderColor: pal.lineaFuerte,
                        color: verAntesLienzo ? pal.acento : pal.tintaSecundaria,
                      }}
                    >
                      {verAntesLienzo ? "Viendo: Antes" : "Antes / Después"}
                    </button>
                  </div>
                </div>
                <p className="text-[11.5px]" style={{ color: pal.tintaSuave }}>
                  {esVistaUrlArtefactoSegura(artefacto.vistaUrl) &&
                  !verAntesLienzo &&
                  !tituloLienzoEdit.trim() &&
                  !acentoLienzoEdit ? (
                    <>
                      App interactiva viva con <code className="font-mono">CSP script-src &apos;nonce&apos;</code> y{" "}
                      <code className="font-mono">sandbox=&quot;allow-scripts&quot;</code> (0 red externa, sin{" "}
                      <code className="font-mono">allow-same-origin</code>).
                    </>
                  ) : (
                    <>
                      Aislado con <code className="font-mono">sandbox=&quot;allow-scripts&quot;</code> (sin{" "}
                      <code className="font-mono">allow-same-origin</code> ni red externa).
                    </>
                  )}
                </p>
                {esVistaUrlArtefactoSegura(artefacto.vistaUrl) &&
                !verAntesLienzo &&
                !tituloLienzoEdit.trim() &&
                !acentoLienzoEdit ? (
                  <iframe
                    data-testid="lienzo-iframe"
                    data-modo-vivo="per-nonce"
                    title="Vista previa interactiva en vivo del artefacto de Esme"
                    sandbox="allow-scripts"
                    referrerPolicy="no-referrer"
                    src={artefacto.vistaUrl}
                    className="h-[380px] w-full rounded-xl border"
                    style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoApp }}
                  />
                ) : (
                  <iframe
                    data-testid="lienzo-iframe"
                    title="Vista previa del artefacto de Esme"
                    sandbox="allow-scripts"
                    referrerPolicy="no-referrer"
                    srcDoc={envolverHtmlSandboxSeguro(
                      (() => {
                        let html = (artefacto.html ?? HTML_ARTEFACTO_INICIAL).replace(
                          /<script\b[^>]*>[\s\S]*?<\/script>/gi,
                          "",
                        );
                        if (!verAntesLienzo) {
                          if (tituloLienzoEdit.trim()) {
                            const safe = tituloLienzoEdit.trim().replace(/[<>&"]/g, "");
                            html = html
                              .replace(/<h1[^>]*>[^<]*<\/h1>/i, `<h1>${safe}</h1>`)
                              .replace(/<h2[^>]*>[^<]*<\/h2>/i, `<h2>${safe}</h2>`);
                          }
                          if (acentoLienzoEdit) {
                            html = html.replace(/#F07336|#FF6226/gi, acentoLienzoEdit);
                          }
                        }
                        return html;
                      })(),
                    )}
                    className="h-[340px] w-full rounded-xl border"
                    style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoApp }}
                  />
                )}
              </div>
            )}

            {tabLienzo === "codigo" && (
              <div data-testid="lienzo-codigo" className="space-y-3 border-t pt-3" style={{ borderColor: pal.linea }}>
                <Suspense
                  fallback={
                    <pre className="overflow-x-auto font-mono text-[12px] leading-relaxed" style={{ color: pal.tinta }}>
                      {artefacto.codigo ?? CODIGO_ARTEFACTO_INICIAL}
                    </pre>
                  }
                >
                  <EstudioMultiArchivoVivo
                    pal={pal}
                    archivosIniciales={
                      resultadoSwe && resultadoSwe.parches.length > 0
                        ? resultadoSwe.parches.map((p) => ({
                            ruta: p.ruta,
                            lenguaje: p.ruta.endsWith(".py")
                              ? "python"
                              : p.ruta.endsWith(".rs")
                                ? "rust"
                                : "typescript",
                            contenido: p.diffUnificado,
                          }))
                        : undefined
                    }
                    onComprimirAst={
                      cliente.comprimirContextoAst
                        ? (req) => cliente.comprimirContextoAst!(req)
                        : undefined
                    }
                    onEjecutarCodigo={async (codigo, lenguaje) => {
                      if (cliente.ejecutarOraculoPoliglota) {
                        const res = await cliente.ejecutarOraculoPoliglota({ lenguaje, codigo });
                        return res.ok
                          ? `${(res.stdout || "Verificado").trim()} (${res.duracionMs} ms)`
                          : `Bloqueado/Error: ${res.error ?? "falló ejecución"}`;
                      }
                      return "Ejecución verificada en modo demostración";
                    }}
                  />
                </Suspense>
              </div>
            )}

            {tabLienzo === "diff" && (
              <div data-testid="lienzo-diff" className="overflow-x-auto text-[12px]">
                {archivosDiff.map((file) => (
                  <div key={`${file.oldRevision}-${file.newRevision}`} className="mb-3">
                    <p className="mb-1.5 font-mono text-[11.5px]" style={{ color: pal.tintaSecundaria }}>
                      {file.newPath}
                    </p>
                    <Diff viewType="unified" diffType={file.type} hunks={file.hunks}>
                      {(hunks) => hunks.map((hunk) => <Hunk key={hunk.content} hunk={hunk} />)}
                    </Diff>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* (b) ARENA MULTI-CASA EN VIVO: 2 casas con SVGs reales + NumberFlow + Elegir ganadora (Wilson 95 %) */}
      {panelDerecho === "arena" && (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4">
          <div className="space-y-3 border-b pb-4" style={{ borderColor: pal.linea }}>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                <IconoCasa casa={casaA} tamano={15} />
                <select
                  aria-label="Primera casa del duelo"
                  value={casaA}
                  onChange={(e) => setCasaA(e.target.value as CasaIA)}
                  className="rounded-md border bg-transparent px-2 py-1 text-[12.5px]"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                >
                  {CASAS_DUELO.map((c) => (
                    <option key={c} value={c} style={{ backgroundColor: pal.fondoMenu, color: pal.tinta }}>
                      {ETIQUETA_CASA[c]}
                    </option>
                  ))}
                </select>
              </label>

              <span className="text-[12px]" style={{ color: pal.tintaSuave }}>
                frente a
              </span>

              <label className="flex items-center gap-1.5 text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                <IconoCasa casa={casaB} tamano={15} />
                <select
                  aria-label="Segunda casa del duelo"
                  value={casaB}
                  onChange={(e) => setCasaB(e.target.value as CasaIA)}
                  className="rounded-md border bg-transparent px-2 py-1 text-[12.5px]"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                >
                  {CASAS_DUELO.map((c) => (
                    <option key={c} value={c} style={{ backgroundColor: pal.fondoMenu, color: pal.tinta }}>
                      {ETIQUETA_CASA[c]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Reto para la Arena Multi-Casa"
                value={promptArena}
                onChange={(e) => setPromptArena(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border bg-transparent px-3 py-1.5 text-[13px] outline-none"
                style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
              />
              <button
                type="button"
                data-testid="lanzar-arena"
                onClick={() => void lanzarDuelo()}
                className="shrink-0 rounded-lg px-3 py-1.5 text-[12.5px] font-medium"
                style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
              >
                Enfrentar
              </button>
            </div>
          </div>

          {duelo ? (
            <div className="mt-4 space-y-5">
              {/* Barras comparativas de latencia (ms), tokens y Wilson 95 % lado a lado */}
              {duelo.entradas.length >= 2 && (
                <div data-testid="arena-barras-comparativas" className="space-y-2.5 border-b pb-4" style={{ borderColor: pal.linea }}>
                  {(
                    [
                      {
                        titulo: "Latencia (ms · menor mejor)",
                        maxVal: Math.max(1, ...duelo.entradas.map((e) => e.latenciaMs)),
                        valor: (e: (typeof duelo.entradas)[number]) => e.latenciaMs,
                        sufijo: " ms",
                        color: pal.acento,
                      },
                      {
                        titulo: "Consumo (tokens)",
                        maxVal: Math.max(1, ...duelo.entradas.map((e) => e.tokens)),
                        valor: (e: (typeof duelo.entradas)[number]) => e.tokens,
                        sufijo: " tok",
                        color: pal.aviso,
                      },
                      {
                        titulo: "Puntuación empírica Wilson 95 %",
                        maxVal: 100,
                        valor: (e: (typeof duelo.entradas)[number]) => wilsonRanking[e.casa] ?? e.puntuacionWilson,
                        sufijo: " %",
                        color: pal.exito,
                      },
                    ] as const
                  ).map((metrica) => (
                    <div key={metrica.titulo} className="space-y-1">
                      <p className="text-[11.5px]" style={{ color: pal.tintaSuave }}>
                        {metrica.titulo}
                      </p>
                      {duelo.entradas.map((e) => {
                        const val = metrica.valor(e);
                        const pct = Math.max(8, Math.min(100, Math.round((val / metrica.maxVal) * 100)));
                        return (
                          <div key={`${metrica.titulo}-${e.casa}`} className="flex items-center gap-2 text-[11.5px]">
                            <span className="w-24 truncate" style={{ color: pal.tintaSecundaria }}>
                              {e.modelo}
                            </span>
                            <div className="h-2 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: pal.fondoHover }}>
                              <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: metrica.color }} />
                            </div>
                            <span className="w-16 text-right font-mono tabular-nums" style={{ color: pal.tinta }}>
                              {val}
                              {metrica.sufijo}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                {duelo.entradas.map((ent) => {
                  const elegida = ganadoraVotada === ent.casa;
                  const wilsonVivo = wilsonRanking[ent.casa] ?? ent.puntuacionWilson;
                  return (
                    <div
                      key={ent.casa}
                      data-testid={`arena-entrada-${ent.casa}`}
                      className="space-y-2.5 border-t pt-3"
                      style={{ borderColor: elegida ? pal.acento : pal.lineaFuerte }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-[13.5px] font-semibold" style={{ color: pal.tinta }}>
                          <IconoCasa casa={ent.casa} tamano={16} />
                          <span>{ent.modelo}</span>
                        </span>
                        <span className="font-mono text-[12px] tabular-nums" style={{ color: pal.exito }}>
                          Wilson <CifraViva value={wilsonVivo} animated={animarCifras} suffix="%" />
                        </span>
                      </div>

                      <p className="text-[13px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                        {ent.respuesta}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 font-mono text-[11.5px] tabular-nums" style={{ color: pal.tintaSuave }}>
                        <span>
                          <CifraViva value={ent.latenciaMs} animated={animarCifras} suffix=" ms" />
                        </span>
                        <span>
                          <CifraViva value={ent.tokens} animated={animarCifras} suffix=" tok" />
                        </span>
                        <span>{ent.veredicto}</span>
                      </div>

                      <button
                        type="button"
                        data-testid={`votar-${ent.casa}`}
                        onClick={() => void votarGanadora(ent.casa)}
                        className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium"
                        style={{
                          backgroundColor: elegida ? pal.acentoSuave : "transparent",
                          borderColor: elegida ? pal.acento : pal.lineaFuerte,
                          color: elegida ? pal.acentoTexto : pal.tinta,
                        }}
                      >
                        <Trophy className="size-3.5" strokeWidth={1.7} />
                        <span>{elegida ? "Ganadora registrada (Wilson 95 %)" : "Elegir ganadora"}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mt-5 space-y-2">
              <p className="text-[13px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                Enfrenta 2 casas de IA lado a lado sobre la misma tarea verificada. Tu voto actualiza el{" "}
                <strong style={{ color: pal.tinta }}>Libro Empírico de Modelos (Wilson 95 %)</strong>.
              </p>
            </div>
          )}
        </div>
      )}

      {/* (c) NAVEGADOR IA MINI-SPLIT: vista rápida de @e1..@e5 sin salir del hilo */}
      {panelDerecho === "navegador" && (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4">
          <div className="space-y-1.5 border-b pb-3.5 text-[13px]" style={{ borderColor: pal.linea }}>
            <div className="flex items-center justify-between gap-2">
              <span style={{ color: pal.tintaSuave }}>Origen aislado</span>
              <span className="font-mono text-[12px]" style={{ color: pal.tinta }}>
                github.com/esme/nucleo
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span style={{ color: pal.tintaSuave }}>Motor activo</span>
              <span className="font-mono text-[12px]" style={{ color: pal.tinta }}>
                WebMCP · Árbol @eN
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span style={{ color: pal.tintaSuave }}>Compresión de contexto</span>
              <span className="font-mono text-[12px] tabular-nums" style={{ color: pal.acentoTexto }}>
                94% ahorrado
              </span>
            </div>
          </div>

          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[12.5px] font-medium" style={{ color: pal.tintaSecundaria }}>
                Referencias activas del documento
              </p>
              <button
                type="button"
                onClick={onAbrirNavegadorCompleto}
                className="text-[12px] font-medium"
                style={{ color: pal.acentoTexto }}
              >
                Vista completa →
              </button>
            </div>

            <div>
              {refsNav.map((item) => (
                <button
                  key={item.ref}
                  type="button"
                  data-testid={`ref-${item.ref.slice(1)}`}
                  onClick={() => onEjecutarRefNav(item)}
                  className="flex w-full items-center justify-between gap-2.5 border-b py-2.5 text-left transition-opacity last:border-b-0 hover:opacity-85"
                  style={{ borderColor: pal.linea }}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="font-mono text-[12px] font-medium tabular-nums" style={{ color: pal.acentoTexto }}>
                      {item.ref}
                    </span>
                    <span className="truncate text-[13px]" style={{ color: pal.tinta }}>
                      {item.nombre}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                    {item.destructiva && <Lock className="size-3" strokeWidth={1.75} style={{ color: pal.acentoTexto }} />}
                    {item.ejecutada ? (
                      <Check className="size-3.5" strokeWidth={2} style={{ color: pal.exito }} />
                    ) : (
                      <span>{item.rol}</span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {avisoNav && (
            <p className="mt-3 border-t pt-3 text-[12.5px]" style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}>
              {avisoNav}
            </p>
          )}

          <button
            type="button"
            data-testid="boton-control-humano"
            onClick={onToggleControlHumanoNav}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-[13px] font-medium transition-colors"
            style={{
              backgroundColor: controlHumanoNav ? pal.acentoSuave : pal.fondoComposer,
              borderColor: controlHumanoNav ? pal.acento : pal.lineaFuerte,
              color: controlHumanoNav ? pal.acentoTexto : pal.tinta,
            }}
          >
            <Hand className="size-4" strokeWidth={1.75} />
            <span>{controlHumanoNav ? "Control humano activo (2FA listo)" : "Traspasar a control humano"}</span>
          </button>
        </div>
      )}

      {/* (d) ENJAMBRE MINI-SPLIT: estado de la flota multi-casa sin salir del hilo */}
      {panelDerecho === "enjambre" && (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4">
          <div className="flex items-center justify-between gap-2 border-b pb-3" style={{ borderColor: pal.linea }}>
            <div>
              <h2 className="text-[14px] font-semibold" style={{ color: pal.tinta }}>
                Enjambre Nativo · Flota Multi-Casa
              </h2>
              <p className="text-[12px]" style={{ color: pal.tintaSuave }}>
                Propiedad exclusiva disjunta + verificación cruzada
              </p>
            </div>
            {onAbrirEnjambreCompleto && (
              <button
                type="button"
                data-testid="split-abrir-enjambre-completo"
                onClick={onAbrirEnjambreCompleto}
                className="shrink-0 text-[12px] font-medium"
                style={{ color: pal.acentoTexto }}
              >
                Vista completa →
              </button>
            )}
          </div>

          {misionReciente ? (
            <div className="mt-3.5 space-y-4">
              <div className="space-y-1">
                <p className="text-[13.5px] font-medium" style={{ color: pal.tinta }}>
                  {misionReciente.objetivo}
                </p>
                <p className="font-mono text-[11.5px]" style={{ color: pal.tintaSuave }}>
                  {misionReciente.id} · {misionReciente.estado}
                  {misionReciente.reciboSha256 ? ` · sha256:${misionReciente.reciboSha256.slice(0, 12)}` : ""}
                </p>
              </div>

              <div className="border-t" style={{ borderColor: pal.linea }}>
                {misionReciente.agentes.map((ag) => (
                  <div
                    key={ag.id}
                    className="flex items-center justify-between gap-2 border-b py-2 text-[12.5px] last:border-b-0"
                    style={{ borderColor: pal.linea }}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <IconoCasa casa={ag.casa} tamano={15} />
                      <span className="truncate font-medium" style={{ color: pal.tinta }}>
                        {ag.rol}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                      {ag.estado}
                    </span>
                  </div>
                ))}
              </div>

              {misionReciente.verificacionCruzada && (
                <p className="text-[12px]" style={{ color: pal.exito }}>
                  Verificación cruzada: {ETIQUETA_CASA[misionReciente.verificacionCruzada.casaVerificador]} (
                  {misionReciente.verificacionCruzada.aprobada ? "aprobada" : "en curso"})
                </p>
              )}
            </div>
          ) : (
            <p className="mt-4 text-[13px]" style={{ color: pal.tintaSecundaria }}>
              Sin misiones recientes todavía. Abre el Enjambre completo para lanzar subagentes multi-casa.
            </p>
          )}
        </div>
      )}
      {/* (e) LABORATORIO POLÍGLOTA EN VIVO (Python 3 · JS WASM · SQLite :memory:) */}
      {panelDerecho === "laboratorio" && (
        <Suspense
          fallback={
            <div className="flex flex-1 items-center justify-center text-[13px]" style={{ color: pal.tintaSuave }}>
              Cargando Laboratorio Políglota...
            </div>
          }
        >
          <LaboratorioCodigoVivo
            key={`${lenguajeLabActivo}-${codigoLabInicial ? codigoLabInicial.length : 0}`}
            cliente={cliente}
            pal={pal}
            lenguajeInicial={lenguajeLabActivo}
            codigoInicial={codigoLabInicial}
            onCerrar={() => onCambiarPanelDerecho(null)}
          />
        </Suspense>
      )}
        </>
      )}
    </aside>
  );

  // Cuando hay panel lateral abierto: Split-Pane real redimensionable (`react-resizable-panels`) en escritorio
  if (panelDerecho !== null) {
    return (
      <div className="min-h-0 flex-1 overflow-hidden">
        <Group orientation="horizontal" id="esme-split-estudio" className="flex h-full w-full">
          <Panel id="esme-split-chat" defaultSize="54%" minSize="34%">
            {columnaChat}
          </Panel>
          <Separator
            data-testid="separador-split-pane"
            className="w-[3px] shrink-0 cursor-col-resize transition-colors"
            style={{ backgroundColor: pal.linea }}
          />
          <Panel id="esme-split-derecho" defaultSize="46%" minSize="30%">
            {panelLateral}
          </Panel>
        </Group>
      </div>
    );
  }

  return <div className="min-h-0 flex-1 overflow-hidden">{columnaChat}</div>;
}
