import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import { Command } from "cmdk";
import {
  ArrowRight,
  ArrowUp,
  Bell,
  Check,
  ChevronDown,
  Command as CommandIcon,
  FileCode2,
  Folder,
  Globe,
  Hammer,
  Hand,
  Lock,
  Menu,
  MessageSquare,
  Mic,
  MicOff,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Repeat2,
  ShieldCheck,
  ShoppingBag,
  Terminal,
  X,
} from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Dialog } from "radix-ui";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Drawer } from "vaul";
import { AtmosferaDither, type MundoVisual } from "./AtmosferaDither";
import { IconoCasa, type CasaIA } from "./IconosCasa";
import { OrbePresencia, type EstadoOrbe } from "./OrbePresencia";
import "../estilos.css";
import "./mundos.css";

export type LeyVueloVista = "normal" | "alterna" | "directa";
export type PanelContextualId =
  | null
  | "navegador"
  | "artefacto"
  | "necesita"
  | "tienda"
  | "forja"
  | "automatizaciones";

interface MensajeEstudio {
  readonly id: string;
  readonly rol: "usuario" | "asistente";
  readonly texto: string;
  readonly casa?: CasaIA;
  readonly modelo?: string;
  readonly veredicto?: string;
  readonly enlacePanel?: { readonly panel: Exclude<PanelContextualId, null>; readonly etiqueta: string };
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

interface SesionReciente {
  readonly id: string;
  readonly titulo: string;
  readonly hace: string;
  readonly proyecto: string;
  readonly icono: "mensaje" | "navegador" | "codigo" | "forja";
  readonly mensajes: readonly MensajeEstudio[];
}

interface RefNavegador {
  readonly ref: string;
  readonly etiqueta: string;
  readonly tipo: string;
  readonly irreversible?: boolean;
  readonly ejecutado?: boolean;
}

interface DecisionPendiente {
  readonly id: string;
  readonly titulo: string;
  readonly motivo: string;
  readonly irreversible: boolean;
  readonly estado: "pendiente" | "permitida" | "rechazada";
}

interface ArticuloTiendaV3 {
  readonly id: string;
  readonly nombre: string;
  readonly detalle: string;
  readonly wilsonPct: number;
  readonly recibos: number;
  readonly probadoEnMemoria: boolean;
  readonly autorizado: boolean;
}

interface CapacidadForjadaV3 {
  readonly id: string;
  readonly nombre: string;
  readonly contratoWit: string;
  readonly pinCorto: string;
}

interface RutinaV3 {
  readonly id: string;
  readonly nombre: string;
  readonly cron: string;
  readonly resumen: string;
  readonly activa: boolean;
}

interface OpcionModeloV3 {
  readonly id: string;
  readonly casa: CasaIA;
  readonly etiqueta: string;
  readonly wilsonPct: number;
}

const MODELOS_V3: readonly OpcionModeloV3[] = [
  { id: "auto", casa: "esme", etiqueta: "Auto · Wilson", wilsonPct: 96 },
  { id: "claude-sonnet-4", casa: "anthropic", etiqueta: "Claude Sonnet", wilsonPct: 95 },
  { id: "gemini-2.5-pro", casa: "google", etiqueta: "Gemini 2.5 Pro", wilsonPct: 96 },
  { id: "deepseek-v4.1", casa: "deepseek", etiqueta: "DeepSeek v4.1", wilsonPct: 93 },
  { id: "gpt-5", casa: "openai", etiqueta: "GPT-5", wilsonPct: 94 },
  { id: "qwen3-coder", casa: "qwen", etiqueta: "Qwen 3 Coder", wilsonPct: 91 },
  { id: "grok-4", casa: "xai", etiqueta: "Grok 4", wilsonPct: 90 },
];

const SESION_DEMO_CONVERSACION: readonly MensajeEstudio[] = [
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
    veredicto: "Verificado · 0 fugas bwrap",
    enlacePanel: { panel: "navegador", etiqueta: "Abrir Navegador IA (@e1)" },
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
    proyecto: "Esme v3",
    icono: "navegador",
    mensajes: SESION_DEMO_CONVERSACION,
  },
  {
    id: "ses-carcasa",
    titulo: "Auditoría guardián Rust < 10 MB",
    hace: "12h",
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
          "Compilado con rustc -O sin crates externos: VmRSS real 2,47 MB en /proc/self/status, arranque 0,07 ms, umask endurecida 0077 y 0 huérfanos bajo SIGTERM, SIGHUP y SIGKILL.",
        veredicto: "Verificado · Contrato Carcasa",
        enlacePanel: { panel: "artefacto", etiqueta: "Ver artefacto sellado" },
      },
    ],
  },
  {
    id: "ses-forja",
    titulo: "Validador CSV puro sin sockets",
    hace: "1d",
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
        veredicto: "Verificado · WIT puro",
        enlacePanel: { panel: "forja", etiqueta: "Abrir La Forja" },
      },
    ],
  },
  {
    id: "ses-radar",
    titulo: "Comparativa WebMCP vs Playwright",
    hace: "4d",
    proyecto: "Radar IA",
    icono: "mensaje",
    mensajes: SESION_DEMO_CONVERSACION,
  },
];

const PROYECTOS_INICIALES = ["Esme v3", "Radar IA", "Operación 24/7"] as const;

const REFS_NAVEGADOR_INICIALES: readonly RefNavegador[] = [
  { ref: "@e1", etiqueta: "Buscar cambios en nueva/harness", tipo: "input" },
  { ref: "@e2", etiqueta: "Abrir pestaña Pruebas verificadas", tipo: "tab" },
  { ref: "@e3", etiqueta: "Leer manifiesto WebMCP del origen", tipo: "tool" },
  { ref: "@e4", etiqueta: "Exportar diff sellado SHA-256", tipo: "button" },
  { ref: "@e5", etiqueta: "Publicar release en producción", tipo: "confirm", irreversible: true },
];

const DECISIONES_INICIALES: readonly DecisionPendiente[] = [
  {
    id: "dec-1",
    titulo: "Aplicar parche verificado en puente-estudio-v3.ts",
    motivo: "Esme pausó antes de escribir fuera de la copia aislada; 0 fugas en canarios bwrap.",
    irreversible: false,
    estado: "pendiente",
  },
  {
    id: "dec-2",
    titulo: "Confirmar despliegue en nodo Faro 133",
    motivo: "Acción irreversible en servidor remoto; exige tu aprobación física explícita.",
    irreversible: true,
    estado: "pendiente",
  },
];

const TIENDA_INICIAL: readonly ArticuloTiendaV3[] = [
  {
    id: "ext-sql",
    nombre: "Auditor SQLite solo lectura",
    detalle: "Inspecciona esquemas en copia efímera sin mutar bases reales.",
    wilsonPct: 95,
    recibos: 88,
    probadoEnMemoria: true,
    autorizado: true,
  },
  {
    id: "ext-pdf",
    nombre: "Lector PDF local sin red",
    detalle: "Extrae tablas y citas con anclas de página dentro de bwrap.",
    wilsonPct: 91,
    recibos: 42,
    probadoEnMemoria: false,
    autorizado: false,
  },
  {
    id: "ext-wcag",
    nombre: "Inspector de contraste WCAG AA+",
    detalle: "Verifica relaciones de luminancia y texto en reposo offline.",
    wilsonPct: 87,
    recibos: 29,
    probadoEnMemoria: false,
    autorizado: false,
  },
];

const FORJA_INICIAL: readonly CapacidadForjadaV3[] = [
  {
    id: "cap-csv",
    nombre: "Validador CSV/Finanzas puro",
    contratoWit: "esme:datos/validador@0.2 · 0 fs · 0 sockets",
    pinCorto: "a4e91c7d82f0",
  },
  {
    id: "cap-a2ui",
    nombre: "Micro-App resumen de entregables",
    contratoWit: "esme:ui/panel-a2ui@0.2 · solo-lectura",
    pinCorto: "7c31b09e44a1",
  },
  {
    id: "cap-json",
    nombre: "Inspector de contratos JSON",
    contratoWit: "esme:codigo/quickjs-wasi@0.2 · 0 eval",
    pinCorto: "e81d62fa1093",
  },
];

const RUTINAS_INICIALES: readonly RutinaV3[] = [
  {
    id: "rut-canarios",
    nombre: "Auditoría nocturna de canarios bwrap",
    cron: "0 3 * * *",
    resumen: "En silencio: 0 fugas en 9 vectores.",
    activa: true,
  },
  {
    id: "rut-suenio",
    nombre: "Consolidación bi-temporal de memoria viva",
    cron: "30 4 * * *",
    resumen: "1 propuesta enviada a Te necesita.",
    activa: true,
  },
];

interface PaletaMundoEstudio {
  readonly esClaro: boolean;
  readonly fondoApp: string;
  readonly fondoRail: string;
  readonly fondoVeloActivo: string;
  readonly fondoPanel: string;
  readonly fondoComposer: string;
  readonly fondoPildoraPortada: string;
  readonly fondoHover: string;
  readonly fondoActivo: string;
  readonly fondoMenu: string;
  readonly linea: string;
  readonly lineaFuerte: string;
  readonly tinta: string;
  readonly tintaSecundaria: string;
  readonly tintaSuave: string;
  readonly tintaPortada: string;
  readonly tintaSobreAcento: string;
  readonly acento: string;
  readonly acentoSuave: string;
  readonly acentoTexto: string;
  readonly sombraComposer: string;
  readonly sombraPanel: string;
  readonly ledActivo: string;
  readonly ledInactivo: string;
}

const PALETAS: Readonly<Record<MundoVisual, PaletaMundoEstudio>> = {
  atardecer: {
    esClaro: false,
    fondoApp: "#120F0D",
    fondoRail: "rgba(17, 15, 14, 0.94)",
    fondoVeloActivo: "rgba(15, 13, 12, 0.89)",
    fondoPanel: "rgba(18, 16, 15, 0.96)",
    fondoComposer: "rgba(21, 18, 17, 0.92)",
    fondoPildoraPortada: "rgba(16, 14, 13, 0.72)",
    fondoHover: "rgba(255, 238, 224, 0.07)",
    fondoActivo: "rgba(255, 238, 224, 0.11)",
    fondoMenu: "#191614",
    linea: "rgba(255, 236, 220, 0.09)",
    lineaFuerte: "rgba(255, 236, 220, 0.16)",
    tinta: "#F6F1EC",
    tintaSecundaria: "#C0B6AD",
    tintaSuave: "#9A9088",
    tintaPortada: "#FAF6F1",
    tintaSobreAcento: "#140D0A",
    acento: "#EA6A32",
    acentoSuave: "rgba(234, 106, 50, 0.16)",
    acentoTexto: "#FF9B6B",
    sombraComposer: "0 20px 52px rgba(0, 0, 0, 0.52)",
    sombraPanel: "-14px 0 36px rgba(0, 0, 0, 0.42)",
    ledActivo: "#EA6A32",
    ledInactivo: "rgba(255, 236, 220, 0.22)",
  },
  instrumento: {
    esClaro: false,
    fondoApp: "#0A0B0D",
    fondoRail: "#090A0C",
    fondoVeloActivo: "rgba(11, 12, 15, 0.86)",
    fondoPanel: "#0F1013",
    fondoComposer: "#131519",
    fondoPildoraPortada: "rgba(18, 20, 24, 0.88)",
    fondoHover: "rgba(255, 255, 255, 0.06)",
    fondoActivo: "rgba(255, 255, 255, 0.10)",
    fondoMenu: "#14161A",
    linea: "rgba(255, 255, 255, 0.10)",
    lineaFuerte: "rgba(255, 255, 255, 0.18)",
    tinta: "#F3F4F6",
    tintaSecundaria: "#B0B6C2",
    tintaSuave: "#8D94A2",
    tintaPortada: "#F7F8FA",
    tintaSobreAcento: "#0A0A0C",
    acento: "#FF5A1F",
    acentoSuave: "rgba(255, 90, 31, 0.15)",
    acentoTexto: "#FF8B5E",
    sombraComposer: "0 18px 44px rgba(0, 0, 0, 0.58)",
    sombraPanel: "-12px 0 32px rgba(0, 0, 0, 0.48)",
    ledActivo: "#FF5A1F",
    ledInactivo: "rgba(255, 255, 255, 0.20)",
  },
  papel: {
    esClaro: true,
    fondoApp: "#F7F3EB",
    fondoRail: "#EFE9DE",
    fondoVeloActivo: "rgba(247, 243, 235, 0.88)",
    fondoPanel: "#FBF8F2",
    fondoComposer: "#FFFDF9",
    fondoPildoraPortada: "rgba(255, 253, 249, 0.84)",
    fondoHover: "rgba(28, 24, 20, 0.05)",
    fondoActivo: "rgba(28, 24, 20, 0.09)",
    fondoMenu: "#FFFDF9",
    linea: "rgba(28, 24, 20, 0.10)",
    lineaFuerte: "rgba(28, 24, 20, 0.18)",
    tinta: "#1A1714",
    tintaSecundaria: "#4E463F",
    tintaSuave: "#635A52",
    tintaPortada: "#1A1714",
    tintaSobreAcento: "#FFFDF9",
    acento: "#B23F1B",
    acentoSuave: "rgba(178, 63, 27, 0.11)",
    acentoTexto: "#9D3514",
    sombraComposer: "0 14px 36px rgba(28, 24, 20, 0.09)",
    sombraPanel: "-12px 0 32px rgba(28, 24, 20, 0.08)",
    ledActivo: "#B23F1B",
    ledInactivo: "rgba(28, 24, 20, 0.20)",
  },
};

const MUNDOS_VALIDOS = new Set<MundoVisual>(["atardecer", "instrumento", "papel"]);
const PANELES_VALIDOS = new Set<Exclude<PanelContextualId, null>>([
  "navegador",
  "artefacto",
  "necesita",
  "tienda",
  "forja",
  "automatizaciones",
]);

function leerEstadoInicialUrl(): {
  mundo: MundoVisual;
  conversacionInicial: boolean;
  panelInicial: PanelContextualId;
} {
  if (typeof window === "undefined") {
    return { mundo: "atardecer", conversacionInicial: false, panelInicial: null };
  }
  const params = new URLSearchParams(window.location.search);
  const m = params.get("mundo") as MundoVisual | null;
  const v = params.get("vista");
  const p = params.get("panel") as Exclude<PanelContextualId, null> | null;
  return {
    mundo: m && MUNDOS_VALIDOS.has(m) ? m : "atardecer",
    conversacionInicial: v === "conversacion",
    panelInicial: p && PANELES_VALIDOS.has(p) ? p : null,
  };
}

function barrasDeLey(ley: LeyVueloVista): { activas: number; etiqueta: string; corta: string } {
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
  readonly panelInicial?: PanelContextualId;
}

export function EsmeEstudioV3(props: PropsEsmeEstudioV3 = {}): React.JSX.Element {
  const urlIni = useMemo(() => leerEstadoInicialUrl(), []);

  const [mundo, setMundo] = useState<MundoVisual>(props.mundoInicial ?? urlIni.mundo);
  const [railColapsado, setRailColapsado] = useState(false);
  const [drawerMovilAbierto, setDrawerMovilAbierto] = useState(false);
  const [paletaAbierta, setPaletaAbierta] = useState(false);
  const [menuModelosAbierto, setMenuModelosAbierto] = useState(false);

  const [proyectoActivo, setProyectoActivo] = useState<string>(PROYECTOS_INICIALES[0]);
  const [sesionActivaId, setSesionActivaId] = useState<string | null>(
    (props.vistaInicial ?? (urlIni.conversacionInicial ? "conversacion" : "portada")) === "conversacion"
      ? SESIONES_INICIALES[0]!.id
      : null,
  );
  const [mensajes, setMensajes] = useState<readonly MensajeEstudio[]>(
    (props.vistaInicial ?? (urlIni.conversacionInicial ? "conversacion" : "portada")) === "conversacion"
      ? SESION_DEMO_CONVERSACION
      : [],
  );

  const [panelActivo, setPanelActivo] = useState<PanelContextualId>(
    props.panelInicial !== undefined ? props.panelInicial : urlIni.panelInicial,
  );
  const [leyVuelo, setLeyVuelo] = useState<LeyVueloVista>("normal");
  const [modeloId, setModeloId] = useState<string>("auto");
  const [borrador, setBorrador] = useState("");
  const [vozActiva, setVozActiva] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const [controlHumanoNav, setControlHumanoNav] = useState(false);

  const [refsNav, setRefsNav] = useState<readonly RefNavegador[]>(REFS_NAVEGADOR_INICIALES);
  const [avisoNav, setAvisoNav] = useState<string | null>(null);
  const [decisiones, setDecisiones] = useState<readonly DecisionPendiente[]>(DECISIONES_INICIALES);
  const [tienda, setTienda] = useState<readonly ArticuloTiendaV3[]>(TIENDA_INICIAL);
  const [rutinas, setRutinas] = useState<readonly RutinaV3[]>(RUTINAS_INICIALES);
  const [artefactoInstalado, setArtefactoInstalado] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const timerRespuestaRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pal = PALETAS[mundo];
  const conversacionActiva = mensajes.length > 0;
  const pendientesNecesita = decisiones.filter((d) => d.estado === "pendiente").length;
  const modeloActual = MODELOS_V3.find((m) => m.id === modeloId) ?? MODELOS_V3[0]!;
  const infoLey = barrasDeLey(leyVuelo);

  const estadoOrbe: EstadoOrbe = useMemo(() => {
    if (leyVuelo === "directa") return "direct-law";
    if (trabajando) return "trabajando";
    if (mensajes.some((m) => m.relevo && !m.relevo.resueltoCon)) return "relevo";
    if (pendientesNecesita > 0 && panelActivo === "necesita") return "necesita";
    return "reposo";
  }, [leyVuelo, trabajando, mensajes, pendientesNecesita, panelActivo]);

  useEffect(() => {
    document.documentElement.dataset.mundo = mundo;
  }, [mundo]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletaAbierta((v) => !v);
      } else if (e.key === "Escape") {
        setMenuModelosAbierto(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (timerRespuestaRef.current) clearTimeout(timerRespuestaRef.current);
    };
  }, []);

  const nuevaSesion = () => {
    setSesionActivaId(null);
    setMensajes([]);
    setPanelActivo(null);
    setTrabajando(false);
    setDrawerMovilAbierto(false);
    textareaRef.current?.focus();
  };

  const abrirSesion = (s: SesionReciente) => {
    setSesionActivaId(s.id);
    setProyectoActivo(s.proyecto);
    setMensajes(s.mensajes);
    setDrawerMovilAbierto(false);
  };

  const abrirPanel = (p: Exclude<PanelContextualId, null>) => {
    setPanelActivo((actual) => (actual === p ? null : p));
    setDrawerMovilAbierto(false);
  };

  const rotarLeyVuelo = () => {
    setLeyVuelo((actual) => (actual === "normal" ? "alterna" : actual === "alterna" ? "directa" : "normal"));
  };

  const enviarMensaje = (textoOpcional?: string) => {
    const limpio = (textoOpcional ?? borrador).trim();
    if (!limpio) return;
    setBorrador("");
    setMenuModelosAbierto(false);
    const idUser = `u-${Date.now()}`;
    const msgUser: MensajeEstudio = { id: idUser, rol: "usuario", texto: limpio };
    setMensajes((prev) => [...prev, msgUser]);

    if (limpio.startsWith("/flota")) {
      setPanelActivo("navegador");
    }

    const casaResp: CasaIA = modeloActual.casa === "esme" ? "google" : modeloActual.casa;
    const etiquetaResp = modeloActual.casa === "esme" ? "Gemini 2.5 Pro" : modeloActual.etiqueta;
    const msgResp: MensajeEstudio = {
      id: `a-${Date.now() + 1}`,
      rol: "asistente",
      casa: casaResp,
      modelo: etiquetaResp,
      texto:
        leyVuelo === "directa"
          ? "En Ley Directa solo ejecuto lectura y análisis asistido. Aprobé el diagnóstico local y dejé cualquier escritura retenida hasta tu pre-vuelo."
          : `Analizado en copia aislada sobre ${proyectoActivo}. El veredicto pasó sin fugas ni peticiones externas y queda listo para inspección contextual.`,
      veredicto: leyVuelo === "directa" ? "Ley Directa · solo lectura" : "Verificado · 0 fugas bwrap",
      enlacePanel: limpio.toLowerCase().includes("naveg") || limpio.startsWith("/flota")
        ? { panel: "navegador", etiqueta: "Abrir Navegador IA (@e1)" }
        : { panel: "artefacto", etiqueta: "Ver artefacto sellado" },
    };
    setMensajes((prev) => [...prev, msgResp]);
  };

  const ejecutarRelevo = (mensajeId: string, alt: { casa: CasaIA; modelo: string; etiqueta: string }) => {
    setMensajes((prev) => [
      ...prev.map((m) =>
        m.id === mensajeId && m.relevo ? { ...m, relevo: { ...m.relevo, resueltoCon: alt.etiqueta } } : m,
      ),
      {
        id: `rel-${Date.now()}`,
        rol: "asistente",
        casa: alt.casa,
        modelo: alt.etiqueta,
        texto: `Relevo completado desde ${alt.etiqueta} preservando el hilo y la memoria del proyecto ${proyectoActivo}. Segunda revisión cruzada cerrada sin objeciones.`,
        veredicto: "Relevo verificado · otra casa",
      },
    ]);
  };

  const decidirPendiente = (id: string, estado: "permitida" | "rechazada") => {
    setDecisiones((prev) => prev.map((d) => (d.id === id ? { ...d, estado } : d)));
  };

  const ejecutarRefNavegador = (item: RefNavegador) => {
    if (item.irreversible) {
      setControlHumanoNav(true);
      setAvisoNav(`${item.ref} requiere confirmación humana 2FA antes de actuar.`);
      return;
    }
    setAvisoNav(`Ejecutado ${item.ref} (${item.etiqueta}) dentro de pestaña aislada.`);
    setRefsNav((prev) => prev.map((r) => (r.ref === item.ref ? { ...r, ejecutado: true } : r)));
  };

  const probarExtension = (id: string) => {
    setTienda((prev) => prev.map((a) => (a.id === id ? { ...a, probadoEnMemoria: true } : a)));
  };

  const autorizarExtension = (id: string) => {
    setTienda((prev) =>
      prev.map((a) => (a.id === id && a.probadoEnMemoria ? { ...a, autorizado: !a.autorizado } : a)),
    );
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
            <span className="inline-flex shrink-0" style={{ color: pal.acento }}>
              <IconoCasa casa="esme" tamano={19} />
            </span>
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

        <nav aria-label="Navegación principal" className="space-y-0.5">
          {[
            { id: "nueva", label: "Nueva sesión", icono: Plus, onClick: nuevaSesion, activo: !conversacionActiva && !panelActivo },
            { id: "auto", label: "Automatizaciones", icono: Repeat2, onClick: () => abrirPanel("automatizaciones"), activo: panelActivo === "automatizaciones" },
            { id: "nav", label: "Navegador IA", icono: Globe, onClick: () => abrirPanel("navegador"), activo: panelActivo === "navegador" },
            { id: "tienda", label: "Tienda", icono: ShoppingBag, onClick: () => abrirPanel("tienda"), activo: panelActivo === "tienda" },
            { id: "forja", label: "La Forja", icono: Hammer, onClick: () => abrirPanel("forja"), activo: panelActivo === "forja" },
          ].map((item) => {
            const Icono = item.icono;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`rail-${item.id}`}
                onClick={item.onClick}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] font-medium transition-colors"
                style={{
                  backgroundColor: item.activo ? pal.fondoActivo : "transparent",
                  color: item.activo ? pal.tinta : pal.tintaSecundaria,
                }}
              >
                <Icono className="size-4 shrink-0" strokeWidth={1.65} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          {pendientesNecesita > 0 && (
            <button
              type="button"
              data-testid="rail-necesita"
              onClick={() => abrirPanel("necesita")}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[13.5px] font-medium transition-colors"
              style={{
                backgroundColor: panelActivo === "necesita" ? pal.acentoSuave : "transparent",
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

        <div className="mt-6">
          <p className="mb-1.5 px-2.5 text-[12px] font-medium" style={{ color: pal.tintaSuave }}>
            Sesiones
          </p>
          <div className="space-y-0.5">
            {SESIONES_INICIALES.map((s) => {
              const activa = sesionActivaId === s.id && conversacionActiva;
              return (
                <button
                  key={s.id}
                  type="button"
                  data-testid={`sesion-${s.id}`}
                  onClick={() => abrirSesion(s)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors"
                  style={{
                    backgroundColor: activa ? pal.fondoActivo : "transparent",
                    color: activa ? pal.tinta : pal.tintaSecundaria,
                  }}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <IconoSesion tipo={s.icono} />
                    <span className="truncate">{s.titulo}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums" style={{ color: pal.tintaSuave }}>
                    {s.hace}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-6">
          <p className="mb-1.5 px-2.5 text-[12px] font-medium" style={{ color: pal.tintaSuave }}>
            Proyectos
          </p>
          <div className="space-y-0.5">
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
        </div>
      </div>

      <div className="px-3 py-3" style={{ borderTop: `1px solid ${pal.linea}` }}>
        <div
          role="group"
          aria-label="Mundo visual"
          className="flex items-center justify-between gap-0.5 rounded-lg p-1"
          style={{ backgroundColor: pal.fondoHover }}
        >
          {(
            [
              { id: "atardecer", nombre: "Atardecer" },
              { id: "instrumento", nombre: "Instrumento" },
              { id: "papel", nombre: "Papel" },
            ] as const
          ).map((m) => {
            const activo = mundo === m.id;
            return (
              <button
                key={m.id}
                type="button"
                data-testid={`mundo-${m.id}`}
                aria-pressed={activo}
                onClick={() => setMundo(m.id)}
                className="whitespace-nowrap rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors"
                style={{
                  backgroundColor: activo ? pal.fondoActivo : "transparent",
                  color: activo ? pal.tinta : pal.tintaSuave,
                }}
              >
                {m.nombre}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="estado-ley-vuelo"
          onClick={rotarLeyVuelo}
          className="mt-2.5 flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[12px] transition-colors"
          style={{ color: pal.tintaSecundaria }}
          title="Ley de vuelo agéntica"
        >
          <span className="flex items-center gap-2">
            <span
              className="inline-block size-2 rounded-full"
              style={{
                backgroundColor:
                  leyVuelo === "normal" ? "#34D399" : leyVuelo === "alterna" ? "#F59E0B" : "#F87171",
              }}
            />
            <span>Ley de vuelo</span>
          </span>
          <span className="font-medium" style={{ color: pal.tinta }}>
            {infoLey.corta}
          </span>
        </button>
      </div>
    </div>
  );

  const barraComposer = (
    <div className="relative w-full">
      <div
        data-testid="barra-composer"
        className="w-full rounded-[14px] transition-colors"
        style={{
          backgroundColor: pal.fondoComposer,
          border: `1px solid ${pal.lineaFuerte}`,
          boxShadow: pal.sombraComposer,
          backdropFilter: mundo === "atardecer" ? "blur(16px)" : undefined,
        }}
      >
        <textarea
          ref={textareaRef}
          data-testid="entrada-tarea"
          rows={conversacionActiva ? 2 : 2}
          value={borrador}
          onChange={(e) => setBorrador(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              enviarMensaje();
            }
          }}
          placeholder="Describe una tarea o pregunta lo que sea…"
          aria-label="Describe una tarea o pregunta lo que sea"
          className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[14.5px] leading-relaxed outline-none"
          style={{
            color: pal.tinta,
            caretColor: pal.acento,
          }}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => abrirPanel("artefacto")}
              aria-label="Adjuntar o inspeccionar artefacto"
              className="inline-flex size-7 items-center justify-center rounded-md transition-colors"
              style={{ color: pal.tintaSecundaria }}
            >
              <Plus className="size-4" strokeWidth={1.7} />
            </button>

            <button
              type="button"
              data-testid="selector-autonomia"
              onClick={rotarLeyVuelo}
              className="inline-flex items-center gap-2 rounded-md px-2 py-1 text-[12.5px] font-medium transition-colors"
              style={{ color: pal.tintaSecundaria }}
              title="Cambiar nivel de autonomía y Ley de Vuelo"
            >
              <span className="inline-flex items-end gap-[2.5px]" aria-hidden="true">
                {[1, 2, 3].map((nivel) => (
                  <span
                    key={nivel}
                    className="inline-block w-[2.5px] rounded-full"
                    style={{
                      height: `${7 + nivel * 2}px`,
                      backgroundColor: nivel <= infoLey.activas ? pal.ledActivo : pal.ledInactivo,
                    }}
                  />
                ))}
              </span>
              <span>{infoLey.etiqueta}</span>
            </button>
          </div>

          <div className="relative flex items-center gap-1.5">
            <button
              type="button"
              data-testid="selector-casa"
              onClick={() => setMenuModelosAbierto((v) => !v)}
              aria-expanded={menuModelosAbierto}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] font-medium transition-colors"
              style={{ color: pal.tintaSecundaria }}
            >
              <IconoCasa casa={modeloActual.casa} tamano={15} />
              <span className="max-w-[128px] truncate">{modeloActual.etiqueta}</span>
              <ChevronDown className="size-3.5 opacity-70" strokeWidth={1.7} />
            </button>

            {menuModelosAbierto && (
              <div
                role="listbox"
                aria-label="Seleccionar casa de IA"
                className="absolute right-0 bottom-10 z-40 w-56 rounded-xl py-1"
                style={{
                  backgroundColor: pal.fondoMenu,
                  border: `1px solid ${pal.lineaFuerte}`,
                  boxShadow: pal.sombraComposer,
                }}
              >
                {MODELOS_V3.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="option"
                    aria-selected={m.id === modeloId}
                    onClick={() => {
                      setModeloId(m.id);
                      setMenuModelosAbierto(false);
                    }}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-[13px] transition-colors"
                    style={{
                      backgroundColor: m.id === modeloId ? pal.fondoActivo : "transparent",
                      color: pal.tinta,
                    }}
                  >
                    <span className="flex items-center gap-2">
                      <IconoCasa casa={m.casa} tamano={15} />
                      <span>{m.etiqueta}</span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums" style={{ color: pal.tintaSuave }}>
                      {m.wilsonPct}%
                    </span>
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              data-testid="boton-voz"
              aria-pressed={vozActiva}
              aria-label={vozActiva ? "Detener entrada de voz 2FA" : "Activar entrada de voz local 2FA"}
              onClick={() => setVozActiva((v) => !v)}
              className="inline-flex size-7 items-center justify-center rounded-md transition-colors"
              style={{
                color: vozActiva ? pal.acentoTexto : pal.tintaSecundaria,
                backgroundColor: vozActiva ? pal.acentoSuave : "transparent",
              }}
            >
              {vozActiva ? <MicOff className="size-4" strokeWidth={1.7} /> : <Mic className="size-4" strokeWidth={1.7} />}
            </button>

            <button
              type="button"
              data-testid="boton-enviar"
              aria-label="Enviar tarea"
              onClick={() => enviarMensaje()}
              className="inline-flex size-7 items-center justify-center rounded-lg transition-opacity"
              style={{
                backgroundColor: borrador.trim() ? pal.acento : pal.fondoActivo,
                color: borrador.trim() ? pal.tintaSobreAcento : pal.tintaSecundaria,
              }}
            >
              <ArrowUp className="size-4" strokeWidth={2} />
            </button>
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
        className="flex h-dvh w-full overflow-hidden"
        style={{
          backgroundColor: pal.fondoApp,
          color: pal.tinta,
          fontFamily: '"Geist Variable", ui-sans-serif, system-ui, sans-serif',
        }}
      >
        {/* Rail lateral izquierdo silencioso (240px en escritorio) */}
        {!railColapsado && (
          <aside
            aria-label="Barra lateral de Esme"
            className="hidden h-full w-[240px] shrink-0 md:block"
            style={{
              backgroundColor: pal.fondoRail,
              borderRight: `1px solid ${pal.linea}`,
            }}
          >
            {contenidoRail}
          </aside>
        )}

        {/* Cajón móvil real sobre Vaul */}
        <Drawer.Root open={drawerMovilAbierto} onOpenChange={setDrawerMovilAbierto} direction="left">
          <Drawer.Portal>
            <Drawer.Overlay className="fixed inset-0 z-50 bg-black/55" />
            <Drawer.Content
              data-testid="drawer-movil"
              className="fixed inset-y-0 left-0 z-50 w-[268px] max-w-[85vw] outline-none"
              style={{
                backgroundColor: pal.fondoRail,
                borderRight: `1px solid ${pal.lineaFuerte}`,
              }}
            >
              <Drawer.Title className="sr-only">Navegación de Esme</Drawer.Title>
              <Drawer.Description className="sr-only">
                Sesiones recientes, proyectos y selector de mundo visual
              </Drawer.Description>
              {contenidoRail}
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>

        {/* Lienzo central protagonista con AtmosferaDither detrás */}
        <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          <AtmosferaDither
            mundo={mundo}
            trabajando={trabajando}
            atenuada={conversacionActiva}
            className="pointer-events-none absolute inset-0 h-full w-full"
          />

          {/* Velo de contraste adaptativo: garantiza WCAG AA+ sobre todo el ancho del titular incluso en 390x844 */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: conversacionActiva
                ? pal.fondoVeloActivo
                : mundo === "atardecer"
                  ? "radial-gradient(ellipse 92% 54% at 50% 47%, rgba(12, 9, 8, 0.74) 0%, rgba(12, 9, 8, 0.46) 56%, rgba(12, 9, 8, 0.16) 100%)"
                  : "transparent",
            }}
          />

          {/* Barra superior compacta: en móvil abre vaul; en escritorio solo aparece si rail está colapsado o hay conversación */}
          <header
            className="relative z-20 flex h-12 shrink-0 items-center justify-between gap-2 px-4"
            style={{
              borderBottom: conversacionActiva ? `1px solid ${pal.linea}` : "none",
              backgroundColor: conversacionActiva ? "transparent" : "transparent",
            }}
          >
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                data-testid="abrir-drawer-movil"
                aria-label="Abrir navegación"
                onClick={() => setDrawerMovilAbierto(true)}
                className="inline-flex size-8 items-center justify-center rounded-lg md:hidden"
                style={{
                  backgroundColor: !conversacionActiva ? pal.fondoPildoraPortada : "transparent",
                  color: pal.tinta,
                }}
              >
                <Menu className="size-4" strokeWidth={1.7} />
              </button>

              {railColapsado && (
                <button
                  type="button"
                  aria-label="Mostrar barra lateral"
                  onClick={() => setRailColapsado(false)}
                  className="hidden size-8 items-center justify-center rounded-lg md:inline-flex"
                  style={{
                    backgroundColor: !conversacionActiva ? pal.fondoPildoraPortada : "transparent",
                    color: pal.tinta,
                  }}
                >
                  <PanelLeftOpen className="size-4" strokeWidth={1.7} />
                </button>
              )}

              <span
                className="inline-flex items-center gap-1.5 text-[16px] font-semibold tracking-[-0.025em] md:hidden"
                style={{
                  fontFamily: '"Bricolage Grotesque Variable", "Geist Variable", sans-serif',
                  color: pal.tintaPortada,
                  textShadow: mundo === "atardecer" && !conversacionActiva ? "0 1px 10px rgba(0,0,0,0.65)" : undefined,
                }}
              >
                <span className="inline-flex shrink-0" style={{ color: pal.acento }}>
                  <IconoCasa casa="esme" tamano={18} />
                </span>
                esme
              </span>

              {conversacionActiva && (
                <h1 className="hidden truncate text-[14px] font-medium md:block" style={{ color: pal.tinta }}>
                  {SESIONES_INICIALES.find((s) => s.id === sesionActivaId)?.titulo ?? "Sesión activa"}
                </h1>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {conversacionActiva && (
                <button
                  type="button"
                  onClick={() => abrirPanel("navegador")}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12.5px] font-medium transition-colors"
                  style={{
                    backgroundColor: panelActivo === "navegador" ? pal.acentoSuave : pal.fondoHover,
                    color: panelActivo === "navegador" ? pal.acentoTexto : pal.tintaSecundaria,
                  }}
                >
                  <Globe className="size-3.5" strokeWidth={1.7} />
                  <span className="hidden sm:inline">Navegador IA</span>
                </button>
              )}

              <button
                type="button"
                data-testid="abrir-paleta"
                onClick={() => setPaletaAbierta(true)}
                aria-label="Abrir paleta de comandos"
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors ${!conversacionActiva ? "md:hidden" : ""}`}
                style={{
                  backgroundColor: !conversacionActiva ? pal.fondoPildoraPortada : pal.fondoHover,
                  color: pal.tinta,
                }}
              >
                <CommandIcon className="size-3.5" strokeWidth={1.7} />
                <span className="font-mono text-[11px] tabular-nums">K</span>
              </button>
            </div>
          </header>

          {/* Contenido central + Panel contextual deslizante */}
          <div className="relative z-10 flex min-h-0 flex-1 overflow-hidden">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              {!conversacionActiva ? (
                /* PORTADA: una sola idea fuerte centrada sobre el horizonte tramado */
                <section
                  aria-label="Portada de Esme"
                  className="mx-auto flex w-full max-w-[680px] flex-1 flex-col items-center justify-center px-5 pb-12"
                >
                  <div className="mb-5">
                    <OrbePresencia
                      estado={estadoOrbe}
                      mundo={mundo}
                      tamano={72}
                      className={mundo === "atardecer" ? "bg-transparent! drop-shadow-[0_2px_12px_rgba(0,0,0,0.48)]" : "bg-transparent!"}
                    />
                  </div>

                  <h1
                    className="mb-7 text-center font-semibold tracking-[-0.03em]"
                    style={{
                      fontFamily: '"Bricolage Grotesque Variable", "Geist Variable", sans-serif',
                      fontSize: "clamp(1.7rem, 2.7vw, 2.3rem)",
                      lineHeight: 1.12,
                      color: pal.tintaPortada,
                      textShadow: mundo === "atardecer" ? "0 2px 22px rgba(0, 0, 0, 0.72)" : undefined,
                      textWrap: "balance",
                    }}
                  >
                    ¿En qué trabajamos hoy?
                  </h1>

                  {barraComposer}

                  <div className="mt-3 flex w-full flex-wrap items-center gap-2 px-1">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12.5px] font-medium"
                      style={{
                        backgroundColor: pal.fondoPildoraPortada,
                        color: pal.tinta,
                      }}
                    >
                      <Terminal className="size-3.5 opacity-80" strokeWidth={1.65} />
                      <span>Local</span>
                    </span>

                    <button
                      type="button"
                      onClick={() => abrirPanel("navegador")}
                      className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12.5px] font-medium transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: pal.fondoPildoraPortada,
                        color: pal.tinta,
                      }}
                    >
                      <Folder className="size-3.5 opacity-80" strokeWidth={1.65} />
                      <span>{proyectoActivo}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPaletaAbierta(true)}
                      className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12.5px] font-medium transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: pal.fondoPildoraPortada,
                        color: pal.tintaSecundaria,
                      }}
                    >
                      <CommandIcon className="size-3 opacity-80" strokeWidth={1.65} />
                      <span className="font-mono text-[11.5px] tabular-nums">K</span>
                    </button>
                  </div>
                </section>
              ) : (
                /* CONVERSACIÓN ACTIVA: columna editorial 68ch sin burbujas chillonas */
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="min-h-0 flex-1 overflow-y-auto px-5 py-7 sm:px-8">
                    <div className="mx-auto max-w-[68ch] space-y-7">
                      {mensajes.map((m) => (
                        <article key={m.id} className="space-y-2.5">
                          {m.rol === "usuario" ? (
                            <div
                              className="rounded-xl px-4 py-3 text-[15px] leading-[1.6]"
                              style={{
                                backgroundColor: pal.fondoHover,
                                color: pal.tinta,
                              }}
                            >
                              {m.texto}
                            </div>
                          ) : (
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                                <IconoCasa casa={m.casa ?? "esme"} tamano={16} />
                                <span className="font-medium" style={{ color: pal.tinta }}>
                                  {m.modelo ?? "Esme"}
                                </span>
                                {m.veredicto && (
                                  <span
                                    className="inline-flex items-center gap-1 text-[12px]"
                                    style={{ color: pal.tintaSuave }}
                                  >
                                    <ShieldCheck className="size-3.5" strokeWidth={1.7} />
                                    <span>{m.veredicto}</span>
                                  </span>
                                )}
                              </div>

                              <p className="text-[15px] leading-[1.68]" style={{ color: pal.tinta }}>
                                {m.texto}
                              </p>

                              {m.enlacePanel && (
                                <button
                                  type="button"
                                  onClick={() => abrirPanel(m.enlacePanel!.panel)}
                                  className="inline-flex items-center gap-1.5 text-[13px] font-medium transition-opacity hover:opacity-85"
                                  style={{ color: pal.acentoTexto }}
                                >
                                  <span>{m.enlacePanel.etiqueta}</span>
                                  <ArrowRight className="size-3.5" strokeWidth={1.8} />
                                </button>
                              )}

                              {m.relevo && (
                                <div
                                  data-testid="bloque-relevo-multicasa"
                                  className="pt-3"
                                  style={{ borderTop: `1px solid ${pal.linea}` }}
                                >
                                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                                    <span style={{ color: pal.tintaSecundaria }}>
                                      Relevo multi-casa en 1 clic · {m.relevo.motivo}
                                    </span>
                                    {m.relevo.resueltoCon && (
                                      <span className="inline-flex items-center gap-1 font-medium" style={{ color: pal.acentoTexto }}>
                                        <Check className="size-3.5" strokeWidth={1.8} />
                                        <span>Continuado con {m.relevo.resueltoCon}</span>
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    {m.relevo.alternativas.map((alt) => (
                                      <button
                                        key={alt.modelo}
                                        type="button"
                                        data-testid={`relevo-${alt.casa}`}
                                        onClick={() => ejecutarRelevo(m.id, alt)}
                                        className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors"
                                        style={{
                                          backgroundColor: pal.fondoHover,
                                          border: `1px solid ${pal.lineaFuerte}`,
                                          color: pal.tinta,
                                        }}
                                      >
                                        <IconoCasa casa={alt.casa} tamano={15} />
                                        <span>{alt.etiqueta}</span>
                                        <span className="font-mono text-[11px] tabular-nums" style={{ color: pal.tintaSuave }}>
                                          {alt.wilsonPct}%
                                        </span>
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                  </div>

                  <div className="shrink-0 px-5 pt-2 pb-4 sm:px-8">
                    <div className="mx-auto max-w-[68ch]">{barraComposer}</div>
                  </div>
                </div>
              )}
            </div>

            {/* Panel contextual deslizante (solo aparece al abrir Navegador IA, Artefacto, Te necesita, Tienda, La Forja o Automatizaciones) */}
            <AnimatePresence>
              {panelActivo && (
                <motion.aside
                  key={panelActivo}
                  data-testid={`panel-${panelActivo}`}
                  initial={{ x: 24, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  exit={{ x: 24, opacity: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="flex h-full w-full max-w-[390px] shrink-0 flex-col overflow-hidden sm:w-[372px]"
                  style={{
                    backgroundColor: pal.fondoPanel,
                    borderLeft: `1px solid ${pal.linea}`,
                    boxShadow: pal.sombraPanel,
                  }}
                >
                  <div
                    className="flex h-12 shrink-0 items-center justify-between px-5"
                    style={{ borderBottom: `1px solid ${pal.linea}` }}
                  >
                    <h2 className="text-[14.5px] font-semibold tracking-[-0.015em]" style={{ color: pal.tinta }}>
                      {panelActivo === "navegador" && "Navegador IA · 4 peldaños"}
                      {panelActivo === "artefacto" && "Artefacto instalable"}
                      {panelActivo === "necesita" && "Te necesita"}
                      {panelActivo === "tienda" && "Tienda verificada"}
                      {panelActivo === "forja" && "La Forja viva"}
                      {panelActivo === "automatizaciones" && "Automatizaciones silenciosas"}
                    </h2>
                    <button
                      type="button"
                      aria-label="Cerrar panel contextual"
                      onClick={() => setPanelActivo(null)}
                      className="inline-flex size-7 items-center justify-center rounded-md"
                      style={{ color: pal.tintaSuave }}
                    >
                      <X className="size-4" strokeWidth={1.7} />
                    </button>
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                    {panelActivo === "navegador" && (
                      <div className="space-y-5">
                        <div className="space-y-2 pb-4" style={{ borderBottom: `1px solid ${pal.linea}` }}>
                          <div className="flex items-center justify-between text-[12.5px]">
                            <span style={{ color: pal.tintaSecundaria }}>Origen aislado</span>
                            <span className="font-mono text-[12px]" style={{ color: pal.tinta }}>
                              github.com/esme/nucleo
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[12.5px]">
                            <span style={{ color: pal.tintaSecundaria }}>Motor activo</span>
                            <span style={{ color: pal.tinta }}>WebMCP · Árbol @eN</span>
                          </div>
                          <div className="flex items-center justify-between text-[12.5px]">
                            <span style={{ color: pal.tintaSecundaria }}>Compresión de contexto</span>
                            <span className="font-mono text-[12px] tabular-nums" style={{ color: pal.acentoTexto }}>
                              94% ahorrado
                            </span>
                          </div>
                        </div>

                        <div>
                          <p className="mb-2.5 text-[12.5px] font-medium" style={{ color: pal.tintaSecundaria }}>
                            Referencias activas del documento
                          </p>
                          <div className="divide-y" style={{ borderColor: pal.linea }}>
                            {refsNav.map((item) => (
                              <button
                                key={item.ref}
                                type="button"
                                data-testid={`ref-${item.ref.slice(1)}`}
                                onClick={() => ejecutarRefNavegador(item)}
                                className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition-opacity hover:opacity-90"
                                style={{ borderColor: pal.linea }}
                              >
                                <span className="flex min-w-0 items-center gap-2.5">
                                  <span
                                    className="shrink-0 font-mono text-[12px] font-semibold tabular-nums"
                                    style={{ color: pal.acentoTexto }}
                                  >
                                    {item.ref}
                                  </span>
                                  <span className="truncate text-[13px]" style={{ color: pal.tinta }}>
                                    {item.etiqueta}
                                  </span>
                                </span>
                                {item.irreversible ? (
                                  <Lock className="size-3.5 shrink-0" style={{ color: pal.acentoTexto }} strokeWidth={1.7} />
                                ) : item.ejecutado ? (
                                  <Check className="size-3.5 shrink-0" style={{ color: "#34D399" }} strokeWidth={1.8} />
                                ) : (
                                  <span className="shrink-0 font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                                    {item.tipo}
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                        </div>

                        {avisoNav && (
                          <p className="text-[12.5px] leading-relaxed" style={{ color: pal.acentoTexto }}>
                            {avisoNav}
                          </p>
                        )}

                        <button
                          type="button"
                          onClick={() => setControlHumanoNav((v) => !v)}
                          className="flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors"
                          style={{
                            backgroundColor: controlHumanoNav ? pal.acento : pal.fondoHover,
                            color: controlHumanoNav ? pal.tintaSobreAcento : pal.tinta,
                            border: `1px solid ${pal.lineaFuerte}`,
                          }}
                        >
                          <Hand className="size-4" strokeWidth={1.7} />
                          <span>{controlHumanoNav ? "Control humano activo" : "Traspasar a control humano"}</span>
                        </button>
                      </div>
                    )}

                    {panelActivo === "artefacto" && (
                      <div className="space-y-4">
                        <div>
                          <h3 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                            Panel de salud multi-casa
                          </h3>
                          <p className="mt-1 text-[13px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                            Vista ejecutiva offline con sello criptográfico y permisos mínimos declarados.
                          </p>
                        </div>

                        <div className="space-y-1.5 py-3 font-mono text-[12px]" style={{ borderTop: `1px solid ${pal.linea}`, borderBottom: `1px solid ${pal.linea}`, color: pal.tintaSecundaria }}>
                          <div>sha256 · 8f4b21c90e1d7a32</div>
                          <div>permisos · solo-lectura-local · sin-red</div>
                          <div>veredicto · 0 fugas en canarios bwrap</div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setArtefactoInstalado((v) => !v)}
                          className="w-full rounded-lg px-3.5 py-2 text-[13px] font-medium transition-colors"
                          style={{
                            backgroundColor: artefactoInstalado ? pal.fondoHover : pal.acento,
                            color: artefactoInstalado ? pal.tinta : pal.tintaSobreAcento,
                          }}
                        >
                          {artefactoInstalado ? "Instalada en local · Revocar" : "Instalar como app local"}
                        </button>
                      </div>
                    )}

                    {panelActivo === "necesita" && (
                      <div className="divide-y" style={{ borderColor: pal.linea }}>
                        {decisiones.map((d) => (
                          <div key={d.id} className="space-y-2.5 py-4 first:pt-0" style={{ borderColor: pal.linea }}>
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="text-[13.5px] font-medium" style={{ color: pal.tinta }}>
                                {d.titulo}
                              </h3>
                              {d.irreversible && (
                                <span className="shrink-0 font-mono text-[11px]" style={{ color: pal.acentoTexto }}>
                                  2FA
                                </span>
                              )}
                            </div>
                            <p className="text-[13px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                              {d.motivo}
                            </p>
                            {d.estado === "pendiente" ? (
                              <div className="flex items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  data-testid={`permitir-${d.id}`}
                                  onClick={() => decidirPendiente(d.id, "permitida")}
                                  className="rounded-lg px-3 py-1.5 text-[12.5px] font-medium"
                                  style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
                                >
                                  Permitir
                                </button>
                                <button
                                  type="button"
                                  data-testid={`rechazar-${d.id}`}
                                  onClick={() => decidirPendiente(d.id, "rechazada")}
                                  className="rounded-lg px-3 py-1.5 text-[12.5px] font-medium"
                                  style={{
                                    backgroundColor: pal.fondoHover,
                                    color: pal.tintaSecundaria,
                                    border: `1px solid ${pal.lineaFuerte}`,
                                  }}
                                >
                                  Rechazar
                                </button>
                              </div>
                            ) : (
                              <p className="text-[12.5px] font-medium" style={{ color: pal.acentoTexto }}>
                                {d.estado === "permitida" ? "Aprobada por ti" : "Rechazada"}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {panelActivo === "tienda" && (
                      <div className="divide-y" style={{ borderColor: pal.linea }}>
                        {tienda.map((art) => (
                          <div key={art.id} className="space-y-2 py-4 first:pt-0" style={{ borderColor: pal.linea }}>
                            <div className="flex items-center justify-between gap-2">
                              <h3 className="text-[13.5px] font-medium" style={{ color: pal.tinta }}>
                                {art.nombre}
                              </h3>
                              <span className="font-mono text-[11.5px] tabular-nums" style={{ color: pal.acentoTexto }}>
                                {art.wilsonPct}% · {art.recibos}
                              </span>
                            </div>
                            <p className="text-[12.5px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                              {art.detalle}
                            </p>
                            <div className="flex items-center gap-2 pt-1">
                              {!art.probadoEnMemoria ? (
                                <button
                                  type="button"
                                  onClick={() => probarExtension(art.id)}
                                  className="rounded-lg px-3 py-1 text-[12.5px] font-medium"
                                  style={{
                                    backgroundColor: pal.fondoHover,
                                    border: `1px solid ${pal.lineaFuerte}`,
                                    color: pal.tinta,
                                  }}
                                >
                                  Probar en memoria
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => autorizarExtension(art.id)}
                                  className="rounded-lg px-3 py-1 text-[12.5px] font-medium"
                                  style={{
                                    backgroundColor: art.autorizado ? pal.fondoHover : pal.acento,
                                    color: art.autorizado ? pal.tintaSecundaria : pal.tintaSobreAcento,
                                  }}
                                >
                                  {art.autorizado ? "Autorizada · Revocar" : "Autorizar"}
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {panelActivo === "forja" && (
                      <div className="divide-y" style={{ borderColor: pal.linea }}>
                        {FORJA_INICIAL.map((cap) => (
                          <div key={cap.id} className="space-y-1.5 py-4 first:pt-0" style={{ borderColor: pal.linea }}>
                            <h3 className="text-[13.5px] font-medium" style={{ color: pal.tinta }}>
                              {cap.nombre}
                            </h3>
                            <p className="font-mono text-[11.5px]" style={{ color: pal.tintaSecundaria }}>
                              {cap.contratoWit}
                            </p>
                            <p className="font-mono text-[11px] tabular-nums" style={{ color: pal.tintaSuave }}>
                              pin {cap.pinCorto} · 0 autoridad ambiental
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {panelActivo === "automatizaciones" && (
                      <div className="divide-y" style={{ borderColor: pal.linea }}>
                        {rutinas.map((r) => (
                          <div key={r.id} className="space-y-2 py-4 first:pt-0" style={{ borderColor: pal.linea }}>
                            <div className="flex items-center justify-between gap-2">
                              <h3 className="text-[13.5px] font-medium" style={{ color: pal.tinta }}>
                                {r.nombre}
                              </h3>
                              <span className="font-mono text-[11px] tabular-nums" style={{ color: pal.tintaSuave }}>
                                {r.cron}
                              </span>
                            </div>
                            <p className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                              {r.resumen}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                setRutinas((prev) => prev.map((x) => (x.id === r.id ? { ...x, activa: !x.activa } : x)))
                              }
                              className="text-[12px] font-medium"
                              style={{ color: pal.acentoTexto }}
                            >
                              {r.activa ? "Activa en silencio · Pausar" : "Pausada · Reanudar"}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </motion.aside>
              )}
            </AnimatePresence>
          </div>
        </main>

        {/* Paleta de comandos real Ctrl+K sobre cmdk */}
        <Command.Dialog
          open={paletaAbierta}
          onOpenChange={setPaletaAbierta}
          label="Paleta de comandos de Esme"
          overlayClassName="fixed inset-0 z-[90] bg-black/55"
          contentClassName="fixed top-[14dvh] left-1/2 z-[91] w-[min(36rem,92vw)] -translate-x-1/2 overflow-hidden rounded-2xl outline-none"
        >
          <div
            style={{
              backgroundColor: pal.fondoMenu,
              border: `1px solid ${pal.lineaFuerte}`,
              boxShadow: pal.sombraComposer,
              color: pal.tinta,
            }}
          >
            <Dialog.Title className="sr-only">Paleta de comandos de Esme</Dialog.Title>
            <Dialog.Description className="sr-only">
              Busca una acción, cambia el mundo visual o abre un panel contextual
            </Dialog.Description>
            <Command.Input
              data-testid="paleta-cmdk-input"
              placeholder="Ir a un panel, cambiar mundo o lanzar /flota…"
              className="h-12 w-full bg-transparent px-4 text-[14.5px] outline-none"
              style={{ borderBottom: `1px solid ${pal.linea}`, color: pal.tinta }}
            />
            <Command.List className="max-h-72 overflow-y-auto p-2">
              <Command.Empty className="py-6 text-center text-[13px]" style={{ color: pal.tintaSuave }}>
                Sin coincidencias.
              </Command.Empty>

              <Command.Group heading="Mundos visuales" className="text-[11.5px]" style={{ color: pal.tintaSuave }}>
                {(
                  [
                    { id: "atardecer", nombre: "Cambiar a Mundo Atardecer" },
                    { id: "instrumento", nombre: "Cambiar a Mundo Instrumento" },
                    { id: "papel", nombre: "Cambiar a Mundo Papel y Tinta" },
                  ] as const
                ).map((m) => (
                  <Command.Item
                    key={m.id}
                    value={m.nombre}
                    onSelect={() => {
                      setMundo(m.id);
                      setPaletaAbierta(false);
                    }}
                    className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-[13.5px]"
                    style={{ color: pal.tinta }}
                  >
                    <span>{m.nombre}</span>
                  </Command.Item>
                ))}
              </Command.Group>

              <Command.Group heading="Acciones y paneles" className="mt-2 text-[11.5px]" style={{ color: pal.tintaSuave }}>
                <Command.Item
                  value="Abrir Navegador IA @e1"
                  onSelect={() => {
                    setPanelActivo("navegador");
                    setPaletaAbierta(false);
                  }}
                  className="cursor-pointer rounded-lg px-3 py-2 text-[13.5px]"
                  style={{ color: pal.tinta }}
                >
                  Abrir Navegador IA (@e1)
                </Command.Item>
                <Command.Item
                  value="Lanzar /flota multi-casa"
                  onSelect={() => {
                    setPaletaAbierta(false);
                    enviarMensaje("/flota auditar arquitectura multi-casa");
                  }}
                  className="cursor-pointer rounded-lg px-3 py-2 text-[13.5px]"
                  style={{ color: pal.tinta }}
                >
                  Lanzar /flota multi-casa
                </Command.Item>
                <Command.Item
                  value="Abrir bandeja Te necesita"
                  onSelect={() => {
                    setPanelActivo("necesita");
                    setPaletaAbierta(false);
                  }}
                  className="cursor-pointer rounded-lg px-3 py-2 text-[13.5px]"
                  style={{ color: pal.tinta }}
                >
                  Abrir bandeja Te necesita
                </Command.Item>
                <Command.Item
                  value="Nueva sesión limpia"
                  onSelect={() => {
                    nuevaSesion();
                    setPaletaAbierta(false);
                  }}
                  className="cursor-pointer rounded-lg px-3 py-2 text-[13.5px]"
                  style={{ color: pal.tinta }}
                >
                  Nueva sesión limpia
                </Command.Item>
              </Command.Group>
            </Command.List>
          </div>
        </Command.Dialog>
      </div>
    </MotionConfig>
  );
}

export default EsmeEstudioV3;
