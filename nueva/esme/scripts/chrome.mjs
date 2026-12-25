// Chrome sin pantalla PROPIO para las pruebas y las capturas: perfil temporal, puerto de depuración 9555 (nunca 9444 ni 47321).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";

export const URL_APP = `http://127.0.0.1:${process.env.ESME_PUERTO ?? 4747}`;
export async function abrirChrome({ ancho = 1440, alto = 900, tema = "oscuro", movil = false } = {}) {
  const perfil = mkdtempSync(path.join(tmpdir(), "esme-chrome-"));
  const navegador = await puppeteer.launch({
    executablePath: process.env.CHROME ?? "/opt/google/chrome/google-chrome", headless: "new", userDataDir: perfil,
    args: ["--remote-debugging-port=9555", "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--force-color-profile=srgb", "--hide-scrollbars"],
  });
  const pagina = await navegador.newPage();
  await pagina.setViewport({ width: ancho, height: alto, deviceScaleFactor: movil ? 2 : 1, isMobile: movil, hasTouch: movil });
  await pagina.emulateMediaFeatures([{ name: "prefers-color-scheme", value: tema === "claro" ? "light" : "dark" }]);
  await pagina.evaluateOnNewDocument((t) => { try { localStorage.setItem("esme.tema", t); } catch { /* sin almacenamiento */ } }, tema === "claro" ? "claro" : "oscuro");
  pagina.on("pageerror", (e) => process.stderr.write(`[página] error: ${e.message}\n`));
  pagina.on("console", (m) => { if (m.type() === "error") process.stderr.write(`[consola] ${m.text()}\n`); });
  const cerrar = async () => { await navegador.close().catch(() => undefined); rmSync(perfil, { recursive: true, force: true }); };
  return { navegador, pagina, cerrar };
}
export const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
