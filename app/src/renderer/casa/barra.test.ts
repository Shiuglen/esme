import { describe, expect, it } from 'vitest'
import type { TareaTaller } from '../lib/bridge'
import { cuentaDeLaBarra, estadoFila, gruposDeLaBarra, pruebaFila } from './barra'

const t = (id: string, o: Partial<TareaTaller> = {}): TareaTaller => ({
  id, titulo: `Tarea ${id}`, texto: 'hola', motor: 'claude-code', motorNombre: 'Claude Code', carpeta: null, estado: 'lista',
  copia: null, inicio: 0, turnos: 1, ...o,
} as TareaTaller)

// 13-nov-2026 a las 16:00, hora local
const AHORA = new Date(2026, 10, 13, 16, 0).getTime()
const H = 3_600_000
const ids = (g: ReturnType<typeof gruposDeLaBarra>) => g.map((x) => [x.id, x.filas.map((f) => f.id)])

describe('la barra de la casa: lo que pide de ti antes que la fecha', () => {
  it('te necesita, trabajando, para revisar y luego los días, en ese orden', () => {
    const g = gruposDeLaBarra([
      t('vieja', { inicio: AHORA - 10 * 24 * H }),
      t('ayer', { inicio: AHORA - 20 * H }),
      t('hoy', { inicio: AHORA - H }),
      t('revisar', { inicio: AHORA - 2 * H, cambios: { ficheros: 2 } as TareaTaller['cambios'], copia: { destino: '/x' } as TareaTaller['copia'] }),
      t('trabaja', { estado: 'trabajando', inicio: AHORA - 3 * H }),
      t('permiso', { estado: 'esperando', inicio: AHORA - 4 * H }),
    ], AHORA)
    expect(ids(g)).toEqual([['te-necesita', ['permiso']], ['trabajando', ['trabaja']], ['para-revisar', ['revisar']], ['hoy', ['hoy']], ['ayer', ['ayer']], ['antes', ['vieja']]])
  })
  it('lo que te necesita va de lo que más lleva esperando a lo último', () => {
    const g = gruposDeLaBarra([t('nuevo', { estado: 'error', inicio: AHORA - H }), t('viejo', { estado: 'esperando', inicio: AHORA - 5 * H })], AHORA)
    expect(ids(g)).toEqual([['te-necesita', ['viejo', 'nuevo']]])
  })
  it('un relevo se ve una vez, en la tarea que siguió; las piezas de una arena no salen', () => {
    const g = gruposDeLaBarra([t('a', { relevoA: 'b', inicio: AHORA - H }), t('b', { relevoDe: 'a', inicio: AHORA - H / 2 }), t('c', { arena: 'x' })], AHORA)
    expect(ids(g)).toEqual([['hoy', ['b']]])
  })
  it('cada fila dice con qué IA trabaja: el proveedor, nunca el programa', () => {
    const [g] = gruposDeLaBarra([t('a', { inicio: AHORA - H })], AHORA)
    expect(g.filas[0].ia).toEqual({ id: 'claude', nombre: 'Claude' })
  })
  it('se corta en las más recientes', () => {
    const g = gruposDeLaBarra(Array.from({ length: 5 }, (_, i) => t(`t${i}`, { inicio: AHORA - i * H })), AHORA, 3)
    expect(g.flatMap((x) => x.filas.map((f) => f.id))).toEqual(['t0', 't1', 't2'])
  })
  it('por días: hoy, ayer, esta semana y antes; dentro, lo último primero (lo que acabó después va antes)', () => {
    const g = gruposDeLaBarra([
      t('vieja', { inicio: AHORA - 30 * 24 * H }),
      t('ayer', { inicio: AHORA - 20 * H }),
      t('hoy1', { inicio: AHORA - 5 * H }),
      t('hoy2', { inicio: AHORA - 6 * H, fin: AHORA - H }),
      t('semana', { inicio: AHORA - 4 * 24 * H }),
    ], AHORA)
    expect(ids(g)).toEqual([['hoy', ['hoy2', 'hoy1']], ['ayer', ['ayer']], ['semana', ['semana']], ['antes', ['vieja']]])
  })
  it('ayer es el día de calendario anterior, no «hace menos de 24 h»', () => {
    const madrugada = new Date(2026, 10, 13, 1, 0).getTime()
    expect(gruposDeLaBarra([t('anoche', { inicio: madrugada - 2 * H })], madrugada)[0].id).toBe('ayer')
  })
  it('un fallo que otro proveedor ya siguió no te necesita: la fila es la del que siguió', () => {
    const g = gruposDeLaBarra([t('a', { estado: 'error', relevoA: 'b', inicio: AHORA - 2 }), t('b', { relevoDe: 'a', inicio: AHORA - 1 })], AHORA)
    expect(ids(g)).toEqual([['hoy', ['b']]])
  })
  it('lo aplicado y lo parado ya no piden nada', () => {
    const g = gruposDeLaBarra([
      t('aplicada', { cambios: { ficheros: 2 } as TareaTaller['cambios'], copia: { destino: '/x' } as TareaTaller['copia'], aplicada: { cuando: AHORA - 4, modo: 'carpeta', ficheros: 2 } as TareaTaller['aplicada'], inicio: AHORA - 5 }),
      t('quieta', { estado: 'parada', inicio: AHORA - 8 }),
    ], AHORA)
    expect(ids(g)).toEqual([['hoy', ['aplicada', 'quieta']]])
  })
  it('lo que se cortó a medias te necesita; lo parado por ti, no', () => {
    const cortada = { cuando: AHORA - 9, por: 'caida', caidas: 1 } as TareaTaller['cortada']
    expect(estadoFila(t('c', { estado: 'parada', cortada }))).toBe('te-necesita')
    expect(estadoFila(t('p', { estado: 'parada' }))).toBeNull()
    const g = gruposDeLaBarra([t('quieta', { estado: 'parada', inicio: AHORA - 8 }), t('cortada', { estado: 'parada', inicio: AHORA - 9, cortada })], AHORA)
    expect(ids(g)).toEqual([['te-necesita', ['cortada']], ['hoy', ['quieta']]])
  })
  it('sin tareas, sin grupos (ni títulos vacíos)', () => {
    expect(gruposDeLaBarra([], AHORA)).toEqual([])
  })
})

describe('el estado y la prueba de una fila', () => {
  it('un permiso o un fallo te necesitan; preparar es trabajar; un resultado sin aplicar espera tu revisión', () => {
    expect(estadoFila(t('a', { estado: 'esperando' }))).toBe('te-necesita')
    expect(estadoFila(t('a', { estado: 'error' }))).toBe('te-necesita')
    expect(estadoFila(t('a', { estado: 'preparando' }))).toBe('trabajando')
    expect(estadoFila(t('a', { cambios: { ficheros: 1 } as TareaTaller['cambios'], copia: { repo: '/r' } as TareaTaller['copia'] }))).toBe('para-revisar')
    expect(estadoFila(t('a'))).toBe(null)
  })
  it('lo escrito sin carpeta ya está en la suya: no espera revisión', () => {
    expect(estadoFila(t('a', { cambios: { ficheros: 1 } as TareaTaller['cambios'], copia: null }))).toBe(null)
  })
  it('la prueba sale del recibo: comprobado o falla; lo demás no se marca', () => {
    expect(pruebaFila({ recibo: { estado: 'verificado', frase: '' } })).toBe('comprobado')
    expect(pruebaFila({ recibo: { estado: 'falla', frase: '' } })).toBe('falla')
    expect(pruebaFila({ recibo: { estado: 'sin-pruebas', frase: '' } })).toBe(null)
    expect(pruebaFila({})).toBe(null)
  })
  it('la cuenta de arriba', () => {
    const g = gruposDeLaBarra([t('a', { estado: 'esperando' }), t('b', { estado: 'trabajando' }), t('c', { estado: 'trabajando' })], AHORA)
    expect(cuentaDeLaBarra(g)).toEqual({ teNecesita: 1, trabajando: 2, paraRevisar: 0 })
  })
})
