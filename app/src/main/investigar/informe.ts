// El informe y su comprobación final. El cuerpo lo redacta la IA con las afirmaciones ya comprobadas, pero no se le
// cree: al acabar se mira, sin ningún modelo, que cada [n] apunte a una afirmación comprobada y que cada frase lleve la
// suya. Las [n] que no existen se quitan (y se cuentan); la frase que se queda sin cita se marca «sin fuente». La lista
// de fuentes y citas del final no la escribe la IA: sale de lo comprobado.
//
// Puro y sin Node: el recomprobar vuelve a pasar el informe guardado por aquí.
import type { AfirmacionComprobada, Cifras, Contradiccion, FuenteLeida } from './tipos'

export const TITULO_METODO = '## Cómo se comprobó'
export const TITULO_FUENTES = '## Fuentes y citas'
export const TITULO_CONTRADICCIONES = '## Donde las fuentes no coinciden'
export const MARCA_SIN_FUENTE = '_(sin fuente)_'

export type RevisionInforme = {
  /** el informe con las [n] rotas quitadas y las frases sin cita marcadas */
  marcado: string
  /** cuántas [n] válidas lleva el cuerpo, y cuáles son */
  citas: number
  usadas: number[]
  /** las [n] que no apuntan a ninguna afirmación comprobada */
  rotas: number[]
  frases: number
  sinFuente: number
}

const CITA = /\[(\d{1,3}(?:\s*[,;]\s*\d{1,3})*)\](?!\()/g
// el final de una frase: su puntuación, lo que la cierra, las citas que la siguen y, si ya estaba marcada, la marca
const FIN_FRASE = /[.!?…]+["'»”’)]*(?:\s*\[\d{1,3}(?:\s*[,;]\s*\d{1,3})*\](?!\())*(?:\s*_\(sin fuente\)_)?(?=\s+|$)/g
// lo que acaba en punto sin acabar la frase: «EE. UU.», «Sr.», «p. ej.», «etc.» seguido de más
const ABREVIATURA = /(?:^|[\s(])(?:EE|UU|Sr|Sra|Dr|Dra|Ud|Uds|p|ej|pág|págs|núm|vol|ed|cap|aprox|vs|cf|art|fig|e\.g|i\.e)$/i
const EMPIEZA_FRASE = /^[\p{Lu}\d¿¡"«“(*_[]/u
const PREFIJO = /^(\s*(?:>\s*)*(?:[-*+]\s+|\d{1,3}[.)]\s+)?)/
const palabras = (s: string) => (s.replace(CITA, ' ').match(/[\p{L}\p{N}]+/gu) ?? []).length
const tieneLetras = (s: string) => /\p{L}/u.test(s.replace(CITA, ' '))
const esTitulo = (l: string) => /^\s*#{1,6}\s/.test(l) || /^\s*(\*\*|__)[^*_]+(\*\*|__):?\s*$/.test(l)
const esRaya = (l: string) => /^\s*([-*_])(\s*\1){2,}\s*$/.test(l) || /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l)
const quitarMarca = (s: string) => s.replace(/\s*_\(sin fuente\)_/g, '')

/** Las frases de una línea. Una abreviatura («p. ej.», «EE. UU.») no parte: la siguiente tiene que empezar como frase,
 *  y un trozo de menos de tres palabras se junta con la que sigue. */
export function frasesDe(linea: string): string[] {
  const cortes: number[] = []
  for (const m of linea.matchAll(FIN_FRASE)) {
    const fin = m.index + m[0].length
    const resto = linea.slice(fin).trimStart()
    if (m[0] === '.' && ABREVIATURA.test(linea.slice(0, m.index))) continue
    if (!resto || EMPIEZA_FRASE.test(resto)) cortes.push(fin)
  }
  const crudas: string[] = []
  let desde = 0
  for (const c of cortes) { crudas.push(linea.slice(desde, c).trim()); desde = c }
  if (linea.slice(desde).trim()) crudas.push(linea.slice(desde).trim())
  const out: string[] = []
  let pendiente = ''
  for (const f of crudas.filter(Boolean)) {
    const junta = pendiente ? `${pendiente} ${f}` : f
    if (palabras(quitarMarca(junta)) < 3) { pendiente = junta; continue }
    out.push(junta); pendiente = ''
  }
  if (pendiente) { if (out.length) out[out.length - 1] += ` ${pendiente}`; else out.push(pendiente) }
  return out
}

/**
 * La comprobación mecánica del informe: cada [n] tiene que apuntar a una afirmación comprobada y cada frase tiene que
 * llevar al menos una. No mira títulos ni lo que va de «Cómo se comprobó» en adelante (eso lo escribe Esme, no la IA).
 */
export function comprobarInforme(md: string, validas: Iterable<number>): RevisionInforme {
  const ok = new Set(validas)
  const usadas = new Set<number>(), rotas = new Set<number>()
  let citas = 0, frases = 0, sinFuente = 0, enCodigo = false, pie = false
  const lineas = md.split('\n').map((linea) => {
    if (pie) return linea
    const limpia = linea.trim()
    if (limpia.startsWith(TITULO_METODO) || limpia.startsWith(TITULO_FUENTES)) { pie = true; return linea }
    if (/^\s*(```|~~~)/.test(linea)) { enCodigo = !enCodigo; return linea }
    if (enCodigo || !limpia || esTitulo(linea) || esRaya(linea)) return linea
    const prefijo = PREFIJO.exec(linea)?.[1] ?? ''
    const cuerpo = frasesDe(quitarMarca(linea.slice(prefijo.length))).map((frase) => {
      let buenas = 0
      const sinRotas = frase.replace(CITA, (_todo, lista: string) => {
        const quedan = lista.split(/[,;]/).map((x) => Number(x.trim())).filter((n) => {
          if (ok.has(n)) { usadas.add(n); return true }
          rotas.add(n); return false
        })
        buenas += quedan.length
        return quedan.length ? `[${quedan.join(', ')}]` : ''
      }).replace(/\s+([.,;:!?])/g, '$1').replace(/[ \t]{2,}/g, ' ').trim()
      if (!tieneLetras(sinRotas)) return sinRotas
      frases++; citas += buenas
      if (buenas) return sinRotas
      sinFuente++
      return `${sinRotas} ${MARCA_SIN_FUENTE}`
    }).filter(Boolean)
    return prefijo + cuerpo.join(' ')
  })
  return { marcado: lineas.join('\n'), citas, usadas: [...usadas].sort((a, b) => a - b), rotas: [...rotas].sort((a, b) => a - b), frases, sinFuente }
}

const unaLinea = (s: string) => s.replace(/\s+/g, ' ').trim()
const sinPuntoFinal = (s: string) => unaLinea(s).replace(/[.;:,\s]+$/, '')
// dentro de una frase nuestra no puede haber otro final de frase: la comprobación la partiría y la marcaría
const enUnaFrase = (s: string) => sinPuntoFinal(s).replace(/([.!?…])\s+/g, '; ').replace(/\[(\d)/g, '($1').replace(/(\d)\]/g, '$1)')

/** El cuerpo sin IA: cada afirmación comprobada, tal cual, con su número, bajo su pregunta. */
export function cuerpoMecanico(comprobadas: readonly AfirmacionComprobada[]): string {
  const grupos = new Map<string, AfirmacionComprobada[]>()
  for (const a of comprobadas) grupos.set(a.subpregunta, [...(grupos.get(a.subpregunta) ?? []), a])
  return [...grupos].map(([sub, as]) => `## ${unaLinea(sub) || 'Lo encontrado'}\n\n${as.map((a) => `- ${enUnaFrase(a.afirmacion)} [${a.n}].`).join('\n')}`).join('\n\n')
}

/** Las contradicciones entre fuentes, en frases que llevan sus dos citas. */
export function seccionContradicciones(cs: readonly Contradiccion[]): string {
  if (!cs.length) return ''
  return `${TITULO_CONTRADICCIONES}\n\n${cs.map((c) => `- Las fuentes de [${c.a}] y [${c.b}] no dicen lo mismo: ${enUnaFrase(c.porque)}.`).join('\n')}`
}

const MODO: Record<AfirmacionComprobada['modo'], string> = { literal: '', 'sin-mayusculas': ' (sin mirar mayúsculas)', 'sin-notas': ' (sin las llamadas a nota de la página)' }

/** La lista del final: cada [n] con su cita literal y su fuente. No la escribe la IA. */
export function seccionFuentes(comprobadas: readonly AfirmacionComprobada[], fuentes: readonly FuenteLeida[]): string {
  const por = new Map(fuentes.map((f) => [f.url, f]))
  const fecha = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  const filas = comprobadas.map((a) => {
    const f = por.get(a.url)
    const titulo = unaLinea(f?.titulo || f?.dominio || a.url).replace(/[[\]]/g, '')
    return `- [${a.n}] «${unaLinea(a.cita)}»${MODO[a.modo]}: [${titulo}](${a.url})${f ? `, leída el ${fecha(f.leida)}` : ''}.`
  })
  return `${TITULO_FUENTES}\n\n${filas.length ? filas.join('\n') : 'Ninguna afirmación pasó la comprobación: no hay citas que enseñar.'}`
}

const veces = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/** «Cómo se comprobó»: las cifras, en frases. Lo que cayó se dice aquí, no se esconde. */
export function seccionMetodo(c: Cifras): string {
  const m = c.motivos
  const noEstaban = (m['no-aparece'] ?? 0) + (m.corta ?? 0) + (m.vacia ?? 0) + (m['demasiados-trozos'] ?? 0)
  const lineas = [
    `- Se leyeron ${veces(c.fuentes, 'fuente', 'fuentes')} de ${veces(c.dominios, 'sitio distinto', 'sitios distintos')}${c.primarias ? ` (${veces(c.primarias, 'primaria', 'primarias')})` : ''}${c.fuentesFallidas ? `; ${veces(c.fuentesFallidas, 'no se dejó', 'no se dejaron')} leer` : ''}.`,
    `- La IA dio ${veces(c.afirmaciones, 'afirmación', 'afirmaciones')} con su cita. Esme buscó cada cita, letra a letra, en el texto descargado de su fuente: ${veces(c.comprobadas, 'entra', 'entran')} en el informe y ${veces(c.descartadas, 'se quedó', 'se quedaron')} fuera.`,
    ...(noEstaban ? [`- ${veces(noEstaban, 'cita no estaba', 'citas no estaban')} en la página que decía citar (o era demasiado corta para probar nada).`] : []),
    ...(m['fuente-no-leida'] ? [`- ${veces(m['fuente-no-leida'], 'afirmación citaba', 'afirmaciones citaban')} una dirección que no se leyó.`] : []),
    ...(c.contraste.hecho
      ? [`- Otra IA, de otro proveedor (${c.contraste.con ?? 'sin nombre'}), leyó cada afirmación junto a su cita: ${c.contraste.apoya} se siguen de ella, ${c.contraste.noBasta} no bastan y ${c.contraste.contradice} la contradicen. Solo entran las primeras${c.contraste.sinRespuesta ? ` (de ${c.contraste.sinRespuesta} no dijo nada: entran solo con su cita literal)` : ''}.`]
      : c.contraste.motivo ? [`- Sin contraste con otra IA: ${c.contraste.motivo}.`] : []),
    ...(c.sinMayusculas + c.sinNotas ? [`- ${veces(c.sinMayusculas + c.sinNotas, 'cita casó', 'citas casaron')} sin mirar mayúsculas o sin las llamadas a nota de la página; el resto, tal cual.`] : []),
    ...(c.citasQuitadas ? [`- El borrador traía ${veces(c.citasQuitadas, 'número de cita que no existía', 'números de cita que no existían')}: se ${c.citasQuitadas === 1 ? 'quitó' : 'quitaron'}.`] : []),
    ...(c.frasesSinFuente ? [`- ${veces(c.frasesSinFuente, 'frase va marcada', 'frases van marcadas')} «sin fuente»: no ${c.frasesSinFuente === 1 ? 'lleva' : 'llevan'} ninguna cita comprobada.`] : []),
    ...(c.redaccion === 'mecanica' ? ['- El texto de arriba no lo redactó la IA: son las afirmaciones comprobadas, tal cual.'] : []),
    '- Lo que prueba esto: que cada cita está en su fuente. No prueba que la fuente tenga razón.',
  ]
  return `${TITULO_METODO}\n\n${lineas.join('\n')}`
}

/** El informe entero: la pregunta, el cuerpo (ya revisado), las contradicciones, cómo se comprobó y las fuentes. */
export function armarInforme(o: { pregunta: string; cuerpo: string; contradicciones: readonly Contradiccion[]; comprobadas: readonly AfirmacionComprobada[]; fuentes: readonly FuenteLeida[]; cifras: Cifras }): string {
  const cuerpo = o.cuerpo.replace(/^\s*#\s[^\n]*\n+/, '').trim()   // el título lo pone Esme: la pregunta, tal cual
  return [`# ${unaLinea(o.pregunta)}`, cuerpo || 'No hay nada comprobado que contar.', seccionContradicciones(o.contradicciones), seccionMetodo(o.cifras), seccionFuentes(o.comprobadas, o.fuentes)]
    .filter(Boolean).join('\n\n') + '\n'
}
