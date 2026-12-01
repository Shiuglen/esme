// Ronda 32 (v3.32.0) — Panel Material v4: Dial «Esfuerzo Total» Pareto Rust #12,
// Enchufe Universal `models.dev` / BYOK (0 GPU local, redacción estricta) e Inspector A2A v1.0 + MCP 2025-06-18.
import {
  Cloud,
  Cpu,
  Gauge,
  Globe,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { sonarDetent } from "../acustica-tactil";
import type {
  AgentCardA2aClienteV3,
  CatalogoModelosNubeClienteV3,
  ClienteVivoV3,
  NivelEsfuerzoTotalV3,
  PlanEsfuerzoParetoClienteV3,
  ResultadoMcpJsonRpcClienteV3,
} from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsPanelEsfuerzoYMcpA2a {
  readonly cliente: ClienteVivoV3;
  readonly pal: PaletaMundoEstudio;
}

const NIVELES_DIAL: readonly {
  readonly id: NivelEsfuerzoTotalV3;
  readonly etiqueta: string;
  readonly pista: string;
}[] = [
  { id: "rapido", etiqueta: "Rápido", pista: "low" },
  { id: "equilibrado", etiqueta: "Equilibrado", pista: "medium" },
  { id: "profundo", etiqueta: "Profundo", pista: "high" },
  { id: "sin_limite", etiqueta: "Sin límite", pista: "xhigh" },
];

const esOrigenByok = (origen?: string): boolean =>
  origen === "byok" || origen === "byok-sesion";

const formatearLatenciaMs = (ms: number): string =>
  ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`;

export function PanelEsfuerzoYMcpA2a({
  cliente,
  pal,
}: PropsPanelEsfuerzoYMcpA2a): React.JSX.Element {
  const [nivel, setNivel] = useState<NivelEsfuerzoTotalV3>("equilibrado");
  const [plan, setPlan] = useState<PlanEsfuerzoParetoClienteV3 | null>(null);
  const [evaluando, setEvaluando] = useState(false);

  const [catalogo, setCatalogo] = useState<CatalogoModelosNubeClienteV3 | null>(null);
  const [byokId, setByokId] = useState("");
  const [byokNombre, setByokNombre] = useState("");
  const [byokProveedor, setByokProveedor] = useState("");
  const [byokEndpoint, setByokEndpoint] = useState("");
  const [byokApiKey, setByokApiKey] = useState("");
  const [byokEstado, setByokEstado] = useState<{
    readonly ok: boolean;
    readonly mensaje: string;
  } | null>(null);

  const [agentCard, setAgentCard] = useState<AgentCardA2aClienteV3 | null>(null);
  const [mcpSalida, setMcpSalida] = useState<ResultadoMcpJsonRpcClienteV3 | null>(null);
  const [mcpMetodoActivo, setMcpMetodoActivo] = useState<string | null>(null);

  const evaluarNivel = useCallback(
    async (objetivo: NivelEsfuerzoTotalV3) => {
      if (!cliente.evaluarEsfuerzoPareto) return;
      setNivel(objetivo);
      setEvaluando(true);
      try {
        const res = await cliente.evaluarEsfuerzoPareto({
          nivelEsfuerzo: objetivo,
          tokensEntrada: 4_000,
          soloNube: true,
        });
        setPlan(res);
      } finally {
        setEvaluando(false);
      }
    },
    [cliente],
  );

  const cargarCatalogo = useCallback(async () => {
    if (!cliente.obtenerCatalogoModelosNube) return;
    const res = await cliente.obtenerCatalogoModelosNube();
    setCatalogo(res);
  }, [cliente]);

  const cargarAgentCard = useCallback(async () => {
    if (!cliente.obtenerAgentCardA2a) return;
    const res = await cliente.obtenerAgentCardA2a();
    setAgentCard(res);
  }, [cliente]);

  useEffect(() => {
    void evaluarNivel("equilibrado");
    void cargarCatalogo();
  }, [evaluarNivel, cargarCatalogo]);

  const enviarByok = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cliente.registrarModeloByokNube) return;
    sonarDetent();
    const claveTemporal = byokApiKey;
    setByokApiKey(""); // limpiar inmediatamente de memoria del input
    const res = await cliente.registrarModeloByokNube({
      id: byokId.trim() || "byok/modelo-nube",
      nombre: byokNombre.trim() || byokId.trim() || "Modelo BYOK Nube",
      proveedor: byokProveedor.trim(),
      endpointBase: byokEndpoint.trim(),
      ...(claveTemporal.trim() ? { apiKey: claveTemporal.trim() } : {}),
    });
    if (res.ok && res.modelo) {
      const etiqueta = res.modelo.etiquetaClaveRedactada ?? "[SECRET_REDACTED]";
      const huella = res.modelo.huellaClaveSha256
        ? ` · SHA-256 ${res.modelo.huellaClaveSha256.slice(0, 12)}`
        : "";
      setByokEstado({
        ok: true,
        mensaje: `Registrado ${res.modelo.id} (${res.modelo.proveedor}) · ${res.modelo.tieneClaveConfigurada ? etiqueta : "sin clave"}${huella}`,
      });
      if (res.catalogo) {
        setCatalogo(res.catalogo);
      } else {
        void cargarCatalogo();
      }
      setByokId("");
      setByokNombre("");
      setByokProveedor("");
      setByokEndpoint("");
    } else {
      setByokEstado({
        ok: false,
        mensaje: res.error ?? "Registro BYOK rechazado por política sinGpuLocal.",
      });
    }
  };

  const ejecutarMcp = async (
    method: string,
    params?: Readonly<Record<string, unknown>>,
  ) => {
    if (!cliente.invocarMcpEsme) return;
    sonarDetent();
    setMcpMetodoActivo(method);
    const res = await cliente.invocarMcpEsme({ method, params });
    setMcpSalida(res);
  };

  return (
    <section
      data-testid="panel-esfuerzo-mcp-a2a"
      aria-label="Dial Esfuerzo Total Pareto Rust, Catálogo models.dev y Protocolo A2A/MCP"
      className="esme-hoja-editorial divide-y"
      style={{ borderColor: pal.lineaFuerte }}
    >
      {/* FRANJA 1: Dial «Esfuerzo Total» + Frontera Pareto Rust (#12) */}
      <div className="space-y-4 p-5 sm:p-6" style={{ borderColor: pal.linea }}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Gauge className="h-5 w-5 shrink-0" style={{ color: pal.acento }} />
              <h2
                className="esme-editorial text-[22px] font-medium tracking-[-0.02em]"
                style={{ color: pal.tinta }}
              >
                Dial «Esfuerzo Total» · Pareto Rust #12
              </h2>
            </div>
            <p className="mt-0.5 text-[13px]" style={{ color: pal.tintaSecundaria }}>
              Optimización Pareto 3D (calidad, coste USD y latencia) en Rust nativo sobre casas nube verificadas.
            </p>
          </div>
          <span
            className="esme-tabular inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold"
            style={{ color: pal.exito }}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            0 GPU local · {plan ? `${plan.duracionUs} µs` : "Rust #12"}
          </span>
        </div>

        <div
          role="group"
          aria-label="Niveles del Dial Esfuerzo Total"
          className="grid grid-cols-2 divide-x overflow-hidden rounded-xl border sm:grid-cols-4"
          style={{ borderColor: pal.linea }}
        >
          {NIVELES_DIAL.map((item) => {
            const activo = nivel === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`dial-esfuerzo-${item.id}`}
                aria-pressed={activo}
                disabled={evaluando}
                onClick={() => {
                  sonarDetent();
                  void evaluarNivel(item.id);
                }}
                className="esme-control-tactil flex flex-col items-start gap-0.5 px-3.5 py-2.5 text-left"
                style={{
                  borderColor: pal.linea,
                  backgroundColor: activo ? pal.acentoSuave : "transparent",
                  color: activo ? pal.acentoTexto : pal.tinta,
                }}
              >
                <span className="text-[12.5px] font-semibold">{item.etiqueta}</span>
                <span
                  className="font-mono text-[10.5px]"
                  style={{ color: activo ? pal.acentoTexto : pal.tintaSuave }}
                >
                  effort: {item.pista}
                </span>
              </button>
            );
          })}
        </div>

        {plan && (
          <div
            data-testid="pareto-resultado-vivo"
            className="grid gap-4 border-t pt-4 sm:grid-cols-3 sm:divide-x"
            style={{ borderColor: pal.linea }}
          >
            <div className="space-y-1">
              <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: pal.tintaSuave }}>
                Ganador Pareto ({plan.motor})
              </div>
              <div className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                {plan.ganador ? `${plan.ganador.nombre} · ${plan.ganador.proveedor}` : "Sin ganador"}
              </div>
              {plan.ganador && (
                <div className="esme-tabular font-mono text-[11.5px]" style={{ color: pal.tintaSecundaria }}>
                  ${plan.ganador.costoEstimadoUsd.toFixed(5)} ·{" "}
                  {formatearLatenciaMs(plan.ganador.latenciaEstimadaMs)} ·{" "}
                  {(plan.ganador.calidadEsperada * 100).toFixed(0)}%
                </div>
              )}
            </div>

            <div className="space-y-1 sm:pl-4">
              <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: pal.tintaSuave }}>
                Parámetros de razonamiento
              </div>
              <div className="esme-tabular font-mono text-[12px]" style={{ color: pal.tinta }}>
                {plan.parametrosRazonamiento.reasoningEffort} ·{" "}
                {plan.parametrosRazonamiento.thinkingBudgetTokens.toLocaleString("es")} tok
              </div>
              <div className="esme-tabular text-[11.5px]" style={{ color: pal.tintaSecundaria }}>
                {plan.parametrosRazonamiento.paralelismoOleadas} oleadas ·{" "}
                {plan.parametrosRazonamiento.rondasVerificacion} verificación(es)
              </div>
            </div>

            <div className="space-y-1 sm:pl-4">
              <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: pal.tintaSuave }}>
                Fallbacks multi-casa ({plan.fallbacks.length})
              </div>
              <div className="space-y-0.5 text-[12px]" style={{ color: pal.tintaSecundaria }}>
                {plan.fallbacks.length > 0 ? (
                  plan.fallbacks.map((fb) => (
                    <div key={fb.id} className="truncate font-mono text-[11.5px]">
                      {fb.nombre} ({fb.proveedor}) · ${fb.costoEstimadoUsd.toFixed(5)}
                    </div>
                  ))
                ) : (
                  <span>Sin relevos requeridos</span>
                )}
              </div>
            </div>
          </div>
        )}

        {plan && plan.fronteraPareto.length > 0 && (
          <div className="border-t pt-3" style={{ borderColor: pal.linea }}>
            <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide" style={{ color: pal.tintaSuave }}>
              Frontera Pareto 3D ({plan.fronteraPareto.length} óptimos)
            </div>
            <div className="divide-y text-[12px]" style={{ borderColor: pal.linea }}>
              {plan.fronteraPareto.slice(0, 4).map((m) => (
                <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span className="font-medium" style={{ color: pal.tinta }}>
                    {m.nombre}{" "}
                    <span className="font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                      ({m.proveedor})
                    </span>
                  </span>
                  <span className="esme-tabular font-mono text-[11px]" style={{ color: pal.tintaSecundaria }}>
                    calidad {(m.calidadEsperada * 100).toFixed(0)}% · ${m.costoEstimadoUsd.toFixed(5)} ·{" "}
                    {formatearLatenciaMs(m.latenciaEstimadaMs)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* FRANJA 2: Enchufe Universal models.dev + Registro BYOK */}
      <div className="space-y-3.5 p-5 sm:p-6" style={{ borderColor: pal.linea }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 shrink-0" style={{ color: pal.acento }} />
            <h3 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
              Enchufe Universal <span className="font-mono">models.dev</span> + BYOK Nube
            </h3>
          </div>
          <div className="flex items-center gap-3">
            <span className="esme-tabular font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
              {catalogo ? `${catalogo.totalModelos} nube · ${catalogo.totalByok} BYOK` : "Cargando..."}
            </span>
            <button
              type="button"
              onClick={() => {
                sonarDetent();
                void cargarCatalogo();
              }}
              className="esme-control-tactil inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px]"
              style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
            >
              <RefreshCw className="h-3 w-3" />
              Actualizar
            </button>
          </div>
        </div>

        {catalogo && catalogo.modelos.length > 0 && (
          <div
            data-testid="catalogo-modelos-nube-lista"
            className="divide-y border-t text-[12px]"
            style={{ borderColor: pal.linea }}
          >
            {(() => {
              const vistosByok = new Set<string>();
              const byokPrioritarios: CatalogoModelosNubeClienteV3["modelos"][number][] = [];
              for (const m of [...(catalogo.modelosByok ?? []), ...catalogo.modelos]) {
                if (esOrigenByok(m.origen) && !vistosByok.has(m.id)) {
                  vistosByok.add(m.id);
                  byokPrioritarios.push(m);
                }
              }
              const curadosVisibles = catalogo.modelos
                .filter((m) => !vistosByok.has(m.id) && !esOrigenByok(m.origen))
                .slice(0, 6);
              return [...byokPrioritarios, ...curadosVisibles];
            })().map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <span className="font-medium" style={{ color: pal.tinta }}>
                    {m.nombre}
                  </span>{" "}
                  <span className="font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                    {m.id}
                  </span>
                  {esOrigenByok(m.origen) && (
                    <span
                      data-testid={`badge-byok-${m.id}`}
                      className="ml-2 font-mono text-[10px] font-semibold"
                      style={{ color: pal.exito }}
                    >
                      BYOK ·{" "}
                      {m.tieneClaveConfigurada === false
                        ? "sin clave"
                        : (m.etiquetaClaveRedactada ?? "[SECRET_REDACTED]")}
                    </span>
                  )}
                </div>
                <span className="esme-tabular font-mono text-[11px]" style={{ color: pal.tintaSecundaria }}>
                  ${m.costoEntradaPor1M}/${m.costoSalidaPor1M} 1M · {Math.round(m.contextoMax / 1000)}k ctx
                </span>
              </div>
            ))}
          </div>
        )}

        <details data-testid="byok-form-details" className="border-t pt-3" style={{ borderColor: pal.linea }}>
          <summary
            className="inline-flex cursor-pointer items-center gap-1.5 text-[12.5px] font-medium"
            style={{ color: pal.acento }}
          >
            <KeyRound className="h-3.5 w-3.5" />
            Registrar perfil BYOK nube (HTTPS verificado, clave redactada en memoria)
          </summary>

          <form onSubmit={enviarByok} className="mt-3 grid gap-2.5 sm:grid-cols-2">
            <input
              data-testid="byok-id"
              value={byokId}
              onChange={(e) => setByokId(e.target.value)}
              placeholder="ID del modelo (ej. xai/grok-3)"
              className="rounded-lg border bg-transparent px-3 py-1.5 text-[12.5px] outline-none"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            />
            <input
              data-testid="byok-nombre"
              value={byokNombre}
              onChange={(e) => setByokNombre(e.target.value)}
              placeholder="Nombre visible (ej. Grok 3 Nube)"
              className="rounded-lg border bg-transparent px-3 py-1.5 text-[12.5px] outline-none"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            />
            <input
              data-testid="byok-proveedor"
              aria-label="Proveedor nube"
              value={byokProveedor}
              onChange={(e) => setByokProveedor(e.target.value)}
              placeholder="xai"
              className="rounded-lg border bg-transparent px-3 py-1.5 text-[12.5px] outline-none"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            />
            <input
              data-testid="byok-endpoint"
              aria-label="Endpoint HTTPS oficial"
              value={byokEndpoint}
              onChange={(e) => setByokEndpoint(e.target.value)}
              placeholder="https://api.x.ai/v1"
              className="rounded-lg border bg-transparent px-3 py-1.5 font-mono text-[12px] outline-none"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            />
            <input
              data-testid="byok-apikey"
              type="password"
              autoComplete="off"
              value={byokApiKey}
              onChange={(e) => setByokApiKey(e.target.value)}
              placeholder="Clave API opcional (jamás persistida en claro)"
              className="rounded-lg border bg-transparent px-3 py-1.5 font-mono text-[12px] outline-none sm:col-span-2"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
              <button
                type="submit"
                data-testid="byok-submit"
                className="esme-control-tactil inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12px] font-semibold"
                style={{ backgroundColor: pal.acento, color: pal.esClaro ? "#FFFFFF" : "#120F0D" }}
              >
                <KeyRound className="h-3.5 w-3.5" />
                Validar y registrar BYOK
              </button>
              {byokEstado && (
                <span
                  data-testid={byokEstado.ok ? "byok-resultado-ok" : "byok-resultado-error"}
                  className="font-mono text-[11.5px]"
                  style={{ color: byokEstado.ok ? pal.exito : pal.alerta }}
                >
                  {byokEstado.mensaje}
                </span>
              )}
            </div>
          </form>
        </details>
      </div>

      {/* FRANJA 3: Esme Abierto al Mundo (A2A v1.0 + MCP 2025-06-18) */}
      <div className="space-y-3.5 p-5 sm:p-6" style={{ borderColor: pal.linea }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 shrink-0" style={{ color: pal.acento }} />
            <h3 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
              Esme Abierto al Mundo · A2A v1.0 &amp; MCP <span className="font-mono">2025-06-18</span>
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="a2a-cargar-btn"
              onClick={() => {
                sonarDetent();
                void cargarAgentCard();
              }}
              className="esme-control-tactil inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            >
              <Cpu className="h-3.5 w-3.5" style={{ color: pal.acento }} />
              Agent Card A2A v1.0
            </button>
            <button
              type="button"
              data-testid="mcp-btn-tools"
              onClick={() => void ejecutarMcp("tools/list")}
              className="esme-control-tactil inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-[11px]"
              style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
            >
              <Terminal className="h-3 w-3" />
              tools/list
            </button>
            <button
              type="button"
              data-testid="mcp-btn-resources"
              onClick={() => void ejecutarMcp("resources/list")}
              className="esme-control-tactil inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-[11px]"
              style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
            >
              resources/list
            </button>
            <button
              type="button"
              data-testid="mcp-btn-estado"
              onClick={() =>
                void ejecutarMcp("tools/call", {
                  name: "esme_estado_organismo",
                  arguments: {},
                })
              }
              className="esme-control-tactil inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-[11px]"
              style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
            >
              tools/call estado
            </button>
          </div>
        </div>

        {agentCard && (
          <div
            data-testid="a2a-card-resumen"
            className="space-y-1.5 border-t pt-3 text-[12px]"
            style={{ borderColor: pal.linea }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold" style={{ color: pal.tinta }}>
                {agentCard.name} · v{agentCard.version}
              </span>
              <span className="font-mono text-[11px]" style={{ color: pal.exito }}>
                /.well-known/agent-card.json · protocolVersion 1.0 ·{" "}
                {typeof agentCard.capabilities.nucleoRustCapacidades === "number"
                  ? agentCard.capabilities.nucleoRustCapacidades
                  : 12}{" "}
                cap. Rust
              </span>
            </div>
            <p style={{ color: pal.tintaSecundaria }}>{agentCard.description}</p>
            <div className="flex flex-wrap gap-3 font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
              {agentCard.supportedInterfaces.map((iface) => (
                <span key={`${iface.protocolBinding}-${iface.url}`}>
                  {iface.protocolBinding} {iface.protocolVersion} ({iface.url})
                </span>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 pt-1 text-[11.5px]" style={{ color: pal.tintaSecundaria }}>
              {agentCard.skills.map((sk) => (
                <span key={sk.id} className="font-mono">
                  #{sk.id}
                </span>
              ))}
            </div>
          </div>
        )}

        {mcpSalida && (
          <div className="border-t pt-3" style={{ borderColor: pal.linea }}>
            <div className="mb-1 flex items-center justify-between font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
              <span>MCP JSON-RPC 2.0 · {mcpMetodoActivo}</span>
              <span>{mcpSalida.error ? "error" : "ok"}</span>
            </div>
            <pre
              data-testid="mcp-consola-salida"
              className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed"
              style={{ color: pal.tintaSecundaria }}
            >
              {JSON.stringify(mcpSalida, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </section>
  );
}

export default PanelEsfuerzoYMcpA2a;
