import muestra from "../src/datos/muestra.json";
import { clienteDeMuestra } from "../src/datos/demo";
import { aprobacionesPendientes, Mando, tareasConRecibo, tareasVivas } from "../src/logica/mando";
import { dinero, describirAprobacion, fraseDeHerramienta, hace } from "../src/logica/palabras";
import { desdeResumen, plegar, plegarTodos } from "../src/logica/plegar";
import type { EventoMovil } from "../src/datos/cliente";

const grabada = (et: string) => (muestra as any).tareas.find((t: any) => t.etiqueta === et);
const tarea = (et: string) => { const g = grabada(et); return plegarTodos(desdeResumen(g.resumen), g.eventos as EventoMovil[]); };

describe("palabras de calle", () => {
  it("frases de pasos", () => {
    expect(fraseDeHerramienta("leer", { ruta: "src/a/LEEME.md" }).titulo).toBe("Lee LEEME.md");
    expect(fraseDeHerramienta("escribir", { path: "x/NOTA.md" })).toMatchObject({ clase: "escribe", titulo: "Escribe NOTA.md" });
    expect(fraseDeHerramienta("ejecutar", { command: "ls" })).toMatchObject({ clase: "ejecuta", detalle: "ls" });
    expect(fraseDeHerramienta("rara", {}).clase).toBe("otra");
  });
  it("una aprobación dice qué pide y qué pasa si dices que sí", () => {
    const d = describirAprobacion({ herramienta: "ejecutar", orden: "curl x", perfil: "escritura-en-copia", red: true, motivo: "«curl» usa la red" });
    expect(d.que).toBe("Quiere ejecutar una orden en tu ordenador");
    expect(d.consecuencia).toMatch(/copia de tu carpeta/);
    expect(d.consecuencia).toMatch(/internet/);
    expect(d.porQue).toBe("«curl» usa la red");
    expect(describirAprobacion({ herramienta: "x", perfil: "completo" }).consecuencia).toMatch(/directamente/);
  });
  it("cifras y tiempos", () => {
    expect(dinero(0.0002)).toBe("0,0002 US$");
    expect(dinero(1.5)).toBe("1,50 US$");
    expect(hace(0, 5 * 60_000)).toBe("hace 5 minutos");
    expect(hace(0, 1000)).toBe("ahora mismo");
  });
});

describe("plegar eventos reales del modelo falso", () => {
  it("tarea comprobada", () => {
    const t = tarea("comprobada");
    expect(t.estado).toBe("terminada");
    expect(t.veredicto?.sello).toBe("comprobado");
    expect(t.recibo?.resultado).toBe("completado");
    expect(t.pasos.map((p) => p.clase)).toContain("escribe");
    expect(t.pasos.every((p) => p.estado !== "en-curso")).toBe(true);
  });
  it("no pasó y sin comprobar", () => {
    expect(tarea("no-paso").veredicto?.sello).toBe("no-paso");
    expect(tarea("sin-comprobar").veredicto?.sello).toBe("sin-comprobar");
  });
  it("esperando permiso: una pendiente y el paso en «esperando»", () => {
    const t = tarea("esperando");
    expect(t.pendientes).toHaveLength(1);
    expect(t.pasos.find((p) => p.estado === "esperando")?.clase).toBe("ejecuta");
  });
  it("en marcha: el último paso sigue en curso", () => {
    const t = tarea("en-marcha");
    expect(t.estado).toBe("en-marcha");
    expect(t.pasos[t.pasos.length - 1]?.estado).toBe("en-curso");
  });
  it("un evento repetido o antiguo no cambia nada", () => {
    const g = grabada("comprobada");
    const t = tarea("comprobada");
    expect(plegar(t, g.eventos[3] as EventoMovil)).toBe(t);
    expect(plegarTodos(t, g.eventos as EventoMovil[])).toEqual(t);
  });
  it("responder «no» quita la pendiente y deja el paso como «no salió»", () => {
    const t = tarea("esperando");
    const a = t.pendientes[0]!;
    const e = { sesion: t.id, seq: t.ultimoSeq + 1, evento: { tipo: "aprobacion-respondida", id: a.id, idLlamada: a.idLlamada, respuesta: "denegar", origen: "persona", en: 1 } } as EventoMovil;
    const d = plegar(t, e);
    expect(d.pendientes).toEqual([]);
    expect(d.pasos.find((p) => p.id === a.idLlamada)?.estado).toBe("fallo");
  });
  it("nada de jerga en lo que se ve", () => {
    for (const et of ["comprobada", "esperando", "en-marcha"]) {
      const t = tarea(et);
      const visible = JSON.stringify([t.pasos.map((p) => p.titulo), t.pendientes.map((a) => [a.que, a.consecuencia])]);
      expect(visible).not.toMatch(/\bMCP\b|JSON-RPC|jsonrpc|token|servidor/i);
    }
  });
});

describe("el almacén con el ordenador de muestra", () => {
  it("reparte las tareas entre las tres pantallas", async () => {
    const m = new Mando();
    await m.adoptar(clienteDeMuestra());
    await new Promise((r) => setTimeout(r, 50));
    const v = m.leer();
    expect(aprobacionesPendientes(v)).toHaveLength(1);
    expect(tareasVivas(v)).toHaveLength(2);
    expect(tareasConRecibo(v)).toHaveLength(3);
    expect(tareasConRecibo(v).every((t) => t.copiaPendiente)).toBe(true);
    await m.soltar();
  });
  it("responder, aplicar y descartar cambian el estado", async () => {
    const m = new Mando();
    await m.adoptar(clienteDeMuestra());
    await new Promise((r) => setTimeout(r, 50));
    await m.responder(aprobacionesPendientes(m.leer())[0]!, false);
    await new Promise((r) => setTimeout(r, 200));
    expect(aprobacionesPendientes(m.leer())).toHaveLength(0);
    const id = tareasConRecibo(m.leer())[0]!.id;
    await m.cargarDiferencia(id);
    expect(m.leer().diferencias[id]?.archivos).toHaveLength(1);
    await m.aplicar(id);
    expect(m.leer().tareas[id]).toMatchObject({ estado: "aplicada", copiaPendiente: false });
    await m.soltar();
  });
});
