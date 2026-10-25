// Lo que repites, hecho plantilla: el Sueño agrupa los encargos que vuelves a hacer, y lo que CAMBIA entre ellos
// es justo el hueco de la plantilla. «Revisa la PR 123 de esme» + «Revisa la PR 456 de esme» → «Revisa la PR
// [lo que cambia: 123, 456] de esme». Lo común se calcula con la subsecuencia común más larga (LCS) de sus palabras;
// si apenas se parecen, no se inventa nada: va el ejemplo tal cual. La mente pone la mesa: no se guarda solo, el
// creador lo revisa en el formulario. Pura (la usan la ventana y las pruebas).
import type { NuevaPlantilla } from './plantillas'

type Repetida = { titulo: string; veces: number; ejemplo: string; encargos: string[]; desde: string; hasta: string }

const PARECIDO_MINIMO = 0.5   // la mitad de las palabras del ejemplo tienen que ser comunes a todos
const MAX_PALABRAS = 400      // un encargo enorme (un log pegado) no se compara: congelaría la ventana

const palabras = (s: string) => s.trim().split(/\s+/).filter(Boolean)

function lcs(a: string[], b: string[]): string[] {
  const t = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1])
  const out: string[] = []
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { out.push(a[i]); i++; j++ } else if (t[i + 1][j] >= t[i][j + 1]) i++; else j++
  }
  return out
}

/** Los huecos entre las palabras comunes: lo que este encargo dice antes, entre y después de ellas. */
function tramos(tokens: string[], comun: string[]): string[] {
  const out = Array.from({ length: comun.length + 1 }, () => [] as string[])
  let j = 0
  for (const w of tokens) if (j < comun.length && w === comun[j]) j++; else out[j].push(w)
  return out.map((x) => x.join(' '))
}

const pista = (v: string) => { const limpio = v.replace(/[[\]\n]/g, '').trim(); return limpio.length > 24 ? `${limpio.slice(0, 23)}…` : limpio }

export function plantillaDeRepeticion(r: Repetida): NuevaPlantilla {
  const base = { titulo: r.titulo, categoria: 'Lo que repites', icono: 'Repeat',
    descripcion: `Lo has encargado ${r.veces} ${r.veces === 1 ? 'vez' : 'veces'}, del ${r.desde} al ${r.hasta}.` }
  const textos = (r.encargos.length ? r.encargos : [r.ejemplo]).map(palabras)
  const ejemplo = palabras(r.ejemplo)
  if (textos.some((t) => t.length > MAX_PALABRAS) || ejemplo.length > MAX_PALABRAS) return { ...base, encargo: r.ejemplo.trim() }
  const comun = textos.reduce((acc, t) => lcs(acc, t), ejemplo)
  if (!ejemplo.length || comun.length / ejemplo.length < PARECIDO_MINIMO) return { ...base, encargo: r.ejemplo.trim() }
  const porEncargo = [ejemplo, ...textos].map((t) => tramos(t, comun))
  const piezas: string[] = []
  for (let k = 0; k <= comun.length; k++) {
    const valores = porEncargo.map((tr) => tr[k])
    if (valores.every((v) => v === valores[0])) { if (valores[0]) piezas.push(valores[0]) }
    else {
      const distintos = [...new Set(valores.filter(Boolean))]
      piezas.push(`[lo que cambia: ${distintos.slice(0, 3).map(pista).join(', ')}${distintos.length > 3 ? '…' : ''}]`)
    }
    if (k < comun.length) piezas.push(comun[k])
  }
  return { ...base, encargo: piezas.join(' ') }
}
