// El evaluador propio de fórmulas: Esme recalcula cada fórmula de la hoja que escribe, en vez de fiarse de lo que la IA
// dice que sale. Es el corazón del recibo de una hoja (hoja-recibo.ts).
//
// Cubre el subconjunto común (aritmética, comparaciones, &, referencias y rangos, entre hojas, SUM, AVERAGE, MIN, MAX,
// COUNT, COUNTA, IF, AND, OR, NOT, ROUND, ABS, SUMIF, COUNTIF, IFERROR, CONCAT) con la semántica de Excel donde importa:
// -2^2 es 4, el texto de un rango no suma, ROUND redondea alejándose del cero y los errores viajan.
// Lo que no sabe evaluar no lo inventa: la celda sale «sin comprobar», y con ella todo lo que dependa de ella.
// Sin HyperFormula a propósito: es GPL. Esto es puro, sin Node.

export type CodigoError = '#DIV/0!' | '#REF!' | '#NAME?' | '#VALUE!' | '#N/A' | '#NUM!' | '#NULL!'
export type ErrorHoja = { error: CodigoError }
export type Valor = number | string | boolean | null | ErrorHoja
export type Celda = { valor?: Valor; formula?: string }
/** Un libro: hojas por nombre, celdas por dirección («B3»). */
export type Libro = { hojas: Record<string, Record<string, Celda>> }
export type Resultado =
  | { tipo: 'valor'; valor: Valor }
  | { tipo: 'sin-comprobar'; motivo: string }
  | { tipo: 'circular'; ciclo: string[] }

export const esError = (v: unknown): v is ErrorHoja => typeof v === 'object' && v !== null && 'error' in v
const err = (e: CodigoError): ErrorHoja => ({ error: e })
const ERRORES: CodigoError[] = ['#DIV/0!', '#REF!', '#NAME?', '#VALUE!', '#N/A', '#NUM!', '#NULL!']

// Funciones de Excel que existen pero este evaluador no calcula: dan «sin comprobar», nunca #NAME?. Un nombre que no está
// ni aquí ni entre las propias sí es #NAME? (lo que Excel enseñaría con un nombre mal escrito, p. ej. SUMA).
const CONOCIDAS_SIN_EVALUAR = new Set(('VLOOKUP HLOOKUP XLOOKUP LOOKUP INDEX MATCH XMATCH OFFSET INDIRECT CHOOSE SUMPRODUCT '
  + 'SUMIFS COUNTIFS AVERAGEIF AVERAGEIFS MAXIFS MINIFS IFS SWITCH TODAY NOW DATE DATEDIF YEAR MONTH DAY WEEKDAY EDATE EOMONTH '
  + 'NETWORKDAYS TEXT VALUE LEFT RIGHT MID LEN UPPER LOWER PROPER TRIM SUBSTITUTE REPLACE FIND SEARCH TEXTJOIN '
  + 'CONCATENATE ROUNDUP ROUNDDOWN INT MOD POWER SQRT EXP LN LOG LOG10 PI RAND RANDBETWEEN CEILING FLOOR TRUNC SIGN '
  + 'MEDIAN MODE STDEV STDEVP VAR VARP LARGE SMALL RANK PERCENTILE QUARTILE COUNTBLANK ISBLANK ISNUMBER ISTEXT ISERROR '
  + 'ISNA IFNA NA ROW ROWS COLUMN COLUMNS UNIQUE FILTER SORT SEQUENCE PMT FV PV NPV IRR RATE NPER XOR TRANSPOSE HYPERLINK').split(' '))

// ── Lectura de la fórmula ────────────────────────────────────────────────────────────────────────────────────────────
type Nodo =
  | { t: 'num'; v: number } | { t: 'str'; v: string } | { t: 'bool'; v: boolean } | { t: 'err'; v: CodigoError }
  | { t: 'ref'; hoja?: string; col: number; fila: number }
  | { t: 'rango'; hoja?: string; c1: number; f1: number; c2: number; f2: number }
  | { t: 'fn'; nombre: string; args: Nodo[] }
  | { t: 'bin'; op: string; a: Nodo; b: Nodo } | { t: 'neg'; a: Nodo } | { t: 'pct'; a: Nodo }

type Token = { k: 'num' | 'str' | 'bool' | 'err' | 'ref' | 'fn' | 'op' | '(' | ')' | ','; v: string; nodo?: Nodo }

const MAX_COL = 16384, MAX_FILA = 1048576
export const colANum = (c: string): number => [...c.toUpperCase()].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0)
export const numACol = (n: number): string => { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26) } return s }
export const direccion = (col: number, fila: number) => numACol(col) + fila
export function partirDireccion(d: string): { col: number; fila: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(d)
  return m ? { col: colANum(m[1]), fila: Number(m[2]) } : null
}

class FormulaRara extends Error {}

const HOJA = String.raw`(?:'((?:[^']|'')+)'|([A-Za-z_\u00C0-\uFFFF][\w.\u00C0-\uFFFF]*))!`
const CELDA = String.raw`\$?([A-Za-z]{1,3})\$?(\d+)`
const RE_REF = new RegExp(String.raw`(?:${HOJA})?${CELDA}(?::${CELDA})?`, 'y')
const RE_COLS = new RegExp(String.raw`(?:${HOJA})?\$?([A-Za-z]{1,3}):\$?([A-Za-z]{1,3})(?![\w(])`, 'y')
const RE_NUM = /(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/iy
const RE_NOMBRE = /[A-Za-z_][\w.]*/y

function tokenizar(f: string): Token[] {
  const out: Token[] = []
  let i = 0
  const prueba = (re: RegExp) => { re.lastIndex = i; return re.exec(f) }
  while (i < f.length) {
    const c = f[i]
    if (/\s/.test(c)) { i++; continue }
    if (c === '"') {
      let j = i + 1, s = ''
      for (;;) {
        if (j >= f.length) throw new FormulaRara('comillas sin cerrar')
        if (f[j] === '"') { if (f[j + 1] === '"') { s += '"'; j += 2; continue } break }
        s += f[j++]
      }
      out.push({ k: 'str', v: s }); i = j + 1; continue
    }
    if (c === '#') {
      const e = ERRORES.find((x) => f.startsWith(x, i))
      if (!e) throw new FormulaRara('error desconocido')
      out.push({ k: 'err', v: e }); i += e.length; continue
    }
    if ('(),'.includes(c)) { out.push({ k: c as '(' | ')' | ',', v: c }); i++; continue }
    const op = ['<=', '>=', '<>'].find((o) => f.startsWith(o, i)) ?? ('+-*/^&=<>%'.includes(c) ? c : null)
    if (op) { out.push({ k: 'op', v: op }); i += op.length; continue }
    // una referencia gana a un nombre salvo que lo siga «(» (LOG10( es una función, no la celda LOG10)
    let m = prueba(RE_REF)
    if (m && f[i + m[0].length] !== '(' && !/[\w]/.test(f[i + m[0].length] ?? '')) {
      const hoja = m[1]?.replace(/''/g, "'") ?? m[2]
      const c1 = colANum(m[3]), f1 = Number(m[4])
      const nodo: Nodo = m[5] ? { t: 'rango', hoja, c1, f1, c2: colANum(m[5]), f2: Number(m[6]) } : { t: 'ref', hoja, col: c1, fila: f1 }
      out.push({ k: 'ref', v: m[0], nodo }); i += m[0].length; continue
    }
    m = prueba(RE_COLS)
    if (m) {
      out.push({ k: 'ref', v: m[0], nodo: { t: 'rango', hoja: m[1]?.replace(/''/g, "'") ?? m[2], c1: colANum(m[3]), f1: 1, c2: colANum(m[4]), f2: MAX_FILA } })
      i += m[0].length; continue
    }
    m = prueba(RE_NUM)
    if (m) { out.push({ k: 'num', v: m[0] }); i += m[0].length; continue }
    m = prueba(RE_NOMBRE)
    if (m) {
      const nombre = m[0].toUpperCase().replace(/^_XLFN\./, '').replace(/^_XLWS\./, '')
      i += m[0].length
      if (f[i] === '(') { out.push({ k: 'fn', v: nombre }); i++; continue }
      if (nombre === 'TRUE' || nombre === 'FALSE') { out.push({ k: 'bool', v: nombre }); continue }
      // un nombre suelto (un rango con nombre): Excel lo resolvería; aquí no hay nombres definidos
      out.push({ k: 'err', v: '#NAME?' }); continue
    }
    throw new FormulaRara(`no entiendo «${c}»`)
  }
  return out
}

/** Precedencia de Excel, de menos a más: comparaciones, &, + -, * /, ^, menos unario, %. */
export function analizar(formula: string): Nodo {
  const ts = tokenizar(formula.replace(/^=/, ''))
  let p = 0
  const mira = () => ts[p]
  const esOp = (...ops: string[]) => mira()?.k === 'op' && ops.includes(mira().v)
  const binaria = (sig: () => Nodo, ops: string[]) => () => {
    let a = sig()
    while (esOp(...ops)) { const op = ts[p++].v; a = { t: 'bin', op, a, b: sig() } }
    return a
  }
  const atomo = (): Nodo => {
    const t = ts[p++]
    if (!t) throw new FormulaRara('fórmula cortada')
    switch (t.k) {
      case 'num': return { t: 'num', v: Number(t.v) }
      case 'str': return { t: 'str', v: t.v }
      case 'bool': return { t: 'bool', v: t.v === 'TRUE' }
      case 'err': return { t: 'err', v: t.v as CodigoError }
      case 'ref': return t.nodo!
      case '(': { const e = comparacion(); if (ts[p++]?.k !== ')') throw new FormulaRara('falta «)»'); return e }
      case 'fn': {
        const args: Nodo[] = []
        if (mira()?.k === ')') { p++; return { t: 'fn', nombre: t.v, args } }
        for (;;) {
          // un argumento vacío (IF(A1,,2)) vale lo que un vacío
          if (mira()?.k === ',' || mira()?.k === ')') args.push({ t: 'str', v: '' })
          else args.push(comparacion())
          const s = ts[p++]
          if (s?.k === ')') return { t: 'fn', nombre: t.v, args }
          if (s?.k !== ',') throw new FormulaRara('falta «)»')
        }
      }
      default: throw new FormulaRara(`no esperaba «${t.v}»`)
    }
  }
  const postfijo = (): Nodo => { let a = atomo(); while (esOp('%')) { p++; a = { t: 'pct', a } } return a }
  const unario = (): Nodo => {
    if (esOp('-')) { p++; return { t: 'neg', a: unario() } }
    if (esOp('+')) { p++; return unario() }
    return postfijo()
  }
  const potencia = binaria(unario, ['^'])
  const producto = binaria(potencia, ['*', '/'])
  const suma = binaria(producto, ['+', '-'])
  const concat = binaria(suma, ['&'])
  const comparacion = binaria(concat, ['=', '<>', '<', '>', '<=', '>='])
  const raiz = comparacion()
  if (p < ts.length) throw new FormulaRara(`sobra «${ts[p].v}»`)
  return raiz
}

// ── Evaluación ───────────────────────────────────────────────────────────────────────────────────────────────────────
class SinComprobar extends Error { constructor(public motivo: string) { super(motivo) } }
class Circular extends Error { constructor(public ciclo: string[]) { super('circular') } }

type Matriz = Valor[][]
type Eval = Valor | { matriz: Matriz }
const esMatriz = (v: Eval): v is { matriz: Matriz } => typeof v === 'object' && v !== null && 'matriz' in v

function aNumero(v: Valor): number | ErrorHoja {
  if (esError(v)) return v
  if (v === null || v === '') return 0
  if (typeof v === 'number') return v
  if (typeof v === 'boolean') return v ? 1 : 0
  const n = Number(v.trim())
  return v.trim() !== '' && Number.isFinite(n) ? n : err('#VALUE!')
}
const aTexto = (v: Valor): string => v === null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : typeof v === 'number' ? textoDeNumero(v) : String(v)
/** Como lo escribe Excel: sin ceros de más ni el ruido de la coma flotante (0,1+0,2 se lee 0.3). */
export const textoDeNumero = (n: number): string => String(Number(n.toPrecision(15)))
function aBool(v: Valor): boolean | ErrorHoja {
  if (esError(v)) return v
  if (typeof v === 'boolean') return v
  if (v === null) return false
  if (typeof v === 'number') return v !== 0
  const s = v.toUpperCase()
  return s === 'TRUE' ? true : s === 'FALSE' ? false : err('#VALUE!')
}
const aplanar = (e: Eval): Valor[] => esMatriz(e) ? e.matriz.flat() : [e]
const escalar = (e: Eval): Valor => esMatriz(e) ? (e.matriz.length === 1 && e.matriz[0].length === 1 ? e.matriz[0][0] : err('#VALUE!')) : e

/** Orden de Excel al comparar: números < texto < lógicos; el texto, sin mayúsculas. */
function comparar(a: Valor, b: Valor): number {
  const rango = (v: Valor) => typeof v === 'number' || v === null ? 0 : typeof v === 'string' ? 1 : 2
  if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0
  if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0
  const ra = rango(a), rb = rango(b)
  if (ra !== rb) return ra - rb
  if (typeof a === 'string') { const x = a.toLowerCase(), y = (b as string).toLowerCase(); return x < y ? -1 : x > y ? 1 : 0 }
  return Number(a) - Number(b)
}

/** ROUND de Excel: la mitad se aleja del cero, y sin el ruido de la coma flotante (ROUND(2.675;2) es 2,68). */
export function redondear(x: number, d: number): number {
  const f = 10 ** Math.trunc(d)
  const s = Math.sign(x)
  return s * Math.round(Number((Math.abs(x) * f).toPrecision(15))) / f
}

/** «>5», «<>x», «=a*», 3… a una prueba sobre un valor (SUMIF, COUNTIF). */
function criterio(c: Valor): (v: Valor) => boolean {
  if (typeof c === 'number' || typeof c === 'boolean') return (v) => v !== null && comparar(v, c) === 0
  const s = aTexto(c)
  const m = /^(<=|>=|<>|<|>|=)?(.*)$/s.exec(s)!
  const op = m[1] ?? '=', resto = m[2]
  const n = Number(resto)
  const objetivo: Valor = resto !== '' && Number.isFinite(n) ? n : /^(true|false)$/i.test(resto) ? resto.toUpperCase() === 'TRUE' : resto
  if (typeof objetivo === 'string' && (op === '=' || op === '<>')) {
    const re = new RegExp('^' + objetivo.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/~\*/g, '\u0001').replace(/~\?/g, '\u0002')
      .replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\u0001/g, '\\*').replace(/\u0002/g, '\\?') + '$', 'is')
    const igual = (v: Valor) => objetivo === '' ? v === null || v === '' : typeof v === 'string' && re.test(v)
    return op === '=' ? igual : (v) => !igual(v)
  }
  return (v) => {
    if (v === null || esError(v)) return op === '<>'
    // un criterio numérico solo casa con números (el texto «5» no cuenta para «>3»)
    if (typeof objetivo === 'number' && typeof v !== 'number') return op === '<>'
    const r = comparar(v, objetivo)
    return op === '=' ? r === 0 : op === '<>' ? r !== 0 : op === '<' ? r < 0 : op === '>' ? r > 0 : op === '<=' ? r <= 0 : r >= 0
  }
}

/** Recalcula todas las fórmulas del libro. La clave del resultado es «Hoja!A1». */
export function recalcular(libro: Libro): Map<string, Resultado> {
  const hojas = new Map(Object.keys(libro.hojas).map((h) => [h.toLowerCase(), h]))
  const memo = new Map<string, Resultado>()
  const pila: string[] = []
  const filasUsadas = new Map<string, number>()
  const maxFila = (hoja: string) => {
    let n = filasUsadas.get(hoja)
    if (n === undefined) { n = Math.max(0, ...Object.keys(libro.hojas[hoja]).map((d) => partirDireccion(d)?.fila ?? 0)); filasUsadas.set(hoja, n) }
    return n
  }

  const resolverHoja = (actual: string, h?: string): string | null => h === undefined ? actual : hojas.get(h.toLowerCase()) ?? null

  const celda = (hoja: string, col: number, fila: number): Valor => {
    if (col < 1 || col > MAX_COL || fila < 1 || fila > MAX_FILA) return err('#REF!')
    const clave = `${hoja}!${direccion(col, fila)}`
    const c = libro.hojas[hoja][direccion(col, fila)]
    if (!c) return null
    if (c.formula === undefined) return c.valor ?? null
    const r = evaluarCelda(hoja, direccion(col, fila))
    if (r.tipo === 'valor') return r.valor
    if (r.tipo === 'sin-comprobar') throw new SinComprobar(r.motivo.startsWith('depende') ? r.motivo : `depende de ${clave}, que ${r.motivo}`)
    throw new Circular(r.ciclo)
  }

  const evaluar = (n: Nodo, hoja: string): Eval => {
    switch (n.t) {
      case 'num': case 'str': case 'bool': return n.v
      case 'err': return err(n.v)
      case 'ref': {
        const h = resolverHoja(hoja, n.hoja)
        return h === null ? err('#REF!') : celda(h, n.col, n.fila)
      }
      case 'rango': {
        const h = resolverHoja(hoja, n.hoja)
        if (h === null) return err('#REF!')
        const [c1, c2] = [Math.min(n.c1, n.c2), Math.max(n.c1, n.c2)]
        const [f1, f2] = [Math.min(n.f1, n.f2), Math.min(Math.max(n.f1, n.f2), n.f2 === MAX_FILA ? maxFila(h) : MAX_FILA)]
        if (c2 > MAX_COL || Math.max(n.f1, n.f2) > MAX_FILA) return err('#REF!')
        const m: Matriz = []
        for (let f = f1; f <= f2; f++) { const fila: Valor[] = []; for (let c = c1; c <= c2; c++) fila.push(celda(h, c, f)); m.push(fila) }
        return { matriz: m }
      }
      case 'neg': { const v = aNumero(escalar(evaluar(n.a, hoja))); return esError(v) ? v : -v }
      case 'pct': { const v = aNumero(escalar(evaluar(n.a, hoja))); return esError(v) ? v : v / 100 }
      case 'bin': {
        const a = escalar(evaluar(n.a, hoja)), b = escalar(evaluar(n.b, hoja))
        if (esError(a)) return a
        if (esError(b)) return b
        if (n.op === '&') return aTexto(a) + aTexto(b)
        if (['=', '<>', '<', '>', '<=', '>='].includes(n.op)) {
          const r = comparar(a, b)
          return n.op === '=' ? r === 0 : n.op === '<>' ? r !== 0 : n.op === '<' ? r < 0 : n.op === '>' ? r > 0 : n.op === '<=' ? r <= 0 : r >= 0
        }
        const x = aNumero(a), y = aNumero(b)
        if (esError(x)) return x
        if (esError(y)) return y
        switch (n.op) {
          case '+': return x + y
          case '-': return x - y
          case '*': return x * y
          case '/': return y === 0 ? err('#DIV/0!') : x / y
          case '^': { const r = x ** y; return Number.isFinite(r) ? r : err('#NUM!') }
        }
        throw new SinComprobar(`usa el operador ${n.op}`)
      }
      case 'fn': return funcion(n.nombre, n.args, hoja)
    }
  }

  /** Los números de los argumentos: en un rango, solo números (el texto y los lógicos no cuentan); sueltos, se convierten. */
  const numeros = (args: Nodo[], hoja: string): number[] | ErrorHoja => {
    const out: number[] = []
    for (const a of args) {
      const e = evaluar(a, hoja)
      if (esMatriz(e)) {
        for (const v of e.matriz.flat()) { if (esError(v)) return v; if (typeof v === 'number') out.push(v) }
      } else {
        if (e === null) continue
        const n = aNumero(e)
        if (esError(n)) return n
        out.push(n)
      }
    }
    return out
  }

  const funcion = (nombre: string, args: Nodo[], hoja: string): Eval => {
    const aridad = (min: number, max = min) => { if (args.length < min || args.length > max) throw new SinComprobar(`llama a ${nombre} con ${args.length} argumentos`) }
    switch (nombre) {
      case 'SUM': { const ns = numeros(args, hoja); return esError(ns) ? ns : ns.reduce((s, x) => s + x, 0) }
      case 'AVERAGE': { const ns = numeros(args, hoja); return esError(ns) ? ns : ns.length ? ns.reduce((s, x) => s + x, 0) / ns.length : err('#DIV/0!') }
      case 'MIN': { const ns = numeros(args, hoja); return esError(ns) ? ns : ns.length ? Math.min(...ns) : 0 }
      case 'MAX': { const ns = numeros(args, hoja); return esError(ns) ? ns : ns.length ? Math.max(...ns) : 0 }
      case 'COUNT': {
        let n = 0
        for (const a of args) { const e = evaluar(a, hoja); if (esMatriz(e)) n += e.matriz.flat().filter((v) => typeof v === 'number').length; else if (!esError(e) && !esError(aNumero(e)) && e !== null) n++ }
        return n
      }
      case 'COUNTA': return args.reduce((n, a) => n + aplanar(evaluar(a, hoja)).filter((v) => v !== null).length, 0)
      case 'IF': {
        aridad(1, 3)
        const c = aBool(escalar(evaluar(args[0], hoja)))
        if (esError(c)) return c
        return c ? (args[1] ? escalar(evaluar(args[1], hoja)) : true) : (args[2] ? escalar(evaluar(args[2], hoja)) : false)
      }
      case 'AND': case 'OR': {
        const vs: boolean[] = []
        for (const a of args) {
          const e = evaluar(a, hoja)
          for (const v of aplanar(e)) {
            if (esError(v)) return v
            if (esMatriz(e) && (typeof v === 'string' || v === null)) continue
            const b = aBool(v)
            if (esError(b)) return b
            vs.push(b)
          }
        }
        if (!vs.length) return err('#VALUE!')
        return nombre === 'AND' ? vs.every(Boolean) : vs.some(Boolean)
      }
      case 'NOT': { aridad(1); const b = aBool(escalar(evaluar(args[0], hoja))); return esError(b) ? b : !b }
      case 'ROUND': {
        aridad(2)
        const x = aNumero(escalar(evaluar(args[0], hoja))), d = aNumero(escalar(evaluar(args[1], hoja)))
        return esError(x) ? x : esError(d) ? d : redondear(x, d)
      }
      case 'ABS': { aridad(1); const x = aNumero(escalar(evaluar(args[0], hoja))); return esError(x) ? x : Math.abs(x) }
      case 'SUMIF': case 'COUNTIF': {
        aridad(2, nombre === 'SUMIF' ? 3 : 2)
        const rango = evaluar(args[0], hoja)
        if (!esMatriz(rango)) { if (esError(rango)) return rango; throw new SinComprobar(`usa ${nombre} sobre algo que no es un rango`) }
        const prueba = criterio(escalar(evaluar(args[1], hoja)))
        if (nombre === 'COUNTIF') return rango.matriz.flat().filter(prueba).length
        const suma = args[2] ? evaluar(args[2], hoja) : rango
        if (!esMatriz(suma)) { if (esError(suma)) return suma; throw new SinComprobar('usa SUMIF con un rango de suma que no es un rango') }
        let s = 0
        rango.matriz.forEach((fila, i) => fila.forEach((v, j) => {
          if (!prueba(v)) return
          const x = suma.matriz[i]?.[j] ?? null
          if (esError(x)) throw new ErrorDentro(x)
          if (typeof x === 'number') s += x
        }))
        return s
      }
      case 'IFERROR': { aridad(2); const v = escalar(evaluar(args[0], hoja)); return esError(v) ? escalar(evaluar(args[1], hoja)) : v }
      case 'CONCAT': {
        let s = ''
        for (const a of args) for (const v of aplanar(evaluar(a, hoja))) { if (esError(v)) return v; s += aTexto(v) }
        return s
      }
    }
    if (CONOCIDAS_SIN_EVALUAR.has(nombre)) throw new SinComprobar(`usa ${nombre}, que Esme aún no recalcula`)
    return err('#NAME?')
  }

  class ErrorDentro extends Error { constructor(public valor: ErrorHoja) { super(valor.error) } }

  function evaluarCelda(hoja: string, dir: string): Resultado {
    const clave = `${hoja}!${dir}`
    const hecho = memo.get(clave)
    if (hecho) return hecho
    const i = pila.indexOf(clave)
    if (i >= 0) throw new Circular(pila.slice(i))
    pila.push(clave)
    let r: Resultado
    try {
      const formula = libro.hojas[hoja][dir].formula!
      let arbol: Nodo
      try { arbol = analizar(formula) } catch (e) { throw new SinComprobar(`tiene una fórmula que no sé leer (${(e as Error).message})`) }
      let v: Eval
      try { v = evaluar(arbol, hoja) } catch (e) { if (e instanceof ErrorDentro) v = e.valor; else throw e }
      r = { tipo: 'valor', valor: escalar(v) }
    } catch (e) {
      if (e instanceof SinComprobar) r = { tipo: 'sin-comprobar', motivo: e.motivo }
      else if (e instanceof Circular) {
        // la celda está en el ciclo, o depende de uno: en los dos casos Excel no da un valor fiable
        r = { tipo: 'circular', ciclo: e.ciclo }
        if (!e.ciclo.includes(clave) || e.ciclo[0] !== clave) { pila.pop(); memo.set(clave, r); throw e }
      } else throw e
    } finally {
      if (pila[pila.length - 1] === clave) pila.pop()
    }
    memo.set(clave, r)
    return r
  }

  for (const hoja of Object.keys(libro.hojas)) {
    for (const [dir, c] of Object.entries(libro.hojas[hoja])) {
      if (c.formula === undefined) continue
      try { evaluarCelda(hoja, dir) } catch (e) {
        if (!(e instanceof Circular)) throw e
        memo.set(`${hoja}!${dir}`, { tipo: 'circular', ciclo: e.ciclo })
      }
    }
  }
  return memo
}

/** Cómo se enseña un valor en el recibo. */
export const mostrar = (v: Valor): string => esError(v) ? v.error : v === null ? '(vacía)' : typeof v === 'number' ? textoDeNumero(v) : typeof v === 'boolean' ? (v ? 'VERDADERO' : 'FALSO') : `«${v}»`

/** ¿Es el valor que se esperaba? Números con tolerancia relativa (la coma flotante no es un fallo); texto exacto. */
export function igualQue(v: Valor, esperado: Valor): boolean {
  if (typeof esperado === 'number') {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
    return Number.isFinite(n) && Math.abs(n - esperado) <= 1e-9 * Math.max(1, Math.abs(esperado))
  }
  if (esError(esperado)) return esError(v) && v.error === esperado.error
  if (esError(v)) return false
  return v === esperado || (v === null && esperado === '')
}
