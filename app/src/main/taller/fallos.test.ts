import { describe, expect, it } from 'vitest'
import { claveRechazada, cuentaComoFallo, cuotaAgotada, denegadoPorTi, errorDelProveedor, esTemporal, limiteDeRitmo, motorSinSalida, necesitaSesion, noTermino, sesionMuerta, SIN_SALIDA_MS, sinSalidaEnTexto } from './fallos'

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
    expect(sesionMuerta('La sesión con la IA está cerrada.')).toBe(true)
    expect(sesionMuerta('La sesión del motor está cerrada.')).toBe(true)   // los fallos guardados antes del 13-nov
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

describe('los mensajes reales que se escapaban (revisión del 7-nov)', () => {
  it('Codex y Claude Code: «hit your usage limit», «hit your limit», «5-hour limit reached» son la cuenta agotada (B-09, B-11)', () => {
    for (const m of ["You've hit your usage limit. Upgrade to Pro (https://openai.com/chatgpt/pricing) or try again at 5:22 PM.",
      "You've hit your limit · resets 5pm", '5-hour limit reached ∙ resets 5pm', "You've hit your 5-hour limit · resets 10am (UTC)",
      'Claude AI usage limit reached|1762600000']) {
      expect(cuotaAgotada(m), m).toBe(true); expect(motorSinSalida(m), m).toBe(true); expect(cuentaComoFallo(m), m).toBe(false)
    }
  })
  it('la cuota de facturación de OpenAI es la cuenta agotada, no un límite de ritmo que se espera (B-10)', () => {
    const m = 'Quota exceeded. Check your plan and billing details.'
    expect(cuotaAgotada(m)).toBe(true); expect(motorSinSalida(m)).toBe(true)
    expect(cuotaAgotada('Quota exceeded')).toBe(false)   // a secas sigue siendo el 429 por minuto de Gemini
  })
  it('los créditos de OpenRouter: «requires more credits… can only afford» y el tope diario de lo gratis (B-11)', () => {
    expect(cuotaAgotada('This request requires more credits, or fewer max_tokens. You requested up to 4096 tokens, but can only afford 1233.')).toBe(true)
    expect(cuotaAgotada('Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day')).toBe(true)
  })
  it('el token de OAuth caducado pide entrar otra vez (B-11)', () => {
    for (const m of ['OAuth token has expired. Please obtain a new token or refresh your existing token.', 'Your token has expired, please re-authenticate'])
      expect(necesitaSesion(m), m).toBe(true)
  })
  it('una clave rechazada se reconoce: la arregla el creador y otro motor puede seguir (B-62)', () => {
    for (const m of ['No auth credentials found', 'Incorrect API key provided. You can find your API key at https://platform.openai.com/account/api-keys.', 'API key not valid. Please pass a valid API key.',
      'Invalid API Key', 'invalid x-api-key', 'Invalid API key · Please run /login', '401 Unauthorized', 'User not found.']) {
      expect(claveRechazada(m), m).toBe(true); expect(motorSinSalida(m), m).toBe(true); expect(cuentaComoFallo(m), m).toBe(false)
    }
    expect(claveRechazada('Internal error')).toBe(false)
    expect(claveRechazada('se rompió el motor')).toBe(false)
  })
})

describe('el límite contado con palabras al final del turno (B-13)', () => {
  it('un mensaje final corto que es un límite de cuenta o de sesión se toma como el error', () => {
    expect(sinSalidaEnTexto("You've hit your usage limit. Upgrade to Pro or try again at 5:22 PM.")).toBe("You've hit your usage limit. Upgrade to Pro or try again at 5:22 PM.")
    expect(sinSalidaEnTexto('  5-hour limit reached ∙ resets 5pm  ')).toBe('5-hour limit reached ∙ resets 5pm')
    expect(sinSalidaEnTexto('Invalid API key · Please run /login')).toBe('Invalid API key · Please run /login')
  })
  it('un motor que HABLA de límites en su trabajo no se acusa: cita, se alarga o no es un límite', () => {
    expect(sinSalidaEnTexto(undefined)).toBeNull()
    expect(sinSalidaEnTexto('Hecho: ahora el cliente reintenta cuando el API dice `usage limit reached`.')).toBeNull()
    expect(sinSalidaEnTexto('Añadí el mensaje «Free usage limit reached» a la lista de errores conocidos.')).toBeNull()
    expect(sinSalidaEnTexto(`He terminado. ${'Revisé cada fichero y dejé las pruebas en verde. '.repeat(6)}Ojo: el proveedor avisa de usage limit reached.`)).toBeNull()
    expect(sinSalidaEnTexto('He terminado: arreglé el bug y pasaron las 12 pruebas.')).toBeNull()
  })
})

// 8-nov: si le dices que no a un permiso y el motor acaba el turno, la tarea no terminó; no es «lista». Tampoco es un
// fallo del motor: lo decidiste tú, y contarlo castigaría a un buen motor por obedecerte.
describe('lo que no terminó porque le dijiste que no', () => {
  it('el mensaje dice a qué, y cuántos más', () => {
    expect(noTermino(['Bash: rm -rf build'])).toBe('No terminó: le dijiste que no a «Bash: rm -rf build». Contéstale para que siga, o revisa lo que hizo.')
    expect(noTermino(['Bash: rm -rf build', 'Edit a.ts', 'Edit b.ts'])).toBe('No terminó: le dijiste que no a «Bash: rm -rf build» y a 2 más. Contéstale para que siga, o revisa lo que hizo.')
  })
  it('cita la orden, no la descripción que el modelo le pone al lado', () => {
    expect(noTermino(['Bash: python3 test_suma.py · el modelo dice: «Run the test»'])).toBe('No terminó: le dijiste que no a «Bash: python3 test_suma.py». Contéstale para que siga, o revisa lo que hizo.')
  })
  it('se reconoce y no cuenta como fallo del motor', () => {
    const m = noTermino(['Bash: npm test'])
    expect(denegadoPorTi(m)).toBe(true)
    expect(cuentaComoFallo(m)).toBe(false)
    expect(denegadoPorTi('Internal error')).toBe(false)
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
