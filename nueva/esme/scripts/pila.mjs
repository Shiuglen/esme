// Levanta TODA la pila (harness con modelo falso + app) en una carpeta de datos propia y un puerto propio, para las pruebas y las capturas.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
export async function levantarPila({ puerto = 4748 } = {}) {
  const datos = mkdtempSync(path.join(tmpdir(), "esme-cero-"));
  const hijo = spawn(process.execPath, [path.join(aqui, "abrir.mjs"), "--sin-ventana"], { env: { ...process.env, ESME_PUERTO: String(puerto), ESME_DATOS_CERO: datos }, stdio: ["ignore", "pipe", "pipe"] });
  let salida = "";
  hijo.stdout.on("data", (d) => { salida += d; }); hijo.stderr.on("data", (d) => { salida += d; });
  const url = `http://127.0.0.1:${puerto}`;
  for (let i = 0; i < 400; i++) {
    if (salida.includes("lista en http")) break;
    if (hijo.exitCode !== null) throw new Error(`la pila se cerró:\n${salida}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!salida.includes("lista en http")) throw new Error(`la pila no arrancó en 40 s:\n${salida}`);
  const cerrar = async () => {
    hijo.kill("SIGTERM");
    await new Promise((r) => { const t = setTimeout(() => { hijo.kill("SIGKILL"); r(); }, 6000); hijo.on("exit", () => { clearTimeout(t); r(); }); });
    rmSync(datos, { recursive: true, force: true });
  };
  return { url, datos, cerrar, salida: () => salida, existe: (r) => existsSync(path.join(datos, r)) };
}
