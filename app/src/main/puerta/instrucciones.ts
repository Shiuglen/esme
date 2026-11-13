// Cómo se conecta cada programa a la puerta: la orden o el JSON/TOML exacto con su token, y `conectar`, que lo deja escrito
// en su configuración (solo cuando la persona lo pide). Como mente/compartir.ts con la memoria: solo se toca la entrada
// propia («esme-puerta», que no pisa la «esme» de la memoria), con copia del fichero anterior y permisos 0600 (lleva el
// token).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export type Programa = 'claude-code' | 'codex' | 'gemini' | 'cursor' | 'vscode' | 'a2a'
export const PROGRAMAS: readonly { id: Programa; nombre: string }[] = [
  { id: 'claude-code', nombre: 'Claude Code' }, { id: 'codex', nombre: 'Codex' }, { id: 'gemini', nombre: 'Gemini' },
  { id: 'cursor', nombre: 'Cursor' }, { id: 'vscode', nombre: 'VS Code' }, { id: 'a2a', nombre: 'Otro agente (A2A)' },
]
export const CLAVE = 'esme-puerta'
export const SIN_TOKEN = '<TU_TOKEN>'
type Json = Record<string, unknown>
export type Instrucciones = {
  programa: Programa; nombre: string
  /** Una orden para pegar en la terminal, si el programa la tiene. */
  orden?: string
  /** Dónde va la configuración (desde la carpeta personal) y qué poner. */
  fichero?: string; formato?: 'json' | 'toml'; contenido: string
  nota: string
}
export const esPrograma = (x: unknown): x is Programa => PROGRAMAS.some((p) => p.id === x)

/** El mcp.json de usuario de VS Code, que cambia de sitio con el sistema. */
export function ficheroVscode(plataforma: NodeJS.Platform): string {
  if (plataforma === 'darwin') return 'Library/Application Support/Code/User/mcp.json'
  if (plataforma === 'win32') return 'AppData/Roaming/Code/User/mcp.json'
  return '.config/Code/User/mcp.json'
}
type Destino = { fichero: string; ruta: string[]; entrada(url: string, cab: Record<string, string>): Json }
function destino(p: Exclude<Programa, 'codex' | 'a2a'>, plataforma: NodeJS.Platform): Destino {
  switch (p) {
    case 'claude-code': return { fichero: '.claude.json', ruta: ['mcpServers'], entrada: (url, headers) => ({ type: 'http', url, headers }) }
    case 'gemini': return { fichero: '.gemini/settings.json', ruta: ['mcpServers'], entrada: (httpUrl, headers) => ({ httpUrl, headers }) }
    case 'cursor': return { fichero: '.cursor/mcp.json', ruta: ['mcpServers'], entrada: (url, headers) => ({ url, headers }) }
    case 'vscode': return { fichero: ficheroVscode(plataforma), ruta: ['servers'], entrada: (url, headers) => ({ type: 'http', url, headers }) }
  }
}
const tomlCodex = (url: string, token: string) => `[mcp_servers.${CLAVE}]\nurl = "${url}"\nhttp_headers = { Authorization = "Bearer ${token}" }\n`

/** `base`: la dirección de la puerta (http://127.0.0.1:47331). Sin token, un hueco que se ve. */
export function instrucciones(programa: Programa, base: string, token: string = SIN_TOKEN, plataforma: NodeJS.Platform = process.platform): Instrucciones {
  const url = `${base}/mcp`, auth = `Bearer ${token}`
  const nombre = PROGRAMAS.find((p) => p.id === programa)!.nombre
  if (programa === 'a2a') return { programa, nombre, contenido: `${base}/.well-known/agent-card.json`,
    nota: `Dale al agente la dirección de la tarjeta. Cada petición lleva las cabeceras «Authorization: ${auth}» y «A2A-Version: 1.0».` }
  if (programa === 'codex') return { programa, nombre, fichero: '.codex/config.toml', formato: 'toml', contenido: tomlCodex(url, token),
    nota: 'Añádelo a la configuración de Codex y reinícialo.' }
  const d = destino(programa, plataforma)
  const entrada = d.entrada(url, { Authorization: auth })
  const contenido = JSON.stringify({ [d.ruta[0]]: { [CLAVE]: entrada } }, null, 2)
  if (programa === 'claude-code') return { programa, nombre, fichero: d.fichero, formato: 'json', contenido,
    orden: `claude mcp add --transport http --scope user ${CLAVE} ${url} --header "Authorization: ${auth}"`, nota: 'Pega la orden en una terminal; vale para todos tus proyectos.' }
  if (programa === 'vscode') return { programa, nombre, fichero: d.fichero, formato: 'json', contenido,
    orden: `code --add-mcp '${JSON.stringify({ name: CLAVE, ...entrada })}'`, nota: 'Pega la orden en una terminal, o añade la entrada a tu mcp.json de usuario.' }
  return { programa, nombre, fichero: d.fichero, formato: 'json', contenido, nota: `Añade la entrada a ${d.fichero} en tu carpeta personal y reinícialo.` }
}

// --- escribirlo -------------------------------------------------------------------------------------------------------
const objeto = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x)
/** El JSON con nuestra entrada puesta (o cambiada), sin tocar nada más. */
export function conEntrada(json: Json, ruta: string[], entrada: Json): Json {
  const [k, ...resto] = ruta
  const dentro = objeto(json[k]) ? (json[k] as Json) : {}
  return { ...json, [k]: resto.length ? conEntrada(dentro, resto, entrada) : { ...dentro, [CLAVE]: entrada } }
}
/** El TOML de Codex con nuestra sección puesta: si ya estaba, se cambia entera; lo demás queda igual. */
export function conSeccionToml(texto: string, seccion: string): string {
  const lineas = texto.split('\n'), out: string[] = []
  let dentro = false
  for (const l of lineas) {
    const cabecera = /^\s*\[/.test(l)
    if (cabecera) dentro = new RegExp(`^\\s*\\[mcp_servers\\.(${CLAVE}|"${CLAVE}")\\]\\s*(#.*)?$`).test(l)
    if (!dentro) out.push(l)
  }
  const limpio = out.join('\n').replace(/\n+$/, '')
  return `${limpio ? `${limpio}\n\n` : ''}${seccion}`
}

function guardar(f: string, texto: string) {
  mkdirSync(dirname(f), { recursive: true })
  if (existsSync(f) && !existsSync(`${f}.antes-de-esme`)) writeFileSync(`${f}.antes-de-esme`, readFileSync(f), { mode: 0o600 })
  writeFileSync(`${f}.tmp`, texto, { mode: 0o600 })
  renameSync(`${f}.tmp`, f)
}

/** Dejar la puerta escrita en la configuración del programa. Un JSON que no se entiende no se toca. */
export function conectar(programa: Programa, o: { home: string; base: string; token: string; plataforma?: NodeJS.Platform }): { ok: true; fichero: string } | { ok: false; error: string } {
  if (programa === 'a2a') return { ok: false, error: 'Un agente A2A no tiene fichero que escribir: dale la dirección de la tarjeta y su token.' }
  const plataforma = o.plataforma ?? process.platform
  const i = instrucciones(programa, o.base, o.token, plataforma)
  const f = join(o.home, i.fichero!)
  const previo = existsSync(f) ? readFileSync(f, 'utf8') : ''
  if (programa === 'codex') { guardar(f, conSeccionToml(previo, i.contenido)); return { ok: true, fichero: f } }
  let json: Json = {}
  if (previo.trim()) {
    try { const j = JSON.parse(previo); if (!objeto(j)) throw new Error('no es un objeto'); json = j } catch { return { ok: false, error: `${f} no es JSON válido: no lo toco.` } }
  }
  const d = destino(programa, plataforma)
  guardar(f, `${JSON.stringify(conEntrada(json, d.ruta, d.entrada(`${o.base}/mcp`, { Authorization: `Bearer ${o.token}` })), null, 2)}\n`)
  return { ok: true, fichero: f }
}
