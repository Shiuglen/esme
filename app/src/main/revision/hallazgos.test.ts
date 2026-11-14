import { describe, expect, it } from 'vitest'
import type { LanguageModel } from 'ai'
import { comprobarHallazgos, pedirRevision, type Hallazgo } from './hallazgos'
import type { Clasificacion } from './fallos'

const indice = new Map([['src/suma.ts', new Set([1, 2, 3, 4, 5, 21, 22, 23])], ['nuevo.ts', new Set([3, 4])]])
const limpia: Clasificacion = { veredicto: 'limpia', rompe: [], arregla: [], yaRoto: [] }
const h = (x: Partial<Hallazgo>): Hallazgo => ({ fichero: 'src/suma.ts', linea: 3, severidad: 'media', problema: 'p', porque: '', sugerencia: '', ...x })

describe('comprobarHallazgos', () => {
  it('descarta y cuenta lo que no apunta a una línea del diff', () => {
    const r = comprobarHallazgos([{ revisor: 'GPT', hallazgos: [
      h({ linea: 3 }), h({ linea: 10 }), h({ fichero: 'otro.ts', linea: 1 }), h({ fichero: './nuevo.ts', linea: 4 }),
    ] }], indice, limpia)
    expect(r.validos.map((v) => `${v.fichero}:${v.linea}`)).toEqual(['src/suma.ts:3', 'nuevo.ts:4'])
    expect(r.descartados.map((d) => [d.linea, d.motivo, d.revisor])).toEqual([[10, 'linea-fuera', 'GPT'], [1, 'fichero-fuera', 'GPT']])
  })

  it('lo que dicen dos revisores sube de confianza; el mismo dos veces, no', () => {
    const r = comprobarHallazgos([
      { revisor: 'GPT', hallazgos: [h({ linea: 3 }), h({ linea: 4 })] },
      { revisor: 'Gemini', hallazgos: [h({ linea: 5, severidad: 'alta' }), h({ linea: 22 })] },
    ], indice, limpia)
    expect(r.validos[0]).toMatchObject({ linea: 3, revisores: ['GPT', 'Gemini'], confianza: 'alta' })
    expect(r.validos.filter((v) => v.confianza === 'media').map((v) => v.linea)).toEqual([4, 22])
  })

  it('marca lo que contradice la prueba y confirma lo que la prueba respalda', () => {
    const r = comprobarHallazgos([{ revisor: 'GPT', hallazgos: [h({ problema: 'Esto rompe las pruebas de suma' })] }], indice, limpia)
    expect(r.validos[0].contradiceLaPrueba).toBeTruthy()
    const rota: Clasificacion = { veredicto: 'rompe', rompe: ['src/suma.test.ts > suma > resta bien'], arregla: [], yaRoto: [] }
    const s = comprobarHallazgos([{ revisor: 'GPT', hallazgos: [h({ problema: 'El caso «resta bien» falla: suma en vez de restar' })] }], indice, rota)
    expect(s.validos[0].confirmadoPorLaPrueba).toEqual(['src/suma.test.ts > suma > resta bien'])
    expect(s.validos[0].contradiceLaPrueba).toBeUndefined()
    const t = comprobarHallazgos([{ revisor: 'GPT', hallazgos: [h({ problema: 'Esto rompe las pruebas' })] }], indice, rota)
    expect(t.validos[0].contradiceLaPrueba).toBeUndefined()
  })
})

describe('pedirRevision', () => {
  const ia = { modelo: {} as LanguageModel, nombre: 'GPT', precio: { entrada: 1, salida: 4 } }
  it('lee el JSON, cuenta fichas y coste', async () => {
    const r = await pedirRevision(ia, 'x', { generar: async () => ({ text: '```json\n{"hallazgos":[{"fichero":"a.ts","linea":"3","severidad":"crítica","problema":"p"}]}\n```', usage: { inputTokens: 1000, outputTokens: 500 } }) })
    expect(r.hallazgos).toEqual([{ fichero: 'a.ts', linea: 3, severidad: 'media', problema: 'p', porque: '', sugerencia: '' }])
    expect(r.coste).toBeCloseTo(0.003)
  })
  it('una respuesta sin JSON o un fallo no lanzan', async () => {
    expect((await pedirRevision(ia, 'x', { generar: async () => ({ text: 'todo bien' }) })).hallazgos).toBeNull()
    const r = await pedirRevision(ia, 'x', { generar: async () => { throw new Error('429 sin cuota') } })
    expect(r).toMatchObject({ hallazgos: null, error: '429 sin cuota' })
  })
})
