// Ronda 34 (v3.34.0) — Selector de Modelo protagonista Material v4:
// Iconos oficiales (@lobehub/icons-static-svg), 0 porcentajes Wilson inventados, estado real de conexión,
// esfuerzos específicos por modelo con parámetro API real y acceso 1-clic a Suscripciones y Claves API.
import { Check, ChevronDown, Gauge, KeyRound, Search, Sparkles } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { sonarDetent } from "../acustica-tactil";
import {
  etiquetaEstadoConexion,
  formatearContextoK,
  MODELOS_CENTRO_BASE_R34,
  obtenerEsfuerzosDeModelo,
  resolverEsfuerzoValidoDeModelo,
} from "../catalogo-modelos-ui";
import type { ModeloCentroV3 } from "../cliente-vivo";
import { IconoCasa, type CasaIA } from "../IconosCasa";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface OpcionModeloV3 {
  readonly id: string;
  readonly casa: CasaIA;
  readonly etiqueta: string;
  readonly wilsonPct?: number;
}

export type NivelEsfuerzoNyx = "bajo" | "medio" | "alto" | "maximo";
export type VelocidadNyx = "rapido" | "profundo";

export interface PropsSelectorModeloNyx {
  readonly modelosCentro?: readonly ModeloCentroV3[];
  readonly modelos?: readonly OpcionModeloV3[];
  readonly modeloId: string;
  readonly esfuerzoModeloId?: string;
  readonly esfuerzo?: NivelEsfuerzoNyx;
  readonly velocidad?: VelocidadNyx;
  readonly paleta: PaletaMundoEstudio;
  readonly abrirHaciaAbajo?: boolean;
  readonly onSeleccionarModeloYEsfuerzo?: (modeloId: string, esfuerzoId: string) => void;
  readonly onCambiarModelo?: (id: string) => void;
  readonly onCambiarEsfuerzo?: (nivel: NivelEsfuerzoNyx) => void;
  readonly onCambiarVelocidad?: (vel: VelocidadNyx) => void;
  readonly onAbrirSuscripciones?: () => void;
}

type FiltroRapido = "todos" | "conectados" | "razonadores";
const FILTROS_RAPIDOS: readonly (readonly [FiltroRapido, string])[] = [
  ["todos", "Todos"],
  ["conectados", "Conectados"],
  ["razonadores", "Razonadores"],
];

function normalizarModelosCentro(
  modelosCentro?: readonly ModeloCentroV3[],
  modelosLegacy?: readonly OpcionModeloV3[],
): readonly ModeloCentroV3[] {
  if (modelosCentro && modelosCentro.length > 0) return modelosCentro;
  if (modelosLegacy && modelosLegacy.length > 0) {
    return modelosLegacy.map((m) => {
      const base = MODELOS_CENTRO_BASE_R34.find(
        (b) => b.id === m.id || (m.id === "auto" && b.id === "esme/auto") || b.id.endsWith(`/${m.id}`),
      );
      if (base) return base;
      return {
        id: m.id, casa: m.casa, nombre: m.etiqueta, proveedorNombre: m.casa,
        descripcionCorta: "Modelo nube", contextoK: 128, costoEntradaPor1M: 0, costoSalidaPor1M: 0,
        soportaRazonamiento: true, soportaHerramientas: true, soportaCodigo: true,
        esfuerzos: MODELOS_CENTRO_BASE_R34[0]!.esfuerzos, esfuerzoPorDefecto: "equilibrado",
        estadoConexion: m.casa === "esme" ? "api-conectada" : "sin-conectar",
        etiquetaAcceso: m.casa === "esme" ? "Enrutador" : "Sin conectar",
      };
    });
  }
  return MODELOS_CENTRO_BASE_R34;
}

function mapearEsfuerzoIdANyx(id: string): NivelEsfuerzoNyx {
  if (id === "off" || id === "minimal" || id === "low" || id === "rapido" || id === "fast") return "bajo";
  if (id === "medium" || id === "equilibrado" || id === "directo") return "medio";
  if (id === "max" || id === "xhigh" || id === "sin_limite" || id === "heavy") return "maximo";
  return "alto";
}

export function SelectorModeloNyx({
  modelosCentro,
  modelos,
  modeloId,
  esfuerzoModeloId,
  paleta,
  abrirHaciaAbajo = false,
  onSeleccionarModeloYEsfuerzo,
  onCambiarModelo,
  onCambiarEsfuerzo,
  onAbrirSuscripciones,
}: PropsSelectorModeloNyx): React.JSX.Element {
  const [abierto, setAbierto] = useState(false);
  const [filtroRapido, setFiltroRapido] = useState<FiltroRapido>("todos");
  const [casaFiltro, setCasaFiltro] = useState<"todas" | CasaIA>("todas");
  const [busqueda, setBusqueda] = useState("");
  const contenedorRef = useRef<HTMLDivElement | null>(null);

  const listaModelos = useMemo(() => normalizarModelosCentro(modelosCentro, modelos), [modelosCentro, modelos]);

  const modeloActivo = useMemo(() => {
    const exacto = listaModelos.find((m) => m.id === modeloId);
    if (exacto) return exacto;
    if (modeloId === "auto") {
      const auto = listaModelos.find((m) => m.id === "esme/auto");
      if (auto) return auto;
    }
    return listaModelos.find((m) => m.id.endsWith(`/${modeloId}`)) ?? listaModelos[0]!;
  }, [listaModelos, modeloId]);

  const esfuerzosModelo = useMemo(() => obtenerEsfuerzosDeModelo(modeloActivo), [modeloActivo]);
  const esfuerzoActivo = useMemo(
    () => resolverEsfuerzoValidoDeModelo(modeloActivo, esfuerzoModeloId),
    [modeloActivo, esfuerzoModeloId],
  );

  const casasDisponibles = useMemo(() => {
    const vistas = new Set<CasaIA>();
    const orden: CasaIA[] = [];
    for (const m of listaModelos) {
      if (!vistas.has(m.casa)) {
        vistas.add(m.casa);
        orden.push(m.casa);
      }
    }
    return orden;
  }, [listaModelos]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return listaModelos.filter((m) => {
      if (casaFiltro !== "todas" && m.casa !== casaFiltro) return false;
      if (filtroRapido === "conectados" && m.estadoConexion === "sin-conectar") return false;
      if (filtroRapido === "razonadores" && !m.soportaRazonamiento) return false;
      if (q && !m.nombre.toLowerCase().includes(q) && !m.id.toLowerCase().includes(q) && !m.proveedorNombre.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [listaModelos, casaFiltro, filtroRapido, busqueda]);

  useEffect(() => {
    if (!abierto) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAbierto(false);
    };
    const onDown = (e: MouseEvent) => {
      if (contenedorRef.current && !contenedorRef.current.contains(e.target as Node)) setAbierto(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [abierto]);

  const elegirModelo = (m: ModeloCentroV3) => {
    sonarDetent();
    const esfDef = resolverEsfuerzoValidoDeModelo(m);
    if (onSeleccionarModeloYEsfuerzo) {
      onSeleccionarModeloYEsfuerzo(m.id, esfDef.id);
    } else {
      onCambiarModelo?.(m.id);
    }
    onCambiarEsfuerzo?.(mapearEsfuerzoIdANyx(esfDef.id));
  };

  const elegirEsfuerzo = (esfId: string) => {
    sonarDetent();
    onSeleccionarModeloYEsfuerzo?.(modeloActivo.id, esfId);
    onCambiarEsfuerzo?.(mapearEsfuerzoIdANyx(esfId));
  };

  const estaConectado = modeloActivo.estadoConexion !== "sin-conectar";

  return (
    <div ref={contenedorRef} className="relative">
      <button
        type="button"
        data-testid="selector-modelo"
        onClick={() => {
          sonarDetent();
          setAbierto((v) => !v);
        }}
        aria-expanded={abierto}
        aria-haspopup="menu"
        className="esme-control-tactil inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-[12px] font-medium transition-colors"
        style={{
          borderColor: abierto ? paleta.acento : paleta.linea,
          backgroundColor: abierto ? paleta.acentoSuave : paleta.fondoHover,
          color: paleta.tinta,
        }}
      >
        <IconoCasa casa={modeloActivo.casa} tamano={14} />
        <span className="max-w-[140px] truncate">{modeloActivo.nombre}</span>
        <span
          data-testid="selector-modelo-esfuerzo-pill"
          className="hidden rounded-md px-1.5 py-0.5 text-[10px] sm:inline"
          style={{ backgroundColor: paleta.acentoSuave, color: paleta.acentoTexto }}
        >
          {esfuerzoActivo.etiqueta}
        </span>
        <span
          aria-label={etiquetaEstadoConexion(modeloActivo.estadoConexion)}
          className="size-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: estaConectado ? paleta.exito : paleta.tintaSuave }}
        />
        <ChevronDown className={`h-3 w-3 opacity-70 transition-transform ${abierto ? "rotate-180" : ""}`} />
      </button>

      {abierto ? (
        <div
          role="menu"
          data-testid="menu-modelos"
          className={`esme-hoja-editorial absolute left-0 z-40 w-[356px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border p-3 text-left ${
            abrirHaciaAbajo ? "top-full mt-2" : "bottom-full mb-2"
          }`}
          style={{
            position: "absolute",
            backgroundColor: paleta.fondoMenu,
            borderColor: paleta.lineaFuerte,
            boxShadow: paleta.sombraPanel,
            color: paleta.tinta,
          }}
        >
          <div className="flex items-center gap-2 rounded-xl border px-2.5 py-1.5" style={{ borderColor: paleta.linea, backgroundColor: paleta.fondoHover }}>
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: paleta.tintaSuave }} />
            <input
              type="text"
              data-testid="buscar-modelos-input"
              aria-label="Buscar modelo o proveedor"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar modelo o proveedor…"
              className="w-full bg-transparent text-[12px] outline-none"
              style={{ color: paleta.tinta }}
            />
          </div>

          <div className="mt-2 flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1" role="group" aria-label="Filtro rápido de modelos">
              {FILTROS_RAPIDOS.map(([id, label]) => {
                const act = filtroRapido === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`filtro-modelos-${id}`}
                    onClick={() => setFiltroRapido(id)}
                    className="rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors"
                    style={{
                      backgroundColor: act ? paleta.acentoSuave : "transparent",
                      color: act ? paleta.acentoTexto : paleta.tintaSuave,
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <span className="esme-tabular font-mono text-[10.5px]" style={{ color: paleta.tintaSuave }}>
              {filtrados.length}/{listaModelos.length}
            </span>
          </div>

          <div className="mt-2 flex items-center gap-1 overflow-x-auto pb-1">
            <button
              type="button"
              title="Todas las casas"
              onClick={() => setCasaFiltro("todas")}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px]"
              style={{
                borderColor: casaFiltro === "todas" ? paleta.acento : paleta.linea,
                backgroundColor: casaFiltro === "todas" ? paleta.acentoSuave : "transparent",
                color: casaFiltro === "todas" ? paleta.tinta : paleta.tintaSuave,
              }}
            >
              <Sparkles className="h-3 w-3" />
              <span>Todas</span>
            </button>
            {casasDisponibles.map((casa) => {
              const sel = casaFiltro === casa;
              return (
                <button
                  key={casa}
                  type="button"
                  data-testid={`filtro-casa-${casa}`}
                  title={casa}
                  onClick={() => setCasaFiltro(casa)}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                  style={{
                    borderColor: sel ? paleta.acento : paleta.linea,
                    backgroundColor: sel ? paleta.acentoSuave : "transparent",
                    color: sel ? paleta.tinta : paleta.tintaSuave,
                  }}
                >
                  <IconoCasa casa={casa} tamano={13} />
                </button>
              );
            })}
          </div>

          <div className="mt-1.5 max-h-48 divide-y overflow-y-auto border-t" style={{ borderColor: paleta.linea }}>
            {filtrados.length > 0 ? (
              filtrados.map((m) => {
                const sel = m.id === modeloActivo.id;
                const connOk = m.estadoConexion !== "sin-conectar";
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="menuitem"
                    data-testid={`opcion-modelo-${m.id}`}
                    onClick={() => elegirModelo(m)}
                    className="flex w-full items-center justify-between gap-2 px-2 py-2 text-left text-[12px] transition-colors"
                    style={{ backgroundColor: sel ? paleta.fondoActivo : "transparent", color: paleta.tinta }}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <IconoCasa casa={m.casa} tamano={14} />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{m.nombre}</span>
                        <span className="block truncate text-[10.5px]" style={{ color: paleta.tintaSuave }}>
                          {m.proveedorNombre}
                        </span>
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10.5px]">
                      <span className="esme-tabular" style={{ color: paleta.tintaSuave }}>{formatearContextoK(m.contextoK)}</span>
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: connOk ? `${paleta.exito}1c` : paleta.fondoHover,
                          color: connOk ? paleta.exito : paleta.tintaSuave,
                        }}
                      >
                        {m.etiquetaAcceso || etiquetaEstadoConexion(m.estadoConexion)}
                      </span>
                      {sel ? <Check className="h-3.5 w-3.5" style={{ color: paleta.acento }} /> : null}
                    </span>
                  </button>
                );
              })
            ) : (
              <p className="py-4 text-center text-[12px]" style={{ color: paleta.tintaSuave }}>Sin modelos con ese filtro.</p>
            )}
          </div>

          <div data-testid="selector-esfuerzo-modelo" className="mt-2.5 space-y-2 border-t pt-2.5" style={{ borderColor: paleta.linea }}>
            <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: paleta.tintaSuave }}>
              <span className="inline-flex items-center gap-1 font-medium" style={{ color: paleta.tinta }}>
                <Gauge className="h-3 w-3" style={{ color: paleta.acento }} />
                <span>Esfuerzo · {modeloActivo.nombre}</span>
              </span>
              <span className="truncate font-mono text-[10px]">
                {esfuerzoActivo.parametroApi}={esfuerzoActivo.valorApi}
              </span>
            </div>

            <div className="flex flex-wrap gap-1">
              {esfuerzosModelo.map((e) => {
                const act = esfuerzoActivo.id === e.id;
                return (
                  <button
                    key={e.id}
                    type="button"
                    data-testid={`opcion-esfuerzo-${e.id}`}
                    aria-pressed={act}
                    onClick={() => elegirEsfuerzo(e.id)}
                    className="esme-control-tactil flex-1 rounded-lg border px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors"
                    style={{
                      borderColor: act ? paleta.acento : paleta.linea,
                      backgroundColor: act ? paleta.acentoSuave : "transparent",
                      color: act ? paleta.tinta : paleta.tintaSuave,
                    }}
                  >
                    {e.etiqueta}
                  </button>
                );
              })}
            </div>

            <p className="text-[11px] leading-snug" style={{ color: paleta.tintaSecundaria }}>
              {esfuerzoActivo.descripcion}
            </p>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 border-t pt-2" style={{ borderColor: paleta.linea }}>
            <button
              type="button"
              data-testid="btn-abrir-suscripciones"
              onClick={() => {
                sonarDetent();
                setAbierto(false);
                onAbrirSuscripciones?.();
              }}
              className="inline-flex items-center gap-1.5 text-[11.5px] font-medium transition-opacity hover:opacity-85"
              style={{ color: paleta.acentoTexto }}
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Suscripciones y claves API…</span>
            </button>
            <button type="button" onClick={() => setAbierto(false)} className="text-[11.5px] font-medium" style={{ color: paleta.tintaSuave }}>
              Listo
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
