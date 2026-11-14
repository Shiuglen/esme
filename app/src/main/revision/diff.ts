// El diff unificado (el de git y el que da GitHub) leído en ficheros, trozos y líneas, cada una con su número en la base y
// en la cabeza. De aquí sale la regla que separa esta revisión de las demás: un hallazgo solo vale si apunta a una línea que
// existe en la cabeza y que el diff enseña (añadida o de contexto). Una línea borrada ya no existe; una que el diff no
// enseña, la IA no la vio. Puro: sin Node.

export type TipoLinea = '+' | '-' | ' '
export type Linea = { tipo: TipoLinea; texto: string; base: number | null; cabeza: number | null; sinSaltoFinal?: true }
export type Trozo = { cabecera: string; inicioBase: number; inicioCabeza: number; lineas: Linea[] }
export type EstadoFichero = 'nuevo' | 'borrado' | 'renombrado' | 'cambiado'
export type FicheroDiff = {
  /** la ruta en la cabeza (en uno borrado, la que tenía) */
  ruta: string
  /** la ruta en la base si cambió de nombre o se borró; null si es la misma o el fichero es nuevo */
  anterior: string | null
  estado: EstadoFichero
  binario: boolean
  trozos: Trozo[]
}

/** Quita las comillas de C con que git escribe una ruta rara («"caf\303\251.txt"»). */
export function rutaGit(cruda: string): string {
  const s = cruda.trim()
  if (!s.startsWith('"') || !s.endsWith('"') || s.length < 2) return s
  const bytes: number[] = []
  const cuerpo = s.slice(1, -1)
  const ESC: Record<string, number> = { n: 10, t: 9, r: 13, '"': 34, '\\': 92, a: 7, b: 8, f: 12, v: 11 }
  for (let i = 0; i < cuerpo.length; i++) {
    const c = cuerpo[i]
    if (c !== '\\') { for (const b of new TextEncoder().encode(c)) bytes.push(b); continue }
    const sig = cuerpo[i + 1]
    if (/[0-7]/.test(sig ?? '')) { bytes.push(parseInt(cuerpo.slice(i + 1, i + 4), 8)); i += 3 }
    else { bytes.push(ESC[sig] ?? sig.charCodeAt(0)); i += 1 }
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

/** «a/ruta» o «b/ruta» → «ruta»; «/dev/null» → null. */
const sinPrefijo = (cruda: string): string | null => {
  const r = rutaGit(cruda.replace(/\t.*$/, ''))
  if (r === '/dev/null') return null
  return /^[ab]\//.test(r) ? r.slice(2) : r
}

const CABECERA_TROZO = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/

/** Lee un diff unificado entero. Lo que no entiende lo salta: nunca lanza. */
export function leerDiff(texto: string): FicheroDiff[] {
  const out: FicheroDiff[] = []
  let f: FicheroDiff | null = null
  let t: Trozo | null = null
  let nb = 0, nc = 0, quedanB = 0, quedanC = 0
  let desde: string | null = null   // la ruta de «--- », hasta ver la de «+++ »
  const nuevo = (ruta: string): FicheroDiff => { const x: FicheroDiff = { ruta, anterior: null, estado: 'cambiado', binario: false, trozos: [] }; out.push(x); return x }
  for (const l of texto.replace(/\r\n/g, '\n').split('\n')) {
    if (l.startsWith('diff --git ')) {
      // la ruta buena llega luego (+++, rename to, Binary files); de momento, la de b/ si se puede partir sin dudas
      const m = /^diff --git (?:"?a\/(.+?)"? "?b\/(.+?)"?)$/.exec(l)
      f = nuevo(m ? rutaGit(m[2].includes('\\') ? `"${m[2]}"` : m[2]) : '')
      t = null; desde = null; quedanB = quedanC = 0
      continue
    }
    if (t && f && (quedanB > 0 || quedanC > 0)) {
      const c = l[0]
      if (c === '+' && quedanC > 0) { t.lineas.push({ tipo: '+', texto: l.slice(1), base: null, cabeza: nc++ }); quedanC--; continue }
      if (c === '-' && quedanB > 0) { t.lineas.push({ tipo: '-', texto: l.slice(1), base: nb++, cabeza: null }); quedanB--; continue }
      if ((c === ' ' || l === '') && quedanB > 0 && quedanC > 0) { t.lineas.push({ tipo: ' ', texto: l.slice(1), base: nb++, cabeza: nc++ }); quedanB--; quedanC--; continue }
    }
    if (l.startsWith('\\ ')) { const u = t?.lineas.at(-1); if (u) u.sinSaltoFinal = true; continue }
    const h = CABECERA_TROZO.exec(l)
    if (h) {
      f ??= nuevo('')
      nb = Number(h[1]); nc = Number(h[3])
      quedanB = h[2] === undefined ? 1 : Number(h[2]); quedanC = h[4] === undefined ? 1 : Number(h[4])
      t = { cabecera: l, inicioBase: nb, inicioCabeza: nc, lineas: [] }
      f.trozos.push(t)
      continue
    }
    if (!f) continue
    if (l.startsWith('--- ')) { desde = sinPrefijo(l.slice(4)); if (desde === null) f.estado = 'nuevo'; continue }
    if (l.startsWith('+++ ')) {
      const a = sinPrefijo(l.slice(4))
      if (a === null) { f.estado = 'borrado'; if (desde) { f.ruta = desde; f.anterior = desde } }
      else { f.ruta = a; if (desde && desde !== a && f.estado !== 'nuevo') { f.anterior = desde; f.estado = 'renombrado' } }
      continue
    }
    if (l.startsWith('new file mode')) { f.estado = 'nuevo'; continue }
    if (l.startsWith('deleted file mode')) { f.estado = 'borrado'; f.anterior = f.ruta; continue }
    if (l.startsWith('rename from ')) { f.anterior = rutaGit(l.slice(12)); f.estado = 'renombrado'; continue }
    if (l.startsWith('rename to ')) { f.ruta = rutaGit(l.slice(10)); f.estado = 'renombrado'; continue }
    const b = /^Binary files (.+) and (.+) differ$/.exec(l)
    if (b) {
      f.binario = true
      const de = sinPrefijo(b[1]), a = sinPrefijo(b[2])
      if (de === null) f.estado = 'nuevo'
      if (a === null) { f.estado = 'borrado'; if (de) { f.ruta = de; f.anterior = de } } else f.ruta = a
      continue
    }
    if (l.startsWith('GIT binary patch')) { f.binario = true; continue }
  }
  return out.filter((x) => x.ruta)
}

/** Las líneas de la cabeza que el diff enseña: añadidas y de contexto. Un comentario solo puede ir en una de estas. */
export function lineasValidas(f: FicheroDiff): Set<number> {
  const s = new Set<number>()
  if (f.estado === 'borrado') return s   // un binario no trae trozos: queda vacío solo
  for (const t of f.trozos) for (const l of t.lineas) if (l.tipo !== '-' && l.cabeza !== null) s.add(l.cabeza)
  return s
}

/** El índice ruta → líneas válidas, para comprobar muchos hallazgos de una vez. */
export function indiceDeLineas(fs: FicheroDiff[]): Map<string, Set<number>> {
  return new Map(fs.map((f) => [f.ruta, lineasValidas(f)]))
}

/** El diff tal como lo lee el revisor: cada línea con su número en la cabeza, para que pueda señalarla. Las borradas
 *  van sin número (ya no existen). Se corta al pasar de `max` caracteres y lo dice. */
export function diffNumerado(fs: FicheroDiff[], max = 120_000): { texto: string; truncado: boolean } {
  const partes: string[] = []
  let largo = 0
  for (const f of fs) {
    const titulo = f.estado === 'renombrado' ? `### ${f.anterior} → ${f.ruta}` : `### ${f.ruta} (${f.estado})`
    const cuerpo = f.binario ? ['(binario: no se puede comentar)'] : f.estado === 'borrado' ? ['(borrado: no se puede comentar)']
      : f.trozos.flatMap((t) => [t.cabecera, ...t.lineas.map((l) => `${l.cabeza === null ? '     ' : String(l.cabeza).padStart(5)} ${l.tipo} ${l.texto}`)])
    const bloque = [titulo, ...cuerpo].join('\n')
    if (largo + bloque.length > max) return { texto: partes.join('\n\n'), truncado: true }
    partes.push(bloque); largo += bloque.length + 2
  }
  return { texto: partes.join('\n\n'), truncado: false }
}

/** Cuántas líneas añade y quita, para el recibo. */
export function tamañoDiff(fs: FicheroDiff[]): { ficheros: number; mas: number; menos: number } {
  let mas = 0, menos = 0
  for (const f of fs) for (const t of f.trozos) for (const l of t.lineas) { if (l.tipo === '+') mas++; else if (l.tipo === '-') menos++ }
  return { ficheros: fs.length, mas, menos }
}
