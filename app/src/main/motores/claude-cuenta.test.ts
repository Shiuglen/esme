import { describe, expect, it } from 'vitest'
import { conNativa, enlaceDe, entrarClaude, estadoClaude, instalarClaude, leerEstado, ordenInstalar, type Ejecutar } from './claude-cuenta'

// Un «ejecutar» de mentira: responde según el comando, y apunta lo que se lanzó.
const falso = (respuestas: Record<string, { codigo: number | null; salida: string }>) => {
  const lanzados: string[] = []
  const ejecutar: Ejecutar = async (bin, args, o) => {
    const clave = [bin.split('/').pop(), ...args].join(' ')
    lanzados.push(clave)
    const r = Object.entries(respuestas).find(([k]) => clave.includes(k))?.[1] ?? { codigo: 1, salida: 'desconocido' }
    o.alSalir?.(r.salida)
    return r
  }
  return { ejecutar, lanzados }
}
const DENTRO = JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty' })
const FUERA = JSON.stringify({ loggedIn: false })

describe('Claude Code con un botón: lo puro', () => {
  it('instala con el instalador oficial de cada sistema (code.claude.com/docs/en/setup)', () => {
    expect(ordenInstalar('linux')).toEqual({ bin: '/bin/bash', args: ['-c', 'curl -fsSL https://claude.ai/install.sh | bash'] })
    expect(ordenInstalar('darwin').args[1]).toContain('https://claude.ai/install.sh')
    expect(ordenInstalar('win32')).toEqual({ bin: 'powershell.exe', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'irm https://claude.ai/install.ps1 | iex'] })
  })
  it('lee el estado de `claude auth status --json`, y lo que no entiende es «no se sabe»', () => {
    expect(leerEstado(DENTRO)).toBe(true)
    expect(leerEstado(FUERA)).toBe(false)
    expect(leerEstado('aviso de actualización\n' + DENTRO)).toBe(true)
    expect(leerEstado('Error: algo')).toBeNull()
    expect(leerEstado('{"loggedIn":"sí"}')).toBeNull()
  })
  it('saca el enlace de entrar de lo que escribe el login, solo de Anthropic o Claude', () => {
    expect(enlaceDe('Abre esto: https://claude.ai/oauth/authorize?code=true&x=1 para entrar')).toBe('https://claude.ai/oauth/authorize?code=true&x=1')
    expect(enlaceDe('ve a https://console.anthropic.com/login')).toBe('https://console.anthropic.com/login')
    expect(enlaceDe('https://malo.example.com/claude.ai')).toBeNull()
    expect(enlaceDe('nada')).toBeNull()
  })
  it('busca también donde lo deja el instalador oficial (~/.local/bin), sin repetirlo', () => {
    expect(conNativa('/usr/bin', '/home/ana', 'linux')).toBe('/usr/bin:/home/ana/.local/bin')
    expect(conNativa('/home/ana/.local/bin:/usr/bin', '/home/ana', 'linux')).toBe('/home/ana/.local/bin:/usr/bin')
    expect(conNativa(undefined, '/home/ana', 'linux')).toBe('/home/ana/.local/bin')
    expect(conNativa('C:\\Windows', 'C:\\Users\\ana', 'win32')).toBe('C:\\Windows;C:\\Users\\ana\\.local\\bin')
  })
})

describe('Claude Code con un botón: el recorrido', () => {
  it('sin el binario: no instalado (y no lanza nada)', async () => {
    const f = falso({})
    expect(await estadoClaude({ buscar: async () => null, ejecutar: f.ejecutar })).toEqual({ instalado: false })
    expect(f.lanzados).toEqual([])
  })
  it('con el binario: pregunta su estado', async () => {
    const f = falso({ 'auth status --json': { codigo: 0, salida: DENTRO } })
    expect(await estadoClaude({ buscar: async () => '/x/claude', ejecutar: f.ejecutar })).toEqual({ instalado: true, ruta: '/x/claude', dentro: true })
    expect(f.lanzados).toEqual(['claude auth status --json'])
  })
  it('instalar: corre el instalador y comprueba que el binario está', async () => {
    const f = falso({ '-c curl': { codigo: 0, salida: 'Claude Code successfully installed!' } })
    let hay = false
    const progreso: string[] = []
    const r = await instalarClaude({ plataforma: 'linux', ejecutar: async (b, a, o) => { const x = await f.ejecutar(b, a, o); hay = true; return x }, buscar: async () => (hay ? '/home/ana/.local/bin/claude' : null), alProgreso: (t) => progreso.push(t) })
    expect(r).toEqual({ ok: true, ruta: '/home/ana/.local/bin/claude' })
    expect(progreso.join('')).toContain('successfully installed')
  })
  it('instalar: si el instalador falla, lo dice con su última línea', async () => {
    const f = falso({ '-c curl': { codigo: 22, salida: 'curl: (22) The requested URL returned error: 403' } })
    const r = await instalarClaude({ plataforma: 'linux', ejecutar: f.ejecutar, buscar: async () => null })
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toMatch(/403/)
  })
  it('instalar: si acaba bien pero no aparece el binario, no dice que está', async () => {
    const f = falso({ '-c curl': { codigo: 0, salida: 'ok' } })
    const r = await instalarClaude({ plataforma: 'linux', ejecutar: f.ejecutar, buscar: async () => null })
    expect(r.ok).toBe(false)
  })
  it('entrar: abre el login de la suscripción, pasa el enlace y confirma con el estado', async () => {
    const f = falso({ 'auth login --claudeai': { codigo: 0, salida: 'Opening https://claude.ai/oauth/authorize?a=1' }, 'auth status --json': { codigo: 0, salida: DENTRO } })
    const enlaces: string[] = []
    expect(await entrarClaude('/x/claude', { ejecutar: f.ejecutar, alEnlace: (u) => enlaces.push(u) })).toEqual({ ok: true })
    expect(enlaces).toEqual(['https://claude.ai/oauth/authorize?a=1'])
    expect(f.lanzados).toEqual(['claude auth login --claudeai', 'claude auth status --json'])
  })
  it('entrar: si al acabar sigue fuera, no dice que entró (y recuerda qué planes valen)', async () => {
    const f = falso({ 'auth login --claudeai': { codigo: 1, salida: 'cancelado' }, 'auth status --json': { codigo: 0, salida: FUERA } })
    const r = await entrarClaude('/x/claude', { ejecutar: f.ejecutar })
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toMatch(/Pro, Max/)
  })
})
