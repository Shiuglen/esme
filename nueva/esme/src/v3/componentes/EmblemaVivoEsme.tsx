import type React from "react";
import { useId } from "react";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export type EstadoEmblemaEsme =
  | "reposo"
  | "trabajando"
  | "necesita"
  | "relevo"
  | "veredicto"
  | "deshacer";

export interface PropsEmblemaVivoEsme {
  readonly tamano?: number;
  readonly pal?: PaletaMundoEstudio;
  readonly esClaro?: boolean;
  readonly mostrarPalabra?: boolean;
  readonly refractado?: boolean;
  /** Los 6 estados semánticos oficiales de `nueva/marca/v2` (0 % CPU en reposo). */
  readonly estado?: EstadoEmblemaEsme;
  readonly className?: string;
}

const ARCO_ESTADO_OSCURO: Readonly<Record<EstadoEmblemaEsme, readonly [string, string, string]>> =
  Object.freeze({
    reposo: ["#6BADFF", "#B885FF", "#57FFB8"],
    trabajando: ["#57FFB8", "#6BADFF", "#B885FF"],
    necesita: ["#FF9E3D", "#FF5C8F", "#FFD08A"],
    relevo: ["#B885FF", "#6BADFF", "#FF5C8F"],
    veredicto: ["#57FFB8", "#34D399", "#6BADFF"],
    deshacer: ["#FF9E3D", "#6BADFF", "#B885FF"],
  });

const ARCO_ESTADO_CLARO: Readonly<Record<EstadoEmblemaEsme, readonly [string, string, string]>> =
  Object.freeze({
    reposo: ["#1D4ED8", "#0F766E", "#111827"],
    trabajando: ["#0F766E", "#1D4ED8", "#6D28D9"],
    necesita: ["#B45309", "#BE185D", "#111827"],
    relevo: ["#6D28D9", "#1D4ED8", "#BE185D"],
    veredicto: ["#047857", "#0F766E", "#1D4ED8"],
    deshacer: ["#B45309", "#1D4ED8", "#374151"],
  });

/**
 * Trazado escultórico oficial de `nueva/marca/v2/salida/svg/huella-simbolo-blanco.svg`
 * y `esme-palabra.svg` con refracción óptica sutil y IDs de gradiente aislados por instancia.
 */
const TRAZO_HUELLA_V2 =
  "M 28 58 C 46 51 70 50 88 52 C 90 22 70 4 47 4 C 22 4 6 26 6 52 C 6 79 26 96 52 96 C 70 96 82 87 89 74";

const TRAZO_PALABRA_V2 =
  "M 28 58 C 46 51 70 50 88 52 C 90 22 70 4 47 4 C 22 4 6 26 6 52 C 6 79 26 96 52 96 C 70 96 82 87 89 74 M 186 17 C 178 8 167 4 155 4 C 138 4 126 13 126 27 C 126 43 141 47 155 50 C 171 53 188 57 188 73 C 188 88 173 96 155 96 C 141 96 129 91 122 81 M 223 96 L 223 36 C 223 15 235 4 248 4 C 262 4 270 15 270 35 L 270 96 M 270 35 C 270 15 280 4 294 4 C 308 4 317 15 317 35 L 317 96 M 370 58 C 388 51 412 50 430 52 C 432 22 412 4 389 4 C 364 4 348 26 348 52 C 348 79 368 96 394 96 C 412 96 424 87 431 74";

export function EmblemaVivoEsme({
  tamano = 32,
  pal,
  esClaro,
  mostrarPalabra = false,
  refractado = true,
  estado = "reposo",
  className = "",
}: PropsEmblemaVivoEsme): React.JSX.Element {
  const uid = useId().replace(/:/g, "");
  const gradId = `esme-iris-${uid}`;
  const claro = esClaro ?? pal?.esClaro ?? false;
  const tamanoSeguro = Math.max(16, Math.min(160, Math.round(tamano)));

  const arco = claro ? ARCO_ESTADO_CLARO[estado] : ARCO_ESTADO_OSCURO[estado];
  const stop0 = estado === "reposo" && !claro && pal?.acento ? pal.acento : arco[0];
  const stop1 = estado === "reposo" && !claro && pal?.acentoSecundario ? pal.acentoSecundario : arco[1];
  const stop2 = arco[2];
  const trazoSolido = claro ? "#111827" : "#F1F5FF";

  if (mostrarPalabra) {
    const anchoPalabra = Math.round(tamanoSeguro * 3.6);
    return (
      <span
        data-testid="emblema-vivo-esme"
        data-variante="palabra-v2"
        data-estado={estado}
        className={`inline-flex items-center ${className}`}
      >
        <svg
          width={anchoPalabra}
          height={tamanoSeguro}
          viewBox="-11.5 -11.5 464 123"
          fill="none"
          role="img"
          aria-label="Esme"
          style={{ display: "block", flex: "none" }}
        >
          <title>Esme</title>
          {refractado && (
            <defs>
              <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={stop0} />
                <stop offset="52%" stopColor={stop1} />
                <stop offset="100%" stopColor={stop2} />
              </linearGradient>
            </defs>
          )}
          <path
            d={TRAZO_PALABRA_V2}
            stroke={refractado ? `url(#${gradId})` : trazoSolido}
            strokeWidth={15}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }

  return (
    <span
      data-testid="emblema-vivo-esme"
      data-variante="huella-v2"
      data-estado={estado}
      className={`inline-flex shrink-0 items-center justify-center rounded-2xl ${className}`}
      style={{
        width: tamanoSeguro,
        height: tamanoSeguro,
        background: claro
          ? "linear-gradient(155deg, rgba(255,255,255,0.92), rgba(237,230,218,0.88))"
          : "linear-gradient(155deg, rgba(20,28,46,0.92), rgba(7,9,15,0.94))",
        boxShadow: claro
          ? "inset 0 1px 0 rgba(255,255,255,0.9), 0 8px 24px rgba(17,24,39,0.08), 0 0 0 1px rgba(17,24,39,0.10)"
          : "inset 0 1px 0 rgba(255,255,255,0.14), 0 12px 28px rgba(2,4,12,0.52), 0 0 0 1px rgba(91,140,255,0.22)",
      }}
    >
      <svg
        width={Math.round(tamanoSeguro * 0.66)}
        height={Math.round(tamanoSeguro * 0.66)}
        viewBox="-17.46 -14.96 129.92 129.92"
        fill="none"
        role="img"
        aria-label="Emblema de Esme"
        style={{ display: "block", flex: "none" }}
      >
        <title>Emblema de Esme</title>
        {refractado && (
          <defs>
            <linearGradient id={gradId} x1="8%" y1="6%" x2="94%" y2="92%">
              <stop offset="0%" stopColor={stop0} />
              <stop offset="55%" stopColor={stop1} />
              <stop offset="100%" stopColor={stop2} />
            </linearGradient>
          </defs>
        )}
        <path
          d={TRAZO_HUELLA_V2}
          stroke={refractado ? `url(#${gradId})` : trazoSolido}
          strokeWidth={19}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
