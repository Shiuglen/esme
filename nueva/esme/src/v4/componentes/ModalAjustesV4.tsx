// Esme v4.1 — Modal de Ajustes con 4 pestañas limpias:
// 1) Proveedores y Claves (Bóveda AES-256-GCM)  2) Apariencia (3 superficies con preview real, 0 hex crudos)
// 3) Memoria Portable (compartida entre todos los modelos)  4) Gasto y Seguridad (+ enlace ?legado=1)
import { BookmarkCheck, Check, KeyRound, Palette, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { IconoCasa, type CasaIA } from "../../v3/IconosCasa";
import type {
  CategoriaMemoriaV4,
  ClienteV4,
  EstadoProveedorV4,
  MemoriaPortableV4,
  ProveedorNubeV4,
  ResumenGastoV4,
  TemaV4,
} from "../cliente-v4";

export type PestanaAjustesV4 = "proveedores" | "apariencia" | "memoria" | "gasto";

export interface PropsModalAjustesV4 {
  readonly abierto: boolean;
  readonly pestanaInicial?: PestanaAjustesV4;
  readonly cliente: ClienteV4;
  readonly proveedores: readonly EstadoProveedorV4[];
  readonly memorias?: readonly MemoriaPortableV4[];
  readonly gasto: ResumenGastoV4;
  readonly tema: TemaV4;
  readonly onCambiarTema: (t: TemaV4) => void;
  readonly onGuardarMemoria?: (contenido: string, categoria: CategoriaMemoriaV4) => Promise<boolean>;
  readonly onToggleMemoria?: (id: string, activa: boolean) => Promise<void>;
  readonly onEliminarMemoria?: (id: string) => Promise<void>;
  readonly onRefrescarEstado: () => Promise<void>;
  readonly onCerrar: () => void;
}

const TEMAS_V4: readonly {
  readonly id: TemaV4;
  readonly nombre: string;
  readonly desc: string;
  readonly bg: string;
  readonly sidebar: string;
  readonly surface: string;
  readonly acento: string;
}[] = [
  { id: "obsidiana", nombre: "Obsidiana", desc: "Grafito profundo de máxima nitidez nocturna", bg: "#07090C", sidebar: "#0B0E14", surface: "#11161F", acento: "#2DD4BF" },
  { id: "halftone", nombre: "Halftone", desc: "Microtrama oscura antifatiga para maratones", bg: "#050608", sidebar: "#080A0D", surface: "#0D1015", acento: "#2DD4BF" },
  { id: "piedra", nombre: "Piedra", desc: "Mineral neutro de bajo contraste sostenido", bg: "#131517", sidebar: "#0F1113", surface: "#1B1E22", acento: "#34D399" },
  { id: "papel", nombre: "Alabastro", desc: "Superficie arquitectónica clara para trabajo diurno", bg: "#F7F9FB", sidebar: "#EFF3F7", surface: "#FFFFFF", acento: "#0D9488" },
];

const ETIQUETA_ORIGEN: Readonly<Record<EstadoProveedorV4["origen"], string>> = {
  boveda: "Bóveda cifrada",
  entorno: "Entorno",
  cli: "CLI oficial",
  ninguno: "Sin conectar",
};

const CATEGORIAS_MEM: readonly { readonly id: CategoriaMemoriaV4; readonly label: string }[] = [
  { id: "decision", label: "Decisión" },
  { id: "preferencia", label: "Preferencia" },
  { id: "regla", label: "Regla" },
  { id: "hecho", label: "Hecho" },
];

export function ModalAjustesV4({
  abierto,
  pestanaInicial = "proveedores",
  cliente,
  proveedores,
  memorias = [],
  gasto,
  tema,
  onCambiarTema,
  onGuardarMemoria,
  onToggleMemoria,
  onEliminarMemoria,
  onRefrescarEstado,
  onCerrar,
}: PropsModalAjustesV4): React.JSX.Element | null {
  const [tab, setTab] = useState<PestanaAjustesV4>(pestanaInicial);
  const [clavesInput, setClavesInput] = useState<Readonly<Record<string, string>>>({});
  const [mensajesProv, setMensajesProv] = useState<Readonly<Record<string, { readonly ok: boolean; readonly texto: string }>>>({});
  const [ocupadoProv, setOcupadoProv] = useState<string | null>(null);
  const [limDiario, setLimDiario] = useState(String(gasto.limiteDiarioUsd));
  const [limMensual, setLimMensual] = useState(String(gasto.limiteMensualUsd));
  const [avisoGasto, setAvisoGasto] = useState<string | null>(null);
  const [nuevaMem, setNuevaMem] = useState("");
  const [catMem, setCatMem] = useState<CategoriaMemoriaV4>("preferencia");
  const [avisoMem, setAvisoMem] = useState<string | null>(null);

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

  const crearNotaMemoria = async (e: React.FormEvent) => {
    e.preventDefault();
    const txt = nuevaMem.trim();
    if (!txt || !onGuardarMemoria) return;
    const ok = await onGuardarMemoria(txt, catMem);
    if (ok) {
      setNuevaMem("");
      setAvisoMem("Nota guardada para todos tus modelos.");
    } else {
      setAvisoMem("No se pudo guardar la nota (evita claves o rutas privadas).");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ajustes de Esme"
      data-testid="v4-modal-ajustes"
      onClick={(e) => { if (e.target === e.currentTarget) onCerrar(); }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <div
        className="v4-hairline-strong max-h-[86vh] w-full max-w-[680px] overflow-hidden rounded-2xl border"
        style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text)", boxShadow: "var(--v4-shadow)" }}
      >
        <div className="v4-hairline flex items-center justify-between border-b px-5 py-4">
          <h2 className="v4-display text-[20px] font-medium">Ajustes</h2>
          <button type="button" aria-label="Cerrar ajustes" onClick={onCerrar} className="v4-btn rounded-lg p-1.5" style={{ color: "var(--v4-text-3)" }}>
            <X className="size-4" />
          </button>
        </div>

        {/* 4 pestañas limpias */}
        <div className="v4-hairline flex flex-wrap gap-1 border-b px-5 py-2">
          {(
            [
              ["proveedores", "Proveedores", KeyRound],
              ["apariencia", "Apariencia", Palette],
              ["memoria", `Memoria (${memorias.filter((x) => x.activa).length})`, BookmarkCheck],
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
              <p className="text-[12.5px] leading-relaxed" style={{ color: "var(--v4-text-2)" }}>
                Tus claves se cifran en disco (AES-256-GCM) y nunca regresan al navegador. Esme detecta automáticamente CLIs oficiales y variables de entorno.
              </p>
              <div className="space-y-2">
                {proveedores.map((p) => {
                  const casa = p.proveedor as CasaIA;
                  const aviso = mensajesProv[p.proveedor];
                  const busy = ocupadoProv === p.proveedor;
                  const tieneClave = Boolean((clavesInput[p.proveedor] ?? "").trim());
                  return (
                    <div
                      key={p.proveedor}
                      data-testid={`v4-prov-${p.proveedor}`}
                      className="v4-hairline space-y-2 rounded-xl border p-3"
                      style={{ backgroundColor: "var(--v4-bg)" }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-[13px] font-medium">
                          <IconoCasa casa={casa} tamano={15} />
                          <span>{p.nombre}</span>
                        </span>
                        <span
                          className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium"
                          style={{
                            backgroundColor: p.configurada ? "var(--v4-accent-soft)" : "var(--v4-surface-2)",
                            color: p.configurada ? "var(--v4-accent-text)" : "var(--v4-text-3)",
                          }}
                        >
                          <span className="size-1.5 rounded-full" style={{ backgroundColor: p.configurada ? "var(--v4-ok)" : "var(--v4-text-3)" }} />
                          <span>
                            {ETIQUETA_ORIGEN[p.origen]}
                            {p.configurada && p.huellaUltimos4 ? ` · ••••${p.huellaUltimos4}` : ""}
                          </span>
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
                          placeholder={p.configurada ? "Reemplazar clave cifrada…" : "Pega tu clave API…"}
                          className="v4-hairline-strong v4-mono min-w-[200px] flex-1 rounded-lg border px-2.5 py-1.5 text-[12px] outline-none"
                          style={{ backgroundColor: "var(--v4-surface)" }}
                        />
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
                Cuatro superficies calibradas de precisión óptica (incluida microtrama Halftone antifatiga).
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {TEMAS_V4.map((t) => {
                  const sel = tema === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      data-testid={`v4-tema-${t.id}`}
                      aria-pressed={sel}
                      onClick={() => onCambiarTema(t.id)}
                      className="v4-btn flex flex-col justify-between gap-3 rounded-xl border p-3 text-left"
                      style={{
                        borderColor: sel ? "var(--v4-accent)" : "var(--v4-border)",
                        backgroundColor: sel ? "var(--v4-accent-soft)" : "var(--v4-surface-2)",
                      }}
                    >
                      {/* Mini-preview arquitectónica de 3 capas */}
                      <div
                        className="flex h-14 w-full overflow-hidden rounded-lg border"
                        style={{ backgroundColor: t.bg, borderColor: "var(--v4-border-strong)" }}
                      >
                        <div className="w-6 border-r" style={{ backgroundColor: t.sidebar, borderColor: "rgba(128,128,128,0.18)" }} />
                        <div className="flex flex-1 flex-col justify-end gap-1.5 p-2">
                          <div className="h-1.5 w-10 rounded-full" style={{ backgroundColor: t.acento }} />
                          <div className="h-4 w-full rounded border" style={{ backgroundColor: t.surface, borderColor: "rgba(128,128,128,0.2)" }} />
                        </div>
                      </div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="block text-[13px] font-semibold">{t.nombre}</span>
                          <span className="mt-0.5 block text-[11.5px] leading-snug" style={{ color: "var(--v4-text-2)" }}>{t.desc}</span>
                        </div>
                        {sel && <Check className="mt-0.5 size-4 shrink-0" style={{ color: "var(--v4-accent)" }} />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {tab === "memoria" && (
            <div data-testid="v4-panel-memoria" className="space-y-4">
              <p className="text-[12.5px] leading-relaxed" style={{ color: "var(--v4-text-2)" }}>
                Tu memoria portable pertenece a tu equipo y se comparte automáticamente al cambiar entre Claude, GPT, Gemini, Grok o DeepSeek.
              </p>

              {onGuardarMemoria && (
                <form onSubmit={(e) => void crearNotaMemoria(e)} className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {CATEGORIAS_MEM.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCatMem(c.id)}
                        className="rounded-lg border px-2.5 py-1 text-[11.5px] font-medium"
                        style={{
                          borderColor: catMem === c.id ? "var(--v4-accent)" : "var(--v4-border)",
                          backgroundColor: catMem === c.id ? "var(--v4-accent-soft)" : "transparent",
                          color: catMem === c.id ? "var(--v4-accent-text)" : "var(--v4-text-2)",
                        }}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      data-testid="v4-memoria-input"
                      aria-label="Nueva nota de memoria portable"
                      value={nuevaMem}
                      onChange={(e) => setNuevaMem(e.target.value)}
                      placeholder="Ej. Responde siempre con montos en USD y tablas concisas…"
                      className="v4-hairline-strong flex-1 rounded-lg border bg-transparent px-3 py-1.5 text-[12.5px] outline-none"
                    />
                    <button
                      type="submit"
                      data-testid="v4-memoria-guardar"
                      disabled={!nuevaMem.trim()}
                      className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[12px] font-semibold disabled:opacity-40"
                      style={{ backgroundColor: "var(--v4-accent)", color: "var(--v4-on-accent)" }}
                    >
                      <Plus className="size-3.5" />
                      <span>Añadir</span>
                    </button>
                  </div>
                  {avisoMem && <p className="text-[11.5px]" style={{ color: "var(--v4-accent-text)" }}>{avisoMem}</p>}
                </form>
              )}

              {memorias.length === 0 ? (
                <div className="v4-hairline rounded-xl border p-4 text-center text-[12.5px]" style={{ color: "var(--v4-text-3)" }}>
                  Aún no has guardado notas portables. Puedes añadir una arriba o pulsar «Fijar» en cualquier respuesta.
                </div>
              ) : (
                <div className="space-y-2">
                  {memorias.map((m) => (
                    <div
                      key={m.id}
                      data-testid={`v4-memoria-item-${m.id}`}
                      className="v4-hairline flex items-start justify-between gap-3 rounded-xl border p-3"
                      style={{ backgroundColor: "var(--v4-bg)", opacity: m.activa ? 1 : 0.6 }}
                    >
                      <div className="min-w-0 space-y-1">
                        <span className="inline-block rounded px-1.5 py-0.5 text-[10.5px] font-medium" style={{ backgroundColor: "var(--v4-accent-soft)", color: "var(--v4-accent-text)" }}>
                          {CATEGORIAS_MEM.find((c) => c.id === m.categoria)?.label ?? m.categoria}
                        </span>
                        <p className="text-[12.5px] leading-snug">{m.contenido}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {onToggleMemoria && (
                          <button
                            type="button"
                            data-testid={`v4-memoria-toggle-${m.id}`}
                            onClick={() => void onToggleMemoria(m.id, !m.activa)}
                            className="v4-btn v4-hairline rounded-lg border px-2 py-1 text-[11px]"
                            style={{ color: m.activa ? "var(--v4-ok)" : "var(--v4-text-3)" }}
                          >
                            {m.activa ? "Activa" : "Pausada"}
                          </button>
                        )}
                        {onEliminarMemoria && (
                          <button
                            type="button"
                            data-testid={`v4-memoria-eliminar-${m.id}`}
                            aria-label="Eliminar nota de memoria"
                            onClick={() => void onEliminarMemoria(m.id)}
                            className="v4-btn v4-hairline rounded-lg border p-1.5"
                            style={{ color: "var(--v4-danger)" }}
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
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
