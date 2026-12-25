// Punta a punta: arranca TODO (harness con modelo falso + app) en una carpeta de datos propia y recorre lo que importa con un Chrome real sin pantalla:
// pedir, aprobar, ver el recibo, deshacer, quedárselo, A varias, «crece sola», y la Tienda (buscar, probar en caja, obtener y deshacer). Falla con código 1.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { abrirChrome, esperar } from "./chrome.mjs";
import { levantarPila } from "./pila.mjs";

process.env.ESME_PUERTO = "4748";
const pila = await levantarPila({ puerto: 4748 });
const { pagina, cerrar } = await abrirChrome({ ancho: 1280, alto: 900 });
let paso = 0, fallos = 0;
const ok = (cond, t) => { paso++; if (cond) console.log(`  ok ${paso}. ${t}`); else { fallos++; console.log(`  FALLA ${paso}. ${t}`); } };
const sel = (id) => `[data-testid="${id}"]`;
const esperarSel = (s, ms = 30000) => pagina.waitForSelector(s, { timeout: ms });
const clickTexto = async (texto, ms = 15000) => { const h = await pagina.waitForFunction((t) => [...document.querySelectorAll("button,[role=tab],[role=menuitem]")].find((b) => b.textContent?.trim().startsWith(t) && !b.disabled), { timeout: ms }, texto); await h.asElement().click(); };
const texto = (s) => pagina.$eval(s, (e) => e.textContent ?? "");
const escribirLinea = async (t) => { await pagina.click(sel("linea")); await pagina.keyboard.down("Control"); await pagina.keyboard.press("A"); await pagina.keyboard.up("Control"); await pagina.type(sel("linea"), t); await pagina.click(sel("pedir")); };
const elegirIAs = async (...ids) => { for (const c of await pagina.$$(sel("chip-ia"))) { const id = await c.evaluate((e) => e.dataset.ia); const marcado = await c.evaluate((e) => e.getAttribute("aria-pressed") === "true"); if (ids.includes(id) && !marcado) await c.click(); } for (const c of await pagina.$$(sel("chip-ia"))) { const id = await c.evaluate((e) => e.dataset.ia); const marcado = await c.evaluate((e) => e.getAttribute("aria-pressed") === "true"); if (!ids.includes(id) && marcado) await c.click(); } };
const veredicto = () => pagina.$eval(`${sel("escenario")} ${sel("sello")}`, (e) => e.dataset.veredicto).catch(() => null);

try {
  console.log(`pila en ${pila.url}; datos en ${pila.datos}`);
  await pagina.goto(pila.url, { waitUntil: "domcontentloaded" });
  await esperarSel(sel("chip-ia"));
  ok(true, "la app abre y el harness contesta (la fila de IAs sale del harness)");
  ok((await pagina.$$(sel("chip-ia"))).length >= 4, "hay al menos los 4 modelos de ensayo");
  ok((await pagina.$$(sel("peticion-ejemplo"))).length === 3, "el escenario nunca está vacío: tres peticiones reales");
  ok(await pagina.evaluate(() => !document.documentElement.innerHTML.includes("Bearer")), "la ficha no está en la página");

  // 1. Pedir con una IA que pide permiso: aprobar, ver el recibo y deshacer
  await elegirIAs("falso:fuera");
  await escribirLinea("Intenta escribir fuera de tu carpeta");
  await esperarSel(sel("necesita-tarjeta"));
  ok(await pagina.$eval(sel("te-necesita"), (e) => e.textContent.includes("1")), "la píldora «Te necesita» sale con el número 1");
  ok((await texto(sel("necesita-tarjeta"))).includes("echo escapado"), "la tarjeta dice en llano qué quiere ejecutar (la orden real)");
  await pagina.click(sel("resp-permitir-una-vez"));
  await esperarSel(`${sel("resultado")}[data-estado="terminada"]`, 60000);
  ok(await pagina.$(sel("necesita-tarjeta")) === null, "contestada, la tarjeta desaparece");
  await esperarSel(`${sel("sello")}[data-veredicto="no-paso"]`, 60000);
  ok(true, "el recibo dice «No pasó» (la nota que pide la comprobación no existe)");
  ok(await pagina.$eval(sel("otra"), (e) => e.className.includes("bg-tinta")), "con «No pasó» el botón principal es «Que lo intente otra»");
  ok(await pagina.$(sel("crecer-oferta")) !== null, "con «No pasó» aparece «Aprender a hacerlo»");
  await pagina.click(sel("deshacer"));
  await esperarSel(sel("descartada"));
  ok(!existsSync(path.join(pila.datos, "ejemplo", "NOTA-ESME.md")), "deshacer: tu carpeta nunca se tocó");

  // 2. Una IA que acierta: Comprobado, Quedármelo
  await pagina.click(sel("cerrar-foco"));
  await elegirIAs("falso");
  await escribirLinea("Escribe una nota sobre esta carpeta");
  await esperarSel(`${sel("escenario")} ${sel("sello")}[data-veredicto="comprobado"]`, 60000);
  ok(true, "el sello dice «Comprobado» (Esme ejecutó la comprobación de la carpeta)");
  await esperarSel(sel("cambios"));
  ok((await texto(sel("cambios"))).includes("NOTA-ESME.md"), "los cambios enseñan el fichero tocado y su parche");
  await esperarSel(sel("diff"));
  await pagina.click(sel("quedarmelo"));
  await esperarSel(sel("aplicada"));
  ok(existsSync(path.join(pila.datos, "ejemplo", "NOTA-ESME.md")), "Quedármelo lleva el cambio a tu carpeta");

  // 3. A varias
  await pagina.click(sel("cerrar-foco"));
  await elegirIAs("falso", "falso:nota");
  ok((await texto(sel("lo-coge"))).includes("Contestarán 2"), "con dos IAs la línea dice «Contestarán 2 · A varias»");
  await escribirLinea("Dime en una frase qué es una copia aislada");
  await esperarSel(sel("a-varias"));
  await pagina.waitForFunction(() => document.querySelectorAll('[data-testid="quedarme-esta"]').length === 2, { timeout: 60000 });
  ok((await pagina.$$(sel("columna"))).length === 2, "dos columnas, una por IA");
  await pagina.waitForFunction(() => document.querySelector('[data-testid="coinciden"]')?.textContent?.includes("Veredicto"), { timeout: 60000 });
  ok((await texto(sel("coinciden"))).includes("Aún no"), "la banda compara lo medible y dice «Aún no» del texto");
  await (await pagina.$(sel("quedarme-esta"))).click();
  await pagina.waitForFunction(() => document.body.textContent.includes("Esta es la que te quedaste") && document.body.textContent.includes("Descartada"), { timeout: 30000 });
  ok(true, "«Quedarme esta» aplica una y descarta la otra");

  // 4. «Esme crece sola»
  await pagina.click(sel("cerrar-foco"));
  await (await pagina.$$(sel("peticion-ejemplo")))[2].click();
  await esperarSel(`${sel("escenario")} ${sel("sello")}[data-veredicto="no-paso"]`, 60000);
  await esperarSel(sel("crecer-oferta"));
  await clickTexto("Aprender a hacerlo");
  await esperarSel(`${sel("crecer")}[data-fin]`, 20000);
  await pagina.waitForFunction(() => document.querySelector('[data-testid="crecer"]')?.dataset.fin !== "en-curso", { timeout: 120000 });
  const fin = await pagina.$eval(sel("crecer"), (e) => e.dataset.fin);
  ok(fin === "guardado", `«crece sola» creó una pieza, la probó y se la quedó (fin: ${fin})`);
  ok((await pagina.$$("[data-paso][data-hecho=true]")).length === 5, "el recorrido muestra los cinco pasos hechos");

  // 5. Encargos
  await pagina.click(sel("menu-encargos"));
  await esperarSel(sel("encargo"));
  ok((await pagina.$$(sel("encargo"))).length >= 4, "Encargos lista lo hecho");
  await (await pagina.$(sel("encargo"))).click();
  await esperarSel(sel("hoja"));
  ok(await pagina.$(`${sel("hoja")} ${sel("resultado")}`) !== null, "un encargo se abre como hoja lateral con su resultado");
  await pagina.keyboard.press("Escape");
  await pagina.waitForSelector(sel("hoja"), { hidden: true });

  // 6. La Tienda: buscar, ficha, probar, obtener, deshacer
  await pagina.click(sel("menu-tienda"));
  await esperarSel(sel("buscar-tienda"));
  await esperarSel(sel("cosa"));
  ok(true, "la Tienda busca en el catálogo real (74.999 cosas) y enseña resultados");
  // Entre lo que «se puede obtener» hay servidores remotos (necesitan internet) y paquetes npm: se busca uno de npm mirando la ficha.
  const candidatos = await pagina.evaluate(() => [...document.querySelectorAll('[data-testid="cosa"]')].filter((b) => b.textContent.includes("Se puede obtener")).map((b) => b.dataset.id));
  let idCosa = null;
  for (const id of candidatos) {
    await pagina.evaluate((x) => document.querySelector(`[data-testid="cosa"][data-id="${x}"]`)?.click(), id);
    await esperarSel(sel("como-se-instala"));
    if ((await texto(sel("como-se-instala"))).includes("paquete de npm")) { idCosa = id; break; }
    await pagina.keyboard.press("Escape");
    await pagina.waitForSelector(sel("hoja"), { hidden: true });
  }
  ok(Boolean(idCosa), `hay un paquete de npm que se puede obtener (${idCosa})`);
  await esperarSel(sel("ficha-tienda"));
  const ficha = await texto(sel("ficha-tienda"));
  ok(ficha.includes("Nadie firma esto") && ficha.includes("Lo que no se sabe"), "la ficha dice quién la firma (nadie) y lo que no se sabe");
  await esperar(900); // la hoja entra con un muelle: se espera a que pare
  await pagina.click(sel("probar-caja"));
  await pagina.waitForFunction(() => document.querySelector('[data-testid="prueba"]')?.textContent?.includes("Pasó la prueba"), { timeout: 90000 });
  ok(true, "«Probar en caja» arranca la pieza y pasa la prueba sin instalar nada");
  await pagina.click(sel("obtener"));
  await esperarSel(sel("permisos"));
  ok((await texto(sel("permisos"))).includes("mentira"), "«Obtener» dice que instala un servidor de mentira y revisa los permisos primero");
  ok(await pagina.$eval(sel("te-necesita"), (e) => e.textContent.includes("1")).catch(() => false), "el permiso de la instalación entra en «Te necesita»");
  await pagina.click(sel("instalar"));
  await esperarSel(`${sel("resultado-instalar")}[data-estado="instalado"]`, 120000);
  ok(true, "se instala de verdad (prueba en la caja, bloqueo) en la carpeta de datos");
  ok(existsSync(path.join(pila.datos, "tienda")) && readdirSync(path.join(pila.datos, "tienda")).length > 0, "la carpeta de la Tienda tiene lo instalado");
  await pagina.keyboard.press("Escape");
  await pagina.waitForSelector(sel("hoja"), { hidden: true });
  await pagina.click(sel("menu-tu"));
  await pagina.waitForFunction(() => document.querySelector('[data-testid="pantalla-tu"]')?.textContent?.includes("Intacto"), { timeout: 20000 });
  ok(true, "Tú enseña lo instalado con su huella «Intacto»");
  await pagina.click(sel("menu-tienda"));
  await esperarSel(sel("cosa"));
  await pagina.evaluate((id) => document.querySelector(`[data-testid="cosa"][data-id="${id}"]`)?.click(), idCosa);
  await esperarSel(sel("desinstalar"));
  await pagina.click(sel("desinstalar"));
  await pagina.waitForFunction(() => [...document.querySelectorAll('[data-testid="aviso"]')].some((a) => a.textContent.includes("Deshecho")), { timeout: 30000 });
  ok(true, "deshacer quita lo instalado");
  await pagina.keyboard.press("Escape");
  await pagina.waitForSelector(sel("hoja"), { hidden: true });

  // 7. Paleta y móvil
  await pagina.keyboard.down("Control"); await pagina.keyboard.press("K"); await pagina.keyboard.up("Control");
  await esperarSel(sel("paleta-input"));
  ok(true, "Ctrl+K abre la paleta");
  await pagina.keyboard.press("Escape");
  await pagina.waitForSelector(sel("paleta-input"), { hidden: true });
  await pagina.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  for (const p of ["pedir", "encargos", "ias", "tienda", "tu"]) {
    await pagina.click(sel(`movil-${p}`)); await esperar(400);
    const desborda = await pagina.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    ok(!desborda, `a 390 px, «${p}» no se desborda en horizontal`);
  }
} catch (e) {
  fallos++; console.log(`  ERROR: ${e.message}`);
  await pagina.screenshot({ path: path.join(process.cwd(), "capturas", "e2e-error.png") }).catch(() => undefined);
  console.log("--- salida de la pila ---\n" + pila.salida().split("\n").slice(-25).join("\n"));
} finally {
  await cerrar(); await pila.cerrar();
}
console.log(fallos === 0 ? `\nE2E: ${paso} comprobaciones, todas bien` : `\nE2E: ${fallos} fallo(s) de ${paso}`);
process.exit(fallos === 0 ? 0 : 1);
