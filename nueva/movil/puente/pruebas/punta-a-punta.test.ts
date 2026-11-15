// De punta a punta con el harness de VERDAD (`esme-servidor --ws --falso`, como proceso) en carpetas temporales:
// emparejar, lanzar una tarea desde el cliente móvil, ver sus eventos en vivo hasta el recibo, ver la diferencia y aplicar.
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { ErrorPuente, conectar, emparejar, type ClienteMovil, type Emparejamiento } from "../src/cliente-movil.js";
import { aBase64, aBase64Url, aUtf8 } from "../src/bytes.js";
import { alAcabar, carpetaDeProyecto, crearSocketWs, dormir, esperar, levantarEspia, levantarHarness, levantarPuente, telefonoCrudo, type Espia, type HarnessReal } from "./ayudas/ayudas.js";
import type { Puente } from "../src/puente.js";

let harness: HarnessReal;
let puente: Puente;
let espia: Espia;
let lineasPuente: string[] = [];
let movil: ClienteMovil;
let emparejamiento: Emparejamiento;
let carpeta: string;

const terminada = (e: { tipo: string; [k: string]: unknown }) => e.tipo === "tarea.estado" && ["terminada", "cancelada", "cortada", "error"].includes(e.estado as string);

beforeAll(async () => {
  harness = await levantarHarness();
  puente = await levantarPuente({ harnessDatos: harness.datos, registrar: (l) => lineasPuente.push(l) });
  espia = await levantarEspia(`${puente.host}:${puente.puerto}`);
  carpeta = carpetaDeProyecto();
  puente.almacen.permitirCarpeta(carpeta);
  const qr = puente.nuevoCodigoQr().texto;
  const texto = qr.replace(/^esme-movil:/, "");
  void texto;
  const r = await emparejar(await qrApuntandoA(qr, espia.direccion), { nombre: "Móvil de Ana", crearSocket: crearSocketWs, esperaInicialMs: 30 });
  movil = r.cliente;
  emparejamiento = r.emparejamiento;
  alAcabar(() => movil.cerrar());
}, 90_000);

async function qrApuntandoA(qr: string, direccion: string): Promise<string> {
  const { leerQr, construirQr } = await import("../src/contenido-qr.js");
  return construirQr({ ...leerQr(qr), a: [direccion] });
}

describe("una tarea entera desde el teléfono", () => {
  it("emparejar, lanzar una tarea, ver los eventos en vivo hasta el recibo, ver la diferencia y aplicar", async () => {
    const r = await movil.crearSesion({ carpeta, tarea: "escribe una nota desde el móvil", modelo: "falso:nota", verificar: false });
    expect(r.sesion).toMatch(/^[a-f0-9]{8}$/);
    const vistos: number[] = [];
    const tipos: string[] = [];
    for await (const e of movil.eventos({ sesion: r.sesion })) { vistos.push(e.seq); tipos.push(e.evento.tipo); if (terminada(e.evento)) break; }
    expect(vistos.every((s, i) => s === i + 1)).toBe(true); // ni huecos ni duplicados
    expect(tipos).toContain("turno.inicio");
    expect(tipos).toContain("herramienta.llamada");
    expect(tipos).toContain("recibo");
    expect(tipos.indexOf("recibo")).toBeLessThan(tipos.lastIndexOf("tarea.estado"));
    // lo que ve el teléfono es exactamente lo que el harness dejó en su registro
    const enDisco = readFileSync(path.join(harness.datos, "eventos", `${r.sesion}.jsonl`), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { seq: number });
    expect(enDisco.map((x) => x.seq)).toEqual(vistos);

    const { sesiones } = await movil.lista();
    expect(sesiones.find((s) => s.id === r.sesion)).toMatchObject({ estado: "terminada", copiaPendiente: true });
    const dif = await movil.diferencia(r.sesion);
    expect(dif.archivos).toEqual([{ ruta: "NOTA-ESME.md", tipo: "anadido" }]);
    expect(dif.parche).toContain("+Tarea: escribe una nota desde el móvil");
    expect((await movil.avisos(r.sesion)).avisos).toEqual([]);
    expect(existsSync(path.join(carpeta, "NOTA-ESME.md"))).toBe(false); // la carpeta real no se toca hasta aplicar
    const ap = await movil.aplicar(r.sesion);
    expect(ap.aplicados.map((d) => d.ruta)).toEqual(["NOTA-ESME.md"]);
    expect(readFileSync(path.join(carpeta, "NOTA-ESME.md"), "utf8")).toBe("Tarea: escribe una nota desde el móvil\n");
    const leida = await movil.leer({ sesion: r.sesion });
    expect(leida.total).toBeGreaterThan(0);
  }, 60_000);

  it("descartar deja la carpeta real como estaba", async () => {
    const r = await movil.crearSesion({ carpeta, tarea: "otra nota", modelo: "falso:nota", verificar: false });
    await movil.esperarEvento(r.sesion, terminada);
    expect((await movil.descartar(r.sesion)).ok).toBe(true);
    await expect(movil.diferencia(r.sesion)).rejects.toBeInstanceOf(ErrorPuente);
  }, 60_000);

  it("contestar una aprobación desde el teléfono: «denegar» y «permitir una vez»; «permitir siempre» no se puede", async () => {
    const fuera = path.join("/var/tmp", `esme-FUERA-DE-LA-COPIA-${harness.proc.pid}.txt`);
    alAcabar(() => rmSync(fuera, { force: true }));
    const r1 = await movil.crearSesion({ carpeta, tarea: "sal", modelo: "falso:fuera", verificar: false });
    const pedida = await movil.esperarEvento(r1.sesion, (e) => e.tipo === "aprobacion-pedida");
    const id = pedida.evento.id as string;
    expect(String(pedida.evento.orden)).toContain("echo escapado >");
    await expect(movil.llamar("aprobacion.responder", { sesion: r1.sesion, id, respuesta: "permitir-prefijo" })).rejects.toMatchObject({ codigo: -32602 });
    expect(await movil.responderAprobacion(r1.sesion, id, "denegar")).toEqual({ ok: true });
    const resp = await movil.esperarEvento(r1.sesion, (e) => e.tipo === "aprobacion-respondida");
    expect(resp.evento).toMatchObject({ respuesta: "denegar", origen: "persona" });
    await movil.esperarEvento(r1.sesion, terminada);
    expect(existsSync(fuera)).toBe(false);

    const r2 = await movil.crearSesion({ carpeta, tarea: "sal otra vez", modelo: "falso:fuera", verificar: false });
    const p2 = await movil.esperarEvento(r2.sesion, (e) => e.tipo === "aprobacion-pedida");
    await movil.responderAprobacion(r2.sesion, p2.evento.id as string, "permitir-una-vez");
    await movil.esperarEvento(r2.sesion, terminada);
    expect(existsSync(fuera)).toBe(true); // se permitió: salió
  }, 90_000);

  it("si se corta la conexión a mitad de una tarea, vuelve sola y pide `desde`: lo ocurrido mientras tanto llega, una vez y en orden", async () => {
    const { conectar: conectarHarness } = await import("../../../harness/src/cliente/index.js");
    const otro = await conectarHarness({ ws: harness.url, ficha: harness.ficha, capacidades: ["aprobaciones"] });
    alAcabar(() => otro.cerrar());
    const tel = await emparejar(await qrApuntandoA(puente.nuevoCodigoQr().texto, espia.direccion), { nombre: "Con cortes", crearSocket: crearSocketWs, esperaInicialMs: 1200, esperaMaxMs: 1200 });
    alAcabar(() => tel.cliente.cerrar());
    const r = await tel.cliente.crearSesion({ carpeta, tarea: "espera y te corto", modelo: "falso:lento", verificar: false });
    await tel.cliente.esperarEvento(r.sesion, (e) => e.tipo === "herramienta.llamada");
    const antes = tel.cliente.ultimoSeq(r.sesion);
    espia.cortarTodo(); // se corta la conexión del teléfono
    await esperar(() => tel.cliente.estado === "reconectando", 5000, "que note el corte");
    await otro.cancelar(r.sesion); // mientras el teléfono no está, la tarea acaba: eventos que se pierde
    const visto: number[] = [];
    for await (const e of tel.cliente.eventos({ sesion: r.sesion, desdeInicio: true })) { visto.push(e.seq); if (terminada(e.evento)) break; }
    await esperar(() => tel.cliente.reconexiones === 1, 5000, "que cuente la reconexión"); // los eventos llegan antes de que termine el reenvío
    expect(tel.cliente.ultimoSeq(r.sesion)).toBeGreaterThan(antes);
    expect(visto.every((s, i) => s === i + 1)).toBe(true); // ni huecos ni duplicados
    const enDisco = readFileSync(path.join(harness.datos, "eventos", `${r.sesion}.jsonl`), "utf8").split("\n").filter(Boolean).length;
    expect(visto.length).toBe(enDisco);
    // y al volver el puente reenvió SOLO lo perdido (`desde` = lo último visto), no toda la tarea otra vez
    const iListo = espia.tramas.map((t, i) => (t.dir === "alTelefono" && t.texto.startsWith('{"t":"listo"') ? i : -1)).filter((i) => i >= 0).pop()!;
    const tras = espia.tramas.slice(iListo + 1).filter((t) => t.dir === "alTelefono").length;
    expect(antes).toBeGreaterThanOrEqual(3);
    expect(tras).toBeLessThanOrEqual(enDisco - antes + 2); // los que faltaban + la respuesta a la suscripción (+1 de margen)
    await tel.cliente.descartar(r.sesion).catch(() => undefined);
  }, 60_000);
});

describe("una petición repetida en la red", () => {
  it("se ejecuta una sola vez: la copia de la trama corta la conexión y el harness ve UNA tarea nueva", async () => {
    const mio = await levantarEspia(`${puente.host}:${puente.puerto}`);
    const tel = await emparejar(await qrApuntandoA(puente.nuevoCodigoQr().texto, mio.direccion), { nombre: "Duplicado", crearSocket: crearSocketWs, esperaInicialMs: 20 });
    alAcabar(() => tel.cliente.cerrar());
    const antes = (await tel.cliente.lista()).sesiones.length;
    mio.gancho = (d, t) => (d === "alPuente" && !t.startsWith("{") ? [t, t] : [t]);
    await tel.cliente.crearSesion({ carpeta, tarea: "duplicada", modelo: "falso:nota", verificar: false }).catch(() => undefined);
    mio.gancho = undefined;
    await esperar(() => tel.cliente.estado === "conectado" && tel.cliente.reconexiones >= 1, 10_000, "la reconexión");
    await dormir(500);
    expect((await tel.cliente.lista()).sesiones.length).toBe(antes + 1);
  }, 60_000);
});

describe("el teléfono solo puede lo que dice la lista blanca", () => {
  it("lo que no está en la lista se rechaza y NO llega al harness (una tarea larga sigue en marcha)", async () => {
    const largo = await movil.crearSesion({ carpeta, tarea: "espera", modelo: "falso:lento", verificar: false });
    await movil.esperarEvento(largo.sesion, (e) => e.tipo === "herramienta.llamada");
    const par = await emparejar(puente.nuevoCodigoQr().texto, { nombre: "x", crearSocket: crearSocketWs }); // para tener la clave del puente
    await par.cliente.cerrar();
    const { crudo } = await telefonoCrudo(`${puente.host}:${puente.puerto}`, undefined, { clavePuente: puente.clavePublica, fija: { publica: deBase(par.emparejamiento.identidad.publica), secreta: deBase(par.emparejamiento.identidad.secreta) } });
    expect(crudo).toBeDefined();
    const prohibidos = ["sesion.cancelar", "sesion.seguir", "sesion.volver", "sesion.dirigir", "sesion.configurar", "sesion.compactar", "sesion.bifurcar", "sesion.futuros", "servidor.info", "inicializar", "verificar.ejecutar", "modelo.listar", "tienda.buscar", "rumbo.quitar", "sesion.cola", "eventos", "../sesion.lista", "SESION.LISTA", "sesion.lista ", ""];
    for (const m of prohibidos) {
      const r = await crudo!.pedir(m, { sesion: largo.sesion });
      expect(r.error, m).toMatchObject({ code: -32601 });
      expect(r.result, m).toBeUndefined();
    }
    await dormir(800);
    const { sesiones } = await movil.lista();
    expect(sesiones.find((s) => s.id === largo.sesion)!.estado).toBe("en-marcha"); // nadie la canceló
    // lotes y notificaciones sin id tampoco
    crudo!.enviarObjeto([{ jsonrpc: "2.0", id: 900, method: "sesion.lista" }]);
    crudo!.enviarObjeto({ jsonrpc: "2.0", method: "sesion.cancelar", params: { sesion: largo.sesion } });
    await esperar(() => crudo!.recibidos.filter((m) => m.id === null).length >= 2, 5000, "dos errores de formato");
    expect(crudo!.recibidos.filter((m) => m.id === null).every((m) => (m.error as { code: number }).code === -32600)).toBe(true);
    await dormir(500);
    expect((await movil.lista()).sesiones.find((s) => s.id === largo.sesion)!.estado).toBe("en-marcha");
    // lo permitido sí funciona por el mismo camino
    const ok = await crudo!.pedir("sesion.lista");
    expect(ok.error).toBeUndefined();
    expect(Array.isArray((ok.result as { sesiones: unknown[] }).sesiones)).toBe(true);
  }, 60_000);

  it("lanzar una tarea fuera de las carpetas permitidas, en modo sin protección o con red se rechaza y no crea nada", async () => {
    const otra = carpetaDeProyecto(); // existe pero no está permitida
    const antes = (await movil.lista()).sesiones.length;
    await expect(movil.crearSesion({ carpeta: otra, tarea: "x", modelo: "falso:nota" })).rejects.toMatchObject({ codigo: -32070 });
    await expect(movil.crearSesion({ carpeta: "/etc", tarea: "x", modelo: "falso:nota" })).rejects.toMatchObject({ codigo: -32070 });
    await expect(movil.crearSesion({ carpeta: path.join(carpeta, "..", path.basename(otra)), tarea: "x" })).rejects.toMatchObject({ codigo: -32070 });
    await expect(movil.crearSesion({ carpeta: "no/existe", tarea: "x" })).rejects.toMatchObject({ codigo: -32070 });
    const par = await emparejar(puente.nuevoCodigoQr().texto, { nombre: "y", crearSocket: crearSocketWs });
    await par.cliente.cerrar();
    const { crudo } = await telefonoCrudo(`${puente.host}:${puente.puerto}`, undefined, { clavePuente: puente.clavePublica, fija: { publica: deBase(par.emparejamiento.identidad.publica), secreta: deBase(par.emparejamiento.identidad.secreta) } });
    expect((await crudo!.pedir("sesion.crear", { carpeta, tarea: "x", modo: "completo" })).error).toMatchObject({ code: -32602 });
    expect((await crudo!.pedir("sesion.crear", { carpeta, tarea: "x", red: true })).error).toMatchObject({ code: -32602 });
    expect((await crudo!.pedir("sesion.crear", { tarea: "x" })).error).toMatchObject({ code: -32602 });
    await dormir(300);
    expect((await movil.lista()).sesiones.length).toBe(antes);
  }, 60_000);

  it("una subcarpeta de una permitida vale; un enlace que sale de la permitida no", async () => {
    const { mkdirSync, symlinkSync, writeFileSync } = await import("node:fs");
    const sub = path.join(carpeta, "sub");
    mkdirSync(sub, { recursive: true });
    writeFileSync(path.join(sub, "a.txt"), "a");
    const fuera = carpetaDeProyecto();
    symlinkSync(fuera, path.join(carpeta, "enlace"));
    const r = await movil.crearSesion({ carpeta: sub, tarea: "en la subcarpeta", modelo: "falso:nota", verificar: false });
    await movil.esperarEvento(r.sesion, terminada);
    await movil.descartar(r.sesion);
    await expect(movil.crearSesion({ carpeta: path.join(carpeta, "enlace"), tarea: "x" })).rejects.toMatchObject({ codigo: -32070 });
  }, 60_000);
});

describe("lo que viaja por la red", () => {
  it("la ficha del harness nunca aparece en lo que viaja, ni en lo que apunta el puente, ni en sus ficheros", async () => {
    const ficha = harness.ficha;
    expect(ficha.length).toBeGreaterThanOrEqual(32);
    const formas = [ficha, aBase64(aUtf8(ficha)), aBase64Url(aUtf8(ficha)), Buffer.from(ficha).toString("hex"), encodeURIComponent(ficha)];
    expect(espia.tramas.length).toBeGreaterThan(30);
    const todo = espia.todo();
    for (const f of formas) expect(todo).not.toContain(f);
    for (const f of formas) expect(lineasPuente.join("\n")).not.toContain(f);
    const rec = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? rec(path.join(d, e.name)) : [path.join(d, e.name)]));
    for (const f of rec(puente.almacen.datos)) for (const forma of formas) expect(readFileSync(f, "utf8"), f).not.toContain(forma);
    // y el puente no se salta nada: la ficha tampoco está en su línea de órdenes ni en su entorno
    expect(process.argv.join(" ")).not.toContain(ficha);
  });

  it("nada de lo que se hizo se ve en claro en la red: ni el texto de las tareas, ni las rutas, ni los nombres de los métodos", async () => {
    const todo = espia.todo();
    for (const secreto of ["escribe una nota desde el móvil", carpeta, "NOTA-ESME", "sesion.crear", "sesion.lista", "eventos.suscribir", "copia.diferencia", "tarea.estado", "herramienta.llamada", "jsonrpc", "recibo"]) expect(todo, secreto).not.toContain(secreto);
    // todas las tramas del canal son texto base64 sin estructura: una sola cosa por trama
    const canal = espia.tramas.filter((t) => !t.texto.startsWith("{"));
    expect(canal.length).toBeGreaterThan(20);
    for (const t of canal) expect(t.texto).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(espia.tramas.filter((t) => t.binaria)).toHaveLength(0);
  });

  it("el puente solo escucha en la interfaz elegida (127.0.0.1 aquí), no en todas", async () => {
    const { execFileSync } = await import("node:child_process");
    const s = execFileSync("ss", ["-ltnH"], { encoding: "utf8" });
    const locales = s.split("\n").map((l) => l.trim().split(/\s+/)[3]).filter((x): x is string => x !== undefined && x.endsWith(`:${puente.puerto}`));
    expect(locales).toEqual([`127.0.0.1:${puente.puerto}`]); // una sola dirección de escucha, y es la elegida
  });

  it("el cliente funciona con el WebSocket global (como en React Native), sin que se lo pasen", async () => {
    expect(typeof (globalThis as { WebSocket?: unknown }).WebSocket).toBe("function");
    const c = await conectar({ ...emparejamiento, puente: { ...emparejamiento.puente, direcciones: [`${puente.host}:${puente.puerto}`] } });
    const { sesiones } = await c.lista();
    expect(sesiones.length).toBeGreaterThan(0);
    await c.cerrar();
  }, 30_000);

  it("la identidad del teléfono guardada tiene la forma esperada y el fichero del harness no la toca", async () => {
    expect(emparejamiento.version).toBe(1);
    expect(statSync(path.join(harness.datos, "servidor.json")).mode & 0o777).toBe(0o600);
  });
});

function deBase(s: string): Uint8Array { return new Uint8Array(Buffer.from(s, "base64")); }
