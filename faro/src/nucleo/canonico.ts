// JSON canónico para firmar: claves ordenadas, sin espacios y solo enteros (el subconjunto de RFC 8785 que usan los
// manifiestos). La misma estructura da siempre los mismos bytes, así que la firma no depende de quién lo serializó.

export type Canonico = string | number | boolean | null | Canonico[] | { [k: string]: Canonico }

export function canonico(v: unknown): string {
  if (v === null) return 'null'
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (typeof v === 'string') return JSON.stringify(v)
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) throw new Error(`El JSON canónico solo admite enteros seguros: ${v}`)
    return String(v)
  }
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>
    const claves = Object.keys(o).filter((k) => o[k] !== undefined).sort()
    return `{${claves.map((k) => `${JSON.stringify(k)}:${canonico(o[k])}`).join(',')}}`
  }
  throw new Error(`Valor que no cabe en JSON canónico: ${typeof v}`)
}

/** ¿Este texto es exactamente la forma canónica de lo que dice? (Rechaza espacios, claves desordenadas, decimales…) */
export function esCanonico(texto: string): boolean {
  try { return canonico(JSON.parse(texto)) === texto } catch { return false }
}
