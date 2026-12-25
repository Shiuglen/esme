// Capturas de las cuatro pantallas a 390 px, en claro y oscuro, desde la versión web (`npm run web` antes) con las tareas
// grabadas del modelo falso. Usa Chrome sin pantalla (playwright-core, sin descargar navegadores) y un servidor local en 127.0.0.1.
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { chromium } from "playwright-core";

const aqui = import.meta.dirname;
const dist = path.resolve(aqui, "..", "dist");
const salida = path.resolve(aqui, "..", "capturas");
const chrome = process.env.CHROME ?? "/usr/bin/google-chrome";
if (!existsSync(path.join(dist, "index.html"))) throw new Error("Falta dist: ejecuta antes `npm run web`.");
mkdirSync(salida, { recursive: true });

const tipos = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".ico": "image/x-icon", ".png": "image/png", ".ttf": "font/ttf" };
const servidor = createServer((q, r) => {
  let ruta = decodeURIComponent((q.url ?? "/").split("?")[0] ?? "/");
  let f = path.join(dist, ruta);
  if (!f.startsWith(dist) || !existsSync(f) || statSync(f).isDirectory()) f = path.join(dist, "index.html");
  r.writeHead(200, { "content-type": tipos[path.extname(f)] ?? "application/octet-stream" });
  createReadStream(f).pipe(r);
});
await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${servidor.address().port}`;

const muestra = JSON.parse(readFileSync(path.resolve(aqui, "..", "src", "datos", "muestra.json"), "utf8"));
const idDe = (etiqueta) => muestra.tareas.find((t) => t.etiqueta === etiqueta).id;
const PANTALLAS = [
  ["1-emparejar", ""],
  ["2-te-necesita", "&demo=1&pestana=te-necesita"],
  ["3-en-marcha", "&demo=1&pestana=en-marcha"],
  ["4-recibos", "&demo=1&pestana=recibos"],
  ["4b-recibo-comprobado", `&demo=1&pestana=recibos&recibo=${idDe("comprobada")}`],
  ["4c-recibo-no-paso", `&demo=1&pestana=recibos&recibo=${idDe("no-paso")}`],
  ["4d-recibo-no-paso-falló", `&demo=1&pestana=recibos&recibo=${idDe("no-paso")}`, async (p) => { await p.getByText("Ver qué falló").first().click(); await p.getByText("Ver cómo se comprobó").first().click().catch(() => {}); }],
];
// El reloj queda fijo para que las capturas de claro y oscuro (y las de otro día) enseñen la misma hora y los mismos «hace X minutos».
const RELOJ = `(() => { const F = 1794790000000, R = Date; class D extends R { constructor(...a) { if (a.length === 0) super(F); else super(...a); } static now() { return F; } } globalThis.Date = D; })();`;

const navegador = await chromium.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox"] });
try {
  for (const tema of ["claro", "oscuro"]) {
    const ctx = await navegador.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: tema === "oscuro" ? "dark" : "light", reducedMotion: "reduce", locale: "es-ES", timezoneId: "Europe/Madrid" });
    for (const [nombre, params, accion] of PANTALLAS) {
      const p = await ctx.newPage();
      await p.addInitScript(RELOJ);
      const errores = [];
      p.on("pageerror", (e) => errores.push(String(e)));
      p.on("console", (m) => { if (m.type() === "error") errores.push(m.text()); });
      await p.goto(`${base}/?tema=${tema}${params}`);
      await p.waitForTimeout(1800);
      if (accion) { await accion(p); await p.waitForTimeout(400); }
      // la hoja entera, no solo lo que cabe en pantalla
      const alto = await p.evaluate(() => Math.max(844, ...[...document.querySelectorAll("*")].map((e) => e.scrollHeight)));
      await p.setViewportSize({ width: 390, height: Math.min(alto, 2400) });
      await p.waitForTimeout(500);
      await p.screenshot({ path: path.join(salida, `${nombre}-${tema}.png`) });
      if (errores.length) console.log(`  (${nombre}-${tema}) avisos de consola: ${errores.slice(0, 3).join(" | ").slice(0, 300)}`);
      await p.close();
    }
    await ctx.close();
  }
} finally {
  await navegador.close();
  servidor.close();
}
console.log(`capturas en ${salida}`);
