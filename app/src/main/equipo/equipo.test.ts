import { describe, expect, it } from 'vitest'
import { estado, leerInvitacion, salir, unirse, type Guardado } from './equipo'

const codigo = (u: string, i = 'a1', s = 'secreto') => 'ESMEQ-' + Buffer.from(JSON.stringify({ u, i, s })).toString('base64url')
const memoria = (): Guardado & { v?: string } => {
  const g: Guardado & { v?: string } = { leer: () => g.v, guardar: (v) => { g.v = v }, borrar: () => { g.v = undefined } }
  return g
}
const respuesta = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } })
const falso = (f: (url: string, init?: RequestInit) => Promise<Response>) => f as unknown as typeof fetch

describe('la invitación', () => {
  it('lleva la dirección del equipo', () => {
    expect(leerInvitacion(codigo('https://equipo.ejemplo/'))).toEqual({ ok: true, url: 'https://equipo.ejemplo' })
  })
  it('rechaza lo que no es una invitación o está roto', () => {
    expect(leerInvitacion('ESME-abc').ok).toBe(false)
    expect(leerInvitacion('ESMEQ-%%%').ok).toBe(false)
  })
  it('no manda el token por http a internet; sí dentro de una red privada', () => {
    expect(leerInvitacion(codigo('http://equipo.ejemplo')).ok).toBe(false)
    expect(leerInvitacion(codigo('http://8.8.8.8:8790')).ok).toBe(false)
    expect(leerInvitacion(codigo('http://172.32.0.1:8790')).ok).toBe(false)
    expect(leerInvitacion(codigo('http://10.0.0.10:8790')).ok).toBe(true)
    expect(leerInvitacion(codigo('http://100.101.1.2:8790')).ok).toBe(true)
    expect(leerInvitacion(codigo('http://127.0.0.1:8765')).ok).toBe(true)
  })
})

describe('unirse y estado', () => {
  it('canjea la invitación, guarda el token y no lo devuelve', async () => {
    const g = memoria(); const pedidas: string[] = []
    const r = await unirse(codigo('https://equipo.ejemplo'), falso(async (url, init) => {
      pedidas.push(url); expect(JSON.parse(String(init!.body)).codigo).toMatch(/^ESMEQ-/)
      return respuesta(201, { token: 'tok-ana', miembro: { id: 'm1', nombre: 'Ana', papel: 'colaborador' }, equipo: 'Esme' })
    }), g)
    expect(pedidas).toEqual(['https://equipo.ejemplo/equipo/alta'])
    expect(r).toEqual({ conectado: true, url: 'https://equipo.ejemplo', miembro: { id: 'm1', nombre: 'Ana', papel: 'colaborador' }, equipo: 'Esme' })
    expect(JSON.stringify(r)).not.toContain('tok-ana')
    expect(JSON.parse(g.v!).token).toBe('tok-ana')
  })
  it('dice el motivo del servidor si rechaza, y no guarda nada', async () => {
    const g = memoria()
    const r = await unirse(codigo('https://equipo.ejemplo'), falso(async () => respuesta(400, { error: 'Esta invitación ya se usó. Pide una nueva.' })), g)
    expect(r).toEqual({ conectado: false, motivo: 'Esta invitación ya se usó. Pide una nueva.' })
    expect(g.v).toBeUndefined()
  })
  it('si no se llega al equipo, lo dice', async () => {
    const r = await unirse(codigo('https://equipo.ejemplo'), falso(async () => { throw new Error('ECONNREFUSED') }), memoria())
    expect(r.conectado).toBe(false)
    expect(!r.conectado && r.motivo).toMatch(/No se pudo llegar/)
  })
  it('el estado pregunta con el token y avisa si te quitaron la llave', async () => {
    const g = memoria(); g.v = JSON.stringify({ url: 'https://e', token: 'tok', miembro: { id: 'm1', nombre: 'Ana', papel: 'colaborador' }, equipo: 'Esme' })
    let cabecera = ''
    const vivo = await estado(falso(async (_u, init) => { cabecera = (init!.headers as Record<string, string>).Authorization; return respuesta(200, { yo: {}, equipo: 'Esme', memories: 42 }) }), g)
    expect(cabecera).toBe('Bearer tok')
    expect(vivo).toMatchObject({ conectado: true, recuerdos: 42 })
    const revocado = await estado(falso(async () => respuesta(401, { error: 'token requerido' })), g)
    expect(revocado).toMatchObject({ conectado: true, aviso: expect.stringMatching(/quitado la llave/) })
  })
  it('salir borra la conexión', () => {
    const g = memoria(); g.v = '{}'
    expect(salir(g)).toEqual({ conectado: false }); expect(g.v).toBeUndefined()
  })
})

import { ClienteCerebro } from '../mente/cliente'
import { _reiniciarPausa, fusionar, recordarConEquipo, PAUSA_SI_CAE_MS } from './equipo'
import { heredar } from '../taller/herencia'

const recuerdos = (context: string, ids: string[], tokens = 10) => ({ context, ids, tokens, abstained: !ids.length })
const cerebro = (r: unknown, pedido?: (b: { budget?: number }) => void) => new ClienteCerebro({ url: 'http://m', token: 't' },
  falso(async (_u, init) => { pedido?.(JSON.parse(String(init?.body ?? '{}'))); return r instanceof Error ? Promise.reject(r) : respuesta(200, r) }))

describe('la mente de equipo junto a la tuya', () => {
  it('lo tuyo primero, lo del equipo dicho y con sus ids marcados', () => {
    const f = fusionar(recuerdos('Prefiero TypeScript.', ['a']), recuerdos('La beta sale el 15.', ['b']), 'Esme')
    expect(f.context).toMatch(/^Prefiero TypeScript\.\n\nDe la mente del equipo «Esme».*\nLa beta sale el 15\.$/s)
    expect(f.ids).toEqual(['a', 'equipo:b'])
    expect(f.tokens).toBe(20)
  })
  it('sin equipo o sin nada que decir, queda igual', () => {
    const t = recuerdos('x', ['a'])
    expect(fusionar(t, null, 'Esme')).toBe(t)
    expect(fusionar(t, recuerdos('  ', []), 'Esme')).toBe(t)
  })
  it('reparte el presupuesto: lo tuyo manda', async () => {
    _reiniciarPausa()
    const pedidos: number[] = []
    const r = await recordarConEquipo(cerebro(recuerdos('tuyo', ['a']), (b) => pedidos.push(b.budget!)),
      { cliente: cerebro(recuerdos('suyo', ['b']), (b) => pedidos.push(b.budget!)), nombre: 'Esme' }, 'beta', { budget: 1000 })
    expect(pedidos.sort((x, y) => x - y)).toEqual([350, 650])
    expect(r.ids).toEqual(['a', 'equipo:b'])
  })
  it('si el equipo cae, sigue con lo tuyo y no le vuelve a preguntar en un minuto', async () => {
    _reiniciarPausa()
    let preguntas = 0
    const caido = { cliente: cerebro(new Error('ECONNREFUSED'), () => { preguntas++ }), nombre: 'Esme' }
    const t0 = 1_000_000
    expect((await recordarConEquipo(cerebro(recuerdos('tuyo', ['a'])), caido, 'q', {}, t0)).ids).toEqual(['a'])
    await recordarConEquipo(cerebro(recuerdos('tuyo', ['a'])), caido, 'q', {}, t0 + 1000)
    expect(preguntas).toBe(1)
    await recordarConEquipo(cerebro(recuerdos('tuyo', ['a'])), caido, 'q', {}, t0 + PAUSA_SI_CAE_MS + 1)
    expect(preguntas).toBe(2)
  })
  it('la herencia del Taller también trae lo del equipo', async () => {
    _reiniciarPausa()
    const http = falso(async () => respuesta(200, recuerdos('tuyo', ['a'])))
    const h = await heredar({ url: 'http://m', token: 't' }, 'arregla el instalador', { fetch: http, equipo: { cliente: cerebro(recuerdos('El icono va en build/icons.', ['b'])), nombre: 'Esme' } })
    expect(h?.texto).toContain('El icono va en build/icons.')
    expect(h?.ids).toEqual(['a', 'equipo:b'])
  })
})
