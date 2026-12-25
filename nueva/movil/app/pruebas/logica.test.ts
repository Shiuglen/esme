import muestra from "../src/datos/muestra.json";
import { clienteDeMuestra } from "../src/datos/demo";
import { aprobacionesPendientes, Mando, tareasConRecibo, tareasVivas } from "../src/logica/mando";
import { decisionesPendientes, describirAprobacion, dinero, fraseDeHerramienta, fraseDelSello, ficheros, hace, leerParche, nombreCarpeta, nombresDeCarpetas, pasosOcultos, respuestasEsperadas, tareasTrabajando, textoDeAplicar } from "../src/logica/palabras";
import { desdeResumen, plegar, plegarTodos } from "../src/logica/plegar";
import type { EventoMovil } from "../src/datos/cliente";

const grabada = (et: string) => (muestra as any).tareas.find((t: any) => t.etiqueta === et);
const tarea = (et: string) => { const g = grabada(et); return plegarTodos(desdeResumen(g.resumen), g.eventos as EventoMovil[]); };

describe("palabras de calle", () => {
  it("frases de pasos", () => {
    expect(fraseDeHerramienta("leer", { ruta: "src/a/LEEME.md" }).titulo).toBe("Lee LEEME.md");
    expect(fraseDeHerramienta("escribir", { path: "x/NOTA.md" })).toMatchObject({ clase: "escribe", titulo: "Escribe NOTA.md" });
    expect(fraseDeHerramienta("ejecutar", { command: "ls" })).toMatchObject({ clase: "ejecuta", titulo: "Ejecuta una orden", detalle: "ls" });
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

describe("concordancias con 0, 1 y 2", () => {
  const listo = (t: string) => {
    expect(t).not.toMatch(/\b1 (ficheros|tareas|pasos|respuestas|resultados|comprobaciones|veces)\b/);
    expect(t).not.toMatch(/\b(0|[2-9]) (fichero|tarea|paso|respuesta|resultado|comprobación|vez)\b/);
    expect(t).not.toMatch(/\blas 1\b/);
  };
  it.each([0, 1, 2])("con %i", (n) => {
    const pasan = Array.from({ length: n }, () => ({ paso: true }));
    const fallan = Array.from({ length: n }, () => ({ paso: false }));
    const textos = [
      ficheros(n), tareasTrabajando(n), respuestasEsperadas(n), pasosOcultos(n), decisionesPendientes(n),
      textoDeAplicar("comprobado", n), textoDeAplicar("no-paso", n), textoDeAplicar("sin-comprobar", n),
      fraseDelSello("comprobado", pasan), fraseDelSello("no-paso", fallan), fraseDelSello("sin-comprobar", []),
      fraseDelSello("no-paso", [...pasan, ...fallan]),
    ];
    for (const t of textos) listo(t);
    const aplicar = textoDeAplicar("comprobado", n);
    if (n === 1) expect(aplicar).toMatch(/pasará /); else expect(aplicar).not.toMatch(/pasará /);
    if (n >= 2) expect(aplicar).toMatch(/pasarán /);
  });
  it("las frases exactas", () => {
    expect(textoDeAplicar("comprobado", 1)).toBe("Esto pasó la comprobación. El fichero pasará a tu carpeta real, en tu ordenador.");
    expect(textoDeAplicar("no-paso", 2)).toBe("Ojo: la comprobación no pasó. Los 2 ficheros pasarán a tu carpeta real, en tu ordenador.");
    expect(textoDeAplicar("sin-comprobar", 0)).toMatch(/ningún fichero/);
    expect(ficheros(1)).toBe("1 fichero");
    expect(ficheros(2)).toBe("2 ficheros");
    expect(tareasTrabajando(1)).toBe("1 tarea trabajando en tu ordenador");
    expect(tareasTrabajando(2)).toBe("2 tareas trabajando en tu ordenador");
    expect(fraseDelSello("comprobado", [{ paso: true }])).toBe("Una orden de tu proyecto lo comprobó y pasó.");
    expect(fraseDelSello("comprobado", [{ paso: true }, { paso: true }])).toMatch(/2 comprobaciones.*pasaron todas/);
    expect(fraseDelSello("no-paso", [{ paso: false }])).toBe("Una orden de tu proyecto lo comprobó y no pasó.");
    expect(fraseDelSello("no-paso", [{ paso: true }, { paso: false }])).toMatch(/2 comprobaciones.*1 falló/);
  });
});

describe("lo que se ve de un paso", () => {
  it("el título es llano y la orden solo va en el detalle", () => {
    const t = tarea("en-marcha");
    const paso = t.pasos.find((p) => p.clase === "ejecuta")!;
    expect(paso.titulo).toBe("Ejecuta una orden");
    expect(paso.detalle).toMatch(/sleep 30/);
    for (const x of ["comprobada", "esperando", "en-marcha"]) for (const p of tarea(x).pasos) expect(p.titulo).not.toMatch(/sleep|echo|Usa una herramienta \(/);
  });
  it("lo que contesta la herramienta (en inglés) no está en el título ni en el detalle: va aparte", () => {
    const t = tarea("comprobada");
    const p = t.pasos.find((x) => x.clase === "escribe")!;
    expect(p.salida).toMatch(/Successfully/);
    for (const x of t.pasos) { expect(x.titulo).not.toMatch(/Successfully|wrote/); expect(x.detalle ?? "").not.toMatch(/Successfully|wrote/); }
  });
  it("una herramienta rara no enseña su nombre interno en el título", () => {
    const f = fraseDeHerramienta("mcp__x__borrar_todo", { ruta: "a" });
    expect(f.titulo).not.toMatch(/mcp|x__/);
    expect(f.detalle).toMatch(/mcp__x__borrar_todo/);
  });
  it("la voz es una sola: nada en primera persona en los títulos de los pasos", () => {
    for (const x of ["comprobada", "esperando", "en-marcha"]) for (const p of tarea(x).pasos.filter((q) => q.clase !== "dice")) expect(p.titulo).not.toMatch(/\b(Voy|Estoy|Escribí|Leí)\b|se pone con ello/);
  });
});

describe("carpetas y cambios en llano", () => {
  it("solo el nombre de la carpeta, y se distinguen las repetidas", () => {
    expect(nombreCarpeta("/home/ana/proyectos/mi-web")).toBe("mi-web");
    expect(nombreCarpeta("C:\\Users\\ana\\web")).toBe("web");
    expect(nombresDeCarpetas(["/a/web", "/b/web", "/a/notas"])).toEqual(["a/web", "b/web", "notas"]);
  });
  it("un parche se lee como antes y después", () => {
    const c = leerParche("diff --git a/x.md b/x.md\nindex 1..2 100644\n--- a/x.md\n+++ b/x.md\n@@ -1,2 +1,2 @@\n uno\n-dos\n--- tres\n+dos y medio\n");
    expect(c).toEqual([{ ruta: "x.md", nuevo: false, borrado: false, quitadas: ["dos", "-- tres"], añadidas: ["dos y medio"] }]);
    const n = leerParche("diff --git a/N.md b/N.md\nnew file mode 100644\nindex 0..8 \n--- /dev/null\n+++ b/N.md\n@@ -0,0 +1 @@\n+hola\n");
    expect(n[0]).toMatchObject({ nuevo: true, añadidas: ["hola"], quitadas: [] });
  });
});

describe("la muestra es variada y coherente", () => {
  it("cada recibo habla de su propio fichero", async () => {
    const c = clienteDeMuestra();
    const l = await c.lista();
    const finales = new Set<string>();
    for (const r of l.sesiones.filter((x) => x.copiaPendiente && x.estado !== "en-marcha")) {
      const d = await c.diferencia(r.id);
      finales.add(d.archivos[0]!.ruta);
    }
    expect(finales.size).toBe(3);
  });
});

describe("el reloj", () => {
  it("la pantalla principal no tiene un temporizador propio que la redibuje entera", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fuente = require("node:fs").readFileSync(require("node:path").join(process.cwd(), "src", "Aplicacion.tsx"), "utf8") as string;
    expect(fuente).not.toMatch(/setInterval|setAhora/);
  });
});
