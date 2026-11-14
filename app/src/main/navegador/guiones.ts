// Los guiones que corren DENTRO de la página, en un mundo aislado (la página no los ve ni los toca). Una sola llamada
// por foto: el guion lee de una vez lo que se puede tocar (rol, nombre, valor, estados) y el texto, y le da a cada
// elemento un número (`pid`) que no cambia mientras el elemento viva. Esa es la lección de jev-ultrafast: una llamada
// al navegador por foto y referencias a los nodos de verdad, no selectores que el modelo inventa.
//
// Nada de lo que escribe el modelo llega a ser código: los guiones reciben números y textos como JSON.
// El árbol que devuelve es el de `NodoPagina` (tipos.ts); lo que la IA ve lo arma `foto.ts`, que es puro.

/** El mundo aislado donde corren (el mismo siempre: así el registro de números sobrevive entre llamadas). */
export const MUNDO_AISLADO = 1077

const PRELUDIO = `
const E = window.__esme || (window.__esme = { n: 0, doc: Math.random().toString(36).slice(2, 10), pid: new WeakMap(), el: new Map(), clicado: false });
const pidDe = (el) => { let p = E.pid.get(el); if (!p) { p = ++E.n; E.pid.set(el, p); E.el.set(p, new WeakRef(el)); } return p; };
const elDe = (pid) => { const w = E.el.get(pid); const el = w && w.deref(); return el && el.isConnected ? el : null; };
const limpio = (s, n) => (s == null ? '' : String(s)).replace(/\\s+/g, ' ').trim().slice(0, n || 160);
const INTER = new Set(['link','button','textbox','searchbox','checkbox','radio','combobox','listbox','option','slider','spinbutton','switch','tab','menuitem','menuitemcheckbox','menuitemradio','treeitem']);
const POR_TAG = { A: 'link', BUTTON: 'button', SELECT: 'combobox', TEXTAREA: 'textbox', H1: 'heading', H2: 'heading', H3: 'heading', H4: 'heading', H5: 'heading', H6: 'heading', FORM: 'form', NAV: 'navigation', MAIN: 'main', DIALOG: 'dialog', TABLE: 'table', UL: 'list', OL: 'list', SUMMARY: 'button', IFRAME: 'iframe', IMG: 'img' };
const POR_TIPO = { button: 'button', submit: 'button', reset: 'button', image: 'button', file: 'button', color: 'button', checkbox: 'checkbox', radio: 'radio', range: 'slider', number: 'spinbutton', search: 'searchbox' };
const rolDe = (el) => {
  const r = (el.getAttribute('role') || '').trim().split(/\\s+/)[0];
  if (r && r !== 'presentation' && r !== 'none' && r !== 'generic') return r;
  if (el.tagName === 'INPUT') return el.type === 'hidden' ? '' : (POR_TIPO[el.type] || 'textbox');
  if (el.tagName === 'A') return el.hasAttribute('href') ? 'link' : '';
  if (el.tagName === 'IMG') return el.getAttribute('alt') ? 'img' : '';
  if (el.tagName === 'SELECT' && (el.multiple || el.size > 1)) return 'listbox';
  if (POR_TAG[el.tagName]) return POR_TAG[el.tagName];
  if (el.isContentEditable && (!el.parentElement || !el.parentElement.isContentEditable)) return 'textbox';
  if (el.hasAttribute('onclick')) return 'button';
  return '';
};
const textoDe = (el) => limpio(el.innerText || el.textContent, 200);
const porIds = (ids) => ids.split(/\\s+/).map((id) => { const x = document.getElementById(id); return x ? textoDe(x) : ''; }).join(' ');
const nombreDe = (el, rol) => {
  const lb = el.getAttribute('aria-labelledby'); if (lb) { const t = limpio(porIds(lb)); if (t) return t; }
  const al = el.getAttribute('aria-label'); if (al && al.trim()) return limpio(al);
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    if (el.labels && el.labels.length) {
      const t = limpio(Array.from(el.labels).map((l) => { const c = l.cloneNode(true); c.querySelectorAll('select,textarea,input').forEach((x) => x.remove()); return c.textContent; }).join(' '));
      if (t) return t;
    }
    if (['submit', 'button', 'reset'].includes(el.type)) return limpio(el.value || (el.type === 'submit' ? 'Enviar' : ''));
    if (el.type === 'image') return limpio(el.alt || el.value);
    return limpio(el.placeholder || el.title || '');
  }
  if (tag === 'IMG') return limpio(el.alt || el.title);
  if (INTER.has(rol) || rol === 'heading' || rol === 'tab') {
    const t = textoDe(el); if (t) return t;
    const img = el.querySelector('img[alt]'); if (img) return limpio(img.alt);
    return limpio(el.title || '');
  }
  return limpio(el.getAttribute('title') || '');
};
const valorDe = (el, rol) => {
  if (el.tagName === 'INPUT') {
    if (['checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'color'].includes(el.type)) return undefined;
    if (el.type === 'file') return el.files && el.files.length ? limpio(el.files[0].name) : '';
    if (el.type === 'password') return el.value ? '••••' : '';
    return limpio(el.value, 200);
  }
  if (el.tagName === 'TEXTAREA') return limpio(el.value, 200);
  if (el.tagName === 'SELECT') { const o = el.selectedOptions && el.selectedOptions[0]; return o ? limpio(o.text, 80) : ''; }
  if (rol === 'textbox' && el.isContentEditable) return limpio(el.innerText, 200);
  const vn = el.getAttribute('aria-valuenow'); if (vn != null) return limpio(el.getAttribute('aria-valuetext') || vn);
  return undefined;
};
const enVista = (r) => r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
const estadosDe = (el, rol, r) => {
  const s = [];
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') s.push('desactivado');
  const ac = el.getAttribute('aria-checked');
  const ch = (el.type === 'checkbox' || el.type === 'radio') ? el.checked : (ac === 'true' ? true : ac === 'false' ? false : null);
  if (ch === true) s.push('marcado'); else if (ch === false) s.push('sin marcar');
  const ex = el.getAttribute('aria-expanded'); if (ex === 'true') s.push('abierto'); else if (ex === 'false') s.push('cerrado');
  if (el.getAttribute('aria-selected') === 'true') s.push('elegido');
  if (el.getAttribute('aria-pressed') === 'true') s.push('pulsado');
  if (el.required || el.getAttribute('aria-required') === 'true') s.push('obligatorio');
  if (el.readOnly) s.push('solo lectura');
  if (el.getAttribute('aria-invalid') === 'true') s.push('no válido');
  if (document.activeElement === el) s.push('con foco');
  if (!enVista(r)) s.push('fuera de vista');
  return s;
};
const identidad = (el) => { const rol = rolDe(el); return { rol, nombre: nombreDe(el, rol) }; };
`

/** La foto: el árbol tipo accesibilidad de la página, de una vez. */
export const GUION_FOTO = `(() => {
${PRELUDIO}
const SALTAR = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'svg', 'SVG', 'CANVAS', 'VIDEO', 'AUDIO']);
const INTERESA = 'a[href],button,input,select,textarea,summary,[role],[contenteditable],[onclick],h1,h2,h3,h4,h5,h6,form,dialog,iframe,img[alt]';
const MAX = 1500;
let cuenta = 0;
const cerca = (r) => r.bottom > -innerHeight * 0.25 && r.top < innerHeight * 1.5;
const nodo = (el) => {
  if (cuenta > MAX || SALTAR.has(el.tagName)) return null;
  if (el.hidden || el.getAttribute('aria-hidden') === 'true') return null;
  const cs = getComputedStyle(el);
  if (cs.display === 'none') return null;
  const r = el.getBoundingClientRect();
  let rol = rolDe(el);
  if (!rol && cs.cursor === 'pointer' && (!el.parentElement || getComputedStyle(el.parentElement).cursor !== 'pointer') && textoDe(el)) rol = 'button';
  if (INTER.has(rol)) {
    if (cs.visibility === 'hidden') return null;
    const caja = r.width > 0 && r.height > 0;
    const etiq = el.labels && el.labels[0] && el.labels[0].getBoundingClientRect();
    if (!caja && !(etiq && etiq.width > 0)) return null;
    cuenta++;
    const n = { pid: pidDe(el), rol, nombre: nombreDe(el, rol) };
    const v = valorDe(el, rol); if (v !== undefined) n.valor = v;
    const s = estadosDe(el, rol, caja ? r : etiq); if (s.length) n.estados = s;
    if (el.tagName === 'INPUT' || el.tagName === 'BUTTON') n.tipo = el.type; else if (el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') n.tipo = el.tagName.toLowerCase();
    const au = el.getAttribute('autocomplete'); if (au) n.auto = au;
    const cl = el.getAttribute('name') || el.id; if (cl) n.clave = limpio(cl, 80);
    const f = el.form || el.closest('form'); if (f) n.form = pidDe(f);
    if (rol === 'link' && el.href) n.url = el.href;
    if (el.tagName === 'SELECT') n.opciones = Array.from(el.options).slice(0, 15).map((o) => limpio(o.text, 80)).filter(Boolean);
    return n;
  }
  if (cs.visibility === 'hidden' && !el.querySelector(INTERESA)) return null;
  if (rol === 'heading') { cuenta++; return { rol, nivel: Number(el.tagName[1]) || Number(el.getAttribute('aria-level')) || 2, nombre: textoDe(el), vista: cerca(r) }; }
  if (rol === 'iframe') { cuenta++; return { rol, nombre: limpio(el.title || el.name || el.src, 120), estados: ['sin entrar'] }; }
  if (rol === 'img') { cuenta++; return { rol, nombre: nombreDe(el, rol), vista: cerca(r) }; }
  // Un bloque sin nada que tocar dentro: su texto, de una vez (no trozo a trozo por cada <b>).
  if (!rol && !el.querySelector(INTERESA) && !el.shadowRoot) {
    const t = limpio(el.innerText, 2000);   // entero para comprobar; la foto recorta cada línea
    if (!t) return null;
    cuenta++;
    return { rol: 'texto', nombre: t, vista: cerca(r) };
  }
  const hijos = [];
  for (const h of (el.shadowRoot ? el.shadowRoot.childNodes : el.childNodes)) {
    if (h.nodeType === 3) { const t = limpio(h.textContent, 2000); if (t) { cuenta++; hijos.push({ rol: 'texto', nombre: t, vista: cerca(r) }); } }
    else if (h.nodeType === 1) { const x = nodo(h); if (x) hijos.push(x); }
  }
  if (rol === 'form') return { pid: pidDe(el), rol, nombre: nombreDe(el, rol), hijos };
  if (rol) return { rol, nombre: nombreDe(el, rol), hijos };
  return hijos.length ? { rol: '', hijos } : null;
};
return { doc: E.doc, url: location.href, titulo: document.title,
  vista: { y: Math.round(scrollY), alto: document.documentElement.scrollHeight, v: innerHeight },
  arbol: document.body ? nodo(document.body) : null };
})()`

/** Pone el elemento a la vista y da su centro, si algo lo tapa y quién es ahora (para ver si la página cambió).
 *  Arma un escuchador para saber después si el clic llegó de verdad al elemento. */
export const GUION_APUNTAR = (pid: number) => `(() => {
${PRELUDIO}
const el = elDe(${JSON.stringify(pid)});
if (!el) return { ok: false, motivo: 'ya no está en la página' };
el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
let r = el.getBoundingClientRect();
if ((r.width < 1 || r.height < 1) && el.labels && el.labels[0]) r = el.labels[0].getBoundingClientRect();
const x = r.left + r.width / 2, y = r.top + r.height / 2;
const t = document.elementFromPoint(x, y);
const propio = (n) => !!n && (n === el || el.contains(n) || (el.labels && Array.from(el.labels).some((l) => l === n || l.contains(n))));
E.clicado = false;
el.addEventListener('click', () => { E.clicado = true; }, { once: true, capture: true });
return { ok: true, x: Math.round(x), y: Math.round(y), cubierto: !propio(t), ...identidad(el) };
})()`

/** ¿Llegó el clic al elemento? */
export const GUION_CLICADO = `(() => { const E = window.__esme; return !!(E && E.clicado); })()`

/** El clic de reserva, desde la página (cuando el de verdad no llegó o el elemento está tapado). */
export const GUION_CLIC_SINTETICO = (pid: number) => `(() => {
${PRELUDIO}
const el = elDe(${JSON.stringify(pid)});
if (!el) return false;
el.click();
return true;
})()`

/** Le da el foco y, si se pide, selecciona lo que ya tenía (lo que se teclee después lo sustituye). */
export const GUION_ENFOCAR = (pid: number, borrar: boolean) => `(() => {
${PRELUDIO}
const el = elDe(${JSON.stringify(pid)});
if (!el) return { ok: false, motivo: 'ya no está en la página' };
el.scrollIntoView({ block: 'center', behavior: 'instant' });
el.focus();
if (${borrar ? 'true' : 'false'}) {
  if (typeof el.select === 'function' && el.tagName !== 'SELECT') el.select();
  else if (el.isContentEditable) { const rg = document.createRange(); rg.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(rg); }
} else if (typeof el.setSelectionRange === 'function') { try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
return { ok: document.activeElement === el || el.contains(document.activeElement), ...identidad(el) };
})()`

/** Lo que tiene ahora: para comprobar que lo escrito o marcado quedó. De una contraseña solo se da la longitud. */
export const GUION_VALOR = (pid: number) => `(() => {
${PRELUDIO}
const el = elDe(${JSON.stringify(pid)});
if (!el) return null;
const marcado = (el.type === 'checkbox' || el.type === 'radio') ? el.checked : (el.getAttribute('aria-checked') === 'true' ? true : el.getAttribute('aria-checked') === 'false' ? false : undefined);
if (el.type === 'password') return { longitud: el.value.length };
if (el.tagName === 'SELECT') { const o = el.selectedOptions && el.selectedOptions[0]; return { valor: o ? o.text.trim() : '' }; }
const v = 'value' in el && el.tagName !== 'BUTTON' ? el.value : el.innerText;
return { valor: v == null ? '' : String(v), ...(marcado === undefined ? {} : { marcado }) };
})()`

/** Elige una opción de un select por su texto (exacto, luego contenido) o por su valor. */
export const GUION_ELEGIR = (pid: number, opcion: string) => `(() => {
${PRELUDIO}
const el = elDe(${JSON.stringify(pid)});
if (!el || el.tagName !== 'SELECT') return { ok: false, motivo: el ? 'no es una lista para elegir' : 'ya no está en la página' };
const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/\\s+/g, ' ').trim();
const q = norm(${JSON.stringify(opcion)});
const ops = Array.from(el.options);
const o = ops.find((x) => norm(x.text) === q) || ops.find((x) => norm(x.value) === q) || ops.find((x) => norm(x.text).includes(q));
if (!o) return { ok: false, motivo: 'no tiene esa opción', opciones: ops.slice(0, 15).map((x) => x.text.trim()) };
if (el.multiple) o.selected = true; else el.value = o.value;
el.dispatchEvent(new Event('input', { bubbles: true }));
el.dispatchEvent(new Event('change', { bubbles: true }));
return { ok: true, elegido: o.text.trim() };
})()`

/** Desplaza la página (o el elemento, si se da) casi una pantalla. */
export const GUION_DESPLAZAR = (abajo: boolean, pid?: number) => `(() => {
${PRELUDIO}
const el = ${pid ? `elDe(${JSON.stringify(pid)})` : 'null'};
const d = Math.round(innerHeight * 0.85) * (${abajo ? 1 : -1});
const antes = el ? el.scrollTop : scrollY;
if (el) el.scrollBy({ top: d, behavior: 'instant' }); else scrollBy({ top: d, behavior: 'instant' });
const despues = el ? el.scrollTop : scrollY;
return { movio: despues !== antes, y: Math.round(scrollY), alto: document.documentElement.scrollHeight, v: innerHeight };
})()`

/** Espera dos fotogramas (con tope): lo que se acaba de hacer ya está pintado cuando se captura. */
export const GUION_FOTOGRAMAS = `new Promise((ok) => { const t = setTimeout(ok, 200); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); ok(true) })) })`
