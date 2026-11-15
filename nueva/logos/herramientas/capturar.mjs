// Capturas de la página de marcas con un Chrome sin pantalla propio (CDP a mano, sin dependencias).
// Uso: node capturar.mjs <logos.html> <carpeta-salida> <carpeta-temporal> [solo-comprobar]
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const [, , fuente, salida, tmp, modo] = process.argv;
const PUERTO = 9561;
const capturas = join(salida, 'capturas');
mkdirSync(capturas, { recursive: true });
mkdirSync(join(salida, 'iconos'), { recursive: true });
mkdirSync(join(salida, 'svg'), { recursive: true });

// El mismo esqueleto que pone el publicador alrededor del fragmento.
const vista = join(tmp, 'vista.html');
writeFileSync(vista, `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><style>:root{color-scheme:light;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}body{margin:0;font:14px system-ui}img{max-width:100%}[hidden]{display:none!important}</style></head><body>\n${readFileSync(fuente, 'utf8')}\n</body></html>`);

const chrome = spawn('google-chrome', ['--headless=new', `--remote-debugging-port=${PUERTO}`, `--user-data-dir=${join(tmp, 'perfil-chrome')}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
const dormir = ms => new Promise(r => setTimeout(r, ms));
let lista = null;
for (let i = 0; i < 50 && !lista; i++) { await dormir(200); try { lista = await (await fetch(`http://127.0.0.1:${PUERTO}/json/list`)).json(); } catch { /* aún no */ } }
const pagina = lista.find(t => t.type === 'page');
const ws = new WebSocket(pagina.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pend = new Map(); const errores = [];
let alCargar = null;
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === 'Page.loadEventFired' && alCargar) { alCargar(); alCargar = null; }
  if (m.method === 'Runtime.exceptionThrown') errores.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errores.push(m.params.args.map(a => a.value ?? a.description).join(' '));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errores.push(m.params.entry.text + ' ' + (m.params.entry.url || ''));
});
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, m => (m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result))); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(expr + ' -> ' + JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
process.on('uncaughtException', e => { console.log('FALLO:', e.message.slice(0, 600)); console.log('ERRORES DE LA PÁGINA:', JSON.stringify(errores, null, 1)); chrome.kill('SIGTERM'); process.exit(1); });

async function cargar(url, { ancho, alto, escala = 1, movil = false, tema = 'light' }) {
  await send('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: escala, mobile: movil });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: tema }, { name: 'prefers-reduced-motion', value: 'no-preference' }] });
  const cargada = new Promise(r => { alCargar = r; });
  await send('Page.navigate', { url });
  await Promise.race([cargada, dormir(15000)]);
  await js('document.fonts.ready.then(() => new Promise(r => setTimeout(r, 700)))');
}
async function foto(fichero, clip) {
  const p = { format: 'png', captureBeyondViewport: true };
  if (clip) p.clip = { ...clip, scale: 1 };
  const r = await send('Page.captureScreenshot', p);
  writeFileSync(join(capturas, fichero), Buffer.from(r.data, 'base64'));
}
async function paginaEntera(fichero, ancho) {
  const alto = await js('Math.ceil(document.documentElement.scrollHeight)');
  await foto(fichero, { x: 0, y: 0, width: ancho, height: alto });
}
const rect = sel => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }; })()`);
const informe = {};

// 1. Página entera: escritorio y móvil, claro y oscuro.
for (const [nombre, cfg] of [
  ['escritorio-claro', { ancho: 1280, alto: 900, tema: 'light' }],
  ['escritorio-oscuro', { ancho: 1280, alto: 900, tema: 'dark' }],
  ['movil-claro', { ancho: 390, alto: 844, escala: 2, movil: true, tema: 'light' }],
  ['movil-oscuro', { ancho: 390, alto: 844, escala: 2, movil: true, tema: 'dark' }],
]) {
  await cargar('file://' + vista, cfg);
  informe[nombre] = await js(`({ anchoDoc: document.documentElement.scrollWidth, anchoVentana: innerWidth, motion: !!window.Motion, lucide: !!window.lucide, iconos: document.querySelectorAll('svg.lucide').length, fuentes: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family).filter((v, i, a) => a.indexOf(v) === i) })`);
  if (cfg.movil) informe[nombre].desbordan = await js(`[...document.querySelectorAll('.pagina *')].filter(e => e.getBoundingClientRect().right > innerWidth + 0.5).slice(0, 8).map(e => e.tagName + '.' + (e.className.baseVal ?? e.className) + '@' + Math.round(e.getBoundingClientRect().right))`);
  if (modo === 'solo-comprobar') continue;
  await paginaEntera(`pagina-${nombre}.png`, cfg.ancho);
}

if (modo !== 'solo-comprobar') {
  // 2. Fotogramas de cada estado (el escenario), en claro y en oscuro.
  const ESTADOS = [['reposo', 'orden'], ['trabajando', 'orden'], ['necesita', 'orden'], ['relevo', 'orden'], ['veredicto', 'orden'], ['veredicto', 'ia'], ['veredicto', 'tu'], ['veredicto', 'no'], ['aplicado', 'orden']];
  for (const tema of ['light', 'dark']) {
    await cargar('file://' + vista, { ancho: 1280, alto: 900, tema });
    let n = 0;
    for (const [e, fin] of ESTADOS) {
      await js(`window.esmeMarcas.poner(${JSON.stringify(e)}, { fin: ${JSON.stringify(fin)} }).then(() => new Promise(r => setTimeout(r, 400)))`);
      const nom = e === 'veredicto' ? `veredicto-${fin}` : e;
      await foto(`estado-${String(++n).padStart(2, '0')}-${nom}-${tema === 'light' ? 'claro' : 'oscuro'}.png`, await rect('.escenario'));
    }
  }
  // Móvil: el escenario con un estado intermedio.
  await cargar('file://' + vista, { ancho: 390, alto: 844, escala: 2, movil: true, tema: 'light' });
  await js(`window.esmeMarcas.poner('necesita').then(() => new Promise(r => setTimeout(r, 400)))`);
  await foto('estado-movil-necesita-claro.png', await rect('.escenario'));
}

// 3. La tarea entera, pulsando como lo haría operador, y reposo después (cero fotogramas).
await cargar('file://' + vista, { ancho: 1280, alto: 900, tema: 'light' });
const espera = sel => js(`new Promise((res, rej) => { const t0 = performance.now(); (function mira() { const b = document.querySelector(${JSON.stringify(sel)}); if (b && !b.hidden) return res(Math.round(performance.now() - t0)); if (performance.now() - t0 > 20000) return rej(new Error('no aparece ${sel}')); setTimeout(mira, 50); })(); })`);
const reposo = async () => js(`(async () => { await new Promise(r => setTimeout(r, 1200)); const a = window.esmeMarcas.cuadros(); await new Promise(r => setTimeout(r, 1500)); return { cuadrosEn1500ms: window.esmeMarcas.cuadros() - a, animacionesCss: document.getAnimations().length, moviendose: window.esmeMarcas.moviendose() }; })()`);
informe.reposoAlAbrir = await reposo();
await js(`document.querySelector('#b-reproducir').click()`);
informe.tarea = { hastaPermiso: await espera('#b-permitir') };
if (modo !== 'solo-comprobar') await foto('tarea-1-te-necesita.png', await rect('.escenario'));
await js(`document.querySelector('#b-permitir').click()`);
await dormir(2600);
if (modo !== 'solo-comprobar') await foto('tarea-2-tras-el-relevo.png', await rect('.escenario'));
informe.tarea.hastaAplicar = await espera('#b-aplicar');
if (modo !== 'solo-comprobar') await foto('tarea-3-veredicto.png', await rect('.escenario'));
await js(`document.querySelector('#b-aplicar').click()`);
await dormir(140);
if (modo !== 'solo-comprobar') await foto('tarea-4-cayendo.png', await rect('.escenario'));
informe.tarea.hastaDeshacer = await espera('#b-deshacer');
if (modo !== 'solo-comprobar') await foto('tarea-5-aplicado.png', await rect('.escenario'));
await js(`document.querySelector('#b-deshacer').click()`);
await dormir(2500);
informe.reposoTrasLaTarea = await reposo();
informe.textoFinal = await js(`document.querySelector('#estado').textContent`);

// 4. Iconos de app a 1024 px y marcas en SVG.
if (modo !== 'solo-comprobar') {
  const VAR = { claro: { baldosa: '#17181C', marca: '#F2F2EF', vivo: '#FF5B33' }, oscuro: { baldosa: '#ECECE8', marca: '#141519', vivo: '#D63C15' } };
  for (const l of ['A', 'B', 'C']) {
    writeFileSync(join(salida, 'svg', `marca-${l}.svg`), await js(`window.esmeMarcas.svgSuelto('${l}', { px: 512, marca: '#111215' })`));
    for (const v of ['claro', 'oscuro']) {
      const s = await js(`window.esmeMarcas.svgSuelto('${l}', ${JSON.stringify({ px: 1024, ...VAR[v] })})`);
      writeFileSync(join(salida, 'svg', `icono-${l}-${v}.svg`), s);
    }
  }
  await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  for (const l of ['A', 'B', 'C']) for (const v of ['claro', 'oscuro']) {
    await cargar('file://' + join(salida, 'svg', `icono-${l}-${v}.svg`), { ancho: 1024, alto: 1024 });
    const r = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1024, height: 1024, scale: 1 } });
    writeFileSync(join(salida, 'iconos', `icono-${l}-${v}-1024.png`), Buffer.from(r.data, 'base64'));
  }
}

informe.errores = errores;
console.log(JSON.stringify(informe, null, 1));
ws.close(); chrome.kill('SIGTERM');
process.exit(0);
