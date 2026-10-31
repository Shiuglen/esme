import { describe, expect, it } from 'vitest'
import { leerPropuesta, promptPropuesta } from './plantilla-propuesta'

const BUENA = {
  name: 'Estudio de arquitectura', description: 'Para arquitectas que llevan obras, planos y licencias con sus plazos.',
  caracter: { letra: 'editorial', densidad: 'comoda', vocabulario: { hoy: 'En la obra', tarea: 'obra', tareas: 'obras' },
    equipo: [{ id: 'delineante', nombre: 'Delineante', rol: 'prepara los planos', caracter: 'preciso, cota cada medida' },
      { id: 'tramites', nombre: 'Trámites', rol: 'lleva las licencias', caracter: 'constante, no deja caducar nada' }] },
  oficio: { secciones: [{ id: 'hoy', nombre: 'En la obra' }, { id: 'obras', nombre: 'Obras', vista: 'esme.tareas', filtro: 'etiqueta:obra' },
    { id: 'licencias', nombre: 'Licencias', vista: 'esme.tareas', filtro: 'etiqueta:licencia' }], ordenes: ['memoria-obra', 'licencia'] },
  tareas: [
    { id: 'memoria-obra', title: 'Memoria de una obra', prompt: 'Redacta la memoria descriptiva de la obra {{obra}}.', inputs: [{ key: 'obra', description: 'qué obra', type: 'text' }] },
    { id: 'licencia', title: 'Revisar una licencia', prompt: 'Revisa el estado de la licencia de {{obra}} y sus plazos.', inputs: [{ key: 'obra', description: 'qué obra', type: 'text' }] }],
  comandos: [{ id: 'memoria-obra', title: 'Memoria de una obra', task: 'memoria-obra' }, { id: 'licencia', title: 'Revisar una licencia', task: 'licencia' }],
  etiquetas: { 'memoria-obra': ['obra'], licencia: ['licencia'] },
  success: { task: 'Prepara una tabla con las fases habituales de una obra (proyecto, licencia, ejecución, fin de obra) y la documentación que pide cada una.' },
}

describe('crear una plantilla hablando: lo que Esme debe devolver', () => {
  it('el prompt pide un JSON y lleva lo que dijo la persona', () => {
    const p = promptPropuesta('soy arquitecta, llevo obras')
    expect(p).toMatch(/JSON/)
    expect(p).toContain('soy arquitecta, llevo obras')
    expect(p).toMatch(/success/)
  })
  it('una propuesta buena se lee como una plantilla de casa válida', () => {
    const r = leerPropuesta(JSON.stringify(BUENA), 'ana')
    expect(r.ok, r.ok ? '' : r.problemas.join('\n')).toBe(true)
    if (r.ok) {
      expect(r.plantilla.id).toMatch(/^esme\.ana\.estudio-de-arquitectura$/)
      expect(r.plantilla.name).toBe('Estudio de arquitectura')
      expect(r.plantilla.oficio.secciones.map((s) => s.id)).toEqual(['hoy', 'obras', 'licencias'])
      expect(r.plantilla.caracter.equipo.map((m) => m.nombre)).toEqual(['Delineante', 'Trámites'])
      expect(r.plantilla.contributes.commands).toHaveLength(2)
      // las etiquetas de la propuesta (por comando) caen como tags de la tarea que lanza ese comando
      expect(r.plantilla.contributes.tasks.find((t) => t.id === 'memoria-obra')?.tags).toEqual(['obra'])
      expect(r.plantilla.recuerdos).toEqual([])
    }
  })
  it('el modelo acepta el JSON dentro de una valla de código (```json … ```)', () => {
    const r = leerPropuesta('Aquí tienes:\n```json\n' + JSON.stringify(BUENA) + '\n```\n¡Listo!', 'ana')
    expect(r.ok).toBe(true)
  })
  it('lo que no es JSON, o es un JSON que no es objeto, se avisa (nunca se aplica a medias)', () => {
    for (const mal of ['no es json', '[]', '42', '']) { const r = leerPropuesta(mal, 'ana'); expect(r.ok).toBe(false) }
  })
  it('una propuesta inválida no se aplica: dice cada cosa que está mal', () => {
    const mala = { ...BUENA, oficio: { ...BUENA.oficio, secciones: [{ id: 'obras', nombre: 'Obras', vista: 'esme.inventada' }] } }
    const r = leerPropuesta(JSON.stringify(mala), 'ana')
    expect(r.ok).toBe(false)
    if (!r.ok) { expect(r.problemas.length).toBeGreaterThan(0); expect(r.problemas.join(' ')).toMatch(/hoy|vista/) }
  })
  it('una orden de la propuesta que no es una tarea válida se rechaza', () => {
    const mala = { ...BUENA, tareas: [{ id: 'memoria-obra', title: 'X', prompt: 'sin hueco', inputs: [{ key: 'obra', description: 'q', type: 'text' }] }, BUENA.tareas[1]] }
    const r = leerPropuesta(JSON.stringify(mala), 'ana')
    expect(r.ok).toBe(false)
  })
  it('una success.task con un hueco por rellenar no vale', () => {
    expect(leerPropuesta(JSON.stringify({ ...BUENA, success: { task: 'Redacta el escrito del expediente {{numero}} con nuestra plantilla.' } }), 'ana').ok).toBe(false)
  })
  it('un carácter inválido en la propuesta (una letra que no existe) no vale', () => {
    expect(leerPropuesta(JSON.stringify({ ...BUENA, caracter: { ...BUENA.caracter, letra: 'gotica' } }), 'ana').ok).toBe(false)
  })
  it('con una llave suelta antes de la valla, manda el JSON de la valla (no el primer {…})', () => {
    const r = leerPropuesta('Usa {tu plantilla} así:\n```json\n' + JSON.stringify(BUENA) + '\n```', 'ana')
    expect(r.ok, r.ok ? '' : r.problemas.join('\n')).toBe(true)
  })
  it('sin nombre o sin success.task con sustancia, no vale', () => {
    expect(leerPropuesta(JSON.stringify({ ...BUENA, name: '' }), 'ana').ok).toBe(false)
    expect(leerPropuesta(JSON.stringify({ ...BUENA, success: { task: 'corta' } }), 'ana').ok).toBe(false)
  })
})
