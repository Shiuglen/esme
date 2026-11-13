import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { guardarPreferencias, leerPreferencias, preferenciasValidas, viajaEnConversacion } from './preferencias'

describe('preferencias de investigar', () => {
  it('apagada de serie; lo que no vale se ignora', () => {
    expect(preferenciasValidas(null)).toEqual({ enConversacion: false, enTareas: false })
    expect(preferenciasValidas({ enConversacion: 'sí', enTareas: true })).toEqual({ enConversacion: false, enTareas: true })
  })
  it('se guarda y se lee', async () => {
    const d = await mkdtemp(join(tmpdir(), 'pref-inv-'))
    const f = join(d, 'investigar.json')
    expect(await leerPreferencias(f)).toEqual({ enConversacion: false, enTareas: false })
    await guardarPreferencias(f, { enConversacion: true })
    expect(await guardarPreferencias(f, { enTareas: true })).toEqual({ enConversacion: true, enTareas: true })
    await rm(d, { recursive: true, force: true })
  })
  it('viaja solo si la encendiste o el mensaje lo pide', () => {
    const apagada = { enConversacion: false, enTareas: false }
    expect(viajaEnConversacion(apagada, '¿Qué tiempo hace?')).toBe(false)
    expect(viajaEnConversacion(apagada, 'Investiga qué dice la ley nueva')).toBe(true)
    expect(viajaEnConversacion(apagada, 'haz un deep research de esto')).toBe(true)
    expect(viajaEnConversacion({ ...apagada, enConversacion: true }, 'hola')).toBe(true)
  })
})
