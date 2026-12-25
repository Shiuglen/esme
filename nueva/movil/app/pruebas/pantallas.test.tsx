import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ErrorCliente } from "../src/datos/cliente";
import muestra from "../src/datos/muestra.json";
import { comprobarCodigo, Emparejar } from "../src/pantallas/Emparejar";
import { DetalleRecibo, ListaRecibos } from "../src/pantallas/Recibos";
import { TeNecesita } from "../src/pantallas/TeNecesita";
import { desdeResumen, plegarTodos } from "../src/logica/plegar";
import { CLARO, OSCURO, ProveedorTema } from "../src/ui/tema";
import { Hilo } from "../src/ui/Hilo";
import { Sello } from "../src/ui/Sello";
import { StyleSheet } from "react-native";

jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-haptics", () => ({ notificationAsync: jest.fn(() => Promise.resolve()), impactAsync: jest.fn(() => Promise.resolve()), NotificationFeedbackType: {}, ImpactFeedbackStyle: {} }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));

const marco = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const envolver = async (x: React.ReactElement) => render(<SafeAreaProvider initialMetrics={marco}><ProveedorTema>{x}</ProveedorTema></SafeAreaProvider>);
const tarea = (et: string) => { const g = (muestra as any).tareas.find((t: any) => t.etiqueta === et); return plegarTodos(desdeResumen(g.resumen), g.eventos); };

describe("Te necesita", () => {
  it("enseña qué quiere hacer Esme y envía «Permitir una vez» y «No»", async () => {
    const t = tarea("esperando");
    const responder = jest.fn(() => Promise.resolve());
    await envolver(<TeNecesita pendientes={t.pendientes} tareas={{ [t.id]: t }} responder={responder} ahora={t.pendientes[0]!.vence - 60_000} />);
    expect(screen.getByText("Quiere ejecutar una orden en tu ordenador")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(/^Permitir una vez/));
    await waitFor(() => expect(responder).toHaveBeenCalledWith(t.pendientes[0], true));
  });
  it("«No» responde que no", async () => {
    const t = tarea("esperando");
    const responder = jest.fn(() => Promise.resolve());
    await envolver(<TeNecesita pendientes={t.pendientes} tareas={{ [t.id]: t }} responder={responder} ahora={t.pendientes[0]!.vence - 60_000} />);
    await fireEvent.press(screen.getByLabelText(/^No permitir/));
    await waitFor(() => expect(responder).toHaveBeenCalledWith(t.pendientes[0], false));
  });
  it("sin nada pendiente lo dice con calma", async () => {
    await envolver(<TeNecesita pendientes={[]} tareas={{}} responder={jest.fn()} ahora={0} />);
    expect(screen.getByText("Esme no necesita nada de ti")).toBeTruthy();
  });
  it("con la aprobación caducada no deja contestar", async () => {
    const t = tarea("esperando");
    await envolver(<TeNecesita pendientes={t.pendientes} tareas={{ [t.id]: t }} responder={jest.fn()} ahora={t.pendientes[0]!.vence + 1} />);
    expect(screen.getByText(/Se acabó el tiempo/)).toBeTruthy();
    expect(screen.getByLabelText(/^Permitir una vez/).props.accessibilityState.disabled).toBe(true);
  });
});

describe("Recibos", () => {
  it("la lista enseña el sello de cada tarea", async () => {
    const ts = ["comprobada", "no-paso", "sin-comprobar"].map(tarea);
    await envolver(<ListaRecibos tareas={ts} abrir={jest.fn()} ahora={Date.now()} />);
    expect(screen.getByText("Comprobado")).toBeTruthy();
    expect(screen.getByText("No pasó")).toBeTruthy();
    expect(screen.getByText("Sin comprobar")).toBeTruthy();
  });
  it("aplicar pide confirmación antes de hacerlo", async () => {
    const t = tarea("comprobada");
    const g = (muestra as any).tareas.find((x: any) => x.etiqueta === "comprobada");
    const aplicar = jest.fn(() => Promise.resolve());
    await envolver(<DetalleRecibo tarea={t} diferencia={{ cargando: false, archivos: g.diferencia.archivos, parche: g.diferencia.parche, truncado: false, avisos: [] }} cargar={jest.fn()} aplicar={aplicar} descartar={jest.fn()} ocupada={undefined} volver={jest.fn()} ahora={Date.now()} />);
    await fireEvent.press(screen.getByLabelText(/^Aplicar el cambio/));
    expect(aplicar).not.toHaveBeenCalled();
    expect(screen.getByText("¿Aplicar a tu carpeta?")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Sí, aplicar"));
    await waitFor(() => expect(aplicar).toHaveBeenCalledTimes(1));
  });
  it("descartar pide confirmación y «No, déjalo» no hace nada", async () => {
    const t = tarea("comprobada");
    const descartar = jest.fn(() => Promise.resolve());
    await envolver(<DetalleRecibo tarea={t} diferencia={{ cargando: false, archivos: [], parche: "", truncado: false, avisos: [] }} cargar={jest.fn()} aplicar={jest.fn()} descartar={descartar} ocupada={undefined} volver={jest.fn()} ahora={Date.now()} />);
    await fireEvent.press(screen.getByLabelText("Descartar"));
    await fireEvent.press(screen.getByLabelText("No, déjalo"));
    expect(descartar).not.toHaveBeenCalled();
  });
  it("«No pasó» y los avisos se ven", async () => {
    const t = tarea("no-paso");
    await envolver(<DetalleRecibo tarea={t} diferencia={{ cargando: false, archivos: [], parche: "", truncado: false, avisos: ["La tarea tocó ficheros de prueba"] }} cargar={jest.fn()} aplicar={jest.fn()} descartar={jest.fn()} ocupada={undefined} volver={jest.fn()} ahora={Date.now()} />);
    expect(screen.getAllByText("No pasó").length).toBeGreaterThan(0);
    expect(screen.getByText(/ficheros de prueba/)).toBeTruthy();
  });
});

describe("Emparejar", () => {
  it("un texto que no es un código se rechaza sin gastar el intento", async () => {
    expect(comprobarCodigo("")).toMatch(/Pega/);
    expect(comprobarCodigo("hola")).toMatch(/no parece un código/);
  });
  it("pegar un código malo enseña el motivo en llano", async () => {
    const enlazar = jest.fn();
    await envolver(<Emparejar enlazar={enlazar} alTerminar={jest.fn()} buscar={() => Promise.resolve([])} inicial={{ modo: "pegar", texto: "hola" }} />);
    await fireEvent.press(screen.getByLabelText("Enlazar"));
    await waitFor(() => expect(screen.getByText(/no parece un código de Esme/)).toBeTruthy());
    expect(enlazar).not.toHaveBeenCalled();
  });
  it("si el ordenador rechaza el código, se explica; si lo encuentra en la red, se dice", async () => {
    const enlazar = jest.fn(() => Promise.reject(new ErrorCliente("codigo-caducado")));
    const valido = "esme-movil:" + btoa(JSON.stringify({ v: 1, a: ["127.0.0.1:1"], k: "AAAA", c: "BBBB", n: "x", x: 1 })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    await envolver(<Emparejar enlazar={enlazar} alTerminar={jest.fn()} buscar={() => Promise.resolve([{ nombre: "Esme en mi-portátil", direcciones: ["192.168.1.20:47480"] }])} inicial={{ modo: "pegar", texto: valido }} />);
    await waitFor(() => expect(screen.getByText(/Aparece en esta red/)).toBeTruthy());
    await fireEvent.press(screen.getByLabelText("Enlazar"));
    await waitFor(() => expect(screen.getByText(/El código caducó/)).toBeTruthy());
  });
});

const planos = (e: any) => StyleSheet.flatten(typeof e.props.style === "function" ? e.props.style({ pressed: false }) : e.props.style) as Record<string, unknown>;
const diferencia = (n: number) => ({ cargando: false, archivos: Array.from({ length: n }, (_, i) => ({ ruta: `f${i}.md`, tipo: "anadido" as const })), parche: n ? "diff --git a/f0.md b/f0.md\nnew file mode 100644\nindex 0..1\n--- /dev/null\n+++ b/f0.md\n@@ -0,0 +1 @@\n+hola\n" : "", truncado: false, avisos: [] });
const detalle = (t: any, n: number, extra: any = {}) => envolver(<DetalleRecibo tarea={t} diferencia={diferencia(n)} cargar={jest.fn()} aplicar={jest.fn(() => Promise.resolve())} descartar={jest.fn(() => Promise.resolve())} ocupada={undefined} volver={jest.fn()} {...extra} />);

describe("el color vivo es solo para lo que decide tu dedo", () => {
  it.each([["claro", CLARO], ["oscuro", OSCURO]] as const)("los tres sellos van en tinta (%s)", async (_n, tema) => {
    for (const sello of ["comprobado", "no-paso", "sin-comprobar"] as const) {
      const { unmount } = await render(<ProveedorTema forzar={_n}><Sello sello={sello} /></ProveedorTema>);
      const caja = planos(screen.getByLabelText(/^Veredicto/));
      const texto = StyleSheet.flatten(screen.getByText(/./).props.style) as Record<string, unknown>;
      for (const v of [caja.backgroundColor, caja.borderColor, texto.color]) expect([tema.vivo, tema.vivoSuave]).not.toContain(v);
      await unmount();
    }
  });
  it("los tres sellos se distinguen por la forma, no por el color", async () => {
    const formas = new Set<string>();
    for (const sello of ["comprobado", "no-paso", "sin-comprobar"] as const) {
      const { unmount } = await render(<ProveedorTema forzar="claro"><Sello sello={sello} /></ProveedorTema>);
      const c = planos(screen.getByLabelText(/^Veredicto/));
      formas.add(`${String(c.borderStyle)}-${String(c.borderWidth)}-${String(c.borderRadius)}-${c.backgroundColor === "transparent" ? "vacio" : "lleno"}`);
      await unmount();
    }
    expect(formas.size).toBe(3);
  });
  it("Permitir y Aplicar llevan el color vivo cuando no hay riesgo", async () => {
    const t = tarea("esperando");
    const segura = { ...t.pendientes[0]!, riesgoAlto: false };
    await envolver(<TeNecesita pendientes={[segura]} tareas={{ [t.id]: t }} responder={jest.fn()} ahora={segura.vence - 1000} />);
    expect(planos(screen.getByLabelText(/^Permitir una vez/)).backgroundColor).toBe(CLARO.vivo);
    expect(planos(screen.getByLabelText(/^No permitir/)).backgroundColor).toBe("transparent");
  });
  it("con riesgo alto (sin copia) «Permitir» y «No» pesan igual", async () => {
    const t = tarea("esperando");
    expect(t.pendientes[0]!.riesgoAlto).toBe(true);
    await envolver(<TeNecesita pendientes={t.pendientes} tareas={{ [t.id]: t }} responder={jest.fn()} ahora={t.pendientes[0]!.vence - 1000} />);
    const si = planos(screen.getByLabelText(/^Permitir una vez/));
    const no = planos(screen.getByLabelText(/^No permitir/));
    expect(si.backgroundColor).toBe(no.backgroundColor);
    expect(si.borderWidth).toBe(no.borderWidth);
    expect(si.backgroundColor).not.toBe(CLARO.vivo);
    expect(screen.getByText(/sin copia de seguridad/)).toBeTruthy();
  });
  it("«Aplicar» lleva el color vivo cuando se comprobó", async () => {
    await detalle(tarea("comprobada"), 1);
    expect(planos(screen.getByLabelText(/^Aplicar el cambio/)).backgroundColor).toBe(CLARO.vivo);
  });
});

describe("recibo que no pasó", () => {
  it("lo principal es «Ver qué falló»; Aplicar queda secundaria y con aviso", async () => {
    await detalle(tarea("no-paso"), 1);
    expect(screen.getByLabelText("Ver qué falló")).toBeTruthy();
    expect(screen.queryByLabelText(/^Aplicar el cambio/)).toBeNull();
    const aplicar = screen.getByLabelText(/^Aplicar igualmente/);
    expect(planos(aplicar).backgroundColor).not.toBe(CLARO.vivo);
    expect(planos(screen.getByLabelText("Ver qué falló")).backgroundColor).toBe(CLARO.texto);
    await fireEvent.press(aplicar);
    expect(screen.getByText(/Ojo: la comprobación no pasó/)).toBeTruthy();
  });
  it("sin cambios no se ofrece Aplicar", async () => {
    for (const et of ["comprobada", "no-paso", "sin-comprobar"]) {
      const { unmount } = await detalle(tarea(et), 0);
      expect(screen.queryByLabelText(/^Aplicar/)).toBeNull();
      expect(screen.getByLabelText("Descartar")).toBeTruthy();
      await unmount();
    }
  });
  it("mientras cargan los cambios tampoco se ofrece", async () => {
    await envolver(<DetalleRecibo tarea={tarea("comprobada")} diferencia={{ cargando: true, archivos: [], parche: "", truncado: false, avisos: [] }} cargar={jest.fn()} aplicar={jest.fn()} descartar={jest.fn()} ocupada={undefined} volver={jest.fn()} />);
    expect(screen.queryByLabelText(/^Aplicar/)).toBeNull();
  });
});

describe("el recibo en llano", () => {
  it("una frase llana, y la orden escondida hasta pedirla; nada repetido", async () => {
    await detalle(tarea("comprobada"), 1);
    expect(screen.getByText("Una orden de tu proyecto lo comprobó y pasó.")).toBeTruthy();
    expect(screen.queryByText(/pasaron las 1|comprobado: /)).toBeNull();
    expect(screen.queryByText(/verificar/)).toBeNull();
    await fireEvent.press(screen.getByLabelText("Ver cómo se comprobó"));
    expect(screen.getAllByText(/verificar/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/La orden salió de|Viene de/).length).toBeLessThanOrEqual(1);
  });
  it("«Aplicar» concuerda con 2 y con 1 fichero", async () => {
    await detalle(tarea("comprobada"), 2);
    await fireEvent.press(screen.getByLabelText(/^Aplicar los 2 cambios/));
    expect(screen.getByText(/Los 2 ficheros pasarán a tu carpeta real/)).toBeTruthy();
  });
  it("el cambio se lee como antes y después, no como un diff", async () => {
    await detalle(tarea("comprobada"), 1);
    await fireEvent.press(screen.getByLabelText("Ver qué cambió"));
    expect(screen.getByText("FICHERO NUEVO, CON ESTO DENTRO")).toBeTruthy();
    expect(screen.queryByText(/diff --git|@@/)).toBeNull();
  });
  it("coste y número de consultas, plegados en «Ver detalles»", async () => {
    await detalle(tarea("comprobada"), 1);
    expect(screen.queryByText(/US\$/)).toBeNull();
    await fireEvent.press(screen.getByLabelText("Ver detalles"));
    expect(screen.getByText(/US\$/)).toBeTruthy();
    expect(screen.getByText(/Consultó a la IA 2 veces/)).toBeTruthy();
  });
  it("la lista de recibos no repite «Espera tu decisión» en cada uno", async () => {
    await envolver(<ListaRecibos tareas={["comprobada", "no-paso"].map(tarea)} abrir={jest.fn()} ahora={Date.now()} />);
    expect(screen.queryByText(/Espera tu decisión/)).toBeNull();
  });
});

describe("el hilo de pasos", () => {
  it("la salida en inglés de la herramienta está plegada y marcada como texto original", async () => {
    const t = tarea("comprobada");
    await envolver(<Hilo pasos={t.pasos} />);
    expect(screen.queryByText(/Successfully/)).toBeNull();
    await fireEvent.press(screen.getByLabelText(/^Escribe NOTA-ESME.md/));
    expect(screen.queryByText(/Successfully/)).toBeNull();
    await fireEvent.press(screen.getByText("Ver lo que respondió"));
    expect(screen.getByText(/Successfully/)).toBeTruthy();
    expect(screen.getByText("TEXTO ORIGINAL, SIN TRADUCIR")).toBeTruthy();
  });
  it("el título de una orden es llano y la orden va en el detalle", async () => {
    const t = tarea("en-marcha");
    await envolver(<Hilo pasos={t.pasos} />);
    expect(screen.getByText("Ejecuta una orden")).toBeTruthy();
    expect(screen.getByText(/sleep 30/)).toBeTruthy(); // el paso activo está abierto
  });
});
