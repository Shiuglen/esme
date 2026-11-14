import { describe, expect, it } from 'vitest'
import { FICHAS_ESQUEMA, herramientasMedios, pedidoDeHerramienta, resumenMedio, viajanEnConversacion } from './herramienta'
import type { EstadoMedio } from './tipos'

const apagadas = { enConversacion: false, enTareas: false }

describe('las herramientas de medios', () => {
  it('viajan solo si las encendiste o si el mensaje pide un medio', () => {
    expect(viajanEnConversacion(apagadas, 'arregla el test de login')).toBe(false)
    expect(viajanEnConversacion(apagadas, 'hazme un logo para la feria')).toBe(true)
    expect(viajanEnConversacion(apagadas, 'léelo en voz alta')).toBe(true)
    expect(viajanEnConversacion(apagadas, 'un vídeo de 8 segundos')).toBe(true)
    expect(viajanEnConversacion(apagadas, 'revisa la vozarrona del README')).toBe(false)
    expect(viajanEnConversacion({ ...apagadas, enConversacion: true }, 'hola')).toBe(true)
  })
  it('son tres, y su peso se dice (y no es gratis)', () => {
    expect(Object.keys(herramientasMedios(async () => ''))).toEqual(['crear_imagen', 'crear_voz', 'crear_video'])
    expect(FICHAS_ESQUEMA).toBeGreaterThan(300)
    expect(FICHAS_ESQUEMA).toBeLessThan(1500)
  })
  it('pasan sus argumentos al servicio', async () => {
    expect(pedidoDeHerramienta('crear_voz', { texto: 'hola', formato: 'wav' })).toEqual({ tipo: 'voz', pedido: 'hola', opciones: { formato: 'wav' } })
    const vistos: unknown[] = []
    const ts = herramientasMedios(async (n, a) => { vistos.push([n, a]); return 'ok' })
    const ejecutar = ts.crear_imagen.execute as unknown as (a: unknown, o: unknown) => Promise<string>
    expect(await ejecutar({ pedido: 'un gato', cantidad: 2 }, { toolCallId: 'x', messages: [] })).toBe('ok')
    expect(vistos).toEqual([['crear_imagen', { pedido: 'un gato', cantidad: 2 }]])
  })
  it('el resumen pone el recibo delante y no da por comprobado lo que no lo es', () => {
    const base: EstadoMedio = { id: 'i', tipo: 'imagen', pedido: 'p', estado: 'presupuesto', creado: 0, ficheros: [] }
    expect(resumenMedio(base, () => 'Costaría 0,01 $.')).toMatch(/^Costaría 0,01 \$\. No se ha creado nada/)
    const lista: EstadoMedio = { ...base, estado: 'lista', ficheros: ['/d/imagen.png'],
      recibo: { estado: 'falla', frase: 'No pasa: lo pedido.', comprobaciones: [], coste: { estimado: 0.01, generar: 0.011, comprobar: 0.002 }, ms: 9, generador: 'openai · mini', comprobador: 'anthropic · haiku' } }
    const r = resumenMedio(lista, () => '')
    expect(r.split('\n')[0]).toBe('Recibo: falla. No pasa: lo pedido.')
    expect(r).toMatch(/0\.0130 \$/)
  })
})
