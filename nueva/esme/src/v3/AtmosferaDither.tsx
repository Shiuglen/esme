// Ronda 32 (v3.32.0) — Fachada delgada acíclica de `AtmosferaDither` (1 084 L -> < 80 L, 100 % retrocompatible).

import type React from "react";
import { useEffect, useRef } from "react";
import { montarCicloAtmosferaCanvas } from "./atmosfera/motor-render-canvas";
import {
  calcularDimensionesTrama,
  MUNDOS_VISUALES,
  normalizarMundo,
  PALETAS_MUNDOS,
  type MundoVisual,
  type PaletaMundoVisual,
} from "./atmosfera/paletas-y-shaders";

export { calcularDimensionesTrama, MUNDOS_VISUALES, PALETAS_MUNDOS };
export type { MundoVisual, PaletaMundoVisual };

export interface PropsAtmosferaDither {
  readonly mundo: MundoVisual;
  readonly trabajando: boolean;
  readonly atenuada?: boolean;
  readonly preferirWebGL?: boolean;
  readonly className?: string;
}

/**
 * Fondo atmosférico procedural de los Mundos Mutables (0 red externa, 0 imágenes externas).
 * Soporta WebGL2 opcional con fallback automático transparente a Canvas2D Bayer 8×8.
 * INVARIANTE DE REPOSO: cuando `trabajando === false`, `prefers-reduced-motion` o `document.hidden === true`,
 * jamás mantiene un bucle `requestAnimationFrame` (0 % CPU en reposo y segundo plano).
 */
export function AtmosferaDither({
  mundo,
  trabajando,
  atenuada = false,
  preferirWebGL = false,
  className,
}: PropsAtmosferaDither): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mundoSeguro = normalizarMundo(mundo);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    return montarCicloAtmosferaCanvas(canvas, { mundoSeguro, trabajando, preferirWebGL });
  }, [mundoSeguro, trabajando, preferirWebGL]);

  const opacidad = atenuada
    ? mundoSeguro === "nyx" || mundoSeguro === "jade"
      ? 0.62
      : mundoSeguro === "atardecer"
        ? 0.28
        : 0.55
    : 1;
  const clasePixel =
    mundoSeguro === "atardecer" || mundoSeguro === "nyx" || mundoSeguro === "jade"
      ? "esme-atmosfera-pixelada"
      : "";
  const claseFinal = ["esme-atmosfera-canvas", clasePixel, className ?? ""].filter(Boolean).join(" ");

  return (
    <canvas
      key={mundoSeguro}
      ref={canvasRef}
      aria-hidden="true"
      data-testid="atmosfera-dither"
      data-mundo={mundoSeguro}
      data-trabajando={trabajando ? "true" : "false"}
      data-atenuada={atenuada ? "true" : "false"}
      className={claseFinal}
      style={{ opacity: opacidad }}
    />
  );
}
