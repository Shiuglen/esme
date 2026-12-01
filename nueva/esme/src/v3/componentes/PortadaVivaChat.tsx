// Ronda 24 (v3.24.0) — Portada Familiar Irrepetible:
// - Escultura Cristalina «Copo de Nieve de Esme» hero (56 px) con 6 pétalos diamante prismáticos.
// - Saludo editorial en Newsreader Variable con acento prismático cristalino.
// - Orquesta Multi-IA INTERACTIVA (clic para activar/desactivar Claude, Gemini, DeepSeek, Qwen, ChatGPT, Grok).
// - 4 sugerencias con 4 iconos distintos de propósito real (incluye apertura directa al Laboratorio Python · JS · SQL).
import type React from "react";
import { IconoCasa, type CasaIA } from "../IconosCasa";
import type { PaletaMundoEstudio } from "../paleta-estudio";
import { EmblemaVivoEsme } from "./EmblemaVivoEsme";

export type IconoSugerenciaPortada = "auditar" | "documento" | "laboratorio" | "investigar";

export interface SugerenciaPortada {
  readonly id: string;
  readonly icono: IconoSugerenciaPortada;
  readonly etiquetaCorta: string;
  readonly texto: string;
  readonly prompt: string;
  readonly abreLaboratorio?: "python" | "javascript" | "sql";
}

export const SUGERENCIAS_PORTADA_DESTILADAS: readonly SugerenciaPortada[] = Object.freeze([
  {
    id: "sug-1",
    icono: "auditar",
    etiquetaCorta: "Auditar con varias IAs",
    texto: "Auditar una decisión crítica con varias IAs y juez independiente",
    prompt:
      "Revisa esta decisión técnica con varias IAs en paralelo, resuelve contradicciones con un juez independiente y entrega una lista accionable verificada.",
  },
  {
    id: "sug-2",
    icono: "documento",
    etiquetaCorta: "Analizar documento",
    texto: "Analizar documentos del equipo y cruzar cifras en cuarentena",
    prompt:
      "Analiza los documentos del equipo, detecta inconsistencias de cifras y prepara un resumen ejecutivo de una página con citas verificables.",
  },
  {
    id: "sug-3",
    icono: "laboratorio",
    etiquetaCorta: "Python · JS · SQL",
    texto: "Abrir Laboratorio Políglota aislado para ejecutar Python 3, JS WASM y SQL en vivo",
    prompt:
      "Audita este balance trimestral y verifica el cálculo con pruebas reales en caja aislada Python 3 y SQL antes de emitir el recibo.",
    abreLaboratorio: "python",
  },
  {
    id: "sug-4",
    icono: "investigar",
    etiquetaCorta: "Investigar en 3 saltos",
    texto: "Investigar un tema en varios saltos con citas trazables",
    prompt:
      "Investiga la arquitectura óptima para nuestro producto comparando alternativas con fuentes verificables y proponiendo un plan reversible.",
  },
]);

interface CasaOrquesta {
  readonly casa: Exclude<CasaIA, "esme">;
  readonly nombre: string;
  readonly acentoOscuro: string;
  readonly acentoClaro: string;
}

const ORQUESTA_PROVEEDORES: readonly CasaOrquesta[] = Object.freeze([
  { casa: "anthropic", nombre: "Claude", acentoOscuro: "#E88B68", acentoClaro: "#C2410C" },
  { casa: "google", nombre: "Gemini", acentoOscuro: "#7DD3FC", acentoClaro: "#0284C7" },
  { casa: "deepseek", nombre: "DeepSeek", acentoOscuro: "#60A5FA", acentoClaro: "#2563EB" },
  { casa: "qwen", nombre: "Qwen", acentoOscuro: "#C084FC", acentoClaro: "#7C3AED" },
  { casa: "openai", nombre: "ChatGPT", acentoOscuro: "#34D399", acentoClaro: "#059669" },
  { casa: "xai", nombre: "Grok", acentoOscuro: "#E2E8F0", acentoClaro: "#334155" },
]);

export interface PropsPortadaVivaChat {
  readonly paleta: PaletaMundoEstudio;
  readonly nombreAdn: string;
  readonly onElegirPrompt: (prompt: string) => void;
  readonly onAbrirEstudioAdn: () => void;
  readonly modoSuperacion?: boolean;
  readonly onToggleModoSuperacion?: () => void;
  readonly casasActivas?: readonly CasaIA[];
  readonly onToggleCasa?: (casa: CasaIA) => void;
}

export function PortadaVivaChat({
  paleta,
  modoSuperacion = false,
  casasActivas = ["anthropic", "google", "deepseek", "qwen"],
  onToggleCasa,
}: PropsPortadaVivaChat): React.JSX.Element {
  const activasSet = new Set(casasActivas);

  return (
    <div data-testid="portada-viva-chat" className="w-full space-y-5 text-center">
      {/* Escultura Cristalina Copo de Nieve de Esme (hero 56 px) */}
      <div className="flex flex-col items-center gap-2.5">
        <EmblemaVivoEsme
          tamano={56}
          hero
          pal={paleta}
          estado={modoSuperacion ? "trabajando" : "reposo"}
        />
      </div>

      <div className="space-y-2.5">
        <h1
          className="esme-editorial text-[38px] font-medium leading-[1.06] tracking-[-0.028em] sm:text-[50px]"
          style={{ color: paleta.tintaPortada }}
        >
          ¿En qué{" "}
          <span className="esme-texto-prisma">trabajamos</span>{" "}
          hoy?
        </h1>

        {modoSuperacion ? (
          <p
            data-testid="portada-aviso-superacion"
            className="mx-auto max-w-[60ch] text-balance text-[13.5px] leading-relaxed"
            style={{ color: paleta.tintaSecundaria }}
          >
            Memoria previa · {activasSet.size} IAs en paralelo · sandbox Python / JS / SQL · crítica por juez independiente
          </p>
        ) : (
          <p
            className="mx-auto max-w-[62ch] text-balance text-[13.5px] leading-relaxed"
            style={{ color: paleta.tintaSuave }}
          >
            Todas tus IAs en una sola estación, con memoria intacta y comprobación real antes de entregar.
          </p>
        )}
      </div>

      {/* Orquesta Multi-IA Interactiva: clic para activar/desactivar cada casa en el consejo */}
      <div
        data-testid="portada-franja-proveedores"
        role="group"
        aria-label="Orquesta de proveedores de IA"
        className="flex flex-wrap items-center justify-center gap-2 pt-0.5"
      >
        {ORQUESTA_PROVEEDORES.map((item) => {
          const encendida = activasSet.has(item.casa);
          const colorMarca = paleta.esClaro ? item.acentoClaro : item.acentoOscuro;
          const esJuez = modoSuperacion && item.casa === "google" && encendida;
          return (
            <button
              key={item.casa}
              type="button"
              data-testid={`insignia-proveedor-${item.casa}`}
              data-activo={encendida ? "true" : "false"}
              aria-pressed={encendida}
              onClick={() => onToggleCasa?.(item.casa)}
              title={
                encendida
                  ? `${item.nombre} activo en el consejo (clic para silenciar)`
                  : `Activar ${item.nombre} en tu consejo`
              }
              className="esme-chip-cristal inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium"
              style={{
                borderColor: encendida
                  ? `${colorMarca}66`
                  : paleta.linea,
                backgroundColor: encendida
                  ? paleta.esClaro
                    ? "rgba(255,255,255,0.92)"
                    : "rgba(13,21,46,0.82)"
                  : paleta.esClaro
                    ? "rgba(255,255,255,0.45)"
                    : "rgba(10,16,34,0.42)",
                color: encendida ? paleta.tinta : paleta.tintaSuave,
                opacity: encendida ? 1 : 0.62,
                boxShadow: encendida
                  ? paleta.esClaro
                    ? `0 2px 10px -4px ${colorMarca}55`
                    : `inset 0 1px 0 rgba(255,255,255,0.12), 0 4px 16px -6px ${colorMarca}66`
                  : "none",
              }}
            >
              <span style={{ color: encendida ? colorMarca : paleta.tintaSuave }}>
                <IconoCasa casa={item.casa} tamano={14} />
              </span>
              <span>{item.nombre}</span>
              {esJuez && (
                <span
                  className="rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide"
                  style={{ backgroundColor: `${colorMarca}22`, color: colorMarca }}
                >
                  Juez
                </span>
              )}
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full"
                style={{
                  backgroundColor: encendida ? colorMarca : "transparent",
                  border: encendida ? "none" : `1px solid ${paleta.tintaSuave}`,
                }}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
