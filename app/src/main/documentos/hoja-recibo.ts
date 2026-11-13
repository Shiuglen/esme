// El recibo de una hoja: cada fórmula del fichero ESCRITO (no de la especificación) recalculada por Esme. Atrapa los
// errores (#DIV/0!, #REF!, #NAME?…), las referencias circulares, un valor guardado que no cuadra con su fórmula y un total
// que no da lo que la IA dijo que daba. Lo que no sabe recalcular lo dice. Puro.
import { esError, igualQue, mostrar, recalcular, type Valor } from './formulas'
import { cerrarRecibo, cuenta } from './recibo'
import type { Esperado, ReciboDocumento } from './tipos'
import type { XlsxLeido } from './xlsx'

export function comprobarHoja(leido: XlsxLeido, esperado: Esperado = {}): Omit<ReciboDocumento, 'libreoffice'> & { recalculado: Map<string, Valor> } {
  const r = recalcular(leido.libro)
  const fallos: string[] = [], sinComprobar: string[] = [], comprobado: string[] = []
  const recalculado = new Map<string, Valor>()
  const formulaDe = (clave: string) => { const [h, d] = partir(clave); return leido.libro.hojas[h]?.[d]?.formula ?? '' }
  const ciclos = new Set<string>()
  let bien = 0
  for (const [clave, res] of r) {
    if (res.tipo === 'sin-comprobar') { sinComprobar.push(`${clave} ${res.motivo}`); continue }
    if (res.tipo === 'circular') {
      const ciclo = res.ciclo.join(' → ')
      if (!ciclos.has(ciclo)) { ciclos.add(ciclo); fallos.push(`referencia circular: ${ciclo} → ${res.ciclo[0]}`) }
      continue
    }
    recalculado.set(clave, res.valor)
    if (esError(res.valor)) { fallos.push(`${clave} da ${res.valor.error} (=${formulaDe(clave)})`); continue }
    const guardado = leido.guardados.get(clave)
    if (guardado !== undefined && !igualQue(res.valor, guardado as never) && !(guardado === '' && res.valor === null)) {
      fallos.push(`${clave} guarda ${mostrar(guardado)}, pero su fórmula (=${formulaDe(clave)}) da ${mostrar(res.valor)}`)
      continue
    }
    bien++
  }
  for (const c of leido.compartidasRaras) sinComprobar.push(`${c} (fórmula compartida sin su celda madre)`)
  const total = [...r.values()].length
  if (total) comprobado.push(bien === total ? `${cuenta(total, 'fórmula recalculada', 'fórmulas recalculadas')} por Esme, sin errores` : `${bien} de ${total} fórmulas recalculadas sin errores`)

  // lo que la IA dijo que tenía que dar
  const primera = leido.orden[0]
  const esperadas = Object.entries(esperado.celdas ?? {})
  let coinciden = 0
  for (const [donde, quiere] of esperadas) {
    const [h0, d] = donde.includes('!') ? partir(donde) : [primera, donde]
    const h = leido.orden.find((x) => x.toLowerCase() === h0.replace(/^'|'$/g, '').toLowerCase())
    const clave = `${h ?? h0}!${d.toUpperCase().replace(/\$/g, '')}`
    if (!h) { fallos.push(`se esperaba ${mostrar(quiere)} en ${donde}, pero no hay hoja «${h0}»`); continue }
    const celda = leido.libro.hojas[h][d.toUpperCase().replace(/\$/g, '')]
    let v: Valor
    if (celda?.formula !== undefined) {
      const res = r.get(clave)
      if (res?.tipo !== 'valor') { sinComprobar.push(`${clave}: se esperaba ${mostrar(quiere)}, y su fórmula no se pudo recalcular`); continue }
      v = res.valor
    } else v = celda?.valor ?? null
    if (igualQue(v, quiere)) coinciden++
    else fallos.push(`${clave} da ${mostrar(v)} y se esperaba ${mostrar(quiere)}${celda?.formula ? ` (=${celda.formula})` : ''}`)
  }
  if (esperadas.length && coinciden) comprobado.push(coinciden === esperadas.length ? `${cuenta(coinciden, 'valor esperado coincide', 'valores esperados coinciden')}` : `${coinciden} de ${esperadas.length} valores esperados coinciden`)

  if (esperado.contiene?.length) {
    const todo = [...Object.values(leido.libro.hojas).flatMap((h) => Object.values(h).map((c) => c.valor)), ...recalculado.values()]
      .map((v) => v === null || v === undefined ? '' : esError(v) ? v.error : String(v)).join('\n').toLowerCase()
    const faltan = esperado.contiene.filter((t) => !todo.includes(t.toLowerCase()))
    for (const t of faltan) fallos.push(`no aparece «${t}»`)
    if (!faltan.length) comprobado.push(`${cuenta(esperado.contiene.length, 'texto pedido está', 'textos pedidos están')}`)
  }
  const n = leido.orden.length
  return { estado: 'sin-pruebas', frase: '', ...cerrarRecibo({ que: `Hoja de cálculo (${cuenta(n, 'hoja', 'hojas')})`, comprobado, fallos, sinComprobar }), recalculado }
}

const partir = (clave: string): [string, string] => { const i = clave.lastIndexOf('!'); return [clave.slice(0, i), clave.slice(i + 1)] }
