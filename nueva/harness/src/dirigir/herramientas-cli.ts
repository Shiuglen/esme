// Utilidades puras para las subórdenes CLI de `esme-dirigir` (`diagnosticar-nodo`, `ensayar`, `--mente-url`).
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import type { VeredictoEnsayo } from "../ensayo/index.js";
import { esUrlLoopbackValida } from "../memoria/index.js";
import type { DiagnosticoNodo } from "../remoto/index.js";
import { ErrorDirigir } from "./bucle.js";
import { verificarRecibo, type ReciboDirigir } from "./recibo.js";

const IGNORAR_DIRS = new Set(["node_modules", ".git", "dist", "out", "build"]);
const ES_ARTEFACTO_AUXILIAR = /(?:^|\/)(?:ubicacion\.json|.*\.(?:sarif|intoto|a2ui)\.json)$/i;

/** Valida que una URL de Mente Viva sea estrictamente HTTP loopback sin credenciales, ruta ni query (anti-SSRF). */
export function validarUrlMente(raw: string): string {
  const limpia = raw.trim();
  if (!limpia) throw new ErrorDirigir("--mente-url no puede estar vacía.", "uso");
  if (!esUrlLoopbackValida(limpia)) {
    throw new ErrorDirigir(
      `--mente-url solo admite HTTP en loopback sin credenciales ni ruta (p. ej. http://127.0.0.1:8765): recibido «${raw}».`,
      "uso",
    );
  }
  return limpia;
}

/** Parsea `<usuario@host>` exigiendo exactamente un `@` con usuario y host no vacíos. */
export function parsearDestinoSsh(destino: string): { readonly usuario: string; readonly host: string } {
  const s = destino.trim();
  const idx = s.indexOf("@");
  if (idx <= 0 || idx !== s.lastIndexOf("@") || idx >= s.length - 1) {
    throw new ErrorDirigir(`Destino SSH inválido («${destino}»): usa el formato <usuario@host>.`, "uso");
  }
  return { usuario: s.slice(0, idx), host: s.slice(idx + 1) };
}

/** Valida un objeto JSON como `ReciboDirigir` sellado (esquema + huella SHA-256 intacta). */
function validarObjetoRecibo(json: unknown, origen: string): ReciboDirigir {
  const v = verificarRecibo(json);
  if (!v.esquema) {
    throw new ErrorDirigir(`El archivo ${origen} no es un recibo de Esme válido (${v.errores.join("; ")}).`, "uso");
  }
  if (!v.huellaCoincide) {
    throw new ErrorDirigir(`El recibo ${origen} no coincide con su huella SHA-256: fue alterado después de sellarlo.`, "uso");
  }
  return json as ReciboDirigir;
}

/**
 * Carga y verifica (esquema + huella SHA-256) uno o más `ReciboDirigir` desde:
 *  - un archivo `.json` (un único recibo o un array de recibos), o
 *  - una carpeta (busca `recibo.json` recursivamente o archivos `*.json` de recibos, ignorando `.sarif.json`, `.intoto.json`, `.a2ui.json` y `ubicacion.json`).
 */
export async function cargarRecibosDesdeRuta(ruta: string): Promise<ReciboDirigir[]> {
  const abs = path.resolve(ruta);
  const info = await stat(abs).catch(() => undefined);
  if (!info) throw new ErrorDirigir(`No existe la ruta de recibos: ${ruta}`, "uso");

  if (info.isFile()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(abs, "utf8"));
    } catch {
      throw new ErrorDirigir(`El archivo ${abs} no contiene JSON válido.`, "uso");
    }
    if (Array.isArray(parsed)) {
      if (parsed.length === 0) throw new ErrorDirigir(`La lista de recibos en ${abs} está vacía.`, "uso");
      return parsed.map((item, idx) => validarObjetoRecibo(item, `${abs}[${idx}]`));
    }
    return [validarObjetoRecibo(parsed, abs)];
  }

  if (!info.isDirectory()) {
    throw new ErrorDirigir(`La ruta ${ruta} debe ser un archivo JSON o una carpeta de recibos.`, "uso");
  }

  const archivos: string[] = [];
  const visitados = new Set<string>();
  const recorrer = async (dir: string): Promise<void> => {
    const real = await realpath(dir).catch(() => dir);
    if (visitados.has(real)) return;
    visitados.add(real);
    const entradas = (await readdir(dir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entradas) {
      if (IGNORAR_DIRS.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        await recorrer(full);
      } else if (e.isFile() && e.name.endsWith(".json") && !ES_ARTEFACTO_AUXILIAR.test(e.name)) {
        archivos.push(full);
      }
    }
  };
  await recorrer(abs);

  const recibosJson = archivos.filter((f) => path.basename(f) === "recibo.json");
  const lista = recibosJson.length > 0 ? recibosJson : archivos;
  if (lista.length === 0) {
    throw new ErrorDirigir(`No se encontraron recibos JSON en ${abs}.`, "uso");
  }

  const recibos: ReciboDirigir[] = [];
  for (const archivo of lista) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(archivo, "utf8"));
    } catch {
      throw new ErrorDirigir(`El archivo ${archivo} no contiene JSON válido.`, "uso");
    }
    if (Array.isArray(parsed)) {
      for (let i = 0; i < parsed.length; i++) recibos.push(validarObjetoRecibo(parsed[i], `${archivo}[${i}]`));
    } else {
      recibos.push(validarObjetoRecibo(parsed, archivo));
    }
  }
  return recibos;
}

/** Formatea un diagnóstico de nodo remoto para terminal. */
export function formatearDiagnosticoNodo(d: DiagnosticoNodo): string[] {
  const herr = (nombre: string, h: { presente: boolean; funcional?: boolean; version?: string }) =>
    `${nombre}=${h.presente ? (h.funcional === false ? "presente(no-funcional)" : "ok") : "no"}${h.version ? `(${h.version})` : ""}`;
  const lineas = [
    `NODO ${d.destino}: ${d.estado.toUpperCase()} (${d.latenciaMs} ms · ${d.viajesSsh} viaje SSH)`,
    `  Autenticación por llave: ${d.autenticacionLlave.ok ? "ok" : `fallo (${d.autenticacionLlave.detalle ?? "sin detalle"})`}`,
    `  sshd (${d.sshd.fuente}): PasswordAuthentication=${d.sshd.passwordAuthentication} · KbdInteractive=${d.sshd.kbdInteractiveAuthentication} · PermitRootLogin=${d.sshd.permitRootLogin}`,
    `  Recursos: disco libre ${d.recursos.discoLibreMb ?? "sin dato"} MB · RAM libre ${d.recursos.ramDisponibleMb ?? "sin dato"}/${d.recursos.ramTotalMb ?? "sin dato"} MB`,
    `  Herramientas: ${herr("bwrap", d.herramientas.bwrap)} · ${herr("podman", d.herramientas.podman)} · ${herr("node", d.herramientas.node)} · ${herr("git", d.herramientas.git)} · ${herr("tar", d.herramientas.tar)}`,
    `  Aislamiento usuario: root=${d.aislamientoUsuario.esRoot ? "sí" : "no"} · homeRestringido=${d.aislamientoUsuario.homeRestringido ? "sí" : "no"} · otrosHomesLegibles=${d.aislamientoUsuario.otrosHomesLegibles}`,
  ];
  if (d.hallazgos.length > 0) {
    lineas.push("  Hallazgos:");
    for (const h of d.hallazgos) {
      lineas.push(`    [${h.severidad.toUpperCase()}] ${h.codigo}: ${h.mensaje}${h.remediacion ? ` → ${h.remediacion}` : ""}`);
    }
  }
  return lineas;
}

/** Formatea un veredicto de ensayo contrafactual «Nada cambia sin ensayo» para terminal. */
export function formatearVeredictoEnsayo(
  v: VeredictoEnsayo & { readonly emparejamiento?: { readonly soloEnBase: readonly string[]; readonly soloEnCandidato: readonly string[] } },
): string[] {
  const r = v.resumen;
  const pct = (x: number | null) => (x === null ? "sin dato" : `${(x * 100).toFixed(1)} %`);
  const lineas = [
    `VEREDICTO ENSAYO: ${v.veredicto}`,
    `  Candidato: ${v.candidato.nombre} (${v.candidato.tipo})`,
    `  Tareas emparejadas: ${r.totalTareas} (base ${r.exitosBase}/${r.totalTareas} [${pct(r.tasaBase)}] → candidato ${r.exitosCandidato}/${r.totalTareas} [${pct(r.tasaCandidato)}])`,
    `  Wilson candidato: [${pct(r.wilsonCandidato.bajo)}, ${pct(r.wilsonCandidato.alto)}] · McNemar: mejoras=${v.mcnemar.mejoras}, regresiones=${v.mcnemar.regresiones}, p=${v.mcnemar.pValorBilateral.toFixed(4)}`,
    ...v.razones.map((razon) => `  · ${razon}`),
  ];
  if (v.emparejamiento && (v.emparejamiento.soloEnBase.length > 0 || v.emparejamiento.soloEnCandidato.length > 0)) {
    lineas.push(`  Sin emparejar: soloEnBase=${v.emparejamiento.soloEnBase.length}, soloEnCandidato=${v.emparejamiento.soloEnCandidato.length}`);
  }
  lineas.push(`  Huella: sha256:${v.huella.valor}`);
  return lineas;
}
