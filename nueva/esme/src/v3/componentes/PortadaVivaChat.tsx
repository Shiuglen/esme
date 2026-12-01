// Ronda 25 (v3.25.0) — Portada de Lujo Silencioso (Anthropic × Linear × Apple):
// - Copo de Nieve arquitectónico puro (44 px, sin cajita ni resplandor neón).
// - Titular editorial Newsreader Variable puro y sereno (0 gradientes arcoíris).
// - Sin árbol de Navidad de 6 chips de colores encima del compositor (la Orquesta Multi-IA vive limpia dentro del compositor).
import type React from "react";
import type { CasaIA } from "../IconosCasa";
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
      "Revisa esta decisión técnica con varias IAs en paralelo, resuelve contradicciones con un juez independiente y entrega un plan verificable.",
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
    etiquetaCorta: "Investigar con fuentes",
    texto: "Investigar un tema con búsqueda verificada, cálculo real y citas trazables",
    prompt:
      "Investiga la arquitectura óptima para nuestro producto comparando alternativas con fuentes primarias citables y proponiendo un plan reversible.",
  },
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
}: PropsPortadaVivaChat): React.JSX.Element {
  return (
    <div data-testid="portada-viva-chat" className="w-full space-y-4 text-center">
      {/* Copo de Nieve puro de Esme — sin cajita ni resplandor neón */}
      <div className="flex justify-center">
        <EmblemaVivoEsme
          tamano={44}
          hero
          pal={paleta}
          estado={modoSuperacion ? "trabajando" : "reposo"}
        />
      </div>

      <div className="space-y-2">
        <h1
          className="esme-editorial text-[36px] font-medium leading-[1.08] tracking-[-0.03em] sm:text-[46px]"
          style={{ color: paleta.tintaPortada }}
        >
          ¿En qué trabajamos hoy?
        </h1>

        {modoSuperacion ? (
          <p
            data-testid="portada-aviso-superacion"
            className="mx-auto max-w-[56ch] text-balance text-[13.5px] leading-relaxed"
            style={{ color: paleta.tintaSecundaria }}
          >
            Memoria activa · {casasActivas.length} IAs en consejo · ejecución real Python / JS / SQL · crítica independiente
          </p>
        ) : (
          <p
            className="mx-auto max-w-[54ch] text-balance text-[13.5px] leading-relaxed"
            style={{ color: paleta.tintaSuave }}
          >
            Varias mentes, una memoria intacta y evidencia verificada antes de responder.
          </p>
        )}
      </div>
    </div>
  );
}
