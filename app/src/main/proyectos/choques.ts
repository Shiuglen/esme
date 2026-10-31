// Los choques entre hilos. Cada hilo trabaja en su propia copia (un worktree con su rama), así que dos agentes nunca se
// pisan los ficheros mientras trabajan: el choque llega al TRAER los cambios a casa, cuando dos hilos tocaron lo mismo.
// Esme lo mira dos veces:
//   - antes de arrancar: cada hilo declara sus zonas (rutas o globs: «app/src/main/taller/**», «docs/ESME.md»), y dos
//     hilos cuyas zonas se pisan no trabajan a la vez (plan.ts). Un hilo sin zonas no bloquea a nadie: no se sabe qué
//     tocará, y serializarlo todo por si acaso sería frenar el proyecto entero;
//   - mientras trabajan (el radar): los ficheros que de verdad tocó cada hilo. Si dos hilos tocaron el mismo fichero, o
//     uno se salió de su zona, se avisa antes de traer nada.
// Puro, sin dependencias de Node.
import { QUIETOS, type EstadoProyecto } from './modelo'

const COMODIN = /[*?[{]/

const normal = (r: string) => r.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+/g, '/')

/** El glob hecho expresión: `**` cruza carpetas, `*` y `?` no, `{a,b}` es una u otra, `[ab]` una letra. Una ruta sin
 *  comodines es un fichero o una carpeta: «docs» casa con «docs/ESME.md». */
function aRegex(patron: string): RegExp {
  const p = normal(patron)
  let r = '', i = 0, llaves = 0
  while (i < p.length) {
    const c = p[i]
    if (c === '*') {
      if (p[i + 1] === '*') {
        const barra = p[i + 2] === '/'
        r += barra ? '(?:.*/)?' : '.*'
        i += barra ? 3 : 2
        continue
      }
      r += '[^/]*'
    } else if (c === '?') r += '[^/]'
    else if (c === '[') {
      const fin = p.indexOf(']', i + 1)
      if (fin === -1) r += '\\['
      else { r += '[' + p.slice(i + 1, fin).replace(/^!/, '^').replace(/\\/g, '\\\\') + ']'; i = fin }
    } else if (c === '{') { r += '(?:'; llaves++ }
    else if (c === '}' && llaves > 0) { r += ')'; llaves-- }
    else if (c === ',' && llaves > 0) r += '|'
    else r += c.replace(/[.+^$()|\\]/g, '\\$&')
    i++
  }
  // sin comodines, una carpeta cubre lo que tiene dentro
  return new RegExp(`^${r}${COMODIN.test(p) ? '' : '(?:/.*)?'}$`)
}

/** Si una ruta cae dentro de una zona. */
export function coincide(zona: string, ruta: string): boolean {
  return aRegex(zona).test(normal(ruta))
}

/** La parte fija de una zona: las carpetas antes del primer comodín («app/src/**\/*.tsx» → «app/src»). */
function fijo(zona: string): string[] {
  const partes = normal(zona).split('/')
  const i = partes.findIndex((s) => COMODIN.test(s))
  return (i === -1 ? partes : partes.slice(0, i)).filter(Boolean)
}

/** Si dos zonas pueden tocar el mismo fichero. Con dos globs no se puede saber sin listar el disco, así que se mira la
 *  parte fija: si una está dentro de la otra, se pisan (mejor parar a dos hilos de más que mezclar dos historias). */
export function sePisan(a: string, b: string): boolean {
  const ga = COMODIN.test(a), gb = COMODIN.test(b)
  if (ga && gb) { const fa = fijo(a), fb = fijo(b); return dentro(fa, fb) || dentro(fb, fa) }
  if (ga) return sePisan(b, a)
  // `a` no tiene comodines: es un fichero o una carpeta
  if (coincide(b, a) || coincide(a, b)) return true
  // una carpeta que está dentro de la parte fija de un glob puede tener ficheros que casen con él; un fichero, no
  return gb && !esFichero(a) && dentro(fijo(b), fijo(a))
}
// si la carpeta `corta` contiene a la carpeta `larga`
const dentro = (corta: string[], larga: string[]) => corta.length <= larga.length && corta.every((s, i) => s === larga[i])
// «ESME.md» es un fichero; «.github» o «taller», carpetas
const esFichero = (r: string) => /[^/.]\.[^/]+$/.test(normal(r))

/** Las zonas de `a` que se pisan con las de `b`, como pares. */
export function zonasQueSePisan(a: string[], b: string[]): Array<[string, string]> {
  const pares: Array<[string, string]> = []
  for (const x of a) for (const y of b) if (sePisan(x, y)) pares.push([x, y])
  return pares
}

export type Choque =
  | { tipo: 'mismo-fichero'; hilos: [string, string]; ficheros: string[] }
  | { tipo: 'fuera-de-zona'; hilo: string; ficheros: string[] }

/** El radar: lo que de verdad tocaron los hilos que aún no se han traído a casa. Dos hilos con ficheros en común
 *  chocarán al traerse; un hilo que tocó fuera de sus zonas declaradas rompe la promesa con la que arrancó. */
export function radar(e: EstadoProyecto): Choque[] {
  const abiertos = e.orden.map((id) => e.hilos[id]).filter((h) => h && h.ficheros.length > 0 && !QUIETOS.includes(h.estado))
  const choques: Choque[] = []
  for (let i = 0; i < abiertos.length; i++) {
    for (let j = i + 1; j < abiertos.length; j++) {
      const comunes = abiertos[i].ficheros.filter((f) => abiertos[j].ficheros.includes(f))
      if (comunes.length) choques.push({ tipo: 'mismo-fichero', hilos: [abiertos[i].id, abiertos[j].id], ficheros: comunes })
    }
  }
  for (const h of abiertos) {
    if (!h.zonas.length) continue
    const fuera = h.ficheros.filter((f) => !h.zonas.some((z) => coincide(z, f)))
    if (fuera.length) choques.push({ tipo: 'fuera-de-zona', hilo: h.id, ficheros: fuera })
  }
  return choques
}
