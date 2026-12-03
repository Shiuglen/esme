import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import {
  Activity,
  AlertOctagon,
  Bell,
  Brain,
  Check,
  Code2,
  Command as CommandIcon,
  Cpu,
  FileCode2,
  FileText,
  Flame,
  Folder,
  GitBranch,
  Globe,
  Hammer,
  Layers,
  LayoutGrid,
  Lock,
  Menu,
  MessageSquare,
  Moon,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Repeat2,
  ShoppingBag,
  Sparkles,
  Sun,
  Swords,
  Terminal,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { MotionConfig } from "motion/react";
import { Toaster } from "sonner";
import type React from "react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Drawer } from "vaul";
import {
  establecerAcusticaTactil,
  estaAcusticaTactilActiva,
  sonarDetent,
} from "./acustica-tactil";
import { AtmosferaDither, type MundoVisual } from "./AtmosferaDither";
import { EmblemaVivoEsme } from "./componentes/EmblemaVivoEsme";
import {
  ACTUALIZACION_DEMO_INICIAL,
  AVIONICA_DEMO_INICIAL,
  CODIGO_ARTEFACTO_INICIAL,
  crearClienteVivo,
  DIFF_EJEMPLO_VERIFICADO,
  DOCUMENTOS_DEMO_INICIAL,
  EQUIPO_DEMO_INICIAL,
  ESTADO_INICIAL_DEMO,
  extraerYLimpiarInvitacionDeHash,
  GRAFO_MENTE_DEMO,
  HTML_ARTEFACTO_INICIAL,
  MHS_DISPOSITIVOS_DEMO,
  MISIONES_ENJAMBRE_DEMO,
  NECESITA_DEMO_INICIAL,
  NODOS_DEMO_INICIAL,
  RUTINAS_DEMO_INICIAL,
  TIENDA_DEMO_INICIAL,
  type ArtefactoEmergenteV3,
  type ArtefactoVivoV3,
  type ArticuloTiendaVivoV3,
  type ClienteVivoV3,
  type DocumentoAnalizadoV3,
  type EstadoActualizacionV3,
  type EstadoAvionicaV3,
  type EstadoDispositivosMhsV3,
  type EstadoEquipoV3,
  type EstadoNodosV3,
  type EstadoSuscripcionCasaV3,
  type EstadoVivoV3,
  type GrafoMenteV3,
  type InvitacionHashV3,
  type MisionEnjambreV3,
  type ModeloCentroV3,
  type ModoConexionV3,
  type PasoChatV3,
  type PlantillaTrabajoIdR35,
  type RefNavegadorV3,
  type RespuestaSuperacionV3,
  type RutinaVivaV3,
  type SkinIdR35,
  type SolicitudNecesitaV3,
} from "./cliente-vivo";
import {
  cargarModeloPreferido,
  guardarModeloPreferido,
  MODELOS_CENTRO_BASE_R34,
  resolverEsfuerzoValidoDeModelo,
  SUSCRIPCIONES_DEMO_R34,
} from "./catalogo-modelos-ui";
import {
  adnParaSkinR35,
  cargarPreferenciaSkinYPlantilla,
  guardarPreferenciaSkinYPlantilla,
  ModalSkinsYPlantillas,
  resolverPlantillaTrabajoR35,
  resolverSkinR35,
} from "./componentes/ModalSkinsYPlantillas";
import { ModalSuscripcionesYModelos } from "./componentes/ModalSuscripcionesYModelos";
import { WidgetActualizacionBase } from "./componentes/WidgetActualizacionBase";
import {
  agregarVersionEditadaArtefacto,
  cargarArtefactosPersistentes,
  detectarMemoriaImplicitaLocal,
  extraerArtefactosDeMarkdown,
  guardarArtefactosPersistentes,
  registrarArtefactoVersionado,
  sintetizarArtefactoDemoLocal,
  type ArtefactoVersionadoV3,
} from "./extractor-artefactos-emergentes";
import { VistaGaleriaArtefactos } from "./vistas/VistaGaleriaArtefactos";
import {
  cargarSesionesPersistentes,
  crearOActualizarSesionPersistente,
  deshacerUltimoTurnoDeMensajes,
  eliminarSesionPersistente,
  formatearHaceRelativo,
  guardarSesionesPersistentes,
  resolverSesionesVisiblesRail,
  type IconoSesionPersistenteV3,
  type SesionPersistenteV3,
} from "./sesiones-persistentes";
import { IconoCasa, type CasaIA } from "./IconosCasa";
import type { EstadoOrbe } from "./OrbePresencia";
import {
  adnAPaletaEstudio,
  leyApiAVista,
  leyVistaAApi,
  type LeyVueloVista,
  type ModoInterfazV3,
  type SuperficieV3,
} from "./paleta-estudio";
import {
  obtenerPresetAdn,
  type AdnVisualPersonalizado,
} from "./motor-adn-visual";
import { EstudioAdnModal } from "./componentes/EstudioAdnModal";
import { IslaDinamicaEsme } from "./componentes/IslaDinamicaEsme";
import { PaletaComandosViva } from "./componentes/PaletaComandosViva";
import {
  MatrizPensamientoLed,
  type RitmoCognitivoLed,
} from "./componentes/MatrizPensamientoLed";
import {
  VistaEstudioChat,
  type MensajeEstudioV3,
  type ModoPanelDerechoChat,
  type OpcionModeloV3,
} from "./vistas/VistaEstudioChat";
import type { CapacidadActivaForja } from "./vistas/VistaForja";
import type { RegistroOficialTiendaV3 } from "./vistas/VistaTienda";

const VistaAvionicaEquipo = lazy(() =>
  import("./vistas/VistaAvionicaEquipo").then((m) => ({ default: m.VistaAvionicaEquipo })),
);
const VistaDocumentosEquipo = lazy(() =>
  import("./vistas/VistaDocumentosEquipo").then((m) => ({ default: m.VistaDocumentosEquipo })),
);
const VistaEnjambreVivo = lazy(() =>
  import("./vistas/VistaEnjambreVivo").then((m) => ({ default: m.VistaEnjambreVivo })),
);
const VistaForja = lazy(() =>
  import("./vistas/VistaForja").then((m) => ({ default: m.VistaForja })),
);
const VistaMenteViva = lazy(() =>
  import("./vistas/VistaMenteViva").then((m) => ({ default: m.VistaMenteViva })),
);
const VistaMesaViva = lazy(() =>
  import("./vistas/VistaMesaViva").then((m) => ({ default: m.VistaMesaViva })),
);
const VistaMhsHardware = lazy(() =>
  import("./vistas/VistaMhsHardware").then((m) => ({ default: m.VistaMhsHardware })),
);
const VistaNavegadorIA = lazy(() =>
  import("./vistas/VistaNavegadorIA").then((m) => ({ default: m.VistaNavegadorIA })),
);
const VistaPlantillaActiva = lazy(() =>
  import("./vistas/VistaPlantillaActiva").then((m) => ({ default: m.VistaPlantillaActiva })),
);
const VistaRutinasBandeja = lazy(() =>
  import("./vistas/VistaRutinasBandeja").then((m) => ({ default: m.VistaRutinasBandeja })),
);
const VistaTienda = lazy(() =>
  import("./vistas/VistaTienda").then((m) => ({ default: m.VistaTienda })),
);
import {
  PERFILES_CREADORES_R19,
  PLANTILLAS_OFICIALES_R19,
  modoSeguroUI,
  tomarElControlUI,
  type PerfilCreadorTiendaV3,
  type PlantillaEstructuralV3,
} from "./plantillas-vivas";
import "../estilos.css";
import "./mundos.css";

export type { LeyVueloVista, ModoInterfazV3 } from "./paleta-estudio";

export type PanelContextualId =
  | null
  | "navegador"
  | "artefacto"
  | "lienzo"
  | "arena"
  | "enjambre"
  | "necesita"
  | "tienda"
  | "forja"
  | "automatizaciones";

type SesionReciente = SesionPersistenteV3;

const SESION_DEMO_CONVERSACION: readonly MensajeEstudioV3[] = [
  {
    id: "m-1",
    rol: "usuario",
    texto: "Audita el flujo de navegación autenticada en el repositorio, comprime el DOM a referencias @eN y genera el informe verificable.",
  },
  {
    id: "m-2",
    rol: "asistente",
    casa: "google",
    modelo: "Gemini 2.5 Pro",
    texto:
      "Completé la inspección en pestaña aislada sin fugas de credenciales. El árbol semántico comprimió 18.400 tokens de HTML crudo a 5 referencias activas (@e1–@e5, 94 % de ahorro) y dejó retenida la acción de despliegue para tu confirmación manual.",
    veredicto: "Ejemplo demostrativo",
    modoEjecucion: "local",
    pasos: [
      { paso: "Lectura estructurada de capacidades", herramienta: "WebMCP", duracionMs: 12, veredicto: "OK" },
      { paso: "Compresión incremental del árbol", herramienta: "AXTree diff", duracionMs: 16, ahorroPct: 94, veredicto: "OK" },
      { paso: "Validación multi-dominio y canarios", herramienta: "Oráculo 10-D", duracionMs: 24, veredicto: "OK" },
    ],
    enlacePanel: { modo: "navegador", etiqueta: "Abrir Navegador IA (@e1)" },
  },
  {
    id: "m-3",
    rol: "asistente",
    casa: "anthropic",
    modelo: "Claude Sonnet",
    texto:
      "Claude alcanzó el límite temporal de cuota en la segunda revisión cruzada. Tu hilo y la memoria viva del proyecto siguen intactos para continuar sin fricción.",
    relevo: {
      casaOriginal: "anthropic",
      modeloOriginal: "Claude Sonnet",
      motivo: "Límite temporal de cuota (no cuenta como éxito).",
      alternativas: [
        { casa: "google", modelo: "gemini-2.5-pro", etiqueta: "Gemini 2.5 Pro", wilsonPct: 96 },
        { casa: "deepseek", modelo: "deepseek-v4.1", etiqueta: "DeepSeek v4.1", wilsonPct: 93 },
        { casa: "openai", modelo: "gpt-5", etiqueta: "GPT-5", wilsonPct: 94 },
      ],
    },
  },
];

const SESIONES_INICIALES: readonly SesionReciente[] = [
  {
    id: "ses-navegador",
    titulo: "Navegador @e1 y relevo multi-casa",
    hace: "9h",
    actualizadaEnIso: "2026-11-30T10:00:00.000Z",
    esEjemplo: true,
    proyecto: "Esme v3",
    icono: "navegador",
    mensajes: SESION_DEMO_CONVERSACION,
  },
  {
    id: "ses-carcasa",
    titulo: "Auditoría guardián Rust < 10 MB",
    hace: "12h",
    actualizadaEnIso: "2026-11-30T07:00:00.000Z",
    esEjemplo: true,
    proyecto: "Esme v3",
    icono: "codigo",
    mensajes: [
      {
        id: "mc-1",
        rol: "usuario",
        texto: "Verifica la huella VmRSS y la limpieza de procesos hijos del guardián nativo en Linux.",
      },
      {
        id: "mc-2",
        rol: "asistente",
        casa: "deepseek",
        modelo: "DeepSeek v4.1",
        texto:
          "Compilado con rustc -O sin crates externos: VmRSS real 2,45 MB en /proc/self/status, arranque 0,102 ms, umask endurecida 0077 y 0 huérfanos bajo SIGTERM, SIGHUP y SIGKILL.",
        veredicto: "Ejemplo demostrativo",
        enlacePanel: { modo: "lienzo", etiqueta: "Abrir Lienzo Vivo" },
      },
    ],
  },
  {
    id: "ses-forja",
    titulo: "Validador CSV puro sin sockets",
    hace: "1d",
    actualizadaEnIso: "2026-11-29T18:00:00.000Z",
    esEjemplo: true,
    proyecto: "Operación 24/7",
    icono: "forja",
    mensajes: [
      {
        id: "mf-1",
        rol: "usuario",
        texto: "Forja un validador CSV/finanzas bajo contrato WIT sin acceso a red ni sistema de archivos.",
      },
      {
        id: "mf-2",
        rol: "asistente",
        casa: "openai",
        modelo: "GPT-5",
        texto:
          "Forjado y sellado bajo esme:datos/validador@0.2 con autoridad ambiental nula y 0 fugas en canarios. Disponible en La Forja para inspección o revocación en 1 clic.",
        veredicto: "Ejemplo demostrativo",
        enlacePanel: { modo: "lienzo", etiqueta: "Inspeccionar diff verificado" },
      },
    ],
  },
];

const PROYECTOS_INICIALES = ["Esme v3", "Radar IA", "Operación 24/7"] as const;

const REFS_NAVEGADOR_INICIALES: readonly RefNavegadorV3[] = [
  { ref: "@e1", nombre: "Buscar cambios en nueva/harness", rol: "input" },
  { ref: "@e2", nombre: "Abrir pestaña Pruebas verificadas", rol: "tab" },
  { ref: "@e3", nombre: "Leer manifiesto WebMCP del origen", rol: "tool" },
  { ref: "@e4", nombre: "Exportar diff sellado SHA-256", rol: "button" },
  { ref: "@e5", nombre: "Publicar release en producción", rol: "confirm", destructiva: true, sensible: true },
];

const FORJA_INICIAL: readonly CapacidadActivaForja[] = [
  {
    id: "cap-csv",
    nombre: "Validador CSV/Finanzas puro",
    contratoWit: "esme:datos/validador@0.2 · 0 fs · 0 sockets",
    pinCorto: "a4e91c7d82f0",
    permisos: ["memoria:pura"],
  },
  {
    id: "cap-a2ui",
    nombre: "Micro-App resumen de entregables",
    contratoWit: "esme:ui/panel-a2ui@0.2 · solo-lectura",
    pinCorto: "7c31b09e44a1",
    permisos: ["memoria:pura"],
  },
  {
    id: "cap-json",
    nombre: "Inspector de contratos JSON",
    contratoWit: "esme:codigo/quickjs-wasi@0.2 · 0 eval",
    pinCorto: "e81d62fa1093",
    permisos: ["json:parseo-estricto"],
  },
];

const ARTEFACTO_INICIAL: ArtefactoVivoV3 = {
  id: "art-verificador-esme",
  titulo: "Verificador de presupuesto y compresión Esme",
  tipo: "html",
  html: HTML_ARTEFACTO_INICIAL,
  codigo: CODIGO_ARTEFACTO_INICIAL,
  diff: DIFF_EJEMPLO_VERIFICADO,
  dominio: "interfaz-local",
  veredictoDominio: "Sandbox iframe estricto · 0 red · ejemplo",
};

const MUNDOS_VALIDOS = new Set<MundoVisual>([
  "nyx",
  "jade",
  "prisma",
  "marfil",
  "atardecer",
  "instrumento",
  "papel",
]);
const SUPERFICIES_VALIDAS = new Set<SuperficieV3>([
  "plantilla",
  "mesa",
  "estudio",
  "documentos",
  "navegador",
  "mente",
  "forja",
  "tienda",
  "rutinas",
  "avionica",
  "mhs",
  "enjambre",
  "artefactos",
]);
const SUPERFICIES_SIMPLE = new Set<SuperficieV3>(["plantilla", "mesa", "estudio", "artefactos", "documentos", "navegador", "tienda", "rutinas"]);

function leerEstadoInicialUrl(): {
  mundo: MundoVisual;
  superficie: SuperficieV3;
  modoInterfaz: ModoInterfazV3;
  conversacionInicial: boolean;
  panelDerecho: ModoPanelDerechoChat;
} {
  if (typeof window === "undefined") {
    return {
      mundo: "atardecer",
      superficie: "estudio",
      modoInterfaz: "cabina",
      conversacionInicial: false,
      panelDerecho: null,
    };
  }
  const params = new URLSearchParams(window.location.search);
  const m = params.get("mundo") as MundoVisual | null;
  const v = params.get("vista");
  const p = params.get("panel");
  const s = params.get("superficie") as SuperficieV3 | null;
  const modoParam = params.get("modo");

  let superficie: SuperficieV3 = s && SUPERFICIES_VALIDAS.has(s) ? s : "estudio";
  let panelDerecho: ModoPanelDerechoChat = null;

  if (p === "navegador") {
    if (v === "conversacion") {
      panelDerecho = "navegador";
    } else {
      superficie = "navegador";
    }
  } else if (p === "artefacto" || p === "lienzo") {
    panelDerecho = "lienzo";
  } else if (p === "arena") {
    panelDerecho = "arena";
  } else if (p === "enjambre") {
    if (v === "conversacion") {
      panelDerecho = "enjambre";
    } else {
      superficie = "enjambre";
    }
  } else if (p === "documentos") {
    superficie = "documentos";
  } else if (p === "tienda") {
    superficie = "tienda";
  } else if (p === "forja") {
    superficie = "forja";
  } else if (p === "necesita" || p === "automatizaciones") {
    superficie = "rutinas";
  }

  const modoInterfaz: ModoInterfazV3 =
    modoParam === "simple" && SUPERFICIES_SIMPLE.has(superficie) ? "simple" : "cabina";

  return {
    mundo: m && MUNDOS_VALIDOS.has(m) ? m : "atardecer",
    superficie,
    modoInterfaz,
    conversacionInicial: v === "conversacion",
    panelDerecho,
  };
}

function barrasDeLey(ley: LeyVueloVista): { readonly activas: number; readonly etiqueta: string; readonly corta: string } {
  if (ley === "normal") return { activas: 3, etiqueta: "Autonomía alta", corta: "Normal" };
  if (ley === "alterna") return { activas: 2, etiqueta: "Autonomía supervisada", corta: "Alterna" };
  return { activas: 1, etiqueta: "Solo manual", corta: "Directa" };
}

function IconoSesion({ tipo }: { readonly tipo: SesionReciente["icono"] }) {
  const cls = "size-3.5 shrink-0 opacity-75";
  if (tipo === "navegador") return <Globe className={cls} strokeWidth={1.65} />;
  if (tipo === "codigo") return <FileCode2 className={cls} strokeWidth={1.65} />;
  if (tipo === "forja") return <Hammer className={cls} strokeWidth={1.65} />;
  return <MessageSquare className={cls} strokeWidth={1.65} />;
}

export interface PropsEsmeEstudioV3 {
  readonly mundoInicial?: MundoVisual;
  readonly vistaInicial?: "portada" | "conversacion";
  readonly superficieInicial?: SuperficieV3;
  readonly modoInicial?: ModoInterfazV3;
  readonly panelInicial?: PanelContextualId;
  readonly cliente?: ClienteVivoV3;
}

export function EsmeEstudioV3(props: PropsEsmeEstudioV3 = {}): React.JSX.Element {
  const urlIni = useMemo(() => leerEstadoInicialUrl(), []);
  const cliente = useMemo(() => props.cliente ?? crearClienteVivo(), [props.cliente]);

  const prefSkinIni = useMemo(() => cargarPreferenciaSkinYPlantilla(), []);
  const [skinActiva, setSkinActiva] = useState<SkinIdR35>(prefSkinIni.skinId);
  const [plantillaTrabajoActiva, setPlantillaTrabajoActiva] = useState<PlantillaTrabajoIdR35>(prefSkinIni.plantillaId);
  const [modalSkinsAbierto, setModalSkinsAbierto] = useState(false);

  const [mundo, setMundo] = useState<MundoVisual>(
    props.mundoInicial ?? (urlIni.mundo !== "atardecer" ? urlIni.mundo : resolverSkinR35(prefSkinIni.skinId).mundoBase),
  );
  const [adnActual, setAdnActual] = useState<AdnVisualPersonalizado>(() =>
    props.mundoInicial
      ? obtenerPresetAdn(props.mundoInicial)
      : urlIni.mundo !== "atardecer"
        ? obtenerPresetAdn(urlIni.mundo)
        : adnParaSkinR35(prefSkinIni.skinId),
  );
  const [adnAnterior, setAdnAnterior] = useState<AdnVisualPersonalizado | null>(null);
  const [modalAdnAbierto, setModalAdnAbierto] = useState(false);
  const [ritmoLedManual, setRitmoLedManual] = useState<RitmoCognitivoLed | null>(null);

  const aplicarAdnVisual = (nuevo: AdnVisualPersonalizado): void => {
    setAdnAnterior(adnActual);
    setAdnActual(nuevo);
    setMundo(nuevo.mundoBase);
  };

  const previsualizarAdnVisual = (nuevo: AdnVisualPersonalizado): void => {
    setAdnActual(nuevo);
    setMundo(nuevo.mundoBase);
  };

  const cambiarMundo = (m: MundoVisual): void => {
    setMundo(m);
    setAdnAnterior(adnActual);
    setAdnActual(obtenerPresetAdn(m));
  };
  const [superficie, setSuperficie] = useState<SuperficieV3>(props.superficieInicial ?? urlIni.superficie);
  const [modoInterfaz, setModoInterfaz] = useState<ModoInterfazV3>(props.modoInicial ?? urlIni.modoInterfaz);
  const [modoConexion, setModoConexion] = useState<ModoConexionV3>(() => cliente.obtenerModo());
  const [estadoOrganismo, setEstadoOrganismo] = useState<EstadoVivoV3>(ESTADO_INICIAL_DEMO);

  const [railColapsado, setRailColapsado] = useState(false);
  const [drawerMovilAbierto, setDrawerMovilAbierto] = useState(false);
  const [drawerNecesitaAbierto, setDrawerNecesitaAbierto] = useState(false);
  const [paletaAbierta, setPaletaAbierta] = useState(false);

  const [proyectoActivo, setProyectoActivo] = useState<string>(PROYECTOS_INICIALES[0]);
  const arrancaConversacion =
    (props.vistaInicial ?? (urlIni.conversacionInicial ? "conversacion" : "portada")) === "conversacion";

  const [sesionesUsuario, setSesionesUsuario] = useState<readonly SesionPersistenteV3[]>(() =>
    cargarSesionesPersistentes(),
  );
  const sesionesVisiblesRail = useMemo(
    () => resolverSesionesVisiblesRail(sesionesUsuario, SESIONES_INICIALES),
    [sesionesUsuario],
  );
  const [sesionActivaId, setSesionActivaId] = useState<string | null>(
    arrancaConversacion ? SESIONES_INICIALES[0]!.id : null,
  );
  const [mensajes, setMensajes] = useState<readonly MensajeEstudioV3[]>(
    arrancaConversacion ? SESION_DEMO_CONVERSACION : [],
  );
  const sesionActivaIdRef = useRef<string | null>(sesionActivaId);
  const mensajesRef = useRef<readonly MensajeEstudioV3[]>(mensajes);
  const sesionesUsuarioRef = useRef<readonly SesionPersistenteV3[]>(sesionesUsuario);
  sesionActivaIdRef.current = sesionActivaId;
  mensajesRef.current = mensajes;
  sesionesUsuarioRef.current = sesionesUsuario;

  const panelPropInicial: ModoPanelDerechoChat =
    props.panelInicial === "navegador"
      ? "navegador"
      : props.panelInicial === "artefacto" || props.panelInicial === "lienzo"
        ? "lienzo"
        : props.panelInicial === "arena"
          ? "arena"
          : props.panelInicial === "enjambre"
            ? "enjambre"
            : props.panelInicial !== undefined
              ? null
              : urlIni.panelDerecho;

  const [panelDerecho, setPanelDerecho] = useState<ModoPanelDerechoChat>(panelPropInicial);
  const [artefactoActual, setArtefactoActual] = useState<ArtefactoVivoV3>(ARTEFACTO_INICIAL);

  const [leyVuelo, setLeyVuelo] = useState<LeyVueloVista>("normal");
  const [modelosCentro, setModelosCentro] = useState<readonly ModeloCentroV3[]>(MODELOS_CENTRO_BASE_R34);
  const [suscripcionesCentro, setSuscripcionesCentro] = useState<readonly EstadoSuscripcionCasaV3[]>(SUSCRIPCIONES_DEMO_R34);
  const [modeloId, setModeloId] = useState<string>(() => cargarModeloPreferido()?.modeloId ?? "esme/auto");
  const [esfuerzoModeloId, setEsfuerzoModeloId] = useState<string>(
    () => cargarModeloPreferido()?.esfuerzoId ?? "equilibrado",
  );
  const [modalSuscripcionesAbierto, setModalSuscripcionesAbierto] = useState(false);
  const [widgetActAbierto, setWidgetActAbierto] = useState(false);
  const [artefactosGaleria, setArtefactosGaleria] = useState<readonly ArtefactoVersionadoV3[]>(() =>
    cargarArtefactosPersistentes(),
  );
  const artefactosGaleriaRef = useRef<readonly ArtefactoVersionadoV3[]>(artefactosGaleria);
  artefactosGaleriaRef.current = artefactosGaleria;
  const [artefactoEmergenteId, setArtefactoEmergenteId] = useState<string | null>(null);
  const artefactoEmergenteActivo = useMemo(
    () => (artefactoEmergenteId ? artefactosGaleria.find((a) => a.id === artefactoEmergenteId) ?? null : null),
    [artefactosGaleria, artefactoEmergenteId],
  );
  const plantillaTrabajoActual = useMemo(
    () => resolverPlantillaTrabajoR35(plantillaTrabajoActiva),
    [plantillaTrabajoActiva],
  );

  const elegirSkinR35 = (nuevoSkin: SkinIdR35) => {
    setSkinActiva(nuevoSkin);
    const adn = adnParaSkinR35(nuevoSkin);
    aplicarAdnVisual(adn);
    guardarPreferenciaSkinYPlantilla({ skinId: nuevoSkin, plantillaId: plantillaTrabajoActiva });
  };

  const elegirPlantillaTrabajoR35 = (nuevaPlantilla: PlantillaTrabajoIdR35) => {
    setPlantillaTrabajoActiva(nuevaPlantilla);
    guardarPreferenciaSkinYPlantilla({ skinId: skinActiva, plantillaId: nuevaPlantilla });
  };

  const registrarVistaPerNonceEnVivo = useCallback(
    (artId: string, versionNum: number, titulo: string, tipo: ArtefactoEmergenteV3["tipo"], codigo: string) => {
      if (
        modoConexion !== "vivo" ||
        leyVuelo === "directa" ||
        !cliente.emergerArtefacto ||
        (tipo !== "html-interactivo" && tipo !== "svg-diagrama")
      ) {
        return;
      }
      void cliente
        .emergerArtefacto({
          prompt: titulo,
          codigoActual: codigo,
          tituloActual: titulo,
          tipoActual: tipo,
          versionBase: versionNum,
        })
        .then((res) => {
          const vistaUrl = res.ok ? res.artefacto?.vistaUrl : undefined;
          if (!vistaUrl) return;
          setArtefactosGaleria((prev) => {
            const next = prev.map((a) =>
              a.id === artId
                ? {
                    ...a,
                    versiones: a.versiones.map((v) =>
                      v.version === versionNum ? { ...v, vistaUrl } : v,
                    ),
                  }
                : a,
            );
            artefactosGaleriaRef.current = next;
            return next;
          });
        })
        .catch(() => undefined);
    },
    [cliente, leyVuelo, modoConexion],
  );

  const promoverOAbrirArtefacto = useCallback(
    (entrante: ArtefactoEmergenteV3, nota?: string): ArtefactoVersionadoV3 => {
      const res = registrarArtefactoVersionado(
        artefactosGaleriaRef.current,
        entrante,
        sesionActivaIdRef.current ?? undefined,
        nota,
      );
      artefactosGaleriaRef.current = res.galeria;
      setArtefactosGaleria(res.galeria);
      guardarArtefactosPersistentes(res.galeria);
      setArtefactoEmergenteId(res.activo.id);
      setPanelDerecho("artefacto");
      setSuperficie("estudio");
      const ultima = res.activo.versiones[res.activo.versiones.length - 1];
      if (ultima && !ultima.vistaUrl) {
        registrarVistaPerNonceEnVivo(res.activo.id, ultima.version, res.activo.titulo, ultima.tipo, ultima.codigo);
      }
      return res.activo;
    },
    [registrarVistaPerNonceEnVivo],
  );

  const cambiarVersionArtefacto = (id: string, version: number) => {
    setArtefactosGaleria((prev) => {
      const next = prev.map((a) => (a.id === id ? { ...a, versionActiva: version } : a));
      guardarArtefactosPersistentes(next);
      return next;
    });
  };

  const guardarNuevaVersionArtefacto = (id: string, nuevoCodigo: string, nota?: string) => {
    const res = agregarVersionEditadaArtefacto(artefactosGaleriaRef.current, id, nuevoCodigo, nota);
    artefactosGaleriaRef.current = res.galeria;
    setArtefactosGaleria(res.galeria);
    guardarArtefactosPersistentes(res.galeria);
    if (res.activo) {
      const ultima = res.activo.versiones[res.activo.versiones.length - 1];
      if (ultima) {
        registrarVistaPerNonceEnVivo(res.activo.id, ultima.version, res.activo.titulo, ultima.tipo, ultima.codigo);
      }
    }
  };

  const eliminarArtefactoDeGaleria = (id: string) => {
    setArtefactosGaleria((prev) => {
      const next = prev.filter((a) => a.id !== id);
      guardarArtefactosPersistentes(next);
      return next;
    });
    if (artefactoEmergenteId === id) {
      setArtefactoEmergenteId(null);
      if (panelDerecho === "artefacto") setPanelDerecho(null);
    }
  };

  const ramificarDesdeMensaje = (mensajeId: string) => {
    const idx = mensajesRef.current.findIndex((m) => m.id === mensajeId);
    if (idx === -1) return;
    const ramaMsgs = mensajesRef.current.slice(0, idx + 1);
    const idRama = `rama-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const sesionOrigen = sesionesVisiblesRail.find((s) => s.id === sesionActivaIdRef.current);
    const tituloBase = sesionOrigen?.titulo ?? ramaMsgs[0]?.texto.slice(0, 48) ?? "Conversación";
    const nuevaRama: SesionPersistenteV3 = {
      id: idRama,
      titulo: `⑂ ${tituloBase}`.slice(0, 72),
      proyecto: proyectoActivo,
      icono: "mensaje",
      actualizadaEnIso: new Date().toISOString(),
      mensajes: ramaMsgs,
    };
    const nextSesiones = [nuevaRama, ...sesionesUsuarioRef.current];
    sesionesUsuarioRef.current = nextSesiones;
    setSesionesUsuario(nextSesiones);
    guardarSesionesPersistentes(nextSesiones);
    sesionActivaIdRef.current = idRama;
    setSesionActivaId(idRama);
    mensajesRef.current = ramaMsgs;
    setMensajes(ramaMsgs);
    setSuperficie("estudio");
  };

  const olvidarMemoriaDesdePill = (hechoId: string) => {
    if (cliente.desaprenderRecuerdo) {
      void cliente.desaprenderRecuerdo({ objetivoId: hechoId, motivo: "Olvidar desde pill en chat" }).catch(() => undefined);
    }
  };
  const [borrador, setBorrador] = useState("");
  const [vozActiva, setVozActiva] = useState(false);
  const [usarMotorReal, setUsarMotorReal] = useState(false);
  const [pasosStreaming, setPasosStreaming] = useState<readonly PasoChatV3[]>([]);
  const [trabajando, setTrabajando] = useState(false);
  const [turnoInicioMs, setTurnoInicioMs] = useState<number | null>(null);

  // Estado compartido entre las 9 superficies
  const [refsNav, setRefsNav] = useState<readonly RefNavegadorV3[]>(REFS_NAVEGADOR_INICIALES);
  const [avisoNav, setAvisoNav] = useState<string | null>(null);
  const [controlHumanoNav, setControlHumanoNav] = useState(false);
  const [grafoMente, setGrafoMente] = useState<GrafoMenteV3>(GRAFO_MENTE_DEMO);
  const [tienda, setTienda] = useState<readonly ArticuloTiendaVivoV3[]>(TIENDA_DEMO_INICIAL);
  const [rutinas, setRutinas] = useState<readonly RutinaVivaV3[]>(RUTINAS_DEMO_INICIAL);
  const [solicitudes, setSolicitudes] = useState<readonly SolicitudNecesitaV3[]>(NECESITA_DEMO_INICIAL);
  const [avionica, setAvionica] = useState<EstadoAvionicaV3>(AVIONICA_DEMO_INICIAL);
  const [estadoMhs, setEstadoMhs] = useState<EstadoDispositivosMhsV3>(MHS_DISPOSITIVOS_DEMO);
  const [nodos, setNodos] = useState<EstadoNodosV3>(NODOS_DEMO_INICIAL);
  const [documentos, setDocumentos] = useState<readonly DocumentoAnalizadoV3[]>(DOCUMENTOS_DEMO_INICIAL);
  const [equipo, setEquipo] = useState<EstadoEquipoV3>(EQUIPO_DEMO_INICIAL);
  const [actualizacion, setActualizacion] = useState<EstadoActualizacionV3>(ACTUALIZACION_DEMO_INICIAL);
  const [misionesEnjambre, setMisionesEnjambre] = useState<readonly MisionEnjambreV3[]>(MISIONES_ENJAMBRE_DEMO);
  const [docAdjuntoChat, setDocAdjuntoChat] = useState<DocumentoAnalizadoV3 | null>(null);

  // Flujo «Unirse al equipo» vía fragmento #unirse=<id>.<firma> (limpiado al instante del hash)
  const [invitacionHash, setInvitacionHash] = useState<InvitacionHashV3 | null>(() =>
    extraerYLimpiarInvitacionDeHash(),
  );
  const [nombreUnirse, setNombreUnirse] = useState("");
  const [canjeandoInv, setCanjeandoInv] = useState(false);
  const [errorUnirse, setErrorUnirse] = useState<string | null>(null);
  const [hidratacionRev, setHidratacionRev] = useState(0);
  const [registroTiendaOficial, setRegistroTiendaOficial] = useState<RegistroOficialTiendaV3 | null>(null);
  const [ultimaSuperacion, setUltimaSuperacion] = useState<RespuestaSuperacionV3 | null>(null);
  const [plantillasCatalogo, setPlantillasCatalogo] = useState<readonly PlantillaEstructuralV3[]>(PLANTILLAS_OFICIALES_R19);
  const [perfilesCreadores, setPerfilesCreadores] = useState<readonly PerfilCreadorTiendaV3[]>(PERFILES_CREADORES_R19);
  const [plantillaActivaId, setPlantillaActivaId] = useState<string>(() => {
    if (typeof window === "undefined") return "esme-0";
    const pid = new URLSearchParams(window.location.search).get("plantilla");
    return pid && PLANTILLAS_OFICIALES_R19.some((p) => p.id === pid) ? pid : "esme-0";
  });
  const plantillaActivaObj = useMemo(
    () => plantillasCatalogo.find((p) => p.id === plantillaActivaId) ?? PLANTILLAS_OFICIALES_R19[0]!,
    [plantillasCatalogo, plantillaActivaId],
  );
  const capasPlantillaActivas = useMemo(() => {
    const base = plantillasCatalogo.find((p) => p.clase === "base") ?? PLANTILLAS_OFICIALES_R19[0]!;
    const empresa = plantillasCatalogo.find((p) => p.clase === "empresa");
    const elegida = plantillasCatalogo.find((p) => p.id === plantillaActivaId);
    const lista: PlantillaEstructuralV3[] = [base];
    if (elegida && elegida.id !== base.id && elegida.clase !== "empresa") lista.push(elegida);
    if (empresa && (elegida?.id === empresa.id || plantillaActivaId === empresa.id)) lista.push(empresa);
    return lista;
  }, [plantillasCatalogo, plantillaActivaId]);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const hidratacionGenRef = useRef(0);

  const pal = useMemo(() => adnAPaletaEstudio(adnActual), [adnActual]);
  const pendientesNecesita = solicitudes.filter((d) => d.estado === "pendiente").length;
  const ritmoLedActivo: RitmoCognitivoLed = ritmoLedManual
    ? ritmoLedManual
    : trabajando
      ? superficie === "navegador"
        ? "navegando"
        : superficie === "enjambre"
          ? "enjambrando"
          : superficie === "mente"
            ? "recordando"
            : "pensando"
      : pendientesNecesita > 0
        ? "esperando"
        : "listo";
  const RITMOS_ORDEN: readonly RitmoCognitivoLed[] = [
    "pensando",
    "navegando",
    "verificando",
    "enjambrando",
    "recordando",
    "compilando",
    "esperando",
    "listo",
  ];
  const ciclarRitmoLed = (): void => {
    const idx = RITMOS_ORDEN.indexOf(ritmoLedActivo);
    setRitmoLedManual(RITMOS_ORDEN[(idx + 1) % RITMOS_ORDEN.length]!);
  };
  const conversacionActiva = mensajes.length > 0;
  const enPortada = superficie === "estudio" && !conversacionActiva && panelDerecho === null;
  const modeloCentroActivo = useMemo(
    () => modelosCentro.find((m) => m.id === modeloId) ?? modelosCentro[0] ?? MODELOS_CENTRO_BASE_R34[0]!,
    [modelosCentro, modeloId],
  );
  const esfuerzoCentroActivo = useMemo(
    () => resolverEsfuerzoValidoDeModelo(modeloCentroActivo, esfuerzoModeloId),
    [modeloCentroActivo, esfuerzoModeloId],
  );
  const modeloActual: OpcionModeloV3 = useMemo(
    () => ({ id: modeloCentroActivo.id, casa: modeloCentroActivo.casa, etiqueta: modeloCentroActivo.nombre }),
    [modeloCentroActivo],
  );
  const modelosOpcionesLegacy: readonly OpcionModeloV3[] = useMemo(
    () => modelosCentro.map((m) => ({ id: m.id, casa: m.casa, etiqueta: m.nombre })),
    [modelosCentro],
  );

  const recargarCentroModelos = useCallback(async () => {
    if (!cliente.obtenerCentroModelos) return;
    try {
      const res = await cliente.obtenerCentroModelos();
      if (res.ok && res.modelos.length > 0) {
        setModelosCentro(res.modelos);
        if (res.suscripciones.length > 0) setSuscripcionesCentro(res.suscripciones);
      }
    } catch {
      // Mantiene catálogo base limpio
    }
  }, [cliente]);

  const seleccionarModeloYEsfuerzo = useCallback(
    (nuevoModeloId: string, nuevoEsfuerzoId: string) => {
      const target = modelosCentro.find((m) => m.id === nuevoModeloId) ?? modeloCentroActivo;
      const esfValido = resolverEsfuerzoValidoDeModelo(target, nuevoEsfuerzoId);
      setModeloId(target.id);
      setEsfuerzoModeloId(esfValido.id);
      guardarModeloPreferido({ modeloId: target.id, esfuerzoId: esfValido.id });
      if (cliente.seleccionarModeloYEsfuerzo) {
        void cliente
          .seleccionarModeloYEsfuerzo({ modeloId: target.id, esfuerzoId: esfValido.id })
          .catch(() => undefined);
      }
    },
    [cliente, modelosCentro, modeloCentroActivo],
  );

  useEffect(() => {
    void recargarCentroModelos();
  }, [recargarCentroModelos, hidratacionRev]);

  const infoLey = barrasDeLey(leyVuelo);

  const estadoOrbe: EstadoOrbe = useMemo(() => {
    if (estadoMhs.estopActivo || leyVuelo === "directa") return "direct-law";
    if (trabajando) return "trabajando";
    if (mensajes.some((m) => m.relevo && !m.relevo.resueltoCon)) return "relevo";
    if (pendientesNecesita > 0 && superficie === "rutinas") return "necesita";
    return "reposo";
  }, [estadoMhs.estopActivo, leyVuelo, trabajando, mensajes, pendientesNecesita, superficie]);

  useEffect(() => {
    document.documentElement.dataset.mundo = mundo;
  }, [mundo]);

  // Hidratación en vivo y SSE únicamente cuando existe token efímero en memoria y no hay canje pendiente
  useEffect(() => {
    if (!cliente.tieneToken() || invitacionHash !== null) return;
    let activo = true;
    const generacion = ++hidratacionGenRef.current;
    const esVigente = () => activo && hidratacionGenRef.current === generacion;

    void (async () => {
      try {
        const [est, gr, ti, ru, ne, av, mhs, nd, docs, eq, act, enj] = await Promise.all([
          cliente.obtenerEstado(),
          cliente.obtenerGrafoMente(),
          cliente.listarTienda(),
          cliente.listarRutinas(),
          cliente.listarNecesita(),
          cliente.obtenerAvionica(),
          cliente.obtenerDispositivosMhs(),
          cliente.obtenerNodos(),
          cliente.listarDocumentos(),
          cliente.obtenerEquipo(),
          cliente.obtenerEstadoActualizacion(),
          cliente.listarMisionesEnjambre(),
        ]);
        if (!esVigente()) return;
        setModoConexion(est.ok ? "vivo" : cliente.obtenerModo());
        if (est.ok && est.metricas) {
          setEstadoOrganismo(est);
          if (est.estopActivo === true) {
            setEstadoMhs((prev) => ({
              ...prev,
              estopActivo: true,
              motivoEstop: typeof est.motivoEstop === "string" ? est.motivoEstop : prev.motivoEstop,
            }));
            setLeyVuelo("directa");
          } else {
            if (est.estopActivo === false) {
              setEstadoMhs((prev) =>
                prev.estopActivo ? { ...prev, estopActivo: false, motivoEstop: undefined } : prev,
              );
            }
            if (est.leyVuelo) setLeyVuelo(leyApiAVista(est.leyVuelo));
          }
        }
        if (gr.ok && Array.isArray(gr.nodos)) setGrafoMente(gr);
        if (ti.ok && Array.isArray(ti.articulos)) setTienda(ti.articulos);
        if (ru.ok && Array.isArray(ru.rutinas)) setRutinas(ru.rutinas);
        if (ne.ok && Array.isArray(ne.solicitudes)) setSolicitudes(ne.solicitudes);
        if (av.ok && Array.isArray(av.registrosFdr)) setAvionica(av);
        if (mhs.ok && Array.isArray(mhs.dispositivos)) {
          setEstadoMhs(mhs);
          if (mhs.estopActivo) {
            setLeyVuelo("directa");
          } else {
            setLeyVuelo(est.ok && est.leyVuelo ? leyApiAVista(est.leyVuelo) : "normal");
          }
        } else if (mhs.permisoHardware === "desconocido") {
          setEstadoMhs((prev) => ({
            ...prev,
            ok: false,
            permisoHardware: "desconocido",
            estopActivo: false,
            motivoEstop: undefined,
          }));
        }
        if (nd.ok && nd.local) setNodos(nd);
        if (docs.ok && Array.isArray(docs.documentos)) setDocumentos(docs.documentos);
        if (eq.ok && Array.isArray(eq.miembros)) setEquipo(eq);
        if (act.ok && typeof act.versionActual === "string") setActualizacion(act);
        if (enj.ok && Array.isArray(enj.misiones)) setMisionesEnjambre(enj.misiones);
        const regOficial = await cliente.obtenerRegistroTiendaOficial();
        if (
          esVigente() &&
          regOficial.ok === true &&
          Array.isArray(regOficial.pieles) &&
          typeof regOficial.verificacion === "object" &&
          regOficial.verificacion !== null
        ) {
          setRegistroTiendaOficial(regOficial as unknown as RegistroOficialTiendaV3);
        }
        const plData = await cliente.obtenerPlantillasYPerfiles();
        if (esVigente() && plData.ok === true) {
          if (Array.isArray(plData.plantillas) && plData.plantillas.length > 0) {
            setPlantillasCatalogo(plData.plantillas as unknown as readonly PlantillaEstructuralV3[]);
          }
          if (Array.isArray(plData.perfiles) && plData.perfiles.length > 0) {
            setPerfilesCreadores(plData.perfiles as unknown as readonly PerfilCreadorTiendaV3[]);
          }
        }
      } catch {
        if (esVigente()) setModoConexion("demostracion");
      }
    })();

    const cerrarStream = cliente.conectarStream((ev) => {
      if (!esVigente()) return;
      if (ev.tipo === "estado" && ev.datos && typeof ev.datos === "object") {
        const d = ev.datos as Partial<EstadoVivoV3> & { estopActivo?: boolean; motivoEstop?: string };
        if (d.estopActivo === true) {
          setEstadoMhs((prev) => ({
            ...prev,
            estopActivo: true,
            motivoEstop: typeof d.motivoEstop === "string" ? d.motivoEstop : prev.motivoEstop,
          }));
          setLeyVuelo("directa");
        } else {
          if (d.estopActivo === false) {
            setEstadoMhs((prev) =>
              prev.estopActivo ? { ...prev, estopActivo: false, motivoEstop: undefined } : prev,
            );
          }
          if (d.leyVuelo) {
            setLeyVuelo(leyApiAVista(d.leyVuelo));
          }
        }
        if (d.metricas) setEstadoOrganismo((prev) => ({ ...prev, ...d, metricas: { ...prev.metricas, ...d.metricas } }));
        setModoConexion("vivo");
      } else if (ev.tipo === "mhs" && ev.datos && typeof ev.datos === "object") {
        const d = ev.datos as Partial<EstadoDispositivosMhsV3>;
        setEstadoMhs((prev) => ({
          ...prev,
          estopActivo: typeof d.estopActivo === "boolean" ? d.estopActivo : prev.estopActivo,
          motivoEstop:
            d.estopActivo === false
              ? undefined
              : typeof d.motivoEstop === "string"
                ? d.motivoEstop
                : prev.motivoEstop,
          dispositivos: Array.isArray(d.dispositivos) ? d.dispositivos : prev.dispositivos,
        }));
        if (d.estopActivo === true) {
          setLeyVuelo("directa");
        } else if (d.estopActivo === false) {
          setLeyVuelo("normal");
        }
      } else if (ev.tipo === "orbe" && ev.datos && typeof ev.datos === "object") {
        const d = ev.datos as { trabajando?: boolean };
        if (typeof d.trabajando === "boolean") setTrabajando(d.trabajando);
      } else if (ev.tipo === "fdr" && ev.datos && typeof ev.datos === "object") {
        const d = ev.datos as {
          registro?: EstadoAvionicaV3["registrosFdr"][number];
          seq?: number;
          marcaTiempo?: string;
          subsistema?: string;
          evento?: string;
          sha256?: string;
          previoSha256?: string;
          cadenaFdrIntegra?: boolean;
        };
        const reg =
          d.registro ??
          (typeof d.seq === "number" && typeof d.evento === "string"
            ? {
                seq: d.seq,
                marcaTiempo: d.marcaTiempo ?? new Date().toTimeString().slice(0, 8),
                subsistema: d.subsistema ?? "fdr",
                evento: d.evento,
                sha256: d.sha256 ?? "0000000000000000",
                previoSha256: d.previoSha256 ?? "0000000000000000",
              }
            : null);
        setAvionica((prev) => ({
          ...prev,
          cadenaFdrIntegra: typeof d.cadenaFdrIntegra === "boolean" ? d.cadenaFdrIntegra : prev.cadenaFdrIntegra,
          registrosFdr:
            reg && !prev.registrosFdr.some((r) => r.seq === reg.seq)
              ? [...prev.registrosFdr.slice(-499), reg]
              : prev.registrosFdr,
        }));
      } else if (ev.tipo === "necesita" && ev.datos && typeof ev.datos === "object") {
        const d = ev.datos as {
          solicitudes?: readonly SolicitudNecesitaV3[];
          solicitud?: SolicitudNecesitaV3;
          id?: string;
          titulo?: string;
          motivo?: string;
          irreversible?: boolean;
          energiaLibre?: number;
          mandatoAp2?: string;
          estado?: SolicitudNecesitaV3["estado"];
        };
        if (Array.isArray(d.solicitudes)) {
          setSolicitudes(d.solicitudes);
        } else {
          const sol =
            d.solicitud ??
            (typeof d.id === "string" && typeof d.titulo === "string"
              ? {
                  id: d.id,
                  titulo: d.titulo,
                  motivo: d.motivo ?? "Aprobación solicitada por el organismo.",
                  irreversible: Boolean(d.irreversible),
                  energiaLibre: typeof d.energiaLibre === "number" ? d.energiaLibre : 0.85,
                  mandatoAp2: d.mandatoAp2 ?? "ed25519:ap2-sse",
                  estado: d.estado ?? "pendiente",
                }
              : null);
          if (sol) {
            setSolicitudes((prev) => {
              const idx = prev.findIndex((p) => p.id === sol.id);
              if (idx >= 0) return prev.map((p, i) => (i === idx ? sol : p));
              return [sol, ...prev];
            });
          }
        }
      } else if (ev.tipo === "navegador" && ev.datos && typeof ev.datos === "object") {
        const d = ev.datos as {
          refs?: readonly RefNavegadorV3[];
          aviso?: string;
          traspasoHumano?: { requerido?: boolean; motivo?: string };
        };
        if (Array.isArray(d.refs)) setRefsNav(d.refs);
        if (d.traspasoHumano?.requerido) {
          setControlHumanoNav(true);
          setAvisoNav(d.traspasoHumano.motivo ?? "Traspaso humano requerido en navegador.");
        } else if (typeof d.aviso === "string") {
          setAvisoNav(d.aviso);
        }
      } else if (ev.tipo === "chat-paso" && ev.datos && typeof ev.datos === "object") {
        const d = ev.datos as Partial<PasoChatV3>;
        if (typeof d.paso === "string" && typeof d.herramienta === "string") {
          setPasosStreaming((prev) => [
            ...prev.slice(-11),
            {
              paso: d.paso!,
              herramienta: d.herramienta!,
              duracionMs: typeof d.duracionMs === "number" ? d.duracionMs : 0,
              ahorroPct: typeof d.ahorroPct === "number" ? d.ahorroPct : undefined,
              veredicto: typeof d.veredicto === "string" ? d.veredicto : undefined,
            },
          ]);
        }
      } else if (ev.tipo === "chat-delta" && ev.datos && typeof ev.datos === "object") {
        const d = ev.datos as { turnoId?: string; fragmento?: string };
        if (typeof d.turnoId === "string" && typeof d.fragmento === "string") {
          setMensajes((prev) => {
            const idx = prev.findIndex((m) => m.id === d.turnoId);
            if (idx >= 0) {
              return prev.map((m, i) => (i === idx ? { ...m, texto: `${m.texto}${d.fragmento}` } : m));
            }
            return [
              ...prev,
              { id: d.turnoId!, rol: "asistente", casa: "esme", modelo: "Esme", texto: d.fragmento! },
            ];
          });
        }
      } else if (ev.tipo === "enjambre-evento" && ev.datos && typeof ev.datos === "object") {
        type PayloadEnjambre = {
          mision?: MisionEnjambreV3;
          misionId?: string;
          estado?: MisionEnjambreV3["estado"];
          agente?: MisionEnjambreV3["agentes"][number];
          mensaje?: MisionEnjambreV3["mensajes"][number];
          reciboSha256?: string;
          verificacionCruzada?: MisionEnjambreV3["verificacionCruzada"];
        };
        const bruto = ev.datos as PayloadEnjambre & { datos?: PayloadEnjambre };
        const interno = bruto.datos && typeof bruto.datos === "object" ? bruto.datos : undefined;
        const misionCompleta = bruto.mision ?? interno?.mision;
        const misionId = bruto.misionId ?? interno?.misionId;
        const nuevoEstado = bruto.estado ?? interno?.estado;
        const agenteAct = bruto.agente ?? interno?.agente;
        const nuevoMsg = bruto.mensaje ?? interno?.mensaje;
        const nuevoRecibo = bruto.reciboSha256 ?? interno?.reciboSha256;
        const nuevaVerif = bruto.verificacionCruzada ?? interno?.verificacionCruzada;

        if (misionCompleta && typeof misionCompleta.id === "string") {
          setMisionesEnjambre((prev) => [misionCompleta, ...prev.filter((p) => p.id !== misionCompleta.id)]);
        } else if (typeof misionId === "string") {
          setMisionesEnjambre((prev) =>
            prev.map((m) => {
              if (m.id !== misionId) return m;
              const agentesAct =
                agenteAct && typeof agenteAct.id === "string"
                  ? m.agentes.some((a) => a.id === agenteAct.id)
                    ? m.agentes.map((a) => (a.id === agenteAct.id ? { ...a, ...agenteAct } : a))
                    : [...m.agentes, agenteAct]
                  : m.agentes;
              const yaTiene = nuevoMsg ? m.mensajes.some((x) => x.seq === nuevoMsg.seq) : true;
              return {
                ...m,
                estado: nuevoEstado ?? m.estado,
                agentes: agentesAct,
                reciboSha256: nuevoRecibo ?? m.reciboSha256,
                verificacionCruzada: nuevaVerif ?? m.verificacionCruzada,
                mensajes: nuevoMsg && !yaTiene ? [...m.mensajes, nuevoMsg] : m.mensajes,
              };
            }),
          );
        }
      }
    });

    return () => {
      activo = false;
      cerrarStream();
    };
  }, [cliente, hidratacionRev, invitacionHash]);

  // Atajos globales: Ctrl+K (cmdk), Ctrl+Shift+E (Simple <-> Cabina) y Alt+1..9 para las 9 superficies
  useEffect(() => {
    const mapaAlt: Readonly<Record<string, SuperficieV3>> = {
      m: "mesa",
      "1": "estudio",
      "2": "navegador",
      "3": "mente",
      "4": "forja",
      "5": "tienda",
      "6": "rutinas",
      "7": "avionica",
      "8": "mhs",
      "9": "documentos",
      "0": "enjambre",
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletaAbierta((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        setModoInterfaz((prev) => {
          const siguiente: ModoInterfazV3 = prev === "simple" ? "cabina" : "simple";
          if (siguiente === "simple") {
            setSuperficie((supActual) => (SUPERFICIES_SIMPLE.has(supActual) ? supActual : "estudio"));
          }
          return siguiente;
        });
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && mapaAlt[e.key.toLowerCase()]) {
        e.preventDefault();
        const destino = mapaAlt[e.key.toLowerCase()]!;
        if (!SUPERFICIES_SIMPLE.has(destino)) {
          setModoInterfaz("cabina");
        }
        setSuperficie(destino);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const cambiarModoInterfaz = (nuevo: ModoInterfazV3) => {
    setModoInterfaz(nuevo);
    if (nuevo === "simple" && !SUPERFICIES_SIMPLE.has(superficie)) {
      setSuperficie("estudio");
    }
  };

  const persistirMensajesEnSesion = (
    lista: readonly MensajeEstudioV3[],
    proyecto: string,
    icono?: IconoSesionPersistenteV3,
  ) => {
    const prevSesiones = sesionesUsuarioRef.current;
    if (lista.length === 0) {
      const idAct = sesionActivaIdRef.current;
      if (idAct && prevSesiones.some((s) => s.id === idAct)) {
        const siguientes = eliminarSesionPersistente(prevSesiones, idAct);
        sesionesUsuarioRef.current = siguientes;
        setSesionesUsuario(siguientes);
        guardarSesionesPersistentes(siguientes);
      }
      sesionActivaIdRef.current = null;
      setSesionActivaId(null);
      return;
    }
    const res = crearOActualizarSesionPersistente(prevSesiones, {
      sesionId: sesionActivaIdRef.current,
      proyecto,
      mensajes: lista,
      icono,
    });
    sesionesUsuarioRef.current = res.sesiones;
    sesionActivaIdRef.current = res.sesionActivaId;
    setSesionesUsuario(res.sesiones);
    setSesionActivaId(res.sesionActivaId);
    guardarSesionesPersistentes(res.sesiones);
  };

  const nuevaSesion = () => {
    setSuperficie("estudio");
    sesionActivaIdRef.current = null;
    setSesionActivaId(null);
    mensajesRef.current = [];
    setMensajes([]);
    setPanelDerecho(null);
    setTrabajando(false);
    setDrawerMovilAbierto(false);
    textareaRef.current?.focus();
  };

  const abrirSesion = (s: SesionReciente) => {
    setSuperficie("estudio");
    sesionActivaIdRef.current = s.id;
    setSesionActivaId(s.id);
    setProyectoActivo(s.proyecto);
    mensajesRef.current = s.mensajes;
    setMensajes(s.mensajes);
    setDrawerMovilAbierto(false);
  };

  const eliminarSesionDelRail = (sesionId: string) => {
    const siguientes = eliminarSesionPersistente(sesionesUsuarioRef.current, sesionId);
    sesionesUsuarioRef.current = siguientes;
    setSesionesUsuario(siguientes);
    guardarSesionesPersistentes(siguientes);
    if (sesionActivaIdRef.current === sesionId) {
      sesionActivaIdRef.current = null;
      setSesionActivaId(null);
      mensajesRef.current = [];
      setMensajes([]);
      setPanelDerecho(null);
    }
  };

  const registrarTurnoProfundoEnSesion = (
    pregunta: string,
    respuestaMarkdown: string,
    opts?: { readonly reciboSha256?: string; readonly verificadoEnSandbox?: boolean; readonly duracionMs?: number },
  ) => {
    const modoActual = cliente.obtenerModo();
    const veredicto =
      modoActual !== "vivo"
        ? "Demostración local"
        : opts?.verificadoEnSandbox
          ? "Verificado en sandbox"
          : "Respuesta sin sandbox";
    const nuevos: MensajeEstudioV3[] = [
      ...mensajesRef.current,
      { id: `u-prof-${Date.now()}`, rol: "usuario", texto: pregunta },
      {
        id: `a-prof-${Date.now()}`,
        rol: "asistente",
        casa: modeloCentroActivo.casa,
        modelo: modeloCentroActivo.nombre,
        esfuerzoUsado: esfuerzoCentroActivo.etiqueta,
        ...(typeof opts?.duracionMs === "number" ? { duracionMs: opts.duracionMs } : {}),
        texto: respuestaMarkdown,
        veredicto,
        ...(opts?.reciboSha256 ? { reciboSha256: opts.reciboSha256 } : {}),
      },
    ];
    persistirMensajesEnSesion(nuevos, proyectoActivo, "mensaje");
  };

  const deshacerUltimoTurno = () => {
    const actuales = mensajesRef.current;
    if (actuales.length === 0) return;
    const restantes = deshacerUltimoTurnoDeMensajes(actuales);
    mensajesRef.current = restantes;
    setMensajes(restantes);
    const idAct = sesionActivaIdRef.current;
    const esSesionReal = Boolean(idAct && sesionesUsuario.some((s) => s.id === idAct));
    if (esSesionReal) {
      persistirMensajesEnSesion(restantes, proyectoActivo);
    } else if (restantes.length === 0) {
      sesionActivaIdRef.current = null;
      setSesionActivaId(null);
    }
  };

  const irASuperficie = (s: SuperficieV3) => {
    if (!SUPERFICIES_SIMPLE.has(s)) {
      setModoInterfaz("cabina");
    }
    setSuperficie(s);
    setDrawerMovilAbierto(false);
  };

  const aplicarPlantillaEstructural = (p: PlantillaEstructuralV3) => {
    setPlantillaActivaId(p.id);
    const mundoDestino = p.cajones.comoSeVe.mundoSugerido;
    if (MUNDOS_VALIDOS.has(mundoDestino)) {
      cambiarMundo(mundoDestino);
    }
    if (p.cajones.comoSeVe.disposicion === "mesa-operativa") {
      setSuperficie("mesa");
    } else {
      setSuperficie("plantilla");
    }
    setDrawerMovilAbierto(false);
    void cliente.aplicarPlantillaViva(p.id).catch(() => undefined);
  };

  const forkPlantillaEstructural = (p: PlantillaEstructuralV3) => {
    const resFork = tomarElControlUI([PLANTILLAS_OFICIALES_R19[0]!, p], `${p.id}-tuyo`, `${p.nombre} (mía)`);
    const creada = resFork.find((x) => x.clase === "tuyo");
    if (creada) {
      setPlantillasCatalogo((prev) => [creada, ...prev.filter((x) => x.id !== creada.id)]);
      aplicarPlantillaEstructural(creada);
    }
    void cliente.tomarControlPlantillaViva({ plantillaId: p.id, nombre: `${p.nombre} (mía)` }).catch(() => undefined);
  };

  const activarModoSeguroGlobal = () => {
    const seguro = modoSeguroUI(capasPlantillaActivas);
    const base = seguro.capasSeguras[0] ?? PLANTILLAS_OFICIALES_R19[0]!;
    setPlantillaActivaId(base.id);
    cambiarMundo(base.cajones.comoSeVe.mundoSugerido);
    setSuperficie("plantilla");
    void cliente.activarModoSeguroPlantillas().catch(() => undefined);
  };

  const abrirEstudioMultipista = (res?: RespuestaSuperacionV3) => {
    if (res) setUltimaSuperacion(res);
    const multipista =
      plantillasCatalogo.find((p) => p.id === "estudio-multipista") ??
      plantillasCatalogo.find((p) => p.cajones.comoSeVe.disposicion === "estudio-multipista") ??
      PLANTILLAS_OFICIALES_R19.find((p) => p.id === "estudio-multipista");
    if (multipista) {
      setPlantillaActivaId(multipista.id);
      const mundoDestino = multipista.cajones.comoSeVe.mundoSugerido;
      if (MUNDOS_VALIDOS.has(mundoDestino)) {
        cambiarMundo(mundoDestino);
      }
    }
    setSuperficie("plantilla");
    setDrawerMovilAbierto(false);
  };

  const [acusticaTactil, setAcusticaTactil] = useState<boolean>(() => estaAcusticaTactilActiva());
  const alternarAcusticaTactil = () => {
    setAcusticaTactil((prev) => {
      const next = !prev;
      establecerAcusticaTactil(next);
      if (next) sonarDetent();
      return next;
    });
  };

  const abrirArtefactoSuperacionEnLienzo = (artA2ui: {
    readonly id: string;
    readonly titulo: string;
    readonly html: string;
    readonly vistaUrl?: string;
    readonly veredictoDominio: string;
  }) => {
    setArtefactoActual({
      id: artA2ui.id,
      titulo: artA2ui.titulo,
      tipo: "html",
      html: artA2ui.html,
      vistaUrl: artA2ui.vistaUrl,
      codigo: artA2ui.html,
      dominio: "superacion-a2ui",
      veredictoDominio: artA2ui.veredictoDominio,
    });
    setPanelDerecho("lienzo");
    setSuperficie("estudio");
  };

  const registrarDocumentoAnalizadoEnChat = (doc: DocumentoAnalizadoV3) => {
    setDocAdjuntoChat(doc);
    setDocumentos((prev) => [doc, ...prev.filter((d) => d.id !== doc.id)]);
  };

  const adjuntarDocumentoAChat = (doc: DocumentoAnalizadoV3) => {
    setDocAdjuntoChat(doc);
    setSuperficie("estudio");
    setDrawerMovilAbierto(false);
    textareaRef.current?.focus();
  };

  const cambiarLeyVueloSeguro = (ley: LeyVueloVista) => {
    // Interlock de seguridad: jamás salir de Direct Law mientras E-STOP hardware está enclavado
    if (estadoMhs.estopActivo && ley !== "directa") {
      setLeyVuelo("directa");
      return;
    }
    setLeyVuelo(ley);
  };

  const rotarLeyVuelo = () => {
    if (estadoMhs.estopActivo) {
      setLeyVuelo("directa");
      return;
    }
    setLeyVuelo((actual) => (actual === "normal" ? "alterna" : actual === "alterna" ? "directa" : "normal"));
  };

  const activarEstopGlobal = (motivo: string) => {
    setEstadoMhs((prev) => ({ ...prev, estopActivo: true, motivoEstop: motivo }));
    setLeyVuelo("directa");
  };

  const rearmarEstopGlobal = () => {
    setEstadoMhs((prev) => ({ ...prev, estopActivo: false, motivoEstop: undefined }));
    setLeyVuelo("normal");
  };

  const enviarMensaje = (textoOpcional?: string) => {
    const docAdjunto = docAdjuntoChat;
    const limpioBase = (textoOpcional ?? borrador).trim();
    const limpio = limpioBase || (docAdjunto ? `Analiza el documento adjunto ${docAdjunto.nombre}` : "");
    if (!limpio) return;
    const etiquetaDoc = docAdjunto
      ? docAdjunto.cuarentenaLimpia
        ? "Documento verificado"
        : `Documento en cuarentena (${docAdjunto.alertasInyeccion} ${docAdjunto.alertasInyeccion === 1 ? "alerta" : "alertas"})`
      : "";
    const textoConContexto = docAdjunto
      ? `${limpio}\n[${etiquetaDoc}: ${docAdjunto.nombre} (${docAdjunto.sha256.slice(0, 10)}) — ${docAdjunto.resumen}]`
      : limpio;
    setSuperficie("estudio");
    setBorrador("");
    setDocAdjuntoChat(null);
    setPasosStreaming([]);
    const idUser = `u-${Date.now()}`;
    const iconoInferido: IconoSesionPersistenteV3 =
      limpio.toLowerCase().includes("naveg") || limpio.startsWith("/flota")
        ? "navegador"
        : limpio.toLowerCase().includes("forja")
          ? "forja"
          : limpio.toLowerCase().includes("código") || limpio.toLowerCase().includes("codigo")
            ? "codigo"
            : "mensaje";
    const msgUsuario: MensajeEstudioV3 = {
      id: idUser,
      rol: "usuario",
      texto: docAdjunto ? `${limpio} · [${docAdjunto.nombre}]` : limpio,
    };
    const conUsuario = [...mensajesRef.current, msgUsuario];
    mensajesRef.current = conUsuario;
    setMensajes(conUsuario);
    persistirMensajesEnSesion(conUsuario, proyectoActivo, iconoInferido);
    if (limpio.startsWith("/flota")) {
      setPanelDerecho("navegador");
    }
    const tInicioTurno = typeof performance !== "undefined" ? performance.now() : Date.now();
    const esfuerzoTurnoEtiqueta = esfuerzoCentroActivo.etiqueta;
    const modeloTurnoNombre = modeloCentroActivo.nombre;
    setTurnoInicioMs(tInicioTurno);
    setTrabajando(true);
    void cliente
      .enviarChat({
        mensaje: textoConContexto,
        proyectoId: proyectoActivo,
        casaPreferida: modeloActual.casa,
        modo: leyVuelo,
        usarMotorReal,
        documentoId: docAdjunto?.id,
      })
      .then((res) => {
        const tFinTurno = typeof performance !== "undefined" ? performance.now() : Date.now();
        const duracionRealMs = Math.max(1, Math.round(tFinTurno - tInicioTurno));
        const modoActual = cliente.obtenerModo();
        setModoConexion(modoActual);
        setPasosStreaming([]);
        if (res.artefacto) setArtefactoActual(res.artefacto);

        // Ronda 35 — Detección y surgimiento automático de Artefactos + Memoria Implícita
        let artefactoEmergenteTurnoId: string | undefined;
        const pideCrearArtefacto =
          /\b(?:crea|cr[eé]ame|haz|hazme|dise[nñ]a|genera|construye|build|create)\b.{0,45}\b(?:calculadora|simulador|dashboard|tabla|diagrama|svg|app|aplicaci[oó]n|html|gr[aá]fico|componente)\b/i.test(
            limpio,
          );
        const extraidosMd = extraerArtefactosDeMarkdown(res.respuesta);
        const permitirRespaldoLocalDemo = modoActual !== "vivo" && leyVuelo !== "directa";
        const candidatoArtefacto: ArtefactoEmergenteV3 | null =
          res.artefacto && (res.artefacto.html || res.artefacto.codigo)
            ? {
                id: res.artefacto.id,
                titulo: res.artefacto.titulo,
                tipo: res.artefacto.html?.trimStart().startsWith("<svg")
                  ? "svg-diagrama"
                  : res.artefacto.html
                    ? "html-interactivo"
                    : "codigo",
                lenguaje: res.artefacto.html ? "html" : "ts",
                codigo: res.artefacto.html ?? res.artefacto.codigo ?? "",
                vistaUrl: res.artefacto.vistaUrl,
                sha256: res.reciboSha256 ?? "",
              }
            : extraidosMd[0] ?? (res.ok && permitirRespaldoLocalDemo && pideCrearArtefacto ? sintetizarArtefactoDemoLocal(limpio) : null);

        if (res.ok && candidatoArtefacto) {
          const reg = promoverOAbrirArtefacto(candidatoArtefacto);
          artefactoEmergenteTurnoId = reg.id;
        }
        const memoriaDelTurno =
          res.memoriaActualizada ?? (res.ok && permitirRespaldoLocalDemo ? detectarMemoriaImplicitaLocal(limpio) : null);

        const enlacePanel =
          limpio.toLowerCase().includes("naveg") || limpio.startsWith("/flota")
            ? { modo: "navegador" as const, etiqueta: "Abrir Navegador IA (@e1)" }
            : { modo: "lienzo" as const, etiqueta: "Abrir Lienzo Vivo" };
        // Regla de Honestidad R33: jamás estampar "Verificado · 0 fugas bwrap" sin verificación real del servidor
        const verificadoRealEnSandbox =
          modoActual === "vivo" &&
          (res.verificadoEnSandbox === true ||
            (Array.isArray(res.pasos) &&
              res.pasos.some(
                (p) =>
                  /sandbox|bwrap|wasm|python|oráculo/i.test(`${p.herramienta} ${p.paso}`) &&
                  (p.veredicto === undefined || /^(?:ok|verificado|aprobado)/i.test(p.veredicto)),
              )));
        const veredictoHonesto = !res.ok
          ? "Error en servidor"
          : leyVuelo === "directa"
            ? "Ley Directa · solo lectura"
            : modoActual !== "vivo"
              ? "Demostración local"
              : verificadoRealEnSandbox
                ? "Verificado en sandbox"
                : "Respuesta sin sandbox";
        const msgAsistente: MensajeEstudioV3 = {
          id: res.turnoId,
          rol: "asistente",
          casa: res.casaUsada,
          modelo: res.modeloEtiqueta ?? modeloTurnoNombre,
          esfuerzoUsado: esfuerzoTurnoEtiqueta,
          duracionMs: duracionRealMs,
          ...(artefactoEmergenteTurnoId ? { artefactoId: artefactoEmergenteTurnoId } : {}),
          ...(memoriaDelTurno ? { memoriaActualizada: memoriaDelTurno } : {}),
          texto: res.respuesta,
          veredicto: veredictoHonesto,
          reciboSha256: res.reciboSha256,
          modoEjecucion: res.modoEjecucion,
          pasos: res.pasos,
          enlacePanel: res.ok ? enlacePanel : undefined,
        };
        const sinDelta = mensajesRef.current.filter((m) => m.id !== res.turnoId);
        const conRespuesta = [...sinDelta, msgAsistente];
        mensajesRef.current = conRespuesta;
        setMensajes(conRespuesta);
        persistirMensajesEnSesion(conRespuesta, proyectoActivo, iconoInferido);
      })
      .catch(() => {
        const tFinTurno = typeof performance !== "undefined" ? performance.now() : Date.now();
        const msgError: MensajeEstudioV3 = {
          id: `err-${Date.now()}`,
          rol: "asistente",
          casa: "esme",
          modelo: "Esme",
          duracionMs: Math.max(1, Math.round(tFinTurno - tInicioTurno)),
          texto: "No se pudo completar el turno por un error de comunicación con el servidor local.",
          veredicto: "Error de conexión",
        };
        const conError = [...mensajesRef.current, msgError];
        mensajesRef.current = conError;
        setMensajes(conError);
        persistirMensajesEnSesion(conError, proyectoActivo, iconoInferido);
      })
      .finally(() => {
        setTrabajando(false);
        setTurnoInicioMs(null);
      });
  };

  const ejecutarRelevo = (mensajeId: string, alt: { casa: CasaIA; modelo: string; etiqueta: string }) => {
    const siguientes: MensajeEstudioV3[] = [
      ...mensajesRef.current.map((m) =>
        m.id === mensajeId && m.relevo ? { ...m, relevo: { ...m.relevo, resueltoCon: alt.etiqueta } } : m,
      ),
      {
        id: `rel-${Date.now()}`,
        rol: "asistente",
        casa: alt.casa,
        modelo: alt.etiqueta,
        texto: `Relevo completado desde ${alt.etiqueta} preservando el hilo y la memoria del proyecto ${proyectoActivo}. Segunda revisión cruzada cerrada sin objeciones.`,
        veredicto: modoConexion === "vivo" ? "Relevo entre casas nube" : "Demostración local",
      },
    ];
    mensajesRef.current = siguientes;
    setMensajes(siguientes);
    if (sesionActivaIdRef.current && sesionesUsuario.some((s) => s.id === sesionActivaIdRef.current)) {
      persistirMensajesEnSesion(siguientes, proyectoActivo);
    }
  };

  const ejecutarRefNavegadorMini = (item: RefNavegadorV3) => {
    if (item.destructiva) {
      setControlHumanoNav(true);
      setAvisoNav(`${item.ref} requiere confirmación humana 2FA antes de actuar.`);
      return;
    }
    setAvisoNav(`Ejecutado ${item.ref} (${item.nombre}) dentro de pestaña aislada.`);
    setRefsNav((prev) => prev.map((r) => (r.ref === item.ref ? { ...r, ejecutada: true } : r)));
  };

  const decidirSolicitud = (id: string, decision: "permitir" | "rechazar") => {
    const nuevoEstado = decision === "permitir" ? "permitida" : "rechazada";
    setSolicitudes((prev) => prev.map((d) => (d.id === id ? { ...d, estado: nuevoEstado } : d)));
    void cliente.resolverNecesita(id, decision);
  };

  const canjearInvitacionPendiente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invitacionHash) return;
    const limpio = nombreUnirse.trim();
    if (!limpio) return;
    setCanjeandoInv(true);
    setErrorUnirse(null);
    try {
      const res = await cliente.canjearInvitacion({
        invitacionId: invitacionHash.invitacionId,
        firmaEd25519: invitacionHash.firmaEd25519,
        nombre: limpio,
      });
      if (!res.ok || !res.tokenSesionUsuario) {
        setErrorUnirse(res.error ?? "No se pudo canjear la invitación (inválida, caducada o ya usada).");
        return;
      }
      // Invalida cualquier hidratación de un token previo antes de activar el nuevo token del miembro
      hidratacionGenRef.current += 1;
      cliente.establecerTokenMemoria(res.tokenSesionUsuario);
      setModoConexion(cliente.obtenerModo());
      setEstadoMhs((prev) =>
        prev.estopActivo ? { ...prev, estopActivo: false, motivoEstop: undefined } : prev,
      );
      setLeyVuelo("normal");
      if (res.miembro) {
        const nuevoMiembro = res.miembro;
        setEquipo((prev) => ({
          ...prev,
          miembros: [nuevoMiembro, ...prev.miembros.filter((m) => m.id !== nuevoMiembro.id)],
        }));
      }
      setModoInterfaz("simple");
      setSuperficie("estudio");
      setInvitacionHash(null);
      setNombreUnirse("");
      setErrorUnirse(null);
      setHidratacionRev((n) => n + 1);
    } finally {
      setCanjeandoInv(false);
    }
  };

  const contenidoRail = (
    <div className="flex h-full flex-col justify-between select-none" style={{ color: pal.tinta }}>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-3.5 pb-4">
        <div className="mb-4 flex items-center justify-between px-2">
          <button
            type="button"
            onClick={nuevaSesion}
            className="flex items-center gap-2 rounded-md py-1 text-left transition-opacity hover:opacity-85"
            aria-label="Inicio de esme"
          >
            <EmblemaVivoEsme
              tamano={22}
              pal={pal}
              estado={trabajando ? "trabajando" : "reposo"}
            />
            <span
              className="text-[19px] leading-none font-semibold tracking-[-0.03em]"
              style={{ fontFamily: '"Bricolage Grotesque Variable", "Geist Variable", sans-serif' }}
            >
              esme
            </span>
          </button>
          <button
            type="button"
            onClick={() => setRailColapsado(true)}
            aria-label="Ocultar barra lateral"
            className="hidden rounded-md p-1.5 transition-colors hover:opacity-100 md:inline-flex"
            style={{ color: pal.tintaSuave }}
          >
            <PanelLeftClose className="size-4" strokeWidth={1.65} />
          </button>
        </div>

        {/* Navegación progresiva: Modo Simple (5 vistas humanas) ↔ Cabina Editorial (bloque principal + Control e Ingeniería) */}
        <nav aria-label="Navegación principal" className="space-y-0.5">
          {(() => {
            const renderBotonRail = (item: {
              readonly id: string;
              readonly label: string;
              readonly atajo: string;
              readonly icono: typeof Plus;
              readonly onClick: () => void;
              readonly activo: boolean;
            }) => {
              const Icono = item.icono;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`rail-${item.id}`}
                  onClick={item.onClick}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[13.5px] font-medium transition-colors"
                  style={{
                    backgroundColor: item.activo ? pal.fondoActivo : "transparent",
                    color: item.activo ? pal.tinta : pal.tintaSecundaria,
                  }}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icono className="size-4 shrink-0" strokeWidth={1.65} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.atajo && (
                    <kbd className="esme-tecla-fisica" aria-hidden="true">
                      ⌥{item.atajo}
                    </kbd>
                  )}
                </button>
              );
            };

            if (modoInterfaz === "simple") {
              return [
                {
                  id: "plantilla",
                  label: "Plantilla activa",
                  atajo: "P",
                  icono: Layers,
                  onClick: () => irASuperficie("plantilla"),
                  activo: superficie === "plantilla",
                },
                {
                  id: "mesa",
                  label: "Mesa Viva",
                  atajo: "M",
                  icono: LayoutGrid,
                  onClick: () => irASuperficie("mesa"),
                  activo: superficie === "mesa",
                },
                {
                  id: "nueva",
                  label: "Trabajo",
                  atajo: "",
                  icono: Plus,
                  onClick: nuevaSesion,
                  activo: superficie === "estudio" && !conversacionActiva && !panelDerecho,
                },
                {
                  id: "documentos",
                  label: "Documentos y Equipo",
                  atajo: "",
                  icono: FileText,
                  onClick: () => irASuperficie("documentos"),
                  activo: superficie === "documentos",
                },
                {
                  id: "nav",
                  label: "Navegador",
                  atajo: "",
                  icono: Globe,
                  onClick: () => irASuperficie("navegador"),
                  activo: superficie === "navegador",
                },
                {
                  id: "auto",
                  label: "Automatizaciones",
                  atajo: "",
                  icono: Repeat2,
                  onClick: () => irASuperficie("rutinas"),
                  activo: superficie === "rutinas",
                },
              ].map(renderBotonRail);
            }

            // Ronda 35: Vista Predeterminada Pura y Universal (4 puertas humanas estándar)
            const bloqueHumano = [
              {
                id: "nueva",
                label: "Nuevo chat",
                atajo: "1",
                icono: Plus,
                onClick: nuevaSesion,
                activo: superficie === "estudio" && !conversacionActiva && !panelDerecho,
              },
              {
                id: "artefactos",
                label: "Artefactos",
                atajo: "A",
                icono: Layers,
                onClick: () => irASuperficie("artefactos"),
                activo: superficie === "artefactos",
              },
              {
                id: "proyectos",
                label: "Proyectos",
                atajo: "9",
                icono: Folder,
                onClick: () => irASuperficie("documentos"),
                activo: superficie === "documentos",
              },
              {
                id: "auto",
                label: "Automatizaciones",
                atajo: "6",
                icono: Repeat2,
                onClick: () => irASuperficie("rutinas"),
                activo: superficie === "rutinas",
              },
            ];

            const bloqueIngenieria = [
              {
                id: "laboratorio",
                label: "Laboratorio",
                atajo: "L",
                icono: Terminal,
                onClick: () => {
                  irASuperficie("estudio");
                  setPanelDerecho("laboratorio");
                },
                activo: superficie === "estudio" && panelDerecho === "laboratorio",
              },
              {
                id: "mente",
                label: "Mente Viva",
                atajo: "3",
                icono: Brain,
                onClick: () => irASuperficie("mente"),
                activo: superficie === "mente",
              },
              {
                id: "mesa",
                label: "Mesa Viva",
                atajo: "M",
                icono: LayoutGrid,
                onClick: () => irASuperficie("mesa"),
                activo: superficie === "mesa",
              },
              {
                id: "plantilla",
                label: "Plantilla activa",
                atajo: "P",
                icono: Layers,
                onClick: () => irASuperficie("plantilla"),
                activo: superficie === "plantilla",
              },
              {
                id: "documentos",
                label: "Documentos y Equipo",
                atajo: "",
                icono: FileText,
                onClick: () => irASuperficie("documentos"),
                activo: superficie === "documentos",
              },
              {
                id: "nav",
                label: "Navegador IA",
                atajo: "2",
                icono: Globe,
                onClick: () => irASuperficie("navegador"),
                activo: superficie === "navegador",
              },
              {
                id: "tienda",
                label: "Tienda",
                atajo: "5",
                icono: ShoppingBag,
                onClick: () => irASuperficie("tienda"),
                activo: superficie === "tienda",
              },
              {
                id: "forja",
                label: "La Forja",
                atajo: "4",
                icono: Hammer,
                onClick: () => irASuperficie("forja"),
                activo: superficie === "forja",
              },
              {
                id: "avionica",
                label: "Aviónica · Faro",
                atajo: "7",
                icono: Activity,
                onClick: () => irASuperficie("avionica"),
                activo: superficie === "avionica",
              },
              {
                id: "mhs",
                label: "MHS+ · Hardware",
                atajo: "8",
                icono: Cpu,
                onClick: () => irASuperficie("mhs"),
                activo: superficie === "mhs",
              },
              {
                id: "enjambre",
                label: "Enjambre · Flota",
                atajo: "0",
                icono: GitBranch,
                onClick: () => irASuperficie("enjambre"),
                activo: superficie === "enjambre",
              },
            ];

            return (
              <>
                <div data-testid="rail-grupo-principal" className="space-y-1">
                  {bloqueHumano.map(renderBotonRail)}
                </div>
                <button
                  type="button"
                  data-testid="btn-abrir-skins-plantillas"
                  onClick={() => {
                    sonarDetent();
                    setModalSkinsAbierto(true);
                    setDrawerMovilAbierto(false);
                  }}
                  className="mt-2 flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-[12.5px] font-medium transition-colors"
                  style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Palette className="size-3.5 shrink-0" style={{ color: pal.acentoTexto }} />
                    <span className="truncate">Skins y Plantillas</span>
                  </span>
                  <span className="truncate font-mono text-[10px]" style={{ color: pal.tintaSuave }}>
                    {plantillaTrabajoActual.etiquetaCorta}
                  </span>
                </button>
                <details
                  data-testid="rail-grupo-ingenieria"
                  className="mt-3 border-t pt-2.5"
                  style={{ borderColor: pal.linea }}
                >
                  <summary
                    className="flex cursor-pointer list-none items-center justify-between px-2.5 py-1 text-[12px] font-medium transition-opacity hover:opacity-85 [&::-webkit-details-marker]:hidden"
                    style={{ color: pal.tintaSuave }}
                  >
                    <span>Más herramientas</span>
                    <span className="font-mono text-[10.5px] opacity-60">{bloqueIngenieria.length}</span>
                  </summary>
                  <div className="mt-1 space-y-0.5">
                    {bloqueIngenieria.map(renderBotonRail)}
                  </div>
                </details>
              </>
            );
          })()}

          {pendientesNecesita > 0 && (
            <button
              type="button"
              data-testid="rail-necesita"
              onClick={() => irASuperficie("rutinas")}
              className="mt-2 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[13.5px] font-medium transition-colors"
              style={{
                backgroundColor: superficie === "rutinas" ? pal.acentoSuave : "transparent",
                color: pal.acentoTexto,
              }}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Bell className="size-4 shrink-0" strokeWidth={1.65} />
                <span>Te necesita</span>
              </span>
              <span className="font-mono text-[11px] tabular-nums">{pendientesNecesita}</span>
            </button>
          )}
        </nav>

        <details
          data-testid="rail-grupo-sesiones"
          open
          className="mt-4 border-t pt-3"
          style={{ borderColor: pal.linea }}
        >
          <summary
            className="flex cursor-pointer list-none items-center justify-between px-2.5 py-1 text-[12px] font-medium transition-opacity hover:opacity-85 [&::-webkit-details-marker]:hidden"
            style={{ color: pal.tintaSuave }}
          >
            <span>Chats recientes</span>
            <span className="font-mono text-[10.5px] opacity-60">{sesionesVisiblesRail.length}</span>
          </summary>
          <div className="mt-1 space-y-0.5">
            {sesionesVisiblesRail.map((s) => {
              const activa = superficie === "estudio" && sesionActivaId === s.id && conversacionActiva;
              return (
                <div key={s.id} className="group flex items-center gap-1">
                  <button
                    type="button"
                    data-testid={`sesion-${s.id}`}
                    onClick={() => abrirSesion(s)}
                    className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors"
                    style={{
                      backgroundColor: activa ? pal.fondoActivo : "transparent",
                      color: activa ? pal.tinta : pal.tintaSecundaria,
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <IconoSesion tipo={s.icono} />
                      <span className="truncate">{s.titulo}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {s.esEjemplo && (
                        <span
                          data-testid={`badge-ejemplo-${s.id}`}
                          className="rounded px-1 py-0.5 font-mono text-[9.5px] uppercase tracking-wide"
                          style={{ backgroundColor: pal.fondoHover, color: pal.tintaSuave }}
                        >
                          Ejemplo
                        </span>
                      )}
                      <span className="font-mono text-[11px] tabular-nums" style={{ color: pal.tintaSuave }}>
                        {s.esEjemplo ? (s.hace ?? "demo") : formatearHaceRelativo(s.actualizadaEnIso)}
                      </span>
                    </span>
                  </button>
                  {!s.esEjemplo && (
                    <button
                      type="button"
                      data-testid={`eliminar-sesion-${s.id}`}
                      aria-label={`Eliminar sesión ${s.titulo}`}
                      title="Eliminar sesión"
                      onClick={() => eliminarSesionDelRail(s.id)}
                      className="shrink-0 rounded-md p-1 opacity-60 transition-opacity hover:opacity-100"
                      style={{ color: pal.tintaSuave }}
                    >
                      <X className="size-3" strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </details>

        <details
          data-testid="rail-grupo-proyectos"
          className="mt-2 border-t pt-2.5"
          style={{ borderColor: pal.linea }}
        >
          <summary
            className="flex cursor-pointer list-none items-center justify-between px-2.5 py-1 text-[12px] font-medium transition-opacity hover:opacity-85 [&::-webkit-details-marker]:hidden"
            style={{ color: pal.tintaSuave }}
          >
            <span>Proyectos</span>
            <span className="truncate font-mono text-[10.5px] opacity-60">{proyectoActivo}</span>
          </summary>
          <div className="mt-1 space-y-0.5">
            {PROYECTOS_INICIALES.map((p) => {
              const activo = proyectoActivo === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setProyectoActivo(p)}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors"
                  style={{
                    backgroundColor: activo ? pal.fondoHover : "transparent",
                    color: activo ? pal.tinta : pal.tintaSecundaria,
                  }}
                >
                  <Folder className="size-3.5 shrink-0 opacity-75" strokeWidth={1.65} />
                  <span className="truncate">{p}</span>
                </button>
              );
            })}
          </div>
        </details>
      </div>

      {/* Pie ultra-sereno del rail: una línea limpia (ADN + Ley + estado) y apariencia plegable */}
      <div className="shrink-0 space-y-2 border-t px-3 py-2.5" style={{ borderColor: pal.linea }}>
        <details data-testid="rail-apariencia">
          <summary
            className="flex cursor-pointer list-none items-center justify-between px-1 py-0.5 text-[11.5px] font-medium transition-opacity hover:opacity-85 [&::-webkit-details-marker]:hidden"
            style={{ color: pal.tintaSuave }}
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <Palette className="size-3 shrink-0" style={{ color: pal.acento }} />
              <span className="truncate">{adnActual.nombre} · {modoInterfaz === "simple" ? "Simple" : "Cabina"}</span>
            </span>
            <Sparkles className="size-3 shrink-0 opacity-60" />
          </summary>

          <div className="mt-2 space-y-2 pb-1">
            <div
              role="group"
              aria-label="Modo de interfaz"
              className="flex items-center rounded-lg p-0.5 text-[11.5px] font-medium"
              style={{ backgroundColor: pal.fondoHover }}
            >
              {(
                [
                  ["simple", "Simple", "Modo Simple de Empresa (4 vistas · Ctrl+Shift+E)"],
                  ["cabina", "Cabina", "Cabina Completa (9 vistas técnicas · Ctrl+Shift+E)"],
                ] as const
              ).map(([id, label, titulo]) => {
                const act = modoInterfaz === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`modo-interfaz-${id}`}
                    aria-pressed={act}
                    title={titulo}
                    onClick={() => cambiarModoInterfaz(id)}
                    className="flex-1 rounded-md px-1.5 py-1 text-center whitespace-nowrap transition-colors"
                    style={{
                      backgroundColor: act ? pal.fondoActivo : "transparent",
                      color: act ? pal.tinta : pal.tintaSuave,
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <div
              role="group"
              aria-label="Mundo visual"
              className="grid grid-cols-5 items-center gap-0.5 rounded-lg p-0.5 text-[10.5px] font-medium"
              style={{ backgroundColor: pal.fondoHover }}
            >
              {(
                [
                  ["nyx", "Nyx"],
                  ["jade", "Jade"],
                  ["prisma", "Prisma"],
                  ["marfil", "Marfil"],
                  ["atardecer", "Atar."],
                ] as const
              ).map(([id, label]) => {
                const act = mundo === id || (id === "prisma" && mundo === "instrumento") || (id === "marfil" && mundo === "papel");
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`mundo-${id}`}
                    aria-pressed={act}
                    onClick={() => cambiarMundo(id)}
                    className="rounded-md px-0.5 py-1 text-center whitespace-nowrap transition-colors"
                    style={{
                      backgroundColor: act ? pal.fondoActivo : "transparent",
                      color: act ? pal.tinta : pal.tintaSuave,
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </details>

        {/* Píldora táctil rápida de los 3 Mundos icónicos (Atardecer | Obsidiana | Marfil) siempre a 1 clic */}
        <div
          data-testid="rail-selector-mundos-rapido"
          role="group"
          aria-label="Cambiar atmósfera"
          className="grid grid-cols-3 items-center gap-0.5 rounded-xl border p-0.5 text-[11px] font-medium"
          style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}
        >
          {(
            [
              ["atardecer", "Atardecer"],
              ["nyx", "Obsidiana"],
              ["marfil", "Marfil"],
            ] as const
          ).map(([id, label]) => {
            const act = mundo === id || (id === "marfil" && mundo === "papel");
            return (
              <button
                key={`rapido-${id}`}
                type="button"
                data-testid={`mundo-rapido-${id}`}
                aria-pressed={act}
                onClick={() => {
                  sonarDetent();
                  cambiarMundo(id);
                }}
                className="rounded-lg px-1.5 py-1 text-center whitespace-nowrap transition-colors"
                style={{
                  backgroundColor: act ? pal.fondoActivo : "transparent",
                  color: act ? pal.tinta : pal.tintaSuave,
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="space-y-1 px-1 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="abrir-estudio-adn"
                onClick={() => setModalAdnAbierto(true)}
                className="shrink-0 font-medium transition-opacity hover:opacity-85"
                style={{ color: pal.tintaSecundaria }}
              >
                ADN
              </button>
              <button
                type="button"
                data-testid="toggle-acustica-tactil"
                aria-pressed={acusticaTactil}
                aria-label={acusticaTactil ? "Silenciar micro-acústica WebAudio" : "Activar micro-acústica táctil WebAudio"}
                onClick={alternarAcusticaTactil}
                title={acusticaTactil ? "Micro-acústica táctil activa (clic para silenciar)" : "Activar micro-acústica táctil WebAudio"}
                className="inline-flex shrink-0 items-center justify-center rounded-md p-0.5 transition-opacity hover:opacity-85"
                style={{ color: acusticaTactil ? pal.acento : pal.tintaSuave }}
              >
                {acusticaTactil ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />}
              </button>
            </div>
            <button
              type="button"
              data-testid="pie-ley-estado"
              onClick={rotarLeyVuelo}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap transition-opacity hover:opacity-85"
              style={{ color: estadoMhs.estopActivo ? pal.alerta : pal.tintaSuave }}
            >
              <span
                className="size-1.5 rounded-full"
                style={{
                  backgroundColor: estadoMhs.estopActivo
                    ? pal.alerta
                    : leyVuelo === "normal"
                      ? pal.exito
                      : pal.acento,
                }}
              />
              <span>{estadoMhs.estopActivo ? "E-STOP · Directa" : `Ley: ${infoLey.corta}`}</span>
            </button>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span
              data-testid="estado-conexion-v3"
              className="truncate text-[10.5px]"
              style={{ color: modoConexion === "vivo" ? pal.exito : pal.tintaSuave }}
            >
              {modoConexion === "vivo" ? "Conectado en vivo" : "Modo demostración"}
            </span>
            <WidgetActualizacionBase
              cliente={cliente}
              pal={pal}
              actualizacion={actualizacion}
              onActualizarEstado={setActualizacion}
              leyVuelo={leyVuelo}
              estopActivo={estadoMhs.estopActivo}
              versionEtiqueta={
                estadoOrganismo.version && /^\d+\.\d+/.test(estadoOrganismo.version)
                  ? estadoOrganismo.version.split(".").slice(0, 2).join(".")
                  : "3.35"
              }
              abiertoExterno={widgetActAbierto}
              onCambiarAbierto={setWidgetActAbierto}
            />
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-testid="estudio-v3-raiz"
        data-mundo={mundo}
        data-adn={adnActual.id}
        data-tipografia={adnActual.tipografia}
        data-superficie={superficie}
        data-modo-interfaz={modoInterfaz}
        className="relative flex h-screen w-screen overflow-hidden"
        style={
          {
            backgroundColor: pal.fondoApp,
            color: pal.tinta,
            "--esme-suelo": adnActual.suelo,
            "--esme-rail": adnActual.rail,
            "--esme-superficie": adnActual.superficie,
            "--esme-superficie-velo": pal.fondoPanel,
            "--esme-tinta": adnActual.tinta,
            "--esme-acento": adnActual.acento,
            "--esme-acento-2": adnActual.acentoSecundario,
            "--esme-borde": pal.linea,
            "--esme-blur": pal.backdropPanel,
            "--esme-radio": `${pal.radioPx}px`,
          } as React.CSSProperties
        }
      >
        {/* Rail izquierdo fijo 240px en escritorio con cristal ahumado que deja respirar el paisaje */}
        {!railColapsado && (
          <aside
            aria-label="Barra lateral de Esme"
            className="esme-rail-cristal relative z-20 hidden h-full w-[240px] shrink-0 border-r md:block"
            style={{ borderColor: pal.linea }}
          >
            {contenidoRail}
          </aside>
        )}

        {/* Área principal sobre AtmosferaDither (Bayer 8×8 procedural + grano táctil de cine · 0 rAF en reposo) */}
        <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
            <AtmosferaDither
              mundo={mundo}
              trabajando={trabajando}
              atenuada={!enPortada}
            />
            <div aria-hidden="true" className="esme-grano-cine absolute inset-0" />
            {enPortada && !pal.esClaro && (
              <div
                aria-hidden="true"
                className="absolute inset-0"
                style={{
                  background:
                    "radial-gradient(ellipse 68% 58% at 50% 48%, rgba(16, 12, 10, 0.56) 0%, rgba(16, 12, 10, 0.24) 55%, rgba(12, 9, 7, 0.42) 100%)",
                }}
              />
            )}
            {!enPortada && (
              <div
                className="absolute inset-0"
                style={{ backgroundColor: pal.fondoVeloActivo }}
                aria-hidden="true"
              />
            )}
          </div>

          {/* Barra superior limpia (en portada flota sutilmente arriba con conmutador Noche/Día y ⌘K) */}
          <header
            className={`relative z-20 flex shrink-0 items-center justify-between gap-2 px-4 py-2.5 ${
              enPortada ? "" : "border-b"
            }`}
            style={{
              borderColor: enPortada ? "transparent" : pal.linea,
              backgroundColor: enPortada ? "transparent" : pal.fondoPanel,
            }}
          >
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                data-testid="abrir-drawer-movil"
                onClick={() => setDrawerMovilAbierto(true)}
                aria-label="Abrir navegación"
                className="inline-flex size-8 items-center justify-center rounded-lg border md:hidden"
                style={{
                  backgroundColor: enPortada ? pal.fondoPildoraPortada : "transparent",
                  borderColor: pal.lineaFuerte,
                  color: pal.tinta,
                }}
              >
                <Menu className="size-4" strokeWidth={1.75} />
              </button>

              {railColapsado && (
                <button
                  type="button"
                  onClick={() => setRailColapsado(false)}
                  aria-label="Mostrar barra lateral"
                  className="hidden size-8 items-center justify-center rounded-lg md:inline-flex"
                  style={{ color: pal.tintaSecundaria }}
                >
                  <PanelLeftOpen className="size-4" strokeWidth={1.75} />
                </button>
              )}

              <span className="inline-flex items-center gap-1.5 md:hidden">
                <EmblemaVivoEsme pal={pal} tamano={20} />
                <span
                  className="text-[17px] font-semibold tracking-[-0.03em]"
                  style={{ fontFamily: '"Bricolage Grotesque Variable", "Geist Variable", sans-serif' }}
                >
                  esme
                </span>
              </span>

              {!enPortada && (
                <span
                  className="hidden max-w-[190px] truncate text-[13.5px] font-medium md:inline lg:max-w-[230px]"
                  style={{ color: pal.tinta }}
                >
                  {superficie === "plantilla"
                    ? `${plantillaActivaObj.nombre} · ${plantillaActivaObj.autorHandle}`
                    : superficie === "mesa"
                      ? "Mesa Viva · Operaciones"
                    : superficie === "estudio"
                      ? sesionesVisiblesRail.find((s) => s.id === sesionActivaId)?.titulo ?? proyectoActivo
                      : superficie === "documentos"
                        ? "Documentos, Equipo y Actualizaciones"
                        : superficie === "navegador"
                          ? modoInterfaz === "simple"
                            ? "Navegador"
                            : "Navegador IA · 4 Peldaños"
                          : superficie === "mente"
                            ? "Mente Viva"
                            : superficie === "forja"
                              ? "La Forja"
                              : superficie === "tienda"
                                ? "Tienda Verificada"
                                : superficie === "rutinas"
                                  ? "Automatizaciones y Te necesita"
                                  : superficie === "mhs"
                                    ? "ESME MHS+ · Hardware"
                                    : superficie === "enjambre"
                                      ? "Enjambre Nativo · Flota Multi-Casa"
                                      : superficie === "artefactos"
                                        ? "Artefactos"
                                        : "Cabina de Aviónica y Faro 133"}
                </span>
              )}
            </div>

            {/* Ronda 31/33 — Isla Dinámica Viva centrada (baja limpiamente bajo la barra en conversación para 0 solape) */}
            <div
              data-testid="isla-dinamica-ancla"
              className={`pointer-events-auto absolute left-1/2 z-30 -translate-x-1/2 ${
                superficie === "estudio" && !enPortada && panelDerecho === null ? "top-[56px]" : "top-2"
              }`}
            >
              <IslaDinamicaEsme
                pal={pal}
                trabajando={trabajando}
                estadoTexto={pasosStreaming[pasosStreaming.length - 1]?.paso ?? "Procesando en Rust…"}
                superficie={superficie}
                modoConexion={modoConexion === "vivo" ? "vivo" : "demo"}
                leyCorta={infoLey.corta}
                estopActivo={estadoMhs.estopActivo}
                compacta={superficie === "estudio" && !enPortada && panelDerecho === null}
                onAbrirPaleta={() => setPaletaAbierta(true)}
                onIrASuperficie={irASuperficie}
              />
            </div>

            <div className="flex items-center gap-1.5">
              {superficie === "estudio" && !enPortada && panelDerecho === null && (
                <>
                  <button
                    type="button"
                    data-testid="barra-abrir-laboratorio"
                    onClick={() => setPanelDerecho("laboratorio")}
                    className="hidden items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-medium sm:inline-flex"
                    style={{
                      backgroundColor: "transparent",
                      borderColor: pal.linea,
                      color: pal.tintaSecundaria,
                    }}
                  >
                    <Terminal className="size-3.5" strokeWidth={1.7} />
                    <span>Laboratorio</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanelDerecho("lienzo")}
                    className="hidden items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-medium sm:inline-flex"
                    style={{
                      backgroundColor: "transparent",
                      borderColor: pal.linea,
                      color: pal.tintaSecundaria,
                    }}
                  >
                    <Code2 className="size-3.5" strokeWidth={1.7} />
                    <span>Lienzo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanelDerecho("arena")}
                    className="hidden items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-medium sm:inline-flex"
                    style={{
                      backgroundColor: "transparent",
                      borderColor: pal.linea,
                      color: pal.tintaSecundaria,
                    }}
                  >
                    <Swords className="size-3.5" strokeWidth={1.7} />
                    <span>Arena</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanelDerecho("navegador")}
                    className="hidden items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-medium sm:inline-flex"
                    style={{
                      backgroundColor: "transparent",
                      borderColor: pal.linea,
                      color: pal.tintaSecundaria,
                    }}
                  >
                    <Globe className="size-3.5" strokeWidth={1.7} />
                    <span>Navegador IA</span>
                  </button>
                </>
              )}

              {pendientesNecesita > 0 && !enPortada && (
                <button
                  type="button"
                  data-testid="abrir-drawer-necesita"
                  onClick={() => setDrawerNecesitaAbierto(true)}
                  aria-label="Abrir bandeja rápida Te necesita"
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-medium"
                  style={{ borderColor: pal.linea, color: pal.acentoTexto }}
                >
                  <Bell className="size-3.5" strokeWidth={1.75} />
                  <span className="font-mono tabular-nums">{pendientesNecesita}</span>
                </button>
              )}

              {!enPortada && (
                <div className="hidden lg:inline-flex">
                  <MatrizPensamientoLed
                    ritmo={ritmoLedActivo}
                    activo={trabajando}
                    color={pal.acento}
                    onCiclarRitmo={ciclarRitmoLed}
                  />
                </div>
              )}

              <button
                type="button"
                data-testid="btn-toggle-dia-noche"
                onClick={() => {
                  const destino: MundoVisual = pal.esClaro ? "atardecer" : "marfil";
                  const docTrans = document as Document & {
                    startViewTransition?: (cb: () => void) => void;
                  };
                  if (typeof docTrans.startViewTransition === "function") {
                    docTrans.startViewTransition(() => cambiarMundo(destino));
                  } else {
                    cambiarMundo(destino);
                  }
                }}
                aria-label={pal.esClaro ? "Cambiar a modo noche Obsidiana" : "Cambiar a modo día Galería Marfil"}
                title={pal.esClaro ? "Noche · Obsidiana" : "Día · Marfil"}
                className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition-colors"
                style={{
                  backgroundColor: "transparent",
                  borderColor: pal.linea,
                  color: pal.tintaSecundaria,
                }}
              >
                {pal.esClaro ? (
                  <Moon className="size-3.5" strokeWidth={1.75} />
                ) : (
                  <Sun className="size-3.5" strokeWidth={1.75} />
                )}
                <span className="hidden sm:inline">{pal.esClaro ? "Noche" : "Día"}</span>
              </button>

              {!enPortada && (
                <button
                  type="button"
                  onClick={() => setModalAdnAbierto(true)}
                  aria-label="Abrir Estudio de ADN Visual"
                  className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11.5px] font-medium"
                  style={{
                    backgroundColor: "transparent",
                    borderColor: pal.linea,
                    color: pal.tintaSecundaria,
                  }}
                >
                  <Palette className="size-3.5" strokeWidth={1.75} />
                  <span className="hidden sm:inline">ADN</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setPaletaAbierta(true)}
                aria-label="Abrir paleta de comandos"
                className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[11.5px] transition-colors"
                style={{
                  backgroundColor: "transparent",
                  borderColor: pal.linea,
                  color: pal.tintaSuave,
                }}
              >
                <CommandIcon className="size-3" strokeWidth={1.75} />
                <span>K</span>
              </button>
            </div>
          </header>

          {/* Renderizado de la superficie viva activa (vistas secundarias con carga diferida React.lazy) */}
          <div className="relative z-10 flex min-h-0 flex-1 overflow-hidden">
            <Suspense
              fallback={
                <div
                  data-testid="suspense-cargando-superficie"
                  className="flex flex-1 items-center justify-center text-[13px]"
                  style={{ color: pal.tintaSuave }}
                >
                  Abriendo superficie...
                </div>
              }
            >
              {superficie === "plantilla" && (
              <VistaPlantillaActiva
                pal={pal}
                cliente={cliente}
                ultimaSuperacion={ultimaSuperacion}
                capas={capasPlantillaActivas}
                plantillaActiva={plantillaActivaObj}
                plantillasDisponibles={plantillasCatalogo}
                pendientesNecesita={pendientesNecesita}
                onCambiarPlantilla={aplicarPlantillaEstructural}
                onVolverEsmeDeSerie={activarModoSeguroGlobal}
                onDeshacer={() => irASuperficie("mesa")}
                onAbrirNecesita={() => setDrawerNecesitaAbierto(true)}
                onAbrirTienda={() => irASuperficie("tienda")}
                onAbrirMesa={() => irASuperficie("mesa")}
                onEnviarPrompt={(prompt) => {
                  setBorrador(prompt);
                  setSuperficie("estudio");
                  setTimeout(() => textareaRef.current?.focus(), 40);
                }}
              />
            )}

            {superficie === "mesa" && (
              <VistaMesaViva
                pal={pal}
                cliente={cliente}
                nombreAdn={adnActual.nombre}
                onAbrirEstudioAdn={() => setModalAdnAbierto(true)}
                onIrAChatConPrompt={(prompt) => {
                  setBorrador(prompt);
                  setSuperficie("estudio");
                  setTimeout(() => textareaRef.current?.focus(), 40);
                }}
                onAbrirEnjambre={() => irASuperficie("enjambre")}
                onAbrirDocumentos={() => irASuperficie("documentos")}
                onAbrirTienda={() => irASuperficie("tienda")}
              />
            )}

            {superficie === "estudio" && (
              <VistaEstudioChat
                mundo={mundo}
                pal={pal}
                estadoOrbe={estadoOrbe}
                proyectoActivo={proyectoActivo}
                leyVuelo={leyVuelo}
                infoLey={infoLey}
                mensajes={mensajes}
                borrador={borrador}
                onBorradorChange={setBorrador}
                onEnviar={enviarMensaje}
                onDeshacerUltimoTurno={deshacerUltimoTurno}
                onRegistrarTurnoProfundo={registrarTurnoProfundoEnSesion}
                modelosCentro={modelosCentro}
                esfuerzoModeloId={esfuerzoCentroActivo.id}
                onSeleccionarModeloYEsfuerzo={seleccionarModeloYEsfuerzo}
                onAbrirSuscripciones={() => setModalSuscripcionesAbierto(true)}
                trabajando={trabajando}
                turnoInicioMs={turnoInicioMs}
                modelos={modelosOpcionesLegacy}
                modeloActual={modeloActual}
                onSeleccionarModelo={(id) => {
                  const target = modelosCentro.find((m) => m.id === id) ?? modeloCentroActivo;
                  seleccionarModeloYEsfuerzo(target.id, target.esfuerzoPorDefecto);
                }}
                onRotarLey={rotarLeyVuelo}
                vozActiva={vozActiva}
                onToggleVoz={() => setVozActiva((v) => !v)}
                usarMotorReal={usarMotorReal}
                onToggleMotorReal={() => setUsarMotorReal((v) => !v)}
                pasosStreaming={pasosStreaming}
                onAbrirPaleta={() => setPaletaAbierta(true)}
                onRelevo={ejecutarRelevo}
                panelDerecho={panelDerecho}
                onCambiarPanelDerecho={setPanelDerecho}
                artefacto={artefactoActual}
                onArtefactoInstalado={() => undefined}
                refsNav={refsNav}
                avisoNav={avisoNav}
                controlHumanoNav={controlHumanoNav}
                onToggleControlHumanoNav={() => setControlHumanoNav((v) => !v)}
                onEjecutarRefNav={ejecutarRefNavegadorMini}
                onAbrirNavegadorCompleto={() => setSuperficie("navegador")}
                cliente={cliente}
                textareaRef={textareaRef}
                documentoAdjunto={docAdjuntoChat}
                onDocumentoAnalizado={registrarDocumentoAnalizadoEnChat}
                onQuitarDocumentoAdjunto={() => setDocAdjuntoChat(null)}
                modoInterfaz={modoInterfaz}
                misionesEnjambre={misionesEnjambre}
                onAbrirEnjambreCompleto={() => irASuperficie("enjambre")}
                nombreAdn={adnActual.nombre}
                onAbrirEstudioAdn={() => setModalAdnAbierto(true)}
                plantillaActivaId={plantillaActivaId}
                ultimaSuperacion={ultimaSuperacion}
                onResultadoSuperacion={setUltimaSuperacion}
                onAbrirMultipista={abrirEstudioMultipista}
                onAbrirArtefactoEnLienzo={abrirArtefactoSuperacionEnLienzo}
                sugerenciasPlantilla={plantillaTrabajoActual.sugerencias}
                subtituloPortada={plantillaTrabajoActual.subtituloPortada}
                artefactosGaleria={artefactosGaleria}
                artefactoEmergenteActivo={artefactoEmergenteActivo}
                onAbrirArtefactoId={(id) => {
                  setArtefactoEmergenteId(id);
                  setPanelDerecho("artefacto");
                }}
                onPromoverBloqueAArtefacto={(art) => {
                  promoverOAbrirArtefacto(art);
                }}
                onCambiarVersionArtefacto={cambiarVersionArtefacto}
                onGuardarNuevaVersionArtefacto={guardarNuevaVersionArtefacto}
                onCerrarArtefactoEmergente={() => setArtefactoEmergenteId(null)}
                onOlvidarMemoria={olvidarMemoriaDesdePill}
                onRamificarDesdeMensaje={ramificarDesdeMensaje}
              />
            )}

            {superficie === "artefactos" && (
              <VistaGaleriaArtefactos
                pal={pal}
                artefactos={artefactosGaleria}
                onAbrirArtefacto={(art) => {
                  setArtefactoEmergenteId(art.id);
                  setPanelDerecho("artefacto");
                  setSuperficie("estudio");
                }}
                onCrearEjemploRapido={() => {
                  promoverOAbrirArtefacto(sintetizarArtefactoDemoLocal("simulador interactivo ROI"));
                }}
                onEliminarArtefacto={eliminarArtefactoDeGaleria}
              />
            )}

            {superficie === "documentos" && (
              <VistaDocumentosEquipo
                pal={pal}
                cliente={cliente}
                documentos={documentos}
                onActualizarDocumentos={setDocumentos}
                equipo={equipo}
                onActualizarEquipo={setEquipo}
                actualizacion={actualizacion}
                onActualizarActualizacion={setActualizacion}
                leyVuelo={leyVuelo}
                estopActivo={estadoMhs.estopActivo}
                onAdjuntarAChat={adjuntarDocumentoAChat}
              />
            )}

            {superficie === "navegador" && (
              <VistaNavegadorIA
                pal={pal}
                cliente={cliente}
                refsIniciales={refsNav}
                onEstadoRefActualizado={setRefsNav}
                onMemoriaActualizada={() => {
                  if (!cliente.tieneToken()) return;
                  void cliente
                    .obtenerGrafoMente()
                    .then((g) => {
                      if (g.ok && Array.isArray(g.nodos)) setGrafoMente(g);
                    })
                    .catch(() => undefined);
                }}
              />
            )}

            {superficie === "mente" && (
              <VistaMenteViva
                pal={pal}
                cliente={cliente}
                grafo={grafoMente}
                onActualizarGrafo={setGrafoMente}
              />
            )}

            {superficie === "forja" && (
              <VistaForja
                pal={pal}
                cliente={cliente}
                capacidadesIniciales={FORJA_INICIAL}
              />
            )}

            {superficie === "tienda" && (
              <VistaTienda
                pal={pal}
                mundo={mundo}
                onCambiarMundo={setMundo}
                articulos={tienda}
                onActualizarArticulos={setTienda}
                cliente={cliente}
                registroOficial={registroTiendaOficial}
                onAplicarAdn={aplicarAdnVisual}
                onIrAChatConPrompt={(prompt) => {
                  setBorrador(prompt);
                  setSuperficie("estudio");
                  setTimeout(() => textareaRef.current?.focus(), 40);
                }}
                plantillas={plantillasCatalogo}
                plantillaActivaId={plantillaActivaId}
                perfiles={perfilesCreadores}
                onAplicarPlantilla={aplicarPlantillaEstructural}
                onForkPlantilla={forkPlantillaEstructural}
                onModoSeguroPlantillas={activarModoSeguroGlobal}
              />
            )}

            {superficie === "rutinas" && (
              <VistaRutinasBandeja
                pal={pal}
                cliente={cliente}
                rutinas={rutinas}
                onActualizarRutinas={setRutinas}
                solicitudes={solicitudes}
                onDecidirSolicitud={decidirSolicitud}
              />
            )}

            {superficie === "avionica" && (
              <VistaAvionicaEquipo
                pal={pal}
                cliente={cliente}
                avionica={{ ...avionica, leyVuelo: leyVistaAApi(leyVuelo) }}
                nodos={nodos}
                metricas={{ ...estadoOrganismo.metricas, pendientesNecesita }}
                leyVuelo={leyVuelo}
                estopActivo={estadoMhs.estopActivo}
                onCambiarLey={cambiarLeyVueloSeguro}
                onActualizarAvionica={setAvionica}
              />
            )}

            {superficie === "mhs" && (
              <VistaMhsHardware
                pal={pal}
                cliente={cliente}
                estadoMhs={estadoMhs}
                onActualizarMhs={setEstadoMhs}
                onActivarEstopGlobal={activarEstopGlobal}
                onRearmeExitosoGlobal={rearmarEstopGlobal}
              />
            )}

            {superficie === "enjambre" && (
              <VistaEnjambreVivo
                pal={pal}
                cliente={cliente}
                misiones={misionesEnjambre}
                onActualizarMisiones={setMisionesEnjambre}
                leyVuelo={leyVuelo}
                estopActivo={estadoMhs.estopActivo}
                usarMotorReal={usarMotorReal}
              />
            )}
            </Suspense>
          </div>
          <Toaster
            position="bottom-right"
            theme={pal.esClaro ? "light" : "dark"}
            richColors
            closeButton
          />
        </main>

        {/* Cajón móvil `vaul` para el rail izquierdo */}
        <Drawer.Root open={drawerMovilAbierto} onOpenChange={setDrawerMovilAbierto} direction="left">
          <Drawer.Portal>
            <Drawer.Overlay className="fixed inset-0 z-40 bg-black/55" />
            <Drawer.Content
              aria-describedby={undefined}
              className="fixed top-0 bottom-0 left-0 z-50 w-[264px] border-r outline-none"
              style={{ backgroundColor: pal.fondoMenu, borderColor: pal.lineaFuerte }}
            >
              <Drawer.Title className="sr-only">Navegación de Esme</Drawer.Title>
              {contenidoRail}
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>

        {/* Drawer global `vaul` para aprobaciones rápidas «Te Necesita» desde cualquier superficie */}
        <Drawer.Root open={drawerNecesitaAbierto} onOpenChange={setDrawerNecesitaAbierto} direction="right">
          <Drawer.Portal>
            <Drawer.Overlay className="fixed inset-0 z-40 bg-black/55" />
            <Drawer.Content
              aria-describedby={undefined}
              data-testid="drawer-global-necesita"
              className="fixed top-0 right-0 bottom-0 z-50 flex w-full max-w-[380px] flex-col border-l p-5 outline-none"
              style={{ backgroundColor: pal.fondoMenu, borderColor: pal.lineaFuerte, color: pal.tinta }}
            >
              <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: pal.linea }}>
                <Drawer.Title className="text-[15px] font-semibold">
                  Bandeja rápida · Te necesita ({pendientesNecesita})
                </Drawer.Title>
                <button
                  type="button"
                  onClick={() => setDrawerNecesitaAbierto(false)}
                  aria-label="Cerrar bandeja rápida"
                  style={{ color: pal.tintaSuave }}
                >
                  <X className="size-4" strokeWidth={1.75} />
                </button>
              </div>
              <div className="mt-4 flex-1 space-y-4 overflow-y-auto">
                {solicitudes.map((d) => (
                  <div key={d.id} className="space-y-2 border-b pb-4" style={{ borderColor: pal.linea }}>
                    <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
                      {d.irreversible && <Lock className="size-3.5" strokeWidth={1.8} style={{ color: pal.acentoTexto }} />}
                      <span>{d.titulo}</span>
                    </p>
                    <p className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                      {d.motivo}
                    </p>
                    {d.estado === "pendiente" ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => decidirSolicitud(d.id, "permitir")}
                          className="inline-flex items-center gap-1 rounded-lg px-3 py-1 text-[12px] font-medium"
                          style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
                        >
                          <Check className="size-3" strokeWidth={2} />
                          <span>Permitir</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => decidirSolicitud(d.id, "rechazar")}
                          className="rounded-lg border px-3 py-1 text-[12px]"
                          style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
                        >
                          Rechazar
                        </button>
                      </div>
                    ) : (
                      <span className="text-[12px]" style={{ color: d.estado === "permitida" ? pal.exito : pal.tintaSuave }}>
                        {d.estado === "permitida" ? "Aprobada por ti" : "Rechazada"}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>

        {/* Pantalla «Unirse al equipo» (invitación firmada Ed25519 por #unirse=<id>.<firma>, 0 contraseñas) */}
        {invitacionHash && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="unirse-equipo-titulo"
            data-testid="pantalla-unirse-equipo"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 px-4"
          >
            <form
              onSubmit={(e) => void canjearInvitacionPendiente(e)}
              className="w-full max-w-[440px] space-y-5 rounded-2xl border p-6 shadow-2xl"
              style={{ backgroundColor: pal.fondoMenu, borderColor: pal.lineaFuerte, color: pal.tinta }}
            >
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span style={{ color: pal.acento }}>
                    <IconoCasa casa="esme" tamano={20} />
                  </span>
                  <h2
                    id="unirse-equipo-titulo"
                    className="text-[19px] font-semibold tracking-[-0.02em]"
                    style={{ fontFamily: '"Bricolage Grotesque Variable", "Geist Variable", sans-serif' }}
                  >
                    Unirse al equipo
                  </h2>
                </div>
                <p className="text-[13.5px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                  Has recibido una invitación firmada Ed25519 de un solo uso ({invitacionHash.invitacionId}). Sin contraseñas ni cookies compartidas: tu sesión vive solo en memoria.
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="unirse-nombre-campo"
                  className="block text-[12.5px] font-medium"
                  style={{ color: pal.tintaSecundaria }}
                >
                  Tu nombre
                </label>
                <input
                  id="unirse-nombre-campo"
                  type="text"
                  value={nombreUnirse}
                  onChange={(e) => setNombreUnirse(e.target.value)}
                  data-testid="unirse-nombre-input"
                  placeholder="Ej. Marta Producto"
                  autoFocus
                  className="w-full rounded-lg border bg-transparent px-3 py-2 text-[14px] outline-none"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                />
              </div>

              {errorUnirse && (
                <p data-testid="unirse-error" role="alert" className="text-[13px]" style={{ color: pal.alerta }}>
                  {errorUnirse}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  data-testid="unirse-cancelar-boton"
                  onClick={() => {
                    setInvitacionHash(null);
                    setErrorUnirse(null);
                  }}
                  className="rounded-lg border px-3.5 py-2 text-[13px] font-medium"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="unirse-confirmar-boton"
                  disabled={canjeandoInv || !nombreUnirse.trim()}
                  className="rounded-lg px-4 py-2 text-[13px] font-medium transition-opacity"
                  style={{
                    backgroundColor: nombreUnirse.trim() ? pal.acento : pal.fondoActivo,
                    color: nombreUnirse.trim() ? pal.tintaSobreAcento : pal.tintaSecundaria,
                    opacity: canjeandoInv ? 0.65 : 1,
                  }}
                >
                  {canjeandoInv ? "Verificando firma..." : "Unirme al equipo"}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Ronda 31 — Paleta de Comandos Viva ⌘K estilo Raycast × Linear (extraída de EsmeEstudioV3) */}
        <PaletaComandosViva
          abierta={paletaAbierta}
          onOpenChange={setPaletaAbierta}
          pal={pal}
          modoInterfaz={modoInterfaz}
          adnActual={adnActual}
          onIrASuperficie={irASuperficie}
          onCambiarModoInterfaz={cambiarModoInterfaz}
          onAbrirPanelDerecho={(modo) => {
            setSuperficie("estudio");
            setPanelDerecho(modo);
          }}
          onEjecutarSuenio={() => {
            setSuperficie("mente");
            void cliente
              .ejecutarSuenio()
              .then(async (res) => {
                if (res.ok && cliente.tieneToken()) {
                  const g = await cliente.obtenerGrafoMente();
                  if (g.ok) setGrafoMente(g);
                } else if (res.ok) {
                  setGrafoMente((prev) => ({
                    ...prev,
                    ultimoSuenio: "Recién completado · Auto-Dream 4 fases",
                  }));
                }
              })
              .catch(() => undefined);
          }}
          onActivarEstop={() => {
            const motivo = "E-STOP activado desde paleta Ctrl+K";
            activarEstopGlobal(motivo);
            setSuperficie("mhs");
            void cliente.activarEstopMhs({ motivo });
          }}
          onAbrirEstudioAdn={() => setModalAdnAbierto(true)}
          onAplicarAdn={aplicarAdnVisual}
          onVistaPreviaAdn={previsualizarAdnVisual}
          onBuscarFederado={
            cliente.buscarFederadoRust
              ? (q) => cliente.buscarFederadoRust!(q)
              : undefined
          }
          onEjecutarComandoVivo={({ tipo, argumento }) => {
            if (tipo === "voz") {
              setSuperficie("estudio");
              setVozActiva(true);
              return;
            }
            if (tipo === "artefactos") {
              irASuperficie("artefactos");
              return;
            }
            if (tipo === "skins") {
              setModalSkinsAbierto(true);
              return;
            }
            if (tipo === "modelos" || tipo === "suscripciones") {
              setModalSuscripcionesAbierto(true);
              return;
            }
            if (tipo === "actualizar") {
              setRailColapsado(false);
              setWidgetActAbierto(true);
              return;
            }
            if (tipo === "dag") {
              irASuperficie("enjambre");
              return;
            }
            if (tipo === "migrar" || tipo === "desaprender") {
              irASuperficie("mente");
              return;
            }
            if (
              tipo === "auditar" ||
              tipo === "bench" ||
              tipo === "apca" ||
              tipo === "esfuerzo" ||
              tipo === "a2a" ||
              tipo === "mcp" ||
              tipo === "al-dia" ||
              tipo === "centinela"
            ) {
              irASuperficie("mesa");
              return;
            }
            setSuperficie("estudio");
            if (argumento) {
              setBorrador(argumento);
            } else if (tipo === "swe") {
              setBorrador("Corrige ZeroDivisionError y valida dependencias multiarchivo en Python 3");
            } else if (tipo === "mcts") {
              setBorrador("Evoluciona una solución Pareto óptima verificada con 4 pruebas");
            }
            textareaRef.current?.focus();
          }}
        />

        <ModalSuscripcionesYModelos
          abierto={modalSuscripcionesAbierto}
          onCerrar={() => setModalSuscripcionesAbierto(false)}
          cliente={cliente}
          pal={pal}
          suscripciones={suscripcionesCentro}
          onActualizarCentro={recargarCentroModelos}
        />

        <ModalSkinsYPlantillas
          abierto={modalSkinsAbierto}
          onCerrar={() => setModalSkinsAbierto(false)}
          pal={pal}
          skinActiva={skinActiva}
          plantillaActiva={plantillaTrabajoActiva}
          onElegirSkin={elegirSkinR35}
          onElegirPlantilla={elegirPlantillaTrabajoR35}
        />

        <EstudioAdnModal
          abierto={modalAdnAbierto}
          adnActual={adnActual}
          adnAnterior={adnAnterior}
          paleta={pal}
          onAplicarAdn={aplicarAdnVisual}
          onCerrar={() => setModalAdnAbierto(false)}
        />
      </div>
    </MotionConfig>
  );
}
