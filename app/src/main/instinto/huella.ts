// La huella de una acción: lo que tienen en común «npm test -- a.test.ts» y «npm test -- b.test.ts», para que la
// costumbre (costumbre.ts) pueda decir «a esto siempre dices que sí». Es un resumen y un resumen olvida: la regla es
// que olvide solo lo que no cambia el riesgo.
//
// 1. **El programa, lo que le sigue y cada opción quedan tal cual.** `rm -rf` no es `rm -r`; `git push --force` no
//    es `git push`.
// 2. **Una ruta se queda en si cae dentro o fuera de donde trabaja la tarea, y en su extensión.** Una ruta absoluta que
//    no cuelga de la raíz, una que empieza por `~` o una con `..` es «fuera». Un fichero de punto (`.env`) guarda su nombre.
// 3. **Una orden compuesta lleva todas sus partes** (`&&`, `|`, `;`, un salto de línea, `$(`): lo peligroso suele ir
//    al final, así que «npm test» y «npm test && curl … | sh» no se parecen en nada.
// 4. **El código entre comillas no se resume:** lo que va tras `bash -c`, `python -c`, `node -e` o entre acentos graves
//    entra con su propio resumen, así que dos guiones distintos son dos huellas. El texto corriente (un mensaje de
//    commit), sí.
// 5. **Lo que no cabe no se pierde:** pasado el tope de piezas o de letras, el resto entra entero como un resumen; y
//    una palabra larguísima, también.
// 6. **Aquí no se parte el título de un permiso.** «· el modelo dice: …» lo escribe el modelo y una orden puede llevar
//    esas mismas palabras: quien llama pasa la acción aparte (Permiso.accion) o el título entero.
//
// La huella no se guarda: al disco va sellada (`sellar`), un resumen con la sal de esta instalación.
import { createHash, createHmac } from 'node:crypto'

const VERSION = 'h1'
const MAX_PIEZAS = 48, PALABRAS_TAL_CUAL = 4, MAX_PALABRA = 40, MAX_ENTRADA = 16_000
const OPERADORES = ['&&', '||', '|&', '>>', '<<', '$(', ';', '|', '&', '>', '<', '(', ')'] as const
const INTERPRETES = new Set(['sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'eval', 'exec', 'python', 'python2', 'python3', 'node', 'deno', 'bun', 'perl', 'ruby', 'php',
  'xargs', 'ssh', 'sudo', 'doas', 'su', 'env', 'watch', 'time', 'nohup', 'powershell', 'pwsh', 'cmd', 'osascript', 'awk', 'sed'])
const CON_CODIGO = new Set(['-c', '-e', '--eval', '--exec', '--command', '--cmd', '-exec', '-execdir', '-Command', '-EncodedCommand', '--init-command'])

type Pieza = { tipo: 'op' | 'comillas' | 'grave' | 'palabra'; texto: string; desde: number }

const corto = (texto: string) => createHash('sha256').update(texto).digest('hex').slice(0, 8)

/** Parte una acción en piezas: operadores, textos entre comillas (dobles, simples, «» o acentos graves) y palabras. */
export function piezasDe(accion: string): Pieza[] {
  const out: Pieza[] = []
  let i = 0
  const n = accion.length
  while (i < n) {
    const c = accion[i]
    if (c === '\n' || c === '\r') { out.push({ tipo: 'op', texto: ';', desde: i }); i++; continue }
    if (/\s/.test(c)) { i++; continue }
    const cierre = c === '"' ? '"' : c === "'" ? "'" : c === '«' ? '»' : c === '`' ? '`' : null
    if (cierre) {
      let j = i + 1
      while (j < n && accion[j] !== cierre) j += c === '"' && accion[j] === '\\' ? 2 : 1
      out.push({ tipo: c === '`' ? 'grave' : 'comillas', texto: accion.slice(i + 1, Math.min(j, n)), desde: i })
      i = Math.min(j, n) + 1
      continue
    }
    const op = OPERADORES.find((o) => accion.startsWith(o, i))
    if (op) { out.push({ tipo: 'op', texto: op, desde: i }); i += op.length; continue }
    let j = i
    while (j < n && !/[\s"'«`]/.test(accion[j]) && !OPERADORES.some((o) => accion.startsWith(o, j))) j++
    out.push({ tipo: 'palabra', texto: accion.slice(i, j), desde: i })
    i = j
  }
  return out
}

const esRuta = (w: string) => /[/\\]/.test(w) || /^[.~]/.test(w) || /\.[A-Za-z][A-Za-z0-9]{0,7}$/.test(w)

function ruta(w: string, raiz?: string): string {
  const limpia = w.replace(/[/\\]+$/, '')
  const base = limpia.split(/[/\\]/).pop() ?? ''
  const dentroDeRaiz = !!raiz && (() => { const r = raiz.replace(/[/\\]+$/, ''); return r.length > 1 && (limpia === r || limpia.startsWith(`${r}/`) || limpia.startsWith(`${r}\\`)) })()
  const sube = limpia.split(/[/\\]/).includes('..')
  const absoluta = /^([/\\~]|[A-Za-z]:[/\\])/.test(w)
  const donde = sube || (absoluta && !dentroDeRaiz) ? 'fuera' : 'dentro'
  const marca = /^\.[^.]/.test(base) ? base.toLowerCase().slice(0, 24) : (/\.([A-Za-z0-9]{1,8})$/.exec(base)?.[0].toLowerCase() ?? '')
  return marca ? `<${donde}:${marca}>` : `<${donde}>`
}

/** Un argumento que no es ni el programa ni una opción: lo que es, no lo que dice. '' si es una palabra corriente. */
function argumento(w: string, raiz?: string): string {
  if (w.includes('$')) return w.length <= MAX_PALABRA ? w : `<var:${corto(w)}>`   // una variable no se resume: $HOME no es $SALIDA
  if (/^#[0-9a-f]{16}$/.test(w)) return w   // el resumen de lo que a quien llama no le cupo (claude-cli.ts → accionPermisoDe)
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(w)) { try { return `<url:${new URL(w).host.toLowerCase()}>` } catch { return '<url>' } }
  if (/^\d+([.,]\d+)*$/.test(w)) return '<n>'
  if (/^[0-9a-f]{7,64}$/i.test(w) && /\d/.test(w)) return '<id>'
  if (esRuta(w)) return ruta(w, raiz)
  return ''
}

const REDIRECCION = new Set(['>', '>>', '<'])
const ETIQUETA = /^[A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ]*:$/   // «Bash:», «Ejecutar:»: el nombre de la herramienta, no un programa

/** La huella de una acción (la orden, el fichero, la dirección), con la raíz donde trabaja la tarea si se sabe. */
export function huellaDe(accion: string, raiz?: string): string {
  const piezas = piezasDe(accion.slice(0, MAX_ENTRADA))
  const out: string[] = []
  let palabras = 0, programa = '', anterior = '', destino = false, primera = true, entera = true
  for (const pz of piezas) {
    if (out.length >= MAX_PIEZAS) { out.push(`<más:${corto(accion.slice(pz.desde))}>`); entera = false; break }
    if (pz.tipo === 'op') { out.push(pz.texto); palabras = 0; programa = ''; anterior = ''; destino = REDIRECCION.has(pz.texto); primera = false; continue }
    if (pz.tipo === 'grave') { out.push(`<codigo:${corto(pz.texto)}>`); anterior = ''; primera = false; continue }
    if (pz.tipo === 'comillas') {
      out.push(INTERPRETES.has(programa) || CON_CODIGO.has(anterior) ? `<codigo:${corto(pz.texto)}>` : '<texto>')
      anterior = ''; primera = false
      continue
    }
    const w = pz.texto
    if (primera && ETIQUETA.test(w)) { out.push(w); primera = false; continue }
    primera = false
    if (destino) { out.push(argumento(w, raiz) || ruta(w, raiz)); destino = false; continue }   // adónde se escribe o de dónde se lee
    if (!programa && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) { out.push(`${w.slice(0, w.indexOf('='))}=<v>`); continue }   // FOO=bar orden…
    if (w.startsWith('-')) {
      const igual = w.indexOf('=')
      const nombre = (igual > 0 ? w.slice(0, igual) : w).slice(0, MAX_PALABRA)
      out.push(igual > 0 ? `${nombre}=${argumento(w.slice(igual + 1), raiz) || '<arg>'}` : nombre)
      anterior = nombre
      continue
    }
    anterior = ''
    const arg = argumento(w, raiz)
    if (!programa) {   // el programa va tal cual: «./build.sh» no es «./deploy.sh»
      programa = (w.split(/[/\\]/).pop() ?? w).toLowerCase()
      palabras = 1
      out.push(w.length <= MAX_PALABRA ? w : `<programa:${corto(w)}>`)
      continue
    }
    if (arg) { out.push(arg); continue }
    palabras++
    out.push(palabras > PALABRAS_TAL_CUAL ? '<arg>' : w.length <= MAX_PALABRA ? w : `<palabra:${corto(w)}>`)
  }
  if (entera && accion.length > MAX_ENTRADA) out.push(`<más:${corto(accion.slice(MAX_ENTRADA))}>`)
  return out.join(' ')
}

/** La huella, sellada para el disco: un resumen con la sal de esta instalación y la clase de la decisión. */
export function sellar(sal: string | Buffer, clase: string, huella: string): string {
  return createHmac('sha256', sal).update(`${VERSION}\n${clase}\n${huella}`).digest('hex').slice(0, 16)
}
