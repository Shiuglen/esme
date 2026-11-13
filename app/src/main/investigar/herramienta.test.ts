import { describe, expect, it, vi } from 'vitest'
import { Conocidas } from '../herramientas/permisos'
import { herramientasPropias, type Manos } from '../herramientas/propias'
import { FICHAS_ESQUEMA, resumenParaConversacion } from './herramienta'
import type { EstadoInvestigacion } from './tipos'

const opts = { toolCallId: 'l1', messages: [], abortSignal: new AbortController().signal }
const manos = (x: Partial<Manos> = {}): Manos => ({
  buscarMemoria: vi.fn(), verEquipo: vi.fn(() => []), encargar: vi.fn(), programar: vi.fn(() => ({ ok: true as const })), forjar: vi.fn(),
  buscarWeb: vi.fn(), leerWeb: vi.fn(), preguntar: vi.fn(async () => 'una' as const), politicas: {}, guardarPolitica: vi.fn(),
  conocidas: new Conocidas(), alPaso: vi.fn(), ...x,
})
const lista: EstadoInvestigacion = {
  id: 'inv-1', pregunta: 'q', esfuerzo: 'normal', estado: 'lista', creada: 1, carpeta: '/datos/investigaciones/inv-1', informe: '# q\n\nAlgo [1].',
  recibo: { estado: 'sin-pruebas', frase: 'Solo 2 de 5.', cifras: {} as never, fichas: { entrada: 0, salida: 0, llamadas: 0 }, costeUSD: null, ms: 1, modelo: 'x' },
}

describe('la herramienta investigar en la conversación', () => {
  it('no viaja si no se pide: la mochila justa', () => {
    expect(Object.keys(herramientasPropias(manos()))).not.toContain('investigar')
    expect(FICHAS_ESQUEMA).toBeGreaterThan(50)
    expect(FICHAS_ESQUEMA).toBeLessThan(400)
  })
  it('cuando viaja, pregunta antes (lee la web y gasta) y devuelve el recibo primero', async () => {
    const investigar = vi.fn(async () => resumenParaConversacion(lista))
    const m = manos({ investigar })
    const h = herramientasPropias(m) as Record<string, { execute: (a: unknown, o: unknown) => Promise<unknown> }>
    const r = await h.investigar.execute({ pregunta: '¿Qué dice la ley?', esfuerzo: 'rapido' }, opts)
    expect(m.preguntar).toHaveBeenCalled()
    expect(investigar).toHaveBeenCalledWith({ pregunta: '¿Qué dice la ley?', esfuerzo: 'rapido' })
    expect(String(r).startsWith('Recibo: sin-pruebas. Solo 2 de 5.')).toBe(true)
    expect(String(r)).toContain('si el recibo no es «verificado», díselo')
  })
  it('lo parado o fallido se dice tal cual', () => {
    expect(resumenParaConversacion({ ...lista, estado: 'fallo', error: 'sin cuota' })).toBe('La investigación falló: sin cuota.')
    expect(resumenParaConversacion({ ...lista, estado: 'parada' })).toMatch(/se paró/)
    expect(resumenParaConversacion(null)).toMatch(/No se pudo/)
  })
})
