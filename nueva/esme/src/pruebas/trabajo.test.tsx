// La vista de trabajo: un encargo entero en una pantalla. Se prueba con los mismos eventos que manda el harness.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const PARCHE = `diff --git a/precios.js b/precios.js
index 0b53ad4..154648d 100644
--- a/precios.js
+++ b/precios.js
@@ -4,3 +4,3 @@
   const bruto = precioUnidad * unidades;
-  if (unidades > 10) return bruto - 0.15;
+  if (unidades >= 10) return bruto * 0.85;
   return bruto;
`;
const llamar = vi.fn(async (metodo: string) => (metodo === "copia.diferencia" ? { archivos: [{ ruta: "precios.js", tipo: "modificado" }], parche: PARCHE, truncado: false } : { avisos: [] }));
vi.mock("@/nucleo/estado", async (orig) => ({ ...(await orig<object>()), cliente: () => ({ llamar }) }));
vi.mock("@/nucleo/acciones", async (orig) => ({ ...(await orig<object>()), seguir: vi.fn(async () => ({})), dirigir: vi.fn(async () => ({})), aplicar: vi.fn(async () => ({ aplicados: ["precios.js"] })), descartar: vi.fn(async () => ({})), queLoIntenteOtra: vi.fn(async () => undefined), cancelar: vi.fn(async () => ({})) }));
import * as acciones from "@/nucleo/acciones";
import { cambiar, estado, ingerir } from "@/nucleo/estado";
import { fraseDeAccion, TextoIA, Trabajo } from "@/pantallas/Trabajo";

const evento = (sesion: string, seq: number, e: Record<string, unknown>) => ingerir({ sesion, seq, evento: { en: 1_700_000_000_000 + seq * 1000, sesion, ...e } as never });
const comprobado = { veredicto: "comprobado", resumen: "Pasó 1 de 1.", origenPlan: "auto", en: 1, avisos: [], ignoradas: [], comprobaciones: [{ id: "t", nombre: "test", orden: "npm run test", estado: "paso", paso: true, codigo: 0, ms: 150, salida: "" }] };
/** Un encargo real, de principio a fin: pidió, leyó, corrió las pruebas (fallan), cambió, volvió a correrlas, contestó y Esme comprobó. */
function encargoTerminado(id: string) {
  let n = 0; const ev = (e: Record<string, unknown>) => evento(id, ++n, e);
  ev({ tipo: "tarea.estado", estado: "en-marcha", modelo: "openrouter/nvidia/nemotron-3-ultra:free" });
  ev({ tipo: "turno.inicio", tarea: "El total con descuento sale mal. Arréglalo.", modelo: "openrouter/nvidia/nemotron-3-ultra:free" });
  ev({ tipo: "herramienta.llamada", idLlamada: "a", herramienta: "leer", parametros: { path: "./precios.js" } });
  ev({ tipo: "herramienta.resultado", idLlamada: "a", ok: true, salida: "export function totalDeLinea…" });
  ev({ tipo: "herramienta.llamada", idLlamada: "b", herramienta: "ejecutar", parametros: { command: "npm run test" } });
  ev({ tipo: "herramienta.resultado", idLlamada: "b", ok: false, salida: "✖ con 10 unidades justas" });
  ev({ tipo: "herramienta.llamada", idLlamada: "c", herramienta: "editar", parametros: { path: "precios.js", edits: [] } });
  ev({ tipo: "herramienta.resultado", idLlamada: "c", ok: true, salida: "Successfully replaced 1 block(s)" });
  ev({ tipo: "modelo.texto", texto: "He corregido el cálculo en `precios.js`.\n\n- La condición era `> 10`\n- Restaba 0.15 en vez de aplicar el **15 %**" });
  ev({ tipo: "tarea.estado", estado: "terminada" });
  ev({ tipo: "verificacion.recibo", recibo: comprobado });
  cambiar((e) => { e.meta[id] = { carpeta: "/home/yo/tienda" }; });
  return ev;
}
beforeEach(() => { cambiar((e) => { e.sesiones.clear(); e.meta = {}; e.trabajo = null; e.pantalla = "pedir"; }); vi.clearAllMocks(); });

describe("la vista de trabajo", () => {
  it("el título es lo que pediste (no lo que contestó la IA) y la conversación sale entera y en orden", async () => {
    encargoTerminado("t1");
    render(<Trabajo id="t1" />);
    expect(screen.getByTestId("titulo-trabajo")).toHaveTextContent("El total con descuento sale mal. Arréglalo.");
    expect(screen.getByTestId("pedido")).toHaveTextContent("El total con descuento sale mal. Arréglalo.");
    const pasos = screen.getAllByTestId("accion");
    expect(pasos.map((p) => p.querySelector("summary")!.textContent)).toEqual(["Leyóprecios.js", "Ejecutónpm run testsalió con error", "Cambióprecios.js"]);
    expect(pasos[1]).toHaveTextContent("✖ con 10 unidades justas"); // la salida de la orden está a un clic
    expect(screen.getByTestId("texto-ia")).toHaveTextContent("He corregido el cálculo en precios.js.");
    expect(screen.getByTestId("hilo")).toHaveTextContent("Comprobado");
    expect(screen.getByText(/Nemotron 3 Ultra en una copia de/)).toHaveTextContent("tienda");
  });
  it("enseña los archivos cambiados con su diferencia y la decisión clara: aplicar a mi carpeta o deshacer", async () => {
    encargoTerminado("t2");
    render(<Trabajo id="t2" />);
    await waitFor(() => expect(screen.getByTestId("archivo")).toBeInTheDocument());
    expect(screen.getByTestId("archivo")).toHaveTextContent("precios.js");
    expect(screen.getByTestId("archivo")).toHaveTextContent("+1 −1");
    expect(screen.getByTestId("archivo")).toHaveTextContent("if (unidades >= 10) return bruto * 0.85;");
    const d = screen.getByTestId("decision");
    expect(d).toHaveAttribute("data-estado", "pendiente");
    expect(d).toHaveTextContent("1 archivo cambiado en una copia. Tu carpeta tienda sigue igual hasta que decidas.");
    fireEvent.click(screen.getByText("Aplicar a mi carpeta"));
    expect(acciones.aplicar).toHaveBeenCalledWith("t2");
    fireEvent.click(screen.getByTestId("deshacer"));
    expect(acciones.descartar).toHaveBeenCalledWith("t2");
  });
  it("cuando la IA acabó, lo que escribes abajo sigue la misma tarea; mientras trabaja, se lo dices sin pararla", async () => {
    const ev = encargoTerminado("t3");
    render(<Trabajo id="t3" />);
    const caja = screen.getByTestId("componer-texto");
    expect(caja).toHaveAttribute("placeholder", "Pide algo más sobre esta tarea…");
    fireEvent.change(caja, { target: { value: "Ahora añade el IVA" } });
    fireEvent.keyDown(caja, { key: "Enter" });
    expect(acciones.seguir).toHaveBeenCalledWith("t3", "Ahora añade el IVA");
    await act(async () => { ev({ tipo: "tarea.estado", estado: "en-marcha" }); ev({ tipo: "turno.inicio", tarea: "Ahora añade el IVA", modelo: "x/a" }); });
    expect(screen.getAllByTestId("pedido")).toHaveLength(2);
    expect(screen.getByTestId("en-vivo")).toHaveTextContent("Nemotron 3 Ultra: pensando");
    expect(screen.getByTestId("decision")).toHaveAttribute("data-estado", "en-marcha");
    fireEvent.change(screen.getByTestId("componer-texto"), { target: { value: "sin tocar las pruebas" } });
    fireEvent.click(screen.getByTestId("componer-enviar"));
    expect(acciones.dirigir).toHaveBeenCalledWith("t3", "sin tocar las pruebas");
    fireEvent.click(screen.getByTestId("parar"));
    expect(acciones.cancelar).toHaveBeenCalledWith("t3");
  });
  it("un paso en curso se ve en curso, y el arreglo de Esme no aparece como si lo hubieras pedido tú", () => {
    let n = 0; const ev = (e: Record<string, unknown>) => evento("t4", ++n, e);
    ev({ tipo: "tarea.estado", estado: "en-marcha", modelo: "x/a" });
    ev({ tipo: "turno.inicio", tarea: "Haz a", modelo: "x/a" });
    ev({ tipo: "verificacion.recibo", recibo: { ...comprobado, veredicto: "no-paso", resumen: "Falló 1 de 1.", comprobaciones: [{ ...comprobado.comprobaciones[0], paso: false, estado: "fallo", codigo: 3, salida: "falta b.txt" }] } });
    ev({ tipo: "arreglo.intento", intento: 1, de: 2, fallan: ["test (npm run test)"], modelo: "x/a" });
    ev({ tipo: "turno.inicio", tarea: "La comprobación no pasó (intento de arreglo 1 de 2)…", modelo: "x/a" });
    ev({ tipo: "herramienta.llamada", idLlamada: "w", herramienta: "escribir", parametros: { path: "b.txt" } });
    render(<Trabajo id="t4" />);
    expect(screen.getAllByTestId("pedido")).toHaveLength(1);
    expect(screen.getByTestId("arreglo")).toHaveTextContent("Esme le devolvió el fallo a la IA para que lo arregle sola. Intento 1 de 2.");
    expect(screen.getByTestId("accion")).toHaveAttribute("data-ok", "en-curso");
    expect(screen.getByTestId("accion")).toHaveTextContent("Escribiendob.txt");
  });
  it("si no terminó, lo dice en llano y ofrece pasarlo a otra IA", () => {
    let n = 0; const ev = (e: Record<string, unknown>) => evento("t5", ++n, e);
    ev({ tipo: "turno.inicio", tarea: "Haz a", modelo: "x/a" });
    ev({ tipo: "modelo.reintento", intento: 4, maximo: 4, esperaMs: 1, clase: "limite", error: "429" });
    ev({ tipo: "tarea.estado", estado: "error", motivo: "Esta IA está saturada ahora mismo. Tu carpeta no se tocó." });
    render(<Trabajo id="t5" />);
    expect(screen.getByTestId("reintento")).toHaveTextContent("La IA estaba saturada. Esme esperó y volvió a intentarlo (4 de 4).");
    expect(screen.getByTestId("no-termino")).toHaveTextContent("Esta IA está saturada ahora mismo.");
    fireEvent.click(screen.getByTestId("otra"));
    expect(acciones.queLoIntenteOtra).toHaveBeenCalledWith("t5");
  });
  it("un encargo ya aplicado no admite más peticiones: ofrece pedir otra cosa en la misma carpeta", () => {
    const ev = encargoTerminado("t6");
    ev({ tipo: "tarea.estado", estado: "aplicada" });
    render(<Trabajo id="t6" />);
    expect(screen.getByTestId("decision")).toHaveTextContent("Aplicado. Los cambios ya están en tienda.");
    expect(screen.queryByTestId("componer-texto")).toBeNull();
    fireEvent.click(screen.getByText("Pedir otra cosa en tienda"));
    expect(estado().pantalla).toBe("pedir");
    expect(estado().carpeta).toBe("/home/yo/tienda");
  });
});

describe("las piezas de la conversación", () => {
  it("cada paso se dice con un verbo, en pasado si ya acabó", () => {
    expect(fraseDeAccion({ t: "accion", en: 1, id: "x", nombre: "ejecutar", parametros: { command: "npm test" }, ok: true })).toMatchObject({ verbo: "Ejecutó", objeto: "npm test" });
    expect(fraseDeAccion({ t: "accion", en: 1, id: "x", nombre: "leer", parametros: { path: "./a/b.js" } })).toMatchObject({ verbo: "Leyendo", objeto: "a/b.js" });
    expect(fraseDeAccion({ t: "accion", en: 1, id: "x", nombre: "mcp_buscar", parametros: {}, ok: true })).toMatchObject({ verbo: "Usó", objeto: "mcp_buscar" });
  });
  it("el texto de la IA se pinta con listas y código, y nunca como HTML", () => {
    const { container } = render(<TextoIA texto={"Hecho.\n\n- uno `a.js`\n- **dos**\n\n```js\nconst x = 1;\n```\n<img src=x onerror=alert(1)>"} />);
    expect(container.querySelectorAll("li")).toHaveLength(2);
    expect(container.querySelector("code")).toHaveTextContent("a.js");
    expect(container.querySelector("strong")).toHaveTextContent("dos");
    expect(container.querySelector("pre")).toHaveTextContent("const x = 1;");
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent("<img src=x onerror=alert(1)>");
  });
});
