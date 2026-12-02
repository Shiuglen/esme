// Ronda 34 (v3.34.0) — Widget compacto de Actualización 1-Clic firmada (Ed25519 / SHA-256)
// en el pie del rail (estilo OpenCode / Claude Desktop), conectado al canal de actualizaciones real.
import { ArrowUpCircle, CheckCircle2, Lock, RefreshCw, RotateCcw, ShieldCheck } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { sonarDetent, sonarSelloVerificado } from "../acustica-tactil";
import type { ClienteVivoV3, EstadoActualizacionV3 } from "../cliente-vivo";
import type { LeyVueloVista, PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsWidgetActualizacionBase {
  readonly cliente: ClienteVivoV3;
  readonly pal: PaletaMundoEstudio;
  readonly actualizacion: EstadoActualizacionV3;
  readonly onActualizarEstado: (nuevo: EstadoActualizacionV3) => void;
  readonly leyVuelo: LeyVueloVista;
  readonly estopActivo: boolean;
  readonly versionEtiqueta: string;
  readonly abiertoExterno?: boolean;
  readonly onCambiarAbierto?: (abierto: boolean) => void;
}

export function WidgetActualizacionBase({
  cliente,
  pal,
  actualizacion,
  onActualizarEstado,
  leyVuelo,
  estopActivo,
  versionEtiqueta,
  abiertoExterno,
  onCambiarAbierto,
}: PropsWidgetActualizacionBase): React.JSX.Element {
  const [abiertoInterno, setAbiertoInterno] = useState(false);
  const [ocupado, setOcupado] = useState<"comprobar" | "aplicar" | "revertir" | null>(null);
  const [aviso, setAviso] = useState<{ readonly ok: boolean; readonly texto: string } | null>(null);
  const contRef = useRef<HTMLDivElement | null>(null);

  const abierto = abiertoExterno !== undefined ? abiertoExterno : abiertoInterno;
  const setAbierto = (v: boolean) => {
    setAbiertoInterno(v);
    onCambiarAbierto?.(v);
  };

  useEffect(() => {
    if (!abierto) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(false); };
    const onDown = (e: MouseEvent) => {
      if (contRef.current && !contRef.current.contains(e.target as Node)) setAbierto(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [abierto]);

  const bloqueadoPorLey = leyVuelo === "directa" || estopActivo;
  const hayDisponible = Boolean(actualizacion.disponible);

  const ejecutarAccion = async (accion: "comprobar" | "aplicar" | "revertir") => {
    if (accion !== "comprobar" && bloqueadoPorLey) return;
    sonarDetent();
    setOcupado(accion);
    setAviso(null);
    try {
      if (accion === "comprobar") {
        const res = await cliente.comprobarActualizacion();
        if (res.ok) {
          onActualizarEstado(res);
          setAviso({
            ok: true,
            texto: res.disponible
              ? `Disponible v${res.disponible.version} (${res.disponible.firmaValida ? "Ed25519 OK" : "firma pendiente"}).`
              : "Tu instalación está al día.",
          });
        } else {
          setAviso({ ok: false, texto: res.error ?? "No se pudo comprobar el canal." });
        }
        return;
      }
      const res = accion === "aplicar" ? await cliente.aplicarActualizacion() : await cliente.revertirActualizacion();
      if (res.ok) {
        if (accion === "aplicar") sonarSelloVerificado();
        const est = await cliente.obtenerEstadoActualizacion();
        if (est.ok) onActualizarEstado(est);
        setAviso({
          ok: true,
          texto: accion === "aplicar" ? `Actualizado a v${res.versionActiva} (verificado Ed25519).` : `Revertido a v${res.versionActiva}.`,
        });
      } else {
        setAviso({ ok: false, texto: res.error ?? "Operación detenida de forma segura." });
      }
    } finally {
      setOcupado(null);
    }
  };

  return (
    <div ref={contRef} className="relative">
      <button
        type="button"
        data-testid="widget-actualizacion-base"
        onClick={() => {
          sonarDetent();
          setAbierto(!abierto);
        }}
        aria-expanded={abierto}
        title="Estado de versión y actualización firmada Ed25519"
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] transition-opacity hover:opacity-100"
        style={{ color: hayDisponible ? pal.acentoTexto : pal.tintaSuave }}
      >
        {hayDisponible && (
          <span aria-label="Actualización disponible" className="size-1.5 rounded-full" style={{ backgroundColor: pal.acento }} />
        )}
        <span>Rust · v{versionEtiqueta}</span>
      </button>

      {abierto ? (
        <div
          data-testid="widget-act-popover"
          role="region"
          aria-label="Actualización 1-clic firmada Ed25519"
          className="esme-hoja-editorial absolute bottom-full left-0 z-50 mb-2 w-[300px] space-y-3 rounded-2xl border p-3.5 text-left text-[12px]"
          style={{ position: "absolute", backgroundColor: pal.fondoMenu, borderColor: pal.lineaFuerte, boxShadow: pal.sombraPanel, color: pal.tinta }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <ArrowUpCircle className="h-4 w-4" style={{ color: pal.acento }} />
              <span>Actualización firmada</span>
            </span>
            <span className="font-mono text-[10.5px]" style={{ color: pal.tintaSuave }}>{actualizacion.canal}</span>
          </div>

          <div className="space-y-1 border-t pt-2 font-mono text-[11px]" style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}>
            <div>Activa: v{actualizacion.versionActual}</div>
            <div>Comprobada: {actualizacion.ultimaComprobacion.slice(0, 16).replace("T", " ")}</div>
          </div>

          {actualizacion.disponible ? (
            <div className="space-y-1.5 border-t pt-2" style={{ borderColor: pal.linea }}>
              <div className="flex items-center justify-between gap-1.5">
                <span className="font-semibold" style={{ color: pal.tinta }}>v{actualizacion.disponible.version}</span>
                <span
                  className="inline-flex items-center gap-1 font-mono text-[10px]"
                  style={{ color: actualizacion.disponible.firmaValida ? pal.exito : pal.alerta }}
                >
                  <ShieldCheck className="h-3 w-3" />
                  <span>{actualizacion.disponible.firmaValida ? "Ed25519 OK" : "Firma inválida"}</span>
                </span>
              </div>
              <p className="text-[11.5px] leading-snug" style={{ color: pal.tintaSecundaria }}>{actualizacion.disponible.notas}</p>
              <div className="font-mono text-[10px]" style={{ color: pal.tintaSuave }}>
                SHA-256 {actualizacion.disponible.sha256.slice(0, 16)}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 border-t pt-2 text-[11.5px]" style={{ borderColor: pal.linea, color: pal.exito }}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Al día · sin actualizaciones pendientes</span>
            </div>
          )}

          {bloqueadoPorLey && (
            <div data-testid="widget-act-bloqueo-direct-law" className="flex items-center gap-1.5 text-[11px]" style={{ color: pal.alerta }}>
              <Lock className="h-3 w-3 shrink-0" />
              <span>Bloqueado en Ley Directa / E-STOP.</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5 border-t pt-2.5" style={{ borderColor: pal.linea }}>
            <button
              type="button"
              data-testid="widget-act-comprobar"
              disabled={ocupado !== null}
              onClick={() => void ejecutarAccion("comprobar")}
              className="esme-control-tactil inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium disabled:opacity-50"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            >
              <RefreshCw className="h-3 w-3" />
              <span>{ocupado === "comprobar" ? "Comprobando…" : "Comprobar"}</span>
            </button>

            {actualizacion.disponible && (
              <button
                type="button"
                data-testid="widget-act-aplicar"
                disabled={ocupado !== null || bloqueadoPorLey || !actualizacion.disponible.firmaValida}
                onClick={() => void ejecutarAccion("aplicar")}
                className="esme-control-tactil inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11.5px] font-semibold disabled:opacity-50"
                style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
              >
                <ArrowUpCircle className="h-3 w-3" />
                <span>{ocupado === "aplicar" ? "Aplicando…" : "Actualizar ahora"}</span>
              </button>
            )}

            {actualizacion.puedeRollback && (
              <button
                type="button"
                data-testid="widget-act-revertir"
                disabled={ocupado !== null || bloqueadoPorLey}
                onClick={() => void ejecutarAccion("revertir")}
                className="esme-control-tactil inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium disabled:opacity-50"
                style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
              >
                <RotateCcw className="h-3 w-3" />
                <span>Revertir</span>
              </button>
            )}
          </div>

          {aviso && (
            <p data-testid="widget-act-estado" className="font-mono text-[11px]" style={{ color: aviso.ok ? pal.exito : pal.alerta }}>
              {aviso.texto}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

export default WidgetActualizacionBase;
