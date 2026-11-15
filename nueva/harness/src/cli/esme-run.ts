// esme-run: ejecuta UNA tarea de punta a punta en una COPIA aislada de la carpeta, imprime los eventos según
// ocurren y, al acabar, la diferencia. La copia queda pendiente hasta --aplicar o --descartar.
//   npm run esme -- --falso --carpeta <ruta> "tarea"
//   npm run esme -- "tarea" --modelo <proveedor/id> --carpeta <ruta>
//   npm run esme -- --aplicar <id> | --descartar <id> | --diferencia <id>
//   npm run esme -- --reanudar <id> "otra tarea"  |  --reanudar <id> --volver <punto>  |  --sesiones
// La clave se lee SOLO de la variable de entorno del proveedor, al usarla. No se imprime ni se guarda.
import "../adaptadores/pi/sin-telemetria.js";
import { mkdtemp, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import type { CopiaAislada, Evento, Herramienta } from "../contratos/index.js";
import { notificacionDeEvento, codificarLinea } from "../contratos/index.js";
import { guionEscribirNota, guionIntentarSalir, proveedorFalso } from "../falsos/index.js";
import { AislamientoBwrap, SECRETOS_POR_DEFECTO, crearEjecutorOrden, resolverMascaras, zocalosPorDefecto } from "../aislamiento/index.js";
import { MODOS, MODO_POR_DEFECTO, crearPoliticaReal, type ModoPermisos } from "../politica/index.js";
import { corto, formatear } from "./formato.js";
import { aprobadorQueAcepta, aprobadorSinTerminal, crearAprobadorTerminal } from "./aprobador-terminal.js";
import { readFile } from "node:fs/promises";
import { ejecutarTurno } from "../nucleo/index.js";
import { crearHerramientasPi } from "../adaptadores/pi/herramientas.js";
import { crearCreadorCopias } from "../copias/index.js";
import { SesionEnDisco, guardarPunto, volverAPunto } from "../sesiones/index.js";

const AYUDA = `Uso: npm run esme -- "tarea" [--carpeta ruta] [--modelo proveedor/id] [--falso] [--datos ruta] [--modo m] [--red] [--bucle pi|propio] [--json]
  La tarea trabaja en una copia aislada de --carpeta; al acabar enseña la diferencia y deja la copia pendiente.
  --aplicar <id>     lleva el cambio de esa tarea a la carpeta real (falla sin tocar nada si la carpeta cambió).
  --descartar <id>   borra la copia de esa tarea; la carpeta real no se toca.
  --diferencia <id>  vuelve a enseñar la diferencia de una copia pendiente.
  --reanudar <id>    sigue la sesión <id> con otra tarea; con --volver <punto> restaura ficheros y sesión a ese punto.
  --sesiones         lista las sesiones guardadas.
  --datos            carpeta de datos del harness (sesiones y copias). Por defecto $ESME_DATOS o ~/.local/share/esme-harness.
  --modelo           modelo real, p. ej. deepseek/deepseek-chat. La clave se lee de la variable de entorno del proveedor.
  --falso            modelo falso, sin red ni clave; sin --carpeta usa una temporal con un LEEME.md.
  --modo             preguntar-siempre | auto-en-aislamiento (por defecto) | completo (SIN aislamiento: exige pedirlo y avisa).
                     En auto, las órdenes corren aisladas (solo escriben en la copia, sin red, sin ver secretos); lo que quiera
                     salir de la copia o usar la red se pregunta. Sin terminal, lo que se pregunta se deniega.
  --red              permite red dentro del aislamiento (sin preguntar).
  --tapar <ruta>     tapa también esta ruta (relativa a HOME o absoluta) dentro del aislamiento; se puede repetir.
  --diagnostico      dice qué aislamiento hay disponible, con qué versión, y qué secretos se taparían; no hace nada más.
  --guion            con --falso: «nota» (por defecto) o «fuera» (el modelo intenta escribir fuera de la copia: enseña el bloqueo).
  --permitir-ejecutar  contesta «una vez» a toda aprobación (solo para pruebas; no cambia el aislamiento).
  --bucle            pi (por defecto con modelo real) o propio (por defecto con --falso).
  --json             imprime cada evento como notificación JSON-RPC (una por línea).
  --crecer "<petición>" --carpeta <ruta>   «Esme crece sola»: busca lo que falta, lo prueba con tu tarea real o lo crea, y se queda solo con lo que mejora
                     (con --falso: demostración sin modelo ni red; \`--falso --crecer demo\` enseña las dos peticiones). Más: --licencia MIT, --crecer-quitar <nombre>.`;

async function enseñarDiferencia(copia: CopiaAislada, salida: (s: string) => void): Promise<void> {
  const dif = await copia.diferencias();
  salida(`\nDiferencia de la tarea ${copia.id} (${dif.length} fichero(s), copia ${copia.modo} en ${copia.ruta}):`);
  for (const d of dif) salida(`  ${d.tipo === "anadido" ? "+" : d.tipo === "borrado" ? "-" : "~"} ${d.ruta}`);
  const lineas = (await copia.parche()).split("\n");
  if (lineas.length > 1) salida(lineas.slice(0, 80).join("\n") + (lineas.length > 80 ? `\n… (${lineas.length - 80} líneas más)` : ""));
  const avisos = await copia.avisos();
  if (avisos.length > 0) {
    salida(`\nAVISOS del recibo (${avisos.length}): no bloquean nada, pero mira esto antes de aplicar:`);
    for (const a of avisos) salida(`  ! ${a}`);
  }
}

async function diagnostico(a: AislamientoBwrap, secretos: readonly string[], modo: ModoPermisos, red: boolean): Promise<void> {
  const e = await a.disponible();
  console.log("Aislamiento del sistema para las órdenes de shell");
  console.log(`  ${e.nombre}${e.version ? ` ${e.version}` : ""}: ${e.disponible ? "DISPONIBLE" : `NO disponible (${e.motivo ?? "sin motivo"})`}`);
  if (!e.disponible) console.log("  Sin aislamiento, una orden que no sea de perfil «completo» no se ejecuta: la política pregunta, y sin terminal deniega.");
  console.log("  Perfiles: solo-lectura (copia en solo lectura), escritura-en-copia (solo la copia con escritura), completo (SIN aislar).");
  console.log(`  Modo: ${modo}. Red dentro del aislamiento: ${red ? "permitida (--red)" : "no (se pregunta)"}.`);
  const lsm = await readFile("/sys/kernel/security/lsm", "utf8").catch(() => "");
  console.log(`  Landlock en el kernel: ${lsm.includes("landlock") ? "sí" : "no se ve"} (no se usa: no hay segunda capa).`);
  const m = await resolverMascaras(process.env.HOME, secretos, zocalosPorDefecto());
  const quitar = (p: string) => (process.env.HOME && p.startsWith(process.env.HOME + "/") ? "~" + p.slice(process.env.HOME.length) : p);
  console.log(`  Se taparían ${m.carpetas.length + m.ficheros.length} rutas que existen en este equipo (solo se mira si existen):`);
  for (const r of [...m.carpetas, ...m.ficheros]) console.log(`    ${quitar(r)}`);
}

async function main(): Promise<number> {
  if (process.argv.some((a) => a === "--crecer" || a === "--crecer-quitar" || a.startsWith("--crecer="))) return (await import("./crecer.js")).ejecutarCrecer(process.argv.slice(2));
  const iTienda = process.argv.indexOf("--tienda");
  if (iTienda >= 0) return (await import("./tienda.js")).ejecutarTienda(process.argv.slice(iTienda + 1));
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      modelo: { type: "string" }, carpeta: { type: "string" }, falso: { type: "boolean", default: false },
      "permitir-ejecutar": { type: "boolean", default: false }, bucle: { type: "string" },
      json: { type: "boolean", default: false }, ayuda: { type: "boolean", default: false },
      modo: { type: "string" }, red: { type: "boolean", default: false }, diagnostico: { type: "boolean", default: false },
      guion: { type: "string" }, tapar: { type: "string", multiple: true },
      datos: { type: "string" }, aplicar: { type: "string" }, descartar: { type: "string" }, diferencia: { type: "string" },
      reanudar: { type: "string" }, volver: { type: "string" }, sesiones: { type: "boolean", default: false },
    },
  });
  const tarea = positionals.join(" ").trim();
  const datos = path.resolve(values.datos ?? process.env.ESME_DATOS ?? path.join(homedir(), ".local", "share", "esme-harness"));
  const dirSesiones = path.join(datos, "sesiones");
  const copias = crearCreadorCopias({ datos });
  const salida = values.json ? (s: string) => console.error(s) : (s: string) => console.log(s);

  const accion = [values.aplicar, values.descartar, values.diferencia].filter((x) => x !== undefined).length;
  if (values.ayuda) { console.log(AYUDA); return 0; }

  const modo = (values.modo ?? MODO_POR_DEFECTO) as ModoPermisos;
  if (!MODOS.includes(modo)) { console.error(`--modo debe ser uno de: ${MODOS.join(", ")}.`); return 2; }
  const aislamiento = new AislamientoBwrap();
  const secretos = [...SECRETOS_POR_DEFECTO, ...(values.tapar ?? [])];
  if (values.diagnostico) { await diagnostico(aislamiento, secretos, modo, values.red); return 0; }

  if (values.sesiones) {
    const lista = SesionEnDisco.listar(dirSesiones);
    if (lista.length === 0) console.log("(sin sesiones)");
    const pendientes = new Set(await copias.listar());
    for (const s of lista) {
      console.log(`${s.id}  ${new Date(s.en).toISOString()}  ${s.entradas} entradas  ${pendientes.has(s.id) ? "copia PENDIENTE" : "sin copia"}  ${s.origen ?? ""}  «${corto(s.primera ?? "", 60)}»`);
    }
    return 0;
  }
  if (accion > 1) { console.error("Usa solo una de --aplicar, --descartar y --diferencia."); return 2; }
  const idAccion = values.aplicar ?? values.descartar ?? values.diferencia;
  if (idAccion !== undefined) {
    const copia = await copias.abrir(idAccion);
    if (!copia) { console.error(`No hay copia pendiente para la tarea ${idAccion}.`); return 2; }
    if (values.diferencia !== undefined) { await enseñarDiferencia(copia, console.log); return 0; }
    if (values.descartar !== undefined) { await copia.descartar(); console.log(`Copia de ${idAccion} descartada; la carpeta real no se tocó.`); return 0; }
    try {
      const avisos = await copia.avisos();
      const dif = await copia.aplicar();
      for (const a of avisos) console.log(`  ! AVISO: ${a}`);
      console.log(`Aplicado a ${copia.origen}: ${dif.length} fichero(s).`);
      for (const d of dif) console.log(`  ${d.tipo} ${d.ruta}`);
      return 0;
    } catch (e) {
      console.error(`No se aplicó: ${(e as Error).message}`);
      return 1;
    }
  }

  // Reanudar o crear.
  let sesion: SesionEnDisco;
  let copia: CopiaAislada;
  if (values.reanudar !== undefined) {
    sesion = SesionEnDisco.abrir(dirSesiones, values.reanudar, { cerrojo: true });
    const c = await copias.abrir(sesion.id);
    if (!c) { console.error(`La tarea ${sesion.id} ya no tiene copia pendiente (se aplicó o se descartó).`); return 2; }
    copia = c;
    if (values.volver !== undefined) {
      await volverAPunto(sesion, copia, values.volver);
      console.log(`Sesión ${sesion.id} y ficheros de la copia devueltos al punto ${values.volver}.`);
      if (!tarea) return 0;
    }
  } else {
    let carpeta = values.carpeta ? path.resolve(values.carpeta) : undefined;
    if (!tarea) { console.log(AYUDA); return 2; }
    if (!carpeta) {
      if (!values.falso) { console.error("Falta --carpeta: indica dónde trabaja el agente."); return 2; }
      carpeta = await mkdtemp(path.join(tmpdir(), "esme-run-"));
      await writeFile(path.join(carpeta, "LEEME.md"), "# Esme\nEsme es un harness: reúne tus IAs en una sola mente.\n");
      console.error(`(carpeta temporal: ${carpeta})`);
    }
    sesion = SesionEnDisco.crear(dirSesiones, { origen: carpeta, cerrojo: true });
    try {
      copia = await copias.crear(carpeta, { id: sesion.id });
    } catch (e) {
      console.error(`No se pudo crear la copia: ${(e as Error).message}`);
      return 1;
    }
    await guardarPunto(sesion, copia, "inicio");
  }
  if (!tarea) { console.log(AYUDA); return 2; }

  if (modo === "completo") console.error("AVISO: modo completo. Las órdenes correrán SIN aislamiento del sistema: pueden leer y escribir fuera de la copia y usar la red. Siguen vedados los secretos de la lista, el .git de la copia y las órdenes prohibidas.");
  const aprobador = values["permitir-ejecutar"] ? aprobadorQueAcepta
    : process.stdin.isTTY && process.stderr.isTTY ? crearAprobadorTerminal({ entrada: process.stdin, salida: process.stderr })
    : aprobadorSinTerminal;
  const bucle = values.bucle ?? (values.falso ? "propio" : "pi");
  if (bucle !== "pi" && bucle !== "propio") { console.error("--bucle debe ser «pi» o «propio»."); return 2; }
  const trabajo = copia.ruta;
  const ejecutor = crearEjecutorOrden({ aislamiento, secretos, soloLectura: await copia.rutasGit() });
  const herramientas: readonly Herramienta<never>[] = crearHerramientasPi(trabajo, { ejecutor, secretos });
  const politica = crearPoliticaReal({ modo, aislamiento, sesion, secretos, red: values.red });
  const comun = { politica, aprobador, sesion, carpeta: trabajo };
  let flujo: AsyncGenerator<Evento, unknown>;

  if (values.falso) {
    // «Fuera de la copia» de verdad: bajo /tmp el aislamiento tiene un /tmp privado y la escritura se perdería en silencio.
    const fuera = datos.startsWith("/tmp/") ? path.join("/var/tmp", `esme-FUERA-DE-LA-COPIA-${process.pid}.txt`) : path.join(datos, "FUERA-DE-LA-COPIA.txt");
    const guion = values.guion === "fuera" ? guionIntentarSalir(fuera) : guionEscribirNota();
    if (values.guion !== undefined && values.guion !== "fuera" && values.guion !== "nota") { console.error("--guion debe ser «nota» o «fuera»."); return 2; }
    flujo = ejecutarTurno({ ...comun, proveedor: proveedorFalso(guion), modelo: "falso-1", herramientas }, tarea);
  } else {
    if (!values.modelo) { console.error("Falta --modelo (p. ej. deepseek/deepseek-chat) o usa --falso."); return 2; }
    const { crearModelosPi, mensajeSiFaltaClave, crearProveedorPi } = await import("../adaptadores/pi/proveedor.js");
    const models = crearModelosPi();
    const [prov, ...resto] = values.modelo.includes("/") ? values.modelo.split("/") : [undefined, values.modelo];
    const idModelo = resto.join("/");
    const candidatos = prov ? [models.getModel(prov, idModelo)] : models.getModels().filter((m) => m.id === idModelo);
    const modelo = candidatos.length === 1 ? candidatos[0] : undefined;
    if (!modelo) { console.error(`Modelo no encontrado o ambiguo: ${values.modelo}. Usa proveedor/id.`); return 2; }
    const falta = await mensajeSiFaltaClave(models, modelo);
    if (falta) { console.error(falta); return 3; }
    if (bucle === "pi") {
      const { ejecutarTurnoPi } = await import("../adaptadores/pi/bucle.js");
      flujo = ejecutarTurnoPi({ ...comun, models, modelo, herramientas }, tarea);
    } else {
      flujo = ejecutarTurno({ ...comun, proveedor: crearProveedorPi({ idProveedor: modelo.provider, models }), modelo: modelo.id, herramientas }, tarea);
    }
  }

  let resultado = "";
  for (let x = await flujo.next(); !x.done; x = await flujo.next()) {
    const e = x.value;
    if (values.json) process.stdout.write(codificarLinea(notificacionDeEvento(e)));
    else console.log(formatear(e));
    if (e.tipo === "recibo") resultado = e.recibo.resultado;
  }
  const punto = await guardarPunto(sesion, copia, "fin-tarea");
  sesion.cerrar();
  await enseñarDiferencia(copia, salida);
  salida(`\nSesión ${sesion.id} guardada en ${sesion.ruta} (punto ${punto}).`);
  salida(`La copia queda PENDIENTE. Para llevar el cambio a ${copia.origen}:  npm run esme -- --aplicar ${sesion.id}`);
  salida(`Para descartarlo:  npm run esme -- --descartar ${sesion.id}   ·   para seguir:  npm run esme -- --reanudar ${sesion.id} "tarea"`);
  return resultado === "completado" ? 0 : 1;
}

main().then((c) => process.exit(c), (e: unknown) => { console.error(`Error: ${(e as Error).message}`); process.exit(1); });
