// La mochila del motor propio: lo que Esme manda en CADA llamada al modelo antes de que nadie pida nada. Cada llamada la
// recarga, así que crece sin que se note y se paga siempre. Este tope no prohíbe crecer: obliga a decidirlo. Si una
// herramienta nueva o una instrucción lo merece, se sube aquí, en el mismo cambio y con su motivo.
import { asSchema } from 'ai'
import { describe, expect, it } from 'vitest'
import { herramientasDeCodigo } from './herramientas'
import { sistemaDe } from './sesion'

// En caracteres. El 12-nov-2026 eran 3.048: 1.028 de instrucciones y 2.020 de las seis herramientas (unas 0,9 mil fichas).
const TOPE = 4_000

describe('la mochila del motor propio', () => {
  it('las instrucciones y las herramientas de código no pasan del tope', async () => {
    const instrucciones = sistemaDe('/home/tu/proyecto', { mente: true, consulta: true })
    const herramientas: string[] = []
    for (const [nombre, h] of Object.entries(herramientasDeCodigo({ cwd: '/tmp', entorno: {}, pedirPermiso: async () => true })))
      herramientas.push(nombre + (h.description ?? '') + JSON.stringify(await asSchema(h.inputSchema).jsonSchema))
    // la medida mide de verdad: están las seis, y cada una con su esquema
    expect(herramientas).toHaveLength(6)
    expect(herramientas.find((x) => x.startsWith('editar'))).toContain('"viejo"')
    const total = instrucciones.length + herramientas.join('').length
    expect(total).toBeGreaterThan(2_000)
    expect(total, `la mochila pesa ${total} caracteres`).toBeLessThanOrEqual(TOPE)
  })
})
