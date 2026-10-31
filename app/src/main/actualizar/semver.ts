// Versiones semánticas (semver 2.0): leerlas y ordenarlas. 1.0.0-beta.2 < 1.0.0-beta.10 < 1.0.0 < 1.0.1.

export type Semver = { mayor: number; menor: number; parche: number; pre: (string | number)[] }

const PATRON = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/

export function leerSemver(texto: string): Semver | null {
  const m = PATRON.exec(String(texto ?? ''))
  if (!m) return null
  const nums = [m[1], m[2], m[3]].map(Number)
  if (nums.some((n) => !Number.isSafeInteger(n))) return null
  const pre = m[4] ? m[4].split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p)) : []
  return { mayor: nums[0], menor: nums[1], parche: nums[2], pre }
}

/** <0 si a va antes que b, 0 si son la misma versión (el +build no cuenta), >0 si a es más nueva. */
export function compararSemver(a: string, b: string): number {
  const x = leerSemver(a), y = leerSemver(b)
  if (!x || !y) throw new Error(`Versión no válida: ${!x ? a : b}`)
  for (const k of ['mayor', 'menor', 'parche'] as const) if (x[k] !== y[k]) return x[k] - y[k]
  if (!x.pre.length || !y.pre.length) return (x.pre.length ? -1 : 0) + (y.pre.length ? 1 : 0)
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    if (i >= x.pre.length) return -1
    if (i >= y.pre.length) return 1
    const p = x.pre[i], q = y.pre[i]
    if (p === q) continue
    if (typeof p === 'number' && typeof q === 'number') return p - q
    if (typeof p === 'number') return -1
    if (typeof q === 'number') return 1
    return p < q ? -1 : 1
  }
  return 0
}
