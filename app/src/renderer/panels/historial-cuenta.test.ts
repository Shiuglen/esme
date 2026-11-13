import { describe, expect, it } from 'vitest'
import type { Historial } from '../lib/bridge'
import { avanceDe, fraseAvance, fraseFinal, notasFinal } from './historial-cuenta'

const base: Historial = { ok: true, origen: 'chatgpt', conversaciones: 1204, mensajes_tuyos: 8000, respuestas: 7000, perfil: 0, proyectos: 0, recortados: 0, cortos: 0, vacias: 0, añadidos: 15310, memories: 16000 }

describe('lo que se cuenta al traer tu historial', () => {
  it('solo cuenta como avance un evento de historial con sus números', () => {
    expect(avanceDe({ type: 'historial', origen: 'claude', conversaciones: 3, añadidos: 40 })).toEqual({ origen: 'claude', conversaciones: 3, añadidos: 40 })
    expect(avanceDe({ type: 'ingest', added: 4 })).toBeNull()
    expect(avanceDe({ type: 'historial', conversaciones: '3', añadidos: 40 })).toBeNull()
    expect(avanceDe(null)).toBeNull()
    expect(avanceDe('historial')).toBeNull()
  })

  it('el avance dice cuánto lleva, sin inventar un total que nadie sabe', () => {
    expect(fraseAvance({ origen: 'chatgpt', conversaciones: 1, añadidos: 1 })).toBe('1 conversación leída · 1 recuerdo nuevo')
    expect(fraseAvance({ origen: 'chatgpt', conversaciones: 12500, añadidos: 230000 })).toBe('12.500 conversaciones leídas · 230.000 recuerdos nuevos')
  })

  it('el final nombra de dónde venía', () => {
    expect(fraseFinal(base)).toBe('Listo: 1204 conversaciones de ChatGPT, 15.310 recuerdos nuevos en tu memoria.')
    expect(fraseFinal({ ...base, origen: 'claude', conversaciones: 1, añadidos: 1 })).toBe('Listo: 1 conversación de Claude, 1 recuerdo nuevo en tu memoria.')
    expect(fraseFinal({ ...base, origen: 'mixto' })).toContain('de ChatGPT y de Claude')
  })

  it('sin nada nuevo o sin conversaciones, lo dice claro', () => {
    expect(fraseFinal({ ...base, añadidos: 0 })).toBe('Ya estaba todo: tus 1204 conversaciones de ChatGPT ya estaban en tu memoria.')
    expect(fraseFinal({ ...base, conversaciones: 1, añadidos: 0 })).toBe('Ya estaba todo: tu conversación de ChatGPT ya estaba en tu memoria.')
    expect(fraseFinal({ ...base, origen: 'ninguno', conversaciones: 0, añadidos: 0 })).toBe('La exportación no traía conversaciones con texto.')
  })

  it('las notas solo aparecen cuando hay algo que contar', () => {
    expect(notasFinal(base)).toEqual([])
    expect(notasFinal({ ...base, perfil: 1, proyectos: 2, recortados: 3 })).toEqual([
      'También lo que le contaste de ti en sus ajustes.',
      '2 proyectos de Claude, con sus documentos.',
      '3 mensajes muy largos se guardaron recortados.',
    ])
    expect(notasFinal({ ...base, proyectos: 1, recortados: 1 })).toEqual(['1 proyecto de Claude, con sus documentos.', '1 mensaje muy largo se guardó recortado.'])
  })
})
