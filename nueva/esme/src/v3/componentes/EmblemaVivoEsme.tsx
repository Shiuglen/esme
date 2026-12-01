// Ronda 25 (v3.25.0) — Copo de Nieve Arquitectónico de Esme (sin caja cuadrada ni glow neón barato).
// Geometría pura de 6 pétalos diamante + 6 nervios internos cristalinos + núcleo hexagonal,
// flotando desnudo sobre el lienzo en platino-hielo (Noche) o grafito-zafiro (Día).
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
  "32,4.2 38.6,17.0 32,23.0 25.4,17.0",
  "56.0,18.1 48.2,30.2 39.8,27.3 41.6,17.9",
  "56.0,45.9 41.6,46.1 39.8,36.7 48.2,33.8",
  "32,59.8 25.4,47.0 32,41.0 38.6,47.0",
  "8.0,45.9 15.8,33.8 24.2,36.7 22.4,46.1",
  "8.0,18.1 22.4,17.9 24.2,27.3 15.8,30.2",
] as const;

const RAMAS_CRISTAL = [
  { x1: 32, y1: 9.8, x2: 32, y2: 26.2 },
  { x1: 51.2, y1: 20.9, x2: 37.0, y2: 29.1 },
  { x1: 51.2, y1: 43.1, x2: 37.0, y2: 34.9 },
  { x1: 32, y1: 54.2, x2: 32, y2: 37.8 },
  { x1: 12.8, y1: 43.1, x2: 27.0, y2: 34.9 },
  { x1: 12.8, y1: 20.9, x2: 27.0, y2: 29.1 },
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
  const gradId = `esme-copo-platino-${uid}`;
  const fillId = `esme-copo-facet-${uid}`;

  const esClaro = pal?.esClaro ?? false;
  const esHero = hero || tamano >= 40;

  // Paleta de alta relojería adaptada al mundo: terracota-ámbar cálido en Atardecer, platino en Obsidiana, grafito en Día
  const acentoPal = pal?.acento ?? "#F07336";
  const paradas: readonly [string, string] =
    estado === "veredicto"
      ? esClaro
        ? ["#0F766E", "#1D4ED8"]
        : ["#E4FBF2", "#5BC98F"]
      : estado === "trabajando" || estado === "pensando"
        ? esClaro
          ? ["#111827", acentoPal]
          : ["#F6F1EA", acentoPal]
        : esClaro
          ? ["#18181B", acentoPal]
          : acentoPal.toLowerCase() === "#f07336"
            ? ["#F9C699", "#F07336"]
            : ["#F4F4F6", acentoPal];

  const trazo = esHero ? 1.55 : tamano <= 22 ? 2.15 : 1.85;

  const marcaPura = (
    <span
      data-testid="emblema-vivo-esme"
      data-variante={mostrarPalabra ? "copo-palabra-v24" : "copo-cristal-v24"}
      data-estado={estado}
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: tamano, height: tamano }}
    >
      <svg
        width={tamano}
        height={tamano}
        viewBox="0 0 64 64"
        fill="none"
        role="img"
        aria-label="Copo de nieve de Esme"
        style={{ display: "block", flex: "0 0 auto" }}
      >
        <title>Copo de nieve de Esme</title>
        <defs>
          <linearGradient id={gradId} x1="12%" y1="6%" x2="88%" y2="94%">
            <stop offset="0%" stopColor={paradas[0]} />
            <stop offset="100%" stopColor={paradas[1]} />
          </linearGradient>
          <linearGradient id={fillId} x1="18%" y1="8%" x2="82%" y2="92%">
            <stop offset="0%" stopColor={paradas[0]} stopOpacity={esClaro ? 0.08 : 0.14} />
            <stop offset="100%" stopColor={paradas[1]} stopOpacity={esClaro ? 0.04 : 0.06} />
          </linearGradient>
        </defs>

        {PETALOS_COPO.map((pts, idx) => (
          <polygon
            key={idx}
            points={pts}
            fill={`url(#${fillId})`}
            stroke={`url(#${gradId})`}
            strokeWidth={trazo}
            strokeLinejoin="round"
          />
        ))}

        {tamano >= 26 &&
          RAMAS_CRISTAL.map((r, idx) => (
            <line
              key={`nervio-${idx}`}
              x1={r.x1}
              y1={r.y1}
              x2={r.x2}
              y2={r.y2}
              stroke={`url(#${gradId})`}
              strokeWidth={1.0}
              strokeOpacity={0.5}
              strokeLinecap="round"
            />
          ))}

        <polygon
          points="32,27.2 36.2,29.6 36.2,34.4 32,36.8 27.8,34.4 27.8,29.6"
          fill={esClaro ? "#F6F6F2" : "#09090B"}
          stroke={`url(#${gradId})`}
          strokeWidth={trazo * 0.85}
          strokeLinejoin="round"
        />
        <circle
          cx="32"
          cy="32"
          r={esHero ? 2.1 : 1.9}
          fill={paradas[0]}
        />
      </svg>
    </span>
  );

  if (!mostrarPalabra) return marcaPura;

  return (
    <span className="inline-flex items-center gap-2">
      {marcaPura}
      <span
        className="font-semibold tracking-[-0.03em]"
        style={{
          fontFamily: '"Bricolage Grotesque Variable", "Geist Variable", sans-serif',
          fontSize: Math.max(17, Math.round(tamano * 0.72)),
          color: pal?.tinta ?? "currentColor",
          lineHeight: 1,
        }}
      >
        esme
      </span>
    </span>
  );
}
