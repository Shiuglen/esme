import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ErrorCliente } from "../src/datos/cliente";
import muestra from "../src/datos/muestra.json";
import { comprobarCodigo, Emparejar } from "../src/pantallas/Emparejar";
import { DetalleRecibo, ListaRecibos } from "../src/pantallas/Recibos";
import { TeNecesita } from "../src/pantallas/TeNecesita";
import { desdeResumen, plegarTodos } from "../src/logica/plegar";
import { ProveedorTema } from "../src/ui/tema";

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
    await envolver(<TeNecesita pendientes={t.pendientes} tareas={{ [t.id]: t }} responder={responder} ahora={Date.now()} />);
    expect(screen.getByText("Quiere ejecutar una orden en tu ordenador")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(/^Permitir una vez/));
    await waitFor(() => expect(responder).toHaveBeenCalledWith(t.pendientes[0], true));
  });
  it("«No» responde que no", async () => {
    const t = tarea("esperando");
    const responder = jest.fn(() => Promise.resolve());
    await envolver(<TeNecesita pendientes={t.pendientes} tareas={{ [t.id]: t }} responder={responder} ahora={Date.now()} />);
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
    await waitFor(() => expect(screen.getByText(/Lo encontré/)).toBeTruthy());
    await fireEvent.press(screen.getByLabelText("Enlazar"));
    await waitFor(() => expect(screen.getByText(/El código caducó/)).toBeTruthy());
  });
});
