// esme-cliente: lanza una tarea contra un esme-servidor, enseña los eventos en vivo, pregunta las aprobaciones si hay terminal y,
// al final, enseña la diferencia, los avisos y el recibo de la verificación.
//   esme-cliente --datos <ruta> --carpeta <ruta> [--modelo m] "tarea"       (lee la dirección y la ficha de <datos>/servidor.json)
//   esme-cliente --ws ws://127.0.0.1:PUERTO --ficha-fichero <ruta> ...      (la ficha NUNCA va como argumento)
//   esme-cliente --datos <ruta> --lista | --info | --aplicar ID | --descartar ID | --diferencia ID | --verificar ID | --cancelar ID | --seguir ID "texto"
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { ClienteEsme, atenderAprobaciones, conectar } from "../cliente/index.js";
import { leerFichaConexion } from "../servidor/ficha.js";
import { aprobadorQueAcepta, aprobadorSinTerminal, crearAprobadorTerminal } from "./aprobador-terminal.js";
import { corto, formatearProtocolo } from "./formato.js";
import type { EventoProtocolo, EstadoTarea } from "../protocolo/esquemas.js";

const AYUDA = `Uso: esme-cliente [--datos ruta | --ws url --ficha-fichero ruta] "tarea" --carpeta ruta [--modelo m] [--modo m] [--red] [--sin-verificar]
  --datos ruta        carpeta de datos del servidor: de ahí se lee <datos>/servidor.json (dirección y ficha). Por defecto $ESME_DATOS o ~/.local/share/esme-harness.
  --ws url            dirección del servidor (con --ficha-fichero, o la variable ESME_FICHA). La ficha no se acepta como argumento.
  --lista | --info    sesiones guardadas / datos del servidor.
  --diferencia ID | --aplicar ID | --descartar ID | --verificar ID | --cancelar ID
  --seguir ID "texto" otra instrucción en la misma sesión (también retoma una cortada).
  --permitir-ejecutar contesta «una vez» a toda aprobación (solo pruebas).
  --json              imprime los eventos como líneas JSON.`;

const TERMINALES: readonly EstadoTarea[] = ["terminada", "cancelada", "cortada", "error"];

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      datos: { type: "string" }, ws: { type: "string" }, "ficha-fichero": { type: "string" }, carpeta: { type: "string" }, modelo: { type: "string" }, modo: { type: "string" },
      red: { type: "boolean", default: false }, "sin-verificar": { type: "boolean", default: false }, lista: { type: "boolean", default: false }, info: { type: "boolean", default: false },
      diferencia: { type: "string" }, aplicar: { type: "string" }, descartar: { type: "string" }, verificar: { type: "string" }, cancelar: { type: "string" }, seguir: { type: "string" },
      "permitir-ejecutar": { type: "boolean", default: false }, json: { type: "boolean", default: false }, ayuda: { type: "boolean", default: false },
    },
  });
  if (values.ayuda) { console.log(AYUDA); return 0; }
  const texto = positionals.join(" ").trim();
  const datos = path.resolve(values.datos ?? process.env.ESME_DATOS ?? path.join(homedir(), ".local", "share", "esme-harness"));
  let url: string; let ficha: string;
  try {
    if (values.ws) {
      const f = values["ficha-fichero"] ? readFileSync(values["ficha-fichero"], "utf8").trim() : process.env.ESME_FICHA;
      if (!f) throw new Error("con --ws hace falta --ficha-fichero <ruta> o la variable ESME_FICHA");
      url = values.ws; ficha = f;
    } else { const f = leerFichaConexion(datos); url = f.ws; ficha = f.ficha; }
  } catch (e) { console.error(`No se puede conectar: ${(e as Error).message}`); return 2; }

  const salida = values.json ? (s: string) => console.error(s) : (s: string) => console.log(s);
  let cliente: ClienteEsme;
  try { cliente = await conectar({ ws: url, ficha, nombre: "esme-cliente", capacidades: ["aprobaciones"] }); }
  catch (e) { console.error(`No se pudo conectar a ${url}: ${(e as Error).message}`); return 2; }
  try {
    if (values.info) { console.log(JSON.stringify(await cliente.servidorInfo(), null, 2)); return 0; }
    if (values.lista) {
      const { sesiones } = await cliente.lista();
      if (sesiones.length === 0) console.log("(sin sesiones)");
      for (const s of sesiones) console.log(`${s.id}  ${new Date(s.en).toISOString()}  ${s.estado.padEnd(10)}  seq ${s.seq}  ${s.origen ?? ""}  «${corto(s.primera ?? "", 60)}»`);
      return 0;
    }
    if (values.diferencia) { await enseñarCopia(cliente, values.diferencia, salida); return 0; }
    if (values.aplicar) { const r = await cliente.aplicar(values.aplicar); console.log(`Aplicado: ${r.aplicados.length} fichero(s).`); for (const d of r.aplicados) console.log(`  ${d.tipo} ${d.ruta}`); return 0; }
    if (values.descartar) { await cliente.descartar(values.descartar); console.log("Copia descartada; la carpeta real no se tocó."); return 0; }
    if (values.cancelar) { const r = await cliente.cancelar(values.cancelar); console.log(r.estabaEnMarcha ? "Cancelada." : "No había nada en marcha."); return 0; }
    if (values.verificar) { const { recibo } = await cliente.verificar(values.verificar); enseñarRecibo(recibo, salida); return recibo.veredicto === "comprobado" ? 0 : 1; }

    let id: string;
    let verificar = !values["sin-verificar"];
    if (values.seguir) {
      if (!texto) { console.error("Falta el texto de la instrucción."); return 2; }
      await cliente.suscribir(values.seguir);
      id = (await cliente.seguir({ sesion: values.seguir, texto, verificar })).sesion;
    } else {
      if (!texto) { console.log(AYUDA); return 2; }
      if (!values.carpeta) { console.error("Falta --carpeta: indica dónde trabaja el agente."); return 2; }
      const r = await cliente.crearSesion({
        carpeta: path.resolve(values.carpeta), tarea: texto, verificar, ...(values.modelo ? { modelo: values.modelo } : {}),
        ...(values.modo ? { modo: values.modo as "auto-en-aislamiento" } : {}), ...(values.red ? { red: true } : {}),
      });
      id = r.sesion;
      salida(`Tarea ${id} creada en la copia ${r.copia.ruta}. Comprobaciones previstas: ${r.comprobaciones.map((c) => c.nombre).join(", ") || "ninguna detectada"}.`);
    }
    const aprobador = values["permitir-ejecutar"] ? aprobadorQueAcepta : process.stdin.isTTY && process.stderr.isTTY ? crearAprobadorTerminal({ entrada: process.stdin, salida: process.stderr }) : aprobadorSinTerminal;
    const parar = atenderAprobaciones(cliente, id, aprobador);
    let estadoFinal: EstadoTarea | undefined;
    let recibo: Extract<EventoProtocolo, { tipo: "verificacion.recibo" }> | undefined;
    for await (const { evento } of cliente.eventos({ sesion: id })) {
      if (values.json) console.log(JSON.stringify(evento)); else console.log(formatearProtocolo(evento));
      if (evento.tipo === "tarea.estado" && TERMINALES.includes(evento.estado)) {
        estadoFinal = evento.estado;
        if (evento.estado !== "terminada" || !verificar) break;
      }
      if (evento.tipo === "verificacion.recibo") { recibo = evento; break; }
    }
    parar();
    await enseñarCopia(cliente, id, salida);
    if (recibo) enseñarRecibo(recibo.recibo, salida);
    salida(`\nSesión ${id}. Para llevar el cambio:  esme-cliente --datos ${datos} --aplicar ${id}   ·   descartar: --descartar ${id}   ·   seguir: --seguir ${id} "texto"`);
    if (estadoFinal !== "terminada") return 1;
    return recibo && recibo.recibo.veredicto === "no-paso" ? 3 : 0;
  } catch (e) {
    console.error(`Error: ${(e as Error).message}`);
    return 1;
  } finally { await cliente.cerrar(); }
}

async function enseñarCopia(cliente: ClienteEsme, id: string, salida: (s: string) => void): Promise<void> {
  const d = await cliente.diferencia(id);
  salida(`\nDiferencia de la tarea ${id} (${d.archivos.length} fichero(s)):`);
  for (const f of d.archivos) salida(`  ${f.tipo === "anadido" ? "+" : f.tipo === "borrado" ? "-" : "~"} ${f.ruta}`);
  const lineas = d.parche.split("\n");
  if (lineas.length > 1) salida(lineas.slice(0, 60).join("\n") + (lineas.length > 60 || d.truncado ? "\n… (parche recortado)" : ""));
  const { avisos } = await cliente.avisos(id);
  if (avisos.length > 0) { salida(`\nAVISOS del recibo (${avisos.length}): no bloquean nada, pero mira esto antes de aplicar:`); for (const a of avisos) salida(`  ! ${a}`); }
}

function enseñarRecibo(r: import("../verificacion/esquema.js").ReciboVerificacion, salida: (s: string) => void): void {
  salida(`\nVERIFICACIÓN: ${r.veredicto.toUpperCase()} · ${r.resumen}`);
  for (const c of r.comprobaciones) {
    salida(`  ${c.paso ? "✓" : "✗"} ${c.nombre} · ${c.estado} · ${Math.round(c.ms)} ms${c.motivo ? ` · ${c.motivo}` : ""}`);
    if (!c.paso && c.salida) salida(c.salida.split("\n").slice(-12).map((l) => `      ${l}`).join("\n"));
  }
  for (const a of r.avisos) salida(`  ${a}`);
  for (const d of r.dependencias.omitidas) salida(`  dependencias sin montar: ${d.ruta}: ${d.motivo}`);
}

main().then((c) => process.exit(c), (e: unknown) => { console.error(`Error: ${(e as Error).message}`); process.exit(1); });
