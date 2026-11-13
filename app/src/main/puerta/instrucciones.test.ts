import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CLAVE, conectar, conSeccionToml, instrucciones, PROGRAMAS, SIN_TOKEN } from './instrucciones'

const BASE = 'http://127.0.0.1:47331'
const TOKEN = 'esme_PRUEBA-falso-no-vale'
let home = ''
afterEach(() => { if (home) rmSync(home, { recursive: true, force: true }); home = '' })
const nuevoHome = () => (home = mkdtempSync(join(tmpdir(), 'puerta-')))

describe('las instrucciones de cada programa', () => {
  it('cada uno lleva la dirección y el token (o un hueco que se ve si aún no hay)', () => {
    for (const { id } of PROGRAMAS) {
      const i = instrucciones(id, BASE, TOKEN, 'linux')
      expect(i.contenido + (i.orden ?? '') + i.nota, id).toContain(TOKEN)
      expect(i.contenido + (i.orden ?? ''), id).toContain(BASE)
      expect(instrucciones(id, BASE).contenido + (instrucciones(id, BASE).orden ?? '') + instrucciones(id, BASE).nota).toContain(SIN_TOKEN)
    }
  })

  it('Claude Code: la orden de claude mcp add por http, y la entrada de .claude.json', () => {
    const i = instrucciones('claude-code', BASE, TOKEN)
    expect(i.orden).toBe(`claude mcp add --transport http --scope user ${CLAVE} ${BASE}/mcp --header "Authorization: Bearer ${TOKEN}"`)
    expect(JSON.parse(i.contenido)).toEqual({ mcpServers: { [CLAVE]: { type: 'http', url: `${BASE}/mcp`, headers: { Authorization: `Bearer ${TOKEN}` } } } })
  })

  it('Codex en TOML; Gemini con httpUrl; VS Code según el sistema', () => {
    expect(instrucciones('codex', BASE, TOKEN).contenido).toBe(`[mcp_servers.${CLAVE}]\nurl = "${BASE}/mcp"\nhttp_headers = { Authorization = "Bearer ${TOKEN}" }\n`)
    expect(JSON.parse(instrucciones('gemini', BASE, TOKEN).contenido).mcpServers[CLAVE].httpUrl).toBe(`${BASE}/mcp`)
    expect(instrucciones('vscode', BASE, TOKEN, 'darwin').fichero).toContain('Library/Application Support/Code/User/mcp.json')
    expect(instrucciones('vscode', BASE, TOKEN, 'linux').fichero).toBe('.config/Code/User/mcp.json')
    expect(JSON.parse(instrucciones('vscode', BASE, TOKEN).contenido).servers[CLAVE].type).toBe('http')
    expect(instrucciones('a2a', BASE, TOKEN).contenido).toBe(`${BASE}/.well-known/agent-card.json`)
  })
})

describe('conectar', () => {
  it('pone su entrada sin tocar lo demás, con copia de antes y solo para la persona', () => {
    nuevoHome()
    writeFileSync(join(home, '.claude.json'), JSON.stringify({ tema: 'oscuro', mcpServers: { esme: { url: 'la-memoria' }, otro: {} } }))
    const r = conectar('claude-code', { home, base: BASE, token: TOKEN })
    expect(r).toEqual({ ok: true, fichero: join(home, '.claude.json') })
    const j = JSON.parse(readFileSync(join(home, '.claude.json'), 'utf8'))
    expect(j).toEqual({ tema: 'oscuro', mcpServers: { esme: { url: 'la-memoria' }, otro: {}, [CLAVE]: { type: 'http', url: `${BASE}/mcp`, headers: { Authorization: `Bearer ${TOKEN}` } } } })
    expect(existsSync(join(home, '.claude.json.antes-de-esme'))).toBe(true)
    if (process.platform !== 'win32') expect(statSync(join(home, '.claude.json')).mode & 0o777).toBe(0o600)
    // otra vez, con otro token: se cambia la entrada, no se duplica
    conectar('claude-code', { home, base: BASE, token: 'esme_otro' })
    expect(JSON.parse(readFileSync(join(home, '.claude.json'), 'utf8')).mcpServers[CLAVE].headers.Authorization).toBe('Bearer esme_otro')
  })

  it('crea la carpeta y el fichero si no estaban (VS Code en Linux)', () => {
    nuevoHome()
    expect(conectar('vscode', { home, base: BASE, token: TOKEN, plataforma: 'linux' }).ok).toBe(true)
    expect(JSON.parse(readFileSync(join(home, '.config/Code/User/mcp.json'), 'utf8')).servers[CLAVE].url).toBe(`${BASE}/mcp`)
  })

  it('un JSON que no se entiende no se toca', () => {
    nuevoHome()
    mkdirSync(join(home, '.cursor'))
    writeFileSync(join(home, '.cursor/mcp.json'), '{ roto')
    expect(conectar('cursor', { home, base: BASE, token: TOKEN })).toMatchObject({ ok: false })
    expect(readFileSync(join(home, '.cursor/mcp.json'), 'utf8')).toBe('{ roto')
  })

  it('Codex: la sección se pone o se cambia entera, y lo demás queda', () => {
    const previo = 'model = "o5"\n\n[mcp_servers.esme]\nurl = "la-memoria"\n\n[mcp_servers.esme-puerta]\nurl = "vieja"\nhttp_headers = { Authorization = "Bearer viejo" }\n\n[otra]\nx = 1\n'
    const nuevo = conSeccionToml(previo, instrucciones('codex', BASE, TOKEN).contenido)
    expect(nuevo).toContain('model = "o5"')
    expect(nuevo).toContain('[mcp_servers.esme]\nurl = "la-memoria"')
    expect(nuevo).toContain('[otra]\nx = 1')
    expect(nuevo).not.toContain('viejo')
    expect(nuevo.match(/\[mcp_servers\.esme-puerta\]/g)).toHaveLength(1)
    nuevoHome()
    expect(conectar('codex', { home, base: BASE, token: TOKEN }).ok).toBe(true)
    expect(readFileSync(join(home, '.codex/config.toml'), 'utf8')).toBe(instrucciones('codex', BASE, TOKEN).contenido)
    expect(conectar('a2a', { home, base: BASE, token: TOKEN }).ok).toBe(false)
  })
})
