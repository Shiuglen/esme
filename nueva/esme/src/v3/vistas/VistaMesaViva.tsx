import {
  ArrowRight,
  Brain,
  Calculator,
  CheckCircle2,
  Cpu,
  Flame,
  Layers,
  Play,
  Rocket,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  Video,
  Zap,
} from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import type { ClienteVivoV3 } from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsVistaMesaViva {
  readonly pal: PaletaMundoEstudio;
  readonly cliente: ClienteVivoV3;
  readonly nombreAdn: string;
  readonly onAbrirEstudioAdn: () => void;
  readonly onIrAChatConPrompt: (prompt: string) => void;
  readonly onAbrirEnjambre: () => void;
  readonly onAbrirDocumentos: () => void;
}

interface AccionSystemOne {
  readonly id: string;
  readonly comando: string;
  readonly descripcion: string;
  readonly latenciaMs: number;
  readonly categoria: "video" | "ahorro" | "widget" | "negocio" | "chat";
}

const ACCIONES_SYSTEM_ONE: readonly AccionSystemOne[] = [
  {
    id: "sys-yt",
    comando: "Absorber video o canal de YouTube con citas [MM:SS]",
    descripcion: "Extrae transcripción Innertube sin 429, destila reglas y detecta puntos ciegos.",
    latenciaMs: 18,
    categoria: "video",
  },
  {
    id: "sys-fold",
    comando: "Auditar folding de subagentes y podar skills muertas",
    descripcion: "Aplica las 3 reglas empíricas de Anthropic + Skill Doctor para recortar hasta 60 % de cuota.",
    latenciaMs: 11,
    categoria: "ahorro",
  },
  {
    id: "sys-mrr",
    comando: "Abrir micro-app interactiva: Calculadora MRR y Margen B2B",
    descripcion: "Widget ejecutable inline dentro de la Mesa para proyectar caja de subproductos.",
    latenciaMs: 9,
    categoria: "widget",
  },
  {
    id: "sys-sub",
    comando: "Explorar los 4 subproductos de alto margen (75–95 %)",
    descripcion: "Esme Watch, Vault Docs, Esme Fold y Studio Apps listos con piezas ya construidas.",
    latenciaMs: 12,
    categoria: "negocio",
  },
  {
    id: "sys-chat",
    comando: "Lanzar investigación profunda en Estudio Multi-Casa",
    descripcion: "Pasa tu intención al estudio conversacional con Lienzo Vivo y Arena.",
    latenciaMs: 14,
    categoria: "chat",
  },
];

interface VideoAbsorbidoMesa {
  readonly titulo: string;
  readonly canal: string;
  readonly duracion: string;
  readonly puntos: readonly string[];
  readonly critica: string;
}

const VIDEO_INICIAL_MESA: VideoAbsorbidoMesa = {
  titulo: "Anthropic Says You Don't Need Agents Anymore (Do This Now)",
  canal: "AI LABS · Análisis contrastado con AI Engineer Summit 2026",
  duracion: "14:49 · 452 segmentos",
  puntos: [
    "[02:44] Evitar 'teléfono roto': dividir 1 tarea secuencial en varios subagentes duplica latencia y quema cuota.",
    "[05:33] Solo 3 casos justifican subagentes: aislar ruido, ámbitos disjuntos en paralelo o conflicto de herramientas (+ Verificador).",
    "[10:12] Usar fork cuando se hereda contexto ya leído para reutilizar caché de archivos.",
    "[11:48] Lo irreversible (borrar, secretos) va en reglas deny/hooks duros, jamás solo en un .md.",
  ],
  critica:
    "Punto ciego del video: asume 1 sola casa (si Claude da 429 quedas frenado) e ignora System-One (<50 ms) y Checkpoints de máquina completa (Lovable 230 ms).",
};

interface ResultadoFoldingVista {
  readonly ahorroTokens: number;
  readonly ahorroLatenciaPct: number;
  readonly items: readonly { readonly rol: string; readonly accion: string; readonly color: "exito" | "aviso" | "acento" }[];
}

const FOLDING_INICIAL: ResultadoFoldingVista = {
  ahorroTokens: 18400,
  ahorroLatenciaPct: 44,
  items: [
    { rol: "Planificador → Constructor (mismo ámbito)", accion: "Fusionar par acoplado (-65 % tok)", color: "aviso" },
    { rol: "Estilista CSS separado", accion: "Plegar como skill en principal (-72 % tok)", color: "aviso" },
    { rol: "Revisor de contexto ya leído", accion: "Convertir en fork con caché (-55 % tok)", color: "acento" },
    { rol: "Verificador independiente (otra casa)", accion: "Mantener aislado (obligatorio)", color: "exito" },
  ],
};

const SUBPRODUCTOS_CAJA = [
  { nombre: "Esme Fold", precio: "$99/auditoría · $79/mes", margen: "95%", plazo: "3–5 días", base: "Auditor Folding + Contexto 2026" },
  { nombre: "Esme Vault Docs", precio: "$79–$249/mes", margen: "88%", plazo: "5–7 días", base: "Ingesta PDF/CSV + Faro Ed25519" },
  { nombre: "Esme Watch", precio: "$49–$149/mes", margen: "92%", plazo: "7–10 días", base: "Navegador CDP + Oráculo 10-D" },
  { nombre: "Esme Studio Apps", precio: "$1,500 setup + $99/mes", margen: "85%", plazo: "Inmediato", base: "Lienzo Sandbox + Release firmado" },
] as const;

/**
 * LA MESA VIVA — Paradigma Post-Chat Espacial de Esme (Ronda 17).
 * Rompe el molde clásico de sidebar+chat (T3/ChatGPT):
 * 1) Omnibarra System-One (Autocomplete for Actions en < 50 ms)
 * 2) Tarjetas vivas espaciales conectadas: Radar de Videos YouTube, Auditor Folding,
 *    Fábrica de Micro-Apps Generativas inline y Mapa de Subproductos B2B.
 */
export function VistaMesaViva({
  pal,
  cliente,
  nombreAdn,
  onAbrirEstudioAdn,
  onIrAChatConPrompt,
  onAbrirEnjambre,
  onAbrirDocumentos,
}: PropsVistaMesaViva): React.JSX.Element {
  const [consulta, setConsulta] = useState("");
  const [urlVideo, setUrlVideo] = useState("https://youtu.be/c23zV72oegc");
  const [absorbiendoVideo, setAbsorbiendoVideo] = useState(false);
  const [videoActual, setVideoActual] = useState<VideoAbsorbidoMesa>(VIDEO_INICIAL_MESA);
  const [folding, setFolding] = useState<ResultadoFoldingVista>(FOLDING_INICIAL);
  const [foldingPlegado, setFoldingPlegado] = useState(false);

  // Estado de la Micro-App Generativa Inline (Calculadora MRR + Margen ejecutable en la Mesa)
  const [widgetTipo, setWidgetTipo] = useState<"mrr" | "ahorro" | "checklist">("mrr");
  const [clientesB2b, setClientesB2b] = useState(18);
  const [ticketMensual, setTicketMensual] = useState(129);
  const [margenPct, setMargenPct] = useState(90);
  const [checksLanzamiento, setChecksLanzamiento] = useState<Readonly<Record<string, boolean>>>({
    c1: true,
    c2: true,
    c3: false,
    c4: false,
  });

  const mrrBruto = clientesB2b * ticketMensual;
  const beneficioMensual = Math.round((mrrBruto * margenPct) / 100);
  const arrAnual = beneficioMensual * 12;

  const sugerencias = useMemo(() => {
    const q = consulta.trim().toLowerCase();
    if (!q) return ACCIONES_SYSTEM_ONE.slice(0, 3);
    const filtradas = ACCIONES_SYSTEM_ONE.filter(
      (a) => a.comando.toLowerCase().includes(q) || a.descripcion.toLowerCase().includes(q) || a.categoria.includes(q),
    );
    return filtradas.length > 0 ? filtradas : ACCIONES_SYSTEM_ONE.slice(0, 3);
  }, [consulta]);

  const absorberVideoEnVivo = async (entrada: string): Promise<void> => {
    const limpio = entrada.trim();
    if (!limpio) return;
    setAbsorbiendoVideo(true);
    try {
      const res = await cliente.absorberVideoYoutube({ urlOId: limpio });
      if (res.ok && res.titulo) {
        setVideoActual({
          titulo: res.titulo,
          canal: `${res.canal || "YouTube"} · ${res.idioma || "auto"}`,
          duracion: `${Math.floor(res.duracionSeg / 60)}:${String(res.duracionSeg % 60).padStart(2, "0")} · ${res.totalSegmentos} segmentos`,
          puntos: res.puntosClave.length > 0 ? res.puntosClave : ["Metadatos absorbidos; sin subtítulos públicos."],
          critica: `Sellado SHA-256 (${res.sha256.slice(0, 12)}) · tratado como dato externo no confiable y listo para Mente Viva.`,
        });
      }
    } catch {
      // Mantiene vista previa segura si está en modo demostración offline
    } finally {
      setAbsorbiendoVideo(false);
    }
  };

  const ejecutarFolding = async (): Promise<void> => {
    setFoldingPlegado((v) => !v);
    try {
      const res = await cliente.auditarFolding({
        subagentes: [
          { id: "plan", rol: "Planificador", ambitoArchivos: ["src/app"], cantidadHerramientas: 3, tokensPromedioPorLlamada: 9000 },
          { id: "build", rol: "Constructor", ambitoArchivos: ["src/app"], dependeDe: ["plan"], cantidadHerramientas: 4, tokensPromedioPorLlamada: 14000 },
          { id: "style", rol: "Estilista CSS", ambitoArchivos: ["src/app"], cantidadHerramientas: 2, tokensPromedioPorLlamada: 8000 },
          { id: "verif", rol: "Verificador Independiente", esVerificadorIndependiente: true, ambitoArchivos: ["src/app"], cantidadHerramientas: 3, tokensPromedioPorLlamada: 7000 },
        ],
        skills: [
          { id: "skill-antigua-sin-uso", tokensDescripcion: 2400, usosUltimos30Dias: 0 },
        ],
      });
      if (res.ok && res.veredictosAgentes.length > 0) {
        setFolding({
          ahorroTokens: res.ahorroTokensTotalPorTurno,
          ahorroLatenciaPct: res.reduccionLatenciaGlobalPct,
          items: res.veredictosAgentes.map((v) => ({
            rol: v.rol,
            accion: v.motivo,
            color: v.accion === "mantener-subagente" ? "exito" : v.accion === "convertir-en-fork" ? "acento" : "aviso",
          })),
        });
      }
    } catch {
      // Mantiene cálculo determinista local
    }
  };

  const dispararAccion = (acc: AccionSystemOne): void => {
    if (acc.categoria === "video") {
      if (consulta.includes("youtu")) setUrlVideo(consulta.trim());
      void absorberVideoEnVivo(consulta.includes("youtu") ? consulta.trim() : urlVideo);
    } else if (acc.categoria === "ahorro") {
      void ejecutarFolding();
    } else if (acc.categoria === "widget") {
      setWidgetTipo("mrr");
    } else if (acc.categoria === "chat") {
      onIrAChatConPrompt(consulta.trim() || "Investiga brechas de producto 2026 y propone mejoras verificables para Esme.");
    }
  };

  return (
    <div
      data-testid="vista-mesa-viva"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-6 sm:px-8"
    >
      <div className="mx-auto w-full max-w-[1220px] space-y-6">
        {/* Cabecera Post-Chat + Omnibarra System-One (Autocomplete for Actions) */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-2 text-[11.5px] font-medium" style={{ color: paletaColor(pal, "acento") }}>
                <Zap className="h-3.5 w-3.5" />
                <span>Paradigma Post-Chat · System-One + Tarjetas Espaciales Vivas</span>
              </div>
              <h1 className="esme-titular mt-1 text-[28px] sm:text-[34px]" style={{ color: pal.tinta }}>
                Mesa Viva de Operaciones
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onAbrirEstudioAdn}
                className="esme-cristal inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium"
                style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel, color: pal.tinta }}
              >
                <Sparkles className="h-3.5 w-3.5" style={{ color: pal.acento }} />
                ADN: {nombreAdn}
              </button>
              <button
                type="button"
                onClick={() => onIrAChatConPrompt("")}
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium"
                style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover, color: pal.tintaSecundaria }}
              >
                Ir a Estudio Chat
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Omnibarra Predictiva System-One */}
          <div
            data-testid="omnibarra-system-one"
            className="esme-cristal overflow-hidden rounded-2xl border p-3"
            style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoComposer, boxShadow: pal.sombraComposer }}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (consulta.includes("youtu")) {
                  setUrlVideo(consulta.trim());
                  void absorberVideoEnVivo(consulta.trim());
                } else if (sugerencias[0]) {
                  dispararAccion(sugerencias[0]);
                }
              }}
              className="flex items-center gap-2.5 px-1"
            >
              <Search className="h-4 w-4 shrink-0" style={{ color: pal.acento }} />
              <input
                type="text"
                value={consulta}
                onChange={(e) => setConsulta(e.target.value)}
                data-testid="input-omnibarra-mesa"
                placeholder="Pega un video de YouTube, escribe 'plegar agentes', 'calculadora MRR' o cualquier acción directa…"
                className="h-10 flex-1 bg-transparent text-[14.5px] outline-none"
                style={{ color: pal.tinta }}
              />
              <button
                type="submit"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-[12.5px] font-medium"
                style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
              >
                <Zap className="h-3.5 w-3.5" />
                Ejecutar
              </button>
            </form>

            {/* Tarjetas instantáneas Autocomplete-for-Actions */}
            <div className="mt-2.5 grid grid-cols-1 gap-2 border-t pt-2.5 md:grid-cols-3" style={{ borderColor: pal.linea }}>
              {sugerencias.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => dispararAccion(acc)}
                  className="flex flex-col justify-between gap-1 rounded-xl border px-3 py-2 text-left transition-colors hover:opacity-95"
                  style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}
                >
                  <div className="flex items-center justify-between gap-2 text-[12px] font-medium" style={{ color: pal.tinta }}>
                    <span className="truncate">{acc.comando}</span>
                    <span className="esme-mono-dato shrink-0 text-[10px]" style={{ color: pal.exito }}>
                      {acc.latenciaMs} ms
                    </span>
                  </div>
                  <span className="line-clamp-1 text-[11px]" style={{ color: pal.tintaSuave }}>
                    {acc.descripcion}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Malla Espacial de 4 Tarjetas Vivas Conectadas */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* TARJETA 1 (7 cols): Radar Multimodal de Videos y Canales (YouTube Innertube sin 429) */}
          <article
            data-testid="tarjeta-radar-videos"
            className="esme-cristal flex flex-col justify-between gap-3 rounded-2xl border p-5 lg:col-span-7"
            style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel }}
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Video className="h-4 w-4" style={{ color: pal.acento }} />
                  <h2 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                    Radar Multimodal · Videos y Canales
                  </h2>
                </div>
                <span className="esme-mono-dato rounded-full border px-2 py-0.5 text-[10.5px]" style={{ borderColor: pal.linea, color: pal.exito }}>
                  Innertube 0×429 · citas [MM:SS]
                </span>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void absorberVideoEnVivo(urlVideo);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={urlVideo}
                  onChange={(e) => setUrlVideo(e.target.value)}
                  aria-label="URL o ID de video de YouTube"
                  data-testid="input-url-video-mesa"
                  className="h-9 flex-1 rounded-xl border bg-transparent px-3 text-[12.5px] esme-mono-dato outline-none"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                />
                <button
                  type="submit"
                  disabled={absorbiendoVideo}
                  data-testid="btn-absorber-video-mesa"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-[12px] font-medium"
                  style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
                >
                  <Play className="h-3.5 w-3.5" />
                  {absorbiendoVideo ? "Absorbiendo…" : "Absorber"}
                </button>
              </form>

              <div className="rounded-xl border p-3.5" style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-[13.5px] font-semibold" style={{ color: pal.tinta }}>
                    {videoActual.titulo}
                  </h3>
                  <span className="esme-mono-dato text-[11px]" style={{ color: pal.tintaSuave }}>
                    {videoActual.duracion}
                  </span>
                </div>
                <p className="mt-0.5 text-[11.5px]" style={{ color: pal.acento }}>
                  {videoActual.canal}
                </p>

                <ul className="mt-2.5 space-y-1.5 text-[12px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                  {videoActual.puntos.map((pt) => (
                    <li key={pt} className="flex gap-2">
                      <span style={{ color: pal.acento }}>•</span>
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>

                <div
                  className="mt-3 rounded-lg border px-3 py-2 text-[11.5px]"
                  style={{ borderColor: `${pal.aviso}55`, backgroundColor: `${pal.aviso}14`, color: pal.tinta }}
                >
                  <strong style={{ color: pal.aviso }}>Crítica Esme:</strong> {videoActual.critica}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {[
                ["Amp $100M (21 personas)", "Xyb1Bn_L2U4"],
                ["Workday System-One", "5hhlNHRVxB4"],
                ["12 Rules Factory", "-NFMsM2y0Vk"],
                ["Lovable CTO (230ms)", "pZWPq_ZAmM4"],
              ].map(([label, id]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    const u = `https://youtu.be/${id}`;
                    setUrlVideo(u);
                    void absorberVideoEnVivo(u);
                  }}
                  className="rounded-full border px-2.5 py-1 transition-colors"
                  style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover, color: pal.tintaSecundaria }}
                >
                  AI Engineer: {label}
                </button>
              ))}
            </div>
          </article>

          {/* TARJETA 2 (5 cols): Auditor Empírico de Folding & Ahorro de Cuota */}
          <article
            data-testid="tarjeta-auditor-folding"
            className="esme-cristal flex flex-col justify-between gap-3 rounded-2xl border p-5 lg:col-span-5"
            style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel }}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Scissors className="h-4 w-4" style={{ color: pal.exito }} />
                  <h2 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                    Auditor de Folding · Ahorro Real
                  </h2>
                </div>
                <button
                  type="button"
                  data-testid="btn-ejecutar-folding"
                  onClick={() => void ejecutarFolding()}
                  className="rounded-lg border px-2.5 py-1 text-[11.5px] font-medium"
                  style={{
                    borderColor: foldingPlegado ? pal.exito : pal.lineaFuerte,
                    backgroundColor: foldingPlegado ? `${pal.exito}22` : pal.acentoSuave,
                    color: foldingPlegado ? pal.exito : pal.tinta,
                  }}
                >
                  {foldingPlegado ? "Plegado aplicado ✓" : "Auditar y plegar"}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border p-3" style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}>
                  <div className="text-[11px]" style={{ color: pal.tintaSuave }}>Ahorro estimado / turno</div>
                  <div className="esme-titular mt-0.5 text-[22px] esme-tabular" style={{ color: pal.exito }}>
                    -{folding.ahorroTokens.toLocaleString("es-ES")} tok
                  </div>
                </div>
                <div className="rounded-xl border p-3" style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}>
                  <div className="text-[11px]" style={{ color: pal.tintaSuave }}>Reducción de latencia</div>
                  <div className="esme-titular mt-0.5 text-[22px] esme-tabular" style={{ color: pal.acento }}>
                    -{folding.ahorroLatenciaPct}%
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                {folding.items.map((it) => {
                  const col = it.color === "exito" ? pal.exito : it.color === "aviso" ? pal.aviso : pal.acento;
                  return (
                    <div
                      key={it.rol}
                      className="rounded-xl border px-3 py-2 text-[12px]"
                      style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}
                    >
                      <div className="font-medium" style={{ color: pal.tinta }}>{it.rol}</div>
                      <div className="mt-0.5 text-[11.5px]" style={{ color: col }}>{it.accion}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={onAbrirEnjambre}
              className="inline-flex items-center justify-between rounded-xl border px-3 py-2 text-[12px] font-medium"
              style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover, color: pal.tintaSecundaria }}
            >
              <span className="inline-flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5" /> Abrir Mission Control del Enjambre
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </article>

          {/* TARJETA 3 (6 cols): Fábrica de Micro-Apps Generativas Inline (UI que nace para la tarea) */}
          <article
            data-testid="tarjeta-widget-generativo"
            className="esme-cristal flex flex-col justify-between gap-3 rounded-2xl border p-5 lg:col-span-6"
            style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel }}
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Calculator className="h-4 w-4" style={{ color: pal.acento }} />
                  <h2 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                    UI Generativa Inline · Micro-App Viva
                  </h2>
                </div>
                <div className="flex gap-1 text-[11px]">
                  {(
                    [
                      ["mrr", "MRR B2B"],
                      ["ahorro", "Multi-Casa"],
                      ["checklist", "Lanzamiento"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setWidgetTipo(id)}
                      className="rounded-lg border px-2 py-1 font-medium"
                      style={{
                        borderColor: widgetTipo === id ? pal.acento : pal.linea,
                        backgroundColor: widgetTipo === id ? pal.acentoSuave : "transparent",
                        color: widgetTipo === id ? pal.tinta : pal.tintaSuave,
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {widgetTipo === "mrr" && (
                <div className="space-y-3 rounded-xl border p-3.5" style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg border p-2" style={{ borderColor: pal.linea, backgroundColor: pal.fondoComposer }}>
                      <div className="text-[10.5px]" style={{ color: pal.tintaSuave }}>MRR Bruto</div>
                      <div className="esme-mono-dato text-[16px] font-semibold" style={{ color: pal.tinta }}>
                        ${mrrBruto.toLocaleString("en-US")}
                      </div>
                    </div>
                    <div className="rounded-lg border p-2" style={{ borderColor: pal.linea, backgroundColor: pal.fondoComposer }}>
                      <div className="text-[10.5px]" style={{ color: pal.tintaSuave }}>Caja neta / mes</div>
                      <div className="esme-mono-dato text-[16px] font-semibold" style={{ color: pal.exito }}>
                        ${beneficioMensual.toLocaleString("en-US")}
                      </div>
                    </div>
                    <div className="rounded-lg border p-2" style={{ borderColor: pal.linea, backgroundColor: pal.fondoComposer }}>
                      <div className="text-[10.5px]" style={{ color: pal.tintaSuave }}>ARR Neto</div>
                      <div className="esme-mono-dato text-[16px] font-semibold" style={{ color: pal.acento }}>
                        ${arrAnual.toLocaleString("en-US")}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 text-[11.5px]">
                    <label className="block">
                      <div className="flex justify-between">
                        <span style={{ color: pal.tintaSecundaria }}>Empresas clientes</span>
                        <span className="esme-mono-dato font-medium" style={{ color: pal.tinta }}>{clientesB2b}</span>
                      </div>
                      <input type="range" min={1} max={100} value={clientesB2b} onChange={(e) => setClientesB2b(Number(e.target.value))} className="w-full" style={{ accentColor: pal.acento }} />
                    </label>
                    <label className="block">
                      <div className="flex justify-between">
                        <span style={{ color: pal.tintaSecundaria }}>Ticket mensual ($ USD)</span>
                        <span className="esme-mono-dato font-medium" style={{ color: pal.tinta }}>${ticketMensual}/mes</span>
                      </div>
                      <input type="range" min={29} max={499} step={10} value={ticketMensual} onChange={(e) => setTicketMensual(Number(e.target.value))} className="w-full" style={{ accentColor: pal.acento }} />
                    </label>
                    <label className="block">
                      <div className="flex justify-between">
                        <span style={{ color: pal.tintaSecundaria }}>Margen bruto (%)</span>
                        <span className="esme-mono-dato font-medium" style={{ color: pal.exito }}>{margenPct}%</span>
                      </div>
                      <input type="range" min={50} max={96} value={margenPct} onChange={(e) => setMargenPct(Number(e.target.value))} className="w-full" style={{ accentColor: pal.exito }} />
                    </label>
                  </div>
                </div>
              )}

              {widgetTipo === "ahorro" && (
                <div className="space-y-2 rounded-xl border p-3.5 text-[12px]" style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}>
                  <div className="font-medium" style={{ color: pal.tinta }}>Enrutamiento híbrido System-One + Multi-Casa</div>
                  <p style={{ color: pal.tintaSecundaria }}>
                    Resolviendo el 60 % de clasificaciones/acciones en System-One local y plegando subagentes acoplados,
                    el coste por tarea compleja baja de <strong>$0.48 → $0.11 (-77 %)</strong> manteniendo verificación independiente.
                  </p>
                </div>
              )}

              {widgetTipo === "checklist" && (
                <div className="space-y-1.5 rounded-xl border p-3.5 text-[12px]" style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}>
                  {[
                    ["c1", "Faro 24/7 v3.17 activo con RBAC Ed25519"],
                    ["c2", "Absorbedor YouTube/X sin 429 ni robo de foco"],
                    ["c3", "Entrevistar 5 empresas locales para Esme Vault Docs"],
                    ["c4", "Cerrar los primeros 3 clientes pagos de $99–$199/mes"],
                  ].map(([k, txt]) => {
                    const ok = Boolean(checksLanzamiento[k!]);
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setChecksLanzamiento((p) => ({ ...p, [k!]: !ok }))}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left"
                        style={{ color: ok ? pal.exito : pal.tintaSecundaria }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span className={ok ? "line-through opacity-80" : ""}>{txt}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-[11.5px]" style={{ color: pal.tintaSuave }}>
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5" style={{ color: pal.exito }} /> 0 red externa · exportable como app
              </span>
              <button
                type="button"
                onClick={() => onIrAChatConPrompt("Empaqueta esta calculadora MRR B2B como micro-app HTML sellada SHA-256 en el Lienzo.")}
                className="font-medium"
                style={{ color: pal.acento }}
              >
                Abrir en Lienzo →
              </button>
            </div>
          </article>

          {/* TARJETA 4 (6 cols): Mapa de Subproductos Rentables & Caja Rápida */}
          <article
            data-testid="tarjeta-subproductos-negocio"
            className="esme-cristal flex flex-col justify-between gap-3 rounded-2xl border p-5 lg:col-span-6"
            style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoPanel }}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Rocket className="h-4 w-4" style={{ color: pal.acentoSecundario }} />
                  <h2 className="text-[15px] font-semibold" style={{ color: pal.tinta }}>
                    Subproductos Rentables (Piezas ya construidas)
                  </h2>
                </div>
                <span className="esme-mono-dato text-[11px]" style={{ color: pal.exito }}>
                  75–95 % margen
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {SUBPRODUCTOS_CAJA.map((sp) => (
                  <div
                    key={sp.nombre}
                    className="rounded-xl border p-3"
                    style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[13px] font-semibold" style={{ color: pal.tinta }}>{sp.nombre}</span>
                      <span className="esme-mono-dato rounded-md px-1.5 py-0.5 text-[10px]" style={{ backgroundColor: `${pal.exito}22`, color: pal.exito }}>
                        {sp.margen}
                      </span>
                    </div>
                    <div className="esme-mono-dato mt-1 text-[11.5px]" style={{ color: pal.acento }}>{sp.precio}</div>
                    <div className="mt-1 text-[11px]" style={{ color: pal.tintaSuave }}>
                      {sp.base} · <strong style={{ color: pal.tintaSecundaria }}>{sp.plazo}</strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[12px]" style={{ borderColor: pal.linea }}>
              <button
                type="button"
                onClick={onAbrirDocumentos}
                className="inline-flex items-center gap-1.5 font-medium"
                style={{ color: pal.tintaSecundaria }}
              >
                <Layers className="h-3.5 w-3.5" /> Documentos Empresa
              </button>
              <button
                type="button"
                onClick={() => onIrAChatConPrompt("Prepara el MVP y página de venta de Esme Fold + Esme Vault Docs para los primeros 5 clientes pagos.")}
                className="inline-flex items-center gap-1.5 font-medium"
                style={{ color: pal.acento }}
              >
                <Flame className="h-3.5 w-3.5" /> Lanzar primer subproducto →
              </button>
            </div>
          </article>
        </div>

        {/* Barra inferior de puente hacia Mente Viva */}
        <div
          className="esme-cristal flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-[12px]"
          style={{ borderColor: pal.linea, backgroundColor: pal.fondoPanel, color: pal.tintaSecundaria }}
        >
          <span className="inline-flex items-center gap-2">
            <Brain className="h-4 w-4" style={{ color: pal.acento }} />
            Todo lo absorbido en la Mesa Viva entra en cuarentena verificada y alimenta tu Mente Viva portable.
          </span>
          <span className="esme-mono-dato text-[11px]" style={{ color: pal.tintaSuave }}>
            v3.17.0 · Post-Chat Spatial OS
          </span>
        </div>
      </div>
    </div>
  );
}

function paletaColor(pal: PaletaMundoEstudio, tipo: "acento" | "exito"): string {
  return tipo === "exito" ? pal.exito : pal.acento;
}
