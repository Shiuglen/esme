// De punta a punta: el cliente móvil de verdad contra el puente y el harness de verdad (modo --falso), y encima de todo eso el
// almacén de la app (`Mando`), que es el que usan las cuatro pantallas. Lo que se comprueba es lo que enseñarían.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { aprobacionesPendientes, Mando, tareasConRecibo, tareasVivas } from "../src/logica/mando.js";
import { alAcabar, esperar, harnessFalso, proyecto, telefono } from "./ayudas-app.js";
import { conectar, type ClienteMovil, type Emparejamiento } from "../../puente/src/cliente-movil.js";
import { crearSocketWs } from "../../puente/pruebas/ayudas/ayudas.js";

let cliente: ClienteMovil;
let emparejamiento: Emparejamiento;
let mando: Mando;
let carpetaOk: string, carpetaMal: string, carpetaSin: string;

beforeAll(async () => {
  const harness = await harnessFalso({ verificar: true, plazoAprobacionS: 120 });
  carpetaOk = proyecto("esme-ok-", "test -f NOTA-ESME.md\n");
  carpetaMal = proyecto("esme-mal-", "test -f NO-EXISTE.md\n");
  carpetaSin = proyecto("esme-sin-");
  const t = await telefono(harness, [carpetaOk, carpetaMal, carpetaSin]);
  cliente = t.cliente;
  emparejamiento = t.emparejamiento;
  mando = new Mando();
  await mando.adoptar(cliente);
  alAcabar(() => mando.soltar());
});

const esperarTarea = (id: string, f: (t: ReturnType<Mando["leer"]>["tareas"][string]) => boolean, que: string) =>
  esperar(() => { const t = mando.leer().tareas[id]; return !!t && f(t); }, 60_000, que);

describe("la app, con el cliente y el harness de verdad", () => {
  it("una tarea comprobada: pasos en llano, sello «comprobado», ficheros y aplicar", async () => {
    const r = await cliente.crearSesion({ carpeta: carpetaOk, tarea: "Escribe una nota con lo que hiciste", modelo: "falso:nota" });
    await mando.seguir(r.sesion);
    await esperarTarea(r.sesion, (t) => t.estado === "terminada" && !!t.recibo && !!t.veredicto, "que termine, con recibo y veredicto");
    const t = mando.leer().tareas[r.sesion]!;
    expect(t.pasos.some((p) => p.clase === "escribe" && /NOTA-ESME\.md/.test(p.titulo))).toBe(true);
    expect(t.pasos.some((p) => p.clase === "fin")).toBe(true);
    expect(t.veredicto?.sello).toBe("comprobado");
    expect(t.veredicto?.comprobaciones[0]?.origen).toBe(".esme/verificar");
    expect(t.recibo?.resultado).toBe("completado");
    expect(t.pendientes).toEqual([]);
    await esperar(() => !!mando.leer().tareas[r.sesion]?.copiaPendiente, 15_000, "copia pendiente");
    expect(tareasConRecibo(mando.leer()).map((x) => x.id)).toContain(r.sesion);
    expect(tareasVivas(mando.leer()).map((x) => x.id)).not.toContain(r.sesion);
    // ningún texto técnico en lo que se ve
    const visible = JSON.stringify(t.pasos.map((p) => p.titulo));
    expect(visible).not.toMatch(/herramienta\.|jsonrpc|JSON-RPC|MCP|token/i);

    await mando.cargarDiferencia(r.sesion);
    const d = mando.leer().diferencias[r.sesion]!;
    expect(d.archivos).toEqual([{ ruta: "NOTA-ESME.md", tipo: "anadido" }]);
    expect(d.parche).toContain("+Tarea: Escribe una nota con lo que hiciste");
    expect(existsSync(path.join(carpetaOk, "NOTA-ESME.md"))).toBe(false);
    await mando.aplicar(r.sesion);
    expect(existsSync(path.join(carpetaOk, "NOTA-ESME.md"))).toBe(true);
    expect(readFileSync(path.join(carpetaOk, "NOTA-ESME.md"), "utf8")).toContain("Escribe una nota");
    expect(mando.leer().tareas[r.sesion]).toMatchObject({ estado: "aplicada", copiaPendiente: false });
  });

  it("una tarea cuya comprobación falla: sello «no pasó»; y sin comprobación: «sin comprobar»", async () => {
    const a = await cliente.crearSesion({ carpeta: carpetaMal, tarea: "Escribe otra nota", modelo: "falso:nota" });
    const b = await cliente.crearSesion({ carpeta: carpetaSin, tarea: "Y una más", modelo: "falso:nota" });
    await Promise.all([mando.seguir(a.sesion), mando.seguir(b.sesion)]);
    await esperarTarea(a.sesion, (t) => !!t.veredicto && t.estado === "terminada", "veredicto de la fallida");
    await esperarTarea(b.sesion, (t) => t.estado === "terminada" && !!t.recibo, "la sin comprobación");
    expect(mando.leer().tareas[a.sesion]!.veredicto?.sello).toBe("no-paso");
    expect(["sin-comprobar", undefined]).toContain(mando.leer().tareas[b.sesion]!.veredicto?.sello);
    await mando.descartar(a.sesion);
    expect(mando.leer().tareas[a.sesion]!.estado).toBe("descartada");
  });

  it("lanzar desde la caja de «En marcha»: la tarea aparece, trabaja y acaba con recibo", async () => {
    const id = await mando.lanzar(carpetaSin, "Una nota rápida desde la caja");
    expect(mando.leer().tareas[id]).toMatchObject({ titulo: "Una nota rápida desde la caja", carpeta: carpetaSin });
    await esperarTarea(id, (t) => t.estado === "terminada" && !!t.recibo, "que termine la lanzada");
    expect(mando.leer().tareas[id]!.pasos.length).toBeGreaterThan(1);
  });

  it("falso:fuera: pide permiso, se explica en llano y «No» / «Permitir una vez» se envían", async () => {
    const r1 = await cliente.crearSesion({ carpeta: carpetaSin, tarea: "Prueba por fuera", modelo: "falso:fuera" });
    await mando.seguir(r1.sesion);
    await esperar(() => aprobacionesPendientes(mando.leer()).some((a) => a.sesion === r1.sesion), 60_000, "la aprobación");
    const a = aprobacionesPendientes(mando.leer()).find((x) => x.sesion === r1.sesion)!;
    expect(a.que).toBe("Quiere ejecutar una orden en tu ordenador");
    expect(a.literal).toMatch(/echo escapado/);
    expect(a.consecuencia).toMatch(/copia de tu carpeta|directamente|Solo mira/);
    expect(JSON.stringify(a)).not.toMatch(/jsonrpc|MCP|token/i);
    const paso = mando.leer().tareas[r1.sesion]!.pasos.find((p) => p.estado === "esperando");
    expect(paso?.clase).toBe("ejecuta");
    await mando.responder(a, false);
    await esperar(() => !aprobacionesPendientes(mando.leer()).some((x) => x.id === a.id), 30_000, "que se resuelva");
    const t = mando.leer().tareas[r1.sesion]!;
    expect(t.pasos.some((p) => p.estado === "fallo" && /no/i.test(p.detalle ?? ""))).toBe(true);

    const r2 = await cliente.crearSesion({ carpeta: carpetaSin, tarea: "Prueba por fuera otra vez", modelo: "falso:fuera" });
    await mando.seguir(r2.sesion);
    await esperar(() => aprobacionesPendientes(mando.leer()).some((x) => x.sesion === r2.sesion), 60_000, "la segunda aprobación");
    const b = aprobacionesPendientes(mando.leer()).find((x) => x.sesion === r2.sesion)!;
    await mando.responder(b, true);
    await esperar(() => !aprobacionesPendientes(mando.leer()).some((x) => x.id === b.id), 30_000, "que se resuelva la segunda");
    await esperarTarea(r2.sesion, (x) => x.estado !== "en-marcha" && x.estado !== "creando", "que acabe");
  });

  it("al empezar de cero, la lista y los eventos pasados se recuperan (otra instancia del almacén)", async () => {
    // Un teléfono que abre la app de nuevo: cliente nuevo, con el mismo enlace guardado.
    const nuevo = await conectar(emparejamiento, { crearSocket: crearSocketWs, esperaInicialMs: 30 });
    alAcabar(() => nuevo.cerrar());
    const otro = new Mando();
    await otro.adoptar(nuevo);
    await esperar(() => Object.values(otro.leer().tareas).filter((t) => t.completa && t.ultimoSeq > 0).length >= 3, 30_000, "recuperar tareas");
    const ids = Object.keys(mando.leer().tareas);
    expect(Object.keys(otro.leer().tareas).sort()).toEqual(ids.sort());
    for (const id of ids) {
      const x = mando.leer().tareas[id]!, y = otro.leer().tareas[id]!;
      expect({ estado: y.estado, titulo: y.titulo, pasos: y.pasos.map((p) => p.titulo) }).toEqual({ estado: x.estado, titulo: x.titulo, pasos: x.pasos.map((p) => p.titulo) });
    }
  });
});
