import { describe, expect, it } from 'vitest'
import { desvincular, esDeLaPersona, guardable, huellaChat, huellaPersona, ignorar, MAX_CHATS, MAX_FALLOS, nuevoCodigo, VIDA_CODIGO, vincular, vinculado, vinculosDe, VINCULOS_VACIOS, type Vinculos } from './vincular'

const T0 = 1_000_000
const conCodigo = (azar = 4321): { v: Vinculos; codigo: string } => {
  const r = nuevoCodigo(VINCULOS_VACIOS, T0, () => azar)
  return { v: r.vinculos, codigo: r.codigo }
}
const pedir = (v: Vinculos, codigo: string, o: { chat?: string; autor?: string; ahora?: number } = {}) =>
  vincular(v, { canal: 'telegram', chat: o.chat ?? '77', autor: o.autor ?? o.chat ?? '77', nombre: 'Ana', codigo, ahora: o.ahora ?? T0 + 1000 })

describe('el código de un solo uso', () => {
  it('seis cifras (con ceros delante) y diez minutos', () => {
    const r = nuevoCodigo(VINCULOS_VACIOS, T0, () => 42)
    expect(r.codigo).toBe('000042')
    expect(r.caduca).toBe(T0 + VIDA_CODIGO)
    expect(VIDA_CODIGO).toBe(600_000)
  })

  it('con el bueno, el chat queda vinculado con su nombre y su huella, y el código ya no vale para nadie', () => {
    const { v, codigo } = conCodigo()
    const r = pedir(v, codigo)
    expect(r).toMatchObject({ ok: true, yaEstaba: false, vinculo: { chat: '77', nombre: 'Ana', huella: huellaChat('telegram', '77'), persona: huellaPersona('telegram', '77'), desde: T0 + 1000 } })
    if (!r.ok) throw new Error()
    expect(vinculado(r.vinculos, '77')).not.toBeNull()
    expect(r.vinculos.codigo).toBeNull()
    // mutante: el mismo código desde otro chat no vincula
    expect(pedir(r.vinculos, codigo, { chat: '88' })).toMatchObject({ ok: false, motivo: 'sin-codigo' })
  })

  it('con uno malo, no; y a los cinco fallos el código muere aunque luego llegue el bueno', () => {
    const { v, codigo } = conCodigo(123456)
    let x = v
    for (let i = 1; i < MAX_FALLOS; i++) {
      const r = pedir(x, '000000', { chat: '666' })
      expect(r).toMatchObject({ ok: false, motivo: 'malo', frase: 'Código incorrecto.' })
      x = r.vinculos
    }
    const ultimo = pedir(x, 'hola', { chat: '666' })
    expect(ultimo).toMatchObject({ ok: false, motivo: 'malo' })
    expect(ultimo.ok === false && ultimo.frase).toMatch(/Demasiados intentos/)
    expect(pedir(ultimo.vinculos, codigo)).toMatchObject({ ok: false, motivo: 'sin-codigo' })
  })

  it('caducado no vale, ni un milisegundo después', () => {
    const { v, codigo } = conCodigo()
    expect(pedir(v, codigo, { ahora: T0 + VIDA_CODIGO }).ok).toBe(true)
    const r = pedir(v, codigo, { ahora: T0 + VIDA_CODIGO + 1 })
    expect(r).toMatchObject({ ok: false, motivo: 'caducado' })
    expect(r.vinculos.codigo).toBeNull()
  })

  it('sin código pedido, nadie se vincula', () => {
    expect(pedir(VINCULOS_VACIOS, '000000')).toMatchObject({ ok: false, motivo: 'sin-codigo' })
  })

  it('pedir otro código anula el anterior', () => {
    const a = conCodigo(111111)
    const b = nuevoCodigo(a.v, T0, () => 222222)
    expect(pedir(b.vinculos, a.codigo)).toMatchObject({ ok: false, motivo: 'malo' })
    expect(pedir(b.vinculos, b.codigo).ok).toBe(true)
  })

  it('un chat ya vinculado no gasta el código; y hay tope de chats', () => {
    const { v, codigo } = conCodigo()
    const r = pedir(v, codigo)
    if (!r.ok) throw new Error()
    expect(pedir(r.vinculos, 'loquesea')).toMatchObject({ ok: true, yaEstaba: true })
    let x: Vinculos = { ...VINCULOS_VACIOS, vinculados: Array.from({ length: MAX_CHATS }, (_, i) => ({ chat: String(i + 1), huella: huellaChat('telegram', String(i + 1)), persona: huellaPersona('telegram', String(i + 1)), nombre: 'x', desde: 0 })) }
    const c = nuevoCodigo(x, T0, () => 5)
    x = c.vinculos
    expect(pedir(x, c.codigo, { chat: '999' })).toMatchObject({ ok: false, motivo: 'lleno' })
  })
})

describe('ignorar, desvincular y guardar', () => {
  it('lo ajeno solo se cuenta', () => {
    expect(ignorar(ignorar(VINCULOS_VACIOS)).ignorados).toBe(2)
  })

  it('desvincular por la huella; luego ese chat ya no es de los tuyos', () => {
    const { v, codigo } = conCodigo()
    const r = pedir(v, codigo)
    if (!r.ok) throw new Error()
    const d = desvincular(r.vinculos, r.vinculo.huella)
    expect(d.ok && vinculado(d.vinculos, '77')).toBeNull()
    expect(desvincular(r.vinculos, 'nada')).toMatchObject({ ok: false })
  })

  it('lo guardado no lleva el código, y lo que no se entiende se cae al leer', () => {
    const { v, codigo } = conCodigo()
    const r = pedir(nuevoCodigo(v, T0, () => 7).vinculos, codigo)
    const g = guardable({ ...v, vinculados: [{ chat: '77', huella: 'x', persona: huellaPersona('telegram', '77'), nombre: 'Ana', desde: 5 }], ignorados: 3 })
    expect(JSON.stringify(g)).not.toContain('codigo')
    expect(r.ok).toBe(false)
    // sin persona (o con una que no es una huella) el chat no vale: hay que vincularlo otra vez
    const leido = vinculosDe({ ...g, vinculados: [...g.vinculados, { chat: 'no-es-un-numero' }, { chat: '88', nombre: 'Sin persona' }, { chat: '99', persona: 'Ana' }, null], codigo: { codigo: '000007', caduca: 9e15, fallos: 0 } }, 'telegram')
    expect(leido).toEqual({ vinculados: [{ chat: '77', huella: huellaChat('telegram', '77'), persona: huellaPersona('telegram', '77'), nombre: 'Ana', desde: 5 }], ignorados: 3, codigo: null })
    expect(vinculosDe(null, 'telegram')).toEqual({ vinculados: [], ignorados: 0, codigo: null })
  })
})

describe('la persona que vinculó', () => {
  it('en un grupo queda vinculada quien mandó el código, no el grupo entero', () => {
    const { v, codigo } = conCodigo()
    const r = pedir(v, codigo, { chat: '-1001', autor: '501' })
    if (!r.ok) throw new Error()
    expect(esDeLaPersona(r.vinculo, 'telegram', '501')).toBe(true)
    expect(esDeLaPersona(r.vinculo, 'telegram', '502')).toBe(false)
    // la huella de la persona no es la de su chat, aunque en privado el número coincida
    expect(huellaPersona('telegram', '77')).not.toBe(huellaChat('telegram', '77'))
  })
  it('otra persona del grupo con un código bueno no se queda con el chat', () => {
    const { v, codigo } = conCodigo()
    const r = pedir(v, codigo, { chat: '-1001', autor: '501' })
    if (!r.ok) throw new Error()
    const c = nuevoCodigo(r.vinculos, T0, () => 9)
    const otra = pedir(c.vinculos, c.codigo, { chat: '-1001', autor: '502' })
    expect(otra).toMatchObject({ ok: true, yaEstaba: true })
    expect(otra.ok && esDeLaPersona(otra.vinculo, 'telegram', '502')).toBe(false)
  })
})
