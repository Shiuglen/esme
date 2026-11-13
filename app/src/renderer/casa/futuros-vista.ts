// La vista de los futuros (etapa 4, 13-nov): el mismo encargo hecho por 2 o 3 IAs a la vez, puesto lado a lado para que
// elijas con qué te quedas. Lo que nadie enseña: en qué se diferencian de verdad (qué ficheros tocaron todas y cuáles
// solo una, cuál tardó o costó menos) y qué pasa exactamente al quedarte con una (se aplica a tu carpeta y las otras se
// descartan). El orden y la frase de arriba los da el Taller (futuros.ts, por el puente); sin él (el laboratorio), se
// ordena aquí con la misma escalera. Puro: aquí no se pinta nada.
import type { Escalon, Futuros } from '../../main/taller/futuros'
import { usd } from '../../main/taller/formato'
import type { TareaTaller } from '../lib/bridge'
import { proveedorDe } from '../../main/motores/proveedor-persona'
import { nombreDeCarpeta } from '../lib/carpeta-de-trabajo'
import { nombreDeModelo } from '../lib/modelos'
import { nombreIA } from '../lib/nombre-ia'
import { principioDe } from '../v1/asuntos'

export type FicheroFuturo = { ruta: string; mas: number; menos: number; solo: boolean }
export type Columna = {
  tarea: string; ia: { id: string; nombre: string }; modelo: string | null
  escalon: Escalon; arriba: boolean
  ms: number | null; coste: number | null
  mas: number; menos: number; ficheros: FicheroFuturo[]
  recibo: string | null; dijo: string | null
  /** Se puede quedar con ella: ya no trabaja. */
  puede: boolean
  /** Qué pasa si te quedas con ella, en una frase. */
  consecuencia: string
}
export type VistaFuturos = { arena: string; titulo: string; frase: string; decidido: boolean; columnas: Columna[]; diferencias: string[]; elegida: string | null }

const ORDEN: Escalon[] = ['comprobada', 'lista', 'trabajando', 'apartada', 'falla', 'no-termino']
const ACTIVAS = new Set(['preparando', 'trabajando', 'esperando'])

/** El escalón de un futuro sin el Taller: la misma escalera que futuros.ts (comprobada si pasó su prueba o la aplicaste). */
export function escalonDe(t: TareaTaller): Escalon {
  if (ACTIVAS.has(t.estado)) return 'trabajando'
  if (t.recibo?.estado === 'verificado' || t.aplicada) return 'comprobada'
  if (t.apartada) return 'apartada'
  if (t.recibo?.estado === 'falla') return 'falla'
  if (t.estado === 'error' || t.estado === 'parada') return 'no-termino'
  return 'lista'
}

/** El modelo como se lee: «Qwen3 Coder · OpenRouter» lleva detrás el proveedor, que ya nombra la columna. */
const modeloLegible = (m: string | null | undefined): string | null =>
  !m ? null : /\)\s*$/.test(m) || !m.includes('·') ? nombreDeModelo(m) || null : m.split('·')[0].trim() || null
const minutos = (ms: number) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`)
const lista = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`)
const ficheros = (n: number) => `${n} ${n === 1 ? 'fichero' : 'ficheros'}`

/** La frase de arriba sin el Taller: quién va arriba y por qué, y cómo van las demás. */
function fraseLocal(cols: readonly Columna[]): string {
  const arriba = cols.find((c) => c.arriba)
  const n = (e: Escalon) => cols.filter((c) => c.escalon === e).length
  const partes: string[] = []
  if (arriba?.escalon === 'comprobada') partes.push(n('comprobada') === 1 ? `Arriba, ${arriba.ia.nombre}: es la única que pasó la comprobación.` : `Arriba, ${arriba.ia.nombre}: de las ${n('comprobada')} que pasaron la comprobación, la más rápida.`)
  else if (arriba) partes.push(`Arriba, ${arriba.ia.nombre}: aquí no hay pruebas que correr, así que eliges tú.`)
  if (n('trabajando')) partes.push(n('trabajando') === 1 ? 'Una sigue trabajando.' : `${n('trabajando')} siguen trabajando.`)
  if (n('apartada')) partes.push(n('apartada') === 1 ? 'Esme paró la otra: ya tenías una que pasa.' : `Esme paró las otras ${n('apartada')}: ya tenías una que pasa.`)
  const mal = n('falla') + n('no-termino')
  if (mal) partes.push(mal === 1 ? 'Una no salió bien.' : `${mal} no salieron bien.`)
  return partes.join(' ') || 'Todavía no ha terminado ninguna.'
}

/** En qué se diferencian, en tres frases como mucho: lo que tocaron todas, lo que solo tocó una, y quién tardó o costó menos. */
export function diferenciasDe(cols: readonly Columna[]): string[] {
  const con = cols.filter((c) => c.ficheros.length > 0)
  const out: string[] = []
  if (con.length >= 2) {
    const comunes = con[0].ficheros.map((f) => f.ruta).filter((r) => con.every((c) => c.ficheros.some((f) => f.ruta === r)))
    out.push(comunes.length ? `${con.length === cols.length ? (cols.length === 2 ? 'Las dos' : `Las ${cols.length}`) : `${lista(con.map((c) => c.ia.nombre))}`} tocaron ${lista(comunes.slice(0, 2))}${comunes.length > 2 ? ` y ${comunes.length - 2} más` : ''}.`
      : 'No tocaron ningún fichero en común: son caminos distintos.')
    const solos = con.flatMap((c) => { const s = c.ficheros.filter((f) => f.solo).map((f) => f.ruta); return s.length ? [`${c.ia.nombre}, ${lista(s.slice(0, 2))}${s.length > 2 ? ` y ${s.length - 2} más` : ''}`] : [] })
    if (solos.length) out.push(`Solo una lo cambió: ${solos.join('; ')}.`)
  } else if (con.length === 1 && cols.length > 1) {
    out.push(`Solo ${con[0].ia.nombre} llegó a cambiar ficheros (${ficheros(con[0].ficheros.length)}).`)
  }
  const acabadas = cols.filter((c) => (c.escalon === 'comprobada' || c.escalon === 'lista') && c.ms !== null)
  if (acabadas.length >= 2) {
    const rapida = [...acabadas].sort((a, b) => a.ms! - b.ms!)[0]
    const costes = acabadas.filter((c) => c.coste !== null)
    const barata = costes.length >= 2 ? [...costes].sort((a, b) => a.coste! - b.coste!)[0] : null
    out.push(barata && barata.tarea !== rapida.tarea ? `La más rápida, ${rapida.ia.nombre} (${minutos(rapida.ms!)}); la más barata, ${barata.ia.nombre} (${usd(barata.coste!)}).`
      : `${rapida.ia.nombre} fue la más rápida (${minutos(rapida.ms!)})${barata ? ` y la más barata (${usd(barata.coste!)})` : ''}.`)
  }
  return out.slice(0, 3)
}

/** La vista de los futuros de una arena, o null si no queda ninguno. `estado`: lo que dice el Taller (orden, coste, frase). */
export function vistaDeFuturos(arena: string, tareas: readonly TareaTaller[], estado: Futuros | null, ahora: number): VistaFuturos | null {
  const suyas = tareas.filter((t) => t.arena === arena)
  if (!suyas.length) return null
  const delTaller = new Map(estado?.futuros.map((f, i) => [f.tarea, { ...f, i }]) ?? [])
  const rutas = new Map<string, number>()
  for (const t of suyas) for (const f of t.cambios?.lista ?? []) rutas.set(f.ruta, (rutas.get(f.ruta) ?? 0) + 1)
  const elegida = suyas.find((t) => t.aplicada)?.id ?? null
  const cols = suyas.map((t) => {
    const f = delTaller.get(t.id), p = proveedorDe(t.motor, t.modelo, t.motorNombre)
    const escalon = f?.escalon ?? escalonDe(t)
    return {
      orden: f?.i ?? ORDEN.indexOf(escalon) * 100,
      col: {
        tarea: t.id, ia: { id: p.id, nombre: nombreIA(t) }, modelo: modeloLegible(t.modelo), escalon, arriba: false,
        ms: f?.ms ?? t.trabajoMs ?? (t.fin ? t.fin - t.inicio : ACTIVAS.has(t.estado) ? ahora - t.inicio : null), coste: f?.coste ?? null,
        mas: t.cambios?.mas ?? 0, menos: t.cambios?.menos ?? 0,
        ficheros: (t.cambios?.lista ?? []).map((x) => ({ ruta: x.ruta, mas: x.mas, menos: x.menos, solo: suyas.length > 1 && rutas.get(x.ruta) === 1 })),
        recibo: t.recibo?.frase ?? null, dijo: principioDe(t.respuesta),
        puede: !ACTIVAS.has(t.estado),
        consecuencia: '',
      } as Columna,
    }
  })
  // sin el Taller: por escalón y, a igual escalón, la más rápida
  cols.sort((a, b) => a.orden - b.orden || (a.col.ms ?? Infinity) - (b.col.ms ?? Infinity))
  const columnas = cols.map((x) => x.col)
  const arriba = estado ? columnas.find((c) => c.tarea === estado.arriba) : columnas[0]?.escalon === 'comprobada' || columnas[0]?.escalon === 'lista' ? columnas[0] : undefined
  if (arriba) arriba.arriba = true
  const otras = columnas.length - 1
  for (const c of columnas) {
    const t = suyas.find((x) => x.id === c.tarea)!
    const lleva = t.carpeta && (t.cambios?.ficheros ?? 0) > 0 && !t.aplicada
    const resto = otras ? `${otras === 1 ? 'la otra se descarta' : `las otras ${otras} se descartan`}` : ''
    c.consecuencia = !c.puede ? 'Espera a que termine.'
      : lleva ? `Se aplica a ${nombreDeCarpeta(t.carpeta!)} (${ficheros(t.cambios!.ficheros)})${resto ? ` y ${resto}` : ''}; se puede deshacer.`
      : resto ? `Te quedas con la suya y ${resto}.` : 'Te quedas con la suya.'
  }
  return {
    arena, titulo: suyas[0].titulo.replace(/ · sigue .*$/, ''), frase: estado?.frase ?? fraseLocal(columnas),
    decidido: estado?.decidido ?? !columnas.some((c) => c.escalon === 'trabajando'), columnas, diferencias: diferenciasDe(columnas), elegida,
  }
}
