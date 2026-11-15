// `esme --tienda <acción>`: la Tienda desde la terminal (buscar, ficha, probar, instalar, desinstalar, instalado) y una demostración
// con un servidor de MENTIRA que enseña probar, instalar y deshacer sin tocar internet ni instalar nada real.
//   npm run esme -- --tienda demo
//   npm run esme -- --tienda buscar <palabras> [--catalogo ruta]
//   npm run esme -- --tienda ficha|probar|instalar|desinstalar <id> [--catalogo ruta] [--raiz ruta] [--conceder a,b | --conceder-todo]
//   npm run esme -- --tienda instalado [--raiz ruta]
// Sin `--paquete-local`, instalar baja el paquete con npm DENTRO del aislamiento y con red (`--ignore-scripts`).
import { mkdirSync, mkdtempSync, rmSync, readdirSync, existsSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { crearCatalogoFalso, crearPaqueteFalso, filasDeMentira } from "../falsos/tienda-falsa.js";
import { Catalogo, InstaladorLocal, InstaladorNpm, Tienda, obligatorios, type EventoTienda, type Instalador } from "../tienda/index.js";
import { corto } from "./formato.js";

const CATALOGO_POR_DEFECTO = fileURLToPath(new URL("../../../catalogo/catalogo.db", import.meta.url));

function enseñarEvento(e: EventoTienda, salida: (s: string) => void): void {
  if (e.tipo === "instalacion-pedida") {
    salida(`\n== ${e.nombre} (${e.id}) — ${e.clase}, versión ${e.version}`);
    salida(`   viene de: ${e.origen.fuente} · ${e.origen.repo} · firma: ${e.firma.firmada ? `firmada por ${e.firma.por}` : e.firma.nota}`);
    if (!e.instalable) salida(`   NO se puede instalar: ${e.motivoNoInstalable}`);
    for (const p of e.permisos) salida(`   ${p.obligatorio ? "[obligatorio]" : "[opcional]   "} ${p.clave}: ${p.detalle}${p.conocido ? "" : "  (no lo dice la fuente)"}`);
    if (e.noSeSabe.length) salida(`   lo que NO se sabe: ${e.noSeSabe.join("; ")}`);
  } else if (e.tipo === "instalacion-probada") salida(`   prueba en la caja: ${e.ok ? "PASÓ" : "NO pasó"} — ${e.herramientas} herramienta(s), ≈${e.fichasTotal} fichas en contexto${e.violaciones.length ? `; violaciones: ${e.violaciones.join("; ")}` : ""}${e.motivos.length ? `; ${e.motivos.join("; ")}` : ""}`);
  else if (e.tipo === "instalacion-hecha") salida(`   INSTALADA ${e.id} (hash ${e.hash.slice(0, 12)}…, permisos: ${e.permisos.join(", ") || "ninguno"})`);
  else salida(`   DESINSTALADA ${e.id}`);
}

function lista(dir: string): string[] {
  const r: string[] = [];
  const rec = (d: string) => { for (const n of readdirSync(d).sort()) { const p = path.join(d, n); if (statSync(p).isDirectory()) rec(p); else r.push(path.relative(dir, p)); } };
  if (existsSync(dir)) rec(dir);
  return r;
}

async function demostracion(salida: (s: string) => void): Promise<number> {
  const trabajo = mkdtempSync(path.join(tmpdir(), "esme-demo-tienda-"));
  const home = mkdtempSync(path.join("/var/tmp", "esme-demo-home-"));
  try {
    crearCatalogoFalso(path.join(trabajo, "catalogo.db"), filasDeMentira());
    const paquetes = {
      "@falso/ok": crearPaqueteFalso(path.join(trabajo, "p-ok"), { nombre: "@falso/ok" }),
      "@falso/lee-home": crearPaqueteFalso(path.join(trabajo, "p-lee"), { nombre: "@falso/lee-home", modo: "leer-home", objetivo: path.join(home, "secreto.txt") }),
    };
    const raiz = path.join(trabajo, "harness");
    mkdirSync(raiz);
    const catalogo = new Catalogo(path.join(trabajo, "catalogo.db"));
    const tienda = new Tienda({ raiz, catalogo, instalador: new InstaladorLocal(paquetes), home });
    salida("Demostración con paquetes y catálogo DE MENTIRA (sin internet, nada real se instala).");
    salida(`Raíz del harness de la demo: ${raiz} (antes: ${lista(raiz).length} ficheros)`);
    salida("\n1) Buscar «hora»:");
    for (const r of tienda.buscar("hora")) salida(`   ${r.id} — ${corto(r.titulo || r.nombre, 40)} (${r.tipo}${r.instalable ? "" : ", no instalable"})`);

    salida("\n2) Instalar SIN permisos: solo enseña qué pide");
    const sin = await tienda.instalar("falso:ok");
    sin.eventos.forEach((e) => enseñarEvento(e, salida));
    salida(`   resultado: ${sin.estado} (${sin.motivos.join("; ")})`);

    salida("\n3) PROBAR en una caja (sin red, sin ver el HOME):");
    const ok = await tienda.probar("falso:ok");
    ok.eventos.slice(1).forEach((e) => enseñarEvento(e, salida));
    salida(`   llamada de prueba: ${ok.prueba.llamadaPrueba ? `${ok.prueba.llamadaPrueba.herramienta} → «${ok.prueba.llamadaPrueba.salida}»` : "(ninguna inofensiva)"}`);

    salida("\n4) Probar uno que intenta leer tu HOME sin pedirlo:");
    const mal = await tienda.instalar("falso:lee-home", { concedido: obligatorios(tienda.manifiestoDe("falso:lee-home")) });
    mal.eventos.slice(1).forEach((e) => enseñarEvento(e, salida));
    salida(`   resultado: ${mal.estado} — no se instaló nada (${lista(raiz).length} ficheros en la raíz)`);

    salida("\n5) INSTALAR el bueno con los permisos obligatorios:");
    const r = await tienda.instalar("falso:ok", { concedido: obligatorios(tienda.manifiestoDe("falso:ok")) });
    r.eventos.slice(1).forEach((e) => enseñarEvento(e, salida));
    salida(`   ficheros en la raíz: ${lista(raiz).join(", ").slice(0, 200)}…`);
    for (const i of tienda.instalado()) salida(`   instalado: ${i.id} v${i.version} hash ${i.hash.slice(0, 12)}… hash en disco: ${i.estadoHash}`);

    salida("\n6) DESHACER:");
    const d = tienda.desinstalar("falso:ok");
    d.eventos.forEach((e) => enseñarEvento(e, salida));
    const despues = lista(raiz);
    salida(`   ficheros en la raíz después: ${despues.length} → ${despues.length === 0 ? "el harness quedó exactamente como estaba" : "¡QUEDÓ ALGO!"}`);
    catalogo.cerrar();
    return despues.length === 0 && r.estado === "instalado" && mal.estado === "rechazado" ? 0 : 1;
  } finally {
    rmSync(trabajo, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
}

export async function ejecutarTienda(argv: string[], salida: (s: string) => void = console.log): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: { catalogo: { type: "string" }, raiz: { type: "string" }, conceder: { type: "string" }, "conceder-todo": { type: "boolean" }, "paquete-local": { type: "string", multiple: true } },
  });
  const [accion, ...resto] = positionals;
  if (!accion || accion === "demo") return demostracion(salida);
  const raiz = path.resolve(values.raiz ?? path.join(process.env.ESME_DATOS ?? path.join(homedir(), ".local/share/esme-harness"), "tienda-raiz"));
  const locales: Record<string, string> = {};
  for (const x of values["paquete-local"] ?? []) { const i = x.indexOf("="); if (i > 0) locales[x.slice(0, i)] = path.resolve(x.slice(i + 1)); }
  const instalador: Instalador = Object.keys(locales).length > 0 ? new InstaladorLocal(locales) : new InstaladorNpm();
  const catalogo = new Catalogo(path.resolve(values.catalogo ?? process.env.ESME_CATALOGO ?? CATALOGO_POR_DEFECTO));
  const tienda = new Tienda({ raiz, catalogo, instalador });
  try {
    const id = resto.join(" ");
    if (accion === "instalado") { for (const i of tienda.instalado()) salida(`${i.id} v${i.version} hash ${i.hash.slice(0, 12)}… (${i.estadoHash}) permisos: ${i.permisos.join(", ")}`); return 0; }
    if (!id) { salida(`Falta el id o las palabras. Uso: --tienda ${accion} <id>`); return 2; }
    if (accion === "buscar") { for (const r of tienda.buscar(id)) salida(`${r.id} — ${corto(r.titulo || r.nombre, 50)} (${r.tipo}${r.instalable ? "" : ", no instalable"}) ${corto(r.descripcion, 80)}`); return 0; }
    const concedido = values["conceder-todo"] ? obligatorios(tienda.manifiestoDe(id)) : values.conceder?.split(",").filter(Boolean);
    if (accion === "ficha") { const f = tienda.ficha(id); salida(JSON.stringify(f, null, 2)); return 0; }
    if (accion === "probar") { const r = await tienda.probar(id, concedido ? { concedido } : {}); r.eventos.forEach((e) => enseñarEvento(e, salida)); return r.prueba.ok ? 0 : 1; }
    if (accion === "instalar") { const r = await tienda.instalar(id, concedido ? { concedido } : {}); r.eventos.forEach((e) => enseñarEvento(e, salida)); salida(`resultado: ${r.estado}${r.motivos.length ? ` — ${r.motivos.join("; ")}` : ""}`); return r.estado === "instalado" ? 0 : r.estado === "pide-permiso" ? 3 : 1; }
    if (accion === "desinstalar") { const r = tienda.desinstalar(id); r.eventos.forEach((e) => enseñarEvento(e, salida)); salida(`resultado: ${r.estado}${r.motivo ? ` — ${r.motivo}` : ""}`); return r.estado === "rechazado" ? 1 : 0; }
    salida(`Acción desconocida: ${accion}. Usa buscar, ficha, probar, instalar, desinstalar, instalado o demo.`);
    return 2;
  } finally { catalogo.cerrar(); }
}
