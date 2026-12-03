// Esme v4 — Modal de Ajustes con 3 pestañas limpias:
// 1) Proveedores y Claves (Bóveda AES-256-GCM)  2) Apariencia (Obsidiana · Piedra · Marfil)  3) Gasto y Seguridad (+ enlace ?legado=1)
import { Check, KeyRound, Palette, ShieldCheck, Trash2, X } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { IconoCasa, type CasaIA } from "../../v3/IconosCasa";
import type { ClienteV4, EstadoProveedorV4, ProveedorNubeV4, ResumenGastoV4, TemaV4 } from "../cliente-v4";

export interface PropsModalAjustesV4 {
  readonly abierto: boolean;
  readonly pestanaInicial?: "proveedores" | "apariencia" | "gasto";
  readonly cliente: ClienteV4;
  readonly proveedores: readonly EstadoProveedorV4[];
  readonly gasto: ResumenGastoV4;
  readonly tema: TemaV4;
  readonly onCambiarTema: (t: TemaV4) => void;
  readonly onRefrescarEstado: () => Promise<void>;
  readonly onCerrar: () => void;
}

const TEMAS_V4: readonly { readonly id: TemaV4; readonly nombre: string; readonly desc: string; readonly bg: string; readonly acento: string }[] = [
  { id: "obsidiana", nombre: "Obsidiana", desc: "Mate oscuro de máxima nitidez (#09090B)", bg: "#09090B", acento: "#E8824A" },
  { id: "piedra", nombre: "Piedra", desc: "Oscuro cálido editorial (#181715)", bg: "#181715", acento: "#E8824A" },
  { id: "papel", nombre: "Marfil", desc: "Papel diurno sereno (#FAF9F6)", bg: "#FAF9F6", acento: "#C9622D" },
];

export function ModalAjustesV4({
  abierto,
  pestanaInicial = "proveedores",
  cliente,
  proveedores,
  gasto,
  tema,
  onCambiarTema,
  onRefrescarEstado,
  onCerrar,
}: PropsModalAjustesV4): React.JSX.Element | null {
  const [tab, setTab] = useState<"proveedores" | "apariencia" | "gasto">(pestanaInicial);
  const [clavesInput, setClavesInput] = useState<Readonly<Record<string, string>>>({});
  const [mensajesProv, setMensajesProv] = useState<Readonly<Record<string, { readonly ok: boolean; readonly texto: string }>>>({});
  const [ocupadoProv, setOcupadoProv] = useState<string | null>(null);
  const [limDiario, setLimDiario] = useState(String(gasto.limiteDiarioUsd));
  const [limMensual, setLimMensual] = useState(String(gasto.limiteMensualUsd));
  const [avisoGasto, setAvisoGasto] = useState<string | null>(null);

  useEffect(() => {
    if (abierto) {
      setTab(pestanaInicial);
      setLimDiario(String(gasto.limiteDiarioUsd));
      setLimMensual(String(gasto.limiteMensualUsd));
    }
  }, [abierto, pestanaInicial, gasto.limiteDiarioUsd, gasto.limiteMensualUsd]);

  useEffect(() => {
    if (!abierto) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCerrar(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [abierto, onCerrar]);

  if (!abierto) return null;

  const guardar = async (prov: ProveedorNubeV4) => {
    const val = (clavesInput[prov] ?? "").trim();
    if (!val) return;
    setOcupadoProv(prov);
    try {
      const r = await cliente.guardarClave(prov, val);
      setClavesInput((p) => ({ ...p, [prov]: "" }));
      setMensajesProv((p) => ({
        ...p,
        [prov]: {
          ok: r.ok,
          texto: r.ok ? `Guardada en bóveda cifrada (${r.huellaUltimos4 ? `••••${r.huellaUltimos4}` : "AES-256-GCM"}).` : (r.error ?? "No se pudo guardar."),
        },
      }));
      if (r.ok) await onRefrescarEstado();
    } finally {
      setOcupadoProv(null);
    }
  };

  const probar = async (prov: ProveedorNubeV4) => {
    setOcupadoProv(prov);
    try {
      const val = (clavesInput[prov] ?? "").trim() || undefined;
      const r = await cliente.probarClave(prov, val);
      setMensajesProv((p) => ({
        ...p,
        [prov]: { ok: r.ok, texto: r.ok ? `Conexión verificada (${r.latenciaMs} ms) · ${r.detalle}` : r.detalle },
      }));
    } finally {
      setOcupadoProv(null);
    }
  };

  const eliminar = async (prov: ProveedorNubeV4) => {
    setOcupadoProv(prov);
    try {
      const r = await cliente.eliminarClave(prov);
      setMensajesProv((p) => ({
        ...p,
        [prov]: { ok: r.ok, texto: r.ok ? "Clave eliminada de la bóveda." : (r.error ?? "No se pudo eliminar.") },
      }));
      if (r.ok) await onRefrescarEstado();
    } finally {
      setOcupadoProv(null);
    }
  };

  const guardarLimites = async (e: React.FormEvent) => {
    e.preventDefault();
    const d = Number(limDiario);
    const m = Number(limMensual);
    if (!Number.isFinite(d) || !Number.isFinite(m) || d <= 0 || m <= 0) {
      setAvisoGasto("Introduce límites numéricos mayores que 0.");
      return;
    }
    const r = await cliente.actualizarConfig({ limiteDiarioUsd: d, limiteMensualUsd: m });
    setAvisoGasto(r.ok ? "Límites de gasto actualizados." : (r.error ?? "No se pudo guardar la configuración."));
    if (r.ok) await onRefrescarEstado();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ajustes de Esme v4"
      data-testid="v4-modal-ajustes"
      onClick={(e) => { if (e.target === e.currentTarget) onCerrar(); }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <div
        className="v4-hairline-strong max-h-[86vh] w-full max-w-[660px] overflow-hidden rounded-2xl border"
        style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text)", boxShadow: "var(--v4-shadow)" }}
      >
        <div className="v4-hairline flex items-center justify-between border-b px-5 py-4">
          <h2 className="v4-serif text-[20px] font-medium">Ajustes</h2>
          <button type="button" aria-label="Cerrar ajustes" onClick={onCerrar} className="v4-btn rounded-lg p-1.5" style={{ color: "var(--v4-text-3)" }}>
            <X className="size-4" />
          </button>
        </div>

        {/* 3 pestañas limpias */}
        <div className="v4-hairline flex gap-1 border-b px-5 py-2">
          {(
            [
              ["proveedores", "Proveedores y Claves", KeyRound],
              ["apariencia", "Apariencia", Palette],
              ["gasto", "Gasto y Seguridad", ShieldCheck],
            ] as const
          ).map(([id, label, Icono]) => {
            const act = tab === id;
            return (
              <button
                key={id}
                type="button"
                data-testid={`v4-tab-${id}`}
                onClick={() => setTab(id)}
                className="v4-btn inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium"
                style={{
                  backgroundColor: act ? "var(--v4-active)" : "transparent",
                  color: act ? "var(--v4-text)" : "var(--v4-text-2)",
                }}
              >
                <Icono className="size-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className="v4-scroll max-h-[62vh] overflow-y-auto p-5">
          {tab === "proveedores" && (
            <div className="space-y-3">
              <p className="text-[12.5px]" style={{ color: "var(--v4-text-2)" }}>
                Tus claves API se cifran en disco con AES-256-GCM y nunca vuelven al navegador. Prioridad: Bóveda &gt; Entorno &gt; CLI oficial.
              </p>
              <div className="v4-hairline divide-y rounded-xl border">
                {proveedores.map((p) => {
                  const casa = p.proveedor as CasaIA;
                  const aviso = mensajesProv[p.proveedor];
                  const busy = ocupadoProv === p.proveedor;
                  return (
                    <div key={p.proveedor} data-testid={`v4-prov-${p.proveedor}`} className="space-y-2 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-[13px] font-medium">
                          <IconoCasa casa={casa} tamano={15} />
                          <span>{p.nombre}</span>
                        </span>
                        <span className="v4-mono text-[11px]" style={{ color: p.configurada ? "var(--v4-ok)" : "var(--v4-text-3)" }}>
                          {p.configurada ? `${p.origen}${p.huellaUltimos4 ? ` · ••••${p.huellaUltimos4}` : ""}` : "Sin conectar"}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="password"
                          autoComplete="off"
                          data-testid={`v4-input-clave-${p.proveedor}`}
                          aria-label={`Clave API ${p.nombre}`}
                          value={clavesInput[p.proveedor] ?? ""}
                          onChange={(e) => setClavesInput((prev) => ({ ...prev, [p.proveedor]: e.target.value }))}
                          placeholder="Pega tu clave API…"
                          className="v4-hairline-strong v4-mono min-w-[200px] flex-1 rounded-lg border bg-transparent px-2.5 py-1.5 text-[12px] outline-none"
                        />
                        {(() => {
                          const tieneClave = Boolean((clavesInput[p.proveedor] ?? "").trim());
                          return (
                            <button
                              type="button"
                              data-testid={`v4-guardar-clave-${p.proveedor}`}
                              disabled={busy || !tieneClave}
                              onClick={() => void guardar(p.proveedor)}
                              className="rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors disabled:cursor-not-allowed"
                              style={{
                                backgroundColor: tieneClave && !busy ? "var(--v4-accent)" : "var(--v4-surface-2)",
                                color: tieneClave && !busy ? "var(--v4-on-accent)" : "var(--v4-text-3)",
                              }}
                            >
                              Guardar
                            </button>
                          );
                        })()}
                        <button
                          type="button"
                          data-testid={`v4-probar-clave-${p.proveedor}`}
                          disabled={busy}
                          onClick={() => void probar(p.proveedor)}
                          className="v4-btn v4-hairline-strong rounded-lg border px-2.5 py-1.5 text-[12px]"
                        >
                          Probar
                        </button>
                        {p.configurada && p.origen === "boveda" && (
                          <button
                            type="button"
                            data-testid={`v4-eliminar-clave-${p.proveedor}`}
                            disabled={busy}
                            onClick={() => void eliminar(p.proveedor)}
                            aria-label={`Eliminar clave ${p.nombre}`}
                            className="v4-btn v4-hairline rounded-lg border p-1.5"
                            style={{ color: "var(--v4-danger)" }}
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </div>
                      {aviso && (
                        <p className="text-[11.5px]" style={{ color: aviso.ok ? "var(--v4-ok)" : "var(--v4-danger)" }}>
                          {aviso.texto}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === "apariencia" && (
            <div className="space-y-3">
              <p className="text-[12.5px]" style={{ color: "var(--v4-text-2)" }}>
                Tres superficies mate calibradas para lectura larga sin fatiga visual.
              </p>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {TEMAS_V4.map((t) => {
                  const sel = tema === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      data-testid={`v4-tema-${t.id}`}
                      aria-pressed={sel}
                      onClick={() => onCambiarTema(t.id)}
                      className="v4-btn flex flex-col justify-between gap-3 rounded-xl border p-3.5 text-left"
                      style={{
                        borderColor: sel ? "var(--v4-accent)" : "var(--v4-border)",
                        backgroundColor: sel ? "var(--v4-accent-soft)" : "var(--v4-surface-2)",
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="inline-flex size-7 items-center justify-center rounded-lg border" style={{ backgroundColor: t.bg, borderColor: "var(--v4-border-strong)" }}>
                          <span className="size-2.5 rounded-full" style={{ backgroundColor: t.acento }} />
                        </span>
                        {sel && <Check className="size-4" style={{ color: "var(--v4-accent)" }} />}
                      </div>
                      <div>
                        <span className="block text-[13px] font-semibold">{t.nombre}</span>
                        <span className="mt-0.5 block text-[11.5px]" style={{ color: "var(--v4-text-2)" }}>{t.desc}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {tab === "gasto" && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="v4-hairline rounded-xl border p-3.5" style={{ backgroundColor: "var(--v4-surface-2)" }}>
                  <span className="text-[11.5px]" style={{ color: "var(--v4-text-3)" }}>Gasto hoy</span>
                  <p className="v4-mono mt-1 text-[18px] font-semibold">
                    ${gasto.hoyUsd.toFixed(4)} <span className="text-[12px] font-normal" style={{ color: "var(--v4-text-3)" }}>/ ${gasto.limiteDiarioUsd}</span>
                  </p>
                </div>
                <div className="v4-hairline rounded-xl border p-3.5" style={{ backgroundColor: "var(--v4-surface-2)" }}>
                  <span className="text-[11.5px]" style={{ color: "var(--v4-text-3)" }}>Gasto este mes</span>
                  <p className="v4-mono mt-1 text-[18px] font-semibold">
                    ${gasto.mesUsd.toFixed(4)} <span className="text-[12px] font-normal" style={{ color: "var(--v4-text-3)" }}>/ ${gasto.limiteMensualUsd}</span>
                  </p>
                </div>
              </div>

              <form onSubmit={(e) => void guardarLimites(e)} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-[12px]">
                    <span style={{ color: "var(--v4-text-2)" }}>Tope diario (USD)</span>
                    <input type="number" step="0.5" min="0.5" value={limDiario} onChange={(e) => setLimDiario(e.target.value)} className="v4-hairline-strong v4-mono w-full rounded-lg border bg-transparent px-3 py-1.5 text-[13px] outline-none" />
                  </label>
                  <label className="space-y-1 text-[12px]">
                    <span style={{ color: "var(--v4-text-2)" }}>Tope mensual (USD)</span>
                    <input type="number" step="1" min="1" value={limMensual} onChange={(e) => setLimMensual(e.target.value)} className="v4-hairline-strong v4-mono w-full rounded-lg border bg-transparent px-3 py-1.5 text-[13px] outline-none" />
                  </label>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <button type="submit" data-testid="v4-guardar-limites" className="rounded-xl px-3.5 py-1.5 text-[12.5px] font-semibold" style={{ backgroundColor: "var(--v4-accent)", color: "var(--v4-on-accent)" }}>
                    Guardar límites
                  </button>
                  {avisoGasto && <span className="text-[12px]" style={{ color: "var(--v4-text-2)" }}>{avisoGasto}</span>}
                </div>
              </form>

              <div className="v4-hairline flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[12px]" style={{ color: "var(--v4-text-3)" }}>
                <span>Política activa: solo nube HTTPS verificada (sin carga local en tu computadora).</span>
                <a href="?legado=1" data-testid="v4-enlace-legado" className="underline underline-offset-2 hover:opacity-100" style={{ color: "var(--v4-text-2)" }}>
                  Abrir v3 clásica
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default ModalAjustesV4;
