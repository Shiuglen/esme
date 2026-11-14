import { describe, expect, it } from 'vitest'
import { transcriptorDeVoz } from './oido'

describe('el oído de las notas de voz es el de la voz', () => {
  it('pasa el audio tal cual y devuelve lo oído', async () => {
    const vistos: Uint8Array[] = []
    const oir = transcriptorDeVoz(async (a) => { vistos.push(a); return { ok: true, texto: 'haz un juego de cartas', local: true } })
    const audio = new Uint8Array([0x4f, 0x67, 0x67, 0x53])
    expect(await oir(audio, { formato: 'ogg' })).toEqual({ texto: 'haz un juego de cartas' })
    expect(vistos).toEqual([audio])
  })

  it('si la voz no puede oír, su frase llega al chat (no un «undefined»)', async () => {
    const frase = 'El oído de tu ordenador solo lee WAV y esta nota es OGG; para convertirla hace falta ffmpeg. En modo local no se manda fuera.'
    const oir = transcriptorDeVoz(async () => ({ ok: false, error: frase }))
    await expect(oir(new Uint8Array([1]), { formato: 'ogg' })).rejects.toThrow(frase)
  })
})
