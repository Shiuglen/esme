// Capturas de CADA pantalla con un Chrome sin pantalla propio (perfil temporal, puerto 9555): escritorio y 390 px, oscuro y claro.
// Cada combinación levanta su propia pila (harness con modelo falso + app) y recorre la app de verdad para tener datos reales del motor.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { abrirChrome, esperar } from "./chrome.mjs";
import { levantarPila } from "./pila.mjs";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const salida = path.join(aqui, "..", "capturas");
process.env.ESME_PUERTO = "4748";
const combos = [["escritorio", "oscuro"], ["escritorio", "claro"], ["movil", "oscuro"], ["movil", "claro"]].filter(([d, t]) => !process.argv[2] || `${d}-${t}`.includes(process.argv[2]));

for (const [dispositivo, tema] of combos) {
  const movil = dispositivo === "movil";
  const dir = path.join(salida, `${dispositivo}-${tema}`);
  mkdirSync(dir, { recursive: true });
  const pila = await levantarPila({ puerto: 4748 });
  const { pagina, cerrar } = await abrirChrome({ ancho: movil ? 390 : 1440, alto: movil ? 844 : 900, tema, movil });
  const sel = (id) => `[data-testid="${id}"]`;
  const esperarSel = (s, ms = 60000) => pagina.waitForSelector(s, { timeout: ms });
  const foto = async (n, nombre) => { await esperar(450); await pagina.screenshot({ path: path.join(dir, `${String(n).padStart(2, "0")}-${nombre}.png`) }); console.log(`  ${dispositivo}-${tema}/${String(n).padStart(2, "0")}-${nombre}`); };
  const escribir = async (t) => { await pagina.click(sel("linea")); await pagina.type(sel("linea"), t); await pagina.click(sel("pedir")); };
  const elegir = async (...ids) => { for (let k = 0; k < 2; k++) for (const c of await pagina.$$(sel("chip-ia"))) { const id = await c.evaluate((e) => e.dataset.ia); const on = await c.evaluate((e) => e.getAttribute("aria-pressed") === "true"); if (ids.includes(id) !== on && (ids.includes(id) || k === 1)) await c.click(); } };
  const nav = (p) => pagina.click(sel(movil ? `movil-${p}` : `menu-${p}`));
  const cerrarHoja = async () => { await pagina.keyboard.press("Escape").catch(() => undefined); await pagina.waitForSelector(sel("hoja"), { hidden: true }).catch(() => undefined); };
  try {
    await pagina.goto(pila.url, { waitUntil: "domcontentloaded" });
    await esperarSel(sel("chip-ia"));
    await foto(1, "pedir-reposo");
    // Te necesita
    await elegir("falso:fuera"); await escribir("Intenta escribir fuera de tu carpeta");
    await esperarSel(sel("necesita-tarjeta")); await foto(2, "te-necesita");
    if (!movil) { await pagina.click(sel("te-necesita")); await esperarSel(sel("necesita-lista")); await foto(3, "te-necesita-hoja"); await cerrarHoja(); }
    await pagina.click(sel("resp-permitir-una-vez"));
    await esperarSel(`${sel("escenario")} ${sel("sello")}[data-veredicto="no-paso"]`);
    await foto(4, "resultado-no-paso");
    await pagina.click(sel("deshacer")); await esperarSel(sel("descartada"));
    // Comprobado
    await pagina.click(sel("cerrar-foco")); await elegir("falso"); await escribir("Escribe una nota sobre esta carpeta");
    await esperarSel(`${sel("escenario")} ${sel("sello")}[data-veredicto="comprobado"]`); await esperarSel(sel("diff"));
    await foto(5, "resultado-comprobado");
    // A varias
    await pagina.click(sel("cerrar-foco")); await elegir("falso", "falso:nota"); await escribir("Dime en una frase qué es una copia aislada");
    await esperarSel(sel("a-varias")); await pagina.waitForFunction(() => document.querySelector('[data-testid="coinciden"]')?.textContent?.includes("Veredicto"), { timeout: 60000 });
    await foto(6, "a-varias");
    // Crece sola
    await pagina.click(sel("cerrar-foco")); await (await pagina.$$(sel("peticion-ejemplo")))[2].click();
    await esperarSel(`${sel("escenario")} ${sel("sello")}[data-veredicto="no-paso"]`); await esperarSel(sel("crecer-oferta"));
    await foto(7, "aprender-oferta");
    await pagina.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.startsWith("Aprender a hacerlo")).click());
    await pagina.waitForFunction(() => { const f = document.querySelector('[data-testid="crecer"]')?.dataset.fin; return f && f !== "en-curso"; }, { timeout: 120000 });
    await foto(8, "esme-crece-sola");
    // Encargos
    await nav("encargos"); await esperarSel(sel("encargo")); await foto(9, "encargos");
    await (await pagina.$(sel("encargo"))).click(); await esperarSel(sel("hoja")); await foto(10, "encargo-hoja"); await cerrarHoja();
    // Tus IAs
    await nav("ias"); await esperar(1500); await foto(11, "tus-ias");
    await pagina.click('[data-ia="claude"]'); await esperarSel(sel("ia-ficha")); await foto(12, "ia-ficha"); await cerrarHoja();
    // Tienda
    await nav("tienda"); await esperarSel(sel("cosa")); await foto(13, "tienda");
    const ids = await pagina.evaluate(() => [...document.querySelectorAll('[data-testid="cosa"]')].filter((b) => b.textContent.includes("Se puede obtener")).map((b) => b.dataset.id));
    for (const id of ids) {
      await pagina.evaluate((x) => document.querySelector(`[data-testid="cosa"][data-id="${x}"]`)?.click(), id);
      await esperarSel(sel("como-se-instala"));
      if ((await pagina.$eval(sel("como-se-instala"), (e) => e.textContent)).includes("paquete de npm")) break;
      await cerrarHoja();
    }
    await esperar(900); // la hoja entra con un muelle: se espera a que pare
    await pagina.click(sel("probar-caja")); await pagina.waitForFunction(() => document.querySelector('[data-testid="prueba"]')?.textContent?.includes("prueba"), { timeout: 90000 }).catch(() => undefined);
    await foto(14, "tienda-ficha");
    await pagina.click(sel("obtener")); await esperarSel(sel("permisos")); await foto(15, "tienda-permisos");
    await pagina.click(sel("instalar")); await esperarSel(`${sel("resultado-instalar")}[data-estado="instalado"]`, 120000); await foto(16, "tienda-instalada");
    await pagina.click(sel("desinstalar")); await esperar(600); await cerrarHoja();
    await pagina.evaluate(() => [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === "Plantillas").click());
    await esperarSel(sel("plantilla")); await foto(17, "tienda-plantillas");
    await (await pagina.$(sel("plantilla"))).click(); await esperarSel(sel("poner-plantilla")); await foto(18, "plantilla-ficha"); await cerrarHoja();
    // Tú, paleta
    await nav("tu"); await esperar(800); await foto(19, "tu");
    await pagina.keyboard.down("Control"); await pagina.keyboard.press("K"); await pagina.keyboard.up("Control"); await esperarSel(sel("paleta-input")); await pagina.type(sel("paleta-input"), "tienda"); await foto(20, "paleta");
  } catch (e) {
    console.log(`  ERROR en ${dispositivo}-${tema}: ${e.message}`);
    await pagina.screenshot({ path: path.join(dir, "ERROR.png") }).catch(() => undefined);
  } finally { await cerrar(); await pila.cerrar(); }
}
