// (l) el JSON Schema del protocolo valida los mensajes de ejemplo, el tráfico real del servidor y rechaza lo mal formado;
// y el fichero escrito es el que salen de los tipos.
import { readFileSync } from "node:fs";
import path from "node:path";
import { Compile } from "typebox/compile";
import { describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { CODIGOS, DESCRIPCION_CODIGOS, METODOS } from "../src/protocolo/index.js";
import { RUTA_ESQUEMA, textoEsquema } from "../src/protocolo/generar-esquema.js";
import { Catalogo, InstaladorLocal, Tienda } from "../src/tienda/index.js";
import { crearCatalogoFalso, crearPaqueteFalso, filasDeMentira } from "../src/falsos/tienda-falsa.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { esperar, levantar } from "./ayudas/servidor.js";
import { repoTemporal, temporal } from "./ayudas/temporales.js";

const esquema = JSON.parse(readFileSync(RUTA_ESQUEMA, "utf8")) as { $defs: Record<string, unknown>; "x-metodos": Record<string, { solicitud: string; respuesta: string }>; "x-errores": Record<string, { nombre: string }> };
const pascal = (s: string) => s.split(/[.\-_]/).filter(Boolean).map((p) => p[0]!.toUpperCase() + p.slice(1)).join("");
const validadores = new Map<string, ReturnType<typeof Compile>>();
const contra = (def: string) => {
  let v = validadores.get(def);
  if (!v) { v = Compile({ $defs: esquema.$defs, $ref: `#/$defs/${def}` } as never); validadores.set(def, v); }
  return v;
};
const valida = (def: string, x: unknown) => contra(def).Check(x);
const motivo = (def: string, x: unknown) => contra(def).Errors(x).slice(0, 2).map((e) => `${e.instancePath}: ${e.message}`).join("; ");

const C = { moneda: "USD", total: 0.5 };
const U = { entrada: 1, salida: 2, cacheLeida: 0, cacheEscrita: 0 };
const RECIBO_VERIF = {
  veredicto: "comprobado", resumen: "comprobado: pasaron las 1 comprobaciones (test)", avisos: [], ignoradas: [], origenPlan: "auto", en: 1,
  dependencias: { montadas: ["node_modules"], omitidas: [{ ruta: ".venv", motivo: "x" }] },
  comprobaciones: [{ id: "test", nombre: "test (npm run test)", orden: "npm run test", origen: "package.json", estado: "paso", paso: true, codigo: 0, ms: 12, salida: "ok" }],
};
const RESUMEN = { id: "ab12cd34", en: 1, entradas: 3, estado: "terminada", copiaPendiente: true, seq: 12 };
const LIM = { maxMensajeBytes: 1048576, maxLote: 32, maxTareas: 16, plazoAprobacionMs: 120000, maxLeer: 1000 };
const OK = { ok: true };
const EJEMPLOS: Record<string, { params: unknown; result: unknown }> = {
  inicializar: { params: { versionProtocolo: "1.0", cliente: { nombre: "app", version: "1" }, capacidades: ["aprobaciones"] }, result: { versionProtocolo: "1.0", servidor: { nombre: "esme-servidor", version: "0.1.0" }, capacidades: ["sesiones"], limites: LIM, conexion: "c1" } },
  "servidor.info": { params: {}, result: { servidor: { nombre: "x", version: "1" }, versionProtocolo: "1.0", capacidades: [], aislamiento: { nombre: "bwrap", disponible: true, version: "0.11.1" }, tareasEnMarcha: 0, clientes: 1, limites: LIM } },
  "sesion.crear": { params: { carpeta: "/tmp/p", tarea: "haz algo", modo: "auto-en-aislamiento", red: false, modelo: "falso", verificar: true }, result: { sesion: "ab12cd34", copia: { id: "ab12cd34", modo: "git", ruta: "/x" }, comprobaciones: [{ id: "test", nombre: "t", orden: "npm run test", origen: "package.json" }], origenPlan: "auto" } },
  "sesion.lista": { params: {}, result: { sesiones: [RESUMEN] } },
  "sesion.leer": { params: { sesion: "ab12cd34", desde: 0, limite: 10 }, result: { entradas: [{ tipo: "mensaje", id: "e1", padre: null, en: 1, mensaje: { rol: "usuario", texto: "hola" } }, { tipo: "punto", id: "e2", padre: "e1", en: 2, etiqueta: "inicio" }], siguiente: 2, total: 2, hoja: "e2" } },
  "sesion.seguir": { params: { sesion: "ab12cd34", texto: "otra", verificar: false }, result: { sesion: "ab12cd34" } },
  "sesion.volver": { params: { sesion: "ab12cd34", punto: "e2" }, result: OK },
  "sesion.cancelar": { params: { sesion: "ab12cd34" }, result: { ok: true, estabaEnMarcha: true } },
  "copia.diferencia": { params: { sesion: "ab12cd34", maxParche: 1000 }, result: { archivos: [{ ruta: "a.txt", tipo: "anadido" }], parche: "diff", truncado: false } },
  "copia.avisos": { params: { sesion: "ab12cd34" }, result: { avisos: ["enlace hacia fuera"] } },
  "copia.aplicar": { params: { sesion: "ab12cd34" }, result: { aplicados: [{ ruta: "a.txt", tipo: "modificado" }] } },
  "copia.descartar": { params: { sesion: "ab12cd34" }, result: OK },
  "aprobacion.responder": { params: { sesion: "ab12cd34", id: "ap-1", respuesta: "permitir-una-vez" }, result: OK },
  "verificar.ejecutar": { params: { sesion: "ab12cd34" }, result: { recibo: RECIBO_VERIF } },
  "eventos.suscribir": { params: { sesion: "ab12cd34", desde: 5 }, result: { reenviados: 3, cabeza: { ab12cd34: 8 } } },
  "eventos.cancelar": { params: { todas: true }, result: OK },
  "sesion.dirigir": { params: { sesion: "ab12cd34", texto: "mejor con tipos", turno: 1, despues: false }, result: { id: "rm-1", turno: 1, posicion: 1, modo: "dirigir" } },
  "sesion.cola": { params: { sesion: "ab12cd34" }, result: { turno: 1, enMarcha: true, items: [{ id: "rm-1", texto: "mejor con tipos", modo: "dirigir", en: 1, turno: 1 }] } },
  "sesion.cola.quitar": { params: { sesion: "ab12cd34", id: "rm-1" }, result: { quitados: ["rm-1"] } },
  "sesion.bifurcar": { params: { sesion: "ab12cd34", punto: "e2" }, result: { sesion: "ef56ab78", padre: "ab12cd34", punto: "e2", copia: { id: "ef56ab78", modo: "carpeta", ruta: "/x" } } },
  "sesion.futuros": { params: { sesiones: ["ab12cd34", "ef56ab78"], verificar: true }, result: { futuros: [{ sesion: "ab12cd34", padre: null, estado: "terminada", archivos: [], recibo: RECIBO_VERIF, coste: 0.1 }, { sesion: "ef56ab78", padre: "ab12cd34", estado: "terminada", archivos: [{ ruta: "a", tipo: "anadido" }], recibo: null, coste: 0 }] } },
  "sesion.compactar": { params: { sesion: "ab12cd34", instrucciones: "conserva las rutas", hasta: "e9" }, result: { entrada: "e10", hasta: "e9", resumen: "r", antes: { fichas: 900, fuente: "proveedor" }, despues: { fichas: 120, fuente: "estimada" }, coste: C, uso: U, memoria: { comprobados: 3, perdidos: ["src/a.ts"] } } },
  "modelo.listar": { params: { buscar: "claude", limite: 10 }, result: { modelos: [{ id: "a/b", proveedor: "a", razonamiento: true, niveles: ["low", "high"], ventana: 1000, precio: { entradaPorMillon: 1, salidaPorMillon: 2 }, estadistica: { tareas: 3, comprobadas: 2, noPasaron: 1, acierto: 0.66, costeMedio: 0.01 } }], escalera: ["a/b"], sugerido: null } },
  "sesion.configurar": { params: { sesion: "ab12cd34", modelo: "auto", razonamiento: "high" }, result: { modelo: "auto", efectivo: "a/b", razonamiento: "high", aplica: "siguiente-turno" } },
};
const PERMISO = { clave: "procesos", capacidad: "procesos", detalle: "lanzar node", obligatorio: true, conocido: true };
const MANIFIESTO = {
  id: "falso:ok", nombre: "Servidor de la hora", tipo: "servidor", descripcion: "d", version: "1.0.0",
  origen: { fuente: "falsa", repo: "https://github.com/falso/ok", web: "", fuenteUrl: "https://x", fecha: "2026-11-15", licencia: "no se sabe" },
  firma: { firmada: false, por: null, nota: "el catálogo no trae firma" }, instalable: true, instalacion: { metodo: "npm", paquete: "@falso/ok", version: "1.0.0" },
  transporte: "stdio", permisos: [PERMISO], noSeSabe: ["si necesita red al funcionar"],
};
const PRUEBA = { ok: true, arranco: true, herramientas: [{ nombre: "hora", fichas: 30, soloLectura: true }], fichasTotal: 30, llamadaPrueba: { herramienta: "hora", ok: true, salida: "las 12:00" }, violaciones: [], motivos: [], ms: 40 };
const EV_PEDIDA = { tipo: "instalacion-pedida", sesion: "tienda", en: 1, id: "falso:ok", nombre: "Servidor de la hora", clase: "servidor", version: "1.0.0", origen: { fuente: "falsa", repo: "r", fuenteUrl: "u" }, firma: { firmada: false, por: null, nota: "n" }, permisos: [PERMISO], noSeSabe: ["x"], instalable: true };
const EV_PROBADA = { tipo: "instalacion-probada", sesion: "tienda", en: 2, id: "falso:ok", ok: true, herramientas: 1, fichasTotal: 30, violaciones: [], motivos: [] };
const EV_HECHA = { tipo: "instalacion-hecha", sesion: "tienda", en: 3, id: "falso:ok", version: "1.0.0", hash: "ab".repeat(32), permisos: ["procesos"] };
const EV_DESHECHA = { tipo: "instalacion-deshecha", sesion: "tienda", en: 4, id: "falso:ok" };
Object.assign(EJEMPLOS, {
  "tienda.buscar": { params: { consulta: "hora", tipo: "servidor", limite: 5 }, result: { resultados: [{ id: "falso:ok", tipo: "servidor", nombre: "falso/ok", titulo: "t", descripcion: "d", autor: "", fuente: "falsa", origen: "r", instalable: true }] } },
  "tienda.ficha": { params: { id: "falso:ok" }, result: { manifiesto: MANIFIESTO, instalado: false } },
  "tienda.probar": { params: { id: "falso:ok", concedido: ["procesos", "ficheros", "red-instalacion"] }, result: { prueba: PRUEBA, eventos: [EV_PEDIDA, EV_PROBADA] } },
  "tienda.instalar": { params: { id: "falso:ok", concedido: ["procesos"] }, result: { estado: "pide-permiso", motivos: ["faltan permisos obligatorios: ficheros"], faltan: ["ficheros"], prueba: PRUEBA, eventos: [EV_PEDIDA, EV_HECHA] } },
  "tienda.desinstalar": { params: { id: "falso:ok" }, result: { estado: "desinstalado", eventos: [EV_DESHECHA] } },
  "crecer.pedir": { params: { carpeta: "/x/y", peticion: "cuenta las líneas por extensión", licencia: "MIT" }, result: { ok: true, sesion: "crecer" } },
  "tienda.instalado": { params: {}, result: { instalados: [{ id: "falso:ok", nombre: "n", tipo: "servidor", version: "1.0.0", hash: "ab", carpeta: "extensiones/falso_ok", permisos: ["procesos"], fecha: "2026-11-15T00:00:00Z", conjuntos: [], directa: true, estadoHash: "ok" }] } },
});
const base = { n: 1, sesion: "ab12cd34", turno: 1, en: 1 };
const EVENTOS: unknown[] = [
  { tipo: "turno.inicio", ...base, tarea: "t", modelo: "m" },
  { tipo: "herramienta.llamada", ...base, idLlamada: "c1", herramienta: "leer", parametros: { path: "a" } },
  { tipo: "permiso.pedido", ...base, idLlamada: "c1", herramienta: "ejecutar", motivo: "m" },
  { tipo: "aprobacion-pedida", ...base, id: "ap-c1", idLlamada: "c1", herramienta: "ejecutar", parametros: {}, orden: "echo hola", motivo: "m", perfil: "completo", red: false, respuestasPosibles: ["permitir-una-vez", "denegar"], vence: 5 },
  { tipo: "aprobacion-respondida", ...base, id: "ap-c1", idLlamada: "c1", respuesta: "denegar", origen: "plazo", razon: "r" },
  { tipo: "permiso.decision", ...base, idLlamada: "c1", herramienta: "leer", decision: { accion: "permitir", perfil: "solo-lectura", motivo: "m", prefijo: ["ls"] }, resueltoPor: "politica" },
  { tipo: "herramienta.resultado", ...base, idLlamada: "c1", ok: true, salida: "s" },
  { tipo: "modelo.texto", ...base, texto: "hola" },
  { tipo: "coste.turno", ...base, coste: C, uso: U, llamadasAlModelo: 2 },
  { tipo: "sesion.punto", ...base, punto: "e3", etiqueta: "fin-turno-1" },
  { tipo: "recibo", ...base, recibo: { tarea: "t", resultado: "completado", textoFinal: "f", herramientasUsadas: ["leer"], denegaciones: 0, llamadasAlModelo: 2, coste: C, uso: U } },
  { tipo: "rumbo.entregado", ...base, id: "rm-1", texto: "mejor con tipos", paso: 2 },
  { tipo: "modelo.reintento", ...base, intento: 1, maximo: 3, esperaMs: 1000, clase: "red", error: "ECONNRESET", coste: C },
  { tipo: "modelo.corte", ...base, clase: "cuota", error: "insufficient_quota", relevo: true },
  { tipo: "rumbo.encolado", sesion: "ab12cd34", en: 1, id: "rm-1", texto: "t", modo: "despues", turno: 1, posicion: 1 },
  { tipo: "rumbo.quitado", sesion: "ab12cd34", en: 1, ids: ["rm-1"], motivo: "m" },
  { tipo: "sesion.compactada", sesion: "ab12cd34", en: 1, auto: false, hasta: "e9", entrada: "e10", antes: { fichas: 9, fuente: "proveedor" }, despues: { fichas: 2, fuente: "estimada" }, coste: C, uso: U, memoria: { comprobados: 1, perdidos: [] } },
  { tipo: "sesion.bifurcada", sesion: "ab12cd34", en: 1, padre: "ab12cd34", hija: "ef56ab78", punto: "e2" },
  { tipo: "sesion.configurada", sesion: "ab12cd34", en: 1, modelo: "a/b", razonamiento: "high", motivo: "m" },
  { tipo: "tarea.estado", sesion: "ab12cd34", en: 1, estado: "cortada", motivo: "m", turno: 2, modelo: "m" },
  { tipo: "verificacion.recibo", sesion: "ab12cd34", en: 1, recibo: RECIBO_VERIF },
  EV_PEDIDA, EV_PROBADA, EV_HECHA, EV_DESHECHA,
  { tipo: "recibo", ...base, recibo: { tarea: "t", resultado: "completado", textoFinal: "f", herramientasUsadas: ["mcp__x__y"], denegaciones: 0, llamadasAlModelo: 2, coste: C, uso: U, herramientasGasto: [{ herramienta: "mcp__x__y", fichas: 120, enviadaEnLlamadas: 2, usos: 1 }], fichasAhorradas: 900 } },
];

describe("el esquema escrito a fichero", () => {
  it("protocolo.schema.json es exactamente lo que salen de los tipos (no está desfasado)", () => {
    expect(readFileSync(RUTA_ESQUEMA, "utf8")).toBe(textoEsquema());
  });

  it("describe todos los métodos y todos los códigos de error", () => {
    expect(Object.keys(esquema["x-metodos"]).sort()).toEqual(Object.keys(METODOS).sort());
    expect(Object.keys(EJEMPLOS).sort()).toEqual(Object.keys(METODOS).sort()); // hay ejemplo de cada uno
    expect(Object.values(esquema["x-errores"]).map((e) => e.nombre).sort()).toEqual(Object.keys(CODIGOS).sort());
    for (const k of Object.keys(CODIGOS)) expect(DESCRIPCION_CODIGOS[k as keyof typeof CODIGOS]).toBeTruthy();
  });

  it("valida un ejemplo de cada solicitud y de cada respuesta", () => {
    for (const [m, ej] of Object.entries(EJEMPLOS)) {
      const nm = pascal(m);
      const solicitud = { jsonrpc: "2.0", id: 1, method: m, params: ej.params };
      const respuesta = { jsonrpc: "2.0", id: 1, result: ej.result };
      expect(valida(`Solicitud${nm}`, solicitud), `${m}: ${motivo(`Solicitud${nm}`, solicitud)}`).toBe(true);
      expect(valida(`Respuesta${nm}`, respuesta), `${m}: ${motivo(`Respuesta${nm}`, respuesta)}`).toBe(true);
      expect(valida("Mensaje", solicitud)).toBe(true);
      expect(valida("Mensaje", respuesta)).toBe(true);
    }
    expect(valida("SolicitudServidorInfo", { jsonrpc: "2.0", id: "a", method: "servidor.info" })).toBe(true); // `params` se puede omitir
  });

  it("valida cada tipo de evento, la notificación y el error; y rechaza lo mal formado", () => {
    for (const e of EVENTOS) {
      expect(valida("Evento", e), `${(e as { tipo: string }).tipo}: ${motivo("Evento", e)}`).toBe(true);
      const n = { jsonrpc: "2.0", method: "evento", params: { sesion: "ab12cd34", seq: 1, evento: e } };
      expect(valida("NotificacionEvento", n)).toBe(true);
      expect(valida("Mensaje", n)).toBe(true);
    }
    expect(valida("Mensaje", { jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON no válido" } })).toBe(true);
    expect(valida("Mensaje", { jsonrpc: "2.0", id: 2, error: { code: -32602, message: "x", data: { errores: ["a"] } } })).toBe(true);
    // Mal formados.
    const mal: [string, unknown][] = [
      ["Solicitud" + pascal("sesion.crear"), { jsonrpc: "2.0", id: 1, method: "sesion.crear", params: { carpeta: "/x" } }], // falta `tarea`
      ["Solicitud" + pascal("sesion.crear"), { jsonrpc: "2.0", id: 1, method: "sesion.crear", params: { carpeta: "/x", tarea: "t", extra: 1 } }], // campo desconocido
      ["Solicitud" + pascal("sesion.crear"), { jsonrpc: "1.0", id: 1, method: "sesion.crear", params: { carpeta: "/x", tarea: "t" } }],
      ["Solicitud" + pascal("aprobacion.responder"), { jsonrpc: "2.0", id: 1, method: "aprobacion.responder", params: { sesion: "a", id: "x", respuesta: "quizá" } }],
      ["Solicitud" + pascal("sesion.leer"), { jsonrpc: "2.0", id: 1, method: "sesion.leer", params: { sesion: "../x" } }],
      ["Solicitud" + pascal("eventos.suscribir"), { jsonrpc: "2.0", id: 1, method: "eventos.suscribir", params: { sesion: "a", desde: -1 } }],
      ["Evento", { tipo: "modelo.texto", ...base, texto: 5 }],
      ["Evento", { tipo: "inventado", ...base }],
      ["Evento", { tipo: "recibo", ...base, recibo: { tarea: "t", resultado: "quizá" } }],
      ["NotificacionEvento", { jsonrpc: "2.0", method: "evento", params: { sesion: "a", seq: 0, evento: EVENTOS[7] } }],
      ["Respuesta" + pascal("sesion.volver"), { jsonrpc: "2.0", id: 1, result: { ok: "sí" } }],
      ["ReciboVerificacion", { ...RECIBO_VERIF, veredicto: "todo-bien" }],
    ];
    for (const [def, x] of mal) expect(valida(def, x), `debería rechazarse: ${def} ${JSON.stringify(x).slice(0, 80)}`).toBe(false);
    expect(valida("Mensaje", { jsonrpc: "2.0", method: "metodo.inventado", params: {} })).toBe(false);
  });
});

describe("el tráfico REAL del servidor cumple el esquema", () => {
  itBwrap("todos los mensajes (peticiones, respuestas con su método, eventos y errores) de un recorrido por todos los métodos validan", async () => {
    const trabajo = await temporal("esme-tienda-esquema-");
    crearCatalogoFalso(path.join(trabajo, "c.db"), filasDeMentira());
    const catalogo = new Catalogo(path.join(trabajo, "c.db"));
    const tienda = new Tienda({ raiz: path.join(trabajo, "raiz"), catalogo, instalador: new InstaladorLocal({ "@falso/ok": crearPaqueteFalso(path.join(trabajo, "paq")) }) });
    const s = await levantar({ guiones: {}, config: { tienda } });
    const real = await repoTemporal({ "package.json": JSON.stringify({ scripts: { test: "node -e 0" } }), "LEEME.md": "# x\n" });
    const ws = new WebSocket(s.url, ["esme.v1"], { headers: { Authorization: `Bearer ${s.ficha}` } });
    const enviados = new Map<number, { method: string; msg: unknown }>();
    const recibidos: { id?: number; method?: string; [k: string]: unknown }[] = [];
    await new Promise<void>((res, rej) => { ws.on("open", () => res()); ws.on("error", rej); });
    ws.on("message", (d: Buffer) => recibidos.push(JSON.parse(d.toString())));
    let n = 0;
    const llamar = async (method: string, params?: unknown) => {
      const id = ++n;
      const msg = { jsonrpc: "2.0", id, method, ...(params !== undefined ? { params } : {}) };
      enviados.set(id, { method, msg });
      ws.send(JSON.stringify(msg));
      await esperar(() => recibidos.some((m) => m.id === id), 15_000, `la respuesta a ${method}`);
      return recibidos.find((m) => m.id === id) as { result?: Record<string, unknown>; error?: { code: number } };
    };
    const evento = (sesion: string, f: (e: { tipo: string; estado?: string }) => boolean) => esperar(() => recibidos.some((m) => m.method === "evento" && (m.params as { sesion: string; evento: { tipo: string; estado?: string } }).sesion === sesion && f((m.params as { evento: { tipo: string; estado?: string } }).evento)), 30_000, "un evento");

    await llamar("inicializar", { versionProtocolo: "1.0", cliente: { nombre: "esquema" }, capacidades: ["aprobaciones"] });
    await llamar("servidor.info");
    const crear = await llamar("sesion.crear", { carpeta: real, tarea: "nota", modelo: "nota" });
    const id = crear.result!.sesion as string;
    await evento(id, (e) => e.tipo === "verificacion.recibo");
    await llamar("sesion.lista", {});
    const leer = await llamar("sesion.leer", { sesion: id, desde: 0, limite: 50 });
    const punto = (leer.result!.entradas as { tipo: string; id: string }[]).find((e) => e.tipo === "punto")!.id;
    await llamar("copia.diferencia", { sesion: id });
    await llamar("copia.avisos", { sesion: id });
    await llamar("verificar.ejecutar", { sesion: id });
    await llamar("eventos.suscribir", { sesion: id, desde: 0 });
    await llamar("eventos.suscribir", { todas: true });
    await llamar("eventos.cancelar", { todas: true });
    await llamar("sesion.volver", { sesion: id, punto });
    await llamar("sesion.seguir", { sesion: id, texto: "otra", verificar: false });
    await esperar(() => recibidos.filter((m) => m.method === "evento" && (m.params as { evento: { tipo: string; estado?: string } }).evento.estado === "terminada").length >= 2, 30_000, "la segunda tarea acabada");
    // Los métodos del paso 5b (rumbo, modelos, compactación, bifurcación).
    expect((await llamar("modelo.listar", { buscar: "nota" })).result!.modelos).toBeDefined();
    await llamar("sesion.configurar", { sesion: id, modelo: "nota" });
    await llamar("sesion.cola", { sesion: id });
    await llamar("sesion.cola.quitar", { sesion: id });
    expect((await llamar("sesion.dirigir", { sesion: id, texto: "ya no corre" })).error!.code).toBe(CODIGOS.sesionNoEnMarcha);
    await llamar("sesion.compactar", { sesion: id, instrucciones: "conserva las rutas" });
    const bif = await llamar("sesion.bifurcar", { sesion: id });
    await llamar("sesion.futuros", { sesiones: [id, bif.result!.sesion as string] });
    await llamar("sesion.cancelar", { sesion: id });
    // Los métodos de la Tienda (paso 7).
    expect(((await llamar("tienda.buscar", { consulta: "hora" })).result!.resultados as { id: string }[]).map((r) => r.id)).toContain("falso:ok");
    expect(((await llamar("tienda.ficha", { id: "falso:ok" })).result!.manifiesto as { transporte: string }).transporte).toBe("stdio");
    expect((await llamar("tienda.ficha", { id: "no:existe" })).error!.code).toBe(CODIGOS.cosaDesconocida);
    expect((await llamar("tienda.probar", { id: "falso:ok" })).result!.prueba).toMatchObject({ ok: true });
    expect((await llamar("tienda.instalar", { id: "falso:ok" })).result!.estado).toBe("pide-permiso");
    expect((await llamar("tienda.instalar", { id: "falso:ok", concedido: ["procesos", "ficheros", "red-instalacion"] })).result!.estado).toBe("instalado");
    expect(((await llamar("tienda.instalado", {})).result!.instalados as { estadoHash: string }[])[0]!.estadoHash).toBe("ok");
    expect((await llamar("tienda.desinstalar", { id: "falso:ok" })).result!.estado).toBe("desinstalado");
    const fuera = await llamar("sesion.crear", { carpeta: real, tarea: "sal", modelo: "fuera", verificar: false });
    const id2 = fuera.result!.sesion as string;
    await evento(id2, (e) => e.tipo === "aprobacion-pedida");
    expect((await llamar("aprobacion.responder", { sesion: id2, id: "ap-inventada", respuesta: "denegar" })).error!.code).toBe(CODIGOS.aprobacionDesconocida);
    await llamar("aprobacion.responder", { sesion: id2, id: "ap-f1", respuesta: "denegar" });
    await evento(id2, (e) => e.estado === "terminada");
    await llamar("copia.aplicar", { sesion: id });
    await llamar("copia.descartar", { sesion: id2 });
    expect((await llamar("crecer.pedir", { carpeta: real, peticion: "algo" })).error!.code).toBe(CODIGOS.crecerNoDisponible); // sin «crece sola»: su error también cumple el esquema
    ws.close();
    catalogo.cerrar();

    const vistos = new Set<string>();
    for (const [idMsg, { method, msg }] of enviados) {
      expect(valida(`Solicitud${pascal(method)}`, msg), `solicitud ${method}: ${motivo(`Solicitud${pascal(method)}`, msg)}`).toBe(true);
      const r = recibidos.find((m) => m.id === idMsg)!;
      const def = r.error ? "RespuestaError" : `Respuesta${pascal(method)}`;
      expect(valida(def, r), `${def}: ${motivo(def, r)}`).toBe(true);
      vistos.add(method);
    }
    expect([...vistos].sort()).toEqual(Object.keys(METODOS).sort()); // se llamó a todos
    const eventos = recibidos.filter((m) => m.method === "evento");
    expect(eventos.length).toBeGreaterThan(25);
    for (const e of eventos) {
      expect(valida("NotificacionEvento", e), `${JSON.stringify(e).slice(0, 200)}: ${motivo("NotificacionEvento", e)}`).toBe(true);
      expect(valida("Mensaje", e)).toBe(true);
    }
    const tipos = new Set(eventos.map((e) => (e.params as { evento: { tipo: string } }).evento.tipo));
    for (const t of ["turno.inicio", "herramienta.llamada", "permiso.decision", "herramienta.resultado", "modelo.texto", "coste.turno", "sesion.punto", "recibo", "tarea.estado", "verificacion.recibo", "aprobacion-pedida", "aprobacion-respondida", "permiso.pedido"]) expect(tipos.has(t), t).toBe(true);
    expect(path.basename(RUTA_ESQUEMA)).toBe("protocolo.schema.json");
  }, 90_000);
});
