// `esme --crecer "<petición>" --carpeta <ruta>`: «Esme crece sola» desde la terminal.
//   npm run esme -- --falso --crecer "<petición>" --carpeta <ruta> [--licencia MIT] [--datos ruta] [--json]
//   npm run esme -- --falso --crecer demo            (las dos peticiones de la demostración, con proyectos y catálogo de mentira)
//   npm run esme -- --crecer "<petición>" --carpeta <ruta> --modelo proveedor/id [--conceder-todo] [--licencia MIT]   (modelo real: no probado)
//   npm run esme -- --crecer-quitar <nombre> [--raiz ruta]     (deshace una creada: quita carpeta, recibo y bloqueo y el paquete para la Tienda)
// Con --falso todo es de mentira: catálogo, paquete, modelo de ROLES (buscar, ordenar, escribir) y modelo de TAREA; sin red, sin clave
// y sin instalar nada del catálogo real. El modelo falso de tarea solo sabe las peticiones de la demostración (ventas y líneas).
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { AlmacenCreadas, buscarParaPeticion as _b, creadorConModelo, crecer, ordenadorConModelo, palabrasConModelo, type EventoCrecer, type OpcionesCrecer, type ResultadoCrecer } from "../crece/index.js";
import { quitarPaquete } from "../crece/compartir.js";
import { crearCatalogoFalso } from "../falsos/tienda-falsa.js";
import { PETICION_EXISTE, PETICION_NO_EXISTE, PETICION_VACIA, crearPaqueteCsvFalso, crearProyectoFotos, crearProyectoLineas, crearProyectoVentas, filasCrece, proveedorRolesFalso, proveedorTareaFalso } from "../falsos/crece-falso.js";
import { Catalogo, InstaladorLocal, InstaladorNpm, Tienda, obligatorios, type ManifiestoTienda } from "../tienda/index.js";
import { corto } from "./formato.js";

void _b;
const CATALOGO_POR_DEFECTO = fileURLToPath(new URL("../../../catalogo/catalogo.db", import.meta.url));

const pct = (x: number) => `${Math.round(x * 100)} %`;
export function formatearCrecer(e: EventoCrecer): string {
  switch (e.tipo) {
    case "crecer.buscando": return `\n[crecer.buscando] «${corto(e.peticion, 90)}»\n   palabras: ${e.palabras.join(", ")} · en: ${e.fuentes.join(" y ")}`;
    case "crecer.encontrado": return [`[crecer.encontrado] ${e.total} candidato(s); ${e.candidatos.length === 1 ? "el mejor" : `los ${e.candidatos.length} mejores`} (ordenados por ${e.ordenadoPor}):`,
      ...e.candidatos.map((c, i) => `   ${i + 1}. ${corto(c.nombre, 40)} (${c.tipo}, ${c.origen === "instalado" ? "ya instalado" : "catálogo"}) encaje ${pct(c.encaje)}${c.instalable || c.origen === "instalado" ? "" : ` · no instalable: ${corto(c.motivoNoInstalable ?? "", 60)}`}\n      pide: ${c.pide.length ? c.pide.map((p) => corto(p, 70)).join(" | ") : "nada que se sepa"}${c.noSeSabe.length ? `\n      no se sabe: ${corto(c.noSeSabe.join("; "), 100)}` : ""}`),
      `   → ${e.decision}`].join("\n");
    case "crecer.creando": return e.fase === "pidiendo" ? `[crecer.creando] ${e.motivo}`
      : e.fase === "rechazada" ? `[crecer.creando] el modelo escribió algo no válido: ${e.motivo}`
      : `[crecer.creando] escrita una ${e.clase === "skill" ? "skill" : "servidor MCP"} «${e.nombre}» (${(e.ficheros ?? []).map((f) => `${f.ruta} ${f.bytes} B`).join(", ")}) en una carpeta efímera${e.avisos?.length ? `\n   avisos al leer el código: ${e.avisos.join("; ")}` : ""}`;
    case "crecer.probando": return `[crecer.probando] ${e.que === "sin" ? "SIN" : e.que === "con" ? "CON" : "caja"}${e.nombre ? ` «${e.nombre}»` : ""}: ${e.detalle}`;
    case "crecer.recibo": {
      const r = e.recibo; const m = (x: typeof r.con) => `${x.veredicto}${x.pasa ? " ✓" : " ✗"} · ${x.fichas} fichas · ${x.ficherosCambiados} fichero(s)${x.denegaciones ? ` · ${x.denegaciones} denegada(s)` : ""}`;
      return [`[crecer.recibo] «${r.nombre}» (${r.origen}) — verificación del proyecto: ${r.verificacion.hay ? `sí (${r.verificacion.origen})` : "no hay"}`, `   sin ella: ${m(r.sin)}`, `   con ella: ${m(r.con)}${r.con.tocoVerificacion ? " · TOCÓ LA VERIFICACIÓN" : ""}`, `   veredicto: ${r.veredicto === "mejora" ? "MEJORA" : "NO MEJORA"} — ${r.motivo}`, ...(r.avisos.length ? [`   avisos: ${corto(r.avisos.join(" | "), 160)}`] : [])].join("\n");
    }
    case "crecer.guardado": return `[crecer.guardado] «${e.nombre}» → ${e.etiqueta}. Queda en ${e.donde} (hash ${e.hash.slice(0, 12) || "—"}…); recibo en ${e.recibo}\n   para deshacerlo: ${e.deshacer}${e.compartir ? `\n   para la Tienda: ${e.compartir.estado === "lista" ? "empaquetado" : e.compartir.estado === "falta-licencia" ? "falta que elijas una licencia (--licencia MIT, Apache-2.0…)" : "NO se empaquetó"}${e.compartir.motivos.length ? ` — ${e.compartir.motivos.join("; ")}` : ""}` : ""}`;
    case "crecer.descartado": return `[crecer.descartado] «${e.nombre}»: ${e.motivo}\n   rastro en la raíz: ${e.rastro} fichero(s)${e.deshecho ? " (se deshizo la instalación)" : ""}`;
    case "crecer.lista-para-compartir": return `[crecer.lista-para-compartir] «${e.nombre}» (licencia ${e.licencia}) en ${e.paquete}: ${e.ficheros.join(", ")}\n   NO está publicado: publicarlo lo hace operador.`;
  }
}

function listaRaiz(raiz: string): string[] {
  const r: string[] = [];
  const rec = (rel: string) => { try { for (const e of readdirSync(path.join(raiz, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const x = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) rec(x); else r.push(x); } } catch { /* no existe */ } };
  rec("");
  return r;
}

async function conceder(m: ManifiestoTienda, todo: boolean): Promise<readonly string[] | null> {
  if (todo) return obligatorios(m);
  if (!process.stdin.isTTY || !process.stderr.isTTY) return null;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  console.error(`«${m.nombre}» pide:\n${m.permisos.filter((p) => p.obligatorio).map((p) => `  - ${p.clave}: ${p.detalle}`).join("\n")}`);
  const r = await new Promise<string>((res) => rl.question("¿Concedes esos permisos para instalarlo y probarlo? [s/N] ", res));
  rl.close();
  return /^s/i.test(r.trim()) ? obligatorios(m) : null;
}

export async function ejecutarCrecer(argv: string[], salidaEventos: (s: string) => void = console.log): Promise<number> {
  const { values } = parseArgs({ args: argv, allowPositionals: true, options: { crecer: { type: "string" }, "crecer-quitar": { type: "string" }, carpeta: { type: "string" }, falso: { type: "boolean" }, datos: { type: "string" }, raiz: { type: "string" }, licencia: { type: "string" }, json: { type: "boolean" }, modelo: { type: "string" }, "conceder-todo": { type: "boolean" }, catalogo: { type: "string" }, ayuda: { type: "boolean" } } });
  // Con --json, stdout lleva SOLO eventos (una notificación por línea); lo demás va a stderr.
  const salida = values.json ? (s: string) => console.error(s) : salidaEventos;
  const datos = path.resolve(values.datos ?? process.env.ESME_DATOS ?? path.join(homedir(), ".local", "share", "esme-harness"));
  if (values["crecer-quitar"] !== undefined) {
    const raiz = path.resolve(values.raiz ?? path.join(datos, "tienda-raiz"));
    const a = new AlmacenCreadas(raiz);
    const ok = a.quitar(values["crecer-quitar"]);
    quitarPaquete(raiz, values["crecer-quitar"]);
    salida(ok ? `«${values["crecer-quitar"]}» deshecha: quitadas su carpeta, su recibo y su bloqueo (y su paquete para la Tienda, si lo había).` : `No hay nada creado que se llame «${values["crecer-quitar"]}».`);
    return ok ? 0 : 1;
  }
  const peticion = (values.crecer ?? "").trim();
  if (!peticion) { salida('Uso: npm run esme -- --falso --crecer "<petición>" --carpeta <ruta>   (o --crecer demo)'); return 2; }
  const imprimir = values.json ? (e: EventoCrecer) => salidaEventos(JSON.stringify({ jsonrpc: "2.0", method: "evento", params: { sesion: "crecer", seq: e.n, evento: e } })) : (e: EventoCrecer) => salida(formatearCrecer(e));
  if (!values.falso) return crecerReal(peticion, values, datos, imprimir, salida);

  // ---- Con el modelo falso: catálogo, paquetes y proyectos de mentira, en carpetas temporales ----------------------------------------
  const trabajo = mkdtempSync(path.join("/var/tmp", "esme-crece-demo-"));
  const raiz = values.datos ? path.join(datos, "crecer-raiz") : path.join(trabajo, "harness");
  const home = path.join(trabajo, "home"); mkdirSync(home, { recursive: true });
  try {
    crearCatalogoFalso(path.join(trabajo, "catalogo.db"), filasCrece());
    const catalogo = new Catalogo(path.join(trabajo, "catalogo.db"));
    const tienda = new Tienda({ raiz, catalogo, instalador: new InstaladorLocal({ "@falso/csv": crearPaqueteCsvFalso(path.join(trabajo, "p-csv")), "@falso/hora": crearPaqueteCsvFalso(path.join(trabajo, "p-hora"), "@falso/hora"), "@falso/fechas": crearPaqueteCsvFalso(path.join(trabajo, "p-fechas"), "@falso/fechas") }), home });
    const roles = proveedorRolesFalso();
    const comun = (carpeta: string, pet: string): OpcionesCrecer => ({ peticion: pet, carpeta, raiz, catalogo, tienda, home, roles: { palabras: palabrasConModelo(roles, "falso-1"), ordenar: ordenadorConModelo(roles, "falso-1"), crear: creadorConModelo(roles, "falso-1") }, tarea: { proveedor: proveedorTareaFalso(), modelo: "falso-1" }, conceder: async (m) => { salida(`   (permisos que se conceden de mentira: ${obligatorios(m).join(", ")})`); return obligatorios(m); }, ...(values.licencia ? { licencia: values.licencia } : {}) });
    const una = async (carpeta: string, pet: string, licencia?: string): Promise<ResultadoCrecer> => {
      const g = crecer({ ...comun(carpeta, pet), ...(licencia ? { licencia } : {}) });
      let x = await g.next();
      while (!x.done) { imprimir(x.value); x = await g.next(); }
      salida(`=> resultado: ${x.value.estado}${x.value.nombre ? ` («${x.value.nombre}»)` : ""}${x.value.motivos.length ? ` — ${corto(x.value.motivos.join(" | "), 200)}` : ""}`);
      return x.value;
    };
    if (peticion !== "demo") {
      if (!values.carpeta) { salida("Falta --carpeta: la carpeta donde se hace la tarea (se trabaja en una copia aislada)."); return 2; }
      const r = await una(path.resolve(values.carpeta), peticion);
      salida(`\nEn la raíz del harness de la demostración (${values.datos ? raiz : "temporal, se borra"}): ${listaRaiz(raiz).length} fichero(s).`);
      return r.estado === "nada" ? 1 : 0;
    }
    salida("Demostración «Esme crece sola» con modelo, catálogo y paquetes DE MENTIRA (sin red; nada real se instala).\nLa raíz del harness empieza vacía: " + `${listaRaiz(raiz).length} ficheros.`);
    salida("\n════ 1. Una petición que YA EXISTE en el catálogo ════");
    const a = await una(crearProyectoVentas(path.join(trabajo, "ventas-de-ejemplo")), PETICION_EXISTE);
    salida(`\nLa carpeta de la persona sigue intacta (sin resumen.json). Instalado ahora: ${tienda.instalado().map((i) => `${i.id} (hash ${i.estadoHash})`).join(", ") || "nada"}.`);
    salida("\n════ 2. Una petición que NO existe: se CREA, se prueba y se queda ════");
    const b = await una(crearProyectoLineas(path.join(trabajo, "lineas-de-ejemplo")), PETICION_NO_EXISTE, values.licencia ?? "MIT");
    salida("\n════ 3. Algo creado que NO mejora: se descarta sin dejar rastro ════");
    const antes3 = listaRaiz(raiz).length;
    const c = await una(crearProyectoFotos(path.join(trabajo, "fotos-de-ejemplo")), PETICION_VACIA);
    salida(`   ficheros en la raíz antes y después de intentarlo: ${antes3} → ${listaRaiz(raiz).length}`);
    salida("\n════ Lo que quedó en la raíz del harness ════");
    for (const f of listaRaiz(raiz)) salida(`   ${f}`);
    salida("\n════ Deshacer: instalada del catálogo y creada ════");
    tienda.desinstalar("falso:csv");
    new AlmacenCreadas(raiz).quitar("contar-lineas-por-extension"); quitarPaquete(raiz, "contar-lineas-por-extension");
    salida(`   ficheros en la raíz después de deshacer: ${listaRaiz(raiz).length}${listaRaiz(raiz).length === 0 ? " (como al principio)" : " ¡QUEDÓ ALGO!"}`);
    catalogo.cerrar();
    return a.estado === "del-catalogo" && b.estado === "creada" && c.estado === "nada" && listaRaiz(raiz).length === 0 ? 0 : 1;
  } finally {
    rmSync(trabajo, { recursive: true, force: true });
  }
}

async function crecerReal(peticion: string, values: { carpeta?: string; modelo?: string; licencia?: string; raiz?: string; catalogo?: string; "conceder-todo"?: boolean }, datos: string, imprimir: (e: EventoCrecer) => void, salida: (s: string) => void): Promise<number> {
  if (!values.carpeta) { salida("Falta --carpeta: la carpeta donde se hace la tarea."); return 2; }
  if (!values.modelo) { salida("Falta --modelo (p. ej. deepseek/deepseek-chat) o usa --falso. La clave se lee de la variable de entorno del proveedor."); return 2; }
  await import("../adaptadores/pi/sin-telemetria.js");
  const { crearModelosPi, mensajeSiFaltaClave, crearProveedorPi } = await import("../adaptadores/pi/proveedor.js");
  const models = crearModelosPi();
  const [prov, ...resto] = values.modelo.split("/");
  const modelo = prov && resto.length ? models.getModel(prov, resto.join("/")) : undefined;
  if (!modelo) { salida(`Modelo no encontrado: ${values.modelo}. Usa proveedor/id.`); return 2; }
  const falta = await mensajeSiFaltaClave(models, modelo);
  if (falta) { salida(falta); return 3; }
  const proveedor = crearProveedorPi({ idProveedor: modelo.provider, models });
  const raiz = path.resolve(values.raiz ?? path.join(datos, "tienda-raiz"));
  const catalogo = new Catalogo(path.resolve(values.catalogo ?? process.env.ESME_CATALOGO ?? CATALOGO_POR_DEFECTO));
  const tienda = new Tienda({ raiz, catalogo, instalador: new InstaladorNpm() });
  try {
    const g = crecer({ peticion, carpeta: path.resolve(values.carpeta), raiz, catalogo, tienda, roles: { palabras: palabrasConModelo(proveedor, modelo.id), ordenar: ordenadorConModelo(proveedor, modelo.id), crear: creadorConModelo(proveedor, modelo.id) }, tarea: { proveedor, modelo: modelo.id }, conceder: (m) => conceder(m, values["conceder-todo"] === true), ...(values.licencia ? { licencia: values.licencia } : {}) });
    let x = await g.next();
    while (!x.done) { imprimir(x.value); x = await g.next(); }
    salida(`=> resultado: ${x.value.estado}${x.value.nombre ? ` («${x.value.nombre}»)` : ""}`);
    return x.value.estado === "nada" ? 1 : 0;
  } finally { catalogo.cerrar(); }
}
