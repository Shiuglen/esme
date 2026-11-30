import type React from "react";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export type CategoriaPortada = "todo" | "crear" | "codigo" | "analizar" | "investigar";

export const SUGERENCIAS_PORTADA_DESTILADAS: readonly {
  readonly id: string;
  readonly texto: string;
  readonly prompt: string;
}[] = Object.freeze([
  {
    id: "sug-1",
    texto: "Auditar cambios con varias IAs y juez ajeno antes de guardar",
    prompt:
      "Audita los últimos cambios del módulo con varias IAs en paralelo, contrasta riesgos con una IA revisora independiente y entrega recibo verificable.",
  },
  {
    id: "sug-2",
    texto: "Analizar una tabla o contrato extenso sin perder ningún dato",
    prompt:
      "Analiza los documentos del equipo, detecta inconsistencias de cifras y prepara un resumen ejecutivo de una página con citas verificables.",
  },
  {
    id: "sug-3",
    texto: "Proponer un rediseño más limpio y comprobar el contraste real",
    prompt:
      "Propón un rediseño visual limpio para mi página principal con contraste legible verificado y compara Antes y Después.",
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
 * Portada destilada: un único titular escultórico, cero tarjetas de bienvenida,
 * cero píldoras decorativas y espacio negativo sereno.
 */
export function PortadaVivaChat({
  paleta,
  modoSuperacion = false,
}: PropsPortadaVivaChat): React.JSX.Element {
  return (
    <div data-testid="portada-viva-chat" className="w-full space-y-2.5 text-center">
      <h1
        className="esme-titular text-[34px] font-semibold leading-[1.12] tracking-[-0.03em] sm:text-[42px]"
        style={{ color: paleta.tintaPortada }}
      >
        ¿En qué trabajamos hoy?
      </h1>
      {modoSuperacion && (
        <p
          data-testid="portada-aviso-superacion"
          className="text-[13px]"
          style={{ color: paleta.tintaSuave }}
        >
          Memoria previa · varias IAs en paralelo · crítica ajena · síntesis verificada
        </p>
      )}
    </div>
  );
}
