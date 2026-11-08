import { describe, expect, it } from 'vitest'
import { faltanProgramas, MAX_PROGRAMAS } from './detectar-equipo'

const which = (hay: string[]) => async (bin: string) => (hay.includes(bin) ? `/usr/bin/${bin}` : null)

describe('los programas que faltan en este equipo', () => {
  it('dice cuáles no están, en su orden', async () => {
    expect(await faltanProgramas(['node', 'git', 'uv'], which(['git']))).toEqual(['node', 'uv'])
  })

  it('si están todos, no falta ninguno', async () => {
    expect(await faltanProgramas(['node', 'git'], which(['node', 'git']))).toEqual([])
  })

  it('no acepta rutas, nada que el shell interprete ni listas que no son listas', async () => {
    const nunca = async () => { throw new Error('no debería buscar nada') }
    expect(await faltanProgramas(['../node'], nunca)).toBeNull()
    expect(await faltanProgramas(['/usr/bin/node'], nunca)).toBeNull()
    expect(await faltanProgramas(['node; rm -rf ~'], nunca)).toBeNull()
    expect(await faltanProgramas(['-rf'], nunca)).toBeNull()
    expect(await faltanProgramas('node', nunca)).toBeNull()
    expect(await faltanProgramas([1], nunca)).toBeNull()
  })

  it('no busca listas enormes', async () => {
    const nunca = async () => { throw new Error('no debería buscar nada') }
    expect(await faltanProgramas(Array.from({ length: MAX_PROGRAMAS + 1 }, (_, i) => `p${i}`), nunca)).toBeNull()
    expect(await faltanProgramas(Array.from({ length: MAX_PROGRAMAS }, (_, i) => `p${i}`), which([]))).toHaveLength(MAX_PROGRAMAS)
  })
})
