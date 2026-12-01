import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Brain, Cpu, Layers, ShieldCheck, Sparkles, X } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import { IconoCasa, type CasaIA } from "../IconosCasa";
import type { RespuestaSuperacionV3 } from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";
import { NOMBRE_CORTO_PROVEEDOR } from "./InsigniaProveedorReal";

export interface NodoConstelacionV3 {
  readonly id: string;
  readonly tipo: "proveedor" | "memoria" | "plantilla" | "oraculo" | "tienda" | "sintesis";
  readonly titulo: string;
  readonly subtitulo?: string;
  readonly detalle?: string;
  readonly casa?: CasaIA;
  readonly estado?: "activo" | "verificado" | "alerta" | "reposo";
}

export interface AristaConstelacionV3 {
  readonly id: string;
  readonly origen: string;
  readonly destino: string;
  readonly etiqueta?: string;
  readonly animada?: boolean;
}

export interface DatosConstelacionV3 {
  readonly ok?: boolean;
  readonly nodos: readonly NodoConstelacionV3[];
  readonly aristas: readonly AristaConstelacionV3[];
  readonly resumen?: string;
}

export interface PropsGrafoTopologiaViva {
  readonly pal: PaletaMundoEstudio;
  readonly modo: "superacion" | "constelacion";
  readonly superacion?: RespuestaSuperacionV3 | null;
  readonly constelacion?: DatosConstelacionV3 | null;
  readonly alturaPx?: number;
  readonly className?: string;
}

interface DatosNodoVisual extends Record<string, unknown> {
  readonly titulo: string;
  readonly subtitulo: string;
  readonly detalle: string;
  readonly tipo: NodoConstelacionV3["tipo"];
  readonly casa?: CasaIA;
  readonly estado: "activo" | "verificado" | "alerta" | "reposo";
  readonly esClaro: boolean;
  readonly acento: string;
  readonly exito: string;
  readonly tinta: string;
  readonly tintaSuave: string;
  readonly fondoNodo: string;
  readonly bordeNodo: string;
}

const CONSTELACION_BASE_R23: DatosConstelacionV3 = {
  ok: true,
  resumen: "Topología viva de proveedores, memoria compartida, plantilla, comprobador aislado y catálogo verificado.",
  nodos: [
    {
      id: "prov-claude",
      tipo: "proveedor",
      casa: "anthropic",
      titulo: "Claude",
      subtitulo: "Autor principal",
      detalle: "Resuelve arquitectura y edición extensa sobre copia aislada con relevo automático.",
      estado: "activo",
    },
    {
      id: "prov-gemini",
      tipo: "proveedor",
      casa: "google",
      titulo: "Gemini",
      subtitulo: "Contraste y contexto",
      detalle: "Cruza recuerdos previos, lecturas largas y casos límite en paralelo.",
      estado: "activo",
    },
    {
      id: "prov-deepseek",
      tipo: "proveedor",
      casa: "deepseek",
      titulo: "DeepSeek",
      subtitulo: "Síntesis y ahorro",
      detalle: "Simplifica entregas y participa como verificación independiente.",
      estado: "activo",
    },
    {
      id: "mente-nucleo",
      tipo: "memoria",
      titulo: "Memoria Viva",
      subtitulo: "Recuerdos portables",
      detalle: "Aplica decisiones previas antes de empezar y guarda lecciones verificadas.",
      estado: "verificado",
    },
    {
      id: "oraculo-wasm",
      tipo: "oraculo",
      titulo: "Comprobador aislado",
      subtitulo: "Caja determinista",
      detalle: "Ejecuta pruebas e invariantes en memoria aislada sin red ni acceso al disco.",
      estado: "verificado",
    },
    {
      id: "plantilla-activa",
      tipo: "plantilla",
      titulo: "Plantilla activa",
      subtitulo: "Estructura y límites",
      detalle: "Define disposición de pantalla, comprobadores obligatorios y reglas de empresa.",
      estado: "verificado",
    },
    {
      id: "tienda-verificada",
      tipo: "tienda",
      titulo: "Catálogo verificado",
      subtitulo: "Piezas firmadas",
      detalle: "Piezas comprobadas listas para probar en copia sin permisos previos.",
      estado: "verificado",
    },
  ],
  aristas: [
    { id: "e-m-c", origen: "mente-nucleo", destino: "prov-claude", animada: true },
    { id: "e-m-g", origen: "mente-nucleo", destino: "prov-gemini", animada: true },
    { id: "e-p-c", origen: "plantilla-activa", destino: "prov-claude" },
    { id: "e-c-o", origen: "prov-claude", destino: "oraculo-wasm", animada: true },
    { id: "e-g-o", origen: "prov-gemini", destino: "oraculo-wasm", animada: true },
    { id: "e-d-o", origen: "prov-deepseek", destino: "oraculo-wasm" },
    { id: "e-t-p", origen: "tienda-verificada", destino: "plantilla-activa" },
  ],
};

function NodoEsmeVivo({ data, selected }: NodeProps<Node<DatosNodoVisual>>): React.JSX.Element {
  const borde = selected
    ? data.acento
    : data.estado === "verificado"
      ? data.exito
      : data.estado === "activo"
        ? data.acento
        : data.bordeNodo;

  const renderIcono = () => {
    if (data.casa) {
      return <IconoCasa casa={data.casa} tamano={16} />;
    }
    if (data.tipo === "memoria") return <Brain className="size-4" style={{ color: data.acento }} />;
    if (data.tipo === "oraculo") return <Cpu className="size-4" style={{ color: data.exito }} />;
    if (data.tipo === "plantilla") return <Layers className="size-4" style={{ color: data.acento }} />;
    if (data.tipo === "tienda") return <ShieldCheck className="size-4" style={{ color: data.exito }} />;
    return <Sparkles className="size-4" style={{ color: data.acento }} />;
  };

  return (
    <div
      className="min-w-[172px] max-w-[210px] rounded-xl border px-3 py-2.5 text-left transition-transform"
      style={{
        borderColor: borde,
        backgroundColor: data.fondoNodo,
        color: data.tinta,
        boxShadow: data.esClaro
          ? "inset 0 1px 0 rgba(255,255,255,0.92), 0 8px 20px rgba(17,24,39,0.08)"
          : "inset 0 1px 0 rgba(255,255,255,0.11), 0 12px 26px rgba(2,4,12,0.50)",
      }}
    >
      <Handle type="target" position={Position.Left} style={{ background: data.acento, width: 7, height: 7, border: "none" }} />
      <div className="flex items-center gap-2">
        <span className="inline-flex shrink-0" style={{ color: data.acento }}>
          {renderIcono()}
        </span>
        <div className="min-w-0">
          <div className="truncate text-[12.5px] font-semibold leading-tight">{data.titulo}</div>
          <div className="truncate text-[11px] leading-tight" style={{ color: data.tintaSuave }}>
            {data.subtitulo}
          </div>
        </div>
      </div>
      <Handle type="source" position={Position.Right} style={{ background: data.exito, width: 7, height: 7, border: "none" }} />
    </div>
  );
}

const TIPOS_NODO = { esmeNodo: NodoEsmeVivo };

function construirGrafoSuperacion(
  superacion: RespuestaSuperacionV3 | null | undefined,
  pal: PaletaMundoEstudio,
): { readonly nodos: Node<DatosNodoVisual>[]; readonly aristas: Edge[]; readonly catalogoNodos: readonly NodoConstelacionV3[] } {
  const fondoNodo = pal.esClaro ? "rgba(255, 255, 255, 0.94)" : "rgba(13, 18, 29, 0.92)";
  const baseVisual = {
    esClaro: pal.esClaro,
    acento: pal.acento,
    exito: pal.exito,
    tinta: pal.tinta,
    tintaSuave: pal.tintaSuave,
    fondoNodo,
    bordeNodo: pal.lineaFuerte,
  };

  const pistasTrabajo = (superacion?.pistas ?? []).filter((p) => p.rol !== "juez-ajeno");
  const pistaJuez = (superacion?.pistas ?? []).find((p) => p.rol === "juez-ajeno");
  const proveedoresTrabajo =
    pistasTrabajo.length > 0
      ? pistasTrabajo
      : [
          {
            proveedor: "anthropic" as const,
            rol: "autor" as const,
            inicioMs: 0,
            finMs: 5200,
            tipoTramo: "cambiar" as const,
            postura: "Elabora la propuesta principal en copia aislada.",
            hallazgoClave: "Estructura limpia y reversible.",
          },
          {
            proveedor: "google" as const,
            rol: "contraste" as const,
            inicioMs: 600,
            finMs: 8400,
            tipoTramo: "leer" as const,
            postura: "Contrasta contra recuerdos previos y bordes.",
            hallazgoClave: "Detecta 2 casos límite omitidos.",
          },
          {
            proveedor: "deepseek" as const,
            rol: "sintesis" as const,
            inicioMs: 3800,
            finMs: 11200,
            tipoTramo: "probar" as const,
            postura: "Compacta complejidad y ahorra fichas.",
            hallazgoClave: "Recorta pasos redundantes sin perder claridad.",
          },
        ];

  const catalogoNodos: NodoConstelacionV3[] = [];
  const nodos: Node<DatosNodoVisual>[] = [];
  const aristas: Edge[] = [];

  // Columna 1: Petición + Memoria
  const nodoMemoria: NodoConstelacionV3 = {
    id: "sup-memoria",
    tipo: "memoria",
    titulo: "Petición y Memoria",
    subtitulo: `${superacion?.recuerdosAplicados.length ?? 2} recuerdos consultados`,
    detalle:
      superacion?.recuerdosAplicados.join(" · ") ||
      "Consulta acuerdos previos antes de abrir la tarea en paralelo.",
    estado: "verificado",
  };
  catalogoNodos.push(nodoMemoria);
  nodos.push({
    id: nodoMemoria.id,
    type: "esmeNodo",
    position: { x: 16, y: 112 },
    data: { ...baseVisual, ...nodoMemoria, subtitulo: nodoMemoria.subtitulo ?? "", detalle: nodoMemoria.detalle ?? "", estado: "verificado" },
  });

  // Columna 2: Pistas paralelas
  proveedoresTrabajo.forEach((p, idx) => {
    const id = `sup-pista-${idx}-${p.proveedor}`;
    const item: NodoConstelacionV3 = {
      id,
      tipo: "proveedor",
      casa: p.proveedor,
      titulo: NOMBRE_CORTO_PROVEEDOR[p.proveedor],
      subtitulo: p.rol === "autor" ? "Autor" : p.rol === "contraste" ? "Contraste" : "Síntesis",
      detalle: `${p.postura} — ${p.hallazgoClave}`,
      estado: "activo",
    };
    catalogoNodos.push(item);
    nodos.push({
      id,
      type: "esmeNodo",
      position: { x: 256, y: 18 + idx * 96 },
      data: { ...baseVisual, ...item, subtitulo: item.subtitulo ?? "", detalle: item.detalle ?? "", estado: "activo" },
    });
    aristas.push({
      id: `e-mem-${id}`,
      source: nodoMemoria.id,
      target: id,
      animated: true,
      style: { stroke: pal.acento, strokeWidth: 1.6 },
    });
    aristas.push({
      id: `e-${id}-ora`,
      source: id,
      target: "sup-oraculo",
      animated: true,
      style: { stroke: pal.acentoSecundario, strokeWidth: 1.5 },
    });
  });

  // Columna 3: Comprobador aislado (Oráculo)
  const ora = superacion?.oraculoEjecucion;
  const nodoOraculo: NodoConstelacionV3 = {
    id: "sup-oraculo",
    tipo: "oraculo",
    titulo: "Comprobador aislado",
    subtitulo: ora ? `${ora.pruebasPasadas}/${ora.pruebasCorridas} comprobadas` : "Caja determinista",
    detalle: ora?.resumen ?? "Ejecuta invariantes y pruebas en memoria aislada sin red ni disco.",
    estado: "verificado",
  };
  catalogoNodos.push(nodoOraculo);
  nodos.push({
    id: nodoOraculo.id,
    type: "esmeNodo",
    position: { x: 510, y: 112 },
    data: { ...baseVisual, ...nodoOraculo, subtitulo: nodoOraculo.subtitulo ?? "", detalle: nodoOraculo.detalle ?? "", estado: "verificado" },
  });

  // Columna 4: Juez Independiente
  const casaJuez: CasaIA = superacion?.criticaJuezAjeno.proveedorJuez ?? pistaJuez?.proveedor ?? "openai";
  const notaIni = superacion ? superacion.criticaJuezAjeno.puntuacionInicial.toFixed(1).replace(".", ",") : "7,8";
  const notaFin = superacion ? superacion.criticaJuezAjeno.puntuacionSuperada.toFixed(1).replace(".", ",") : "9,6";
  const nodoJuez: NodoConstelacionV3 = {
    id: "sup-juez",
    tipo: "proveedor",
    casa: casaJuez,
    titulo: `Juez · ${NOMBRE_CORTO_PROVEEDOR[casaJuez]}`,
    subtitulo: `Salto ${notaIni} → ${notaFin}`,
    detalle:
      superacion?.criticaJuezAjeno.mejorasAplicadas.join(" · ") ||
      "Evalúa 5 ejes desde un proveedor distinto al autor principal.",
    estado: "verificado",
  };
  catalogoNodos.push(nodoJuez);
  nodos.push({
    id: nodoJuez.id,
    type: "esmeNodo",
    position: { x: 748, y: 46 },
    data: { ...baseVisual, ...nodoJuez, subtitulo: nodoJuez.subtitulo ?? "", detalle: nodoJuez.detalle ?? "", estado: "verificado" },
  });

  // Columna 4 inferior: Síntesis + Recibo
  const nodoSintesis: NodoConstelacionV3 = {
    id: "sup-sintesis",
    tipo: "sintesis",
    titulo: "Síntesis y Recibo",
    subtitulo: "Lista para aplicar o deshacer",
    detalle:
      superacion?.respuestaSuperada ??
      "Entrega consolidada tras contraste paralelo, caja aislada y revisión independiente.",
    estado: "verificado",
  };
  catalogoNodos.push(nodoSintesis);
  nodos.push({
    id: nodoSintesis.id,
    type: "esmeNodo",
    position: { x: 748, y: 174 },
    data: { ...baseVisual, ...nodoSintesis, subtitulo: nodoSintesis.subtitulo ?? "", detalle: nodoSintesis.detalle ?? "", estado: "verificado" },
  });

  aristas.push({
    id: "e-ora-juez",
    source: nodoOraculo.id,
    target: nodoJuez.id,
    animated: true,
    style: { stroke: pal.exito, strokeWidth: 1.8 },
  });
  aristas.push({
    id: "e-juez-sint",
    source: nodoJuez.id,
    target: nodoSintesis.id,
    animated: true,
    style: { stroke: pal.exito, strokeWidth: 1.8 },
  });

  return { nodos, aristas, catalogoNodos };
}

function construirGrafoConstelacion(
  datos: DatosConstelacionV3,
  pal: PaletaMundoEstudio,
): { readonly nodos: Node<DatosNodoVisual>[]; readonly aristas: Edge[]; readonly catalogoNodos: readonly NodoConstelacionV3[] } {
  const fondoNodo = pal.esClaro ? "rgba(255, 255, 255, 0.94)" : "rgba(13, 18, 29, 0.92)";
  const baseVisual = {
    esClaro: pal.esClaro,
    acento: pal.acento,
    exito: pal.exito,
    tinta: pal.tinta,
    tintaSuave: pal.tintaSuave,
    fondoNodo,
    bordeNodo: pal.lineaFuerte,
  };

  // Distribución limpia por columnas lógicas según tipo de nodo
  const columnaPorTipo: Readonly<Record<NodoConstelacionV3["tipo"], number>> = {
    memoria: 0,
    tienda: 0,
    plantilla: 1,
    proveedor: 2,
    oraculo: 3,
    sintesis: 3,
  };
  const contadorCol: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };

  const nodos: Node<DatosNodoVisual>[] = datos.nodos.map((n) => {
    const col = columnaPorTipo[n.tipo] ?? 1;
    const fila = contadorCol[col] ?? 0;
    contadorCol[col] = fila + 1;
    return {
      id: n.id,
      type: "esmeNodo",
      position: { x: 20 + col * 238, y: 24 + fila * 96 },
      data: {
        ...baseVisual,
        titulo: n.titulo,
        subtitulo: n.subtitulo ?? "",
        detalle: n.detalle ?? n.subtitulo ?? n.titulo,
        tipo: n.tipo,
        casa: n.casa,
        estado: n.estado ?? "activo",
      },
    };
  });

  const aristas: Edge[] = datos.aristas.map((a) => ({
    id: a.id,
    source: a.origen,
    target: a.destino,
    label: a.etiqueta,
    animated: Boolean(a.animada),
    style: {
      stroke: a.animada ? pal.acento : pal.lineaFuerte,
      strokeWidth: a.animada ? 1.7 : 1.3,
    },
  }));

  return { nodos, aristas, catalogoNodos: datos.nodos };
}

/**
 * Lienzo topológico interactivo a 60 fps construido sobre `@xyflow/react` (Ronda 23).
 * Visualiza en vivo:
 * - `modo="superacion"`: pistas paralelas → Comprobador aislado → Juez Independiente → Síntesis.
 * - `modo="constelacion"`: constelación real de Proveedores, Memoria, Plantilla, Comprobador y Catálogo.
 * Al hacer clic en cualquier nodo despliega su inspector limpio sin tarjetas anidadas.
 */
export function GrafoTopologiaViva({
  pal,
  modo,
  superacion,
  constelacion,
  alturaPx = 320,
  className = "",
}: PropsGrafoTopologiaViva): React.JSX.Element {
  const [nodoSeleccionadoId, setNodoSeleccionadoId] = useState<string | null>(null);

  const grafo = useMemo(() => {
    if (modo === "superacion") {
      return construirGrafoSuperacion(superacion, pal);
    }
    const fuente = constelacion && constelacion.nodos.length > 0 ? constelacion : CONSTELACION_BASE_R23;
    return construirGrafoConstelacion(fuente, pal);
  }, [constelacion, modo, pal, superacion]);

  const nodoActivo = useMemo(
    () => grafo.catalogoNodos.find((n) => n.id === nodoSeleccionadoId) ?? null,
    [grafo.catalogoNodos, nodoSeleccionadoId],
  );

  const soportaResizeObserver = typeof ResizeObserver === "function";

  return (
    <div
      data-testid="grafo-topologia-viva"
      data-modo-grafo={modo}
      className={`esme-xyflow-wrap overflow-hidden rounded-2xl border ${className}`}
      style={{
        borderColor: pal.lineaFuerte,
        backgroundColor: pal.esClaro ? "rgba(250, 247, 242, 0.85)" : "rgba(7, 9, 15, 0.78)",
        boxShadow: pal.esClaro
          ? "inset 0 1px 0 rgba(255,255,255,0.9)"
          : "inset 0 1px 0 rgba(255,255,255,0.08)",
      }}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 text-[12px]"
        style={{ borderColor: pal.linea }}
      >
        <span className="font-semibold" style={{ color: pal.tinta }}>
          {modo === "superacion" ? "Topología viva de Superación" : "Constelación del espacio"}
        </span>
        <span className="esme-tabular" style={{ color: pal.tintaSuave }}>
          {grafo.catalogoNodos.length} nodos · {grafo.aristas.length} enlaces · haz clic en un nodo para inspeccionar
        </span>
      </div>

      {soportaResizeObserver ? (
        <div style={{ height: alturaPx, width: "100%" }}>
          <ReactFlow
            nodes={grafo.nodos}
            edges={grafo.aristas}
            nodeTypes={TIPOS_NODO}
            fitView
            fitViewOptions={{ padding: 0.18 }}
            nodesDraggable={false}
            nodesConnectable={false}
            proOptions={{ hideAttribution: true }}
            onNodeClick={(_ev, nodo) => setNodoSeleccionadoId(nodo.id)}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={22}
              size={1.2}
              color={pal.esClaro ? "rgba(17,24,39,0.14)" : "rgba(148,163,184,0.18)"}
            />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-3">
          {grafo.catalogoNodos.map((n) => (
            <button
              key={n.id}
              type="button"
              data-testid={`grafo-nodo-btn-${n.id}`}
              onClick={() => setNodoSeleccionadoId(n.id)}
              className="flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-[12px]"
              style={{
                borderColor: nodoSeleccionadoId === n.id ? pal.acento : pal.linea,
                color: pal.tinta,
              }}
            >
              {n.casa ? <IconoCasa casa={n.casa} tamano={14} /> : <Sparkles className="size-3.5" style={{ color: pal.acento }} />}
              <span className="truncate font-medium">{n.titulo}</span>
            </button>
          ))}
        </div>
      )}

      {/* Barra accesible de selección rápida por teclado + inspector de nodo */}
      <div
        className="flex flex-wrap items-center gap-1.5 border-t px-4 py-2 text-[11.5px]"
        style={{ borderColor: pal.linea }}
      >
        {grafo.catalogoNodos.map((n) => {
          const sel = nodoSeleccionadoId === n.id;
          return (
            <button
              key={n.id}
              type="button"
              data-testid={`grafo-chip-${n.id}`}
              onClick={() => setNodoSeleccionadoId(sel ? null : n.id)}
              className="rounded-md px-2 py-0.5 font-medium transition-colors"
              style={{
                backgroundColor: sel ? pal.fondoActivo : "transparent",
                color: sel ? pal.acentoTexto : pal.tintaSuave,
              }}
            >
              {n.titulo}
            </button>
          );
        })}
      </div>

      {nodoActivo && (
        <div
          data-testid="grafo-inspector-nodo"
          className="flex items-start justify-between gap-3 border-t px-4 py-3 text-[12.5px]"
          style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}
        >
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 font-semibold" style={{ color: pal.tinta }}>
              {nodoActivo.casa && <IconoCasa casa={nodoActivo.casa} tamano={14} />}
              <span>{nodoActivo.titulo}</span>
              {nodoActivo.subtitulo && (
                <span className="font-normal" style={{ color: pal.tintaSuave }}>
                  · {nodoActivo.subtitulo}
                </span>
              )}
            </div>
            <p style={{ color: pal.tintaSecundaria }}>{nodoActivo.detalle ?? nodoActivo.subtitulo}</p>
          </div>
          <button
            type="button"
            aria-label="Cerrar inspector de nodo"
            onClick={() => setNodoSeleccionadoId(null)}
            style={{ color: pal.tintaSuave }}
          >
            <X className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}

export default GrafoTopologiaViva;
