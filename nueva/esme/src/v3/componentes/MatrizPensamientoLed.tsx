import type React from "react";
import { useEffect, useState } from "react";

export type RitmoCognitivoLed =
  | "pensando"
  | "navegando"
  | "verificando"
  | "enjambrando"
  | "recordando"
  | "compilando"
  | "esperando"
  | "listo";

interface DefinicionRitmo {
  readonly etiqueta: string;
  readonly colorFallback: string;
  readonly patron: (x: number, y: number, f: number) => number;
}

const RITMOS: Readonly<Record<RitmoCognitivoLed, DefinicionRitmo>> = Object.freeze({
  pensando: {
    etiqueta: "Razonando",
    colorFallback: "#5B8CFF",
    patron: (x, y, f) => {
      const d = Math.hypot(x - 3, y - 3);
      return Math.max(0.08, Math.sin(d * 1.4 - f * 0.9) * 0.5 + 0.5);
    },
  },
  navegando: {
    etiqueta: "Navegando en segundo plano",
    colorFallback: "#38BDF8",
    patron: (x, y, f) => {
      const ang = Math.atan2(y - 3, x - 3);
      const diff = Math.abs(Math.sin(ang - f * 0.6));
      return x === 3 && y === 3 ? 1 : Math.max(0.08, 1 - diff * 1.35);
    },
  },
  verificando: {
    etiqueta: "Verificación cruzada",
    colorFallback: "#34D399",
    patron: (x, y, f) => {
      const dist = Math.abs(x - y) + Math.abs(x + y - 6) * 0.2;
      const onda = Math.sin(x * 0.8 + f * 0.9) * 0.35 + 0.65;
      return Math.max(0.08, dist < 2.2 ? onda : 0.14);
    },
  },
  enjambrando: {
    etiqueta: "Enjambre multi-casa",
    colorFallback: "#A78BFA",
    patron: (x, y, f) => {
      const d1 = Math.hypot(x - 1.5, y - 3);
      const d2 = Math.hypot(x - 4.5, y - 3);
      const v = Math.max(0, 1 - Math.min(d1, d2) * 0.45);
      return Math.max(0.1, v * (0.65 + 0.35 * Math.sin(f + x)));
    },
  },
  recordando: {
    etiqueta: "Consultando Mente Viva",
    colorFallback: "#2ED8A3",
    patron: (x, y, f) => {
      const anillo = Math.abs(Math.hypot(x - 3, y - 3) - (1.8 + Math.sin(f * 0.7) * 0.6));
      return Math.max(0.08, 1 - anillo * 0.9);
    },
  },
  compilando: {
    etiqueta: "Compilando artefacto",
    colorFallback: "#F59E0B",
    patron: (x, y, f) => {
      const col = (x + Math.floor(f)) % 7;
      return Math.max(0.08, col === y ? 0.95 : col === (y + 1) % 7 ? 0.45 : 0.1);
    },
  },
  esperando: {
    etiqueta: "Te necesita",
    colorFallback: "#FB7185",
    patron: (x, y, f) => {
      const borde = x === 0 || x === 6 || y === 0 || y === 6;
      const pulso = 0.55 + 0.45 * Math.sin(f * 0.8);
      return borde ? pulso : x === 3 && y === 3 ? 0.95 : 0.08;
    },
  },
  listo: {
    etiqueta: "Verificado",
    colorFallback: "#34D399",
    patron: (x, y) => {
      const d = Math.hypot(x - 3, y - 3);
      return d < 1.2 ? 0.95 : d < 2.3 ? 0.42 : 0.1;
    },
  },
});

export interface PropsMatrizPensamientoLed {
  readonly ritmo: RitmoCognitivoLed;
  readonly activo: boolean;
  readonly color?: string;
  readonly etiquetaPersonalizada?: string;
  readonly tamanoPx?: number;
  readonly mostrarEtiqueta?: boolean;
  readonly onCiclarRitmo?: () => void;
}

/**
 * Matriz LED 7×7 de presencia cognitiva con 8 ritmos distintos.
 * INVARIANTE DE REPOSO: cuando `activo === false`, no registra temporizadores ni consume CPU.
 */
export function MatrizPensamientoLed({
  ritmo,
  activo,
  color,
  etiquetaPersonalizada,
  tamanoPx = 22,
  mostrarEtiqueta = true,
  onCiclarRitmo,
}: PropsMatrizPensamientoLed): React.JSX.Element {
  const [fase, setFase] = useState(0);

  useEffect(() => {
    if (!activo) return;
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const id = window.setInterval(() => {
      setFase((f) => (f + 1) % 24);
    }, 180);
    return () => window.clearInterval(id);
  }, [activo]);

  const def = RITMOS[ritmo] ?? RITMOS.pensando;
  const tono = color || def.colorFallback;
  const puntos: React.JSX.Element[] = [];

  for (let y = 0; y < 7; y++) {
    for (let x = 0; x < 7; x++) {
      const intensidad = def.patron(x, y, activo ? fase : 1);
      puntos.push(
        <circle
          key={`${x}-${y}`}
          cx={x * 4 + 2}
          cy={y * 4 + 2}
          r={intensidad > 0.72 ? 1.45 : 1.05}
          fill={tono}
          opacity={Number(intensidad.toFixed(2))}
        />,
      );
    }
  }

  const contenido = (
    <>
      <svg
        width={tamanoPx}
        height={tamanoPx}
        viewBox="0 0 28 28"
        aria-hidden="true"
        className="shrink-0"
      >
        {puntos}
      </svg>
      {mostrarEtiqueta ? (
        <span className="text-[11.5px] font-medium tracking-[-0.01em]">
          {etiquetaPersonalizada ?? def.etiqueta}
        </span>
      ) : null}
    </>
  );

  if (onCiclarRitmo) {
    return (
      <button
        type="button"
        onClick={onCiclarRitmo}
        data-testid="matriz-pensamiento-led"
        data-ritmo={ritmo}
        className="inline-flex items-center gap-2 rounded-full border px-2.5 py-1 transition-opacity hover:opacity-90"
        style={{
          borderColor: "var(--esme-borde)",
          backgroundColor: "var(--esme-superficie-velo)",
          color: "var(--esme-tinta)",
        }}
        title="Cambiar ritmo de presencia cognitiva"
      >
        {contenido}
      </button>
    );
  }

  return (
    <span
      data-testid="matriz-pensamiento-led"
      data-ritmo={ritmo}
      className="inline-flex items-center gap-2 rounded-full border px-2.5 py-1"
      style={{
        borderColor: "var(--esme-borde)",
        backgroundColor: "var(--esme-superficie-velo)",
        color: "var(--esme-tinta)",
      }}
    >
      {contenido}
    </span>
  );
}
