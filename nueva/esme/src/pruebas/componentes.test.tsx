import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cambiar, estado, ingerir, sesionDe } from "@/nucleo/estado";
import type { ReciboVerificacion } from "@/nucleo/tipos";
import { Sello } from "@/ui/Sello";

vi.mock("@/nucleo/acciones", async (orig) => ({ ...(await orig<object>()), responder: vi.fn(async () => ({ ok: true })), pedir: vi.fn(async () => undefined) }));
import * as acciones from "@/nucleo/acciones";
import { TarjetaNecesita } from "@/pantallas/Necesita";
import { Pedir } from "@/pantallas/Pedir";
import { pasosDe } from "@/pantallas/Crecer";

const recibo = (v: ReciboVerificacion["veredicto"], extra: Partial<ReciboVerificacion> = {}): ReciboVerificacion => ({
  veredicto: v, resumen: v === "comprobado" ? "Pasó 1 de 1." : v === "no-paso" ? "Falló 1 de 1." : "No había nada que comprobar.", origenPlan: "esme-verificar", en: 1, avisos: [], ignoradas: [],
  comprobaciones: v === "no-paso" ? [{ id: "c", nombre: "verificar", orden: "node .esme/comprobar.mjs", estado: "fallo", paso: false, codigo: 1, ms: 5, salida: "falta informe.md\nlinea 2" }] : [], ...extra,
});
const evento = (sesion: string, seq: number, e: Record<string, unknown>) => ingerir({ sesion, seq, evento: { en: Date.now(), sesion, ...e } as never });
const reiniciar = () => cambiar((e) => { e.sesiones.clear(); e.crecer = []; e.modelos = []; e.elegidas = []; e.foco = null; e.conexion = "lista"; });

describe("Sello", () => {
  it("«Comprobado» solo con el recibo comprobado", () => {
    render(<Sello recibo={recibo("comprobado")} />);
    expect(screen.getByTestId("sello")).toHaveAttribute("data-veredicto", "comprobado");
    expect(screen.getByText("Comprobado")).toBeInTheDocument();
  });
  it("«No pasó» siempre a la vista y deja ver las últimas líneas de la salida", () => {
    render(<Sello recibo={recibo("no-paso")} />);
    expect(screen.getByText("No pasó")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Ver las 40 últimas líneas"));
    expect(screen.getByTestId("sello-salida")).toHaveTextContent("falta informe.md");
  });
  it("sin recibo no dice «Comprobado»: dice por qué", () => {
    render(<Sello recibo={undefined} trabajando />);
    expect(screen.queryByText("Comprobado")).toBeNull();
    expect(screen.getByText("Se comprobará al terminar")).toBeInTheDocument();
  });
  it("un AVISO sale aunque todo pase", () => {
    render(<Sello recibo={recibo("comprobado", { avisos: ["AVISO: la tarea tocó ficheros de prueba"] })} />);
    expect(screen.getByText(/tocó ficheros de prueba/)).toBeInTheDocument();
  });
  it("la plantilla puesta dice cómo se comprueba", () => {
    render(<Sello recibo={undefined} plantilla="npm test y el tipado" />);
    expect(screen.getByText(/Se comprueba con: npm test y el tipado/)).toBeInTheDocument();
  });
});

describe("el sello cuenta el bucle cerrado", () => {
  it("mientras la IA lo arregla dice el intento y que no tienes que hacer nada", () => {
    render(<Sello recibo={recibo("no-paso")} arreglo={{ intento: 1, de: 2, fallan: ["verificar"] }} />);
    expect(screen.getByText("Arreglándolo sola · intento 1 de 2")).toBeInTheDocument();
    expect(screen.getByText(/no tienes que hacer nada/)).toBeInTheDocument();
    expect(screen.getByTestId("sello")).toHaveAttribute("data-bucle", "arreglando");
  });
  it("si lo arregló sola dice a qué intento quedó comprobado", () => {
    render(<Sello recibo={recibo("comprobado")} arreglo={{ intento: 1, de: 2, fallan: [], fin: { resultado: "comprobado", intentos: 1, motivo: "" } }} />);
    expect(screen.getByText("Comprobado al intento 2")).toBeInTheDocument();
    expect(screen.getByText(/La IA lo arregló sola en 1 intento/)).toBeInTheDocument();
  });
  it("si se atascó lo dice en llano, y «No pasó» no se disfraza de comprobado", () => {
    render(<Sello recibo={recibo("no-paso")} arreglo={{ intento: 1, de: 4, fallan: [], fin: { resultado: "atascado", intentos: 1, motivo: "el mismo fallo dos veces seguidas con la misma IA: no avanza." } }} />);
    expect(screen.getByText("Se atascó tras 1 intento")).toBeInTheDocument();
    expect(screen.getByText(/Repitió el mismo fallo dos veces/)).toBeInTheDocument();
    expect(screen.queryByText(/Comprobado/)).toBeNull();
  });
  it("si pasó tocando las pruebas no dice «Comprobado»: pide que lo mires", () => {
    render(<Sello recibo={recibo("comprobado", { avisos: ["AVISO: la tarea tocó ficheros de prueba (1): suma.test.js."] })} arreglo={{ intento: 1, de: 2, fallan: [], fin: { resultado: "comprobado-con-aviso", intentos: 1, motivo: "" } }} />);
    expect(screen.getByText("Pasó, pero míralo antes de quedártelo")).toBeInTheDocument();
    expect(screen.queryByText(/^Comprobado/)).toBeNull();
    expect(screen.getByText(/suma\.test\.js/)).toBeInTheDocument();
  });
});

describe("el estado sale de los eventos", () => {
  beforeEach(reiniciar);
  it("el bucle cerrado entra en la sesión: intento, fin, y un turno nuevo lo limpia", () => {
    evento("b1", 1, { tipo: "verificacion.recibo", recibo: recibo("no-paso") });
    evento("b1", 2, { tipo: "arreglo.intento", intento: 1, de: 2, fallan: ["verificar"], modelo: "falso:aprende" });
    expect(estado().sesiones.get("b1")!.arreglo).toEqual({ intento: 1, de: 2, fallan: ["verificar"] });
    evento("b1", 3, { tipo: "turno.inicio", tarea: "La comprobación no pasó…", modelo: "falso-1", turno: 2, n: 1 });
    expect(estado().sesiones.get("b1")!.arreglo?.intento).toBe(1); // el turno de arreglo no lo borra
    evento("b1", 4, { tipo: "arreglo.fin", resultado: "comprobado", intentos: 1, motivo: "Pasó 1 de 1." });
    expect(estado().sesiones.get("b1")!.arreglo?.fin).toMatchObject({ resultado: "comprobado", intentos: 1 });
    evento("b1", 5, { tipo: "turno.inicio", tarea: "otra cosa", modelo: "falso-1", turno: 3, n: 1 });
    expect(estado().sesiones.get("b1")!.arreglo).toBeUndefined();
  });
  it("construye la sesión: tarea, modelo, ficheros, coste, recibo y estado", () => {
    evento("s1", 1, { tipo: "tarea.estado", estado: "en-marcha", modelo: "falso" });
    evento("s1", 2, { tipo: "turno.inicio", tarea: "haz algo", modelo: "falso-1", turno: 1, n: 1 });
    evento("s1", 3, { tipo: "herramienta.llamada", idLlamada: "a", herramienta: "escribir", parametros: { path: "NOTA.md" } });
    evento("s1", 4, { tipo: "coste.turno", coste: { moneda: "USD", total: 0.5 }, uso: { entrada: 10, salida: 5 } });
    evento("s1", 5, { tipo: "verificacion.recibo", recibo: recibo("comprobado") });
    evento("s1", 6, { tipo: "tarea.estado", estado: "terminada" });
    const s = estado().sesiones.get("s1")!;
    expect(s).toMatchObject({ tarea: "haz algo", modelo: "falso", estado: "terminada", ficheros: ["NOTA.md"], coste: 0.5, fichas: 15 });
    expect(s.verificacion?.veredicto).toBe("comprobado");
  });
  it("una aprobación se abre con el evento y se cierra con su respuesta", () => {
    evento("s2", 1, { tipo: "aprobacion-pedida", id: "ap1", idLlamada: "l", herramienta: "ejecutar", orden: "ls", motivo: "m", perfil: "solo-lectura", red: false, respuestasPosibles: ["permitir-una-vez", "denegar"], vence: Date.now() + 5000 });
    expect(sesionDe("s2").aprobaciones).toHaveLength(1);
    evento("s2", 2, { tipo: "aprobacion-respondida", id: "ap1", respuesta: "denegar", origen: "persona" });
    expect(sesionDe("s2").aprobaciones).toHaveLength(0);
  });
  it("terminar una tarea borra sus aprobaciones abiertas (el servidor las denegó)", () => {
    evento("s3", 1, { tipo: "aprobacion-pedida", id: "ap9", idLlamada: "l", herramienta: "ejecutar", motivo: "m", perfil: "completo", red: false, respuestasPosibles: ["denegar"], vence: Date.now() + 5000 });
    evento("s3", 2, { tipo: "tarea.estado", estado: "cancelada" });
    expect(sesionDe("s3").aprobaciones).toHaveLength(0);
  });
  it("los eventos de «crece sola» arman un recorrido de cinco pasos", () => {
    const c = (seq: number, e: Record<string, unknown>) => evento("crecer", seq, e);
    c(1, { tipo: "crecer.buscando", n: 1, peticion: "cuenta líneas", palabras: ["cuenta", "líneas"], fuentes: ["catálogo"] });
    c(2, { tipo: "crecer.encontrado", n: 2, candidatos: [{ nombre: "csv", encaje: 0.8, pide: ["procesos"] }], total: 1, ordenadoPor: "palabras", decision: "crear" });
    c(3, { tipo: "crecer.probando", n: 3, que: "sin", detalle: "x" });
    c(4, { tipo: "crecer.recibo", n: 4, recibo: { con: { pasa: true, fichas: 10, costeUsd: 0 }, sin: { pasa: false, fichas: 20, costeUsd: 0 } } });
    c(5, { tipo: "crecer.guardado", n: 5, nombre: "contar-lineas", etiqueta: "creada por ti" });
    const run = estado().crecer.at(-1)!;
    expect(run.fin).toBe("guardado");
    const pasos = pasosDe(run);
    expect(pasos.map((p) => p.hecho)).toEqual([true, true, true, true, true]);
    expect(pasos[3]!.detalle).toContain("Con ella pasa");
    expect(pasos[4]!.titulo).toBe("Se queda");
  });
});

describe("la tarjeta «Te necesita»", () => {
  it("pone «Permitir una vez» delante, enseña el prefijo de «siempre» y llama a aprobacion.responder", () => {
    const a = { id: "ap1", sesion: "s1", idLlamada: "l", herramienta: "ejecutar", orden: "npm test", motivo: "pide ejecutar", perfil: "escritura-en-copia", red: false, prefijo: ["npm", "test"], respuestasPosibles: ["denegar", "permitir-prefijo", "permitir-una-vez"] as never, vence: Date.now() + 90_000, en: 1 };
    render(<TarjetaNecesita a={a} modelo="falso" />);
    const botones = screen.getAllByRole("button").map((b) => b.textContent);
    expect(botones[0]).toBe("Permitir una vez");
    expect(botones).toContain("Permitir siempre npm test …");
    expect(screen.getByText("npm test")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Permitir una vez"));
    expect(acciones.responder).toHaveBeenCalledWith("s1", "ap1", "permitir-una-vez");
  });
});

describe("la línea de Pedir", () => {
  beforeEach(reiniciar);
  it("con una IA dice «Lo coge X»; con varias, «Contestarán N · A varias»", async () => {
    cambiar((e) => { e.modelos = ["falso", "falso:nota", "falso:lento"].map((id) => ({ id, razonamiento: false, niveles: [], estadistica: { tareas: 0, comprobadas: 0, noPasaron: 0, acierto: null, costeMedio: null } })); e.elegidas = ["falso"]; });
    render(<Pedir />);
    expect(screen.getByTestId("lo-coge")).toHaveTextContent("Lo coge Ensayo A");
    // Al abrir no hay lista de IAs a la vista: aparece al tocar el nombre.
    expect(screen.queryAllByTestId("chip-ia")).toHaveLength(0);
    await act(async () => { fireEvent.click(screen.getByTestId("quien")); });
    await act(async () => { fireEvent.click(screen.getAllByTestId("chip-ia")[1]!); });
    expect(screen.getByTestId("lo-coge")).toHaveTextContent("Contestarán 2");
    // no se puede quedar sin ninguna
    await act(async () => { fireEvent.click(screen.getAllByTestId("chip-ia")[0]!); fireEvent.click(screen.getAllByTestId("chip-ia")[1]!); });
    expect(estado().elegidas.length).toBe(1);
  });
  it("al abrir solo está la línea; los cuatro ejemplos reales aparecen al pedirlos, entre ellos el bucle que se corrige solo", async () => {
    render(<Pedir />);
    expect(screen.queryAllByTestId("peticion-ejemplo")).toHaveLength(0);
    await act(async () => { fireEvent.click(screen.getByTestId("ver-ejemplos")); });
    expect(screen.getAllByTestId("peticion-ejemplo")).toHaveLength(4);
    expect(screen.getByText("Mira cómo se corrige sola")).toBeInTheDocument();
  });
  it("pedir llama a la acción con la carpeta y las IAs elegidas", async () => {
    cambiar((e) => { e.modelos = [{ id: "falso", razonamiento: false, niveles: [], estadistica: { tareas: 0, comprobadas: 0, noPasaron: 0, acierto: null, costeMedio: null } }]; e.elegidas = ["falso"]; e.carpeta = "-"; });
    render(<Pedir />);
    fireEvent.change(screen.getByTestId("linea"), { target: { value: "haz algo" } });
    await act(async () => { fireEvent.click(screen.getByTestId("pedir")); });
    expect(acciones.pedir).toHaveBeenCalledWith({ tarea: "haz algo", carpeta: "", modelos: ["falso"] });
  });
});

describe("la conversación de un encargo, en orden", () => {
  beforeEach(reiniciar);
  it("guarda lo que pediste, lo que la IA hizo y dijo, lo que Esme comprobó y el arreglo, cada cosa en su sitio", () => {
    const r = recibo("no-paso");
    evento("h1", 1, { tipo: "turno.inicio", tarea: "Arregla el descuento", modelo: "x/a" });
    evento("h1", 2, { tipo: "herramienta.llamada", idLlamada: "c1", herramienta: "leer", parametros: { path: "precios.js" } });
    evento("h1", 3, { tipo: "herramienta.resultado", idLlamada: "c1", ok: true, salida: "…" });
    evento("h1", 4, { tipo: "modelo.texto", texto: "Listo." });
    evento("h1", 5, { tipo: "verificacion.recibo", recibo: r });
    evento("h1", 6, { tipo: "arreglo.intento", intento: 1, de: 2, fallan: ["test"], modelo: "x/a" });
    evento("h1", 7, { tipo: "turno.inicio", tarea: "La comprobación no pasó (intento de arreglo 1 de 2)…", modelo: "x/a" });
    evento("h1", 8, { tipo: "modelo.texto", texto: "Arreglado." });
    evento("h1", 9, { tipo: "verificacion.recibo", recibo: recibo("comprobado") });
    evento("h1", 10, { tipo: "turno.inicio", tarea: "Ahora añade el IVA", modelo: "x/a" });
    const h = estado().sesiones.get("h1")!.hilo;
    expect(h.map((p) => p.t)).toEqual(["pedido", "accion", "texto", "comprobacion", "arreglo", "pedido", "texto", "comprobacion", "pedido"]);
    expect(h.filter((p) => p.t === "pedido").map((p) => (p as { de: string }).de)).toEqual(["tu", "esme", "tu"]);
    expect(h[1]).toMatchObject({ t: "accion", nombre: "leer", ok: true });
    // Una petición nueva tuya deja sin efecto el «comprobado» de la anterior: todavía no se ha comprobado lo nuevo.
    expect(estado().sesiones.get("h1")!.verificacion).toBeUndefined();
  });
  it("los reintentos seguidos son una sola línea que se actualiza, y un final con error queda dicho una vez", () => {
    evento("h2", 1, { tipo: "turno.inicio", tarea: "x", modelo: "x/a" });
    evento("h2", 2, { tipo: "modelo.reintento", intento: 1, maximo: 4, esperaMs: 1, clase: "limite", error: "429" });
    evento("h2", 3, { tipo: "modelo.reintento", intento: 2, maximo: 4, esperaMs: 1, clase: "limite", error: "429" });
    evento("h2", 4, { tipo: "tarea.estado", estado: "error", motivo: "Esta IA está saturada ahora mismo." });
    evento("h2", 5, { tipo: "tarea.estado", estado: "error", motivo: "Esta IA está saturada ahora mismo." });
    const h = estado().sesiones.get("h2")!.hilo;
    expect(h.map((p) => p.t)).toEqual(["pedido", "reintento", "cierre"]);
    expect(h[1]).toMatchObject({ intento: 2 });
    expect(h[2]).toMatchObject({ estado: "error", motivo: "Esta IA está saturada ahora mismo." });
  });
});
