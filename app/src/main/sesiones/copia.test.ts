// Esta carpeta es una copia del kit (core/sesiones/ de Shiuglen/esme-platform), y una copia que alguien retoca a mano
// deja de ser el contrato sin que nadie lo note: el chat apuntaría registros que el kit no reproduce igual. Por eso cada
// fichero tiene que ser, byte a byte, el del kit en su commit, salvo su cabecera y la extensión de sus import.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const COMMIT = '081b573'
// sha256 de cada fichero tal como está en el kit, en ese commit
const DEL_KIT: Record<string, string> = {
  'registro.ts': '9d18e2bb3ecdefb146d56e4836a0f6673a12025a51e0f52bc53986f6546383d9',
  'fichero.ts': '0e3c57d78f7d3f6b5caf2bc66b21dd66bd015e55ba3e00272f4cbc17915b760b',
  'compactar.ts': '492007c8ab70f5b707df86f98bfa3dd5a285d1416b96a33fdebb13f9c3c9091e',
  'hilo.ts': '9abc956c2ff97c04acc70b713bc65ac43027f53350947b15bd267ab049f384a2',
}

const aqui = import.meta.dirname
const CABECERA = 3

/** El fichero tal como estaba en el kit: sin la cabecera de la copia y con sus import como allí. */
const comoEnElKit = (texto: string) =>
  texto.split('\n').slice(CABECERA).join('\n').replace(/from "(\.\/[^"]+)"/g, 'from "$1.ts"')

describe('la copia de las sesiones del kit', () => {
  it('son los ficheros del kit, ni uno más ni uno menos', () => {
    const copiados = readdirSync(aqui).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).sort()
    expect(copiados).toEqual(Object.keys(DEL_KIT).sort())
  })

  for (const [f, sha] of Object.entries(DEL_KIT)) {
    it(`${f} es el del kit (commit ${COMMIT}), salvo la extensión de sus import`, () => {
      const texto = readFileSync(join(aqui, f), 'utf8')
      expect(texto.split('\n')[0]).toContain(`core/sesiones/${f} (commit ${COMMIT})`)
      const visto = createHash('sha256').update(comoEnElKit(texto)).digest('hex')
      expect(visto, `${f} no es el del kit: se cambia allí y se vuelve a copiar, no aquí`).toBe(sha)
    })
  }
})
