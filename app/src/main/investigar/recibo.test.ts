import { describe, expect, it } from 'vitest'
import { cifrasVacias } from './cifras'
import { UMBRAL_COMPROBADAS, reciboDe, reciboDeRecomprobacion } from './recibo'

const buena = cifrasVacias({ fuentes: 4, dominios: 3, afirmaciones: 10, comprobadas: 8, descartadas: 2, citasEnInforme: 8, frases: 8 })

describe('el recibo de una investigación', () => {
  it('verificado: todas las citas resuelven y pasó bastante', () => {
    const r = reciboDe(buena)
    expect(r.estado).toBe('verificado')
    expect(r.frase).toContain('8 de 10 afirmaciones (80 %)')
  })
  it('una sola [n] rota es un fallo, aunque lo demás esté perfecto', () => {
    expect(reciboDe({ ...buena, citasRotas: 1 }).estado).toBe('falla')
  })
  it('justo en el umbral pasa; por debajo, no se da por comprobado', () => {
    const n = Math.round(UMBRAL_COMPROBADAS * 10)
    expect(reciboDe({ ...buena, comprobadas: n }).estado).toBe('verificado')
    expect(reciboDe({ ...buena, comprobadas: n - 1 }).estado).toBe('sin-pruebas')
  })
  it('demasiadas frases sin fuente: sin pruebas', () => {
    expect(reciboDe({ ...buena, frases: 10, frasesSinFuente: 2 }).estado).toBe('verificado')
    expect(reciboDe({ ...buena, frases: 10, frasesSinFuente: 3 }).estado).toBe('sin-pruebas')
  })
  it('sin citas en el informe, sin pruebas; sin nada comprobado, fallo; sin afirmaciones, texto', () => {
    expect(reciboDe({ ...buena, citasEnInforme: 0 }).estado).toBe('sin-pruebas')
    expect(reciboDe({ ...buena, comprobadas: 0 }).estado).toBe('falla')
    expect(reciboDe(cifrasVacias({ fuentes: 2 })).estado).toBe('texto')
    expect(reciboDe(cifrasVacias()).frase).toContain('No se pudo leer ninguna fuente')
  })
  it('dice el contraste y las contradicciones', () => {
    const r = reciboDe({ ...buena, contradicciones: 1, contraste: { hecho: true, con: 'Mistral', apoya: 8, noBasta: 0, contradice: 0, sinRespuesta: 0 } })
    expect(r.frase).toContain('Otra IA (Mistral)')
    expect(r.frase).toContain('1 contradicción')
  })
})

describe('el recibo de volver a mirar', () => {
  it('sigue verificado solo si siguen todas', () => {
    expect(reciboDeRecomprobacion({ siguen: 3, cambiaron: 0, muertas: 0, citasRotas: 0 }).estado).toBe('verificado')
    const r = reciboDeRecomprobacion({ siguen: 1, cambiaron: 1, muertas: 1, citasRotas: 0 })
    expect(r.estado).toBe('falla')
    expect(r.frase).toBe('1 de 3 citas siguen en su fuente; 1 ya no está en su página (cambió) y 1 tiene el enlace caído.')
    expect(reciboDeRecomprobacion({ siguen: 3, cambiaron: 0, muertas: 0, citasRotas: 1 }).estado).toBe('falla')
    expect(reciboDeRecomprobacion({ siguen: 2, cambiaron: 1, muertas: 0, citasRotas: 0 }).estado).toBe('falla')
    expect(reciboDeRecomprobacion({ siguen: 0, cambiaron: 0, muertas: 0, citasRotas: 0 }).estado).toBe('texto')
  })
})
