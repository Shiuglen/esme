import { ArrowRightLeft, CheckCircle2, Clock, ShieldAlert } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { IconoCasa, type CasaIA } from "../IconosCasa";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface AlternativaRelevoVivo {
  readonly casa: CasaIA;
  readonly modelo: string;
  readonly etiqueta: string;
  readonly wilsonPct: number;
  readonly costeEstimado?: string;
}

export interface PropsTarjetaRelevoVivo {
  readonly casaOriginal: CasaIA;
  readonly modeloOriginal: string;
  readonly motivo: string;
  readonly tipo?: "cuota" | "negativa";
  readonly alternativas: readonly AlternativaRelevoVivo[];
  readonly paleta: PaletaMundoEstudio;
  readonly onRelevar: (alt: AlternativaRelevoVivo, volverEnSiguienteTurno: boolean) => void;
}

/**
 * Tarjeta interactiva inline de relevo multi-casa (cuota 429/529 y negativas de modelo).
 * Incluye slider táctil de espera máxima (0–10 s), transparencia de coste y elección directa.
 */
export function TarjetaRelevoVivo({
  casaOriginal,
  modeloOriginal,
  motivo,
  tipo = "cuota",
  alternativas,
  paleta,
  onRelevar,
}: PropsTarjetaRelevoVivo): React.JSX.Element {
  const [esperaSeg, setEsperaSeg] = useState(6);
  const [volverSiguiente, setVolverSiguiente] = useState(true);
  const [seleccionada, setSeleccionada] = useState<string | null>(null);
  const mejor = alternativas[0];

  return (
    <div
      data-testid="tarjeta-relevo-vivo"
      className="esme-cristal mt-3 rounded-2xl border p-4"
      style={{
        borderColor: seleccionada ? paleta.exito : paleta.lineaFuerte,
        backgroundColor: paleta.fondoPanel,
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <IconoCasa casa={casaOriginal} tamano={15} />
          <div>
            <div className="text-[13px] font-medium" style={{ color: paleta.tinta }}>
              {seleccionada
                ? `Relevo activo → ${seleccionada}`
                : tipo === "negativa"
                  ? `${modeloOriginal} rechazó esta tarea · tu hilo sigue intacto`
                  : `${modeloOriginal} saturado (429/529) · tu turno y memoria siguen intactos`}
            </div>
            <div className="text-[11.5px]" style={{ color: paleta.tintaSuave }}>
              {motivo}
            </div>
          </div>
        </div>
        <span
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
          style={{
            backgroundColor: seleccionada ? `${paleta.exito}22` : `${paleta.aviso}22`,
            color: seleccionada ? paleta.exito : paleta.aviso,
          }}
        >
          {seleccionada ? <CheckCircle2 className="h-3 w-3" /> : tipo === "negativa" ? <ShieldAlert className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
          {seleccionada ? "Continuando sin fricción" : tipo === "negativa" ? "Modelos que sí pueden" : "Relevo automático"}
        </span>
      </div>

      {/* Slider táctil de espera máxima antes del relevo automático */}
      {tipo === "cuota" ? (
        <div
          className="mt-3 rounded-xl border px-3 py-2.5"
          style={{ borderColor: paleta.linea, backgroundColor: paleta.fondoHover }}
        >
          <div className="flex items-center justify-between text-[11.5px]">
            <span style={{ color: paleta.tintaSecundaria }}>
              Esperar a <strong style={{ color: paleta.tinta }}>{modeloOriginal}</strong> hasta
            </span>
            <span className="esme-mono-dato font-medium" style={{ color: paleta.acento }}>
              {esperaSeg} s {mejor ? `→ ${mejor.etiqueta}` : ""}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={10}
            step={1}
            value={esperaSeg}
            aria-label="Segundos máximos de espera antes del relevo"
            onChange={(e) => setEsperaSeg(Number(e.target.value))}
            className="mt-1.5 h-1.5 w-full cursor-pointer accent-current"
            style={{ color: paleta.acento }}
          />
          <div className="mt-1 flex items-center justify-between text-[10.5px] esme-mono-dato" style={{ color: paleta.tintaSuave }}>
            <span>0 s (inmediato)</span>
            <span>5 s</span>
            <span>10 s</span>
          </div>
        </div>
      ) : null}

      {/* Alternativas que sí pueden con Wilson real + coste transparente */}
      <div className="mt-3 flex flex-wrap gap-2">
        {alternativas.map((alt) => {
          const elegida = seleccionada === alt.etiqueta;
          return (
            <button
              key={`${alt.casa}-${alt.modelo}`}
              type="button"
              data-testid={`relevo-${alt.casa}`}
              onClick={() => {
                setSeleccionada(alt.etiqueta);
                onRelevar(alt, volverSiguiente);
              }}
              className="inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-[12px] font-medium transition-colors"
              style={{
                borderColor: elegida ? paleta.exito : paleta.lineaFuerte,
                backgroundColor: elegida ? `${paleta.exito}1c` : paleta.fondoComposer,
                color: paleta.tinta,
              }}
            >
              <IconoCasa casa={alt.casa} tamano={13} />
              <span>{alt.etiqueta}</span>
              <span className="esme-mono-dato text-[10.5px]" style={{ color: paleta.acento }}>
                {alt.wilsonPct}%
              </span>
              <span className="esme-mono-dato text-[10.5px]" style={{ color: paleta.tintaSuave }}>
                {alt.costeEstimado ?? "$0.02"}
              </span>
              <ArrowRightLeft className="h-3 w-3 opacity-60" />
            </button>
          );
        })}
      </div>

      <label
        className="mt-2.5 flex cursor-pointer items-center gap-2 text-[11px]"
        style={{ color: paleta.tintaSuave }}
      >
        <input
          type="checkbox"
          checked={volverSiguiente}
          onChange={(e) => setVolverSiguiente(e.target.checked)}
          className="rounded"
        />
        <span>Volver automáticamente a {modeloOriginal} en el siguiente turno · caché preservada</span>
      </label>
    </div>
  );
}
