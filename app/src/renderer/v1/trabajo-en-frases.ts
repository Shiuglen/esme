// El trabajo en frases (visión «Esme entera», 13-nov): los pasos seguidos de un motor no se enseñan como una lista de
// títulos («3 pasos: Leer expedientes/214-26/demanda.pdf, Leer…»), sino como lo contaría una persona: «Leyó demanda.pdf y
// contestacion-2025.docx, editó contestacion.md y corrió `npm test`, que falló». Entiende los títulos del motor propio
// («Leer x», «Editar x», la orden tal cual), los de Claude Code («Read /ruta», «Bash: orden») y la clase de cada paso.
// Lo que no sabe contar no lo inventa: queda como «N pasos más» (la lista entera sigue debajo). Puro.

export type Paso = { titulo: string; fallo: boolean; clase?: string; nombre?: string; rutas?: string[]; detalle?: string }
type Verbo = 'leer' | 'editar' | 'escribir' | 'buscar' | 'ejecutar' | 'consultar' | 'mirar'

const PASADO: Record<Verbo, string> = { leer: 'leyó', editar: 'editó', escribir: 'escribió', buscar: 'buscó', ejecutar: 'corrió', consultar: 'consultó', mirar: 'miró' }
const CUANTOS: Record<Verbo, [string, string]> = {
  leer: ['fichero', 'ficheros'], editar: ['fichero', 'ficheros'], escribir: ['fichero', 'ficheros'], buscar: ['cosa', 'cosas'],
  ejecutar: ['orden', 'órdenes'], consultar: ['página', 'páginas'], mirar: ['carpeta', 'carpetas'],
}
// lo que el motor apunta para sí (su lista de pasos) no es trabajo que contar
const RUIDO = new Set(['todowrite', 'todoread'])
const POR_NOMBRE: Record<string, Verbo> = {
  read: 'leer', edit: 'editar', multiedit: 'editar', notebookedit: 'editar', write: 'escribir', bash: 'ejecutar', powershell: 'ejecutar',
  grep: 'buscar', glob: 'buscar', ls: 'mirar', list: 'mirar', webfetch: 'consultar', websearch: 'consultar',
}
const POR_CLASE: Record<string, Verbo> = { read: 'leer', edit: 'editar', search: 'buscar', execute: 'ejecutar', fetch: 'consultar' }
const PREFIJOS: [RegExp, Verbo][] = [
  [/^(?:Leer|Read)\s+(.+)$/, 'leer'], [/^(?:Editar|Edit|MultiEdit)\s+(.+)$/, 'editar'], [/^(?:Escribir|Write)\s+(.+)$/, 'escribir'],
  [/^(?:Buscar|Grep|Glob)\s+(.+)$/, 'buscar'], [/^(?:Listar|LS)\s*(.*)$/, 'mirar'], [/^(?:Bash|PowerShell):\s*(.+)$/s, 'ejecutar'], [/^(?:Ejecutar|Run)\s+(.+)$/s, 'ejecutar'],
  [/^(?:WebFetch|WebSearch)\s+(.+)$/, 'consultar'],
]
const MAX_ORDEN = 60
const base = (ruta: string) => ruta.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || ruta
const host = (u: string) => { try { return new URL(u).host } catch { return u } }
const corta = (s: string) => (s.length > MAX_ORDEN ? `${s.slice(0, MAX_ORDEN - 1).trimEnd()}…` : s)

/** Qué hizo un paso y sobre qué; null si no se sabe contar (o es ruido, y entonces `ruido`). */
function leer(p: Paso): { verbo: Verbo; objeto: string | null } | null | 'ruido' {
  const nombre = (p.nombre ?? '').toLowerCase(), t = p.titulo.trim()
  if (RUIDO.has(nombre) || RUIDO.has(t.toLowerCase())) return 'ruido'
  let verbo: Verbo | undefined = POR_NOMBRE[nombre]
  let resto: string | null = null
  for (const [re, v] of PREFIJOS) { const m = t.match(re); if (m) { verbo ??= v; resto = m[1].trim(); break } }
  verbo ??= POR_CLASE[p.clase ?? '']
  if (!verbo) return null
  // Claude Code escribe y edita con la misma clase: el nombre o el título dicen cuál
  if (verbo === 'editar' && (nombre === 'write' || /^(?:Escribir|Write)\s/.test(t))) verbo = 'escribir'
  const objeto = verbo === 'leer' || verbo === 'editar' || verbo === 'escribir'
    ? base(p.rutas?.[0] ?? resto ?? '') || null
    : verbo === 'ejecutar' ? corta(p.detalle ?? resto ?? t) || null
    : verbo === 'consultar' ? host(p.detalle ?? resto ?? '') || null
    : verbo === 'buscar' ? (p.detalle ? `«${p.detalle}»` : resto) || null
    : null
  return { verbo, objeto }
}

// «y» se vuelve «e» ante el sonido i («a.ts e index.ts»), pero no ante «hie» ni «hia» («y hielo»)
const y = (siguiente: string) => (/^h?i/i.test(siguiente) && !/^hi[aeiouáéíóú]/i.test(siguiente) ? 'e' : 'y')
const enLista = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${y(xs[xs.length - 1])} ${xs[xs.length - 1]}`)
/** Las cláusulas de la frase: si la penúltima ya lleva su «y», la última va tras una coma («leyó a y b, y corrió c»). */
const unir = (cs: string[]) => {
  if (cs.length <= 1) return cs.join('')
  const ultima = cs[cs.length - 1], antes = cs.slice(0, -1)
  return / [ye] /.test(antes[antes.length - 1]) ? `${antes.join(', ')}, ${y(ultima)} ${ultima}` : enLista(cs)
}

/** Los pasos seguidos de un turno, en una frase que empieza en mayúscula y acaba en punto. Vacía si no hay pasos. */
export function fraseDeTrabajo(pasos: readonly Paso[]): string {
  const grupos = new Map<Verbo, Map<string, boolean>>()   // verbo → objeto → falló (el último)
  const sinObjeto = new Map<Verbo, number>()
  let raros: string[] = []
  for (const p of pasos) {
    const l = leer(p)
    if (l === 'ruido') continue
    if (!l) { raros.push(p.titulo.trim()); continue }
    if (!grupos.has(l.verbo)) grupos.set(l.verbo, new Map())
    if (l.objeto) { const g = grupos.get(l.verbo)!; g.delete(l.objeto); g.set(l.objeto, p.fallo) }
    else sinObjeto.set(l.verbo, (sinObjeto.get(l.verbo) ?? 0) + 1)
  }
  raros = raros.filter(Boolean)
  const clausulas: string[] = []
  for (const [verbo, objetos] of grupos) {
    const n = objetos.size + (sinObjeto.get(verbo) ?? 0)
    const [uno, varios] = CUANTOS[verbo]
    if (objetos.size === 0 || n > 3) { clausulas.push(`${PASADO[verbo]} ${n === 1 ? (verbo === 'mirar' ? 'una' : 'un') + ` ${uno}` : `${n} ${varios}`}`); continue }
    const nombres = [...objetos.keys()].map((o) => (verbo === 'ejecutar' ? `\`${o}\`` : o))
    const fallo = [...objetos.values()].at(-1)
    clausulas.push(`${PASADO[verbo]} ${enLista(nombres)}${fallo && verbo === 'ejecutar' ? ', que falló' : ''}`)
  }
  if (!clausulas.length) return raros.length === 1 ? `${raros[0].replace(/[.…]$/, '')}.` : raros.length ? `${raros.length} pasos.` : ''
  if (raros.length) clausulas.push(raros.length === 1 ? 'un paso más' : `${raros.length} pasos más`)
  const frase = unir(clausulas)
  return `${frase.charAt(0).toUpperCase()}${frase.slice(1)}.`
}
