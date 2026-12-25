// Esme comprueba ella misma (resultados/2026-11-12-escalera.md, «lo siguiente», 1).
//
// El recibo lee lo que el motor enseña, y los motores tapan el final casi siempre: Opus cortó la salida con `| tail` en 9
// de 9 tareas del banco, y Haiku añadía `; echo "EXIT=$?"`. Cuando el recibo no lo sabe (cortó la salida y lo que quedó no
// lo dice, o tocó ficheros después de su última comprobación), Esme vuelve a correr ella misma esa orden en la copia y
// lee su código de salida. No cuesta ni una ficha del modelo.
//
// Solo la orden que el motor ya corrió en esta tarea (la que pasó por tu permiso), sin lo que la tapaba, y nada más:
// - de lo que iba delante solo se queda un `cd` dentro de la copia, que dice dónde corre;
// - nada que no acabe solo (`--watch`), que meta otra orden dentro (`$(…)`, comillas invertidas) o escriba ficheros;
// - con el entorno por la jaula (motores/jaula.ts): sin credenciales salvo las que la tarea declaró, y con CI=1;
// - con plazo: si no acaba, se para y el recibo se queda como estaba.
import { spawn, type ChildProcess } from 'node:child_process'
import { enjaular } from '../motores/jaula'
import { lanza, tramos, type Comprobacion } from './recibo'

export const PLAZO_MS = 5 * 60_000

export type Resultado = { ok: boolean | null; codigo?: number; motivo?: 'tiempo' | 'no-corre' | 'parada'; ms?: number }

const NO_ACABA = /(^|\s)(--watch(All)?|watch)(\s|=|$)/
const METE = /\$\(|`/
// una redirección a un fichero; `2>&1` ya se quitó y `2>/dev/null` no escribe nada tuyo
const ESCRIBE = /(^|[^0-9&])>{1,2}/
// un cd que se queda dentro de la copia: ni absoluto (tampoco `C:`), ni hacia arriba (`..` en cualquier tramo), ni a
// casa, ni entre comillas (que el shell quita: `cd ".."` sube)
const CD_DENTRO = /^cd\s+(?![/\\~]|[A-Za-z]:)(?!(.*[/\\])?\.\.([/\\]|$))[^\s;&|<>$`"']+$/
// Lo que dice que la orden no pudo correr aquí, no que el cambio falle: si el motor hizo `cd app` en otra llamada, la
// orden corre en la raíz de la copia y no encuentra lo suyo. Un «falló» falso haría subir la escalera y pagar de más.
const NO_CORRE = [/Could not read package\.json|ENOENT[^\n]*package\.json/, /Missing script:/, /No test files found/, /No tests found/,
  /no tests ran|collected 0 items/, /ERROR: (file or directory|module or package) not found/, /could not find `Cargo\.toml`/,
  /No rule to make target|No targets specified and no makefile found/, /can't open file/]
const COLA = 8_000   // lo último que dijo, solo para leer eso: no se guarda ni se enseña
// una tubería de verdad: `|` suelta, no `||` ni `2>&1`
const TUBERIA = /(^|[^|>&])\|(?!\|)/

/** La orden que Esme vuelve a correr, o null si no hace falta o no es seguro hacerlo. */
export function ordenParaRecomprobar(ev: Comprobacion): string | null {
  const p = ev.prueba
  if (!p || (p.ok !== null && !ev.editoDespues)) return null
  const c = p.comando.trim()
  if (!c || c.endsWith('…') || METE.test(c)) return null
  const ts = tramos(c)
  const i = ts.findLastIndex((t) => lanza(t.texto))
  if (i < 0) return null
  let orden = ts[i].texto
  const m = TUBERIA.exec(orden)
  if (m) orden = orden.slice(0, m.index + m[1].length)
  orden = orden.replace(/\s*2>&1/g, '').trim()
  if (!orden || NO_ACABA.test(orden) || ESCRIBE.test(orden)) return null
  // De lo de delante solo los cd, que dicen dónde corre; si uno sale de la copia, correrla en otro sitio no diría nada.
  const delante: string[] = []
  for (let j = i - 1; j >= 0 && (ts[j].sigue === '&&' || ts[j].sigue === ';'); j--) {
    if (!/^cd(\s|$)/.test(ts[j].texto)) continue
    if (!CD_DENTRO.test(ts[j].texto)) return null
    delante.unshift(ts[j].texto)
  }
  return [...delante, orden].join(' && ')
}

function matar(h: ChildProcess): void {
  if (!h.pid) return
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(h.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    else process.kill(-h.pid, 'SIGKILL')   // el grupo entero: el shell y lo que lanzó
  } catch { /* ya no estaba */ }
}

/** Cómo acabó, por su código y lo último que dijo. También para la que corre en otro sitio (donde/servicio.ts). */
export function leerFinal(codigo: number | null, cola: string, windows = process.platform === 'win32'): Resultado {
  // 127 (sh) y 9009 (cmd): la orden no existe aquí. Eso no dice nada del cambio.
  if (codigo === null || codigo === 127 || (windows && codigo === 9009)) return { ok: null, motivo: 'no-corre' }
  if (codigo !== 0 && NO_CORRE.some((r) => r.test(cola.slice(-COLA)))) return { ok: null, motivo: 'no-corre' }
  return { ok: codigo === 0, ...(codigo ? { codigo } : {}) }
}

/** Corre la orden en la carpeta y dice cómo acabó. No lanza nunca: lo que no se puede saber es `ok: null`. */
export function correrComprobacion(dir: string, orden: string, o: { env: Record<string, string | undefined>; permitidas?: string[]; plazoMs?: number; senal?: AbortSignal }): Promise<Resultado> {
  const t0 = Date.now()
  const env = { ...enjaular(o.env, o.permitidas ?? []).env, CI: '1', FORCE_COLOR: '0', NO_COLOR: '1' }
  return new Promise((acabar) => {
    let hecho = false
    const fin = (r: Resultado) => { if (hecho) return; hecho = true; clearTimeout(reloj); o.senal?.removeEventListener('abort', parar); acabar({ ...r, ms: Date.now() - t0 }) }
    let hijo: ChildProcess
    try {
      hijo = spawn(orden, { cwd: dir, env, shell: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    } catch { acabar({ ok: null, motivo: 'no-corre', ms: 0 }); return }
    const parar = () => { matar(hijo); fin({ ok: null, motivo: 'parada' }) }
    const reloj = setTimeout(() => { matar(hijo); fin({ ok: null, motivo: 'tiempo' }) }, o.plazoMs ?? PLAZO_MS)
    if (o.senal?.aborted) { parar(); return }
    o.senal?.addEventListener('abort', parar, { once: true })
    let cola = ''
    const oir = (b: Buffer) => { cola = (cola + b.toString('utf8')).slice(-COLA) }
    hijo.stdout?.on('data', oir); hijo.stderr?.on('data', oir)
    hijo.on('error', () => fin({ ok: null, motivo: 'no-corre' }))
    hijo.on('exit', (codigo) => fin(leerFinal(codigo, cola)))
  })
}

/** La evidencia tras la comprobación de Esme. Si no supo nada, la de antes, tal cual. */
export function trasRecomprobar(ev: Comprobacion, orden: string, r: Resultado): Comprobacion {
  if (r.ok === null) return ev
  return { prueba: { comando: orden, ok: r.ok, porEsme: true, ...(r.codigo ? { codigo: r.codigo } : {}) }, editoDespues: false }
}
