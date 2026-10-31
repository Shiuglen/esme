// Monta la pantalla de Esme en uno de los cuatro mundos, sin React: lo usan el laboratorio (?pieza=mundos) y la página
// publicada, el mismo código. La pantalla es la misma en los cuatro (la conversación, lo que trabaja, lo que espera
// permiso y la caja de escribir); lo que cambia es la piel: tokens, letras, forma y la escena. Reglas de consumo: las
// escenas se dibujan una vez; solo los koi de Fósforo se mueven, y solo mientras Esme piensa, con la pestaña visible y
// sin «menos movimiento». La ventana de Ventanal se puede lanzar: vuela con inercia y vuelve con un muelle.
import { dibujarEstanque, type Caja } from './caracteres'
import { dibujarGrabado, puntoSemitono } from './grabado'
import { aparatoSVG, type Estado } from './lamina'
import { MUNDOS, vestirMundo, type Mundo, type Tema } from './mundos'
import { dibujarPaisaje } from '../../tinta/paisaje'

export type Opciones = { mundo: string; tema: Tema; pensando: boolean; hora: number }
type Agente = { nombre: string; tarea: string; estado: Estado; linea: string; progreso?: number }

const AGENTES: Agente[] = [
  { nombre: 'Esme', tarea: 'Arregla el reloj', estado: 'trabajando', linea: 'pnpm test · 12 de 14', progreso: 0.62 },
  { nombre: 'Qwen Code', tarea: 'La web de presentación', estado: 'lista', linea: '12 pruebas pasan' },
  { nombre: 'Gemini CLI', tarea: 'Limpiar dist/', estado: 'espera', linea: 'espera tu permiso' },
]
const PREGUNTA = '¿Por qué se cerraba la app de noche?'
const RESPUESTA = 'No era un fallo: era la memoria. La línea de tiempo del Taller copiaba la línea entera con cada evento; con 78.000 eventos eran millones de copias. El arreglo en lote ya está aplicado.'
const ESCRIBE = 'Sí, reiníciala cuando acabe la tarea'
const ESTADO: Record<Estado, string> = { trabajando: 'trabajando', espera: 'te espera', lista: 'lista', reposo: 'en reposo' }
const saludo = (hora: number) => (hora < 6 || hora >= 20 ? 'Buenas noches.' : hora < 13 ? 'Buenos días.' : 'Buenas tardes.')
const hhmm = (hora: number) => `${String(Math.floor(hora)).padStart(2, '0')}:${String(Math.round((hora % 1) * 60) % 60).padStart(2, '0')}`

function htmlVentanal(o: Opciones): string {
  return `<canvas class="m-escena" aria-hidden="true"></canvas>
  <section class="m-ventana" aria-label="Esme">
    <header class="m-barra" title="Arrástrala y suéltala: se lanza y vuelve"><span class="m-marca">Esme</span><span class="m-hora">${hhmm(o.hora)}</span></header>
    <div class="m-cuerpo">
      <div class="m-charla">
        <h2 class="m-saludo">${saludo(o.hora)}</h2>
        <p class="m-tu">${PREGUNTA}</p>
        <p class="m-esme">${RESPUESTA}</p>
        <label class="m-caja"><span>${ESCRIBE}</span><b class="m-enviar">Enviar</b></label>
      </div>
      <aside class="m-agentes" aria-label="Lo que trabaja ahora">${AGENTES.map((a) => `<div class="m-agente" data-estado="${a.estado}"><span class="m-punto"></span><b>${a.nombre}</b><span>${a.tarea}</span><small>${a.linea}</small>${a.progreso ? `<i style="--p:${a.progreso}"></i>` : ''}</div>`).join('')}
        <div class="m-permiso"><span>Gemini CLI quiere <b>borrar dist/</b></span><span><b class="m-enviar">Permitir</b> <b class="m-no">No</b></span></div></aside>
    </div>
  </section>`
}

function semitono(p: number): string {
  return `<svg class="m-semitono" viewBox="0 0 200 12" aria-label="${Math.round(p * 100)} %">${Array.from({ length: 20 }, (_, i) => {
    const tono = i / 20 < p ? 1 : 0.18
    return `<circle cx="${5 + i * 10}" cy="6" r="${puntoSemitono(tono, 10).toFixed(2)}"/>`
  }).join('')}</svg>`
}

function htmlUltramar(o: Opciones): string {
  return `<div class="m-pliego">
    <figure class="m-plancha"><canvas class="m-escena" role="img" aria-label="Grabado: un arco de columnas abierto al mar y la luna"></canvas><figcaption>Lámina I · El mar, ${o.tema === 'noche' ? 'esta noche' : 'esta tarde'}</figcaption></figure>
    <div class="m-columna">
      <p class="m-fecha">Domingo 25 de octubre · ${hhmm(o.hora)}</p>
      <h2 class="m-saludo">${saludo(o.hora)}</h2>
      <p class="m-tu"><span>Tú</span>${PREGUNTA}</p>
      <p class="m-esme"><span>Esme</span>${RESPUESTA}</p>
      <div class="m-boletos">${AGENTES.map((a) => `<div class="m-boleto" data-estado="${a.estado}"><b>${a.nombre}</b><span>${a.tarea}</span>${a.progreso ? semitono(a.progreso) : `<small>${a.estado === 'espera' ? 'Quiere <em>borrar dist/</em> · <u>Permitir</u> · <u>No</u>' : a.linea}</small>`}</div>`).join('')}</div>
      <label class="m-caja"><span>${ESCRIBE}</span><b class="m-enviar">Enviar</b></label>
    </div>
  </div>`
}

function barra(p: number) { const n = Math.round(p * 12); return `[${'█'.repeat(n)}${'·'.repeat(12 - n)}] ${Math.round(p * 100)}%` }
function htmlFosforo(o: Opciones): string {
  return `<canvas class="m-escena" aria-hidden="true"></canvas>
  <div class="m-terminal">
    <p class="m-reloj" aria-label="${hhmm(o.hora)}">${hhmm(o.hora)}</p>
    <p class="m-saludo">${saludo(o.hora).toLowerCase()}</p>
    <div class="m-log">
      <p class="m-tu"><span>&gt;</span>${PREGUNTA}</p>
      <p class="m-esme"><span>esme</span>${RESPUESTA}</p>
    </div>
    <label class="m-caja"><span class="m-prompt">&gt;</span><span>${ESCRIBE}</span><span class="m-cursor">█</span></label>
    <pre class="m-agentes" aria-label="Lo que trabaja ahora">${AGENTES.map((a) => `<span data-estado="${a.estado}">${a.estado === 'trabajando' ? '●' : a.estado === 'espera' ? '◐' : '○'} ${a.nombre.toLowerCase().padEnd(11)}${a.tarea.toLowerCase().padEnd(24)}${a.progreso ? barra(a.progreso) : a.estado === 'espera' ? '[ permitir ] [ no ]' : a.linea}</span>`).join('\n')}</pre>
  </div>`
}

function htmlLamina(o: Opciones): string {
  return `<div class="m-hoja">
    <span class="m-registro m-r1"></span><span class="m-registro m-r2"></span><span class="m-registro m-r3"></span><span class="m-registro m-r4"></span>
    <header class="m-rotulo"><span>ESME</span><span>HOJA 01 · CONVERSACIÓN Y TALLER</span></header>
    <div class="m-mesa">
      <div class="m-notas">
        <h2 class="m-saludo">${saludo(o.hora)}</h2>
        <p class="m-tu"><span class="m-num">1</span><b>Pregunta.</b> ${PREGUNTA}</p>
        <p class="m-esme"><span class="m-num">2</span><b>Respuesta.</b> ${RESPUESTA}</p>
        <label class="m-caja"><span class="m-num">3</span><span>${ESCRIBE}</span><b class="m-enviar">Enviar</b></label>
      </div>
      <div class="m-aparatos" aria-label="Lo que trabaja ahora">${AGENTES.map((a, i) => `<figure class="m-aparato" data-estado="${a.estado}" tabindex="0">${aparatoSVG({ estado: a.estado, pieza: String(i + 1).padStart(2, '0'), nombre: a.nombre, linea: a.linea, abierto: true })}<figcaption><b>${a.tarea}</b><span>${ESTADO[a.estado]}${a.estado === 'espera' ? ' · ¿borrar dist/?' : ''}</span></figcaption></figure>`).join('')}</div>
    </div>
    <table class="m-cajetin"><tr><th>Proyecto</th><td>Esme</td><th>Hoja</th><td>01/03</td></tr><tr><th>Escala</th><td>1:1</td><th>Fecha</th><td>25.10.2026</td></tr><tr><th>Dibujó</th><td>Esme</td><th>Revisa</th><td>tú</td></tr></table>
  </div>`
}

const HTML: Record<string, (o: Opciones) => string> = { ventanal: htmlVentanal, ultramar: htmlUltramar, fosforo: htmlFosforo, lamina: htmlLamina }

export function montarMundo(raiz: HTMLElement, inicial: Opciones): { actualizar(o: Partial<Opciones>): void; destruir(): void } {
  let o = { ...inicial }, raf = 0, t0 = performance.now(), tPausa = 0
  const el = document.createElement('div')
  el.className = 'mundo'
  raiz.append(el)
  const reducido = () => matchMedia('(prefers-reduced-motion: reduce)').matches
  const ro = new ResizeObserver(() => pintar())

  function lienzo(): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D; w: number; h: number } | null {
    const c = el.querySelector<HTMLCanvasElement>('.m-escena'), ctx = c?.getContext('2d')
    if (!c || !ctx) return null
    const r = c.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1)
    if (r.width < 2 || r.height < 2) return null
    c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    return { c, ctx, w: r.width, h: r.height }
  }

  function cajaFosforo(c: HTMLCanvasElement): Caja {
    const caja = el.querySelector('.m-terminal')!.getBoundingClientRect(), base = c.getBoundingClientRect()
    return { x: caja.left - base.left, y: caja.top - base.top, w: caja.width, h: caja.height }
  }

  function fotogramaFosforo(): void {
    const l = el.querySelector<HTMLCanvasElement>('.m-escena'), ctx = l?.getContext('2d')
    if (!l || !ctx) return
    const r = l.getBoundingClientRect(), css = getComputedStyle(el)
    const t = o.pensando && !reducido() ? (performance.now() - t0) / 1000 : tPausa
    dibujarEstanque(ctx, r.width, r.height, { t, caja: cajaFosforo(l), tinta: css.getPropertyValue('--m-texto').trim(), fuente: '"JetBrains Mono", Menlo, monospace' })
  }

  function bucle(): void {
    cancelAnimationFrame(raf)
    if (o.mundo !== 'fosforo' || !o.pensando || reducido() || document.hidden) { raf = 0; return }
    const paso = () => { fotogramaFosforo(); raf = requestAnimationFrame(paso) }
    raf = requestAnimationFrame(paso)
  }

  function pintar(): void {
    const m = MUNDOS.find((x) => x.id === o.mundo)!
    const l = lienzo()
    const css = getComputedStyle(el)
    if (l && m.escena === 'paisaje') dibujarPaisaje(l.ctx, l.w, l.h, { hora: o.hora, semilla: 11 })
    if (l && m.escena === 'grabado') dibujarGrabado(l.ctx, l.w, l.h, { tinta: css.getPropertyValue('--m-texto').trim(), papel: css.getPropertyValue('--m-superficie').trim(), semilla: 5, paso: Math.max(3, Math.round(l.h / 130)) })
    if (l && m.escena === 'estanque') fotogramaFosforo()
  }

  function montar(): void {
    const m: Mundo = MUNDOS.find((x) => x.id === o.mundo) ?? MUNDOS[0]
    el.dataset.mundo = m.id; el.dataset.tema = o.tema
    for (const [k, v] of Object.entries(vestirMundo(m, o.tema))) el.style.setProperty(k, v)
    el.innerHTML = HTML[m.id](o)
    ro.disconnect()
    const c = el.querySelector('.m-escena'); if (c) ro.observe(c)
    if (m.id === 'ventanal') lanzable(el.querySelector<HTMLElement>('.m-ventana')!, el.querySelector<HTMLElement>('.m-barra')!)
    requestAnimationFrame(() => { pintar(); bucle() })
  }

  const visible = () => bucle()
  document.addEventListener('visibilitychange', visible)
  montar()
  return {
    actualizar(n) {
      const antes = o
      if (o.pensando && n.pensando === false) tPausa = (performance.now() - t0) / 1000
      if (!o.pensando && n.pensando) t0 = performance.now() - tPausa * 1000
      o = { ...o, ...n }
      if (n.mundo !== undefined && n.mundo !== antes.mundo || n.tema !== undefined && n.tema !== antes.tema) montar()
      else if (n.hora !== undefined && n.hora !== antes.hora) { montar() }
      else { pintar(); bucle() }
    },
    destruir() { cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', visible); el.remove() },
  }
}

/** La ventana se puede lanzar: arrastrar, soltar con velocidad, vuela y vuelve con un muelle (solo se anima mientras se
 *  mueve; sin «menos movimiento», vuelve sin animación). */
function lanzable(ventana: HTMLElement, asa: HTMLElement): void {
  let x = 0, y = 0, vx = 0, vy = 0, arrastrando = false, ultimo = { x: 0, y: 0, t: 0 }, raf = 0
  const poner = () => { ventana.style.transform = `translate(${x}px, ${y}px) rotate(${(x / 60).toFixed(2)}deg)` }
  asa.addEventListener('pointerdown', (e) => { arrastrando = true; cancelAnimationFrame(raf); asa.setPointerCapture(e.pointerId); ultimo = { x: e.clientX, y: e.clientY, t: performance.now() } })
  asa.addEventListener('pointermove', (e) => {
    if (!arrastrando) return
    const ahora = performance.now(), dt = Math.max(1, ahora - ultimo.t)
    x += e.clientX - ultimo.x; y += e.clientY - ultimo.y
    vx = ((e.clientX - ultimo.x) / dt) * 16; vy = ((e.clientY - ultimo.y) / dt) * 16
    ultimo = { x: e.clientX, y: e.clientY, t: ahora }; poner()
  })
  asa.addEventListener('pointerup', () => {
    arrastrando = false
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { x = y = 0; poner(); return }
    // muelle amortiguado hacia el origen, con la velocidad del lanzamiento (carácter «lanzado»)
    const paso = () => {
      vx = (vx - x * 0.06) * 0.86; vy = (vy - y * 0.06) * 0.86
      x += vx; y += vy; poner()
      if (Math.abs(x) + Math.abs(y) + Math.abs(vx) + Math.abs(vy) > 0.3) raf = requestAnimationFrame(paso)
      else { x = y = 0; poner() }
    }
    raf = requestAnimationFrame(paso)
  })
}
