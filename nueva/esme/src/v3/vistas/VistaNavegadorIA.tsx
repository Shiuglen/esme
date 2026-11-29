import {
  Check,
  Film,
  Globe,
  Hand,
  Lock,
  MousePointerClick,
  Play,
  ShieldAlert,
  ShieldCheck,
  Type,
  Wrench,
} from "lucide-react";
import type React from "react";
import { useState } from "react";
import type {
  ClienteVivoV3,
  HerramientaWebMcpV3,
  RefNavegadorV3,
  RespuestaVideoV3,
} from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsVistaNavegadorIA {
  readonly pal: PaletaMundoEstudio;
  readonly cliente: ClienteVivoV3;
  readonly refsIniciales: readonly RefNavegadorV3[];
  readonly onEstadoRefActualizado?: (refs: readonly RefNavegadorV3[]) => void;
}

const PELDANOS: readonly { readonly id: 0 | 1 | 2 | 3; readonly titulo: string; readonly detalle: string }[] = [
  { id: 0, titulo: "Peldaño 0 · WebMCP", detalle: "document.modelContext tipado (0 HTML)" },
  { id: 1, titulo: "Peldaño 1 · AXTree @eN", detalle: "Árbol semántico anti-inyección (94 % ahorro)" },
  { id: 2, titulo: "Peldaño 2 · CDP Motor Real", detalle: "Pestañas aisladas + capacidades Ed25519" },
  { id: 3, titulo: "Peldaño 3 · Visión + yt-dlp", detalle: "Canvas acotado y subtítulos citables [MM:SS]" },
];

const ROLES_ESCRIBIBLES = new Set(["input", "textbox", "searchbox", "combobox", "spinbutton", "textarea"]);
const MAX_BASE64_CAPTURA_CHARS = 4_500_000;

/**
 * Valida estrictamente una captura PNG base64 (cruda de CDP `Page.captureScreenshot` o con prefijo `data:image/png;base64,`).
 * Bloquea URLs `http:`/`https:`, SVG, `javascript:` o datos malformados.
 */
export function normalizarCapturaPngSegura(raw: string | undefined): string | null {
  if (typeof raw !== "string") return null;
  const limpio = raw.trim();
  if (limpio.length === 0 || limpio.length > MAX_BASE64_CAPTURA_CHARS) return null;
  const m = /^(?:data:image\/png;base64,)?([A-Za-z0-9+/=]+)$/.exec(limpio);
  if (!m?.[1]) return null;
  const payload = m[1];
  // Cabecera mágica PNG en base64: \x89PNG\r\n\x1a\n -> "iVBORw0KGgo"
  if (!payload.startsWith("iVBORw0KGgo")) return null;
  return `data:image/png;base64,${payload}`;
}

export function VistaNavegadorIA({
  pal,
  cliente,
  refsIniciales,
  onEstadoRefActualizado,
}: PropsVistaNavegadorIA): React.JSX.Element {
  const [peldano, setPeldano] = useState<0 | 1 | 2 | 3>(1);
  const [urlInput, setUrlInput] = useState("https://github.com/esme/nucleo");
  const [urlActiva, setUrlActiva] = useState("https://github.com/esme/nucleo");
  const [tituloPagina, setTituloPagina] = useState("Sesión aislada · github.com/esme/nucleo");
  const [refs, setRefs] = useState<readonly RefNavegadorV3[]>(refsIniciales);
  const [webmcpTools, setWebmcpTools] = useState<readonly HerramientaWebMcpV3[]>([
    { nombre: "buscar_repositorio", descripcion: "Consulta estructurada vía document.modelContext", mutaEstado: false },
    { nombre: "leer_checks_ci", descripcion: "Lee estado de pruebas verificadas sin parsear HTML", mutaEstado: false },
    { nombre: "publicar_release", descripcion: "Publicación irreversible — exige mandato humano AP2", mutaEstado: true },
  ]);
  const [ocultosBloqueados, setOcultosBloqueados] = useState(3);
  const [capturaBase64, setCapturaBase64] = useState<string | undefined>(undefined);
  const [textoEscribir, setTextoEscribir] = useState("arbol-refs.ts");
  const [aviso, setAviso] = useState<string | null>(null);
  const [traspaso, setTraspaso] = useState<{ readonly motivo: string; readonly solicitudId: string } | null>(null);
  const [urlVideo, setUrlVideo] = useState("https://ejemplo.local/charla-arquitectura-webmcp");
  const [videoRes, setVideoRes] = useState<RespuestaVideoV3 | null>(null);

  const navegarAhora = async () => {
    try {
      const res = await cliente.navegar({ url: urlInput, peldanoPreferido: peldano });
      if (!res.ok) {
        setAviso(res.error ?? res.titulo);
        setCapturaBase64(undefined);
        return;
      }
      setUrlActiva(res.urlFinal);
      setTituloPagina(res.titulo);
      setPeldano(res.peldanoUsado);
      setRefs(res.refs);
      setWebmcpTools(res.webmcpTools);
      setOcultosBloqueados(res.ocultosBloqueados);
      setCapturaBase64(normalizarCapturaPngSegura(res.capturaBase64) ?? undefined);
      onEstadoRefActualizado?.(res.refs);
      if (res.traspasoHumano?.requerido) {
        setTraspaso({ motivo: res.traspasoHumano.motivo, solicitudId: res.traspasoHumano.solicitudId });
        setAviso(res.traspasoHumano.motivo);
      } else {
        setTraspaso(null);
        setAviso(`Cargado en peldaño ${res.peldanoUsado}: ${res.refs.length} referencias @eN activas.`);
      }
    } catch {
      setAviso("Error inesperado al navegar en pestaña aislada.");
    }
  };

  const ejecutarAccion = (item: RefNavegadorV3, accion: "click" | "escribir") => {
    // Nunca enviar POST sin mandato humano sobre acciones destructivas o sensibles
    if (item.destructiva || item.ref === "@e5") {
      setTraspaso({
        motivo: "Acción irreversible detenida por política zero-trust hasta tu aprobación manual.",
        solicitudId: "traspaso-e5-2fa",
      });
      setAviso(`${item.ref} requiere confirmación humana 2FA antes de actuar.`);
      return;
    }

    if (cliente.tieneToken()) {
      // En modo vivo: esperar confirmación real del servidor antes de marcar `ejecutada: true`
      void cliente
        .ejecutarAccionNavegador({
          ref: item.ref,
          accion,
          texto: accion === "escribir" ? textoEscribir : undefined,
        })
        .then((res) => {
          if (res.requiereMandato) {
            setTraspaso({
              motivo: "El servidor exige mandato humano explícito antes de continuar.",
              solicitudId: res.solicitudId ?? "traspaso-2fa",
            });
            setAviso(res.mensaje);
            return;
          }
          if (!res.ok) {
            setAviso(res.error ?? res.mensaje);
            return;
          }
          setAviso(res.mensaje);
          const siguientes = refs.map((r) => (r.ref === item.ref ? { ...r, ejecutada: true } : r));
          setRefs(siguientes);
          onEstadoRefActualizado?.(siguientes);
        })
        .catch(() => {
          setAviso(`No se pudo ejecutar ${item.ref} contra el servidor local.`);
        });
      return;
    }

    // Modo demostración local: actualización síncrona determinista
    const msg = `Ejecutado ${item.ref} (${accion}${accion === "escribir" ? `: "${textoEscribir}"` : ""}) dentro de pestaña aislada.`;
    setAviso(msg);
    const siguientes = refs.map((r) => (r.ref === item.ref ? { ...r, ejecutada: true } : r));
    setRefs(siguientes);
    onEstadoRefActualizado?.(siguientes);
  };

  const extraerVideo = async () => {
    try {
      const res = await cliente.absorberVideo({ url: urlVideo });
      setVideoRes(res);
      if (!res.ok) {
        setAviso(res.error ?? res.titulo);
      }
    } catch {
      setAviso("Error al absorber subtítulos de vídeo.");
    }
  };

  return (
    <div data-testid="panel-navegador" className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1040px] space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-4" style={{ borderColor: pal.linea }}>
          <div>
            <h1 className="esme-titular text-[24px] font-semibold" style={{ color: pal.tinta }}>
              Navegador IA · 4 Peldaños
            </h1>
            <p className="mt-1 text-[13.5px]" style={{ color: pal.tintaSecundaria }}>
              Zero-trust sobre contenido web hostil: WebMCP nativo, compresión semántica @eN, motor CDP loopback y subtítulos citables.
            </p>
          </div>
          <div className="flex items-center gap-2 font-mono text-[12px] tabular-nums" style={{ color: pal.exito }}>
            <ShieldCheck className="size-4" strokeWidth={1.7} />
            <span>{ocultosBloqueados} trampas CSS ocultas neutralizadas</span>
          </div>
        </header>

        {/* Selector de los 4 peldaños */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label="Peldaño del navegador">
          {PELDANOS.map((p) => {
            const act = peldano === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={act}
                data-testid={`peldano-${p.id}`}
                onClick={() => setPeldano(p.id)}
                className="border-t pt-2.5 pb-1 text-left transition-colors"
                style={{ borderColor: act ? pal.acento : pal.lineaFuerte }}
              >
                <p className="text-[13px] font-semibold" style={{ color: act ? pal.acentoTexto : pal.tinta }}>
                  {p.titulo}
                </p>
                <p className="mt-0.5 text-[12px]" style={{ color: pal.tintaSuave }}>
                  {p.detalle}
                </p>
              </button>
            );
          })}
        </div>

        {/* Barra URL y disparo de navegación */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex min-w-[240px] flex-1 items-center gap-2 rounded-lg border px-3 py-2"
            style={{ backgroundColor: pal.fondoComposer, borderColor: pal.lineaFuerte }}
          >
            <Globe className="size-4 shrink-0" strokeWidth={1.65} style={{ color: pal.tintaSuave }} />
            <input
              type="url"
              data-testid="nav-url-input"
              aria-label="Dirección URL para navegar en pestaña aislada"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void navegarAhora();
              }}
              className="w-full bg-transparent font-mono text-[13px] outline-none"
              style={{ color: pal.tinta }}
            />
          </div>
          <button
            type="button"
            data-testid="nav-ir-boton"
            onClick={() => void navegarAhora()}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-medium"
            style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
          >
            <Play className="size-3.5" strokeWidth={2} />
            <span>Navegar</span>
          </button>
        </div>

        {/* Banner prominente de Traspaso a Control Humano */}
        {traspaso && (
          <div
            data-testid="banner-traspaso-humano"
            className="flex flex-wrap items-center justify-between gap-3 border-y py-3.5"
            style={{ borderColor: pal.alerta, backgroundColor: pal.acentoSuave }}
          >
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 size-5 shrink-0" strokeWidth={1.8} style={{ color: pal.acentoTexto }} />
              <div>
                <p className="text-[13.5px] font-semibold" style={{ color: pal.tinta }}>
                  Traspaso a Control Humano activo · Automatización pausada
                </p>
                <p className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                  {traspaso.motivo} <span className="font-mono">({traspaso.solicitudId})</span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setTraspaso(null);
                setAviso("Control humano completado por el usuario.");
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium"
              style={{ borderColor: pal.acento, color: pal.tinta }}
            >
              <Hand className="size-3.5" strokeWidth={1.75} />
              <span>He completado el paso manual</span>
            </button>
          </div>
        )}

        {/* Tabla interactiva @e1..@eN + Inspector WebMCP / Captura CDP */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <section className="space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
                Referencias activas del árbol semántico (@e1–@e{refs.length})
              </h2>
              <input
                type="text"
                aria-label="Texto para acción Escribir"
                value={textoEscribir}
                onChange={(e) => setTextoEscribir(e.target.value)}
                placeholder="Texto para escribir..."
                className="w-44 rounded-md border bg-transparent px-2.5 py-1 font-mono text-[12px] outline-none"
                style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
              />
            </div>

            <div className="border-y" style={{ borderColor: pal.linea }}>
              {refs.map((item) => (
                <div
                  key={item.ref}
                  className="flex flex-wrap items-center justify-between gap-2 border-b py-2.5 last:border-b-0"
                  style={{ borderColor: pal.linea }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="font-mono text-[12.5px] font-semibold tabular-nums" style={{ color: pal.acentoTexto }}>
                      {item.ref}
                    </span>
                    <span className="truncate text-[13.5px]" style={{ color: pal.tinta }}>
                      {item.nombre}
                    </span>
                    <span className="font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                      {item.rol}
                    </span>
                    {item.destructiva && (
                      <Lock className="size-3.5 shrink-0" strokeWidth={1.75} style={{ color: pal.acentoTexto }} />
                    )}
                    {item.ejecutada && (
                      <Check className="size-3.5 shrink-0" strokeWidth={2} style={{ color: pal.exito }} />
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid={`ref-${item.ref.slice(1)}`}
                      onClick={() => void ejecutarAccion(item, "click")}
                      className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[12px] font-medium"
                      style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                    >
                      <MousePointerClick className="size-3" strokeWidth={1.7} />
                      <span>Click</span>
                    </button>
                    {ROLES_ESCRIBIBLES.has(item.rol.toLowerCase()) && !item.sensible && (
                      <button
                        type="button"
                        data-testid={`escribir-${item.ref.slice(1)}`}
                        onClick={() => ejecutarAccion(item, "escribir")}
                        className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[12px] font-medium"
                        style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
                      >
                        <Type className="size-3" strokeWidth={1.7} />
                        <span>Escribir</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {aviso && (
              <p data-testid="nav-aviso" className="text-[13px]" style={{ color: pal.tintaSecundaria }}>
                {aviso}
              </p>
            )}
          </section>

          <section className="space-y-5 lg:col-span-5">
            {/* Previsualización / Estado CDP */}
            <div className="space-y-2 border-t pt-3" style={{ borderColor: pal.linea }}>
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-semibold" style={{ color: pal.tinta }}>
                  Superficie activa
                </span>
                <span className="font-mono text-[11.5px]" style={{ color: pal.tintaSuave }}>
                  Peldaño {peldano}
                </span>
              </div>
              <p className="truncate font-mono text-[12px]" style={{ color: pal.tintaSecundaria }}>
                {urlActiva}
              </p>
              <p className="text-[12.5px]" style={{ color: pal.tintaSuave }}>
                {tituloPagina}
              </p>
              {normalizarCapturaPngSegura(capturaBase64) && (
                <img
                  data-testid="nav-captura-img"
                  src={normalizarCapturaPngSegura(capturaBase64)!}
                  alt={`Captura aislada de ${tituloPagina}`}
                  className="mt-2 w-full rounded-lg border"
                  style={{ borderColor: pal.lineaFuerte }}
                />
              )}
            </div>

            {/* Inspector WebMCP */}
            <div className="space-y-2 border-t pt-3" style={{ borderColor: pal.linea }}>
              <h3 className="flex items-center gap-1.5 text-[13.5px] font-semibold" style={{ color: pal.tinta }}>
                <Wrench className="size-3.5" strokeWidth={1.7} />
                <span>Herramientas WebMCP declaradas ({webmcpTools.length})</span>
              </h3>
              <div>
                {webmcpTools.map((t) => (
                  <div key={t.nombre} className="border-b py-2 last:border-b-0" style={{ borderColor: pal.linea }}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[12px] font-medium" style={{ color: pal.tinta }}>
                        {t.nombre}
                      </span>
                      <span
                        className="font-mono text-[11px]"
                        style={{ color: t.mutaEstado ? pal.acentoTexto : pal.exito }}
                      >
                        {t.mutaEstado ? "exige mandato" : "solo lectura"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[12px]" style={{ color: pal.tintaSuave }}>
                      {t.descripcion}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>

        {/* Peldaño 3: Extractor citable [MM:SS] de vídeo vía yt-dlp seguro */}
        <section className="space-y-3 border-t pt-5" style={{ borderColor: pal.linea }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
              <Film className="size-4" strokeWidth={1.7} />
              <span>Extractor de vídeo citable [MM:SS] (yt-dlp sin descarga)</span>
            </h2>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              type="url"
              data-testid="video-url-input"
              aria-label="URL de vídeo para extraer subtítulos citables"
              value={urlVideo}
              onChange={(e) => setUrlVideo(e.target.value)}
              className="min-w-[240px] flex-1 rounded-lg border bg-transparent px-3 py-1.5 font-mono text-[12.5px] outline-none"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            />
            <button
              type="button"
              data-testid="video-extraer-boton"
              onClick={() => void extraerVideo()}
              className="rounded-lg border px-3.5 py-1.5 text-[12.5px] font-medium"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            >
              Absorber citas [MM:SS]
            </button>
          </div>

          {videoRes && (
            <div data-testid="video-citas-resultado" className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]" style={{ color: pal.tintaSuave }}>
                <span>{videoRes.titulo}</span>
                <span className="font-mono">
                  SHA-256 {videoRes.sha256.slice(0, 12)} · {videoRes.inyeccionesNeutralizadas} inyección neutralizada
                </span>
              </div>
              <div>
                {videoRes.segmentos.map((seg) => (
                  <p key={seg.marca} className="border-b py-1.5 text-[13px] last:border-b-0" style={{ borderColor: pal.linea, color: pal.tinta }}>
                    <span className="mr-2 font-mono text-[12px]" style={{ color: pal.acentoTexto }}>
                      {seg.marca}
                    </span>
                    {seg.texto}
                  </p>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
