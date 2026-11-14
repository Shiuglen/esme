// El rastro comprobable: cada acción deja su línea, la URL y la huella (sha256) de la captura de antes y de después,
// encadenadas (cada paso lleva la huella del anterior): quitar o retocar un paso rompe la cadena y se nota.
// `comprobarObjetivo` mira mecánicamente si la página cumple lo pedido (contiene un texto, está en una dirección, tiene
// un elemento) y el recibo cuenta lo que pasó: N acciones, M comprobadas y los objetivos que pasaron. Sin objetivos
// comprobados no hay «verificado»: es «sin-pruebas», diga lo que diga la IA.
import { createHash } from 'node:crypto'
import { rolEnEspanol } from './foto'
import type { ElementoFoto, ObjetivoPagina, OpAccion, PasoRastro, ReciboNavegador, ResultadoObjetivo } from './tipos'

export const sha256 = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex')
const CERO = '0'.repeat(64)
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()

/** La huella de un paso: todo lo que dice, más la huella del anterior. */
export function huellaDe(p: Omit<PasoRastro, 'huella'>): string {
  return sha256(JSON.stringify([p.n, p.ts, p.op, p.ref ?? null, p.linea, p.url, p.antes, p.despues, p.ok, p.comprobada, p.nota ?? null, p.previa]))
}

/** ¿Está entera la cadena? Si no, dice el primer paso que no casa. */
export function verificarCadena(pasos: readonly PasoRastro[]): { ok: boolean; roto?: number } {
  let previa = CERO
  for (const [i, p] of pasos.entries()) {
    if (p.n !== i + 1 || p.previa !== previa) return { ok: false, roto: p.n }
    const { huella, ...resto } = p
    if (huellaDe(resto) !== huella) return { ok: false, roto: p.n }
    previa = huella
  }
  return { ok: true }
}

/** Comprueba un objetivo contra la página de ahora. Todos los criterios que se den tienen que cumplirse. */
export function comprobarObjetivo(o: ObjetivoPagina, pagina: { url: string; elementos: readonly ElementoFoto[]; texto: string }): { pasa: boolean; detalle: string } {
  const partes: { pasa: boolean; dice: string }[] = []
  if (o.contiene !== undefined && o.contiene.trim()) {
    const pasa = norm(pagina.texto).includes(norm(o.contiene))
    partes.push({ pasa, dice: `contiene «${o.contiene}»: ${pasa ? 'sí' : 'no'}` })
  }
  if (o.url !== undefined && o.url.trim()) {
    const pasa = pagina.url.includes(o.url.trim())
    partes.push({ pasa, dice: `dirección con «${o.url}»: ${pasa ? 'sí' : `no (está en ${pagina.url})`}` })
  }
  if (o.elemento && (o.elemento.nombre ?? '').trim()) {
    const q = o.elemento
    const rol = q.rol ? norm(q.rol) : ''
    const e = pagina.elementos.find((x) => (!rol || norm(x.rol) === rol || norm(rolEnEspanol(x.rol)) === rol)
      && norm(x.nombre).includes(norm(q.nombre)) && (!q.estado || x.estados.some((s) => norm(s) === norm(q.estado!))))
    partes.push({ pasa: !!e, dice: `elemento ${q.rol ? `${q.rol} ` : ''}«${q.nombre}»${q.estado ? ` (${q.estado})` : ''}: ${e ? `sí (${e.ref})` : 'no'}` })
  }
  if (!partes.length) return { pasa: false, detalle: 'objetivo vacío: di qué tiene que contener, en qué dirección o qué elemento' }
  return { pasa: partes.every((p) => p.pasa), detalle: partes.map((p) => p.dice).join('; ') }
}

const claveObjetivo = (o: ObjetivoPagina) => JSON.stringify([o.contiene ?? '', o.url ?? '', o.elemento?.rol ?? '', o.elemento?.nombre ?? '', o.elemento?.estado ?? ''])

export class Rastro {
  readonly pasos: PasoRastro[] = []
  readonly objetivos: ResultadoObjetivo[] = []
  readonly llamadas = { decisor: 0, grande: 0, navegador: 0 }
  constructor(private readonly reloj: () => number = Date.now) {}

  /** Apunta un paso y lo encadena. */
  anotar(p: { op: OpAccion | 'abrir' | 'comprobar'; ref?: string; linea: string; url: string; antes: string | null; despues: string | null; ok: boolean; comprobada: boolean; nota?: string }): PasoRastro {
    const previa = this.pasos.at(-1)?.huella ?? CERO
    const sinHuella: Omit<PasoRastro, 'huella'> = { n: this.pasos.length + 1, ts: this.reloj(), op: p.op, ...(p.ref ? { ref: p.ref } : {}), linea: p.linea,
      url: p.url, antes: p.antes, despues: p.despues, ok: p.ok, comprobada: p.comprobada, ...(p.nota ? { nota: p.nota } : {}), previa }
    const paso = { ...sinHuella, huella: huellaDe(sinHuella) }
    this.pasos.push(paso)
    return paso
  }

  /** Apunta una comprobación de objetivo (también como paso del rastro). */
  comprobado(objetivo: ObjetivoPagina, r: { pasa: boolean; detalle: string }, url: string, huella: string | null): ResultadoObjetivo {
    const paso = this.anotar({ op: 'comprobar', linea: `comprobar: ${r.detalle}`, url, antes: huella, despues: huella, ok: r.pasa, comprobada: true })
    const res = { objetivo, pasa: r.pasa, detalle: r.detalle, paso: paso.n }
    this.objetivos.push(res)
    return res
  }

  /** El recibo: cuenta lo que pasó, y cada objetivo vale por su ÚLTIMA comprobación. */
  recibo(): ReciboNavegador {
    const acciones = this.pasos.filter((p) => p.op !== 'comprobar')
    const comprobadas = acciones.filter((p) => p.ok && p.comprobada).length
    const ultimo = new Map<string, ResultadoObjetivo>()
    for (const r of this.objetivos) { ultimo.delete(claveObjetivo(r.objetivo)); ultimo.set(claveObjetivo(r.objetivo), r) }
    const lista = [...ultimo.values()]
    const pasaron = lista.filter((r) => r.pasa).length
    const cadena = verificarCadena(this.pasos)
    const estado: ReciboNavegador['estado'] = !cadena.ok ? 'falla' : !lista.length ? 'sin-pruebas' : pasaron === lista.length ? 'verificado' : 'falla'
    const frase = !cadena.ok
      ? `El rastro está roto en el paso ${cadena.roto}: no se puede dar por bueno.`
      : `${acciones.length} ${acciones.length === 1 ? 'acción' : 'acciones'} en el navegador, ${comprobadas} comprobadas; `
        + (lista.length ? `objetivos: ${pasaron} de ${lista.length} pasaron.` : 'ningún objetivo comprobado (sin pruebas).')
    return { estado, frase, acciones: acciones.length, comprobadas, objetivos: { pasaron, total: lista.length, lista },
      llamadas: { ...this.llamadas }, cadena: { ok: cadena.ok, huella: this.pasos.at(-1)?.huella ?? CERO } }
  }
}
