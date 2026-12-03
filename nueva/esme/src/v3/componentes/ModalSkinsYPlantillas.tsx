// Ronda 35 (v3.35.0) — Selector de 5 Skins + 4 Plantillas de Trabajo con persistencia segura
// en localStorage (`esme.v3.skin-plantilla.v1`), contraste WCAG AA+ garantizado (0 secretos).
import { Briefcase, Check, Code2, Compass, Palette, Sparkles, X } from "lucide-react";
import type React from "react";
import { useEffect, useRef } from "react";
import { sonarDetent, sonarSelloVerificado } from "../acustica-tactil";
import type { MundoVisual } from "../AtmosferaDither";
import type {
  PlantillaTrabajoIdR35,
  PreferenciaSkinYPlantillaV3,
  SkinIdR35,
} from "../cliente/tipos-experiencia-r35";
import { obtenerPresetAdn, type AdnVisualPersonalizado } from "../motor-adn-visual";
import type { PaletaMundoEstudio } from "../paleta-estudio";
import type { SugerenciaPortada } from "./PortadaVivaChat";

export const CLAVE_SKIN_PLANTILLA_V3 = "esme.v3.skin-plantilla.v1";

export interface DefinicionSkinR35 {
  readonly id: SkinIdR35;
  readonly nombre: string;
  readonly descripcion: string;
  readonly mundoBase: MundoVisual;
  readonly presetAdnId: string;
  readonly muestraFondo: string;
  readonly muestraAcento: string;
  readonly acentoPersonalizado?: string;
}

export interface DefinicionPlantillaTrabajoR35 {
  readonly id: PlantillaTrabajoIdR35;
  readonly nombre: string;
  readonly etiquetaCorta: string;
  readonly subtituloPortada: string;
  readonly sugerencias: readonly SugerenciaPortada[];
}

export const SKINS_R35: readonly DefinicionSkinR35[] = Object.freeze([
  { id: "atardecer", nombre: "Atardecer", descripcion: "Editorial cálido ámbar sobre obsidiana", mundoBase: "atardecer", presetAdnId: "atardecer", muestraFondo: "#171310", muestraAcento: "#F07336" },
  { id: "obsidiana", nombre: "Obsidiana", descripcion: "Noche limpia y foco profundo", mundoBase: "nyx", presetAdnId: "nyx", muestraFondo: "#0E0F14", muestraAcento: "#60A5FA" },
  { id: "papel-editorial", nombre: "Papel Editorial", descripcion: "Lectura diurna clara tipo libro", mundoBase: "marfil", presetAdnId: "marfil", muestraFondo: "#FAF7F2", muestraAcento: "#C2410C" },
  { id: "violeta-t3", nombre: "Violeta T3", descripcion: "Cristalino rápido con acento violeta", mundoBase: "prisma", presetAdnId: "prisma", muestraFondo: "#13101C", muestraAcento: "#8B5CF6", acentoPersonalizado: "#8B5CF6" },
  { id: "ejecutivo-empresa", nombre: "Ejecutivo Empresa", descripcion: "Grafito esmeralda sobrio para equipos", mundoBase: "jade", presetAdnId: "jade", muestraFondo: "#101715", muestraAcento: "#10B981" },
]);

export const PLANTILLAS_TRABAJO_R35: readonly DefinicionPlantillaTrabajoR35[] = Object.freeze([
  {
    id: "universal",
    nombre: "Universal",
    etiquetaCorta: "Universal",
    subtituloPortada: "Varias mentes, memoria persistente y artefactos vivos en un solo lugar.",
    sugerencias: [
      { id: "u-1", icono: "auditar", etiquetaCorta: "Crear simulador interactivo", texto: "Crear una calculadora interactiva en vivo", prompt: "Crea una calculadora interactiva de presupuesto y ahorro anual con controles en vivo." },
      { id: "u-2", icono: "documento", etiquetaCorta: "Analizar documento", texto: "Resumir y auditar documentos", prompt: "Analiza los documentos del equipo y prepara un resumen ejecutivo de una página con tabla comparativa." },
      { id: "u-3", icono: "laboratorio", etiquetaCorta: "Diagrama de arquitectura", texto: "Generar diagrama SVG limpio", prompt: "Diseña un diagrama SVG limpio con el flujo de entrada, procesamiento y verificación." },
      { id: "u-4", icono: "investigar", etiquetaCorta: "Investigar con fuentes", texto: "Comparar alternativas con citas", prompt: "Investiga las mejores alternativas para nuestro objetivo con una tabla comparativa clara y plan reversible." },
    ],
  },
  {
    id: "empresa-operaciones",
    nombre: "Empresa y Operaciones",
    etiquetaCorta: "Empresa",
    subtituloPortada: "Decisiones ejecutivas, ROI verificable, documentos del equipo y cumplimiento.",
    sugerencias: [
      { id: "e-1", icono: "auditar", etiquetaCorta: "Calculadora ROI B2B", texto: "Simular retorno operativo", prompt: "Crea una calculadora interactiva de ROI empresarial por trimestre con ahorro de horas y costos." },
      { id: "e-2", icono: "documento", etiquetaCorta: "Resumen para dirección", texto: "Informe ejecutivo en tabla", prompt: "Redacta un resumen ejecutivo con riesgos, presupuesto y KPIs clave en tabla Markdown." },
      { id: "e-3", icono: "laboratorio", etiquetaCorta: "Minuta y compromisos", texto: "Extraer responsables y fechas", prompt: "Estructura esta minuta de comité en decisiones, responsables, fechas límite y bloqueos." },
      { id: "e-4", icono: "investigar", etiquetaCorta: "Auditoría de proveedores", texto: "Comparativa objetiva", prompt: "Compara proveedores clave por costo total, seguridad, SLA y riesgo de dependencia." },
    ],
  },
  {
    id: "ingenieria",
    nombre: "Ingeniería",
    etiquetaCorta: "Ingeniería",
    subtituloPortada: "Código verificable, diagramas de sistemas, parches aislados y pruebas reales.",
    sugerencias: [
      { id: "i-1", icono: "laboratorio", etiquetaCorta: "Python · JS · SQL", texto: "Ejecutar código en sandbox", prompt: "Verifica el cálculo con pruebas reales en caja aislada Python 3 y SQL antes de emitir el recibo.", abreLaboratorio: "python" },
      { id: "i-2", icono: "auditar", etiquetaCorta: "Diagrama SVG de sistema", texto: "Arquitectura de servicios", prompt: "Genera un diagrama SVG de arquitectura cliente-servidor con capa de seguridad y caché." },
      { id: "i-3", icono: "documento", etiquetaCorta: "Revisar Pull Request", texto: "Detectar bugs y seguridad", prompt: "Audita el diseño buscando condiciones de carrera, fugas de secretos y regresiones." },
      { id: "i-4", icono: "investigar", etiquetaCorta: "Benchmark técnico", texto: "Comparar latencia y costo", prompt: "Compara opciones de arquitectura con tabla de latencia, memoria, mantenimiento y costo." },
    ],
  },
  {
    id: "investigacion",
    nombre: "Investigación",
    etiquetaCorta: "Investigación",
    subtituloPortada: "Síntesis con fuentes primarias, tablas comparativas y validación cruzada.",
    sugerencias: [
      { id: "r-1", icono: "investigar", etiquetaCorta: "Síntesis con fuentes", texto: "Estado del arte trazable", prompt: "Investiga el estado del arte citando fuentes verificables y destacando consensos y debates abiertos." },
      { id: "r-2", icono: "documento", etiquetaCorta: "Matriz comparativa", texto: "Tabla GFM estructurada", prompt: "Construye una tabla comparativa con criterios medibles, fortalezas, límites y veredicto." },
      { id: "r-3", icono: "auditar", etiquetaCorta: "Contraprueba crítica", texto: "Desafiar hipótesis", prompt: "Pon a prueba nuestra hipótesis principal buscando contraargumentos y casos borde." },
      { id: "r-4", icono: "laboratorio", etiquetaCorta: "Visualización interactiva", texto: "Explorar datos en vivo", prompt: "Crea una vista interactiva HTML para explorar escenarios y sensibilidad de variables." },
    ],
  },
]);

const IDS_SKIN = new Set<string>(SKINS_R35.map((s) => s.id));
const IDS_PLANTILLA = new Set<string>(PLANTILLAS_TRABAJO_R35.map((p) => p.id));

export function resolverSkinR35(id: SkinIdR35): DefinicionSkinR35 {
  return SKINS_R35.find((s) => s.id === id) ?? SKINS_R35[0]!;
}

export function resolverPlantillaTrabajoR35(id: PlantillaTrabajoIdR35): DefinicionPlantillaTrabajoR35 {
  return PLANTILLAS_TRABAJO_R35.find((p) => p.id === id) ?? PLANTILLAS_TRABAJO_R35[0]!;
}

export function adnParaSkinR35(id: SkinIdR35): AdnVisualPersonalizado {
  const skin = resolverSkinR35(id);
  const base = obtenerPresetAdn(skin.presetAdnId);
  if (!skin.acentoPersonalizado) return base;
  return Object.freeze({ ...base, id: skin.id, nombre: skin.nombre, acento: skin.acentoPersonalizado });
}

export function cargarPreferenciaSkinYPlantilla(storage?: Storage | null): PreferenciaSkinYPlantillaV3 {
  const porDefecto: PreferenciaSkinYPlantillaV3 = { skinId: "atardecer", plantillaId: "universal" };
  try {
    const st = storage !== undefined ? storage : typeof window !== "undefined" ? window.localStorage : null;
    const raw = st?.getItem(CLAVE_SKIN_PLANTILLA_V3);
    if (!raw) return porDefecto;
    const obj = JSON.parse(raw) as Record<string, unknown>;
    const skinId = typeof obj.skinId === "string" && IDS_SKIN.has(obj.skinId) ? (obj.skinId as SkinIdR35) : "atardecer";
    const plantillaId =
      typeof obj.plantillaId === "string" && IDS_PLANTILLA.has(obj.plantillaId)
        ? (obj.plantillaId as PlantillaTrabajoIdR35)
        : "universal";
    return { skinId, plantillaId };
  } catch {
    return porDefecto;
  }
}

export function guardarPreferenciaSkinYPlantilla(
  pref: PreferenciaSkinYPlantillaV3,
  storage?: Storage | null,
): boolean {
  if (!IDS_SKIN.has(pref.skinId) || !IDS_PLANTILLA.has(pref.plantillaId)) return false;
  try {
    const st = storage !== undefined ? storage : typeof window !== "undefined" ? window.localStorage : null;
    if (!st) return false;
    st.setItem(CLAVE_SKIN_PLANTILLA_V3, JSON.stringify({ skinId: pref.skinId, plantillaId: pref.plantillaId }));
    return true;
  } catch {
    return false;
  }
}

export interface PropsModalSkinsYPlantillas {
  readonly abierto: boolean;
  readonly onCerrar: () => void;
  readonly pal: PaletaMundoEstudio;
  readonly skinActiva: SkinIdR35;
  readonly plantillaActiva: PlantillaTrabajoIdR35;
  readonly onElegirSkin: (id: SkinIdR35) => void;
  readonly onElegirPlantilla: (id: PlantillaTrabajoIdR35) => void;
}

export function ModalSkinsYPlantillas({
  abierto,
  onCerrar,
  pal,
  skinActiva,
  plantillaActiva,
  onElegirSkin,
  onElegirPlantilla,
}: PropsModalSkinsYPlantillas): React.JSX.Element | null {
  const onCerrarRef = useRef(onCerrar);
  useEffect(() => {
    onCerrarRef.current = onCerrar;
  });

  useEffect(() => {
    if (!abierto) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCerrarRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [abierto]);

  if (!abierto) return null;

  const iconoPlantilla = (id: PlantillaTrabajoIdR35) => {
    if (id === "empresa-operaciones") return <Briefcase className="size-4" />;
    if (id === "ingenieria") return <Code2 className="size-4" />;
    if (id === "investigacion") return <Compass className="size-4" />;
    return <Sparkles className="size-4" />;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Skins y Plantillas de Trabajo"
      data-testid="modal-skins-plantillas"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCerrar();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
    >
      <div
        className="esme-hoja-editorial max-h-[85vh] w-full max-w-[680px] divide-y overflow-y-auto rounded-2xl border"
        style={{ backgroundColor: pal.fondoMenu, borderColor: pal.lineaFuerte, color: pal.tinta, boxShadow: pal.sombraPanel }}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4" style={{ borderColor: pal.linea }}>
          <div className="flex items-center gap-2.5">
            <Palette className="size-4" style={{ color: pal.acentoTexto }} />
            <div>
              <h2 className="esme-editorial text-[19px] font-medium">Skins y Plantillas</h2>
              <p className="text-[12px]" style={{ color: pal.tintaSuave }}>
                Personaliza la apariencia visual y las sugerencias de inicio en 1 clic.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar selector de skins y plantillas"
            onClick={() => {
              sonarDetent();
              onCerrar();
            }}
            className="rounded-lg p-1.5 opacity-80 hover:opacity-100"
            style={{ color: pal.tintaSecundaria }}
          >
            <X className="size-4" />
          </button>
        </div>

        {/* 5 Skins visuales */}
        <div className="space-y-3 p-5" style={{ borderColor: pal.linea }}>
          <h3 className="text-[12px] font-semibold uppercase tracking-wide" style={{ color: pal.tintaSuave }}>
            5 Skins visuales (contraste WCAG AA+)
          </h3>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {SKINS_R35.map((s) => {
              const sel = s.id === skinActiva;
              return (
                <button
                  key={s.id}
                  type="button"
                  data-testid={`skin-opcion-${s.id}`}
                  aria-pressed={sel}
                  onClick={() => {
                    sonarSelloVerificado();
                    onElegirSkin(s.id);
                  }}
                  className="esme-control-tactil flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left"
                  style={{
                    borderColor: sel ? pal.acento : pal.linea,
                    backgroundColor: sel ? pal.acentoSuave : "transparent",
                  }}
                >
                  <span className="flex items-center gap-3">
                    <span
                      className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border"
                      style={{ backgroundColor: s.muestraFondo, borderColor: pal.lineaFuerte }}
                    >
                      <span className="size-3 rounded-full" style={{ backgroundColor: s.muestraAcento }} />
                    </span>
                    <span>
                      <span className="block text-[13px] font-semibold">{s.nombre}</span>
                      <span className="block text-[11px]" style={{ color: pal.tintaSuave }}>
                        {s.descripcion}
                      </span>
                    </span>
                  </span>
                  {sel && <Check className="size-4 shrink-0" style={{ color: pal.acentoTexto }} />}
                </button>
              );
            })}
          </div>
        </div>

        {/* 4 Plantillas de Trabajo */}
        <div className="space-y-3 p-5" style={{ borderColor: pal.linea }}>
          <h3 className="text-[12px] font-semibold uppercase tracking-wide" style={{ color: pal.tintaSuave }}>
            4 Plantillas de Trabajo (adaptan la portada)
          </h3>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {PLANTILLAS_TRABAJO_R35.map((p) => {
              const sel = p.id === plantillaActiva;
              return (
                <button
                  key={p.id}
                  type="button"
                  data-testid={`plantilla-opcion-${p.id}`}
                  aria-pressed={sel}
                  onClick={() => {
                    sonarSelloVerificado();
                    onElegirPlantilla(p.id);
                  }}
                  className="esme-control-tactil flex items-start justify-between gap-2.5 rounded-xl border px-3.5 py-3 text-left"
                  style={{
                    borderColor: sel ? pal.acento : pal.linea,
                    backgroundColor: sel ? pal.acentoSuave : "transparent",
                  }}
                >
                  <span className="flex items-start gap-2.5">
                    <span className="mt-0.5 shrink-0" style={{ color: pal.acentoTexto }}>
                      {iconoPlantilla(p.id)}
                    </span>
                    <span>
                      <span className="block text-[13px] font-semibold">{p.nombre}</span>
                      <span className="mt-0.5 block text-[11.5px] leading-snug" style={{ color: pal.tintaSuave }}>
                        {p.subtituloPortada}
                      </span>
                    </span>
                  </span>
                  {sel && <Check className="size-4 shrink-0" style={{ color: pal.acentoTexto }} />}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export default ModalSkinsYPlantillas;
