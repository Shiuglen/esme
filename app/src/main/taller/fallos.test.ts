import { describe, expect, it } from 'vitest'
import { errorDelProveedor, esTemporal, necesitaSesion, sesionMuerta, cuotaAgotada, motorSinSalida } from './fallos'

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
