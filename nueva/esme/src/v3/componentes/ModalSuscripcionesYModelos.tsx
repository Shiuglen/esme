// Ronda 34 (v3.34.0) — Modal accesible de Suscripciones (Claude Pro/Max, ChatGPT Plus/Pro,
// Google AI Pro/Ultra, SuperGrok) y Claves API / BYOK nube (0 GPU local, redacción estricta).
import { CheckCircle2, KeyRound, RefreshCw, ShieldCheck, Terminal, X } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { sonarDetent, sonarSelloVerificado } from "../acustica-tactil";
import { etiquetaEstadoConexion } from "../catalogo-modelos-ui";
import type { ClienteVivoV3, EstadoSuscripcionCasaV3 } from "../cliente-vivo";
import { IconoCasa } from "../IconosCasa";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsModalSuscripcionesYModelos {
  readonly abierto: boolean;
  readonly onCerrar: () => void;
  readonly cliente: ClienteVivoV3;
  readonly pal: PaletaMundoEstudio;
  readonly suscripciones: readonly EstadoSuscripcionCasaV3[];
  readonly onActualizarCentro: () => Promise<void> | void;
}

export function ModalSuscripcionesYModelos({
  abierto,
  onCerrar,
  cliente,
  pal,
  suscripciones,
  onActualizarCentro,
}: PropsModalSuscripcionesYModelos): React.JSX.Element | null {
  const [pestana, setPestana] = useState<"suscripciones" | "api-byok">("suscripciones");
  const [comprobando, setComprobando] = useState(false);

  const [byokId, setByokId] = useState("");
  const [byokNombre, setByokNombre] = useState("");
  const [byokProveedor, setByokProveedor] = useState("");
  const [byokEndpoint, setByokEndpoint] = useState("");
  const [byokApiKey, setByokApiKey] = useState("");
  const [byokResultado, setByokResultado] = useState<{ readonly ok: boolean; readonly mensaje: string } | null>(null);

  useEffect(() => {
    if (!abierto) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCerrar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [abierto, onCerrar]);

  if (!abierto) return null;

  const recomprobar = async () => {
    sonarDetent();
    setComprobando(true);
    try {
      await onActualizarCentro();
    } finally {
      setComprobando(false);
    }
  };

  const enviarByokRapido = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cliente.registrarModeloByokNube) return;
    sonarDetent();
    const claveTemporal = byokApiKey;
    setByokApiKey(""); // limpiar inmediatamente del input
    const res = await cliente.registrarModeloByokNube({
      id: byokId.trim() || "byok/modelo-nube",
      nombre: byokNombre.trim() || byokId.trim() || "Modelo BYOK Nube",
      proveedor: byokProveedor.trim(),
      endpointBase: byokEndpoint.trim(),
      ...(claveTemporal.trim() ? { apiKey: claveTemporal.trim() } : {}),
    });
    if (res.ok && res.modelo) {
      sonarSelloVerificado();
      const etiqueta = res.modelo.etiquetaClaveRedactada ?? "[SECRET_REDACTED]";
      const huella = res.modelo.huellaClaveSha256
        ? ` · SHA-256 ${res.modelo.huellaClaveSha256.slice(0, 12)}`
        : "";
      setByokResultado({
        ok: true,
        mensaje: `Conectado ${res.modelo.id} · ${res.modelo.tieneClaveConfigurada ? etiqueta : "sin clave"}${huella}`,
      });
      setByokId("");
      setByokNombre("");
      setByokProveedor("");
      setByokEndpoint("");
      await onActualizarCentro();
    } else {
      setByokResultado({
        ok: false,
        mensaje: res.error ?? "Perfil rechazado por política sinGpuLocal.",
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Suscripciones y Claves API de Modelos Nube"
      data-testid="modal-suscripciones-modelos"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCerrar();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
    >
      <div
        className="esme-hoja-editorial max-h-[85vh] w-full max-w-[660px] divide-y overflow-y-auto rounded-2xl border"
        style={{ backgroundColor: pal.fondoMenu, borderColor: pal.lineaFuerte, color: pal.tinta }}
      >
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-3 p-5" style={{ borderColor: pal.linea }}>
          <div>
            <h2 className="esme-editorial text-[21px] font-medium tracking-[-0.02em]">
              Suscripciones y claves API
            </h2>
            <p className="mt-0.5 text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
              Usa tus planes Pro/Max/Plus/Ultra mediante CLI oficial o conecta claves API / BYOK en nube (0 GPU local).
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="btn-recomprobar-suscripciones"
              onClick={() => void recomprobar()}
              className="esme-control-tactil inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px]"
              style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
            >
              <RefreshCw className={`h-3 w-3 ${comprobando ? "opacity-50" : ""}`} />
              <span>Volver a comprobar</span>
            </button>
            <button
              type="button"
              data-testid="btn-cerrar-suscripciones"
              aria-label="Cerrar suscripciones y modelos"
              onClick={onCerrar}
              className="rounded-lg p-1.5 transition-opacity hover:opacity-80"
              style={{ color: pal.tintaSuave }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Pestañas */}
        <div className="flex items-center gap-2 px-5 py-2.5" style={{ borderColor: pal.linea }}>
          <button
            type="button"
            data-testid="tab-suscripciones"
            onClick={() => setPestana("suscripciones")}
            className="rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors"
            style={{
              backgroundColor: pestana === "suscripciones" ? pal.acentoSuave : "transparent",
              color: pestana === "suscripciones" ? pal.acentoTexto : pal.tintaSecundaria,
            }}
          >
            Suscripciones (Pro / Max / Plus / Ultra)
          </button>
          <button
            type="button"
            data-testid="tab-claves-byok"
            onClick={() => setPestana("api-byok")}
            className="rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors"
            style={{
              backgroundColor: pestana === "api-byok" ? pal.acentoSuave : "transparent",
              color: pestana === "api-byok" ? pal.acentoTexto : pal.tintaSecundaria,
            }}
          >
            Claves API / BYOK
          </button>
        </div>

        {/* Contenido de pestaña */}
        {pestana === "suscripciones" ? (
          <div data-testid="panel-lista-suscripciones" className="divide-y px-5 py-2" style={{ borderColor: pal.linea }}>
            {suscripciones.map((s) => {
              const conectado = s.estadoConexion !== "sin-conectar";
              return (
                <div
                  key={s.casa}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-[12.5px]"
                  style={{ borderColor: pal.linea }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <IconoCasa casa={s.casa} tamano={18} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold" style={{ color: pal.tinta }}>
                          {s.planNombre}
                        </span>
                        <span
                          className="rounded px-1.5 py-0.5 font-mono text-[10px]"
                          style={{
                            backgroundColor: conectado ? `${pal.exito}1c` : pal.fondoHover,
                            color: conectado ? pal.exito : pal.tintaSuave,
                          }}
                        >
                          {etiquetaEstadoConexion(s.estadoConexion)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                        {s.cliOficial ? (
                          <span>
                            CLI {s.cliOficial}: {s.cliDetectado ? "detectada" : "no detectada"}
                          </span>
                        ) : (
                          <span>Acceso vía clave API nube</span>
                        )}
                        {s.variableEntorno ? (
                          <span>
                            · {s.variableEntorno}: {s.apiKeyEnEntorno ? "configurada" : "ausente"}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  {s.comandoConectar ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-[11px]"
                      style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
                    >
                      <Terminal className="h-3 w-3" />
                      <span>{s.comandoConectar}</span>
                    </span>
                  ) : (
                    <span className="font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                      HTTPS 443
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div data-testid="panel-claves-api-byok" className="space-y-4 p-5" style={{ borderColor: pal.linea }}>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11.5px] font-medium" style={{ color: pal.tintaSuave }}>
                <span>Variables de entorno detectadas (solo presencia, jamás valores)</span>
                <span className="font-mono text-[10.5px]" style={{ color: pal.exito }}>
                  sinGpuLocal: true
                </span>
              </div>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {suscripciones
                  .filter((s) => Boolean(s.variableEntorno))
                  .map((s) => (
                    <div
                      key={s.variableEntorno}
                      className="flex items-center justify-between border-b py-1.5 font-mono text-[11px]"
                      style={{ borderColor: pal.linea }}
                    >
                      <span className="truncate" style={{ color: pal.tinta }}>
                        {s.variableEntorno}
                      </span>
                      <span
                        className="inline-flex items-center gap-1"
                        style={{ color: s.apiKeyEnEntorno ? pal.exito : pal.tintaSuave }}
                      >
                        {s.apiKeyEnEntorno ? <CheckCircle2 className="h-3 w-3" /> : null}
                        <span>{s.apiKeyEnEntorno ? "activa" : "no definida"}</span>
                      </span>
                    </div>
                  ))}
              </div>
            </div>

            <form onSubmit={enviarByokRapido} className="space-y-2.5 border-t pt-4" style={{ borderColor: pal.linea }}>
              <div className="flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ color: pal.tinta }}>
                <KeyRound className="h-3.5 w-3.5" style={{ color: pal.acento }} />
                <span>Conectar perfil BYOK nube (HTTPS verificado, redacción inmediata)</span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  data-testid="modal-byok-id"
                  value={byokId}
                  onChange={(e) => setByokId(e.target.value)}
                  placeholder="xai/grok-3"
                  aria-label="ID del modelo BYOK"
                  className="rounded-lg border bg-transparent px-3 py-1.5 text-[12px] outline-none"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                />
                <input
                  data-testid="modal-byok-nombre"
                  value={byokNombre}
                  onChange={(e) => setByokNombre(e.target.value)}
                  placeholder="Grok 3 Nube"
                  aria-label="Nombre del modelo BYOK"
                  className="rounded-lg border bg-transparent px-3 py-1.5 text-[12px] outline-none"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                />
                <input
                  data-testid="modal-byok-proveedor"
                  value={byokProveedor}
                  onChange={(e) => setByokProveedor(e.target.value)}
                  placeholder="xai"
                  aria-label="Proveedor nube BYOK"
                  className="rounded-lg border bg-transparent px-3 py-1.5 text-[12px] outline-none"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                />
                <input
                  data-testid="modal-byok-endpoint"
                  value={byokEndpoint}
                  onChange={(e) => setByokEndpoint(e.target.value)}
                  placeholder="https://api.x.ai/v1"
                  aria-label="Endpoint HTTPS oficial BYOK"
                  className="rounded-lg border bg-transparent px-3 py-1.5 font-mono text-[11.5px] outline-none"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                />
                <input
                  data-testid="modal-byok-apikey"
                  type="password"
                  autoComplete="off"
                  value={byokApiKey}
                  onChange={(e) => setByokApiKey(e.target.value)}
                  placeholder="Clave API opcional (jamás persistida en claro)"
                  aria-label="Clave API BYOK"
                  className="rounded-lg border bg-transparent px-3 py-1.5 font-mono text-[11.5px] outline-none sm:col-span-2"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="submit"
                  data-testid="modal-byok-submit"
                  className="esme-control-tactil inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12px] font-semibold"
                  style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Guardar BYOK en sesión</span>
                </button>
                {byokResultado && (
                  <span
                    data-testid={byokResultado.ok ? "modal-byok-ok" : "modal-byok-error"}
                    className="font-mono text-[11px]"
                    style={{ color: byokResultado.ok ? pal.exito : pal.alerta }}
                  >
                    {byokResultado.mensaje}
                  </span>
                )}
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

export default ModalSuscripcionesYModelos;
