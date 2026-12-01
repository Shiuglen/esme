import type React from "react";
import type { PaletaMundoEstudio } from "../paleta-estudio";
import { EmblemaVivoEsme } from "./EmblemaVivoEsme";
import { InsigniaProveedorReal } from "./InsigniaProveedorReal";

export type CategoriaPortada = "todo" | "crear" | "codigo" | "analizar" | "investigar";

export const SUGERENCIAS_PORTADA_DESTILADAS: readonly {
  readonly id: string;
  readonly etiquetaCorta: string;
  readonly texto: string;
  readonly prompt: string;
}[] = Object.freeze([
  {
    id: "sug-1",
    etiquetaCorta: "Auditar con varias IAs",
    texto: "Auditar cambios con varias IAs y juez ajeno antes de guardar",
    prompt:
      "Audita los últimos cambios del módulo con varias IAs en paralelo, contrasta riesgos con una IA revisora independiente y entrega recibo verificable.",
  },
  {
    id: "sug-2",
    etiquetaCorta: "Analizar documento",
    texto: "Analizar una tabla o contrato extenso sin perder ningún dato",
    prompt:
      "Analiza los documentos del equipo, detecta inconsistencias de cifras y prepara un resumen ejecutivo de una página con citas verificables.",
  },
  {
    id: "sug-3",
    etiquetaCorta: "Probar en caja aislada",
    texto: "Verificar un cálculo financiero o módulo en caja aislada",
    prompt:
      "Audita este balance trimestral y verifica el cálculo (420 + 380 + 200) / 4 con pruebas reales en caja aislada antes de emitir el recibo.",
  },
  {
    id: "sug-4",
    etiquetaCorta: "Investigar a fondo",
    texto: "Investigar un tema en varios saltos con citas trazables",
    prompt:
      "Investiga la arquitectura óptima para nuestro producto comparando alternativas con fuentes verificables y proponiendo un plan reversible.",
  },
]);

export interface PropsPortadaVivaChat {
  readonly paleta: PaletaMundoEstudio;
  readonly nombreAdn: string;
  readonly onElegirPrompt: (prompt: string) => void;
  readonly onAbrirEstudioAdn: () => void;
  readonly modoSuperacion?: boolean;
  readonly onToggleModoSuperacion?: () => void;
}

/**
 * Portada Familiar Nivel Dios (Ronda 23):
 * - Familiar al instante (estilo Claude / Grok / Linear): emblema vivo, saludo editorial
 *   en Newsreader Variable y barra de proveedores reales con SVG auténticos.
 * - Cero tarjetas pesadas, cero ruido administrativo, 100 % protagonismo al compositor.
 */
export function PortadaVivaChat({
  paleta,
  modoSuperacion = false,
}: PropsPortadaVivaChat): React.JSX.Element {
  return (
    <div data-testid="portada-viva-chat" className="w-full space-y-4 text-center">
      <div className="flex justify-center">
        <EmblemaVivoEsme
          tamano={40}
          pal={paleta}
          estado={modoSuperacion ? "trabajando" : "reposo"}
        />
      </div>

      <div className="space-y-2">
        <h1
          className="esme-editorial text-[36px] font-medium leading-[1.08] tracking-[-0.025em] sm:text-[46px]"
          style={{ color: paleta.tintaPortada }}
        >
          ¿En qué trabajamos hoy?
        </h1>

        {modoSuperacion ? (
          <p
            data-testid="portada-aviso-superacion"
            className="mx-auto max-w-[54ch] text-[13.5px] leading-relaxed"
            style={{ color: paleta.tintaSecundaria }}
          >
            Memoria previa · varias IAs en paralelo · comprobación en caja aislada · crítica por otra IA
          </p>
        ) : (
          <p
            className="mx-auto max-w-[62ch] text-balance text-[13.5px] leading-relaxed"
            style={{ color: paleta.tintaSuave }}
          >
            Todas tus IAs bajo un mismo techo, con tu memoria intacta y comprobación antes de entregar.
          </p>
        )}
      </div>

      {/* Franja silenciosa con logos vectoriales auténticos de proveedores (@lobehub/icons-static-svg) */}
      <div
        data-testid="portada-franja-proveedores"
        className="flex flex-wrap items-center justify-center gap-2 pt-0.5"
      >
        <InsigniaProveedorReal casa="anthropic" pal={paleta} compacto estado={modoSuperacion ? "activo" : "listo"} />
        <InsigniaProveedorReal casa="google" pal={paleta} compacto estado={modoSuperacion ? "juez" : "listo"} rol={modoSuperacion ? "Juez" : undefined} />
        <InsigniaProveedorReal casa="deepseek" pal={paleta} compacto estado={modoSuperacion ? "activo" : "listo"} />
        <InsigniaProveedorReal casa="qwen" pal={paleta} compacto estado="listo" />
      </div>
    </div>
  );
}
