import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PIEL_BASE } from './piel'

// La piel de casa no puede depender de una carga a demanda: si su letra no está en el primer pintado, la app arranca en
// Times. Esta prueba lee las dos fuentes (el cargador a demanda y la entrada de la app) y exige que las letras de la piel
// de casa se importen de forma estática en main.tsx.
const cargas = readFileSync(join(__dirname, 'vestir.ts'), 'utf8')
const entrada = readFileSync(join(__dirname, '..', 'main.tsx'), 'utf8')
const paquetesDe = (id: string) => [...(cargas.match(new RegExp(`^\\s*${id}: \\(\\) => (.*)$`, 'm'))?.[1] ?? '').matchAll(/import\('([^']+)'\)/g)].map((m) => m[1])

describe('las letras de la piel de casa', () => {
  it('se importan en la entrada de la app, no solo a demanda', () => {
    for (const id of new Set([PIEL_BASE.letra.titulos, PIEL_BASE.letra.texto])) {
      const paquetes = paquetesDe(id)
      expect(paquetes.length, `la letra «${id}» no tiene cargador`).toBeGreaterThan(0)
      for (const p of paquetes) expect(entrada, `falta import '${p}' en main.tsx`).toContain(`import '${p}'`)
    }
  })
})
