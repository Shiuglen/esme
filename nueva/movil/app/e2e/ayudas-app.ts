// Ayudas de las pruebas de punta a punta de la app: un harness de verdad (con o sin comprobación al final) y un teléfono emparejado.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { alAcabar, crearSocketWs, esperar, HARNESS, levantarPuente, temporal, type HarnessReal } from "../../puente/pruebas/ayudas/ayudas.js";
import { emparejar, type ClienteMovil, type Emparejamiento } from "../../puente/src/cliente-movil.js";
import type { Puente } from "../../puente/src/puente.js";

export { alAcabar, esperar, temporal };

/** El harness de verdad en modo `--falso`. `verificar`: comprueba al final de cada tarea (lo decide `.esme/verificar` de la carpeta). */
export async function harnessFalso(o: { verificar: boolean; plazoAprobacionS?: number }): Promise<HarnessReal> {
  const datos = temporal("esme-h-");
  const args = [path.join(HARNESS, "bin", "esme-servidor.mjs"), "--ws", "--falso", "--puerto", "0", "--datos", datos, "--plazo-aprobacion", String(o.plazoAprobacionS ?? 30), ...(o.verificar ? [] : ["--sin-verificar"])];
  const proc = spawn(process.execPath, args, { stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  proc.stderr?.on("data", (b: Buffer) => { err += b.toString(); });
  const ruta = path.join(datos, "servidor.json");
  await esperar(() => existsSync(ruta) || proc.exitCode !== null, 40_000, "el fichero de conexión del harness").catch((e) => { throw new Error(`${(e as Error).message}\n${err}`); });
  if (proc.exitCode !== null) throw new Error(`el harness no arrancó: ${err}`);
  const j = JSON.parse(readFileSync(ruta, "utf8")) as { ficha: string; ws: string };
  const h: HarnessReal = {
    datos, ficha: j.ficha, url: j.ws, proc,
    async cerrar() {
      if (proc.exitCode !== null) return;
      proc.kill("SIGTERM");
      await new Promise<void>((r) => { proc.once("exit", () => r()); setTimeout(() => { proc.kill("SIGKILL"); r(); }, 20_000).unref(); });
    },
  };
  alAcabar(() => h.cerrar());
  return h;
}

/** Un proyecto de mentira. `verificar`: contenido de `.esme/verificar` (o nada). */
export function proyecto(prefijo: string, verificar?: string): string {
  const d = temporal(prefijo);
  writeFileSync(path.join(d, "LEEME.md"), "# Mi proyecto\n");
  if (verificar !== undefined) {
    mkdirSync(path.join(d, ".esme"));
    writeFileSync(path.join(d, ".esme", "verificar"), verificar);
  }
  return d;
}

export async function telefono(harness: HarnessReal, carpetas: readonly string[]): Promise<{ puente: Puente; cliente: ClienteMovil; emparejamiento: Emparejamiento }> {
  const puente = await levantarPuente({ harnessDatos: harness.datos });
  for (const c of carpetas) puente.almacen.permitirCarpeta(c);
  const qr = puente.nuevoCodigoQr().texto;
  const r = await emparejar(qr, { nombre: "Móvil de pruebas", crearSocket: crearSocketWs, esperaInicialMs: 30 });
  alAcabar(() => r.cliente.cerrar());
  return { puente, cliente: r.cliente, emparejamiento: r.emparejamiento };
}
