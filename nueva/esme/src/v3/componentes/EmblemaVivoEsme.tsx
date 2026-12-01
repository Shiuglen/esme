// Ronda 24 (v3.24.0) — Escultura Cristalina «Copo de Nieve de Esme» (identidad oficial recuperada y elevada).
// Retoma la roseta / copo de nieve de 6 pétalos diamante que caracteriza a Esme y la eleva a pieza óptica:
// 6 láminas diamante prismáticas + 6 aristas fractales de cristal + núcleo hexagonal luminoso + halo refractado.
// Nítido desde 16 px (rail / barra móvil) hasta 72 px (escultura hero de portada), 0 animaciones `infinite` en reposo.
import type React from "react";
import { useId } from "react";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export type EstadoEmblemaEsme = "reposo" | "pensando" | "trabajando" | "veredicto";

export interface PropsEmblemaVivoEsme {
  readonly tamano?: number;
  readonly mostrarPalabra?: boolean;
  readonly estado?: EstadoEmblemaEsme;
  readonly pal?: PaletaMundoEstudio;
  readonly hero?: boolean;
  readonly className?: string;
}

const PETALOS_COPO = [
  "32,4.5 39.2,17.2 32,23.2 24.8,17.2",
  "55.8,18.2 48.6,31.0 39.6,27.5 41.8,17.6",
  "55.8,45.8 41.8,46.4 39.6,36.5 48.6,33.0",
  "32,59.5 24.8,46.8 32,40.8 39.2,46.8",
  "8.2,45.8 15.4,33.0 24.4,36.5 22.2,46.4",
  "8.2,18.2 22.2,17.6 24.4,27.5 15.4,31.0",
] as const;

const RAMAS_CRISTAL = [
  { x1: 32, y1: 10.5, x2: 32, y2: 26.5, bx1: 28.6, by1: 14.5, bx2: 35.4, by2: 14.5 },
  { x1: 50.6, y1: 21.2, x2: 36.8, y2: 29.2, bx1: 45.4, by1: 20.3, bx2: 48.8, by2: 26.2 },
  { x1: 50.6, y1: 42.8, x2: 36.8, y2: 34.8, bx1: 48.8, by1: 37.8, bx2: 45.4, by2: 43.7 },
  { x1: 32, y1: 53.5, x2: 32, y2: 37.5, bx1: 35.4, by1: 49.5, bx2: 28.6, by2: 49.5 },
  { x1: 13.4, y1: 42.8, x2: 27.2, y2: 34.8, bx1: 18.6, by1: 43.7, bx2: 15.2, by2: 37.8 },
  { x1: 13.4, y1: 21.2, x2: 27.2, y2: 29.2, bx1: 15.2, by1: 26.2, bx2: 18.6, by2: 20.3 },
] as const;

export function EmblemaVivoEsme({
  tamano = 32,
  mostrarPalabra = false,
  estado = "reposo",
  pal,
  hero = false,
  className = "",
}: PropsEmblemaVivoEsme): React.JSX.Element {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const gradCristalId = `esme-copo-iris-${uid}`;
  const gradRellenoId = `esme-copo-fill-${uid}`;
  const glowId = `esme-copo-glow-${uid}`;

  const esClaro = pal?.esClaro ?? false;
  const esHero = hero || tamano >= 44;

  // Paleta prismática cristalina según estado y mundo (Nyx hielo-zafiro-aurora / Marfil zafiro-cobalto)
  const paradas =
    estado === "veredicto"
      ? esClaro
        ? ["#0D9488", "#0284C7", "#4F46E5"]
        : ["#57FFB8", "#38BDF8", "#818CF8"]
      : estado === "trabajando" || estado === "pensando"
        ? esClaro
          ? ["#2563EB", "#7C3AED", "#0EA5E9"]
          : ["#60A5FA", "#C084FC", "#34D399"]
        : esClaro
          ? ["#1D4ED8", "#4F46E5", "#0284C7"]
          : ["#7DD3FC", "#818CF8", "#57FFB8"];

  const colorBordeCaja = esClaro
    ? "rgba(29, 78, 216, 0.22)"
    : estado === "veredicto"
      ? "rgba(87, 255, 184, 0.34)"
      : "rgba(125, 211, 252, 0.28)";

  const fondoCaja = esClaro
    ? "radial-gradient(120% 120% at 25% 15%, rgba(255,255,255,0.96), rgba(226,236,255,0.88))"
    : "radial-gradient(125% 125% at 25% 15%, rgba(30,45,86,0.92), rgba(7,12,28,0.96))";

  const sombraCaja = esHero
    ? esClaro
      ? `inset 0 1px 0 rgba(255,255,255,0.95), 0 18px 42px -12px rgba(29,78,216,0.28), 0 0 0 1px ${colorBordeCaja}`
      : `inset 0 1px 0 rgba(255,255,255,0.24), 0 22px 54px -10px rgba(91,140,255,0.44), 0 0 36px -6px rgba(125,211,252,0.32), 0 0 0 1px ${colorBordeCaja}`
    : esClaro
      ? `inset 0 1px 0 rgba(255,255,255,0.9), 0 4px 12px rgba(29,78,216,0.14), 0 0 0 1px ${colorBordeCaja}`
      : `inset 0 1px 0 rgba(255,255,255,0.16), 0 6px 16px rgba(2,6,18,0.55), 0 0 0 1px ${colorBordeCaja}`;

  const svgLado = Math.round(tamano * (esHero ? 0.8 : 0.78));
  const trazo = esHero ? 1.8 : tamano <= 24 ? 2.4 : 2.1;

  const joya = (
    <span
      data-testid="emblema-vivo-esme"
      data-variante={mostrarPalabra ? "copo-palabra-v24" : "copo-cristal-v24"}
      data-estado={estado}
      className={`relative inline-flex shrink-0 items-center justify-center ${esHero ? "rounded-[20px]" : "rounded-xl"} ${className}`}
      style={{
        width: tamano,
        height: tamano,
        background: fondoCaja,
        boxShadow: sombraCaja,
      }}
    >
      {/* Aura refractada sutil detrás del cristal en modo hero */}
      {esHero && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-3 -z-10 rounded-full"
          style={{
            background: esClaro
              ? "radial-gradient(circle, rgba(59,130,246,0.18) 0%, rgba(124,58,237,0.08) 45%, transparent 72%)"
              : "radial-gradient(circle, rgba(125,211,252,0.26) 0%, rgba(129,140,248,0.16) 44%, transparent 72%)",
          }}
        />
      )}

      <svg
        width={svgLado}
        height={svgLado}
        viewBox="0 0 64 64"
        fill="none"
        role="img"
        aria-label="Copo de nieve de Esme"
        style={{ display: "block", flex: "0 0 auto" }}
      >
        <title>Copo de nieve de Esme</title>
        <defs>
          <linearGradient id={gradCristalId} x1="6%" y1="6%" x2="94%" y2="94%">
            <stop offset="0%" stopColor={paradas[0]} />
            <stop offset="52%" stopColor={paradas[1]} />
            <stop offset="100%" stopColor={paradas[2]} />
          </linearGradient>
          <linearGradient id={gradRellenoId} x1="15%" y1="5%" x2="85%" y2="95%">
            <stop offset="0%" stopColor={paradas[0]} stopOpacity={esClaro ? 0.26 : 0.34} />
            <stop offset="55%" stopColor={paradas[1]} stopOpacity={esClaro ? 0.14 : 0.2} />
            <stop offset="100%" stopColor={paradas[2]} stopOpacity={esClaro ? 0.24 : 0.3} />
          </linearGradient>
          {esHero && (
            <filter id={glowId} x="-25%" y="-25%" width="150%" height="150%">
              <feGaussianBlur stdDeviation="1.4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          )}
        </defs>

        {/* Anillo cristalino ultra-sutil en modo hero */}
        {esHero && (
          <circle
            cx="32"
            cy="32"
            r="26.5"
            stroke={`url(#${gradCristalId})`}
            strokeOpacity={esClaro ? 0.18 : 0.22}
            strokeWidth={0.9}
            strokeDasharray="2.5 4.5"
          />
        )}

        {/* 6 pétalos diamante del copo de nieve de Esme */}
        <g filter={esHero ? `url(#${glowId})` : undefined}>
          {PETALOS_COPO.map((pts, idx) => (
            <polygon
              key={idx}
              points={pts}
              fill={`url(#${gradRellenoId})`}
              stroke={`url(#${gradCristalId})`}
              strokeWidth={trazo}
              strokeLinejoin="round"
            />
          ))}

          {/* Nervios fractales internos de cristal de nieve (visibles en tamaños >= 28 px) */}
          {tamano >= 28 &&
            RAMAS_CRISTAL.map((r, idx) => (
              <g key={`rama-${idx}`} stroke={`url(#${gradCristalId})`} strokeLinecap="round">
                <line x1={r.x1} y1={r.y1} x2={r.x2} y2={r.y2} strokeWidth={1.15} strokeOpacity={0.78} />
                <path
                  d={`M ${r.bx1} ${r.by1} L ${(r.x1 + r.x2) / 2} ${(r.y1 + r.y2) / 2} L ${r.bx2} ${r.by2}`}
                  strokeWidth={1.0}
                  strokeOpacity={0.62}
                />
              </g>
            ))}

          {/* Núcleo hexagonal prismático + destello central */}
          <polygon
            points="32,26.8 36.5,29.4 36.5,34.6 32,37.2 27.5,34.6 27.5,29.4"
            fill={esClaro ? "#FFFFFF" : "#0B142C"}
            stroke={`url(#${gradCristalId})`}
            strokeWidth={trazo * 0.85}
            strokeLinejoin="round"
          />
          <circle
            cx="32"
            cy="32"
            r={esHero ? 2.4 : 2.1}
            fill={esClaro ? paradas[0] : "#F8FAFC"}
          />
        </g>
      </svg>
    </span>
  );

  if (!mostrarPalabra) return joya;

  return (
    <span className="inline-flex items-center gap-2.5">
      {joya}
      <span
        className="font-semibold tracking-[-0.03em]"
        style={{
          fontFamily: '"Bricolage Grotesque Variable", "Geist Variable", sans-serif',
          fontSize: Math.max(17, Math.round(tamano * 0.68)),
          color: pal?.tinta ?? "currentColor",
          lineHeight: 1,
        }}
      >
        esme
      </span>
    </span>
  );
}
