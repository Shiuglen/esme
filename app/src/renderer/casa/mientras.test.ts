// «Mientras no estabas»: lo que pasó sin ti, contado al volver.
import { describe, expect, it } from 'vitest'
import type { TareaTaller } from '../lib/bridge'
import { AUSENCIA_QUE_SE_CUENTA_MS, horaDicha, irse, leida, MAX_TRAMOS, mientrasNoEstabas, presenciaDe, volver, vueltaDe } from './mientras'

const t = (id: string, o: Partial<TareaTaller> = {}): TareaTaller => ({
  id, titulo: `Tarea ${id}`, texto: 'hola', motor: 'claude-code', motorNombre: 'Claude Code', carpeta: null, estado: 'lista',
  copia: null, inicio: 0, turnos: 1, actividadMs: 0, ...o,
} as TareaTaller)
const AHORA = new Date(2026, 10, 13, 16, 0).getTime()
const MIN = 60_000, H = 60 * MIN
const SALI = AHORA - 2 * H
const recibo = (estado: 'verificado' | 'falla') => ({ estado, frase: 'x' }) as TareaTaller['recibo']

describe('mientras no estabas', () => {
  it('un rato corto fuera no es irse, y sin saber cuándo saliste no hay nada que contar', () => {
    const acabo = [t('a', { fin: AHORA - MIN })]
    expect(mientrasNoEstabas(acabo, AHORA - AUSENCIA_QUE_SE_CUENTA_MS + 1, AHORA)).toBeNull()
    expect(mientrasNoEstabas(acabo, 0, AHORA)).toBeNull()
    expect(mientrasNoEstabas(acabo, AHORA - AUSENCIA_QUE_SE_CUENTA_MS, AHORA)).not.toBeNull()
  })

  it('cuenta lo que acabó desde que saliste, con su prueba y quién lo hizo: delante lo que falla y luego lo último', () => {
    const v = mientrasNoEstabas([
      t('antes', { fin: SALI - MIN }),
      t('ok', { fin: SALI + 10 * MIN, recibo: recibo('verificado') }),
      t('mal', { fin: SALI + 5 * MIN, recibo: recibo('falla') }),
      t('sin', { fin: SALI + 30 * MIN }),
    ], SALI, AHORA)!
    expect(v.fuera).toBe(2 * H)
    expect(v.acabaron.map((x) => [x.id, x.prueba])).toEqual([['mal', 'falla'], ['sin', null], ['ok', 'comprobado']])
    expect(v.acabaron[0]!.ia.nombre).toBe('Claude')
    expect(v.frase).toBe('Acabaron 3 tareas: una comprobada y una con su prueba fallando.')
  })

  it('lo que te necesita solo cuenta si empezó a necesitarte sin ti: un permiso, un fallo o un corte', () => {
    const v = mientrasNoEstabas([
      t('permiso', { estado: 'esperando', actividadMs: SALI + 5 * MIN }),
      t('ya-esperaba', { estado: 'esperando', actividadMs: SALI - 5 * MIN }),
      t('fallo', { estado: 'error', fin: SALI + 20 * MIN }),
      t('corte', { estado: 'parada', cortada: { cuando: SALI + 40 * MIN, por: 'apagado', caidas: 1 } as TareaTaller['cortada'] }),
      t('la-pare-yo', { estado: 'parada', fin: SALI + 40 * MIN }),
      t('trabaja', { estado: 'trabajando' }),
      t('prepara', { estado: 'preparando' }),
    ], SALI, AHORA)!
    expect(v.teNecesitan).toEqual([
      { id: 'permiso', titulo: 'Tarea permiso', motivo: 'permiso' },
      { id: 'fallo', titulo: 'Tarea fallo', motivo: 'fallo' },
      { id: 'corte', titulo: 'Tarea corte', motivo: 'corte' },
    ])
    expect(v.trabajando).toBe(2)
    expect(v.frase).toBe('3 te necesitan y 2 siguen trabajando.')
  })

  it('si no pasó nada nuevo no hay nada que contar, aunque algo siga trabajando', () => {
    expect(mientrasNoEstabas([t('trabaja', { estado: 'trabajando' }), t('antes', { fin: SALI - MIN })], SALI, AHORA)).toBeNull()
  })

  it('un cambio de manos es la misma tarea, y las piezas internas no son tuyas', () => {
    const v = mientrasNoEstabas([
      t('primera', { fin: SALI + MIN, relevoA: 'segunda' }),
      t('segunda', { fin: SALI + 9 * MIN, relevoDe: 'primera', recibo: recibo('verificado') }),
      t('pieza', { fin: SALI + 9 * MIN, arena: 'x' }),
    ], SALI, AHORA)!
    expect(v.acabaron.map((x) => x.id)).toEqual(['segunda'])
    expect(v.frase).toBe('Acabó una tarea, comprobada.')
  })

  it('la frase, en singular y en plural', () => {
    const f = (ts: TareaTaller[]) => mientrasNoEstabas(ts, SALI, AHORA)!.frase
    const fin = SALI + MIN
    expect(f([t('a', { fin })])).toBe('Acabó una tarea.')
    expect(f([t('a', { fin, recibo: recibo('falla') })])).toBe('Acabó una tarea, pero su prueba falla.')
    expect(f([t('a', { fin, recibo: recibo('verificado') }), t('b', { fin, recibo: recibo('verificado') })])).toBe('Acabaron 2 tareas: todas comprobadas.')
    expect(f([t('a', { fin }), t('b', { fin })])).toBe('Acabaron 2 tareas.')
    expect(f([t('a', { fin }), t('b', { estado: 'error', fin }), t('c', { estado: 'trabajando' })])).toBe('Acabó una tarea. Una te necesita y una sigue trabajando.')
  })
  it('lo que pasa cuando ya volviste no es de mientras no estabas', () => {
    const v = mientrasNoEstabas([
      t('a', { fin: AHORA - MIN }), t('despues', { fin: AHORA + MIN }),
      t('fallo-despues', { estado: 'error', fin: AHORA + MIN }), t('permiso-despues', { estado: 'esperando', actividadMs: AHORA + MIN }),
      t('corte-despues', { estado: 'parada', cortada: { cuando: AHORA + MIN, por: 'caida', caidas: 1 } as TareaTaller['cortada'] }),
    ], SALI, AHORA)!
    expect(v.acabaron.map((x) => x.id)).toEqual(['a'])
    expect(v.teNecesitan).toEqual([])
  })

  it('lo que se cortó y Esme retomó sola al arrancar se cuenta, si fue mientras no estabas', () => {
    const arranque = { cuando: SALI + 30 * MIN, retomadas: [{ id: 'r1' }, { id: 'r2' }, { id: 'ya-no-existe' }] }
    const ts = [t('a', { fin: SALI + 40 * MIN }), t('r1', { estado: 'trabajando' }), t('r2', { estado: 'trabajando' })]
    const v = mientrasNoEstabas(ts, SALI, AHORA, arranque)!
    expect(v.retomadas).toBe(2)
    expect(v.frase).toBe('Acabó una tarea. 2 siguen trabajando.')
    expect(v.nota).toBe('2 se cortaron a medias y siguieron solas donde iban.')
    // un arranque de antes de irte (o de después de volver) no es de este tramo
    expect(mientrasNoEstabas(ts, SALI, AHORA, { ...arranque, cuando: SALI - MIN })!.nota).toBeNull()
    expect(mientrasNoEstabas(ts, SALI, AHORA, { ...arranque, cuando: AHORA + MIN })!.retomadas).toBe(0)
  })

  it('que Esme retomara algo ya es noticia, aunque no acabara nada', () => {
    const arranque = { cuando: SALI + 30 * MIN, retomadas: [{ id: 'r1' }] }
    const v = mientrasNoEstabas([t('r1', { estado: 'trabajando' })], SALI, AHORA, arranque)!
    expect(v.frase).toBe('Una sigue trabajando.')
    expect(v.nota).toBe('Una se cortó a medias y siguió sola donde iba.')
    // si ya no trabaja nada, la nota es toda la frase y no se dice dos veces
    const w = mientrasNoEstabas([t('r1', { estado: 'parada' })], SALI, AHORA, arranque)!
    expect([w.frase, w.nota]).toEqual(['Una se cortó a medias y siguió sola donde iba.', null])
  })
})

describe('la hora de cada cosa', () => {
  it('hoy, solo la hora; ayer y antes, con su día', () => {
    expect(horaDicha(new Date(2026, 10, 13, 15, 5).getTime(), AHORA)).toBe('15:05')
    expect(horaDicha(new Date(2026, 10, 13, 0, 0).getTime(), AHORA)).toBe('0:00')
    expect(horaDicha(new Date(2026, 10, 12, 23, 59).getTime(), AHORA)).toBe('ayer, 23:59')
    expect(horaDicha(new Date(2026, 10, 11, 9, 5).getTime(), AHORA)).toBe('el 11, 9:05')
  })
})

describe('varios ratos fuera sin leer', () => {
  it('cuenta lo de cada rato, no lo que pasó mientras estabas entre uno y otro, y suma solo los ratos con algo', () => {
    const tramos = [{ desde: SALI, hasta: SALI + H }, { desde: SALI + 2 * H, hasta: SALI + 2 * H + 30 * MIN }, { desde: SALI + 3 * H, hasta: SALI + 5 * H }]
    const v = vueltaDe([
      t('primero', { fin: SALI + 20 * MIN }),
      t('lo-vi-pasar', { fin: SALI + H + 10 * MIN }),
      t('tercero', { fin: SALI + 4 * H, recibo: recibo('verificado') }),
    ], tramos)!
    expect(v.acabaron.map((x) => x.id)).toEqual(['tercero', 'primero'])
    expect(v.fuera).toBe(3 * H)   // el rato de en medio, sin nada, no suma
    expect(vueltaDe([t('lo-vi-pasar', { fin: SALI + H + 10 * MIN })], tramos)).toBeNull()
    expect(vueltaDe([t('primero', { fin: SALI + 20 * MIN })], [])).toBeNull()
  })
})

describe('cuándo estuviste', () => {
  it('la primera vez no hay de qué volver', () => {
    expect(volver(null, AHORA)).toEqual({ ultima: AHORA })
  })

  it('volver tras un rato largo apunta un rato que contar; tras uno corto, no', () => {
    expect(volver({ ultima: SALI }, AHORA)).toEqual({ ultima: AHORA, tramos: [{ desde: SALI, hasta: AHORA }] })
    expect(volver({ ultima: AHORA - AUSENCIA_QUE_SE_CUENTA_MS + 1 }, AHORA)).toEqual({ ultima: AHORA })
  })

  it('lo que no has leído no se pierde: el rato siguiente se suma y los cortos no lo tocan', () => {
    const sinLeer = { ultima: AHORA, tramos: [{ desde: SALI, hasta: AHORA }] }
    expect(volver(sinLeer, AHORA + 3 * H)).toEqual({ ultima: AHORA + 3 * H, tramos: [{ desde: SALI, hasta: AHORA }, { desde: AHORA, hasta: AHORA + 3 * H }] })
    expect(volver(sinLeer, AHORA + MIN)).toEqual({ ultima: AHORA + MIN, tramos: [{ desde: SALI, hasta: AHORA }] })
  })

  it('de los ratos sin leer se guardan los últimos', () => {
    let p = { ultima: 0 } as ReturnType<typeof volver>
    for (let i = 1; i <= MAX_TRAMOS + 3; i++) p = volver(p, i * H)
    expect(p.tramos).toHaveLength(MAX_TRAMOS)
    expect(p.tramos![0]).toEqual({ desde: 3 * H, hasta: 4 * H })
    expect(p.tramos!.at(-1)).toEqual({ desde: (MAX_TRAMOS + 2) * H, hasta: (MAX_TRAMOS + 3) * H })
  })

  it('irte apunta la hora sin tocar lo que queda por leer, y leerlo lo quita', () => {
    const sinLeer = { ultima: AHORA, tramos: [{ desde: SALI, hasta: AHORA }] }
    expect(irse(sinLeer, AHORA + MIN)).toEqual({ ultima: AHORA + MIN, tramos: [{ desde: SALI, hasta: AHORA }] })
    expect(irse(null, AHORA)).toEqual({ ultima: AHORA })
    expect(leida(sinLeer)).toEqual({ ultima: AHORA })
  })

  it('lo guardado se lee con cuidado: lo roto es como no tener nada', () => {
    expect(presenciaDe(null)).toBeNull()
    expect(presenciaDe('no es json')).toBeNull()
    expect(presenciaDe('null')).toBeNull()
    expect(presenciaDe('{"ultima":"ayer"}')).toBeNull()
    expect(presenciaDe('{"ultima":5}')).toEqual({ ultima: 5 })
    expect(presenciaDe('{"ultima":9,"tramos":[{"desde":2,"hasta":8}]}')).toEqual({ ultima: 9, tramos: [{ desde: 2, hasta: 8 }] })
    expect(presenciaDe('{"ultima":9,"tramos":[{"desde":"x","hasta":8},null,{"desde":8,"hasta":2},{"desde":3,"hasta":4}]}')).toEqual({ ultima: 9, tramos: [{ desde: 3, hasta: 4 }] })
    expect(presenciaDe('{"ultima":9,"tramos":"muchos"}')).toEqual({ ultima: 9 })
  })
})
