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
  it('no manda el token por http a otra máquina', () => {
    expect(leerInvitacion(codigo('http://10.0.0.10')).ok).toBe(false)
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
