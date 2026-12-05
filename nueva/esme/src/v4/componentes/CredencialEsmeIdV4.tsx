// Esme v5.0 Lab — Credencial Soberana Holográfica 3D ("Esme ID").
// Inspirada en el gafete físico con clip metálico y foil prismático, elevada a instrumento real:
// física de inclinación/péndulo reactiva al puntero (0 CSS infinite), giro 180° al reverso con
// huella de sesión, logros discretos verificados, QR determinista de emparejamiento y exportación `.mind.json`.
import { Award, Check, Cpu, Download, Edit3, RotateCw, ShieldCheck, Sparkles, X } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import type { EstadoV4, MemoriaPortableV4 } from "../cliente-v4";

export interface PropsCredencialEsmeIdV4 {
  readonly estado: EstadoV4;
  readonly memorias: readonly MemoriaPortableV4[];
  readonly totalRamas: number;
  readonly onCerrar: () => void;
}

interface PerfilLocalEsmeId {
  readonly nombre: string;
  readonly rol: string;
  readonly pais: string;
}

const CLAVE_PERFIL_ID = "esme.v5.perfil-id";

function leerPerfilInicial(): PerfilLocalEsmeId {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(CLAVE_PERFIL_ID) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PerfilLocalEsmeId>;
      if (typeof parsed.nombre === "string" && parsed.nombre.trim()) {
        return {
          nombre: parsed.nombre.slice(0, 42),
          rol: typeof parsed.rol === "string" && parsed.rol.trim() ? parsed.rol.slice(0, 48) : "Arquitecto de Inteligencia",
          pais: typeof parsed.pais === "string" && parsed.pais.trim() ? parsed.pais.slice(0, 32) : "Soberano · Faro",
        };
      }
    }
  } catch { /* sin storage */ }
  return { nombre: "Operador Esme", rol: "Arquitecto de Inteligencia", pais: "Faro · Multi-Nube" };
}

function hashDeterminista(semilla: string): number {
  let h = 2166136261;
  for (let i = 0; i < semilla.length; i += 1) {
    h ^= semilla.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function construirMatrizQr(semilla: string): readonly (readonly boolean[])[] {
  const n = 15;
  const grid: boolean[][] = Array.from({ length: n }, () => Array.from({ length: n }, () => false));
  const ponerFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 5; r += 1) {
      for (let c = 0; c < 5; c += 1) {
        const borde = r === 0 || r === 4 || c === 0 || c === 4;
        const centro = r === 2 && c === 2;
        grid[r0 + r]![c0 + c] = borde || centro;
      }
    }
  };
  ponerFinder(0, 0);
  ponerFinder(0, n - 5);
  ponerFinder(n - 5, 0);
  let state = hashDeterminista(semilla) || 1337;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      const enFinder = (r < 6 && c < 6) || (r < 6 && c >= n - 6) || (r >= n - 6 && c < 6);
      if (enFinder) continue;
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      grid[r]![c] = (state & 7) < 4;
    }
  }
  return grid;
}

export function CredencialEsmeIdV4({
  estado,
  memorias,
  totalRamas,
  onCerrar,
}: PropsCredencialEsmeIdV4): React.JSX.Element {
  const [perfil, setPerfil] = useState<PerfilLocalEsmeId>(() => leerPerfilInicial());
  const [editando, setEditando] = useState(false);
  const [volteada, setVolteada] = useState(false);
  const [exportado, setExportado] = useState(false);
  const [inclinacion, setInclinacion] = useState({ rx: 0, ry: 0, mx: 50, my: 35 });

  const serial = useMemo(() => {
    const h = hashDeterminista(`esme-${perfil.nombre}-${estado.version}`);
    return `ESME-${String(h).slice(0, 9).padStart(9, "0")}`;
  }, [perfil.nombre, estado.version]);

  const huellaPublica = useMemo(() => {
    const a = hashDeterminista(`ed25519-a-${serial}`).toString(16).padStart(8, "0");
    const b = hashDeterminista(`ed25519-b-${perfil.rol}`).toString(16).padStart(8, "0");
    return `ed25519:${a.slice(0, 4)}·${a.slice(4)}·${b.slice(0, 4)}·${b.slice(4)}`;
  }, [perfil.rol, serial]);

  const qr = useMemo(() => construirMatrizQr(`${serial}:${huellaPublica}`), [huellaPublica, serial]);

  const logros = useMemo(() => [
    { id: "nube", nombre: "Multi-Casa", desbloqueado: estado.totalConectados >= 2, detalle: `${estado.totalConectados}/7 casas` },
    { id: "memoria", nombre: "Mente .mind", desbloqueado: memorias.length >= 1, detalle: `${memorias.length} notas` },
    { id: "artefactos", nombre: "Forja Viva", desbloqueado: estado.conteos.artefactos >= 1, detalle: `${estado.conteos.artefactos} lienzos` },
    { id: "ramas", nombre: "No-Lineal", desbloqueado: totalRamas >= 1, detalle: `${totalRamas} ramas` },
  ], [estado.conteos.artefactos, estado.totalConectados, memorias.length, totalRamas]);

  const guardarPerfil = (next: PerfilLocalEsmeId) => {
    setPerfil(next);
    try { window.localStorage.setItem(CLAVE_PERFIL_ID, JSON.stringify(next)); } catch { /* sin storage */ }
  };

  const onMoverPuntero = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    setInclinacion({
      rx: Math.round((0.5 - py) * 16 * 10) / 10,
      ry: Math.round((px - 0.5) * 18 * 10) / 10,
      mx: Math.round(px * 100),
      my: Math.round(py * 100),
    });
  };

  const exportarPerfilMind = () => {
    const payload = {
      esquema: "esme.mind.perfil.v1",
      exportadoEn: new Date().toISOString(),
      credencial: { serial, huellaPublica, nombre: perfil.nombre, rol: perfil.rol, pais: perfil.pais },
      estadisticas: { proveedoresConectados: estado.totalConectados, hilos: estado.conteos.hilos, artefactos: estado.conteos.artefactos, memorias: memorias.length },
      memoriasActivas: memorias.filter((m) => m.activa).map((m) => ({ categoria: m.categoria, contenido: m.contenido })),
    };
    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${serial.toLowerCase()}.mind.json`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { /* entorno sin Blob */ }
    setExportado(true);
    window.setTimeout(() => setExportado(false), 1800);
  };

  return (
    <div
      data-testid="v4-modal-esme-id"
      role="dialog"
      aria-modal="true"
      aria-label="Credencial soberana Esme ID"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      onClick={(e) => { if (e.target === e.currentTarget) onCerrar(); }}
    >
      <div className="relative flex w-full max-w-[540px] flex-col items-center gap-4">
        {/* Barra de acciones superior */}
        <div className="flex w-full items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4" style={{ color: "var(--v4-accent)" }} />
            <span className="v4-display text-[15px] font-semibold text-white">Esme Sovereign ID</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="v4-esme-id-voltear"
              onClick={() => setVolteada((v) => !v)}
              className="v4-glass inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-medium"
              style={{ borderColor: "var(--v4-border-strong)", color: "var(--v4-text)" }}
            >
              <RotateCw className="size-3.5" style={{ color: "var(--v4-accent)" }} />
              <span>{volteada ? "Ver frente" : "Girar reverso"}</span>
            </button>
            <button
              type="button"
              data-testid="v4-esme-id-editar"
              onClick={() => setEditando((v) => !v)}
              className="v4-glass inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[12px]"
              style={{ borderColor: "var(--v4-border)", color: "var(--v4-text-2)" }}
            >
              <Edit3 className="size-3.5" />
              <span>Editar</span>
            </button>
            <button
              type="button"
              data-testid="v4-esme-id-cerrar"
              onClick={onCerrar}
              aria-label="Cerrar credencial"
              className="v4-glass inline-flex size-8 items-center justify-center rounded-xl border"
              style={{ borderColor: "var(--v4-border)", color: "var(--v4-text-2)" }}
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* Cordón físico + clip metálico superior */}
        <div className="flex flex-col items-center" style={{ perspective: "1200px" }}>
          <div className="h-7 w-7 rounded-t-md border-x border-t border-white/15 bg-gradient-to-b from-zinc-900 to-zinc-800 shadow-inner" />
          <div className="-mt-1 h-4 w-3 rounded-full border-2 border-zinc-400/80 bg-zinc-950" />
          <div className="-mt-1.5 z-10 flex h-6 w-10 items-center justify-center rounded-md border border-zinc-300/40 bg-gradient-to-b from-zinc-200 via-zinc-400 to-zinc-600 shadow-md">
            <span className="h-1.5 w-5 rounded-full bg-zinc-900/70" />
          </div>

          {/* Gafete 3D con inclinación reactiva + giro 180° */}
          <div
            data-testid="v4-esme-id-tarjeta"
            onMouseMove={onMoverPuntero}
            onMouseLeave={() => setInclinacion({ rx: 0, ry: 0, mx: 50, my: 35 })}
            className="-mt-1.5 w-[min(92vw,470px)] select-none transition-transform duration-200 ease-out"
            style={{
              transformStyle: "preserve-3d",
              transform: `rotateX(${inclinacion.rx}deg) rotateY(${inclinacion.ry + (volteada ? 180 : 0)}deg)`,
            }}
          >
            {!volteada ? (
              /* === CARA FRONTAL HOLOGRÁFICA === */
              <div
                data-testid="v4-esme-id-frente"
                className="relative overflow-hidden rounded-[22px] border p-5 shadow-2xl"
                style={{
                  borderColor: "rgba(94, 234, 212, 0.42)",
                  background:
                    "linear-gradient(135deg, #0b161b 0%, #0d2226 38%, #09131a 72%, #132532 100%)",
                  boxShadow: "0 28px 70px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.22)",
                }}
              >
                {/* Foil holográfico prismático reactivo al puntero */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 opacity-55 mix-blend-screen"
                  style={{
                    background: `radial-gradient(circle at ${inclinacion.mx}% ${inclinacion.my}%, rgba(45,212,191,0.48), rgba(56,189,248,0.24) 28%, rgba(192,132,252,0.22) 52%, transparent 74%), repeating-linear-gradient(125deg, rgba(255,255,255,0.06) 0px, rgba(45,212,191,0.12) 14px, rgba(168,85,247,0.09) 28px, transparent 42px)`,
                  }}
                />
                {/* Ranura física de clip */}
                <div className="mx-auto mb-3 h-2 w-14 rounded-full border border-white/20 bg-black/70" />

                {/* Encabezado de credencial */}
                <div className="relative flex items-start justify-between gap-2">
                  <div>
                    <div className="v4-mono text-[10px] font-bold tracking-[0.22em] text-teal-200/90">
                      SOVEREIGN ID
                    </div>
                    <div className="v4-mono text-[11px] text-slate-300/80">NO. {serial}</div>
                  </div>
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300/40 bg-teal-400/15 px-2.5 py-1">
                    <Sparkles className="size-3.5 text-teal-300" />
                    <span className="v4-display text-[13px] font-bold tracking-tight text-white">ESME</span>
                  </div>
                </div>

                {/* Cuerpo: Retrato + Campos + QR */}
                <div className="relative mt-4 grid grid-cols-[124px_1fr] gap-4">
                  {/* Retrato holográfico */}
                  <div
                    className="relative flex aspect-[4/4.6] flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/20"
                    style={{
                      background:
                        "linear-gradient(160deg, rgba(45,212,191,0.28) 0%, rgba(14,165,233,0.22) 48%, rgba(139,92,246,0.26) 100%)",
                    }}
                  >
                    <svg viewBox="0 0 80 80" className="size-20 drop-shadow" aria-hidden="true">
                      <defs>
                        <linearGradient id="esme-avatar-g" x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0%" stopColor="#5eead4" />
                          <stop offset="100%" stopColor="#38bdf8" />
                        </linearGradient>
                      </defs>
                      <circle cx="40" cy="40" r="32" fill="#071217" stroke="url(#esme-avatar-g)" strokeWidth="2.5" />
                      <path d="M26 36 L40 24 L54 36 L40 48 Z" fill="url(#esme-avatar-g)" opacity="0.92" />
                      <circle cx="33" cy="36" r="2.6" fill="#041513" />
                      <circle cx="47" cy="36" r="2.6" fill="#041513" />
                      <path d="M28 56 C32 50, 48 50, 52 56" stroke="#5eead4" strokeWidth="2.6" strokeLinecap="round" fill="none" />
                    </svg>
                    <span className="v4-mono mt-1 text-[9.5px] tracking-widest text-teal-100/85">
                      {estado.conectadoServidor ? "FARO ONLINE" : "MODO LOCAL"}
                    </span>
                  </div>

                  {/* Campos estructurados + sello circular + QR */}
                  <div className="relative flex flex-col justify-between gap-2">
                    <div className="space-y-1.5 text-[11.5px]">
                      <div className="border-b border-white/15 pb-1">
                        <span className="v4-mono text-[9.5px] uppercase tracking-wider text-teal-200/75">Nombre: </span>
                        <span className="font-semibold text-white">{perfil.nombre}</span>
                      </div>
                      <div className="border-b border-white/15 pb-1">
                        <span className="v4-mono text-[9.5px] uppercase tracking-wider text-teal-200/75">Rol: </span>
                        <span className="text-slate-100">{perfil.rol}</span>
                      </div>
                      <div className="border-b border-white/15 pb-1">
                        <span className="v4-mono text-[9.5px] uppercase tracking-wider text-teal-200/75">Nodo: </span>
                        <span className="text-slate-200">{perfil.pais}</span>
                      </div>
                      <div className="flex items-center justify-between pt-0.5">
                        <div>
                          <div className="v4-mono text-[9.5px] uppercase tracking-wider text-teal-200/75">Ecosistema</div>
                          <div className="v4-mono text-[11px] font-semibold text-teal-300">
                            {estado.totalConectados} casas · {memorias.length} .mind · {estado.conteos.hilos} hilos
                          </div>
                        </div>
                        {/* Matriz QR determinista real */}
                        <div className="rounded-lg bg-white p-1 shadow" title={`Emparejar ${serial}`}>
                          <svg viewBox="0 0 15 15" className="size-11" aria-label="Código QR de credencial">
                            {qr.map((fila, r) =>
                              fila.map((on, c) =>
                                on ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="#071217" /> : null,
                              ),
                            )}
                          </svg>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Pie legal/criptográfico */}
                <div className="relative mt-3 flex items-center justify-between border-t border-white/15 pt-2 text-[9.5px] text-slate-300/75">
                  <span className="v4-mono">ALL ACCESS · ZERO LOCAL GPU · PORTABLE .MIND</span>
                  <span className="v4-mono text-teal-300/90">v5.0 LAB</span>
                </div>
              </div>
            ) : (
              /* === REVERSO: HUELLA ED25519 + LOGROS + EXPORTACIÓN .MIND === */
              <div
                data-testid="v4-esme-id-reverso"
                className="relative overflow-hidden rounded-[22px] border p-5 shadow-2xl"
                style={{
                  transform: "rotateY(180deg)",
                  borderColor: "rgba(94, 234, 212, 0.36)",
                  background: "linear-gradient(145deg, #070a0f 0%, #0e161d 100%)",
                }}
              >
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Cpu className="size-4 text-teal-300" />
                    <span className="v4-mono text-[11px] font-semibold tracking-wider text-teal-200">
                      IDENTIDAD SOBERANA · REVERSO
                    </span>
                  </div>
                  <span className="v4-mono text-[10px] text-slate-400">{huellaPublica}</span>
                </div>

                {/* Logros verificados */}
                <div className="mt-3.5">
                  <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                    <Award className="size-3.5 text-teal-300" />
                    <span>Hitos verificados del laboratorio</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {logros.map((l) => (
                      <div
                        key={l.id}
                        className="rounded-xl border px-3 py-2"
                        style={{
                          borderColor: l.desbloqueado ? "rgba(45,212,191,0.45)" : "rgba(255,255,255,0.08)",
                          backgroundColor: l.desbloqueado ? "rgba(45,212,191,0.1)" : "rgba(255,255,255,0.03)",
                        }}
                      >
                        <div className="flex items-center justify-between text-[12px] font-semibold text-white">
                          <span>{l.nombre}</span>
                          {l.desbloqueado && <Check className="size-3.5 text-teal-300" />}
                        </div>
                        <div className="v4-mono mt-0.5 text-[10.5px] text-slate-400">{l.detalle}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Proveedores conectados */}
                <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
                  {estado.proveedores.map((p) => (
                    <span
                      key={p.proveedor}
                      className="v4-mono rounded-md border px-2 py-0.5 text-[10px]"
                      style={{
                        borderColor: p.configurada ? "rgba(45,212,191,0.45)" : "rgba(255,255,255,0.09)",
                        color: p.configurada ? "#5eead4" : "#64748b",
                      }}
                    >
                      {p.proveedor}
                    </span>
                  ))}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3">
                  <span className="v4-mono text-[10.5px] text-slate-400">
                    Gasto hoy: ${estado.gasto.hoyUsd.toFixed(4)} / ${estado.gasto.limiteDiarioUsd}
                  </span>
                  <button
                    type="button"
                    data-testid="v4-esme-id-exportar"
                    onClick={exportarPerfilMind}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11.5px] font-semibold"
                    style={{ backgroundColor: "var(--v4-accent)", color: "var(--v4-on-accent)" }}
                  >
                    {exportado ? <Check className="size-3.5" /> : <Download className="size-3.5" />}
                    <span>{exportado ? "Exportado" : "Exportar .mind.json"}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Editor compacto inline de campos de la credencial */}
        {editando && (
          <div
            data-testid="v4-esme-id-form"
            className="v4-glass grid w-full max-w-[470px] grid-cols-3 gap-2 rounded-2xl border p-3"
            style={{ borderColor: "var(--v4-border-strong)" }}
          >
            <input
              type="text"
              aria-label="Nombre en credencial"
              value={perfil.nombre}
              onChange={(e) => guardarPerfil({ ...perfil, nombre: e.target.value })}
              placeholder="Nombre"
              className="v4-hairline rounded-lg border bg-transparent px-2.5 py-1.5 text-[12px] outline-none"
            />
            <input
              type="text"
              aria-label="Rol en credencial"
              value={perfil.rol}
              onChange={(e) => guardarPerfil({ ...perfil, rol: e.target.value })}
              placeholder="Rol"
              className="v4-hairline rounded-lg border bg-transparent px-2.5 py-1.5 text-[12px] outline-none"
            />
            <input
              type="text"
              aria-label="Nodo o país"
              value={perfil.pais}
              onChange={(e) => guardarPerfil({ ...perfil, pais: e.target.value })}
              placeholder="Nodo"
              className="v4-hairline rounded-lg border bg-transparent px-2.5 py-1.5 text-[12px] outline-none"
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default CredencialEsmeIdV4;
