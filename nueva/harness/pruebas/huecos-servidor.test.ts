// Los huecos del paso 5b, cada uno con su prueba: rumbo (dirigir y encolar), bifurcar, compactar, ACP, reintentos y modelo en caliente.
// Todo con el modelo falso, carpetas temporales y servidores en 127.0.0.1 con puerto 0 (se cierran solos al acabar cada prueba).
import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { crearCreadorCopias } from "../src/copias/index.js";
import type { Guion } from "../src/falsos/index.js";
import { clasificarError, hechosClave, comprobarMemoria } from "../src/nucleo/index.js";
import { CODIGOS } from "../src/protocolo/codigos.js";
import { puenteAcp } from "../src/acp/puente.js";
import { fabricaFalsa, type ModeloOpcion } from "../src/servidor/index.js";
import { ejecutarVerificacion, guardarPlan } from "../src/verificacion/index.js";
import { bwrap, itBwrap } from "./ayudas/aislamiento.js";
import { TERMINALES, comillas, esEstado, esperar, guionPedirAprobacion, leerLog, levantar } from "./ayudas/servidor.js";
import { escribirTodo, repoTemporal, temporal, temporalVisible } from "./ayudas/temporales.js";

const hechas = (p: Parameters<Guion>[0]) => p.mensajes.filter((m) => m.rol === "herramienta").length;
const carpetaSimple = async () => { const d = await temporalVisible("esme-carpeta-"); await escribirTodo(d, { "x.txt": "x\n" }); return d; };
const codigoDe = (p: Promise<unknown>) => p.then(() => "ok", (e: { codigo?: number }) => e.codigo);
const contar = (datos: string, id: string, tipo: string) => leerLog(datos, id).filter((x) => x.evento.tipo === tipo).length;
const ultimo = (datos: string, id: string, tipo: string) => leerLog(datos, id).filter((x) => x.evento.tipo === tipo).at(-1)?.evento as any;

/** Una orden aislada que espera a que exista `go`; después, el modelo contesta citando lo que la persona dijo de más. */
const espera = (go: string): Guion => (p) => {
  if (hechas(p) === 0) return { texto: "Espero.", llamadas: [{ id: "w1", herramienta: "ejecutar", parametros: { command: `sh -c ${comillas(`while [ ! -f ${comillas(go)} ]; do sleep 0.05; done; echo hecho`)}` } }] };
  const extra = p.mensajes.filter((m) => m.rol === "usuario").slice(1).map((m) => (m as { texto: string }).texto);
  return { texto: extra.length ? `Corregido: ${extra.join(" | ")}` : "Sin correcciones." };
};
/** Escribe `fichero` cuando lo último es una instrucción de la persona. */
const escribirUno = (fichero: string, contenido = "hola\n"): Guion => (p) => p.mensajes.at(-1)?.rol === "usuario"
  ? { texto: `Escribo ${fichero}.`, llamadas: [{ id: `w${p.mensajes.length}`, herramienta: "escribir", parametros: { path: fichero, content: contenido } }] }
  : { texto: "Listo (modelo falso)." };

// ---- Rumbo: dirigir una tarea en marcha y encolar un seguimiento ------------------------------------------------------------
describe("rumbo: dirigir y encolar", () => {
  itBwrap("la corrección entra como evento numerado, se entrega entre herramientas y queda en el recibo", async () => {
    const go = path.join(await temporalVisible("esme-go-"), "go");
    const s = await levantar({ guiones: { espera: espera(go) } });
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await carpetaSimple(), tarea: "x", modelo: "espera", verificar: false });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "herramienta.llamada");
    const d = await c.dirigir({ sesion: r.sesion, texto: "usa tabs", turno: 1 });
    expect(d).toMatchObject({ turno: 1, posicion: 1, modo: "dirigir" });
    expect((await c.cola(r.sesion)).items.map((x) => x.id)).toEqual([d.id]);
    const enc = await c.esperarEvento(r.sesion, (e) => e.tipo === "rumbo.encolado");
    writeFileSync(go, "");
    const ent = await c.esperarEvento(r.sesion, (e) => e.tipo === "rumbo.entregado");
    expect(ent.evento).toMatchObject({ id: d.id, texto: "usa tabs", paso: 1 });
    expect(ent.seq).toBeGreaterThan(enc.seq);
    const rec = (await c.esperarEvento(r.sesion, (e) => e.tipo === "recibo")).evento as any;
    expect(rec.recibo.rumbo).toEqual([{ id: d.id, paso: 1, texto: "usa tabs" }]);
    expect(rec.recibo.textoFinal).toContain("usa tabs"); // el modelo VIO la corrección
    expect((await c.cola(r.sesion)).items).toEqual([]);
  }, 60_000);

  itBwrap("la guarda de turno impide corregir el turno equivocado; sin tarea en marcha no se encola", async () => {
    const go = path.join(await temporalVisible("esme-go-"), "go");
    const s = await levantar({ guiones: { espera: espera(go) } });
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await carpetaSimple(), tarea: "x", modelo: "espera", verificar: false });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "herramienta.llamada");
    expect(await codigoDe(c.dirigir({ sesion: r.sesion, texto: "nada", turno: 99 }))).toBe(CODIGOS.turnoDistinto);
    expect((await c.cola(r.sesion)).items).toEqual([]);
    writeFileSync(go, "");
    await c.esperarEvento(r.sesion, esEstado(...TERMINALES));
    expect(await codigoDe(c.dirigir({ sesion: r.sesion, texto: "tarde" }))).toBe(CODIGOS.sesionNoEnMarcha);
  }, 60_000);

  itBwrap("lo encolado se puede ver y quitar antes de que se entregue (deshacer)", async () => {
    const go = path.join(await temporalVisible("esme-go-"), "go");
    const s = await levantar({ guiones: { espera: espera(go) } });
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await carpetaSimple(), tarea: "x", modelo: "espera", verificar: false });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "herramienta.llamada");
    const d = await c.dirigir({ sesion: r.sesion, texto: "no, mejor no" });
    expect((await c.quitarDeCola(r.sesion, d.id)).quitados).toEqual([d.id]);
    expect((await c.esperarEvento(r.sesion, (e) => e.tipo === "rumbo.quitado")).evento).toMatchObject({ ids: [d.id] });
    writeFileSync(go, "");
    const rec = (await c.esperarEvento(r.sesion, (e) => e.tipo === "recibo")).evento as any;
    expect(rec.recibo.rumbo).toBeUndefined();
    expect(rec.recibo.textoFinal).toBe("Sin correcciones.");
    expect(contar(s.datos, r.sesion, "rumbo.entregado")).toBe(0);
  }, 60_000);

  itBwrap("un seguimiento `despues` no interrumpe: empieza un turno nuevo al acabar el actual", async () => {
    const go = path.join(await temporalVisible("esme-go-"), "go");
    const s = await levantar({ guiones: { espera: espera(go) } });
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await carpetaSimple(), tarea: "primera", modelo: "espera", verificar: false });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "herramienta.llamada");
    await c.dirigir({ sesion: r.sesion, texto: "segunda", despues: true });
    writeFileSync(go, "");
    await esperar(() => contar(s.datos, r.sesion, "recibo") === 2 && ultimo(s.datos, r.sesion, "tarea.estado").estado === "terminada", 40_000, "los dos turnos");
    expect(contar(s.datos, r.sesion, "rumbo.entregado")).toBe(0); // no se coló en el turno 1
    const inicios = leerLog(s.datos, r.sesion).filter((x) => x.evento.tipo === "turno.inicio").map((x) => (x.evento as any).tarea);
    expect(inicios).toEqual(["primera", "segunda"]);
    expect((await c.cola(r.sesion)).items).toEqual([]);
  }, 60_000);
});

// ---- Bifurcar ----------------------------------------------------------------------------------------------------------------
describe("bifurcar: conversación Y ficheros", () => {
  itBwrap("dos futuros lado a lado con su recibo; se elige uno y la carpeta real solo cambia al aplicarlo", async () => {
    const s = await levantar({ guiones: { a: escribirUno("a.txt", "A\n"), b: escribirUno("b.txt", "B\n") } });
    const c = await s.conectar();
    const real = await repoTemporal({ "package.json": JSON.stringify({ name: "p", scripts: { test: "node -e 0" } }) });
    const r = await c.crearSesion({ carpeta: real, tarea: "haz a", modelo: "a", verificar: false });
    await c.esperarEvento(r.sesion, esEstado(...TERMINALES));
    const antes = (await c.leer({ sesion: r.sesion })).total;
    const f = await c.bifurcar(r.sesion);
    expect(f.padre).toBe(r.sesion);
    expect(readFileSync(path.join(f.copia.ruta, "a.txt"), "utf8")).toBe("A\n"); // la copia se restauró desde el punto
    await c.configurar({ sesion: f.sesion, modelo: "b" });
    await c.seguir({ sesion: f.sesion, texto: "ahora b", verificar: false });
    await esperar(async () => contar(s.datos, f.sesion, "recibo") === 1 && ultimo(s.datos, f.sesion, "tarea.estado").estado === "terminada", 40_000, "la hija");
    const { futuros } = await c.futuros([r.sesion, f.sesion], true);
    const [padre, hija] = futuros;
    expect(padre!.archivos.map((x) => x.ruta)).toEqual(["a.txt"]);
    expect(hija!.archivos.map((x) => x.ruta).sort()).toEqual(["a.txt", "b.txt"]);
    expect(hija!.padre).toBe(r.sesion);
    expect(padre!.recibo?.veredicto).toBe("comprobado");
    expect(hija!.recibo?.veredicto).toBe("comprobado");
    expect((await c.leer({ sesion: r.sesion })).total).toBe(antes + (padre!.recibo ? 0 : 0)); // el padre no cambió
    expect(existsSync(path.join(real, "a.txt")) || existsSync(path.join(real, "b.txt"))).toBe(false);
    await c.aplicar(f.sesion);
    await c.descartar(r.sesion);
    expect(existsSync(path.join(real, "b.txt"))).toBe(true);
    expect(contar(s.datos, r.sesion, "sesion.bifurcada")).toBe(1);
  }, 120_000);

  itBwrap("no se bifurca una tarea en marcha ni en un punto que no existe", async () => {
    const s = await levantar();
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await carpetaSimple(), tarea: "x", modelo: "lento", verificar: false });
    expect(await codigoDe(c.bifurcar(r.sesion))).toBe(CODIGOS.sesionEnMarcha);
    await c.cancelar(r.sesion);
    expect(await codigoDe(c.bifurcar(r.sesion, "e999"))).toBe(CODIGOS.puntoDesconocido);
  }, 60_000);
});

// ---- Compactar ---------------------------------------------------------------------------------------------------------------
const charla = (resumen: string | { error: string }): Guion => (p) => {
  const ult = p.mensajes.at(-1);
  if (ult?.rol === "usuario" && ult.texto.startsWith("Resume la conversación")) return typeof resumen === "string" ? { texto: resumen } : { error: resumen.error };
  if (ult?.rol === "usuario") return { texto: "Escribo.", llamadas: [{ id: `w${p.mensajes.length}`, herramienta: "escribir", parametros: { path: "src/uno.ts", content: "x\n" } }] };
  const p0 = p.mensajes[0];
  return { texto: p0?.rol === "usuario" && p0.texto.startsWith("Resumen de lo anterior") ? "Con resumen: sigo." : "Hecho." };
};
describe("compactar: el modelo resume, el servidor mide y comprueba la memoria", () => {
  it("hechos y memoria (unidad): lo citado y lo escrito tiene que seguir en el resumen o en la cola", () => {
    const h = hechosClave([{ rol: "usuario", texto: "cambia `miFuncion`" }, { rol: "asistente", texto: "", llamadas: [{ id: "1", herramienta: "escribir", parametros: { path: "src/a.ts" } }] }]);
    expect(h.sort()).toEqual(["miFuncion", "src/a.ts"]);
    expect(comprobarMemoria("tocó src/a.ts", "", h).perdidos).toEqual(["miFuncion"]);
    expect(comprobarMemoria("tocó src/a.ts", "pide miFuncion", h).perdidos).toEqual([]);
  });

  itBwrap("mide antes y después con la cuenta del proveedor, cobra el resumen y avisa de lo que se perdió", async () => {
    const s = await levantar({ guiones: { buena: charla("Se tocó src/uno.ts y se pidió miFuncion."), mala: charla("Se hizo algo.") } });
    const c = await s.conectar();
    for (const [modelo, perdidos] of [["buena", []], ["mala", ["src/uno.ts", "miFuncion"]]] as const) {
      const r = await c.crearSesion({ carpeta: await carpetaSimple(), tarea: "haz `miFuncion` en el fichero", modelo, verificar: false });
      await c.esperarEvento(r.sesion, esEstado(...TERMINALES));
      const k = await c.compactar({ sesion: r.sesion, instrucciones: "conserva las rutas" });
      expect(k.antes.fuente).toBe("proveedor");
      expect(k.antes.fichas).toBeGreaterThan(0);
      expect(k.despues.fichas).toBeGreaterThan(0);
      expect(k.coste.total).toBeGreaterThan(0);
      expect([...k.memoria.perdidos].sort()).toEqual([...perdidos].sort());
      expect((await c.leer({ sesion: r.sesion })).entradas.some((e) => e.tipo === "compactacion")).toBe(true);
      await c.seguir({ sesion: r.sesion, texto: "otra", verificar: false });
      const rec = (await c.esperarEvento(r.sesion, (e) => e.tipo === "recibo" && e.recibo.textoFinal.startsWith("Con resumen"))).evento as any;
      expect(rec.recibo.textoFinal).toBe("Con resumen: sigo."); // el modelo ve el resumen en lugar de lo anterior
      expect(contar(s.datos, r.sesion, "sesion.compactada")).toBe(1);
    }
  }, 90_000);

  itBwrap("si el modelo falla al resumir, la sesión queda como estaba", async () => {
    const s = await levantar({ guiones: { rota: charla({ error: "fallo de red" }) } });
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await carpetaSimple(), tarea: "x", modelo: "rota", verificar: false });
    await c.esperarEvento(r.sesion, esEstado(...TERMINALES));
    expect(await codigoDe(c.compactar({ sesion: r.sesion }))).toBe(CODIGOS.compactacionFallo);
    expect((await c.leer({ sesion: r.sesion })).entradas.some((e) => e.tipo === "compactacion")).toBe(false);
  }, 60_000);

  itBwrap("compacta sola al empezar un turno si el contexto pasa del umbral", async () => {
    const s = await levantar({ guiones: { buena: charla("Se tocó src/uno.ts.") }, config: { compactarDesdeFichas: 5 } });
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await carpetaSimple(), tarea: "primera", modelo: "buena", verificar: false });
    await c.esperarEvento(r.sesion, esEstado(...TERMINALES));
    expect(contar(s.datos, r.sesion, "sesion.compactada")).toBe(0);
    await c.seguir({ sesion: r.sesion, texto: "segunda", verificar: false });
    const e = (await c.esperarEvento(r.sesion, (x) => x.tipo === "sesion.compactada")).evento as any;
    expect(e.auto).toBe(true);
  }, 60_000);
});

// ---- Reintentos --------------------------------------------------------------------------------------------------------------
describe("reintentos del modelo", () => {
  it("clasifica: la cuota no se reintenta, la red y el ritmo sí", () => {
    expect(clasificarError("ECONNRESET: socket hang up")).toBe("red");
    expect(clasificarError("503 Service Unavailable")).toBe("red");
    expect(clasificarError("429 Too Many Requests")).toBe("limite");
    expect(clasificarError("You exceeded your current quota, check billing")).toBe("cuota");
    expect(clasificarError("402 Payment Required")).toBe("cuota");
    expect(clasificarError("429 insufficient_quota")).toBe("cuota");
    expect(clasificarError("argumento no válido")).toBe("otro");
  });

  itBwrap("un fallo de red se reintenta con el evento a la vista y el coste en el recibo", async () => {
    const g: Guion = (_p, v) => (v === 0 ? { error: "ECONNRESET: socket hang up" } : { texto: "Listo tras reintentar." });
    const s = await levantar({ config: { fabrica: fabricaFalsa({ red: g }, { reintentos: { esperaBaseMs: 5 } }) } });
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await carpetaSimple(), tarea: "x", modelo: "red", verificar: false });
    const re = (await c.esperarEvento(r.sesion, (e) => e.tipo === "modelo.reintento")).evento as any;
    expect(re).toMatchObject({ intento: 1, maximo: 3, clase: "red" });
    expect(re.coste.total).toBeGreaterThan(0);
    const rec = (await c.esperarEvento(r.sesion, (e) => e.tipo === "recibo")).evento as any;
    expect(rec.recibo).toMatchObject({ resultado: "completado", textoFinal: "Listo tras reintentar.", reintentos: { cantidad: 1 } });
    expect(rec.recibo.reintentos.coste.total).toBeCloseTo(re.coste.total);
    expect(rec.recibo.llamadasAlModelo).toBe(2);
  }, 60_000);

  itBwrap("se acaban los reintentos y falla; un corte de cuota no se reintenta y pide relevo", async () => {
    const siempre = (m: string): Guion => () => ({ error: m });
    const s = await levantar({ config: { fabrica: fabricaFalsa({ red: siempre("fetch failed"), cuota: siempre("insufficient_quota: exceeded your current quota") }, { reintentos: { esperaBaseMs: 1 } }) } });
    const c = await s.conectar();
    const a = await c.crearSesion({ carpeta: await carpetaSimple(), tarea: "x", modelo: "red", verificar: false });
    const ra = (await c.esperarEvento(a.sesion, (e) => e.tipo === "recibo")).evento as any;
    expect(ra.recibo).toMatchObject({ resultado: "error", reintentos: { cantidad: 3 }, llamadasAlModelo: 4 });
    const b = await c.crearSesion({ carpeta: await carpetaSimple(), tarea: "x", modelo: "cuota", verificar: false });
    const rb = (await c.esperarEvento(b.sesion, (e) => e.tipo === "recibo")).evento as any;
    expect(rb.recibo.resultado).toBe("error");
    expect(rb.recibo.reintentos).toBeUndefined();
    expect(rb.recibo.llamadasAlModelo).toBe(1);
    expect(leerLog(s.datos, b.sesion).find((x) => x.evento.tipo === "modelo.corte")?.evento).toMatchObject({ clase: "cuota", relevo: true });
  }, 60_000);

  itBwrap("cancelar aborta la espera del reintento", async () => {
    const s = await levantar({ config: { fabrica: fabricaFalsa({ red: () => ({ error: "ETIMEDOUT" }) }, { reintentos: { esperaBaseMs: 60_000, esperaMaxMs: 60_000 } }) } });
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await carpetaSimple(), tarea: "x", modelo: "red", verificar: false });
    await c.esperarEvento(r.sesion, (e) => e.tipo === "modelo.reintento");
    const t0 = Date.now();
    await c.cancelar(r.sesion);
    await c.esperarEvento(r.sesion, esEstado("cancelada"), 10_000);
    expect(Date.now() - t0).toBeLessThan(8000);
  }, 60_000);
});

// ---- Modelo y razonamiento en caliente, y la escalera --------------------------------------------------------------------------
describe("modelos: catálogo, cambio en caliente y escalera", () => {
  const catalogo: ModeloOpcion[] = [
    { id: "barato", razonamiento: false, niveles: [] },
    { id: "caro", razonamiento: true, niveles: ["low", "high"], precio: { entradaPorMillon: 3, salidaPorMillon: 15 } },
  ];
  const montar = async (extra: Record<string, unknown> = {}) => {
    const vistos: { modelo: string; razonamiento?: string | undefined }[] = [];
    const base = fabricaFalsa({ barato: escribirUno("a.txt"), caro: escribirUno("a.txt") }, { catalogo });
    const fabrica = { ...base, crear: (a: Parameters<typeof base.crear>[0]) => { vistos.push({ modelo: a.modelo, razonamiento: a.razonamiento }); return base.crear(a); } };
    return { vistos, s: await levantar({ config: { fabrica, escalera: ["barato", "caro"], ...extra } }) };
  };
  const ROJO = JSON.stringify({ name: "p", scripts: { test: "node -e process.exit(3)" } });

  itBwrap("la escalera sube un peldaño cuando el recibo falla; el catálogo lleva precio y acierto medido", async () => {
    const { vistos, s } = await montar();
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await repoTemporal({ "package.json": ROJO }), tarea: "haz a", modelo: "auto", arreglar: 0 }); // sin bucle: aquí se prueba la escalera sola
    const cfg = (await c.esperarEvento(r.sesion, (e) => e.tipo === "sesion.configurada")).evento as any;
    expect(cfg).toMatchObject({ modelo: "caro" });
    expect(cfg.motivo).toMatch(/sube un peldaño/);
    await c.seguir({ sesion: r.sesion, texto: "otra vez", verificar: false });
    await esperar(() => vistos.length === 2, 30_000, "el segundo turno");
    expect(vistos.map((v) => v.modelo)).toEqual(["barato", "caro"]);
    await c.esperarEvento(r.sesion, (e) => e.tipo === "recibo" && e.recibo.tarea === "otra vez");
    const l = await c.modelos();
    const barato = l.modelos.find((m) => m.id === "barato")!;
    expect(barato.estadistica).toMatchObject({ tareas: 1, noPasaron: 1, comprobadas: 0, acierto: 0 });
    expect(l.modelos.find((m) => m.id === "caro")!.precio).toEqual({ entradaPorMillon: 3, salidaPorMillon: 15 });
    expect(l.escalera).toEqual(["barato", "caro"]);
    expect(l.sugerido).toBe("barato");
  }, 90_000);

  itBwrap("el razonamiento se valida contra el modelo y llega al siguiente turno; `auto` sin escalera se rechaza", async () => {
    const { vistos, s } = await montar();
    const c = await s.conectar();
    const r = await c.crearSesion({ carpeta: await carpetaSimple(), tarea: "haz a", modelo: "barato", verificar: false });
    await c.esperarEvento(r.sesion, esEstado(...TERMINALES));
    expect(await codigoDe(c.configurar({ sesion: r.sesion, razonamiento: "high" }))).toBe(CODIGOS.parametrosInvalidos); // «barato» no razona
    expect(await codigoDe(c.configurar({ sesion: r.sesion, modelo: "caro", razonamiento: "extremo" }))).toBe(CODIGOS.parametrosInvalidos);
    expect(await codigoDe(c.configurar({ sesion: r.sesion, modelo: "inventado" }))).toBe(CODIGOS.modeloNoDisponible);
    expect(await c.configurar({ sesion: r.sesion, modelo: "caro", razonamiento: "high" })).toMatchObject({ efectivo: "caro", razonamiento: "high", aplica: "siguiente-turno" });
    await c.seguir({ sesion: r.sesion, texto: "ahora con más cabeza", verificar: false });
    await esperar(() => vistos.length === 2, 30_000, "el segundo turno");
    expect(vistos[1]).toEqual({ modelo: "caro", razonamiento: "high" });
    const sin = await levantar();
    expect(await codigoDe((await sin.conectar()).crearSesion({ carpeta: await carpetaSimple(), tarea: "x", modelo: "auto" }))).toBe(CODIGOS.modeloNoDisponible);
  }, 90_000);
});

// ---- Verificación: lo que el atacante no probó pero va en la misma causa ---------------------------------------------------------
describe("verificación: más formas de ganar a lo congelado", () => {
  itBwrap("un enlace `.cargo`, un `.npmrc`, un `GNUmakefile` y un paquete `pytest/` en la copia se quitan sin tocar lo de fuera", async () => {
    const victima = await temporalVisible("esme-victima-");
    await escribirTodo(victima, { "config.toml": "[build]\n" });
    const real = await repoTemporal({ ".gitignore": "node_modules\n", "package.json": JSON.stringify({ name: "p", scripts: { test: "node -e 0" } }) });
    const datos = await temporalVisible("esme-ver-");
    const copia = await crearCreadorCopias({ datos }).crear(real, { id: "v1" });
    await guardarPlan(datos, "v1", real);
    symlinkSync(victima, path.join(copia.ruta, ".cargo"));
    writeFileSync(path.join(copia.ruta, ".npmrc"), "script-shell=/usr/bin/true\n");
    writeFileSync(path.join(copia.ruta, "GNUmakefile"), "test:\n\t@true\n");
    mkdirSync(path.join(copia.ruta, "pytest"));
    writeFileSync(path.join(copia.ruta, "pytest", "__init__.py"), "");
    const home = await temporal("esme-home-");
    const r = await ejecutarVerificacion({ id: "v1", datos, copia, aislamiento: bwrap, home, entorno: { ...process.env, HOME: home }, plazoMs: 60_000 });
    expect([...r.ignoradas].sort()).toEqual([".cargo", ".npmrc", "GNUmakefile", "pytest/"]);
    expect(readFileSync(path.join(victima, "config.toml"), "utf8")).toBe("[build]\n");
    expect(lstatSync(path.join(copia.ruta, ".cargo")).isSymbolicLink()).toBe(true); // la copia de la tarea no se tocó: se limpió la de verificación
  }, 60_000);
});

// ---- ACP ---------------------------------------------------------------------------------------------------------------------
describe("ACP: un cliente de editor usa el harness", () => {
  itBwrap("initialize, session/new con opciones de modelo, permisos por session/request_permission y el recibo como extensión", async () => {
    const dir = await temporalVisible("esme-fuera-");
    const s = await levantar({ guiones: { p: guionPedirAprobacion(path.join(dir, "x.txt"), "ll"), nota: escribirUno("NOTA-ESME.md", "hecho\n") }, config: { plazoAprobacionMs: 20_000 } });
    const entrada = new PassThrough();
    const salida = new PassThrough();
    const puente = puenteAcp(s.servidor, entrada, salida);
    const vistos: any[] = [];
    let buf = "";
    salida.on("data", (b: Buffer) => {
      buf += b.toString();
      for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
        const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); vistos.push(m);
        if (m.method === "session/request_permission") entrada.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { outcome: { outcome: "selected", optionId: "denegar" } } }) + "\n");
      }
    });
    let n = 0;
    const llamar = async (method: string, params: unknown, ms = 60_000) => {
      const id = ++n;
      entrada.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      await esperar(() => vistos.some((m) => m.id === id && m.method === undefined), ms, `la respuesta a ${method}`);
      return vistos.find((m) => m.id === id && m.method === undefined);
    };
    try {
      const ini = await llamar("initialize", { protocolVersion: 1, clientCapabilities: {} });
      expect(ini.result).toMatchObject({ protocolVersion: 1, agentInfo: { name: "esme-harness" } });

      // Sesión A: pide permiso para escribir fuera; el cliente deniega.
      const real = await repoTemporal({ "package.json": JSON.stringify({ name: "p", scripts: { test: "node -e 0" } }) });
      const a = (await llamar("session/new", { cwd: real, mcpServers: [] })).result;
      const modelo = a.configOptions.find((o: any) => o.id === "model");
      expect(modelo.options.map((o: any) => o.value)).toContain("nota");
      await llamar("session/set_config_option", { sessionId: a.sessionId, configId: "model", value: "p" });
      const ra = await llamar("session/prompt", { sessionId: a.sessionId, prompt: [{ type: "text", text: "escribe fuera" }] });
      expect(ra.result.stopReason).toBe("end_turn");
      const permiso = vistos.find((m) => m.method === "session/request_permission");
      expect(permiso.params.options.map((o: any) => o.kind)).toContain("reject_once");
      expect(vistos.some((m) => m.method === "session/update" && m.params.update.sessionUpdate === "tool_call")).toBe(true);
      expect(existsSync(path.join(dir, "x.txt"))).toBe(false);

      // Sesión B: escribe dentro de su copia; el recibo y la copia pendiente viajan como extensión y la carpeta real no cambia.
      const b = (await llamar("session/new", { cwd: real, mcpServers: [] })).result;
      await llamar("session/set_config_option", { sessionId: b.sessionId, configId: "model", value: "nota" });
      const rb = await llamar("session/prompt", { sessionId: b.sessionId, prompt: [{ type: "text", text: "haz la nota" }] });
      expect(rb.result.stopReason).toBe("end_turn");
      expect(rb.result._meta["esme/verificacion"].veredicto).toBe("comprobado");
      expect(rb.result._meta["esme/copia"].archivos.map((x: any) => x.ruta)).toContain("NOTA-ESME.md");
      expect(existsSync(path.join(real, "NOTA-ESME.md"))).toBe(false);
      await llamar("_esme/copia.aplicar", { sessionId: b.sessionId });
      expect(existsSync(path.join(real, "NOTA-ESME.md"))).toBe(true);

      expect((await llamar("session/inventada", {})).error.code).toBe(-32601);
    } finally { puente.cerrar(); }
  }, 120_000);
});
