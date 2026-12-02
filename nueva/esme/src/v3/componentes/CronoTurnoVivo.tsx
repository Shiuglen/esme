// Ronda 34 (v3.34.0) — Cronómetro en vivo de turno (tabular-nums).
// 0 intervalos en reposo, pausa automática en document.hidden y respeta prefers-reduced-motion.
import { Clock } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export function formatearDuracionTurno(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0.0 s";
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const totalSeg = Math.floor(ms / 1000);
  const min = Math.floor(totalSeg / 60);
  const seg = totalSeg % 60;
  return `${min}m ${seg}s`;
}

export interface PropsCronoTurnoVivo {
  readonly trabajando: boolean;
  readonly inicioMs: number | null;
  readonly pal: PaletaMundoEstudio;
  readonly etiqueta?: string;
}

export function CronoTurnoVivo({
  trabajando,
  inicioMs,
  pal,
  etiqueta = "Trabajando",
}: PropsCronoTurnoVivo): React.JSX.Element | null {
  const [transcurridoMs, setTranscurridoMs] = useState(0);

  useEffect(() => {
    if (!trabajando || inicioMs === null) {
      setTranscurridoMs(0);
      return;
    }

    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pasoMs = reducedMotion ? 1000 : 100;

    const medir = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      const ahora = typeof performance !== "undefined" ? performance.now() : Date.now();
      setTranscurridoMs(Math.max(0, ahora - inicioMs));
    };

    medir();
    const timer = window.setInterval(medir, pasoMs);
    const onVis = () => {
      if (!document.hidden) medir();
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [trabajando, inicioMs]);

  if (!trabajando || inicioMs === null) return null;

  return (
    <span
      data-testid="crono-turno-vivo"
      role="status"
      aria-live="polite"
      className="esme-tabular inline-flex items-center gap-1.5 font-mono text-[11.5px]"
      style={{ color: pal.tintaSecundaria }}
    >
      <Clock className="h-3 w-3 shrink-0" style={{ color: pal.acento }} />
      <span>{etiqueta}</span>
      <span className="font-semibold" style={{ color: pal.tinta }}>
        {formatearDuracionTurno(transcurridoMs)}
      </span>
    </span>
  );
}

export default CronoTurnoVivo;
