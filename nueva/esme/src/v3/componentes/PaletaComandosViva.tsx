// Ronda 31 (v3.31.0) — Paleta de Comandos Viva ⌘K estilo Raycast × Linear.
// Búsqueda federada sub-milisegundo en Rust (BM25F+RRF), acciones vivas con prefijo (`> swe`, `> mcts`, `> dag`),
// vista previa instantánea de ADN/Mundos con reversión exacta con `Esc`, y teclas físicas anodizadas.
import { Command } from "cmdk";
import {
  AlertOctagon,
  Code2,
  Command as CommandIcon,
  Cpu,
  Flame,
  GitBranch,
  Layers,
  Moon,
  Sparkles,
  Swords,
  Terminal,
  Zap,
} from "lucide-react";
import { Dialog } from "radix-ui";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { sonarDetent } from "../acustica-tactil";
import { PRESETS_ADN_ESME, type AdnVisualPersonalizado } from "../motor-adn-visual";
import type { ModoInterfazV3, PaletaMundoEstudio, SuperficieV3 } from "../paleta-estudio";

export interface ResultadoBusquedaFederadaItemUi {
  readonly id: string;
  readonly categoria:
    | "regla-ace"
    | "episodio"
    | "hecho"
    | "hecho-semantico"
    | "archivo"
    | "archivo-proyecto"
    | "accion"
    | "accion-rapida";
  readonly titulo: string;
  readonly subtitulo: string;
  readonly ruta?: string;
  readonly puntajeRrf: number;
  readonly accionSugerida?: string;
}

export interface RespuestaBusquedaFederadaUi {
  readonly ok: boolean;
  readonly consulta: string;
  readonly motorBusqueda: "rust-nativo" | "ts-respaldo";
  readonly latenciaRustUs: number;
  readonly totalCandidatos: number;
  readonly resultados: readonly ResultadoBusquedaFederadaItemUi[];
}

export interface PropsPaletaComandosViva {
  readonly abierta: boolean;
  readonly onOpenChange: (v: boolean) => void;
  readonly pal: PaletaMundoEstudio;
  readonly modoInterfaz: ModoInterfazV3;
  readonly adnActual: AdnVisualPersonalizado;
  readonly onIrASuperficie: (s: SuperficieV3) => void;
  readonly onCambiarModoInterfaz: (m: ModoInterfazV3) => void;
  readonly onAbrirPanelDerecho: (modo: "laboratorio" | "arena" | "lienzo") => void;
  readonly onEjecutarSuenio: () => void;
  readonly onActivarEstop: () => void;
  readonly onAbrirEstudioAdn: () => void;
  readonly onAplicarAdn: (adn: AdnVisualPersonalizado) => void;
  readonly onVistaPreviaAdn?: (adn: AdnVisualPersonalizado) => void;
  readonly onBuscarFederado?: (consulta: string) => Promise<RespuestaBusquedaFederadaUi>;
  readonly onEjecutarComandoVivo?: (comando: {
    readonly tipo:
      | "swe"
      | "mcts"
      | "dag"
      | "auditar"
      | "bench"
      | "apca"
      | "esfuerzo"
      | "modelos"
      | "a2a"
      | "mcp"
      | "al-dia"
      | "migrar"
      | "desaprender"
      | "centinela"
      | "suscripciones"
      | "actualizar"
      | "voz"
      | "artefactos"
      | "skins";
    readonly argumento: string;
  }) => void;
}

function etiquetaCategoria(cat: ResultadoBusquedaFederadaItemUi["categoria"]): string {
  if (cat === "regla-ace") return "ACE";
  if (cat === "episodio") return "Episodio";
  if (cat === "hecho" || cat === "hecho-semantico") return "Hecho";
  if (cat === "archivo" || cat === "archivo-proyecto") return "Archivo";
  return "Acción";
}

function parsearPrefijoVivo(texto: string): {
  readonly tipo:
    | "swe"
    | "mcts"
    | "dag"
    | "auditar"
    | "bench"
    | "apca"
    | "esfuerzo"
    | "modelos"
    | "a2a"
    | "mcp"
    | "al-dia"
    | "migrar"
    | "desaprender"
    | "centinela"
    | "suscripciones"
    | "actualizar"
    | "voz"
    | "artefactos"
    | "skins";
  readonly etiqueta: string;
  readonly argumento: string;
} | null {
  const limpio = texto.trim();
  if (!limpio.startsWith(">")) return null;
  const sinFlecha = limpio.slice(1).trim();
  const [cmdRaw, ...resto] = sinFlecha.split(/\s+/);
  const cmd = (cmdRaw ?? "").toLowerCase();
  const argumento = resto.join(" ").trim();
  if (cmd === "swe") return { tipo: "swe", etiqueta: "Lanzar Agente SWE Multiarchivo", argumento };
  if (cmd === "mcts") return { tipo: "mcts", etiqueta: "Lanzar Evolución AlphaEvolve MCTS", argumento };
  if (cmd === "dag") return { tipo: "dag", etiqueta: "Abrir y ejecutar DAG Paralelo Rust", argumento };
  if (cmd === "auditar" || cmd === "auto") {
    return { tipo: "auditar", etiqueta: "Auto-auditar arquitectura Rust (0 ciclos)", argumento };
  }
  if (cmd === "bench" || cmd === "16" || cmd === "18" || cmd === "20" || cmd === "22" || cmd === "24") {
    return { tipo: "bench", etiqueta: "Ejecutar Benchmark Frío 24/24", argumento };
  }
  if (cmd === "voz" || cmd === "voice" || cmd === "micro") {
    return { tipo: "voz", etiqueta: "Abrir Voz Natural Inteligente (Rust #14)", argumento };
  }
  if (cmd === "artefactos" || cmd === "artifacts") {
    return { tipo: "artefactos", etiqueta: "Abrir Galería de Artefactos v1 · v2 · v3", argumento };
  }
  if (cmd === "skins" || cmd === "plantillas" || cmd === "temas") {
    return { tipo: "skins", etiqueta: "Abrir Selector de 5 Skins y 4 Plantillas", argumento };
  }
  if (cmd === "apca") return { tipo: "apca", etiqueta: "Auditar contraste perceptual APCA Rust", argumento };
  if (cmd === "esfuerzo") {
    return { tipo: "esfuerzo", etiqueta: "Abrir Dial «Esfuerzo Total» Pareto Rust #12", argumento };
  }
  if (cmd === "modelos" || cmd === "byok") {
    return { tipo: "modelos", etiqueta: "Abrir Centro de Modelos, Suscripciones y Claves API", argumento };
  }
  if (cmd === "suscripciones" || cmd === "planes") {
    return { tipo: "suscripciones", etiqueta: "Abrir Suscripciones (Pro/Max/Plus/Ultra) y Claves API", argumento };
  }
  if (cmd === "actualizar" || cmd === "update") {
    return { tipo: "actualizar", etiqueta: "Comprobar y aplicar actualización firmada Ed25519", argumento };
  }
  if (cmd === "a2a") {
    return { tipo: "a2a", etiqueta: "Inspeccionar Agent Card A2A v1.0", argumento };
  }
  if (cmd === "mcp") {
    return { tipo: "mcp", etiqueta: "Abrir Consola MCP 2025-06-18 (JSON-RPC 2.0)", argumento };
  }
  if (cmd === "al-dia" || cmd === "aldia") {
    return { tipo: "al-dia", etiqueta: "Abrir Briefing «Al Día» (0 tokens IA) y Cadena Rust #13", argumento };
  }
  if (cmd === "migrar") {
    return { tipo: "migrar", etiqueta: "Abrir Migración Día-1 de Historial Externo (Mente Viva)", argumento };
  }
  if (cmd === "desaprender") {
    return { tipo: "desaprender", etiqueta: "Abrir Desaprendizaje Criptográfico SHA-256 (Mente Viva)", argumento };
  }
  if (cmd === "centinela") {
    return { tipo: "centinela", etiqueta: "Abrir Centinela Nube y Tope USD «Pausa y Pregunta»", argumento };
  }
  return null;
}

export function PaletaComandosViva({
  abierta,
  onOpenChange,
  pal,
  modoInterfaz,
  adnActual,
  onIrASuperficie,
  onCambiarModoInterfaz,
  onAbrirPanelDerecho,
  onEjecutarSuenio,
  onActivarEstop,
  onAbrirEstudioAdn,
  onAplicarAdn,
  onVistaPreviaAdn,
  onBuscarFederado,
  onEjecutarComandoVivo,
}: PropsPaletaComandosViva): React.JSX.Element {
  const [busqueda, setBusqueda] = useState("");
  const [federado, setFederado] = useState<RespuestaBusquedaFederadaUi | null>(null);
  const [recientes, setRecientes] = useState<readonly string[]>([]);
  const adnAlAbrirRef = useRef<AdnVisualPersonalizado>(adnActual);
  const confirmadoAdnRef = useRef(false);
  const huboVistaPreviaRef = useRef(false);

  useEffect(() => {
    if (abierta) {
      adnAlAbrirRef.current = adnActual;
      confirmadoAdnRef.current = false;
      huboVistaPreviaRef.current = false;
      setBusqueda("");
      setFederado(null);
    }
  }, [abierta]);

  useEffect(() => {
    if (!abierta || !onBuscarFederado) return;
    const q = busqueda.trim();
    if (q.length < 2 || q.startsWith(">")) {
      setFederado(null);
      return;
    }
    let cancelado = false;
    const temporizador = setTimeout(() => {
      void onBuscarFederado(q)
        .then((res) => {
          if (!cancelado && res.ok) setFederado(res);
        })
        .catch(() => undefined);
    }, 90);
    return () => {
      cancelado = true;
      clearTimeout(temporizador);
    };
  }, [abierta, busqueda, onBuscarFederado]);

  const registrarReciente = (titulo: string) => {
    setRecientes((prev) => [titulo, ...prev.filter((x) => x !== titulo)].slice(0, 4));
  };

  const cerrarConPosibleReversion = (nuevoEstado: boolean) => {
    if (!nuevoEstado && huboVistaPreviaRef.current && !confirmadoAdnRef.current && onVistaPreviaAdn) {
      onVistaPreviaAdn(adnAlAbrirRef.current);
      huboVistaPreviaRef.current = false;
    }
    onOpenChange(nuevoEstado);
  };

  const previsualizarAdn = (preset: AdnVisualPersonalizado) => {
    if (!onVistaPreviaAdn) return;
    huboVistaPreviaRef.current = true;
    onVistaPreviaAdn(preset);
  };

  const comandoPrefijo = parsearPrefijoVivo(busqueda);

  return (
    <Dialog.Root open={abierta} onOpenChange={cerrarConPosibleReversion}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]" />
        <Dialog.Content
          aria-describedby={undefined}
          data-testid="paleta-comandos-viva"
          className="esme-hoja-editorial top-[11%] left-1/2 z-50 w-[92vw] max-w-[600px] -translate-x-1/2 overflow-hidden rounded-2xl shadow-2xl outline-none"
          style={{
            position: "fixed",
            backgroundColor: pal.esClaro ? "rgba(255,255,255,0.96)" : "rgba(18, 15, 13, 0.94)",
            borderColor: pal.lineaFuerte,
            color: pal.tinta,
          }}
        >
          <Dialog.Title className="sr-only">Paleta de comandos de Esme</Dialog.Title>
          <Command label="Comandos de Esme" shouldFilter={!comandoPrefijo}>
            <div className="flex items-center gap-2.5 border-b px-4 py-3" style={{ borderColor: pal.linea }}>
              <CommandIcon className="size-4 shrink-0" style={{ color: pal.acento }} strokeWidth={1.8} />
              <Command.Input
                data-testid="paleta-cmdk-input"
                value={busqueda}
                onValueChange={setBusqueda}
                placeholder="Buscar en Mente Rust, ir a una vista, o escribir > swe / > mcts / > dag..."
                className="w-full bg-transparent text-[14px] outline-none placeholder:opacity-55"
                style={{ color: pal.tinta }}
              />
              {federado && (
                <span
                  data-testid="paleta-badge-rust-ms"
                  className="esme-tabular inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
                  style={{ backgroundColor: `${pal.exito}1c`, color: pal.exito }}
                >
                  <Cpu className="size-2.5" />
                  {federado.latenciaRustUs} µs
                </span>
              )}
              <kbd className="esme-tecla-fisica shrink-0 text-[9.5px]">Esc</kbd>
            </div>

            <Command.List className="max-h-[410px] overflow-y-auto p-2 text-[13px]">
              <Command.Empty className="py-6 text-center text-[13px] opacity-60">
                Sin comandos coincidentes. Prueba con <code className="font-mono">&gt; swe</code> o{" "}
                <code className="font-mono">&gt; dag</code>.
              </Command.Empty>

              {/* Comando vivo por prefijo (`> swe ...`, `> mcts ...`, `> dag ...`) */}
              {comandoPrefijo && onEjecutarComandoVivo && (
                <Command.Group heading="Acción viva inmediata">
                  <Command.Item
                    data-testid="paleta-ejecutar-prefijo"
                    value={busqueda}
                    onSelect={() => {
                      sonarDetent();
                      registrarReciente(comandoPrefijo.etiqueta);
                      onEjecutarComandoVivo({
                        tipo: comandoPrefijo.tipo,
                        argumento: comandoPrefijo.argumento,
                      });
                      confirmadoAdnRef.current = true;
                      onOpenChange(false);
                    }}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2.5 outline-none data-[selected=true]:bg-white/10"
                  >
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <Zap className="size-3.5 shrink-0" style={{ color: pal.acento }} />
                      <span className="truncate font-semibold">{comandoPrefijo.etiqueta}</span>
                      {comandoPrefijo.argumento && (
                        <span className="truncate font-mono text-[11.5px]" style={{ color: pal.tintaSuave }}>
                          “{comandoPrefijo.argumento}”
                        </span>
                      )}
                    </span>
                    <kbd className="esme-tecla-fisica shrink-0">↵</kbd>
                  </Command.Item>
                </Command.Group>
              )}

              {/* Resultados federados en vivo desde Rust BM25F+RRF */}
              {federado && federado.resultados.length > 0 && (
                <Command.Group heading="Búsqueda federada Rust (ACE · Memoria · Archivos)">
                  <div data-testid="paleta-resultados-federados">
                    {federado.resultados.slice(0, 6).map((item) => (
                      <Command.Item
                        key={`fed-${item.id}`}
                        value={`${busqueda} ${item.titulo} ${item.subtitulo}`}
                        onSelect={() => {
                          sonarDetent();
                          registrarReciente(item.titulo);
                          const acc = item.accionSugerida ?? "";
                          if (
                            item.categoria === "regla-ace" ||
                            item.categoria === "episodio" ||
                            item.categoria === "hecho" ||
                            item.categoria === "hecho-semantico"
                          ) {
                            onIrASuperficie("mente");
                          } else if (acc === "dag" || acc === "ejecutar-dag") {
                            onIrASuperficie("enjambre");
                          } else if (
                            acc === "auditar" ||
                            acc === "bench" ||
                            acc === "esfuerzo" ||
                            acc === "modelos" ||
                            acc === "a2a" ||
                            acc === "mcp" ||
                            acc === "ejecutar-auditoria" ||
                            acc === "ejecutar-apca" ||
                            acc === "ejecutar-nube" ||
                            acc === "ejecutar-esfuerzo" ||
                            acc === "ejecutar-mcp"
                          ) {
                            onIrASuperficie("mesa");
                          } else if (acc === "ejecutar-compresor") {
                            onAbrirPanelDerecho("lienzo");
                          } else {
                            onIrASuperficie("estudio");
                          }
                          onOpenChange(false);
                        }}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 outline-none data-[selected=true]:bg-white/10"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className="rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase"
                              style={{ backgroundColor: pal.acentoSuave, color: pal.acento }}
                            >
                              {etiquetaCategoria(item.categoria)}
                            </span>
                            <span className="truncate font-medium">{item.titulo}</span>
                          </div>
                          <p className="mt-0.5 truncate text-[11px]" style={{ color: pal.tintaSuave }}>
                            {item.ruta ? `${item.ruta} — ` : ""}
                            {item.subtitulo}
                          </p>
                        </div>
                        <span className="esme-tabular shrink-0 font-mono text-[10px]" style={{ color: pal.exito }}>
                          {(item.puntajeRrf * 100).toFixed(1)}
                        </span>
                      </Command.Item>
                    ))}
                  </div>
                </Command.Group>
              )}

              {/* Acciones de frontera R28-R31 */}
              {onEjecutarComandoVivo && (
                <Command.Group heading="Motores de Frontera (0 GPU local)">
                  {[
                    {
                      id: "cmdk-vivo-dag",
                      tipo: "dag" as const,
                      label: "Ejecutar DAG Paralelo Rust (Oleadas + Ruta Crítica)",
                      atajo: "⌥0",
                    },
                    {
                      id: "cmdk-vivo-swe",
                      tipo: "swe" as const,
                      label: "Lanzar Agente SWE Multiarchivo (copia efímera)",
                      atajo: "> swe",
                    },
                    {
                      id: "cmdk-vivo-mcts",
                      tipo: "mcts" as const,
                      label: "Lanzar Evolución AlphaEvolve MCTS (Pareto)",
                      atajo: "> mcts",
                    },
                    {
                      id: "cmdk-vivo-esfuerzo",
                      tipo: "esfuerzo" as const,
                      label: "Dial «Esfuerzo Total» Pareto Rust #12, models.dev/BYOK y A2A/MCP",
                      atajo: "> esfuerzo",
                    },
                    {
                      id: "cmdk-vivo-auditar",
                      tipo: "auditar" as const,
                      label: "Auto-auditar código Rust (0 ciclos AST) y Benchmark 18/18",
                      atajo: "⌥M",
                    },
                  ].map((accion) => (
                    <Command.Item
                      key={accion.id}
                      data-testid={accion.id}
                      onSelect={() => {
                        sonarDetent();
                        registrarReciente(accion.label);
                        onEjecutarComandoVivo({ tipo: accion.tipo, argumento: "" });
                        onOpenChange(false);
                      }}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 outline-none data-[selected=true]:bg-white/10"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Sparkles className="size-3.5 shrink-0" style={{ color: pal.acento }} />
                        <span>{accion.label}</span>
                      </span>
                      <kbd className="esme-tecla-fisica">{accion.atajo}</kbd>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              <Command.Group heading="Superficies vivas">
                {[
                  { label: "Mesa Viva · Post-Chat System-One (Alt+M)", atajo: "⌥M", accion: () => onIrASuperficie("mesa") },
                  { label: "Estudio y Chat (Alt+1)", atajo: "⌥1", accion: () => onIrASuperficie("estudio") },
                  { label: "Documentos, Equipo y Actualizaciones (Alt+9)", atajo: "⌥9", accion: () => onIrASuperficie("documentos") },
                  { label: "Navegador IA · 4 Peldaños (Alt+2)", atajo: "⌥2", accion: () => onIrASuperficie("navegador") },
                  { label: "Mente Viva · Grafo Bi-Temporal (Alt+3)", atajo: "⌥3", accion: () => onIrASuperficie("mente") },
                  { label: "La Forja · Capacidades WIT (Alt+4)", atajo: "⌥4", accion: () => onIrASuperficie("forja") },
                  { label: "Tienda Verificada (Alt+5)", atajo: "⌥5", accion: () => onIrASuperficie("tienda") },
                  { label: "Automatizaciones y Te necesita (Alt+6)", atajo: "⌥6", accion: () => onIrASuperficie("rutinas") },
                  { label: "Cabina de Aviónica y Faro 133 (Alt+7)", atajo: "⌥7", accion: () => onIrASuperficie("avionica") },
                  { label: "Abrir MHS+ Hardware · Envelope 4D (Alt+8)", atajo: "⌥8", accion: () => onIrASuperficie("mhs") },
                  { label: "Abrir Enjambre Nativo · Flota Multi-Casa (Alt+0)", atajo: "⌥0", accion: () => onIrASuperficie("enjambre") },
                ].map((cmd) => (
                  <Command.Item
                    key={cmd.label}
                    onSelect={() => {
                      sonarDetent();
                      registrarReciente(cmd.label);
                      cmd.accion();
                      onOpenChange(false);
                    }}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 outline-none data-[selected=true]:bg-white/10"
                  >
                    <span>{cmd.label}</span>
                    <kbd className="esme-tecla-fisica">{cmd.atajo}</kbd>
                  </Command.Item>
                ))}
              </Command.Group>

              <Command.Group heading="Acciones rápidas">
                <Command.Item
                  data-testid="cmdk-alternar-modo"
                  onSelect={() => {
                    onCambiarModoInterfaz(modoInterfaz === "simple" ? "cabina" : "simple");
                    onOpenChange(false);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 outline-none data-[selected=true]:bg-white/10"
                >
                  <Layers className="size-3.5" strokeWidth={1.7} />
                  <span>
                    {modoInterfaz === "simple"
                      ? "Cambiar a Cabina Completa (9 vistas · Ctrl+Shift+E)"
                      : "Cambiar a Modo Simple de Empresa (4 vistas · Ctrl+Shift+E)"}
                  </span>
                </Command.Item>
                <Command.Item
                  data-testid="cmdk-lanzar-enjambre"
                  onSelect={() => {
                    onIrASuperficie("enjambre");
                    onOpenChange(false);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 outline-none data-[selected=true]:bg-white/10"
                >
                  <GitBranch className="size-3.5" strokeWidth={1.7} />
                  <span>Lanzar misión en Enjambre Nativo</span>
                </Command.Item>
                <Command.Item
                  data-testid="cmdk-abrir-laboratorio"
                  onSelect={() => {
                    onAbrirPanelDerecho("laboratorio");
                    onOpenChange(false);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 outline-none data-[selected=true]:bg-white/10"
                >
                  <Terminal className="size-3.5" strokeWidth={1.7} />
                  <span>Abrir Laboratorio Políglota (Python 3 · JS WASM · SQL)</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    onAbrirPanelDerecho("arena");
                    onOpenChange(false);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 outline-none data-[selected=true]:bg-white/10"
                >
                  <Swords className="size-3.5" strokeWidth={1.7} />
                  <span>Abrir Arena Multi-Casa en Split-Pane</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    onAbrirPanelDerecho("lienzo");
                    onOpenChange(false);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 outline-none data-[selected=true]:bg-white/10"
                >
                  <Code2 className="size-3.5" strokeWidth={1.7} />
                  <span>Abrir Lienzo Vivo y Estudio Multi-Archivo</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    onEjecutarSuenio();
                    onOpenChange(false);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 outline-none data-[selected=true]:bg-white/10"
                >
                  <Moon className="size-3.5" strokeWidth={1.7} />
                  <span>Ejecutar Auto-Dream (4 fases)</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    onIrASuperficie("avionica");
                    onOpenChange(false);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 outline-none data-[selected=true]:bg-white/10"
                >
                  <Flame className="size-3.5" strokeWidth={1.7} />
                  <span>Lanzar VOPR Caos en Cabina de Aviónica</span>
                </Command.Item>
                <Command.Item
                  data-testid="cmdk-estop-hardware"
                  onSelect={() => {
                    onActivarEstop();
                    onOpenChange(false);
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 outline-none data-[selected=true]:bg-white/10"
                >
                  <AlertOctagon className="size-3.5" strokeWidth={1.8} style={{ color: pal.alerta }} />
                  <span>Activar E-STOP hardware (Direct Law inmediata)</span>
                </Command.Item>
              </Command.Group>

              <Command.Group heading="ADN Visual y Mundos (vista previa al pasar, Esc revierte)">
                <Command.Item
                  onSelect={() => {
                    confirmadoAdnRef.current = true;
                    onOpenChange(false);
                    onAbrirEstudioAdn();
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 outline-none data-[selected=true]:bg-white/10"
                >
                  <span>Abrir Estudio de ADN Visual (generar piel por prompt)</span>
                </Command.Item>
                {PRESETS_ADN_ESME.map((preset) => (
                  <Command.Item
                    key={preset.id}
                    data-testid={`cmdk-preset-${preset.id}`}
                    onMouseEnter={() => previsualizarAdn(preset)}
                    onSelect={() => {
                      sonarDetent();
                      confirmadoAdnRef.current = true;
                      onAplicarAdn(preset);
                      onOpenChange(false);
                    }}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 outline-none data-[selected=true]:bg-white/10"
                  >
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="size-3 rounded-full border"
                        style={{ backgroundColor: preset.acento, borderColor: pal.lineaFuerte }}
                      />
                      <span>Cambiar ADN a {preset.nombre}</span>
                    </span>
                    <span className="font-mono text-[10.5px]" style={{ color: pal.tintaSuave }}>
                      {preset.mundoBase}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            </Command.List>

            {/* Pie hairline con pistas rápidas y recientes */}
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-[10.5px]"
              style={{ borderColor: pal.linea, color: pal.tintaSuave }}
            >
              <span className="truncate">
                {recientes.length > 0
                  ? `Reciente: ${recientes[0]}`
                  : "Prefijos: > voz · > artefactos · > skins · > modelos · > suscripciones · > actualizar · > al-dia · > migrar · > centinela · > esfuerzo · > mcp · > bench"}
              </span>
              <span className="inline-flex items-center gap-2 font-mono">
                <span>↑↓ navegar</span>
                <span>↵ ejecutar</span>
                <span>Esc revertir</span>
              </span>
            </div>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default PaletaComandosViva;
