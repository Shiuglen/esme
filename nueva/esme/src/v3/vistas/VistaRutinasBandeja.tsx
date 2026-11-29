import { Bell, Check, Clock, Lock, Play, Repeat2, X } from "lucide-react";
import type React from "react";
import { useState } from "react";
import type {
  ClienteVivoV3,
  RutinaVivaV3,
  SolicitudNecesitaV3,
} from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsVistaRutinasBandeja {
  readonly pal: PaletaMundoEstudio;
  readonly cliente: ClienteVivoV3;
  readonly rutinas: readonly RutinaVivaV3[];
  readonly onActualizarRutinas: (r: readonly RutinaVivaV3[]) => void;
  readonly solicitudes: readonly SolicitudNecesitaV3[];
  readonly onDecidirSolicitud: (id: string, decision: "permitir" | "rechazar") => void;
}

export function VistaRutinasBandeja({
  pal,
  cliente,
  rutinas,
  onActualizarRutinas,
  solicitudes,
  onDecidirSolicitud,
}: PropsVistaRutinasBandeja): React.JSX.Element {
  const [ejecutandoId, setEjecutandoId] = useState<string | null>(null);

  const ejecutarAhora = async (rutina: RutinaVivaV3) => {
    setEjecutandoId(rutina.id);
    try {
      const res = await cliente.ejecutarRutina(rutina.id);
      onActualizarRutinas(
        rutinas.map((r) =>
          r.id === rutina.id
            ? { ...r, ultimaEjecucion: res.ok ? "Justo ahora" : r.ultimaEjecucion, resumen: res.resumen }
            : r,
        ),
      );
    } finally {
      setEjecutandoId(null);
    }
  };

  const pendientes = solicitudes.filter((s) => s.estado === "pendiente").length;

  return (
    <div data-testid="panel-necesita" className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1040px] space-y-8">
        <header className="border-b pb-4" style={{ borderColor: pal.linea }}>
          <h1 className="esme-titular text-[24px] font-semibold" style={{ color: pal.tinta }}>
            Automatizaciones 24/7 y Bandeja «Te Necesita»
          </h1>
          <p className="mt-1 text-[13.5px]" style={{ color: pal.tintaSecundaria }}>
            Rutinas silenciosas e ingestores clean-room que solo te interrumpen cuando la energía libre de Friston supera el umbral o existe una acción irreversible Ed25519 AP2.
          </p>
        </header>

        {/* Bandeja "Te Necesita" (aprobaciones criptográficas Ed25519 AP2) */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-[15.5px] font-semibold" style={{ color: pal.tinta }}>
              <Bell className="size-4" strokeWidth={1.75} style={{ color: pal.acentoTexto }} />
              <span>Bandeja «Te Necesita» ({pendientes} pendientes)</span>
            </h2>
            <span className="font-mono text-[11.5px]" style={{ color: pal.tintaSuave }}>
              Filtro Friston Free-Energy + Mandatos AP2
            </span>
          </div>

          <div className="border-y" style={{ borderColor: pal.linea }}>
            {solicitudes.map((d) => (
              <div
                key={d.id}
                className="flex flex-col gap-3 border-b py-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between"
                style={{ borderColor: pal.linea }}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {d.irreversible && (
                      <Lock className="size-3.5 shrink-0" strokeWidth={1.8} style={{ color: pal.acentoTexto }} />
                    )}
                    <p className="text-[14px] font-semibold" style={{ color: pal.tinta }}>
                      {d.titulo}
                    </p>
                    <span className="font-mono text-[11px] tabular-nums" style={{ color: pal.tintaSuave }}>
                      F={d.energiaLibre.toFixed(2)} · {d.mandatoAp2}
                    </span>
                  </div>
                  <p className="text-[13px]" style={{ color: pal.tintaSecundaria }}>
                    {d.motivo}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {d.estado === "pendiente" ? (
                    <>
                      <button
                        type="button"
                        data-testid={`permitir-${d.id}`}
                        onClick={() => onDecidirSolicitud(d.id, "permitir")}
                        className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium"
                        style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
                      >
                        <Check className="size-3.5" strokeWidth={2} />
                        <span>Permitir</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`rechazar-${d.id}`}
                        onClick={() => onDecidirSolicitud(d.id, "rechazar")}
                        className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium"
                        style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
                      >
                        <X className="size-3.5" strokeWidth={2} />
                        <span>Rechazar</span>
                      </button>
                    </>
                  ) : (
                    <span
                      className="text-[12.5px] font-medium"
                      style={{ color: d.estado === "permitida" ? pal.exito : pal.tintaSuave }}
                    >
                      {d.estado === "permitida" ? "Aprobada por ti" : "Rechazada"}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Rutinas silenciosas e ingestores clean-room X/RSS/repos/Obsidian */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-[15.5px] font-semibold" style={{ color: pal.tinta }}>
              <Repeat2 className="size-4" strokeWidth={1.75} />
              <span>Automatizaciones silenciosas e ingestores clean-room ({rutinas.length})</span>
            </h2>
          </div>

          <div className="border-y" style={{ borderColor: pal.linea }}>
            {rutinas.map((r) => (
              <div
                key={r.id}
                className="flex flex-col gap-2.5 border-b py-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between"
                style={{ borderColor: pal.linea }}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <p className="text-[14px] font-semibold" style={{ color: pal.tinta }}>
                      {r.nombre}
                    </p>
                    <span className="font-mono text-[11.5px]" style={{ color: pal.tintaSuave }}>
                      {r.cron}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11.5px]" style={{ color: pal.tintaSuave }}>
                      <Clock className="size-3" strokeWidth={1.7} />
                      <span>{r.ultimaEjecucion}</span>
                    </span>
                  </div>
                  <p className="text-[13px]" style={{ color: pal.tintaSecundaria }}>
                    {r.resumen}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid={`ejecutar-rutina-${r.id}`}
                  disabled={ejecutandoId === r.id}
                  onClick={() => void ejecutarAhora(r)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                >
                  <Play className="size-3.5" strokeWidth={1.8} />
                  <span>{ejecutandoId === r.id ? "Ejecutando..." : "Ejecutar ahora"}</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
