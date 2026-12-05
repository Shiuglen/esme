// Esme v5.1 Craft — Credencial Soberana Holográfica 3D ("Esme ID").
// Fidelidad física real: policarbonato laminado iridiscente luminoso colgado de clip metálico cepillado,
// tinta negra de alto contraste sobre foil prismático, sello circular en marca de agua, QR nítido,
// inclinación 3D reactiva al puntero (0 CSS infinite) y reverso en titanio cepillado con chip y .mind.json.
import { Award, Check, Download, Edit3, RotateCw, X } from "lucide-react";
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
          rol: typeof parsed.rol === "string" && parsed.rol.trim() ? parsed.rol.slice(0, 48) : "Architect & Founder",
          pais: typeof parsed.pais === "string" && parsed.pais.trim() ? parsed.pais.slice(0, 32) : "AZARK · Sovereign",
        };
      }
    }
  } catch { /* sin storage */ }
  return { nombre: "Operador", rol: "Architect & Founder", pais: "AZARK · Sovereign" };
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
  const n = 17;
  const grid: boolean[][] = Array.from({ length: n }, () => Array.from({ length: n }, () => false));
  const ponerFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 5; r += 1) {
      for (let c = 0; c < 5; c += 1) {
        grid[r0 + r]![c0 + c] = r === 0 || r === 4 || c === 0 || c === 4 || (r === 2 && c === 2);
      }
    }
  };
  ponerFinder(0, 0);
  ponerFinder(0, n - 5);
  ponerFinder(n - 5, 0);
  let state = hashDeterminista(semilla) || 1337;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if ((r < 6 && c < 6) || (r < 6 && c >= n - 6) || (r >= n - 6 && c < 6)) continue;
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
  const [inclinacion, setInclinacion] = useState({ rx: 2, ry: -4, mx: 62, my: 32 });

  const serial = useMemo(() => {
    const h = hashDeterminista(`esme-${perfil.nombre}-${estado.version}`);
    return String(h).slice(0, 9).padStart(9, "0");
  }, [perfil.nombre, estado.version]);

  const huellaPublica = useMemo(() => {
    const a = hashDeterminista(`ed25519-a-${serial}`).toString(16).padStart(8, "0");
    const b = hashDeterminista(`ed25519-b-${perfil.rol}`).toString(16).padStart(8, "0");
    return `ed25519:${a.slice(0, 4)}·${a.slice(4)}·${b.slice(0, 4)}·${b.slice(4)}`;
  }, [perfil.rol, serial]);

  const qr = useMemo(() => construirMatrizQr(`${serial}:${huellaPublica}`), [huellaPublica, serial]);

  const logros = useMemo(() => [
    { id: "nube", nombre: "Multi-Casa", desbloqueado: estado.totalConectados >= 2, detalle: `${estado.totalConectados}/7 conectadas` },
    { id: "memoria", nombre: "Memoria .mind", desbloqueado: memorias.length >= 1, detalle: `${memorias.length} notas` },
    { id: "artefactos", nombre: "Forja Viva", desbloqueado: estado.conteos.artefactos >= 1, detalle: `${estado.conteos.artefactos} artefactos` },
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
      rx: Math.round((0.5 - py) * 14 * 10) / 10,
      ry: Math.round((px - 0.5) * 16 * 10) / 10,
      mx: Math.round(px * 100),
      my: Math.round(py * 100),
    });
  };

  const exportarPerfilMind = () => {
    const payload = {
      esquema: "esme.mind.perfil.v1",
      exportadoEn: new Date().toISOString(),
      credencial: { serial: `ESME-${serial}`, huellaPublica, nombre: perfil.nombre, rol: perfil.rol, nodo: perfil.pais },
      estadisticas: { proveedoresConectados: estado.totalConectados, hilos: estado.conteos.hilos, artefactos: estado.conteos.artefactos, memorias: memorias.length },
      memoriasActivas: memorias.filter((m) => m.activa).map((m) => ({ categoria: m.categoria, contenido: m.contenido })),
    };
    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `esme-${serial}.mind.json`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { /* sin Blob */ }
    setExportado(true);
    window.setTimeout(() => setExportado(false), 1800);
  };

  const fechaAlta = "05/12/2026";

  return (
    <div
      data-testid="v4-modal-esme-id"
      role="dialog"
      aria-modal="true"
      aria-label="Credencial soberana Esme ID"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: "rgba(3, 4, 6, 0.86)", backdropFilter: "blur(14px)" }}
      onClick={(e) => { if (e.target === e.currentTarget) onCerrar(); }}
    >
      {/* Escenario de estudio fotográfico oscuro para hacer lucir el policarbonato holográfico */}
      <div
        className="relative flex w-full max-w-[600px] flex-col items-center gap-5 overflow-hidden rounded-[28px] border px-6 pt-5 pb-7"
        style={{
          borderColor: "rgba(255,255,255,0.1)",
          background: "radial-gradient(70% 55% at 50% 30%, #16181e 0%, #07080a 64%, #030405 100%)",
          boxShadow: "0 36px 90px rgba(0, 0, 0, 0.85)",
        }}
      >
        {/* Controles discretos en esquina superior derecha */}
        <div className="flex w-full items-center justify-end gap-1.5">
          <button
            type="button"
            data-testid="v4-esme-id-voltear"
            onClick={() => setVolteada((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-medium text-zinc-200 transition-colors hover:bg-white/10"
            style={{ borderColor: "rgba(255,255,255,0.14)", backgroundColor: "rgba(255,255,255,0.05)" }}
          >
            <RotateCw className="size-3" />
            <span>{volteada ? "Frente" : "Reverso"}</span>
          </button>
          <button
            type="button"
            data-testid="v4-esme-id-editar"
            onClick={() => setEditando((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] text-zinc-300 transition-colors hover:bg-white/10"
            style={{ borderColor: "rgba(255,255,255,0.12)", backgroundColor: "rgba(255,255,255,0.04)" }}
          >
            <Edit3 className="size-3" />
            <span>Editar</span>
          </button>
          <button
            type="button"
            data-testid="v4-esme-id-cerrar"
            onClick={onCerrar}
            aria-label="Cerrar credencial"
            className="inline-flex size-7 items-center justify-center rounded-full border text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
            style={{ borderColor: "rgba(255,255,255,0.12)" }}
          >
            <X className="size-3.5" />
          </button>
        </div>

        {/* Cordón físico tejido + aro metálico + pinza cepillada que muerde la tarjeta */}
        <div className="-mt-6 flex flex-col items-center" style={{ perspective: "1300px" }}>
          <div
            aria-hidden="true"
            className="h-11 w-9"
            style={{
              background: "linear-gradient(90deg, #101114 0%, #272a30 35%, #16181d 65%, #0b0c0e 100%)",
              boxShadow: "inset 0 0 8px rgba(0,0,0,0.7)",
            }}
          />
          <div
            aria-hidden="true"
            className="-mt-1 h-4 w-5 rounded-full border-[2.5px] border-zinc-300/80"
            style={{ boxShadow: "0 2px 6px rgba(0,0,0,0.65)" }}
          />
          {/* Clip metálico cepillado realista */}
          <div
            aria-hidden="true"
            className="-mt-1.5 z-20 flex h-8 w-11 flex-col items-center justify-center rounded-[5px] border"
            style={{
              borderColor: "rgba(255,255,255,0.55)",
              background: "linear-gradient(180deg, #f4f6f8 0%, #cbd1d8 28%, #8f969f 62%, #d8dde3 100%)",
              boxShadow: "0 8px 18px rgba(0,0,0,0.6), inset 0 1px 1px rgba(255,255,255,0.9)",
            }}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-zinc-700/85 shadow-inner" />
            <span className="mt-1 h-[2px] w-7 rounded-full bg-zinc-500/70" />
          </div>

          {/* Gafete 3D suspendido */}
          <div
            data-testid="v4-esme-id-tarjeta"
            onMouseMove={onMoverPuntero}
            onMouseLeave={() => setInclinacion({ rx: 2, ry: -4, mx: 62, my: 32 })}
            className="-mt-3 w-[min(88vw,492px)] select-none transition-transform duration-200 ease-out"
            style={{
              transformStyle: "preserve-3d",
              transform: `rotateX(${inclinacion.rx}deg) rotateY(${inclinacion.ry + (volteada ? 180 : 0)}deg)`,
            }}
          >
            {!volteada ? (
              /* === CARA FRONTAL: POLICARBONATO HOLOGRÁFICO IRIDISCENTE LUMINOSO (TINTA OSCURA SOBRE FOIL) === */
              <div
                data-testid="v4-esme-id-frente"
                className="relative overflow-hidden rounded-[20px] border p-5"
                style={{
                  borderColor: "rgba(255,255,255,0.68)",
                  background:
                    "linear-gradient(128deg, #b8d8d5 0%, #d9efe3 18%, #f3e4b9 33%, #b7e9de 52%, #c9d7f8 71%, #e6c9f2 86%, #bddfd9 100%)",
                  boxShadow:
                    "0 34px 72px rgba(0,0,0,0.72), 0 8px 20px rgba(0,0,0,0.45), inset 0 1.5px 1px rgba(255,255,255,0.9), inset 0 -2px 6px rgba(15,23,42,0.18)",
                  color: "#11161c",
                }}
              >
                {/* Bandas diagonales prismáticas reactivas al ángulo del puntero */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: `radial-gradient(ellipse 68% 62% at ${inclinacion.mx}% ${inclinacion.my}%, rgba(255,255,255,0.66) 0%, rgba(254,240,138,0.28) 26%, rgba(103,232,249,0.26) 48%, rgba(216,180,254,0.26) 68%, transparent 82%), repeating-linear-gradient(132deg, rgba(255,255,255,0.22) 0px, rgba(255,255,255,0.22) 10px, rgba(56,189,248,0.14) 24px, rgba(244,114,182,0.12) 38px, rgba(163,230,53,0.12) 52px, rgba(255,255,255,0.18) 66px)`,
                    mixBlendMode: "overlay",
                  }}
                />
                {/* Sello circular holográfico en marca de agua detrás de los datos */}
                <svg
                  viewBox="0 0 140 140"
                  aria-hidden="true"
                  className="pointer-events-none absolute top-[34%] left-[44%] size-32 opacity-[0.22]"
                >
                  <circle cx="70" cy="70" r="62" fill="none" stroke="#ffffff" strokeWidth="1.5" strokeDasharray="3 3" />
                  <circle cx="70" cy="70" r="46" fill="none" stroke="#0f172a" strokeWidth="1" />
                  <path d="M70 36 L98 70 L70 104 L42 70 Z" fill="none" stroke="#ffffff" strokeWidth="1.8" />
                </svg>

                {/* Ranura troquelada para el clip metálico */}
                <div className="relative mx-auto mb-2.5 h-2.5 w-16 rounded-full bg-zinc-950/85 shadow-inner ring-1 ring-white/55" />

                {/* Fila superior: SOVEREIGN ID + Emblema ESME */}
                <div className="relative flex items-start justify-between">
                  <div>
                    <div className="text-[16px] leading-none font-extrabold tracking-[-0.02em] text-zinc-950">
                      SOVEREIGN ID
                    </div>
                    <div className="v4-mono mt-1 text-[11px] font-semibold tracking-wider text-zinc-800/85">
                      NO. {serial}
                    </div>
                  </div>
                  <div
                    className="rounded-lg border border-zinc-900/20 px-3 py-1 shadow-sm"
                    style={{
                      background: "linear-gradient(135deg, #11161d 0%, #1e293b 55%, #0f172a 100%)",
                    }}
                  >
                    <span
                      className="v4-display text-[17px] font-extrabold tracking-[0.04em]"
                      style={{ color: "#5eead4" }}
                    >
                      ESME
                    </span>
                  </div>
                </div>

                {/* Cuerpo principal: Retrato holográfico izq + Campos subrayados + QR + micro-etiqueta vertical */}
                <div className="relative mt-3.5 grid grid-cols-[136px_1fr_14px] items-stretch gap-3.5">
                  {/* Marco del retrato con fondo iridiscente pastel y compañero geométrico nítido */}
                  <div
                    className="relative flex flex-col items-center justify-end overflow-hidden rounded-[12px] border border-white/75 pt-3 shadow-inner"
                    style={{
                      background: "linear-gradient(155deg, #d8b4fe 0%, #bae6fd 48%, #a7f3d0 100%)",
                    }}
                  >
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{ background: "linear-gradient(135deg, rgba(255,255,255,0.48) 0%, transparent 48%, rgba(255,255,255,0.22) 100%)" }}
                    />
                    <svg viewBox="0 0 120 132" className="relative h-[126px] w-[116px]" aria-hidden="true">
                      <path d="M22 132 C22 94, 98 94, 98 132 Z" fill="#0f766e" stroke="#0c1218" strokeWidth="3.2" />
                      <path d="M46 98 L60 114 L74 98" fill="#5eead4" stroke="#0c1218" strokeWidth="2.8" strokeLinejoin="round" />
                      <circle cx="60" cy="58" r="34" fill="#14b8a6" stroke="#0c1218" strokeWidth="3.4" />
                      <path d="M28 50 L18 62 L29 66 Z" fill="#0d9488" stroke="#0c1218" strokeWidth="3" strokeLinejoin="round" />
                      <path d="M92 50 L102 62 L91 66 Z" fill="#0d9488" stroke="#0c1218" strokeWidth="3" strokeLinejoin="round" />
                      {/* Ojos estrella expresivos */}
                      <path d="M45 48 L48 56 L55 59 L48 62 L45 70 L42 62 L35 59 L42 56 Z" fill="#f8fafc" stroke="#0c1218" strokeWidth="2.4" strokeLinejoin="round" />
                      <path d="M75 48 L78 56 L85 59 L78 62 L75 70 L72 62 L65 59 L72 56 Z" fill="#f8fafc" stroke="#0c1218" strokeWidth="2.4" strokeLinejoin="round" />
                      <path d="M54 74 Q60 79 66 74" fill="none" stroke="#0c1218" strokeWidth="2.6" strokeLinecap="round" />
                    </svg>
                  </div>

                  {/* Campos de identidad con líneas oscuras finas + QR abajo a la derecha */}
                  <div className="flex flex-col justify-between py-0.5">
                    <div className="space-y-2 text-[11.5px] leading-tight">
                      <div className="border-b border-zinc-900/35 pb-1">
                        <span className="font-bold tracking-wide text-zinc-950">NAME: </span>
                        <span className="font-medium text-zinc-900">{perfil.nombre}</span>
                      </div>
                      <div className="border-b border-zinc-900/35 pb-1">
                        <span className="font-bold tracking-wide text-zinc-950">NODE: </span>
                        <span className="font-medium text-zinc-900">{perfil.pais}</span>
                      </div>
                      <div className="border-b border-zinc-900/35 pb-1">
                        <span className="font-bold tracking-wide text-zinc-950">ROLE: </span>
                        <span className="font-medium text-zinc-900">{perfil.rol}</span>
                      </div>
                      <div className="flex items-end justify-between gap-2 pt-0.5">
                        <div className="space-y-1">
                          <div className="border-b border-zinc-900/35 pb-0.5">
                            <span className="font-bold tracking-wide text-zinc-950">ISSUED: </span>
                            <span className="v4-mono font-medium text-zinc-900">{fechaAlta}</span>
                          </div>
                          <div className="v4-mono text-[10px] font-semibold text-zinc-800/85">
                            {estado.totalConectados} casas · {memorias.length} .mind · {estado.conteos.hilos} hilos
                          </div>
                        </div>
                        <div className="shrink-0 rounded-[6px] bg-white/95 p-1 shadow-sm ring-1 ring-zinc-900/15">
                          <svg viewBox="0 0 17 17" className="size-12" aria-label="Código QR de credencial">
                            {qr.map((fila, r) =>
                              fila.map((on, c) =>
                                on ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="#0c1116" /> : null,
                              ),
                            )}
                          </svg>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Micro-sello vertical en el canto derecho */}
                  <div className="flex items-center justify-center">
                    <span
                      className="text-[8.5px] font-bold tracking-[0.18em] text-zinc-900/65 uppercase"
                      style={{ writingMode: "vertical-rl" }}
                    >
                      All Access
                    </span>
                  </div>
                </div>

                {/* Micro-texto legal inferior realista */}
                <div className="relative mt-2.5 flex items-center justify-between text-[8.5px] font-medium text-zinc-900/60">
                  <span>This sovereign credential is portable and user-owned · zero local GPU</span>
                  <span className="v4-mono font-semibold text-zinc-900/75">{estado.conectadoServidor ? "AZARK LIVE" : "LOCAL"}</span>
                </div>
              </div>
            ) : (
              /* === REVERSO: TITANIO CEPILLADO OSCURO + BANDA MAGNÉTICA + CHIP METÁLICO + .MIND === */
              <div
                data-testid="v4-esme-id-reverso"
                className="relative overflow-hidden rounded-[20px] border shadow-2xl"
                style={{
                  transform: "rotateY(180deg)",
                  borderColor: "rgba(255,255,255,0.2)",
                  background: "linear-gradient(145deg, #14171d 0%, #0b0d11 55%, #12151b 100%)",
                  boxShadow: "0 34px 72px rgba(0,0,0,0.75), inset 0 1px 0 rgba(255,255,255,0.16)",
                }}
              >
                {/* Banda magnética oscura superior */}
                <div className="mt-5 h-8 w-full bg-zinc-950/95 shadow-inner" />

                <div className="space-y-3.5 p-5 pt-4">
                  <div className="flex items-center justify-between">
                    {/* Chip metálico de contacto */}
                    <div
                      className="h-7 w-10 rounded-md border border-amber-200/40"
                      style={{ background: "linear-gradient(135deg, #e5d29f 0%, #b89b5e 52%, #e6d7ad 100%)" }}
                    />
                    <span className="v4-mono text-[10.5px] text-zinc-400">{huellaPublica}</span>
                  </div>

                  {/* Hitos verificados sobrios */}
                  <div>
                    <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
                      <Award className="size-3.5 text-zinc-300" />
                      <span>Hitos verificados</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {logros.map((l) => (
                        <div
                          key={l.id}
                          className="rounded-lg border px-2.5 py-1.5"
                          style={{
                            borderColor: l.desbloqueado ? "rgba(255,255,255,0.18)" : "rgba(255,255,255,0.06)",
                            backgroundColor: l.desbloqueado ? "rgba(255,255,255,0.05)" : "transparent",
                          }}
                        >
                          <div className="flex items-center justify-between text-[11.5px] font-medium text-zinc-100">
                            <span>{l.nombre}</span>
                            {l.desbloqueado && <Check className="size-3 text-emerald-400" />}
                          </div>
                          <div className="v4-mono text-[10px] text-zinc-400">{l.detalle}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-white/10 pt-3">
                    <span className="v4-mono text-[10.5px] text-zinc-400">
                      Hoy: ${estado.gasto.hoyUsd.toFixed(4)} / ${estado.gasto.limiteDiarioUsd}
                    </span>
                    <button
                      type="button"
                      data-testid="v4-esme-id-exportar"
                      onClick={exportarPerfilMind}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[11.5px] font-semibold text-zinc-950 transition-opacity hover:opacity-90"
                    >
                      {exportado ? <Check className="size-3.5" /> : <Download className="size-3.5" />}
                      <span>{exportado ? "Exportado" : "Exportar .mind.json"}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Editor compacto inline */}
        {editando && (
          <div
            data-testid="v4-esme-id-form"
            className="grid w-full max-w-[492px] grid-cols-3 gap-2 rounded-xl border p-2.5"
            style={{ borderColor: "rgba(255,255,255,0.14)", backgroundColor: "rgba(255,255,255,0.04)" }}
          >
            <input
              type="text"
              aria-label="Nombre en credencial"
              value={perfil.nombre}
              onChange={(e) => guardarPerfil({ ...perfil, nombre: e.target.value })}
              placeholder="Nombre"
              className="rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-white/40"
            />
            <input
              type="text"
              aria-label="Rol en credencial"
              value={perfil.rol}
              onChange={(e) => guardarPerfil({ ...perfil, rol: e.target.value })}
              placeholder="Rol"
              className="rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-white/40"
            />
            <input
              type="text"
              aria-label="Nodo o país"
              value={perfil.pais}
              onChange={(e) => guardarPerfil({ ...perfil, pais: e.target.value })}
              placeholder="Nodo"
              className="rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-white/40"
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default CredencialEsmeIdV4;
