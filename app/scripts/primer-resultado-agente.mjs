// Un motor ACP de mentira para medir el primer arranque (scripts/primer-resultado.mjs): contesta como lo haría un agente
// de verdad a la primera tarea, pero sin modelo. Mira la carpeta donde le toca trabajar y lo dice tal cual, así la medida
// ve también SI el primer resultado sirve (una carpeta vacía no deja resumir nada).
//   FALSO_MS: cuánto tarda en contestar (el tiempo de un modelo de verdad); por defecto, nada.
import { AgentSideConnection, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk'
import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'

const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const MS = Number(process.env.FALSO_MS ?? 0)
let cwd = ''
const ficheros = () => { try { return readdirSync(cwd).filter((f) => !f.startsWith('.')) } catch { return [] } }

new AgentSideConnection((conn) => ({
  async initialize() { return { protocolVersion: PROTOCOL_VERSION, agentCapabilities: {}, authMethods: [] } },
  async newSession(p) { cwd = p.cwd; return { sessionId: 'medida' } },
  async setSessionConfigOption() { return { configOptions: [] } },
  async authenticate() { return {} },
  async cancel() {},
  async prompt(p) {
    const pedido = p.prompt.map((b) => (b.type === 'text' ? b.text : '')).join(' ')
    const f = ficheros()
    let texto
    if (!/fichero|carpeta|archivo/i.test(pedido)) {
      // Una tarea que crea algo: lo deja en la carpeta, como haría un agente de verdad.
      const nombre = /«([\w.-]+\.\w+)»/.exec(pedido)?.[1] ?? 'resultado.md'
      writeFileSync(join(cwd, nombre), `# Hecho por el motor de mentira\n\n${pedido}\n`)
      texto = `RESULTADO-UTIL: he dejado «${nombre}» en tu carpeta con lo que pedías.`
    } else texto = f.length
      ? `RESULTADO-UTIL: en tu carpeta hay ${f.length} ficheros (${f.slice(0, 5).join(', ')}). Va de lo que dicen y lo primero que haría es leer el LEEME.`
      : 'RESULTADO-VACIO: la carpeta donde trabajo está vacía, así que no hay nada de lo que pueda decirte de qué va.'
    await espera(MS)
    for (const trozo of texto.match(/.{1,40}/g)) {
      await conn.sessionUpdate({ sessionId: p.sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: trozo } } })
      await espera(20)
    }
    return { stopReason: 'end_turn' }
  },
}), ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)))
