import { describe, expect, it } from 'vitest'
import { fichaEpisodio, veredictoDe, type TareaParaEpisodio } from './episodio'
import type { Decision } from './resultados'

const d = (que: Decision['que'], o: Partial<Decision> = {}): Decision => ({ que, cuando: 1, turno: 1, ante: 'verificado', ...o })
const tarea = (o: Partial<TareaParaEpisodio> = {}): TareaParaEpisodio => ({
  id: 'k3j9x2ab', titulo: 'Arregla el icono del instalador', carpeta: '/home/yo/tienda', motor: 'claude-code', motorNombre: 'Claude',
  modelo: 'claude-haiku', estado: 'lista', turnos: 2, fin: 1_700_000_000_000, cambios: { ficheros: 3 },
  recibo: { estado: 'verificado', prueba: 'npm test' }, ...o })

describe('el episodio de una tarea', () => {
  it('lo que te quedas: aplicada, con su recibo y su prueba', () => {
    expect(fichaEpisodio(tarea({ aplicada: { modo: 'carpeta' }, decisiones: [d('aceptar', { modo: 'carpeta' })] }))).toEqual({
      tarea: 'k3j9x2ab', titulo: 'Arregla el icono del instalador', carpeta: '/home/yo/tienda', motor: 'claude-code', motor_nombre: 'Claude',
      modelo: 'claude-haiku', veredicto: 'te-lo-quedaste', recibo: 'verificado', prueba: 'npm test', correcciones: [], ficheros: 3, turnos: 2,
      fin: 1_700_000_000_000 })
  })
  it('el veredicto es lo último que decidiste: deshacer retira el sí, y descartar es un no', () => {
    expect(veredictoDe({ decisiones: [d('aceptar'), d('deshacer')] })).toBe('retirado')
    expect(veredictoDe({ decisiones: [d('aceptar'), d('deshacer'), d('descartar')] })).toBe('descartada')
    expect(veredictoDe({ decisiones: [d('descartar', { sinCulpa: true })] })).toBeNull()
    expect(veredictoDe({ decisiones: [d('corregir', { texto: 'x' }), d('volver')] })).toBeNull()
    expect(veredictoDe({ decisiones: [d('deshacer'), d('aceptar')] })).toBe('te-lo-quedaste')
    expect(veredictoDe({ decisiones: [d('aceptar'), d('deshacer'), d('descartar', { sinCulpa: true })] })).toBe('retirado')
    // se lee de lo apuntado, no de cómo esté la tarea en ese instante: al deshacer, «aplicada» aún no se ha quitado
    expect(veredictoDe({ aplicada: {}, decisiones: [d('aceptar'), d('deshacer')] })).toBe('retirado')
    // una tarea aplicada antes de que hubiera decisiones también te la quedaste
    expect(veredictoDe({ aplicada: {} })).toBe('te-lo-quedaste')
    expect(veredictoDe({})).toBeNull()
  })
  it('lo que corregiste viaja con tus palabras: las tres últimas', () => {
    const f = fichaEpisodio(tarea({ decisiones: [d('corregir', { texto: 'uno' }), d('corregir', { texto: 'dos' }), d('volver'),
      d('corregir', { texto: '  tres ' }), d('corregir'), d('corregir', { texto: 'cuatro' })] }))
    expect(f?.veredicto).toBeNull()
    expect(f?.correcciones).toEqual(['dos', 'tres', 'cuatro'])
  })
  it('sin nada dicho por ti no hay episodio', () => {
    expect(fichaEpisodio(tarea())).toBeNull()
    expect(fichaEpisodio(tarea({ decisiones: [d('volver')] }))).toBeNull()
    expect(fichaEpisodio(tarea({ decisiones: [d('descartar', { sinCulpa: true })] }))).toBeNull()
    expect(fichaEpisodio(tarea({ turnos: 0, decisiones: [d('descartar')] }))).toBeNull()
    expect(fichaEpisodio(tarea({ titulo: '  ', decisiones: [d('descartar')] }))).toBeNull()
  })
  it('descartar sin culpa una que corregiste sí cuenta lo que le dijiste, sin llamarlo un no', () => {
    const f = fichaEpisodio(tarea({ decisiones: [d('corregir', { texto: 'no toques los tests' }), d('descartar', { sinCulpa: true })] }))
    expect(f).toMatchObject({ veredicto: null, correcciones: ['no toques los tests'] })
  })
  it('ni el consejo ni el hilo de un proyecto: ahí no decides tú', () => {
    const dec = [d('descartar')]
    expect(fichaEpisodio(tarea({ arena: 'consejo:abc', decisiones: dec }))).toBeNull()
    expect(fichaEpisodio(tarea({ etiquetas: ['consejo'], decisiones: dec }))).toBeNull()
    expect(fichaEpisodio(tarea({ origen: 'proyecto', decisiones: dec }))).toBeNull()
    expect(fichaEpisodio(tarea({ arena: 'futuros:abc', decisiones: dec }))?.veredicto).toBe('descartada')
  })
  it('un relevo es la misma petición: el título va sin «· sigue …»', () => {
    expect(fichaEpisodio(tarea({ titulo: 'Arregla el icono · sigue Qwen Code · sigue Codex', relevoDe: 'aaaa1111', decisiones: [d('descartar')] }))?.titulo).toBe('Arregla el icono')
    // solo si es un relevo: un título tuyo que acabe así se queda como lo escribiste
    expect(fichaEpisodio(tarea({ titulo: 'Guía · sigue el plan', decisiones: [d('descartar')] }))?.titulo).toBe('Guía · sigue el plan')
  })
  it('en error o parada lo dice, aunque su último recibo fuera bueno; sin recibo, es texto', () => {
    expect(fichaEpisodio(tarea({ estado: 'error', decisiones: [d('descartar')] }))?.recibo).toBe('error')
    expect(fichaEpisodio(tarea({ estado: 'parada', decisiones: [d('descartar')] }))?.recibo).toBe('parada')
    const f = fichaEpisodio(tarea({ recibo: undefined, cambios: null, fin: undefined, decisiones: [d('descartar')] }))
    expect(f).toMatchObject({ recibo: 'texto', ficheros: 0, fin: null })
    expect(f).not.toHaveProperty('prueba')
  })
})
