// Los agentes de la Tienda y los motores del registro tienen que ser lo MISMO, por id.
//
// Si un agente de la Tienda no está en el registro de ACP, «Usar en el Taller» elige un motor que no
// existe y la tarea no arranca: un botón que no hace nada, que es peor que no tenerlo. Este test lo
// avisa ANTES de que se publique el catálogo.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { AGENTES_TIENDA } from '../../renderer/tinta/agentes-tienda'

const RAIZ = resolve(import.meta.dirname, '..', '..', '..')

describe('los agentes de la Tienda son motores que existen', () => {
  // el espejo embebido del registro: es lo que la app usa cuando no hay red
  const espejo = readFileSync(join(RAIZ, 'src', 'main', 'motores', 'catalogo-registry.ts'), 'utf8')
  const idsDelRegistro = [...espejo.matchAll(/"id": "([^"]+)"/g)].map((m) => m[1])

  it('cada agente de la Tienda está en el registro de ACP (con su id exacto)', () => {
    const huerfanos = AGENTES_TIENDA.filter((a) => !idsDelRegistro.includes(a.id)).map((a) => a.id)
    expect(huerfanos, `agentes que el Taller no podría lanzar: ${huerfanos.join(', ')}`).toEqual([])
  })

  it('ningún agente repite id (la Tienda no puede enseñar dos veces lo mismo)', () => {
    const ids = AGENTES_TIENDA.map((a) => a.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
