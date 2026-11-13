import { describe, expect, it } from 'vitest'
import { aprendizajeDe, CIERRE_APRENDIZAJE, FUENTE_TALLER, fuenteDeTarea, leccionDe, quitarAprendizaje } from './aprendizaje'

// V1.md, paso 5 del bucle: cada tarea termina con lo que aprendió («Aprendí: …», con Deshacer).
describe('la línea «Aprendí: …» del motor', () => {
  it('se lee de la última línea que empieza por «Aprendí:», con o sin negrita, viñeta o tilde', () => {
    expect(aprendizajeDe('Hecho: dejé el plan en plan.md.\n\nAprendí: prefieres los planes en cinco pasos.')).toBe('prefieres los planes en cinco pasos.')
    expect(aprendizajeDe('Listo.\n**Aprendí:** el proyecto usa pnpm, no npm.')).toBe('el proyecto usa pnpm, no npm.')
    expect(aprendizajeDe('Listo.\n- **Aprendí**: las pruebas se lanzan con `make test`.')).toBe('las pruebas se lanzan con `make test`.')
    expect(aprendizajeDe('Listo.\n> Aprendi: la rama buena es main.')).toBe('la rama buena es main.')
    expect(aprendizajeDe('Aprendí: uno que no vale.\nY luego más.\nAprendí: el último manda.')).toBe('el último manda.')
  })
  // Hechos con tiempo (daimon/hechos.py): el tema es la casilla. Lo nuevo de una casilla sustituye a lo viejo.
  it('con su tema entre paréntesis, la lección lleva su casilla', () => {
    expect(leccionDe('Listo.\n\nAprendí (gestor de paquetes): aquí se instala con pnpm.')).toEqual({ leccion: 'aquí se instala con pnpm.', tema: 'gestor de paquetes' })
    expect(leccionDe('Listo.\n**Aprendí (rama principal):** la rama buena es main.')).toEqual({ leccion: 'la rama buena es main.', tema: 'rama principal' })
    expect(leccionDe('- **Aprendí** («pruebas»): se lanzan con `make test`.')).toEqual({ leccion: 'se lanzan con `make test`.', tema: 'pruebas' })
    expect(aprendizajeDe('Aprendi (estilo): prefieres respuestas cortas.')).toBe('prefieres respuestas cortas.')
    expect(quitarAprendizaje('Hecho.\n\nAprendí (estilo): prefieres respuestas cortas.')).toBe('Hecho.')
  })
  it('sin tema, o con uno que no dice nada, la lección va sin casilla (y nunca se pierde por eso)', () => {
    expect(leccionDe('Aprendí: prefieres los planes en cinco pasos.')).toEqual({ leccion: 'prefieres los planes en cinco pasos.' })
    for (const vacio of ['tema', 'general', ' ', '—', 'x'.repeat(61)]) {
      expect(leccionDe(`Aprendí (${vacio}): prefieres los planes en cinco pasos.`), vacio).toEqual({ leccion: 'prefieres los planes en cinco pasos.' })
    }
    expect(leccionDe('Aprendí (gestor): nada nuevo.')).toBeNull()
    expect(leccionDe('Lo que aprendí (hoy): mucho de todo esto')).toBeNull()        // no empieza la línea por «Aprendí»
  })
  it('lo que se le pide al motor nombra el tema y sigue prohibiendo los secretos', () => {
    expect(CIERRE_APRENDIZAJE).toContain('«Aprendí (tema):»')
    expect(CIERRE_APRENDIZAJE).toMatch(/claves, contraseñas/)
  })
  it('sin la línea, o con algo que no es una lección, no hay nada que aprender', () => {
    for (const t of ['', 'He terminado.', 'Aprendí mucho con este proyecto.', 'Lo que aprendí: nada', 'Aprendí: nada nuevo.', 'Aprendí: ninguna lección.', 'Aprendí: no.', 'Aprendí: —', 'Aprendí: ok', `Aprendí: ${'x'.repeat(301)}`]) {
      expect(aprendizajeDe(t), t).toBeNull()
    }
  })
  it('lo aprendido va en una línea limpia: sin negritas sueltas ni espacios de más', () => {
    expect(aprendizajeDe('Aprendí:   tu jefa   se llama Marta.**  ')).toBe('tu jefa se llama Marta.')
  })
  it('la respuesta que se enseña no repite la línea: se quita la que se leyó, y nada más', () => {
    expect(quitarAprendizaje('Hecho: dejé el plan.\n\nAprendí: prefieres cinco pasos.\n')).toBe('Hecho: dejé el plan.')
    expect(quitarAprendizaje('Listo.\n**Aprendí:** usa pnpm.')).toBe('Listo.')
    expect(quitarAprendizaje('Aprendí mucho, gracias.')).toBe('Aprendí mucho, gracias.')
    expect(quitarAprendizaje('Aprendí: nada nuevo.')).toBe('Aprendí: nada nuevo.')   // si no se lee como lección, se queda
    expect(quitarAprendizaje('Aprendí: la primera lección.\nY más.\nAprendí: la segunda lección.')).toBe('Aprendí: la primera lección.\nY más.')
    expect(quitarAprendizaje('Hecho.\n\n---\n\nAprendí: prefieres cinco pasos.')).toBe('Hecho.')   // y la raya que la separaba
  })
})

describe('lo que se le pide al motor y de dónde viene lo aprendido', () => {
  it('se le pide una sola línea, solo si aprendió algo duradero, y nunca secretos', () => {
    expect(CIERRE_APRENDIZAJE).toMatch(/«Aprendí \(tema\):»/)
    expect(CIERRE_APRENDIZAJE).toMatch(/su mismo tema/)
    expect(CIERRE_APRENDIZAJE).toMatch(/una sola línea/)
    expect(CIERRE_APRENDIZAJE).toMatch(/[Ss]i no.*no la pongas/)
    expect(CIERRE_APRENDIZAJE).toMatch(/claves|contraseñas/)
    // lo que el motor diga en esa línea se lee después: la frase de ejemplo no puede leerse como lección
    expect(aprendizajeDe(CIERRE_APRENDIZAJE)).toBeNull()
  })
  it('la fuente dice la tarea y el motor que lo escribió, y la mente la reconoce', () => {
    expect(fuenteDeTarea('k3j9x2ab', 'claude-code')).toBe('taller:k3j9x2ab:claude-code')
    expect(FUENTE_TALLER.test('taller:k3j9x2ab:claude-code')).toBe(true)
    for (const f of ['mcp', 'taller:', 'taller:k3j9x2ab', 'taller:K3J:claude', 'taller:k3j9x2ab:claude code', 'user', 'taller:k3j9x2ab:claude-code:extra']) expect(FUENTE_TALLER.test(f), f).toBe(false)
  })
})
