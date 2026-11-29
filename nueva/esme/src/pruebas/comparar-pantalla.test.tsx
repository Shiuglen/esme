// La pantalla de comparar, con los mismos eventos que manda el harness y los cambios reales de cada copia.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const parche = (ruta: string, pone: string[]) => `diff --git a/${ruta} b/${ruta}\nindex 111..222 100644\n--- a/${ruta}\n+++ b/${ruta}\n@@ -1,2 +1,${1 + pone.length} @@\n contexto\n-viejo\n${pone.map((l) => `+${l}`).join("\n")}\n`;
const PARCHES: Record<string, string> = { c1: parche("informe.js", ["nuevo"]) + parche("src/resumen.js", ["corto"]), d1: parche("informe.js", ["nuevo"]) + parche("src/resumen.js", ["mas", "largo", "todavia"]) };
const llamar = vi.fn(async (metodo: string, p: { sesion: string }) => (metodo === "copia.diferencia" ? { archivos: [], parche: PARCHES[p.sesion] ?? "", truncado: false } : {}));
vi.mock("@/nucleo/estado", async (orig) => ({ ...(await orig<object>()), cliente: () => ({ llamar }) }));
vi.mock("@/nucleo/acciones", async (orig) => ({ ...(await orig<object>()), decirATodas: vi.fn(async () => 2), quedarmeConEsta: vi.fn(async () => undefined), cancelar: vi.fn(async () => ({})) }));
import * as acciones from "@/nucleo/acciones";
import { cambiar, estado, ingerir, type Grupo } from "@/nucleo/estado";
import { AVarias } from "@/pantallas/AVarias";

const evento = (sesion: string, seq: number, e: Record<string, unknown>) => ingerir({ sesion, seq, evento: { en: 1_700_000_000_000 + seq * 1000, sesion, ...e } as never });
const comprobado = { veredicto: "comprobado", resumen: "Pasó.", origenPlan: "auto", en: 1, avisos: [], ignoradas: [], comprobaciones: [] };
const grupo: Grupo = { id: "g1", tarea: "Quiero el informe por mes", carpeta: "/home/yo/gastos", sesiones: ["c1", "d1"], creado: 1 };
function dos(terminadas: boolean) {
  for (const [id, modelo] of [["c1", "claude-code/haiku"], ["d1", "opencode-cli/opencode/deepseek-v4.1-flash-free"]] as const) {
    let n = 0; const ev = (e: Record<string, unknown>) => evento(id, ++n, e);
    ev({ tipo: "tarea.estado", estado: "en-marcha", modelo });
    ev({ tipo: "turno.inicio", tarea: grupo.tarea, modelo });
    if (id === "c1") ev({ tipo: "plan.ventana", proveedor: "claude", ventana: "five_hour", estado: "permitido", usado: 0.31 });
    if (id === "c1") ev({ tipo: "plan.ventana", proveedor: "claude", ventana: "five_hour", estado: "permitido" }); // un aviso sin porcentaje no borra el que ya se sabía
    ev({ tipo: "herramienta.llamada", idLlamada: "x", herramienta: "editar", parametros: { path: "src/resumen.js" } });
    if (!terminadas) continue;
    ev({ tipo: "herramienta.resultado", idLlamada: "x", ok: true, salida: "" });
    ev({ tipo: "modelo.texto", texto: id === "c1" ? "Lo hice corto." : "Lo hice largo." });
    ev({ tipo: "tarea.estado", estado: "terminada" });
    ev({ tipo: "verificacion.recibo", recibo: comprobado });
  }
}
beforeEach(() => { cambiar((e) => { e.sesiones.clear(); e.planes = {}; e.trabajo = null; e.pantalla = "pedir"; }); vi.clearAllMocks(); });

describe("comparar varias IAs", () => {
  it("cuando terminan: dice quién pasó, dónde coinciden y difieren, sugiere con su regla y enseña los cambios lado a lado", async () => {
    dos(true);
    render(<AVarias grupo={grupo} />);
    await waitFor(() => expect(screen.getByTestId("sugerencia")).toBeInTheDocument());
    expect(screen.getByTestId("coinciden")).toHaveTextContent("Las dos pasaron la comprobación. Coinciden en informe.js y difieren en src/resumen.js.");
    expect(screen.getByTestId("sugerencia")).toHaveTextContent("Esme sugiere: Claude Haiku pasó la comprobación con el cambio más corto (4 líneas frente a 6). Es una regla, no un juicio sobre la calidad");
    const filas = screen.getAllByTestId("columna");
    expect(filas[0]).toHaveTextContent("Claude Haiku"); expect(filas[0]).toHaveTextContent("con tu plan"); expect(filas[0]).toHaveTextContent("2 archivos, +2 −2");
    expect(filas[0]).toHaveAttribute("data-sugerida", "true");
    expect(filas[1]).toHaveTextContent("DeepSeek V4.1 Flash"); expect(filas[1]).toHaveTextContent("gratis");
    expect(screen.getByTestId("plan")).toHaveTextContent("Tu plan de Claude: 31 % de la ventana de 5 horas gastado.");
    // El archivo donde difieren va primero y abierto, con el cambio de cada una.
    const pestanas = screen.getAllByTestId("pestana-archivo");
    expect(pestanas.map((p) => p.textContent)).toEqual(["src/resumen.jsdistinto", "informe.jsigual"]);
    expect(screen.getAllByTestId("cambio-de-ia").map((c) => c.textContent)).toEqual([expect.stringContaining("corto"), expect.stringContaining("todavia")]);
    expect(screen.getByTestId("lo-que-dijeron")).toHaveTextContent("Lo hice corto.");
    fireEvent.click(screen.getAllByTestId("quedarme-esta")[0]!);
    expect(acciones.quedarmeConEsta).toHaveBeenCalledWith(grupo, "c1");
    fireEvent.click(screen.getAllByTestId("abrir-ia")[1]!);
    expect(estado()).toMatchObject({ pantalla: "trabajo", trabajo: "d1" });
  });
  it("mientras trabajan: el estado de cada una en vivo, sin sugerir todavía, y se les puede decir algo a todas", async () => {
    dos(false);
    render(<AVarias grupo={grupo} />);
    expect(screen.getByTestId("coinciden")).toHaveTextContent("Las 2 están trabajando.");
    expect(screen.queryByTestId("sugerencia")).toBeNull();
    expect(screen.getAllByTestId("estado-ia").map((e) => e.textContent)).toEqual(["Cambiando src/resumen.js", "Cambiando src/resumen.js"]);
    const caja = screen.getByTestId("decir-texto");
    expect(caja).toHaveAttribute("placeholder", "Diles algo a todas mientras trabajan…");
    fireEvent.change(caja, { target: { value: "sin tocar las pruebas" } });
    fireEvent.keyDown(caja, { key: "Enter" });
    expect(acciones.decirATodas).toHaveBeenCalledWith(grupo, "sin tocar las pruebas");
  });
});
