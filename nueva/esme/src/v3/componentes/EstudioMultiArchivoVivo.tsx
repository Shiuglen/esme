// Ronda 31 (v3.31.0) — Estudio Multi-Archivo Vivo en Split-Pane + Compresor Semántico AST en Rust.
// Permite editar múltiples archivos en pestañas, comprimir contexto AST con ahorro real de tokens y probar en sandbox.
import {
  CheckCircle2,
  Cpu,
  FileCode2,
  Minimize2,
  Play,
  Sparkles,
} from "lucide-react";
import type React from "react";
import { useState } from "react";
import { sonarDetent, sonarSelloVerificado } from "../acustica-tactil";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface ArchivoEstudioMultiV3 {
  readonly ruta: string;
  readonly lenguaje: "typescript" | "python" | "rust" | "javascript";
  readonly contenido: string;
}

export interface ResultadoCompresionAstUi {
  readonly ok: boolean;
  readonly motorCompresion?: "rust-nativo" | "ts-respaldo";
  readonly latenciaUs: number;
  readonly tokensAntes: number;
  readonly tokensDespues: number;
  readonly ahorroTokensPct: number;
  readonly simbolosTotalesPreservados: number;
  readonly contextoComprimido: string;
  readonly sha256: string;
  readonly error?: string;
}

export interface PropsEstudioMultiArchivoVivo {
  readonly pal: PaletaMundoEstudio;
  readonly archivosIniciales?: readonly ArchivoEstudioMultiV3[];
  readonly onComprimirAst?: (req: {
    readonly consulta: string;
    readonly presupuestoTokens: number;
    readonly archivos: readonly { readonly ruta: string; readonly contenido: string }[];
  }) => Promise<ResultadoCompresionAstUi>;
  readonly onEjecutarCodigo?: (codigo: string, lenguaje: "python" | "javascript") => Promise<string>;
}

const ARCHIVOS_DEFECTO: readonly ArchivoEstudioMultiV3[] = [
  {
    ruta: "finanzas/calculo.py",
    lenguaje: "python",
    contenido: `"""Módulo de métricas financieras defensivas."""

def margen_neto(ingresos: float, costos: float) -> float:
    """Calcula el margen neto evitando división por cero."""
    if ingresos <= 0:
        return 0.0
    utilidad = ingresos - costos
    return round((utilidad / ingresos) * 100.0, 2)

def promedio_seguro(valores: list[float]) -> float:
    limpios = [float(v) for v in valores if v is not None]
    if not limpios:
        return 0.0
    return round(sum(limpios) / len(limpios), 4)
`,
  },
  {
    ruta: "finanzas/reporte.py",
    lenguaje: "python",
    contenido: `from finanzas.calculo import margen_neto, promedio_seguro

def generar_resumen(periodos: list[dict]) -> dict:
    margenes = [margen_neto(p.get("ingresos", 0), p.get("costos", 0)) for p in periodos]
    return {
        "total_periodos": len(periodos),
        "margen_promedio_pct": promedio_seguro(margenes),
    }

assert generar_resumen([{"ingresos": 1000, "costos": 625}])["margen_promedio_pct"] == 37.5
print("VERIFICADO 100%")
`,
  },
  {
    ruta: "nucleo/contrato.ts",
    lenguaje: "typescript",
    contenido: `export interface ReciboVerificadoV3 {
  readonly sha256: string;
  readonly duracionMs: number;
  readonly pruebasPasadas: number;
}

export function esReciboValido(r: ReciboVerificadoV3): boolean {
  return r.sha256.length >= 16 && r.pruebasPasadas > 0;
}
`,
  },
];

export function EstudioMultiArchivoVivo({
  pal,
  archivosIniciales,
  onComprimirAst,
  onEjecutarCodigo,
}: PropsEstudioMultiArchivoVivo): React.JSX.Element {
  const [archivos, setArchivos] = useState<readonly ArchivoEstudioMultiV3[]>(
    archivosIniciales && archivosIniciales.length > 0 ? archivosIniciales : ARCHIVOS_DEFECTO,
  );
  const [indiceActivo, setIndiceActivo] = useState(0);
  const [consultaAst, setConsultaAst] = useState("margen_neto y contrato de recibo verificado");
  const [presupuestoTokens, setPresupuestoTokens] = useState(220);
  const [comprimiendo, setComprimiendo] = useState(false);
  const [compresion, setCompresion] = useState<ResultadoCompresionAstUi | null>(null);
  const [salidaEjecucion, setSalidaEjecucion] = useState<string | null>(null);
  const [ejecutando, setEjecutando] = useState(false);

  const archivoActual = archivos[indiceActivo] ?? archivos[0];
  const lineaSuave = pal.esClaro ? pal.linea : "rgba(255, 240, 228, 0.08)";

  const actualizarContenido = (nuevoTexto: string) => {
    setArchivos((prev) =>
      prev.map((a, idx) => (idx === indiceActivo ? { ...a, contenido: nuevoTexto } : a)),
    );
  };

  const ejecutarCompresionAst = async () => {
    if (!onComprimirAst || comprimiendo) return;
    sonarDetent();
    setComprimiendo(true);
    try {
      const res = await onComprimirAst({
        consulta: consultaAst.trim() || "resumen estructural",
        presupuestoTokens,
        archivos: archivos.map((a) => ({ ruta: a.ruta, contenido: a.contenido })),
      });
      setCompresion(res);
      if (res.ok) sonarSelloVerificado();
    } finally {
      setComprimiendo(false);
    }
  };

  const ejecutarArchivoActual = async () => {
    if (!onEjecutarCodigo || ejecutando || !archivoActual) return;
    sonarDetent();
    setEjecutando(true);
    try {
      const lang = archivoActual.lenguaje === "python" ? "python" : "javascript";
      const salida = await onEjecutarCodigo(archivoActual.contenido, lang);
      setSalidaEjecucion(salida);
    } finally {
      setEjecutando(false);
    }
  };

  return (
    <section
      data-testid="estudio-multiarchivo-vivo"
      aria-label="Estudio Multi-Archivo Vivo y Compresor AST Rust"
      className="esme-hoja-editorial flex flex-col overflow-hidden rounded-xl"
      style={{
        backgroundColor: pal.esClaro ? "rgba(255,255,255,0.88)" : "rgba(16, 13, 11, 0.86)",
      }}
    >
      {/* Pestañas de archivos flush */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2"
        style={{ borderColor: lineaSuave }}
      >
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Archivos del estudio">
          {archivos.map((arch, idx) => {
            const act = idx === indiceActivo;
            return (
              <button
                key={arch.ruta}
                type="button"
                role="tab"
                aria-selected={act}
                data-testid={`tab-archivo-estudio-${idx}`}
                onClick={() => {
                  sonarDetent();
                  setIndiceActivo(idx);
                }}
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11px] transition-colors"
                style={{
                  backgroundColor: act ? pal.fondoActivo : "transparent",
                  color: act ? pal.tinta : pal.tintaSuave,
                }}
              >
                <FileCode2 className="size-3" style={{ color: act ? pal.acento : pal.tintaSuave }} />
                <span>{arch.ruta}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          {onEjecutarCodigo && (archivoActual?.lenguaje === "python" || archivoActual?.lenguaje === "javascript") && (
            <button
              type="button"
              data-testid="btn-ejecutar-estudio-archivo"
              disabled={ejecutando}
              onClick={() => void ejecutarArchivoActual()}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            >
              <Play className="size-3" style={{ color: pal.exito }} />
              <span>{ejecutando ? "Corriendo..." : "Probar"}</span>
            </button>
          )}
          {onComprimirAst && (
            <button
              type="button"
              data-testid="btn-comprimir-ast-estudio"
              disabled={comprimiendo}
              onClick={() => void ejecutarCompresionAst()}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
            >
              <Minimize2 className="size-3" />
              <span>{comprimiendo ? "Podando AST..." : "Comprimir AST Rust"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Editor editable de código */}
      {archivoActual && (
        <textarea
          data-testid="editor-multiarchivo-textarea"
          aria-label={`Editar archivo ${archivoActual.ruta}`}
          value={archivoActual.contenido}
          onChange={(e) => actualizarContenido(e.target.value)}
          spellCheck={false}
          rows={10}
          className="w-full resize-y border-0 bg-transparent px-4 py-3 font-mono text-[12px] leading-relaxed outline-none"
          style={{ color: pal.tinta }}
        />
      )}

      {/* Control de presupuesto AST */}
      {onComprimirAst && (
        <div
          className="flex flex-wrap items-center gap-2 border-t px-3.5 py-2 text-[11px]"
          style={{ borderColor: lineaSuave, color: pal.tintaSuave }}
        >
          <Sparkles className="size-3 shrink-0" style={{ color: pal.acento }} />
          <input
            type="text"
            aria-label="Consulta para compresión AST"
            value={consultaAst}
            onChange={(e) => setConsultaAst(e.target.value)}
            className="min-w-[140px] flex-1 bg-transparent text-[11.5px] outline-none"
            style={{ color: pal.tinta }}
            placeholder="Foco de símbolos a preservar..."
          />
          <label className="esme-tabular inline-flex items-center gap-1.5 font-mono text-[10.5px]">
            <span>Tope:</span>
            <input
              type="number"
              min={128}
              max={64000}
              step={32}
              value={presupuestoTokens}
              onChange={(e) => setPresupuestoTokens(Math.max(128, Math.min(64000, Number(e.target.value) || 220)))}
              className="w-16 rounded border bg-transparent px-1.5 py-0.5 text-right font-mono outline-none"
              style={{ borderColor: pal.linea, color: pal.tinta }}
            />
            <span>tokens</span>
          </label>
        </div>
      )}

      {/* Resultado de Compresión Semántica AST Rust */}
      {compresion && compresion.ok && (
        <div
          data-testid="resultado-compresion-ast"
          className="space-y-2 border-t px-4 py-3"
          style={{
            borderColor: lineaSuave,
            backgroundColor: pal.esClaro ? "rgba(255,248,242,0.72)" : "rgba(240, 115, 54, 0.05)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
            <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: pal.tinta }}>
              <Cpu className="size-3.5" style={{ color: pal.exito }} />
              Esqueleto AST ({compresion.motorCompresion ?? "rust-nativo"} · {compresion.latenciaUs} µs)
            </span>
            <span className="esme-tabular font-mono font-semibold" style={{ color: pal.exito }}>
              {compresion.tokensAntes} → {compresion.tokensDespues} tokens (-{compresion.ahorroTokensPct}%) · {compresion.simbolosTotalesPreservados} símbolos
            </span>
          </div>
          <pre
            className="max-h-[150px] overflow-auto rounded-lg border p-2.5 font-mono text-[11px] leading-relaxed"
            style={{ borderColor: lineaSuave, color: pal.tintaSecundaria, backgroundColor: pal.fondoApp }}
          >
            {compresion.contextoComprimido}
          </pre>
        </div>
      )}

      {salidaEjecucion && (
        <div
          data-testid="salida-estudio-archivo"
          className="flex items-center gap-2 border-t px-4 py-2 font-mono text-[11.5px]"
          style={{ borderColor: lineaSuave, color: pal.exito }}
        >
          <CheckCircle2 className="size-3.5 shrink-0" />
          <span className="truncate">{salidaEjecucion}</span>
        </div>
      )}
    </section>
  );
}

export default EstudioMultiArchivoVivo;
