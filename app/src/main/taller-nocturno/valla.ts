// La valla de noche: lo que una IA puede ejecutar en tu ordenador cuando nadie mira.
//
// De día, cada orden pasa por ti o por el modo de acceso que eliges. De noche no hay nadie, y la IA es un modelo gratis:
// puede equivocarse de carpeta, borrar donde no debe o mandar un fichero tuyo a su proveedor al leerlo. Así que el taller
// nocturno solo le deja ejecutar lo que hace falta para comprobar su trabajo: correr las pruebas y mirar (listar, leer,
// buscar, el estado de git), siempre dentro de la copia. Editar ya lo hace con sus herramientas, que no salen de ella.
//
// Es una valla contra accidentes, no una cárcel: las pruebas son código que la propia IA puede haber escrito, y corren con
// tus permisos, igual que cuando las corres tú. Lo que cierra es lo que un modelo flojo hace sin querer (rm, git push,
// curl, npm publish, leer ~/.ssh). Una cárcel de verdad es el ordenador propio de Esme (APARCADO.md).
//
// La regla: una orden son órdenes simples unidas por &&, ||, ; o |. Cada una empieza por un programa de la lista, no
// nombra rutas de fuera de la copia, y no hay nada que la terminal expanda (variables, subórdenes) ni que escriba
// ficheros por su cuenta (redirecciones, salvo tirar la salida).

export type Veredicto = { si: true } | { si: false; porque: string }
export type Opciones = { /** Programas con ruta completa que también valen (el Python del banco). */ programas?: readonly string[] }

export const SOLO_DE_NOCHE = 'De noche, sin nadie delante, solo se pueden ejecutar las pruebas y órdenes de lectura dentro de la copia (vitest, pytest, tsc, npm test, git status/diff/log, ls, cat, grep…).'

const LECTURA = new Set(['ls', 'cat', 'head', 'tail', 'wc', 'grep', 'rg', 'find', 'sort', 'uniq', 'echo', 'pwd', 'true', 'cd', 'sed'])
const GIT = new Set(['status', 'diff', 'log', 'show', 'ls-files', 'grep', 'blame', 'rev-parse'])
const NPX = new Set(['vitest', 'tsc'])
const NPM = [['test'], ['run', 'test'], ['run', 'typecheck'], ['run', 'lint']]
const BINARIOS = /^(\.\/)?([\w.-]+\/)*node_modules\/\.bin\/(vitest|tsc)$/
const PYTHON = /^python3?$/
// las variables que se pueden poner delante: otras (PATH, GIT_EXTERNAL_DIFF, NODE_OPTIONS, LD_PRELOAD…) cambian qué se ejecuta
const VARIABLES = new Set(['CI', 'NODE_ENV', 'FORCE_COLOR', 'NO_COLOR', 'TZ', 'LANG', 'LC_ALL'])
// opciones con las que un programa de lectura lanza otro programa
const LANZA = /^(--pre(=|$)|--pre-glob|--hostname-bin|--compress-program|--open-files-in-pager|-O|--ext-diff|--textconv)/
const no = (porque: string): Veredicto => ({ si: false, porque })

type Trozo = { palabras: string[] }
/** Parte la orden en órdenes simples, como lo haría la terminal, o dice por qué no se deja. */
function partir(orden: string): Trozo[] | string {
  const trozos: Trozo[] = [{ palabras: [] }]
  let palabra: string | null = null
  const cerrar = () => { if (palabra !== null) { trozos[trozos.length - 1].palabras.push(palabra); palabra = null } }
  const otro = () => { cerrar(); trozos.push({ palabras: [] }) }
  for (let i = 0; i < orden.length; i++) {
    const c = orden[i], sig = orden[i + 1]
    if (c === "'") {
      const fin = orden.indexOf("'", i + 1)
      if (fin < 0) return 'tiene una comilla sin cerrar'
      palabra = (palabra ?? '') + orden.slice(i + 1, fin); i = fin; continue
    }
    if (c === '"') {
      const fin = orden.indexOf('"', i + 1)
      if (fin < 0) return 'tiene una comilla sin cerrar'
      const dentro = orden.slice(i + 1, fin)
      if (/[$`\\]/.test(dentro)) return 'usa algo que la terminal expande ($, ` o \\ entre comillas dobles)'
      palabra = (palabra ?? '') + dentro; i = fin; continue
    }
    if (c === '$' || c === '`' || c === '\\') return 'usa algo que la terminal expande ($, ` o \\)'
    if (c === '\n' || c === '\r') return 'tiene más de una línea'
    if (c === '(' || c === ')' || c === '{' || c === '}' || c === '<') return `usa «${c}» (subórdenes o entradas desviadas)`
    if (c === ' ' || c === '\t') { cerrar(); continue }
    if (c === ';') { otro(); continue }
    if (c === '|') { if (sig === '|') i++; otro(); continue }
    if (c === '&' && sig === '&') { i++; otro(); continue }
    if (c === '>' || (c === '&' && sig === '>')) {
      // tirar la salida o juntarla con la de errores es lo único que se deja: «2>&1», «>/dev/null», «&>/dev/null»
      const resto = orden.slice(c === '&' ? i + 1 : i)
      const m = /^>>?\s*(&[12]|\/dev\/null)(?=\s|$|[;|&])/.exec(resto)
      if (!m) return 'escribe en un fichero con «>»'
      if (palabra !== null && !/^[12]$/.test(palabra)) cerrar(); else palabra = null   // el «2» de «2>» no es una palabra
      i += (c === '&' ? 1 : 0) + m[0].length - 1; continue
    }
    if (c === '&') return 'deja algo corriendo de fondo con «&»'
    palabra = (palabra ?? '') + c
  }
  cerrar()
  return trozos
}

/** Una palabra que nombra algo de fuera de la copia: una ruta absoluta, la casa de la persona o un «..». También pegada a
 *  una opción («--config=/tmp/x», «-f/etc/passwd»). */
const ruta = (x: string): boolean => x !== '/dev/null' && (x.startsWith('/') || x.startsWith('~') || /(^|\/)\.\.(\/|$)/.test(x))
const fuera = (p: string): boolean => p.split('=').some(ruta) || (/^-[A-Za-z]/.test(p) && ruta(p.replace(/^-[A-Za-z]+/, '')))

function simple(palabras: string[], o: Opciones): string | null {
  // «CI=1 npx vitest»: las variables de delante se dejan, si no nombran nada de fuera
  let i = 0
  while (i < palabras.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(palabras[i])) i++
  const ajena = palabras.slice(0, i).map((p) => p.split('=')[0]).find((n) => !VARIABLES.has(n))
  if (ajena) return `cambia una variable que no está en la lista («${ajena}»)`
  const [programa, ...args] = palabras.slice(i)
  if (!programa) return 'no dice qué ejecutar'
  const suyo = (o.programas ?? []).includes(programa)
  const mala = [...palabras.slice(0, i), ...(suyo ? [] : [programa]), ...args].find(fuera)
  if (mala) return `nombra algo de fuera de la copia («${mala}»)`
  const lanza = args.find((a) => LANZA.test(a))
  if (lanza && !BINARIOS.test(programa) && programa !== 'npx') return `con «${lanza}» lanzaría otro programa`
  const pytest = (xs: string[]) => xs[0] === '-m' && xs[1] === 'pytest'
  if (suyo || PYTHON.test(programa)) return pytest(args) ? null : `«${programa}» solo vale para correr las pruebas (-m pytest)`
  if (programa === 'pytest' || BINARIOS.test(programa)) return null
  if (programa === 'npx') return NPX.has(args[0]) ? null : `«npx ${args[0] ?? ''}» no está en la lista`
  if (programa === 'npm') return NPM.some((n) => n.every((x, k) => args[k] === x) && args.length >= n.length) ? null : `«npm ${args.slice(0, 2).join(' ')}» no está en la lista`
  if (programa === 'git') {
    if (!GIT.has(args[0])) return `«git ${args[0] ?? ''}» no está en la lista`
    return args.some((a) => a.startsWith('--output')) ? '«git» escribiría en un fichero' : null
  }
  if (!LECTURA.has(programa)) return `«${programa}» no está en la lista`
  // «cd» a secas lleva a la casa de la persona y «cd -» a donde se estuvo antes: de la copia solo se baja
  if (programa === 'cd' && (args.length !== 1 || args[0].startsWith('-'))) return '«cd» sin carpeta (o con «-») saldría de la copia'
  if (programa === 'find' && args.some((a) => /^-(delete|exec|execdir|ok|okdir|fprint0?|fprintf|fls)$/.test(a))) return '«find» haría algo más que buscar'
  if (programa === 'sed' && !(args[0] === '-n' && args.length <= 3 && /^\d+(,\d+)?p$/.test(args[1] ?? ''))) return '«sed» solo vale para leer unas líneas (sed -n 10,20p fichero)'
  if (programa === 'sort' && args.some((a) => /^-[A-Za-z]*o/.test(a) || a.startsWith('--output'))) return '«sort» escribiría en un fichero'
  return null
}

/** ¿Puede la IA ejecutar esto de noche? Si no, dice por qué, con palabras que ella pueda leer para probar otra cosa. */
export function ordenPermitida(orden: string, o: Opciones = {}): Veredicto {
  if (!orden.trim()) return no('está vacía')
  if (orden.length > 2000) return no('es demasiado larga')
  const trozos = partir(orden)
  if (typeof trozos === 'string') return no(trozos)
  for (const t of trozos) {
    if (!t.palabras.length) return no('tiene un trozo vacío')
    const mal = simple(t.palabras, o)
    if (mal) return no(mal)
  }
  return { si: true }
}
