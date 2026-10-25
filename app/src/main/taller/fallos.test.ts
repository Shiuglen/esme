import { describe, expect, it } from 'vitest'
import { errorDelProveedor, esTemporal, necesitaSesion, sesionMuerta, cuotaAgotada, motorSinSalida, limiteDeRitmo, cuentaComoFallo, SIN_SALIDA_MS } from './fallos'

describe('qué fallos se van solos', () => {
  it('la red y el proveedor caídos son temporales', () => {
    expect(esTemporal('getaddrinfo ETIMEOUT opencode.ai')).toBe(true)
    expect(esTemporal('connect ECONNREFUSED 127.0.0.1:11434')).toBe(true)
    expect(esTemporal('socket hang up')).toBe(true)
    expect(esTemporal('fetch failed')).toBe(true)
    expect(esTemporal('Internal error: 503 Service Unavailable')).toBe(true)
  })

  it('lo que no se va solo no se reintenta', () => {
    expect(esTemporal('Model is unavailable')).toBe(false)
    expect(esTemporal('Authentication required: provider authentication required')).toBe(false)
    expect(esTemporal('la tarea ya existe')).toBe(false)
  })

  it('el «Internal error» del proveedor es temporal a medias (se reintenta una vez)', () => {
    expect(errorDelProveedor('Internal error')).toBe(true)
    expect(errorDelProveedor('Internal error: Rate limit exceeded')).toBe(true)
    expect(errorDelProveedor('no pudo')).toBe(false)
  })

  it('una sesión cerrada se puede volver a abrir', () => {
    expect(sesionMuerta('La sesión del motor está cerrada.')).toBe(true)
    expect(sesionMuerta('session closed')).toBe(true)
    expect(sesionMuerta('Internal error')).toBe(false)
  })

  it('lo que necesita al creador se distingue: entrar en su cuenta', () => {
    expect(necesitaSesion('Authentication required: provider authentication required')).toBe(true)
    expect(necesitaSesion('not authenticated')).toBe(true)
    expect(necesitaSesion('Internal error')).toBe(false)
  })
})

describe('la cuenta del motor agotada: no es un tropiezo de un modelo', () => {
  it('reconoce el mensaje real de OpenCode y los de saldo', () => {
    expect(cuotaAgotada('Internal error: Free usage limit reached. Subscribe to OpenCode Go to keep going: https://opencode.ai/go')).toBe(true)
    expect(cuotaAgotada('402 Payment Required')).toBe(true)
    expect(cuotaAgotada('You exceeded your current quota, please check your plan and billing details')).toBe(true)
    expect(cuotaAgotada('Insufficient credits to run this model')).toBe(true)
  })
  it('un límite de ritmo no es la cuenta agotada (eso se arregla con otro modelo)', () => {
    expect(cuotaAgotada('Internal error: Rate limit exceeded. Please try again later.')).toBe(false)
    expect(cuotaAgotada('429 Too Many Requests')).toBe(false)
  })
  it('sin salida con este motor: la cuota agotada o falta entrar en la cuenta', () => {
    expect(motorSinSalida('Authentication required: provider authentication required')).toBe(true)
    expect(motorSinSalida('Internal error: Free usage limit reached. Subscribe to OpenCode Go')).toBe(true)
    expect(motorSinSalida('getaddrinfo ETIMEOUT')).toBe(false)
  })
})

describe('una clave que falta también pide al creador', () => {
  it('Gemini sin cuenta: «API key is missing or not configured»', () => {
    expect(necesitaSesion('Gemini API key is missing or not configured.')).toBe(true)
    expect(motorSinSalida('Gemini API key is missing or not configured.')).toBe(true)
  })
})

// Sacado del adaptador de Claude que el creador tiene instalado (@agentclientprotocol/claude-agent-acp):
// sus mensajes reales de saturación, de cuota y de entrar, para que el relevo salte en vez de morir.
describe('el adaptador de Claude, por dentro: sus mensajes reales', () => {
  it('«overloaded» (el 529 de Anthropic) es temporal: se reintenta/releva, no mata', () => {
    expect(esTemporal('overloaded')).toBe(true)
    expect(esTemporal('API error: Overloaded')).toBe(true)
    expect(cuotaAgotada('overloaded')).toBe(false)
  })
  it('«The Claude account has no available quota.» es la cuenta agotada', () => {
    expect(cuotaAgotada('The Claude account has no available quota.')).toBe(true)
    expect(motorSinSalida('The Claude account has no available quota.')).toBe(true)
    // pero tener cuota no es estar sin ella
    expect(cuotaAgotada('available quota: 5000 tokens')).toBe(false)
  })
  it('«Please run /login» pide entrar aunque no diga «sign in»', () => {
    expect(necesitaSesion('Please run /login')).toBe(true)
    expect(necesitaSesion('Please run /login to sign in again.')).toBe(true)
    expect(motorSinSalida('Please run /login')).toBe(true)
  })
})

// Sacado de gemini-cli (@google/gemini-cli), también instalado: sus mensajes propios de entrar y de cupo diario.
describe('gemini-cli, por dentro: entrar y el cupo diario', () => {
  it('«No authentication method selected» y «Please set an Auth method» piden entrar', () => {
    expect(necesitaSesion('No authentication method selected.')).toBe(true)
    expect(necesitaSesion('Please set an Auth method in your ~/.gemini/settings.json')).toBe(true)
    expect(motorSinSalida('No authentication method selected.')).toBe(true)
  })
  it('«You have exhausted your daily quota on this model» es la cuenta agotada (otro motor)', () => {
    expect(cuotaAgotada('You have exhausted your daily quota on this model.')).toBe(true)
    expect(motorSinSalida('You have exhausted your daily quota on this model.')).toBe(true)
  })
  it('«Quota exceeded» a secas NO se da por agotada: puede ser un 429 por minuto', () => {
    expect(cuotaAgotada('Quota exceeded')).toBe(false)
  })
})

// Una sola verdad sobre los errores: el Taller, la conversación, el relevo, Automático y la vista leen de aquí.
describe('qué errores dicen algo de la CALIDAD de un motor', () => {
  it('el límite de ritmo vive aquí (antes, una regex suelta en taller.ts)', () => {
    expect(limiteDeRitmo('Internal error: Rate limit exceeded. Please try again later.')).toBe(true)
    expect(limiteDeRitmo('429 Too Many Requests')).toBe(true)
    expect(limiteDeRitmo('Quota exceeded')).toBe(true)   // el «Quota exceeded» a secas de Gemini: por minuto (vuelta 13)
    expect(limiteDeRitmo('Free usage limit reached. Subscribe to OpenCode Go')).toBe(false)   // eso es la cuenta, no el ritmo
  })
  it('las 6 h sin salida son una sola constante', () => {
    expect(SIN_SALIDA_MS).toBe(6 * 3600_000)
  })
  it('cuenta como fallo lo que es del motor: se negó, se cayó sin decidir, murió', () => {
    expect(cuentaComoFallo('Falso se negó a hacer el encargo')).toBe(true)
    expect(cuentaComoFallo('Internal error')).toBe(true)
    expect(cuentaComoFallo('El motor terminó inesperadamente (código 3).')).toBe(true)
  })
  it('NO cuenta lo que tiene su propio arreglo: red, saturación, sesión caída, ritmo, cuota, entrar', () => {
    for (const m of ['getaddrinfo ETIMEOUT opencode.ai', 'overloaded', 'La sesión del motor está cerrada.',
      'Internal error: Rate limit exceeded.', 'Internal error: Free usage limit reached. Subscribe to OpenCode Go',
      'The Claude account has no available quota.', 'Please run /login', 'No authentication method selected.',
      'Internal error: 503 Service Unavailable']) expect(cuentaComoFallo(m), m).toBe(false)
  })
})

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
// Los mismos casos reales los comprueba la terminal (tests/test_curva_taller.py contra scripts/curva_taller.py):
// si una regex se separa entre la app y la terminal, una de las dos pruebas cae.
const CASOS = JSON.parse(readFileSync(fileURLToPath(new URL('../../../../tests/fixtures/fallos/casos.json', import.meta.url)), 'utf8')) as { motivo: string; cuenta: boolean }[]
describe('el mismo clasificador en la app y en la terminal (tests/fixtures/fallos/casos.json)', () => {
  it('cada caso real se clasifica como en scripts/curva_taller.py', () => {
    for (const c of CASOS) expect(cuentaComoFallo(c.motivo), c.motivo).toBe(c.cuenta)
  })
})
