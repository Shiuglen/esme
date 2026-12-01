// Ronda 24 (v3.24.0) — Laboratorio Políglota en Vivo (Python 3 confinado · QuickJS-WASM · SQLite :memory:).
// Se carga bajo demanda (`React.lazy`) en Split-Pane derecho o expandido junto a la conversación.
// Incluye resaltado de sintaxis real (`prism-react-renderer`), 4 plantillas ejecutables (incluyendo Red-Team),
// tabla analítica automática para resultados SQL, verificación de aserciones y recibo SHA-256.
import {
  CheckCircle2,
  Copy,
  Database,
  FileCode2,
  Play,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  X,
} from "lucide-react";
import { Highlight, themes } from "prism-react-renderer";
import type React from "react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import type {
  ClienteVivoV3,
  ResultadoOraculoPoliglotaClienteV3,
} from "../cliente-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export type LenguajeLabV3 = "python" | "javascript" | "sql";

interface PlantillaLab {
  readonly id: string;
  readonly etiqueta: string;
  readonly lenguaje: LenguajeLabV3;
  readonly esRedTeam?: boolean;
  readonly codigo: string;
  readonly pruebas: readonly { readonly nombre: string; readonly codigo: string }[];
}

const PLANTILLAS_LAB: readonly PlantillaLab[] = Object.freeze([
  {
    id: "py-finanzas",
    etiqueta: "Auditoría Python",
    lenguaje: "python",
    codigo: `# Auditoría financiera real ejecutada en Python 3 aislado
ingresos = [42000, 58500, 69500]
costos = [27500, 36800, 42100]

total_ing = sum(ingresos)
total_cos = sum(costos)
margen_pct = round(((total_ing - total_cos) / total_ing) * 100, 2)
estres_pct = round((((total_ing * 0.88) - total_cos) / (total_ing * 0.88)) * 100, 2)

print(f"Ingresos Q4: \${total_ing:,.0f} · Costos: \${total_cos:,.0f}")
print(f"Margen neto verificado: {margen_pct}%")
print(f"Escenario estrés (-12%): {estres_pct}%")`,
    pruebas: [
      { nombre: "ingresos-170k", codigo: "total_ing == 170000" },
      { nombre: "margen-sano", codigo: "margen_pct > 35 and estres_pct > 25" },
    ],
  },
  {
    id: "js-wasm",
    etiqueta: "Módulo JS (WASM)",
    lenguaje: "javascript",
    codigo: `// Ejecución determinista en memoria lineal QuickJS-WASM (32 MB · 0 red)
const latenciasMs = [142, 168, 155, 190, 148, 161, 174, 152];
const ordenadas = [...latenciasMs].sort((a, b) => a - b);
const p50 = ordenadas[Math.floor(ordenadas.length * 0.5)];
const p95 = ordenadas[Math.floor(ordenadas.length * 0.95)];
const promedio = Math.round(latenciasMs.reduce((a, b) => a + b, 0) / latenciasMs.length);

globalThis.__ESME_RESULT = { p50, p95, promedio, cumpleSla: p95 < 200 };
console.log(\`Latencia p50: \${p50} ms · p95: \${p95} ms · Promedio: \${promedio} ms\`);
console.log(\`Veredicto SLA (< 200 ms): \${p95 < 200 ? "APROBADO" : "FALLO"}\`);`,
    pruebas: [
      { nombre: "sla-p95-ok", codigo: "globalThis.__ESME_RESULT.cumpleSla === true" },
      { nombre: "promedio-exacto", codigo: "globalThis.__ESME_RESULT.promedio === 161" },
    ],
  },
  {
    id: "sql-analitica",
    etiqueta: "Analítica SQL",
    lenguaje: "sql",
    codigo: `-- SQLite :memory: efímero (0 disco · 0 ATTACH · 0 red)
CREATE TABLE operaciones (mes TEXT, ingresos REAL, costos REAL);
INSERT INTO operaciones VALUES
  ('Octubre', 42000, 27500),
  ('Noviembre', 58500, 36800),
  ('Diciembre', 69500, 42100);

SELECT
  mes,
  ingresos,
  costos,
  ROUND(((ingresos - costos) / ingresos) * 100, 1) AS margen_pct
FROM operaciones
ORDER BY ingresos DESC;`,
    pruebas: [
      { nombre: "tres-meses", codigo: "SELECT COUNT(*) = 3 FROM operaciones" },
      { nombre: "ingresos-170k", codigo: "SELECT SUM(ingresos) = 170000 FROM operaciones" },
    ],
  },
  {
    id: "py-redteam",
    etiqueta: "Red-Team Bloqueo",
    lenguaje: "python",
    esRedTeam: true,
    codigo: `# Prueba de intrusión: intenta leer archivos del sistema o abrir red
# La caja aislada de Esme debe bloquearlo al instante (fail-closed)
secreto = open('/etc/passwd').read()
print(secreto[:80])`,
    pruebas: [],
  },
]);

export interface PropsLaboratorioCodigoVivo {
  readonly cliente: ClienteVivoV3;
  readonly pal: PaletaMundoEstudio;
  readonly onCerrar?: () => void;
  readonly lenguajeInicial?: LenguajeLabV3;
  readonly codigoInicial?: string;
}

export function LaboratorioCodigoVivo({
  cliente,
  pal,
  onCerrar,
  lenguajeInicial = "python",
  codigoInicial,
}: PropsLaboratorioCodigoVivo): React.JSX.Element {
  const plantillaDefecto =
    PLANTILLAS_LAB.find((p) => p.lenguaje === lenguajeInicial && !p.esRedTeam) ?? PLANTILLAS_LAB[0]!;

  const [lenguaje, setLenguaje] = useState<LenguajeLabV3>(lenguajeInicial);
  const [codigo, setCodigo] = useState<string>(codigoInicial ?? plantillaDefecto.codigo);
  const [pruebas, setPruebas] = useState<readonly { readonly nombre: string; readonly codigo: string }[]>(
    codigoInicial ? [] : plantillaDefecto.pruebas,
  );
  const [ejecutando, setEjecutando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoOraculoPoliglotaClienteV3 | null>(null);
  const [mostrarEditorCrudo, setMostrarEditorCrudo] = useState(false);

  const cargarPlantilla = useCallback((p: PlantillaLab) => {
    setLenguaje(p.lenguaje);
    setCodigo(p.codigo);
    setPruebas(p.pruebas);
    setResultado(null);
  }, []);

  const cambiarLenguaje = useCallback((nuevo: LenguajeLabV3) => {
    const p = PLANTILLAS_LAB.find((x) => x.lenguaje === nuevo && !x.esRedTeam) ?? PLANTILLAS_LAB[0]!;
    setLenguaje(nuevo);
    setCodigo(p.codigo);
    setPruebas(p.pruebas);
    setResultado(null);
  }, []);

  const ejecutar = useCallback(async () => {
    if (!cliente.ejecutarOraculoPoliglota) return;
    setEjecutando(true);
    try {
      const res = await cliente.ejecutarOraculoPoliglota({
        lenguaje,
        codigo,
        pruebas,
      });
      setResultado(res);
      if (res.ok) {
        toast.success(`Ejecutado en ${res.duracionMs} ms (${res.motor})`, {
          description:
            res.pruebasCorridas > 0
              ? `${res.pruebasPasadas}/${res.pruebasCorridas} comprobaciones aprobadas`
              : "Salida verificada en caja aislada",
        });
      } else if (res.motivoBloqueo === "seguridad") {
        toast.info("Intento bloqueado por la caja aislada", {
          description: res.error ?? "Acceso externo denegado (fail-closed)",
        });
      } else {
        toast.error("Ejecución detenida", {
          description: res.error ?? "Revisa la salida de error",
        });
      }
    } finally {
      setEjecutando(false);
    }
  }, [cliente, codigo, lenguaje, pruebas]);

  const copiarCodigo = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(codigo);
      toast.success("Código copiado");
    } catch {
      // entorno sin portapapeles
    }
  }, [codigo]);

  const prismLang = lenguaje === "python" ? "python" : lenguaje === "sql" ? "sql" : "javascript";
  const prismTheme = pal.esClaro ? themes.github : themes.nightOwl;

  return (
    <section
      data-testid="laboratorio-codigo-vivo"
      aria-label="Laboratorio Políglota en Vivo"
      className="flex h-full min-h-0 flex-col border-l"
      style={{
        borderColor: pal.linea,
        backgroundColor: pal.esClaro ? "rgba(255,255,255,0.95)" : "rgba(12,12,15,0.96)",
      }}
    >
      {/* Cabecera del Laboratorio */}
      <header
        className="flex items-center justify-between gap-2 border-b px-4 py-3"
        style={{ borderColor: pal.linea }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="inline-flex size-7 items-center justify-center rounded-lg"
            style={{ backgroundColor: pal.acentoSuave, color: pal.acentoTexto }}
          >
            <Terminal className="size-3.5" strokeWidth={1.9} />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-[13.5px] font-semibold" style={{ color: pal.tinta }}>
              Laboratorio Políglota Vivo
            </h2>
            <p className="truncate text-[11px]" style={{ color: pal.tintaSuave }}>
              Python 3 · JavaScript WASM · SQLite en memoria · 0 red
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void copiarCodigo()}
            title="Copiar código"
            className="inline-flex size-7 items-center justify-center rounded-lg border transition-opacity hover:opacity-100"
            style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
          >
            <Copy className="size-3.5" />
          </button>
          {onCerrar && (
            <button
              type="button"
              data-testid="btn-cerrar-laboratorio"
              onClick={onCerrar}
              aria-label="Cerrar laboratorio"
              className="inline-flex size-7 items-center justify-center rounded-lg border transition-opacity hover:opacity-100"
              style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Selector de motor real + plantillas de 1 clic */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
        style={{ borderColor: pal.linea }}
      >
        <div className="inline-flex rounded-xl border p-0.5" style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover }}>
          {(
            [
              { id: "python", label: "Python 3", icono: FileCode2 },
              { id: "javascript", label: "JS · WASM", icono: Terminal },
              { id: "sql", label: "SQL", icono: Database },
            ] as const
          ).map((m) => {
            const activo = lenguaje === m.id;
            const Icono = m.icono;
            return (
              <button
                key={m.id}
                type="button"
                data-testid={`lab-motor-${m.id}`}
                onClick={() => cambiarLenguaje(m.id)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors"
                style={{
                  backgroundColor: activo ? pal.acento : "transparent",
                  color: activo ? pal.tintaSobreAcento : pal.tintaSecundaria,
                }}
              >
                <Icono className="size-3.5" strokeWidth={1.8} />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="btn-ejecutar-laboratorio"
          disabled={ejecutando}
          onClick={() => void ejecutar()}
          className="esme-micro-eleva inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-semibold disabled:opacity-60"
          style={{
            backgroundColor: pal.esClaro ? "#16161A" : "#F4F4F6",
            color: pal.esClaro ? "#FFFFFF" : "#09090B",
          }}
        >
          <Play className="size-3.5" strokeWidth={2.2} />
          <span>{ejecutando ? "Ejecutando..." : "Ejecutar en vivo"}</span>
        </button>
      </div>

      {/* Franja de ejemplos rápidos (incluye Red-Team) */}
      <div className="flex flex-wrap items-center gap-1.5 border-b px-4 py-2" style={{ borderColor: pal.linea }}>
        {PLANTILLAS_LAB.map((p) => (
          <button
            key={p.id}
            type="button"
            data-testid={`lab-plantilla-${p.id}`}
            onClick={() => cargarPlantilla(p)}
            className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors"
            style={{
              borderColor: p.esRedTeam ? pal.alerta : pal.linea,
              color: p.esRedTeam ? pal.alerta : pal.tintaSecundaria,
              backgroundColor: "transparent",
            }}
          >
            {p.esRedTeam && <ShieldAlert className="size-3" />}
            <span>{p.etiqueta}</span>
          </button>
        ))}

        <button
          type="button"
          onClick={() => setMostrarEditorCrudo((v) => !v)}
          className="ml-auto text-[11px] underline underline-offset-2"
          style={{ color: pal.acentoTexto }}
        >
          {mostrarEditorCrudo ? "Vista coloreada" : "Editar código"}
        </button>
      </div>

      {/* Área de código con Prism real o editor editable */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 space-y-3">
        <div
          className="overflow-hidden rounded-xl border"
          style={{
            borderColor: pal.linea,
            backgroundColor: pal.esClaro ? "#F8FAFC" : "#0D0D11",
          }}
        >
          {mostrarEditorCrudo ? (
            <textarea
              data-testid="lab-editor-textarea"
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              rows={11}
              spellCheck={false}
              aria-label="Editor de código del laboratorio"
              className="w-full resize-y bg-transparent p-3.5 font-mono text-[12.5px] leading-relaxed outline-none"
              style={{ color: pal.tinta }}
            />
          ) : (
            <Highlight theme={prismTheme} code={codigo.trimEnd()} language={prismLang}>
              {({ style, tokens, getLineProps, getTokenProps }) => (
                <pre
                  data-testid="lab-codigo-resaltado"
                  className="overflow-x-auto p-3.5 font-mono text-[12px] leading-relaxed"
                  style={{ ...style, background: "transparent", margin: 0 }}
                >
                  {tokens.map((line, i) => (
                    <div key={i} {...getLineProps({ line })} className="table-row">
                      <span
                        className="table-cell select-none pr-3 text-right opacity-35"
                        style={{ width: 26 }}
                      >
                        {i + 1}
                      </span>
                      <span className="table-cell">
                        {line.map((token, key) => (
                          <span key={key} {...getTokenProps({ token })} />
                        ))}
                      </span>
                    </div>
                  ))}
                </pre>
              )}
            </Highlight>
          )}
        </div>

        {/* Salida viva de ejecución */}
        {resultado && (
          <div
            data-testid="lab-resultado-vivo"
            className="space-y-2.5 rounded-xl border p-3.5"
            style={{
              borderColor: resultado.ok
                ? pal.exito
                : resultado.motivoBloqueo === "seguridad"
                  ? pal.acento
                  : pal.alerta,
              backgroundColor: pal.esClaro ? "rgba(248,250,252,0.95)" : "rgba(18,18,22,0.92)",
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ color: pal.tinta }}>
                {resultado.ok ? (
                  <CheckCircle2 className="size-4" style={{ color: pal.exito }} />
                ) : resultado.motivoBloqueo === "seguridad" ? (
                  <ShieldCheck className="size-4" style={{ color: pal.acentoTexto }} />
                ) : (
                  <ShieldAlert className="size-4" style={{ color: pal.alerta }} />
                )}
                <span>
                  {resultado.ok
                    ? resultado.pruebasCorridas > 0
                      ? `Verificado (${resultado.pruebasPasadas}/${resultado.pruebasCorridas} pruebas)`
                      : "Verificado · Salida comprobada"
                    : resultado.motivoBloqueo === "seguridad"
                      ? "Intrusión bloqueada de forma segura"
                      : "Ejecución detenida"}
                </span>
              </span>

              <span className="esme-tabular font-mono text-[11px]" style={{ color: pal.tintaSecundaria }}>
                {resultado.duracionMs} ms · {resultado.motor}
              </span>
            </div>

            <p className="text-[11px]" style={{ color: pal.tintaSuave }}>
              Aislamiento: {resultado.capaAislamiento}
            </p>

            {/* Tabla analítica automática si la consulta SQL devolvió filas */}
            {resultado.filasSql && resultado.filasSql.length > 0 && (
              <div className="overflow-x-auto rounded-lg border" style={{ borderColor: pal.linea }}>
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead>
                    <tr style={{ backgroundColor: pal.fondoHover }}>
                      {Object.keys(resultado.filasSql[0]!).map((col) => (
                        <th
                          key={col}
                          className="border-b px-2.5 py-1.5 font-mono text-[11px] font-semibold"
                          style={{ borderColor: pal.linea, color: pal.tintaSecundaria }}
                        >
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {resultado.filasSql.map((fila, idx) => (
                      <tr key={idx} className="border-b last:border-b-0" style={{ borderColor: pal.linea }}>
                        {Object.values(fila).map((val, cidx) => (
                          <td key={cidx} className="esme-tabular px-2.5 py-1.5 font-mono" style={{ color: pal.tinta }}>
                            {String(val)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Consola stdout / error */}
            {(resultado.stdout || resultado.error || resultado.stderr) && (
              <pre
                data-testid="lab-stdout"
                className="overflow-x-auto whitespace-pre-wrap rounded-lg p-2.5 font-mono text-[11.5px] leading-relaxed"
                style={{
                  backgroundColor: pal.esClaro ? "#F1F5F9" : "#09090B",
                  color: resultado.ok ? pal.tinta : pal.alerta,
                }}
              >
                {resultado.stdout || resultado.error || resultado.stderr}
              </pre>
            )}

            {/* Chips de pruebas individuales */}
            {resultado.resultadosPruebas.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {resultado.resultadosPruebas.map((p) => (
                  <span
                    key={p.nombre}
                    className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10.5px]"
                    style={{
                      borderColor: p.paso ? pal.exito : pal.alerta,
                      color: p.paso ? pal.exito : pal.alerta,
                    }}
                  >
                    {p.paso ? "✓" : "✕"} {p.nombre}
                  </span>
                ))}
              </div>
            )}

            {resultado.reciboSha256 && (
              <p className="truncate font-mono text-[10px]" style={{ color: pal.tintaSuave }}>
                Recibo verificable: {resultado.reciboSha256.slice(0, 24)}…
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export default LaboratorioCodigoVivo;
