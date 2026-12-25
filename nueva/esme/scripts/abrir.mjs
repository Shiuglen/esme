// `npm run abrir` (o `npm run esme`): lo comprueba, levanta el harness (modelo falso) y la app, y abre la ventana. Ctrl+C lo cierra todo.
// Nada de `npx`: con npx, matar el proceso no mata al hijo `node`.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { clavesDeArchivo, clavesPuestas, entornoLimpio } from "./entorno-limpio.mjs";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const cara = path.resolve(aqui, "..");
const nueva = path.resolve(cara, "..");
const harness = path.join(nueva, "harness");
const catalogo = path.join(nueva, "catalogo", "catalogo.db");
export const PUERTO = Number(process.env.ESME_PUERTO ?? 4747);
const datos = process.env.ESME_DATOS_CERO ?? path.join(homedir(), ".local", "share", "esme-cero");
const solo = process.argv.includes("--sin-ventana") || process.env.ESME_SIN_VENTANA === "1";
const entorno = entornoLimpio(process.env); // sin las credenciales de la sesión que la abrió, si la hay
const dicho = (t) => process.stderr.write(`[esme] ${t}\n`);
// Las claves de la persona viven en un archivo suyo, fuera del repositorio y solo legible por ella. Nunca se imprime su valor.
const archivoClaves = path.join(datos, "claves.env");
if (existsSync(archivoClaves)) {
  if ((statSync(archivoClaves).mode & 0o077) !== 0) dicho(`aviso: ${archivoClaves} lo pueden leer otros usuarios; arréglalo con: chmod 600 ${archivoClaves}`);
  Object.assign(entorno, clavesDeArchivo(readFileSync(archivoClaves, "utf8"), entorno));
}
const conClave = clavesPuestas(entorno);
const falla = (t) => { dicho(`NO SE PUEDE ABRIR: ${t}`); process.exit(2); };

// 1. Comprobaciones
const [mayor, menor] = process.versions.node.split(".").map(Number);
if (mayor < 22 || (mayor === 22 && menor < 5)) falla(`hace falta Node 22.5 o más (node:sqlite); este es ${process.versions.node}`);
if (!existsSync(path.join(harness, "node_modules"))) falla(`el harness no tiene dependencias: cd ${harness} && npm install --no-audit --no-fund`);
if (!existsSync(path.join(cara, "node_modules"))) falla(`faltan las dependencias: cd ${cara} && npm install --no-audit --no-fund`);
if (spawnSync("bwrap", ["--version"], { encoding: "utf8" }).status !== 0) dicho("aviso: no hay bwrap; sin aislamiento el harness no ejecuta órdenes (las tareas de ejemplo no podrán comprobarse)");
if (!existsSync(catalogo)) {
  dicho("no hay catálogo: se rehace con importar.py (puede tardar)");
  const r = spawnSync("python3", [path.join(nueva, "catalogo", "importar.py"), "todas"], { stdio: "inherit" });
  if (r.status !== 0 || !existsSync(catalogo)) falla("no se pudo crear el catálogo (python3 nueva/catalogo/importar.py todas)");
}

// 2. Datos aparte (nunca data/mente_v2, nunca el puerto 47321)
mkdirSync(datos, { recursive: true, mode: 0o700 });
const datosHarness = path.join(datos, "harness"); // el harness no deja que una tarea trabaje dentro de SUS datos: las carpetas de ejemplo van al lado
mkdirSync(datosHarness, { recursive: true, mode: 0o700 });
const servidorJson = path.join(datosHarness, "servidor.json");
rmSync(servidorJson, { force: true });

// 3. Las dos carpetas de ejemplo (repositorios pequeños con su comprobación)
const git = (cwd, ...a) => spawnSync("git", ["-c", "user.name=Esme", "-c", "user.email=esme@local", ...a], { cwd, encoding: "utf8" });
const ejemplo = path.join(datos, "ejemplo");
const lineas = path.join(datos, "lineas-de-ejemplo");
const escribir = (dir, ruta, t) => { mkdirSync(path.dirname(path.join(dir, ruta)), { recursive: true }); writeFileSync(path.join(dir, ruta), t); };
if (!existsSync(ejemplo)) {
  escribir(ejemplo, "LEEME.md", "# Ejemplo\n\nUna carpeta de prueba para Esme. Pídele un cambio y mira cómo lo comprueba.\n");
  escribir(ejemplo, "saludo.js", "export const saludo = (nombre) => `Hola, ${nombre}`;\n");
  escribir(ejemplo, ".esme/verificar", "node .esme/comprobar.mjs\n");
  escribir(ejemplo, ".esme/comprobar.mjs", `import fs from "node:fs";
let t; try { t = fs.readFileSync("NOTA-ESME.md", "utf8"); } catch { console.error("falta NOTA-ESME.md"); process.exit(1); }
if (!t.startsWith("Tarea:")) { console.error("NOTA-ESME.md no empieza por «Tarea:»"); process.exit(1); }
console.log("NOTA-ESME.md correcto");
`);
  git(ejemplo, "init", "-q"); git(ejemplo, "add", "-A"); git(ejemplo, "commit", "-q", "-m", "ejemplo");
}
if (!existsSync(lineas)) {
  const req = createRequire(path.join(harness, "package.json"));
  const { register } = await import(req.resolve("tsx/esm/api"));
  register();
  const { crearProyectoLineas } = await import(path.join(harness, "src", "falsos", "crece-falso.ts"));
  crearProyectoLineas(lineas);
  git(lineas, "init", "-q"); git(lineas, "add", "-A"); git(lineas, "commit", "-q", "-m", "ejemplo");
}
const resumen = JSON.parse(readFileSync(path.join(nueva, "catalogo", "resumen.json"), "utf8"));
writeFileSync(path.join(datos, "entorno.json"), JSON.stringify({
  modeloDePrueba: true, tiendaDeMentira: true, crecerDeMentira: true, ejemplo, lineas, catalogo: resumen,
  clavePuesta: conClave.includes("deepseek"), clavesPuestas: conClave, // solo qué proveedores tienen clave; nunca su valor
}));

// 4. El harness
const hijos = [];
const salir = (c = 0) => { for (const h of hijos) { try { h.kill("SIGTERM"); } catch { /* ya cerrado */ } } setTimeout(() => process.exit(c), 1500).unref(); };
process.on("SIGINT", () => salir(0)); process.on("SIGTERM", () => salir(0));
const srv = spawn(process.execPath, [
  path.join(harness, "bin", "esme-servidor.mjs"), "--ws", "--falso", "--datos", datosHarness, "--tienda", path.join(datos, "tienda"), "--catalogo", catalogo,
  "--tienda-de-mentira", "--crecer-de-mentira", "--origen", `http://127.0.0.1:${PUERTO}`,
], { stdio: ["ignore", "inherit", "inherit"], env: entorno });
hijos.push(srv);
srv.on("exit", (c) => { dicho(`el harness se cerró (${c})`); salir(c ?? 1); });
for (let i = 0; i < 150 && !existsSync(servidorJson); i++) await new Promise((r) => setTimeout(r, 100));
if (!existsSync(servidorJson)) { salir(1); falla("el harness no escribió servidor.json en 15 s"); }

// 5. La app
const vite = spawn(process.execPath, [path.join(cara, "node_modules", "vite", "bin", "vite.js"), "--host", "127.0.0.1", "--port", String(PUERTO), "--strictPort"], {
  cwd: cara, stdio: ["ignore", "inherit", "inherit"], env: { ...entorno, ESME_DATOS_CERO: datos, ESME_PUERTO: String(PUERTO) },
});
hijos.push(vite);
vite.on("exit", (c) => { dicho(`la app se cerró (${c})`); salir(c ?? 1); });
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${PUERTO}/`)).ok) break; } catch { /* aún no */ } await new Promise((r) => setTimeout(r, 150)); }
dicho(`lista en http://127.0.0.1:${PUERTO}  (datos en ${datos}; modelos de ensayo${conClave.length ? ` y, con tu clave: ${conClave.join(", ")}` : "; ninguna clave de IA en el entorno"})`);

// 6. La ventana propia (sin barras de navegador)
if (!solo) {
  const url = `http://127.0.0.1:${PUERTO}`;
  const chrome = spawn("google-chrome", [`--app=${url}`, `--user-data-dir=${path.join(datos, "ventana")}`, "--no-first-run", "--no-default-browser-check"], { stdio: "ignore", detached: false });
  chrome.on("error", () => { dicho("no se pudo abrir Chrome: se abre con xdg-open"); spawn("xdg-open", [url], { stdio: "ignore" }).on("error", () => dicho(`ábrela tú en ${url}`)); });
}
