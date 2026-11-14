import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { imagenFalsa, juezFalso, oidoFalso, png, veredicto, vozFalsa, wav } from './falsos-prueba'
import { ServicioMedios, pedidoValido, type DepsMedios } from './servicio'
import { generadorDeModelo, oirConModelo } from './voz'

const audio = wav(new Array(1600).fill(0.1))
function servicio(o: { conectados?: string[]; oye?: string; juezCumple?: boolean | null } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'medios-'))
  const img = imagenFalsa([png(1024, 1024)])
  const voz = vozFalsa(audio)
  const oido = oidoFalso(o.oye ?? 'Buenos días a todos')
  const usados: string[] = []
  const d: DepsMedios = {
    raiz,
    conectados: async () => o.conectados ?? ['openai', 'google'],
    imagen: (m) => { usados.push(`imagen ${m.proveedor}/${m.modelo}`); return img.modelo },
    voz: (m) => { usados.push(`voz ${m.proveedor}/${m.modelo}`); return generadorDeModelo(voz.modelo) },
    oido: (m) => { usados.push(`oido ${m.proveedor}/${m.modelo}`); return oirConModelo(oido.modelo) },
    video: () => { throw new Error('sin vídeo en esta prueba') },
    juez: async (empresa) => (o.juezCumple === null ? null : { modelo: juezFalso(veredicto(() => o.juezCumple ?? true)).modelo, nombre: `juez no-${empresa}` }),
    ejecutar: async () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) },
  }
  return { s: new ServicioMedios(d), raiz, img, voz, usados }
}

describe('pedidos válidos', () => {
  it('valida tipo, pedido y opciones, y tira lo raro', () => {
    expect(pedidoValido({ tipo: 'imagen', pedido: '  un gato ', opciones: { cantidad: 2, confirmado: true, carpeta: 'relativa', tamano: 3 } }))
      .toEqual({ tipo: 'imagen', pedido: 'un gato', opciones: { cantidad: 2, confirmado: true } })
    expect(pedidoValido({ tipo: 'imagen', pedido: 'x', opciones: { cantidad: 9, confirmado: 'si' } })!.opciones).toEqual({})
    expect(pedidoValido({ tipo: 'musica', pedido: 'x' })).toBeNull()
    expect(pedidoValido({ tipo: 'voz', pedido: 'x'.repeat(4001) })).toBeNull()
  })
})

describe('el servicio de medios', () => {
  it('sin confirmar solo da el presupuesto: no genera ni gasta', async () => {
    const { s, img, usados } = servicio()
    const r = await s.crear({ tipo: 'imagen', pedido: 'un gato', opciones: { cantidad: 2 } })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.estado).toMatchObject({ estado: 'presupuesto', modelo: { proveedor: 'openai', modelo: 'gpt-image-1-mini' }, presupuesto: { usd: 0.022 } })
    expect(ServicioMedios.presupuesto(r.estado)).toMatch(/0,02 \$/)
    expect(await s.esperar(r.id)).toMatchObject({ estado: 'presupuesto' })
    await new Promise((ok) => setTimeout(ok, 20))
    expect(img.pedidos).toHaveLength(0)
    expect(usados).toEqual([])
  })
  it('con el sí, genera la imagen, la guarda con su recibo y espera sin sondear', async () => {
    const { s, raiz } = servicio()
    const r = await s.crear({ tipo: 'imagen', pedido: 'un cartel «HOLA»', opciones: { confirmado: true, proveedor: 'google' } })
    if (!r.ok) throw new Error(r.error)
    const e = await s.esperar(r.id)
    expect(e).toMatchObject({ estado: 'lista', recibo: { estado: 'verificado', generador: 'google · gemini-2.5-flash-image', comprobador: 'juez no-google' } })
    expect(e!.ficheros).toEqual([join(raiz, r.id, 'imagen.png')])
    expect(JSON.parse(readFileSync(join(raiz, r.id, 'recibo.json'), 'utf8')).recibo.estado).toBe('verificado')
  })
  it('la voz la oye otro proveedor y se guarda en la carpeta que se le da (la copia de una tarea)', async () => {
    const { s, usados } = servicio({ oye: 'buenos días a todos' })
    const carpeta = mkdtempSync(join(tmpdir(), 'copia-'))
    const r = await s.crear({ tipo: 'voz', pedido: 'Buenos días a todos.', opciones: { confirmado: true, proveedor: 'openai', carpeta } })
    if (!r.ok) throw new Error(r.error)
    const e = await s.esperar(r.id)
    expect(e!.recibo!.estado).toBe('verificado')
    expect(usados.find((u) => u.startsWith('oido'))).toMatch(/^oido google\//)
    expect(e!.ficheros[0]).toBe(join(carpeta, `${r.id}-voz.wav`))
    expect(existsSync(join(carpeta, `${r.id}-recibo.json`))).toBe(true)
  })
  it('sin quien lo haga, lo dice; vídeo sin Google, también', async () => {
    const { s } = servicio({ conectados: ['anthropic'] })
    expect(await s.crear({ tipo: 'imagen', pedido: 'x' })).toMatchObject({ ok: false })
    const v = await servicio({ conectados: ['openai'] }).s.crear({ tipo: 'video', pedido: 'x' })
    expect(v).toMatchObject({ ok: false, error: expect.stringMatching(/Google/) })
  })
  it('un fallo del proveedor deja la creación en fallo, sin caerse', async () => {
    const { s } = servicio({ conectados: ['google'] })
    const r = await s.crear({ tipo: 'video', pedido: 'un perro', opciones: { confirmado: true } })
    if (!r.ok) throw new Error(r.error)
    expect(await s.esperar(r.id)).toMatchObject({ estado: 'fallo', error: 'sin vídeo en esta prueba' })
  })
  it('comprueba un fichero que ya existe: imagen, audio, y lo que no entiende', async () => {
    const { s, raiz } = servicio({ juezCumple: false, oye: 'otra cosa distinta' })
    const f = join(raiz, 'a.png'); writeFileSync(f, png(64, 64))
    expect(await s.comprobar(f, 'tres gatos')).toMatchObject({ ok: true, recibo: { estado: 'falla' } })
    const a = join(raiz, 'a.wav'); writeFileSync(a, audio)
    expect(await s.comprobar(a, 'hola mundo')).toMatchObject({ ok: true, recibo: { estado: 'falla' } })
    const t = join(raiz, 'a.txt'); writeFileSync(t, 'hola')
    expect(await s.comprobar(t, 'x')).toMatchObject({ ok: false })
    expect(await s.comprobar('package.json', 'x')).toMatchObject({ ok: false, error: expect.stringMatching(/completa/) })
    const v = join(raiz, 'a.mp4'); writeFileSync(v, new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]))
    expect(await s.comprobar(v, 'x')).toMatchObject({ ok: true, recibo: { estado: 'sin-pruebas' } })
  })
})
