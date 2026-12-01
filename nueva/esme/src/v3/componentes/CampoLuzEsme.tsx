// Ronda 25 (v3.25.0) — Atmósfera Arquitectónica de Lujo Silencioso (Obsidiana Mineral × Galería Marfil).
// Adiós manchas multicolor de discoteca y retículas ruidosas: una sola luz cenital de estudio
// ultra-limpia, profundidad real y micro-grano mineral imperceptible. 0 rAF en reposo, 0 warnings Headless.
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MundoVisual } from "../AtmosferaDither";

export interface PropsCampoLuzEsme {
  readonly mundo: MundoVisual;
  readonly acentoHex?: string;
  readonly intensidad?: number;
  readonly animado?: boolean;
  readonly className?: string;
}

function esMundoClaro(mundo: MundoVisual): boolean {
  return mundo === "marfil" || mundo === "papel";
}

function crearPosterArquitectonico(mundo: MundoVisual): string {
  if (esMundoClaro(mundo)) {
    return [
      "radial-gradient(62% 48% at 50% -4%, rgba(255,255,255,0.95) 0%, rgba(246,246,242,0) 70%)",
      "radial-gradient(45% 40% at 80% 105%, rgba(226,232,240,0.42) 0%, transparent 72%)",
      "linear-gradient(180deg, #F8F8F5 0%, #F4F4F0 100%)",
    ].join(", ");
  }
  if (mundo === "jade") {
    return [
      "radial-gradient(58% 42% at 50% -6%, rgba(46,216,163,0.08) 0%, transparent 68%)",
      "linear-gradient(180deg, #061615 0%, #051211 100%)",
    ].join(", ");
  }
  if (mundo === "atardecer") {
    return [
      "radial-gradient(58% 42% at 50% -6%, rgba(245,158,11,0.08) 0%, transparent 68%)",
      "linear-gradient(180deg, #14100E 0%, #100D0B 100%)",
    ].join(", ");
  }
  // Obsidiana pura (nyx / prisma / instrumento): una única luz cenital fría-platino ultra-refinada
  return [
    "radial-gradient(60% 42% at 50% -6%, rgba(147,197,253,0.085) 0%, rgba(147,197,253,0.025) 38%, transparent 72%)",
    "radial-gradient(48% 36% at 50% 108%, rgba(255,255,255,0.025) 0%, transparent 68%)",
    "linear-gradient(180deg, #0A0A0D 0%, #09090B 52%, #08080A 100%)",
  ].join(", ");
}

export function CampoLuzEsme({
  mundo,
  className = "",
}: PropsCampoLuzEsme): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [motorActivo, setMotorActivo] = useState<"poster" | "canvas2d">("poster");
  const esClaro = esMundoClaro(mundo);
  const posterCss = useMemo(() => crearPosterArquitectonico(mundo), [mundo]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === "undefined") return;
    if ((window.innerWidth || 1280) < 768) {
      setMotorActivo("poster");
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const ancho = Math.max(320, Math.round((rect.width || window.innerWidth || 1280) * dpr * 0.5));
    const alto = Math.max(240, Math.round((rect.height || window.innerHeight || 800) * dpr * 0.5));
    canvas.width = ancho;
    canvas.height = alto;

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      ctx = null;
    }
    if (!ctx) {
      setMotorActivo("poster");
      return;
    }

    // Dibuja un solo fotograma arquitectónico en reposo (0 rAF): luz cenital pura sin manchas multicolor
    ctx.clearRect(0, 0, ancho, alto);
    const grad = ctx.createRadialGradient(
      ancho * 0.5,
      alto * 0.04,
      0,
      ancho * 0.5,
      alto * 0.04,
      Math.max(ancho, alto) * 0.62,
    );
    if (esClaro) {
      grad.addColorStop(0, "rgba(255, 255, 255, 0.72)");
      grad.addColorStop(0.5, "rgba(248, 250, 252, 0.16)");
      grad.addColorStop(1, "rgba(246, 246, 242, 0)");
    } else {
      grad.addColorStop(0, "rgba(186, 214, 255, 0.075)");
      grad.addColorStop(0.42, "rgba(148, 163, 184, 0.022)");
      grad.addColorStop(1, "rgba(9, 9, 11, 0)");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, ancho, alto);
    setMotorActivo("canvas2d");
  }, [esClaro, mundo]);

  return (
    <div
      data-testid="campo-luz-esme"
      data-mundo={mundo}
      data-motor-optico={motorActivo}
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-0 overflow-hidden ${className}`}
      style={{ backgroundImage: posterCss }}
    >
      <canvas
        ref={canvasRef}
        className="esme-atmosfera-canvas h-full w-full"
        style={{ opacity: motorActivo === "poster" ? 0 : 1 }}
      />
    </div>
  );
}
