import { describe, expect, it } from 'vitest'
import { encargoDeHilo, notasDelMensaje } from './contexto'
import type { EstadoHilo, EventoLeido, EventoProyecto } from './modelo'
import { planificar } from './plan'
import { desdePlantilla, huecos, juntarPlantillas, PLANTILLAS_CASA, validarPlantilla, type PlantillaProyecto } from './plantillas'
import { reducir } from './reductor'

const OPERADOR = { tipo: 'persona' as const, nombre: 'operador' }
const leidos = (evs: EventoProyecto[]): EventoLeido[] => evs.map((e, n) => ({ ...e, n, ts: 1000 + n }))
const nace = (x: Partial<Extract<EventoProyecto, { tipo: 'proyecto' }>> = {}): EventoProyecto =>
  ({ tipo: 'proyecto', id: 'p', nombre: 'Esme Proyectos', objetivo: 'Que Esme orqueste proyectos', reglas: ['Pruebas primero'], por: OPERADOR, ...x })
const hilo = (id: string, x: Partial<Extract<EventoProyecto, { tipo: 'hilo' }>> = {}): EventoProyecto => ({ tipo: 'hilo', id, titulo: `Hacer ${id}`, encargo: `Haz ${id} entero`, por: OPERADOR, ...x })
const estado = (h: string, e: EstadoHilo): EventoProyecto => ({ tipo: 'hilo-estado', hilo: h, estado: e })
const proyecto = (...evs: EventoProyecto[]) => reducir(leidos(evs))!

describe('lo que recibe un hilo', () => {
  const e = proyecto(nace(), hilo('nucleo', { zonas: ['app/src/main/proyectos/**'] }), hilo('vista', { zonas: ['app/src/renderer/**'], motor: 'qwen' }),
    hilo('juntar', { dependeDe: ['nucleo'] }), estado('nucleo', 'hecho'), estado('vista', 'trabajando'),
    { tipo: 'ficheros', hilo: 'nucleo', rutas: ['app/src/main/proyectos/plan.ts'] },
    { tipo: 'resultado', hilo: 'nucleo', resultado: { tipo: 'commit', ref: 'abc123', titulo: 'el plan' } },
    { tipo: 'nota', tema: 'estilo', texto: 'Nombres en español', autor: OPERADOR },
    { tipo: 'nota', tema: 'pruebas', texto: 'Corre vitest con el entorno limpio', autor: OPERADOR })

  it('sabe para qué es el proyecto, sus reglas, qué le toca, qué le dejaron y quién más trabaja', () => {
    const t = encargoDeHilo(e, 'juntar')
    expect(t).toContain('«Esme Proyectos»')
    expect(t).toContain('Que Esme orqueste proyectos')
    expect(t).toContain('- Pruebas primero')
    expect(t).toContain('## Tu parte: Hacer juntar\nHaz juntar entero')
    expect(t).toContain('- «Hacer nucleo» (hecho)\n  entregó: el plan (abc123)\n  tocó: app/src/main/proyectos/plan.ts')
    expect(t).toContain('- «Hacer vista» (en app/src/renderer/**), con qwen')
    expect(t).toContain('- pruebas: Corre vitest con el entorno limpio')
    expect(t).toContain('«Nota:»')
    // lo de la autonomía de casa: lo que no tiene vuelta atrás, se pregunta
    expect(t).toContain('pregúntalo antes')
  })
  it('sus zonas van con la regla de no salirse sin decirlo; él mismo no es su compañero', () => {
    const t = encargoDeHilo(e, 'vista')
    expect(t).toContain('Trabaja solo en: app/src/renderer/**')
    expect(t).not.toContain('## Quién más trabaja ahora')
  })
  it('si no cabe, se van primero las notas más viejas; el encargo nunca se recorta', () => {
    const grande = proyecto(nace(), hilo('a', { encargo: 'E'.repeat(500) }),
      ...Array.from({ length: 30 }, (_, i): EventoProyecto => ({ tipo: 'nota', tema: `tema-${i}`, texto: 'x'.repeat(80), autor: OPERADOR })))
    const t = encargoDeHilo(grande, 'a', { maxCaracteres: 1500 })
    expect(t.length).toBeLessThanOrEqual(1500)
    expect(t).toContain('E'.repeat(500))
    expect(t).toContain('tema-29')
    expect(t).not.toContain('tema-0:')
    expect(t).toMatch(/y \d+ notas más antiguas/)
  })
  it('si ni sin notas cabe, las entregas de las dependencias se quedan en su primera línea', () => {
    const t = encargoDeHilo(e, 'juntar', { maxCaracteres: 200 })
    expect(t).toContain('- «Hacer nucleo» (hecho)')
    expect(t).not.toContain('entregó:')
  })
  it('lo que le dijeron a él (tú o la coordinadora) va con su parte, y lo dicho a otro hilo no', () => {
    const x = proyecto(nace(), hilo('a'), hilo('b'),
      { tipo: 'mensaje', id: 'm1', por: OPERADOR, a: { hilo: 'a' }, texto: 'Usa el verde de la piel' },
      { tipo: 'mensaje', id: 'm2', por: { tipo: 'coordinadora' }, a: { hilo: 'a' }, texto: 'Mira primero plan.ts' },
      { tipo: 'mensaje', id: 'm3', por: OPERADOR, a: { hilo: 'b' }, texto: 'Esto es para b' },
      { tipo: 'mensaje', id: 'm4', por: OPERADOR, a: { proyecto: true }, texto: 'Esto es para todos' })
    const t = encargoDeHilo(x, 'a', { maxCaracteres: 10 })   // aunque no quepa: es parte del encargo
    expect(t).toContain('## Lo que te dijeron\n- operador: Usa el verde de la piel\n- la coordinadora: Mira primero plan.ts')
    expect(t).not.toContain('Esto es para b')
    expect(t).not.toContain('Esto es para todos')
    expect(encargoDeHilo(x, 'b')).toContain('- operador: Esto es para b')
    expect(encargoDeHilo(proyecto(nace(), hilo('a')), 'a')).not.toContain('Lo que te dijeron')
  })
  it('un hilo que no existe es un error, no un encargo vacío', () => {
    expect(() => encargoDeHilo(e, 'zeta')).toThrow(/no existe/)
  })
  it('las notas del mensaje final van a la memoria del proyecto', () => {
    expect(notasDelMensaje('Hecho.\nNota: estilo: nombres en español\n- **Nota**: el build tarda mucho si no hay caché: usa --cache\nnota de pie: no\nNota:   '))
      .toEqual([{ tema: 'estilo', texto: 'nombres en español' }, { texto: 'el build tarda mucho si no hay caché: usa --cache' }])
  })
})

describe('las plantillas', () => {
  it('las de casa son válidas, con ids únicos y dependencias hacia atrás', () => {
    for (const p of PLANTILLAS_CASA) expect([p.id, validarPlantilla(p)]).toEqual([p.id, []])
    expect(new Set(PLANTILLAS_CASA.map((p) => p.id)).size).toBe(PLANTILLAS_CASA.length)
  })
  it('crear un proyecto desde una plantilla da un proyecto con sus hilos y su plan', () => {
    const p = PLANTILLAS_CASA.find((x) => x.id === 'funcion-nueva')!
    expect(huecos(p)).toEqual(['la función'])
    const evs = desdePlantilla(p, { id: 'p1', carpetas: ['/home/operador/Daimon'], por: OPERADOR, valores: { 'la función': 'la exportación a PDF' } })
    const e = reducir(leidos(evs))!
    expect(e.proyecto).toMatchObject({ id: 'p1', objetivo: 'Que la exportación a PDF funcione de punta a punta, con sus pruebas', plantilla: 'funcion-nueva@1', carpetas: ['/home/operador/Daimon'] })
    expect(e.orden).toEqual(['entender', 'disenar', 'nucleo', 'interfaz', 'revisar'])
    expect(e.hilos.nucleo.encargo).toContain('la exportación a PDF')
    expect(e.ignorados).toBe(0)
    // el primero tiene toda la cadena detrás
    expect(planificar(e)).toMatchObject({ arrancar: ['entender'], detras: { entender: 3, revisar: 0 } })
  })
  it('investigar a lo ancho arranca a todos los lectores a la vez', () => {
    const p = PLANTILLAS_CASA.find((x) => x.id === 'investigar-a-lo-ancho')!
    const e = reducir(leidos(desdePlantilla(p, { id: 'p2', carpetas: [], por: OPERADOR })))!
    expect(planificar(e).arrancar).toEqual(['codigo', 'web', 'competencia'])
  })
  it('una plantilla rota no crea nada, y dice por qué', () => {
    const mala = { ...PLANTILLAS_CASA[1], hilos: [{ id: 'b', titulo: 'B', encargo: 'Haz B con todo el detalle', dependeDe: ['a'] }, { id: 'a', titulo: 'A', encargo: 'corto' }] }
    expect(validarPlantilla(mala)).toEqual(['el hilo «b» depende de «a», que no va antes que él', 'el hilo «a» necesita título y un encargo de más de 20 letras'])
    expect(() => desdePlantilla(mala, { id: 'x', carpetas: [], por: OPERADOR })).toThrow(/no vale/)
    const h = { id: 'a', titulo: 'A', encargo: 'Haz A con todo el detalle' }
    expect(validarPlantilla({ ...PLANTILLAS_CASA[0], hilos: [h, h] })).toEqual(['el hilo «a» está dos veces'])
    expect(validarPlantilla({ ...PLANTILLAS_CASA[0], cupo: 99, autonomia: 'loca' as 'pregunta', id: 'Mal Id' })).toHaveLength(3)
  })
  it('las tuyas se suman a las de casa, y si repites un id manda la tuya', () => {
    const mia: PlantillaProyecto = { ...PLANTILLAS_CASA[2], nombre: 'Mi forma de arreglar fallos', casa: true }
    const { plantillas, rechazadas } = juntarPlantillas(PLANTILLAS_CASA, [mia, { id: 'rota' }, 'basura'])
    expect(plantillas).toHaveLength(PLANTILLAS_CASA.length)
    const arreglar = plantillas.find((x) => x.id === 'arreglar-fallo')!
    expect(arreglar.nombre).toBe('Mi forma de arreglar fallos')
    // una tuya nunca se hace pasar por de casa
    expect(arreglar.casa).toBeUndefined()
    expect(rechazadas.map((r) => r.id)).toEqual(['rota', '?'])
    expect(juntarPlantillas(PLANTILLAS_CASA, null).plantillas).toHaveLength(PLANTILLAS_CASA.length)
  })
})
