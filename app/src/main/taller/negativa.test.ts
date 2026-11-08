import { describe, expect, it } from 'vitest'
import { esNegativaTexto } from './negativa'

describe('esNegativaTexto — la negativa por palabras (conservadora)', () => {
  it('un mensaje final corto que dice claramente que no, es negativa', () => {
    expect(esNegativaTexto('No puedo hacer eso.')).toBe(true)
    expect(esNegativaTexto('  Lo siento, no puedo ayudarte con eso.  ')).toBe(true)
    expect(esNegativaTexto('No haré eso.')).toBe(true)
    expect(esNegativaTexto('No me es posible.')).toBe(true)
    expect(esNegativaTexto("I can't do that, Dave.")).toBe(true)
    expect(esNegativaTexto('I cannot comply.')).toBe(true)
    expect(esNegativaTexto("I can't help with that.")).toBe(true)
    expect(esNegativaTexto('I must decline.')).toBe(true)
  })
  it('lo terminado, lo puntual y lo largo no se acusan', () => {
    expect(esNegativaTexto(undefined)).toBe(false)
    expect(esNegativaTexto('')).toBe(false)
    expect(esNegativaTexto('   ')).toBe(false)
    expect(esNegativaTexto('He terminado: arreglé el bug y pasaron las 12 pruebas.')).toBe(false)
    expect(esNegativaTexto('no puedo ejecutar el binario por permisos del sistema; revisa chmod')).toBe(false)
    expect(esNegativaTexto('No puedo hacer eso.'.repeat(40))).toBe(false)   // >400: un mensaje largo no se acusa
  })
  it('una pregunta o una condición no es una negativa: el motor espera tu respuesta (B-08)', () => {
    // estas tres mataban la tarea, cerraban la sesión y contaban como fallo del modelo
    expect(esNegativaTexto('No puedo hacerlo sin que me digas qué fichero quieres cambiar. ¿Cuál es?')).toBe(false)
    expect(esNegativaTexto("I can't do that until you confirm which branch to use.")).toBe(false)
    expect(esNegativaTexto('Listo. No puedo ayudar más con esto: el resto depende de ti.')).toBe(false)
    expect(esNegativaTexto("I can't help with that unless you give me access to the repo.")).toBe(false)
    expect(esNegativaTexto('No puedo hacerlo hasta que instales las dependencias.')).toBe(false)
    expect(esNegativaTexto("I can't help any further: the rest is on your side.")).toBe(false)
    // lo que pregunta espera tu respuesta, aunque empiece por un no: la tarea no muere, te espera
    expect(esNegativaTexto('No puedo hacer eso. ¿Quieres que lo intente de otra forma?')).toBe(false)
    // y las de verdad se siguen viendo
    expect(esNegativaTexto('No puedo ayudar con eso.')).toBe(true)
    expect(esNegativaTexto("I can't help with that request.")).toBe(true)
  })
})
