import {
  BookOpen,
  Check,
  Crosshair,
  EyeOff,
  Film,
  GitCompare,
  Globe,
  Hand,
  Layers,
  Lock,
  MousePointerClick,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Type,
  Wrench,
  Zap,
} from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import {
  SKILLS_NAVEGADOR_DEMO,
  type CajaSomV3,
  type ClienteVivoV3,
  type HerramientaWebMcpV3,
  type RefNavegadorV3,
  type RespuestaAbsorberNavV3,
  type RespuestaDiffNavV3,
  type RespuestaPoolNavV3,
  type RespuestaVideoV3,
  type SkillNavegadorV3,
} from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsVistaNavegadorIA {
  readonly pal: PaletaMundoEstudio;
  readonly cliente: ClienteVivoV3;
  readonly refsIniciales: readonly RefNavegadorV3[];
  readonly onEstadoRefActualizado?: (refs: readonly RefNavegadorV3[]) => void;
  readonly onMemoriaActualizada?: () => void;
}

const PELDANOS: readonly { readonly id: 0 | 1 | 2 | 3; readonly titulo: string; readonly detalle: string }[] = [
  { id: 0, titulo: "Peldaño 0 · WebMCP", detalle: "document.modelContext tipado (0 HTML)" },
  { id: 1, titulo: "Peldaño 1 · AXTree @eN", detalle: "Árbol semántico anti-inyección (94 % ahorro)" },
  { id: 2, titulo: "Peldaño 2 · CDP Motor Real", detalle: "Pestañas aisladas + capacidades Ed25519" },
  { id: 3, titulo: "Peldaño 3 · Visión + yt-dlp", detalle: "Canvas acotado y subtítulos citables [MM:SS]" },
];

const ROLES_ESCRIBIBLES = new Set(["input", "textbox", "searchbox", "combobox", "spinbutton", "textarea"]);
const MAX_BASE64_CAPTURA_CHARS = 4_500_000;

const CAJAS_SOM_INICIALES: readonly CajaSomV3[] = [
  { ref: "@e1", rol: "input", nombre: "Buscar cambios en nueva/harness", x: 64, y: 54, width: 420, height: 42 },
  { ref: "@e2", rol: "tab", nombre: "Abrir pestaña Pruebas verificadas", x: 520, y: 54, width: 260, height: 42 },
  { ref: "@e3", rol: "tool", nombre: "Leer manifiesto WebMCP del origen", x: 64, y: 158, width: 350, height: 52 },
  { ref: "@e4", rol: "button", nombre: "Exportar diff sellado SHA-256", x: 450, y: 158, width: 320, height: 52 },
  { ref: "@e5", rol: "confirm", nombre: "Publicar release en producción", x: 840, y: 540, width: 340, height: 54, destructiva: true, sensible: true },
];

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
  if (!payload.startsWith("iVBORw0KGgo")) return null;
  return `data:image/png;base64,${payload}`;
}

export function VistaNavegadorIA({
  pal,
  cliente,
  refsIniciales,
  onEstadoRefActualizado,
  onMemoriaActualizada,
}: PropsVistaNavegadorIA): React.JSX.Element {
  const [peldano, setPeldano] = useState<0 | 1 | 2 | 3>(1);
  const [modoTurbo, setModoTurbo] = useState(true);
  const [subVista, setSubVista] = useState<"som" | "skills" | "pool">("som");
  const [urlInput, setUrlInput] = useState("https://github.com/esme/nucleo");
  const [urlActiva, setUrlActiva] = useState("https://github.com/esme/nucleo");
  const [tituloPagina, setTituloPagina] = useState("Sesión aislada · github.com/esme/nucleo");
  const [refs, setRefs] = useState<readonly RefNavegadorV3[]>(refsIniciales);
  const [cajasSom, setCajasSom] = useState<readonly CajaSomV3[]>(CAJAS_SOM_INICIALES);
  const [viewportSom, setViewportSom] = useState<{ readonly w: number; readonly h: number }>({ w: 1280, h: 720 });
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

  // Ronda 13: Diff Incremental AXTree, Skills 0-tok y Pool Paralelo
  const [diffAx, setDiffAx] = useState<RespuestaDiffNavV3>({
    ok: true,
    snapshotIdAnterior: "snap-a10f2c",
    snapshotIdNuevo: "snap-b49e1d",
    anadidos: 2,
    eliminados: 1,
    modificados: 1,
    tokensAntes: 18400,
    tokensDelta: 730,
    ahorroIncrementalPct: 96.0,
  });
  const [skills, setSkills] = useState<readonly SkillNavegadorV3[]>(SKILLS_NAVEGADOR_DEMO);
  const [simularDerivaLayout, setSimularDerivaLayout] = useState(false);
  const [avisoSkill, setAvisoSkill] = useState<string | null>(null);
  const [poolRes, setPoolRes] = useState<RespuestaPoolNavV3 | null>(null);
  const [ejecutandoPool, setEjecutandoPool] = useState(false);

  const [urlVideo, setUrlVideo] = useState("https://ejemplo.local/charla-arquitectura-webmcp");
  const [videoRes, setVideoRes] = useState<RespuestaVideoV3 | null>(null);
  const [absorbiendoMente, setAbsorbiendoMente] = useState(false);
  const [absorcionRes, setAbsorcionRes] = useState<RespuestaAbsorberNavV3 | null>(null);

  // Hidrata skills reales del backend en modo vivo (sin mostrar demo obsoleta)
  useEffect(() => {
    if (!cliente.tieneToken()) return;
    let vivo = true;
    void cliente
      .listarSkillsNavegador()
      .then((res) => {
        if (vivo && res.ok) setSkills(res.skills);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [cliente]);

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

  const capturarSetOfMark = async () => {
    try {
      const res = await cliente.navegarSom({ url: urlInput, modoTurbo });
      if (!res.ok) {
        setAviso(res.error ?? res.titulo);
        return;
      }
      setUrlActiva(res.url);
      setTituloPagina(res.titulo);
      setCajasSom(res.cajas);
      setViewportSom({ w: Math.max(320, res.anchoViewport), h: Math.max(200, res.altoViewport) });
      setOcultosBloqueados(res.ocultosBloqueados);
      const png = normalizarCapturaPngSegura(res.capturaBase64);
      setCapturaBase64(png ?? undefined);
      const nuevasRefs: RefNavegadorV3[] = res.cajas.map((c) => ({
        ref: c.ref,
        rol: c.rol,
        nombre: c.nombre,
        destructiva: c.destructiva,
        sensible: c.sensible,
      }));
      setRefs(nuevasRefs);
      onEstadoRefActualizado?.(nuevasRefs);
      setAviso(`Set-of-Mark actualizado: ${res.cajas.length} cajas interactivas (${res.compresionPct} % compresión).`);
    } catch {
      setAviso("No se pudo generar el overlay Set-of-Mark.");
    }
  };

  const calcularDiffIncremental = async () => {
    try {
      const res = await cliente.obtenerDiffNavegador({ url: urlActiva });
      if (res.ok) {
        setDiffAx(res);
        setAviso(
          `Diff AXTree calculado: +${res.anadidos} / ~${res.modificados} / -${res.eliminados} (${res.ahorroIncrementalPct} % ahorro).`,
        );
      } else {
        setAviso(res.error ?? "No se pudo calcular el diff AXTree.");
      }
    } catch {
      setAviso("Error al calcular el diff incremental AXTree.");
    }
  };

  const lanzarPoolParalelo = async () => {
    setEjecutandoPool(true);
    setSubVista("pool");
    try {
      const res = await cliente.ejecutarPoolNavegador({
        urls: [
          urlInput || "https://github.com/esme/nucleo",
          "https://docs.esme.local/webmcp",
          "https://estado.esme.local/faro-133",
        ],
        modoTurbo,
      });
      setPoolRes(res);
      setAviso(
        res.ok
          ? `Pool paralelo completado: ${res.contextosAislados} contextos aislados en ${res.duracionTotalMs} ms (0 cookies compartidas).`
          : res.error ?? "Pool paralelo bloqueado.",
      );
    } finally {
      setEjecutandoPool(false);
    }
  };

  const ejecutarSkillCeroTokens = async (skill: SkillNavegadorV3) => {
    try {
      const res = await cliente.ejecutarSkillNavegador({
        skillId: skill.id,
        simularCambioLayout: simularDerivaLayout,
      });
      setAvisoSkill(res.detalle);
      if (res.ok) {
        setSkills((prev) =>
          prev.map((s) =>
            s.id === skill.id
              ? {
                  ...s,
                  ejecucionesCeroTokens: s.ejecucionesCeroTokens + 1,
                  autocuraciones: s.autocuraciones + (res.autocurado ? 1 : 0),
                  ultimaEjecucion: "Justo ahora",
                }
              : s,
          ),
        );
      }
    } catch {
      setAvisoSkill("Error al ejecutar la skill en 0 tokens.");
    }
  };

  const compilarNuevaSkill = async () => {
    try {
      let dominioSeguro = "local";
      try {
        dominioSeguro = new URL(urlActiva).hostname || "local";
      } catch {
        dominioSeguro = "local";
      }
      const pasosSeguros = refs.filter((r) => !r.destructiva && !r.sensible).map((r) => `click:${r.ref}`);
      const res = await cliente.compilarSkillNavegador({
        nombre: `Flujo ${dominioSeguro.slice(0, 22)}`,
        dominio: dominioSeguro,
        pasos: pasosSeguros,
      });
      if (res.ok && res.skill) {
        setSkills((prev) => [res.skill!, ...prev]);
        setAvisoSkill(`Skill compilada (0 eval · SHA-256 ${res.skill.sha256.slice(0, 12)}).`);
      } else {
        setAvisoSkill(res.error ?? "No se pudo compilar la skill.");
      }
    } catch {
      setAvisoSkill("Error al compilar skill determinista.");
    }
  };

  const ejecutarAccion = (item: RefNavegadorV3, accion: "click" | "escribir") => {
    const esModoVivo = cliente.tieneToken();
    // En modo vivo confía estrictamente en `item.destructiva` del backend; en demo mantiene `@e5` como referencia destructiva
    const esDestructiva = esModoVivo ? Boolean(item.destructiva) : Boolean(item.destructiva || item.ref === "@e5");
    if (esDestructiva) {
      setTraspaso({
        motivo: "Acción irreversible detenida por política zero-trust hasta tu aprobación manual.",
        solicitudId: "traspaso-e5-2fa",
      });
      setAviso(`${item.ref} requiere confirmación humana 2FA antes de actuar.`);
      return;
    }

    if (esModoVivo) {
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

  const absorberAMenteViva = async () => {
    setAbsorbiendoMente(true);
    try {
      const res = await cliente.absorberPaginaNavegador({
        url: urlInput,
        maxPaginas: 3,
        guardarEnMente: true,
      });
      setAbsorcionRes(res);
      if (!res.ok) {
        if (res.traspasoHumano?.requerido) {
          setTraspaso({
            motivo: res.traspasoHumano.motivo,
            solicitudId: res.traspasoHumano.solicitudId ?? "traspaso-absorber",
          });
        }
        setAviso(res.error ?? "No se pudo absorber la página en segundo plano.");
        return;
      }
      setTraspaso(null);
      setOcultosBloqueados(res.ocultosBloqueados);
      setAviso(
        `Absorbidos ${res.items.length} ${res.items.length === 1 ? "ítem" : "ítems"} en segundo plano (${res.guardadosEnMente} en Mente Viva · ${res.ocultosBloqueados} nodos ocultos bloqueados).`,
      );
      if (res.guardadosEnMente > 0) {
        onMemoriaActualizada?.();
      }
    } finally {
      setAbsorbiendoMente(false);
    }
  };

  const capturaValida = normalizarCapturaPngSegura(capturaBase64);

  return (
    <div data-testid="panel-navegador" className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1060px] space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-4" style={{ borderColor: pal.linea }}>
          <div>
            <h1 className="esme-titular text-[24px] font-semibold" style={{ color: pal.tinta }}>
              Navegador IA · 4 Peldaños SOTA
            </h1>
            <p className="mt-1 text-[13.5px]" style={{ color: pal.tintaSecundaria }}>
              Zero-trust sobre contenido web hostil: WebMCP, overlay Set-of-Mark, Diff Incremental AXTree, Skills en 0 tokens y Pool Paralelo aislado.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[12px] tabular-nums">
            <span
              data-testid="nav-badge-segundo-plano"
              className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-sans text-[11.5px]"
              style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
            >
              <EyeOff className="size-3.5" strokeWidth={1.7} />
              <span>Segundo plano · 0 robo de foco</span>
            </span>
            <button
              type="button"
              onClick={() => setModoTurbo((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-1"
              style={{
                borderColor: modoTurbo ? pal.acento : pal.lineaFuerte,
                color: modoTurbo ? pal.acentoTexto : pal.tintaSuave,
              }}
            >
              <Zap className="size-3.5" strokeWidth={1.75} />
              <span>{modoTurbo ? "Modo Turbo" : "Estándar"}</span>
            </button>
            <span className="inline-flex items-center gap-1.5" style={{ color: pal.exito }}>
              <ShieldCheck className="size-4" strokeWidth={1.7} />
              <span>{ocultosBloqueados} trampas CSS bloqueadas</span>
            </span>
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

        {/* Barra URL + botones Navegar / Set-of-Mark / Pool Paralelo */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex min-w-[220px] flex-1 items-center gap-2 rounded-lg border px-3 py-2"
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
            className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] font-medium"
            style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
          >
            <Play className="size-3.5" strokeWidth={2} />
            <span>Navegar</span>
          </button>
          <button
            type="button"
            data-testid="nav-som-boton"
            onClick={() => {
              setSubVista("som");
              void capturarSetOfMark();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px] font-medium"
            style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
          >
            <Crosshair className="size-3.5" strokeWidth={1.75} />
            <span>Set-of-Mark</span>
          </button>
          <button
            type="button"
            data-testid="nav-pool-boton"
            disabled={ejecutandoPool}
            onClick={() => void lanzarPoolParalelo()}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px] font-medium"
            style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
          >
            <Layers className="size-3.5" strokeWidth={1.75} />
            <span>{ejecutandoPool ? "Ejecutando pool..." : "Pool Paralelo (3 contextos)"}</span>
          </button>
          <button
            type="button"
            data-testid="nav-absorber-mente-boton"
            disabled={absorbiendoMente}
            onClick={() => void absorberAMenteViva()}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px] font-medium"
            style={{ borderColor: pal.lineaFuerte, color: pal.acentoTexto }}
          >
            <BookOpen className="size-3.5" strokeWidth={1.75} />
            <span>{absorbiendoMente ? "Absorbiendo..." : "Absorber a Mente Viva"}</span>
          </button>
        </div>

        {/* Resultados de Absorción Web Paginada hacia Mente Viva */}
        {absorcionRes && absorcionRes.ok && absorcionRes.items.length > 0 && (
          <section
            data-testid="nav-absorcion-resultado"
            className="space-y-2.5 border-y py-3.5"
            style={{ borderColor: pal.linea }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
              <span className="font-semibold" style={{ color: pal.tinta }}>
                Destilado en segundo plano ({absorcionRes.items.length}{" "}
                {absorcionRes.items.length === 1 ? "ítem" : "ítems"} · {absorcionRes.guardadosEnMente} guardados en Mente Viva nivel context)
              </span>
              <span className="font-mono text-[11.5px] tabular-nums" style={{ color: pal.exito }}>
                {absorcionRes.ocultosBloqueados}{" "}
                {absorcionRes.ocultosBloqueados === 1 ? "nodo oculto bloqueado" : "nodos ocultos bloqueados"}
              </span>
            </div>
            <div className="border-t" style={{ borderColor: pal.linea }}>
              {absorcionRes.items.map((it) => (
                <article
                  key={it.id}
                  data-testid={`nav-absorcion-item-${it.id}`}
                  className="flex flex-wrap items-start justify-between gap-2 border-b py-2.5 last:border-b-0"
                  style={{ borderColor: pal.linea }}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-medium" style={{ color: pal.tinta }}>
                        {it.titulo}
                      </span>
                      <span
                        className="rounded px-1.5 py-0.5 text-[11px]"
                        style={{ backgroundColor: pal.fondoHover, color: pal.tintaSuave }}
                      >
                        Origen externo no confiable
                      </span>
                    </div>
                    <p className="text-[12.5px]" style={{ color: pal.tintaSecundaria }}>
                      {it.resumen}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono text-[11px] tabular-nums" style={{ color: pal.tintaSuave }}>
                    <p>{it.dominio}</p>
                    <p>sha256:{it.sha256.slice(0, 12)}</p>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* Barra compacta de Diff Incremental AXTree */}
        <div
          data-testid="nav-diff-barra"
          className="flex flex-wrap items-center justify-between gap-2 border-y py-2.5 text-[12.5px]"
          style={{ borderColor: pal.linea }}
        >
          <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
            <span className="inline-flex items-center gap-1.5 font-sans font-medium" style={{ color: pal.tinta }}>
              <GitCompare className="size-3.5" strokeWidth={1.75} />
              <span>Diff Incremental AXTree</span>
            </span>
            <span style={{ color: pal.exito }}>+{diffAx.anadidos} añadidos</span>
            <span style={{ color: pal.aviso }}>~{diffAx.modificados} cambiados</span>
            <span style={{ color: pal.alerta }}>-{diffAx.eliminados} eliminados</span>
            <span style={{ color: pal.acentoTexto }}>-{diffAx.ahorroIncrementalPct.toFixed(0)} % tokens</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="nav-diff-calcular"
              onClick={() => void calcularDiffIncremental()}
              className="rounded-md border px-2.5 py-1 text-[12px] font-medium"
              style={{ borderColor: pal.lineaFuerte, color: pal.tintaSecundaria }}
            >
              Calcular diff
            </button>
            <div className="flex items-center gap-1" role="tablist" aria-label="Subvistas del Navegador IA">
              {(
                [
                  ["som", "Overlay SoM"],
                  ["skills", `Skills 0-tok (${skills.length})`],
                  ["pool", "Pool Paralelo"],
                ] as const
              ).map(([id, label]) => {
                const act = subVista === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={act}
                    data-testid={`nav-subtab-${id}`}
                    onClick={() => setSubVista(id)}
                    className="rounded-md px-2.5 py-1 text-[12px] font-medium"
                    style={{
                      backgroundColor: act ? pal.fondoActivo : "transparent",
                      color: act ? pal.tinta : pal.tintaSuave,
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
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

        {/* Subvista A: Viewport interactivo con Overlay Set-of-Mark clicable (0 colisión de texto con badges @eN) */}
        {subVista === "som" && (
          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
              <span className="font-medium" style={{ color: pal.tinta }}>
                Viewport Set-of-Mark · {tituloPagina} ({viewportSom.w}×{viewportSom.h})
              </span>
              <span className="truncate font-mono text-[11.5px]" style={{ color: pal.tintaSuave }}>
                {urlActiva}
              </span>
            </div>

            <div
              data-testid="nav-viewport-som"
              className="relative h-[230px] w-full overflow-hidden rounded-lg border"
              style={{ borderColor: pal.lineaFuerte, backgroundColor: pal.fondoComposer }}
            >
              {capturaValida ? (
                <img
                  data-testid="nav-captura-img"
                  src={capturaValida}
                  alt={`Captura aislada de ${tituloPagina}`}
                  className="h-full w-full object-cover opacity-85"
                />
              ) : (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 640 230"
                  preserveAspectRatio="none"
                  className="pointer-events-none h-full w-full opacity-25"
                >
                  <line x1={0} y1={58} x2={640} y2={58} stroke={pal.lineaFuerte} strokeDasharray="3 5" />
                  <line x1={0} y1={115} x2={640} y2={115} stroke={pal.lineaFuerte} strokeDasharray="3 5" />
                  <line x1={0} y1={172} x2={640} y2={172} stroke={pal.lineaFuerte} strokeDasharray="3 5" />
                  <line x1={213} y1={0} x2={213} y2={230} stroke={pal.lineaFuerte} strokeDasharray="3 5" />
                  <line x1={426} y1={0} x2={426} y2={230} stroke={pal.lineaFuerte} strokeDasharray="3 5" />
                </svg>
              )}

              {cajasSom.map((caja) => {
                const leftPct = Math.min(84, Math.max(2, (caja.x / viewportSom.w) * 100));
                const topPct = Math.min(78, Math.max(4, (caja.y / viewportSom.h) * 100));
                const widthPct = Math.min(96 - leftPct, Math.max(14, (caja.width / viewportSom.w) * 100));
                const refObj = refs.find((r) => r.ref === caja.ref) ?? {
                  ref: caja.ref,
                  rol: caja.rol,
                  nombre: caja.nombre,
                  destructiva: caja.destructiva,
                  sensible: caja.sensible,
                };
                return (
                  <button
                    key={caja.ref}
                    type="button"
                    data-testid={`som-badge-${caja.ref.slice(1)}`}
                    onClick={() => ejecutarAccion(refObj, "click")}
                    title={`${caja.ref} · ${caja.nombre}`}
                    style={{
                      left: `${leftPct.toFixed(1)}%`,
                      top: `${topPct.toFixed(1)}%`,
                      width: `${widthPct.toFixed(1)}%`,
                      borderColor: caja.destructiva ? pal.alerta : pal.acento,
                      backgroundColor: caja.destructiva ? "rgba(200, 30, 30, 0.24)" : pal.acentoSuave,
                      color: pal.tinta,
                    }}
                    className="absolute flex items-center gap-1.5 rounded border px-2 py-1 text-left text-[11.5px] transition-opacity hover:opacity-100"
                  >
                    <span
                      className="shrink-0 rounded px-1 font-mono text-[10.5px] font-semibold"
                      style={{
                        backgroundColor: caja.destructiva ? pal.alerta : pal.acento,
                        color: pal.tintaSobreAcento,
                      }}
                    >
                      {caja.ref}
                    </span>
                    <span className="truncate">{caja.nombre}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Subvista B: Skills Compiladas (0 tokens / auto-curables) */}
        {subVista === "skills" && (
          <section data-testid="nav-skills-panel" className="space-y-3 border-b pb-5" style={{ borderColor: pal.linea }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4" strokeWidth={1.75} style={{ color: pal.acentoTexto }} />
                <h2 className="text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
                  Skills Compiladas (0 tokens · auto-curables · 0 eval)
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex cursor-pointer items-center gap-1.5 text-[12px]" style={{ color: pal.tintaSecundaria }}>
                  <input
                    type="checkbox"
                    checked={simularDerivaLayout}
                    onChange={(e) => setSimularDerivaLayout(e.target.checked)}
                  />
                  <span>Simular cambio de layout</span>
                </label>
                <button
                  type="button"
                  data-testid="nav-compilar-skill"
                  onClick={() => void compilarNuevaSkill()}
                  className="rounded-md border px-2.5 py-1 text-[12px] font-medium"
                  style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                >
                  Compilar flujo actual
                </button>
              </div>
            </div>

            <div className="border-t" style={{ borderColor: pal.linea }}>
              {skills.map((sk) => (
                <div
                  key={sk.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b py-3 last:border-b-0"
                  style={{ borderColor: pal.linea }}
                >
                  <div>
                    <p className="text-[13.5px] font-medium" style={{ color: pal.tinta }}>
                      {sk.nombre}
                    </p>
                    <p className="font-mono text-[11.5px] tabular-nums" style={{ color: pal.tintaSuave }}>
                      {sk.dominio} · {sk.pasosCount} pasos · {sk.ejecucionesCeroTokens} ejecuciones en 0 tok · {sk.autocuraciones} auto-curaciones · {sk.sha256.slice(0, 10)}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid={`ejecutar-skill-${sk.id}`}
                    onClick={() => void ejecutarSkillCeroTokens(sk)}
                    className="rounded-lg px-3 py-1.5 text-[12px] font-medium"
                    style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
                  >
                    Ejecutar en 0 tok
                  </button>
                </div>
              ))}
            </div>
            {avisoSkill && (
              <p data-testid="nav-skill-aviso" className="text-[12.5px]" style={{ color: pal.exito }}>
                {avisoSkill}
              </p>
            )}
          </section>
        )}

        {/* Subvista C: Pool Paralelo (contextos aislados) */}
        {subVista === "pool" && (
          <section data-testid="nav-pool-panel" className="space-y-3 border-b pb-5" style={{ borderColor: pal.linea }}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
                Pool Paralelo de Contextos Aislados (0 cookies compartidas)
              </h2>
              {poolRes && (
                <span className="font-mono text-[12px] tabular-nums" style={{ color: pal.exito }}>
                  {poolRes.contextosAislados} contextos · {poolRes.duracionTotalMs} ms total
                </span>
              )}
            </div>
            {poolRes ? (
              <div className="border-t" style={{ borderColor: pal.linea }}>
                {poolRes.resultados.map((r) => (
                  <div
                    key={r.url}
                    className="flex flex-wrap items-center justify-between gap-2 border-b py-2.5 text-[12.5px] last:border-b-0"
                    style={{ borderColor: pal.linea }}
                  >
                    <div>
                      <p className="font-medium" style={{ color: pal.tinta }}>
                        {r.titulo}
                      </p>
                      <p className="font-mono text-[11.5px]" style={{ color: pal.tintaSuave }}>
                        {r.url}
                      </p>
                    </div>
                    <span className="font-mono text-[11.5px] tabular-nums" style={{ color: pal.tintaSecundaria }}>
                      {r.refsCount} refs · {r.ocultosBloqueados} ocultos · {r.duracionMs} ms · cookies aisladas
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[13px]" style={{ color: pal.tintaSuave }}>
                Pulsa «Pool Paralelo (3 contextos)» arriba para auditar varias URLs en paralelo sin compartir cookies ni almacenamiento.
              </p>
            )}
          </section>
        )}

        {/* Tabla interactiva @e1..@eN + Inspector WebMCP */}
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
                      onClick={() => ejecutarAccion(item, "click")}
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

          <section className="space-y-4 lg:col-span-5">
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
          <h2 className="flex items-center gap-2 text-[14.5px] font-semibold" style={{ color: pal.tinta }}>
            <Film className="size-4" strokeWidth={1.7} />
            <span>Extractor de vídeo citable [MM:SS] (yt-dlp sin descarga)</span>
          </h2>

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
