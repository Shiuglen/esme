import { describe, expect, it } from 'vitest'
import { PIEL_BASE } from '../tinta/piel'
import { CARACTER_ESME, conCapa, leerCaracter, PALABRAS, palabra, palabraDeCasa, pielDelOficio } from './caracter-oficio'

describe('la plantilla lo transforma todo: letra, densidad, movimiento, sonido, vocabulario y equipo', () => {
  it('sin carácter, el de Esme; lo que no vale se quita con su motivo y el resto se queda', () => {
    expect(leerCaracter(undefined)).toEqual({ caracter: CARACTER_ESME, errores: [] })
    const r = leerCaracter({ letra: 'gotica', densidad: 'compacta', movimiento: 'loco', vocabulario: { tarea: 'expediente', inventada: 'x', hoy: '' } })
    expect(r.caracter).toMatchObject({ letra: CARACTER_ESME.letra, densidad: 'compacta', movimiento: CARACTER_ESME.movimiento, vocabulario: { tarea: 'expediente' } })
    expect(r.errores).toEqual(['caracter.letra: «gotica» no es una letra (editorial, tecnica o mixta)', 'caracter.movimiento: «loco» no es un movimiento (sobrio o vivo)',
      'caracter.vocabulario: «inventada» no es una palabra que la app sepa cambiar', 'caracter.vocabulario.hoy: de 1 a 32 caracteres'])
  })
  it('el sonido es una costura: apagado por defecto, y una paleta solo si la trae la plantilla', () => {
    expect(CARACTER_ESME.sonido).toEqual({ paleta: null })
    expect(leerCaracter({ sonido: { paleta: 'madera' } }).caracter.sonido).toEqual({ paleta: 'madera' })
    expect(leerCaracter({ sonido: { paleta: 'Mal Nombre' } }).errores).toEqual(['caracter.sonido.paleta: un nombre en kebab-case'])
  })
  it('el equipo trae nombre, rol y carácter, y cada uno tiene que decirlos', () => {
    const r = leerCaracter({ equipo: [{ id: 'pasante', nombre: 'Lucía', rol: 'busca jurisprudencia', caracter: 'meticulosa, cita siempre la fuente' }, { id: 'x', nombre: '' }] })
    expect(r.caracter.equipo).toEqual([{ id: 'pasante', nombre: 'Lucía', rol: 'busca jurisprudencia', caracter: 'meticulosa, cita siempre la fuente' }])
    const dup = leerCaracter({ equipo: [{ id: 'a', nombre: 'Uno', rol: 'x', caracter: 'y' }, { id: 'a', nombre: 'Dos', rol: 'x', caracter: 'y' }] })
    expect(dup.caracter.equipo.map((m) => m.nombre)).toEqual(['Uno'])
    expect(leerCaracter({ equipo: [{ id: 'a', nombre: 'A', rol: 'x'.repeat(61), caracter: 'y' }] }).caracter.equipo).toEqual([])
    expect(r.errores).toEqual(['caracter.equipo[1]: un miembro lleva id (kebab-case), nombre, rol y carácter'])
  })
  it('las palabras del oficio: cada una con su plural, y si la plantilla no la cambia, la de Esme', () => {
    const c = leerCaracter({ vocabulario: { tarea: 'expediente', tareas: 'expedientes', hoy: 'Juzgado de guardia' } }).caracter
    expect(palabra(c, 'tarea')).toBe('expediente')
    expect(palabra(c, 'tareas')).toBe('expedientes')
    expect(palabra(c, 'hoy')).toBe('Juzgado de guardia')
    expect(palabra(c, 'equipo')).toBe('Tus agentes')
    expect(palabra(CARACTER_ESME, 'tarea')).toBe('tarea')
  })
})

describe('la capa del usuario: cambia, quita o añade cualquier parte sin tocar la original', () => {
  const original = leerCaracter({ letra: 'editorial', densidad: 'amplia', vocabulario: { tarea: 'expediente' },
    equipo: [{ id: 'pasante', nombre: 'Lucía', rol: 'busca', caracter: 'meticulosa' }, { id: 'agenda', nombre: 'Agenda', rol: 'plazos', caracter: 'puntual' }] }).caracter
  it('cambiar: lo que dice la capa manda; lo que no dice, sigue siendo de la plantilla', () => {
    const c = conCapa(original, { densidad: 'compacta', vocabulario: { hoy: 'Mi día' } })
    expect(c).toMatchObject({ letra: 'editorial', densidad: 'compacta', vocabulario: { tarea: 'expediente', hoy: 'Mi día' } })
    expect(original.densidad).toBe('amplia')
  })
  it('quitar con null (una palabra vuelve a la de Esme; un miembro sale del equipo) y añadir uno nuevo', () => {
    const c = conCapa(original, { vocabulario: { tarea: null }, equipo: { agenda: null, redactora: { nombre: 'Marta', rol: 'escritos', caracter: 'directa' } } })
    expect(palabra(c, 'tarea')).toBe('tarea')
    expect(c.equipo.map((m) => m.nombre)).toEqual(['Lucía', 'Marta'])
  })
  it('cambiar el carácter de un miembro deja su nombre y su rol', () => {
    expect(conCapa(original, { equipo: { pasante: { caracter: 'rápida' } } }).equipo[0]).toEqual({ id: 'pasante', nombre: 'Lucía', rol: 'busca', caracter: 'rápida' })
  })
  it('una capa con algo que no vale no rompe nada: se ignora esa parte', () => {
    expect(conCapa(original, { letra: 'gotica' as never }).letra).toBe('editorial')
    // añadir un miembro a medias (sin rol ni carácter) no entra
    expect(conCapa(original, { equipo: { nuevo: { nombre: 'Solo' } } }).equipo.some((m) => m.id === 'nuevo')).toBe(false)
  })
})

describe('el oficio viste la piel: la misma Esme, otra app', () => {
  it('letra, densidad y movimiento pasan a la piel; el color sigue siendo el de la piel', () => {
    const tecnica = pielDelOficio(PIEL_BASE, { ...CARACTER_ESME, letra: 'tecnica', densidad: 'compacta', movimiento: 'sobrio' })
    // la prosa se lee en letra proporcional (8-nov: en mono, un párrafo largo cansaba); la mono queda para los datos
    expect(tecnica.letra).toMatchObject({ titulos: 'grotesk', texto: 'geist' })
    expect(tecnica.densidad).toBe('compacta')
    expect(tecnica).toMatchObject({ movimiento: 'sutil', caracter: 'preciso' })
    expect(tecnica.color).toBe(PIEL_BASE.color)
    const editorial = pielDelOficio(PIEL_BASE, { ...CARACTER_ESME, letra: 'editorial', movimiento: 'vivo' })
    expect(editorial.letra).toMatchObject({ titulos: 'fraunces', texto: 'newsreader' })
    expect(editorial).toMatchObject({ movimiento: 'vivo', caracter: 'elastico' })
    expect(pielDelOficio(PIEL_BASE, { ...CARACTER_ESME, letra: 'mixta' }).letra).toMatchObject({ titulos: 'newsreader', texto: 'instrument' })
  })
  it('si la persona pidió menos movimiento en su piel («nada»), ningún oficio se lo devuelve', () => {
    expect(pielDelOficio({ ...PIEL_BASE, movimiento: 'nada' }, { ...CARACTER_ESME, movimiento: 'vivo' }).movimiento).toBe('nada')
  })
})

describe('la forma de Esme (personaje) es parte del carácter, no fija en el núcleo', () => {
  it('si la plantilla no la trae, el carácter no lleva personaje (sigue limpio para el kit)', () => {
    const r = leerCaracter({ letra: 'editorial' })
    expect(r.errores).toEqual([])
    expect(r.caracter).not.toHaveProperty('personaje')
  })
  it('la plantilla puede declararla, y una forma inválida se avisa (nunca se aplica)', () => {
    expect(leerCaracter({ personaje: 'luz' }).caracter.personaje).toBe('luz')
    const mala = leerCaracter({ personaje: 'dragon' })
    expect(mala.caracter).not.toHaveProperty('personaje')
    expect(mala.errores.join(' ')).toMatch(/personaje/)
  })
  it('la capa del usuario la cambia, y null vuelve a la de casa', () => {
    const base = leerCaracter({ personaje: 'gota' }).caracter
    expect(conCapa(base, { personaje: 'trazo' }).personaje).toBe('trazo')
    expect(conCapa(base, { personaje: null })).not.toHaveProperty('personaje')
    expect(conCapa(base, {}).personaje).toBe('gota')   // sin capa, la de la plantilla
  })
})

describe('las palabras de casa salen del glosario, en los dos idiomas', () => {
  it('la sección de inicio y los estados dicen lo mismo que la barra y cambian con el idioma', () => {
    expect(palabraDeCasa('hoy', 'es')).toBe('Inicio')
    expect(palabraDeCasa('hoy', 'en')).toBe('Home')
    expect(palabraDeCasa('te-necesita', 'en')).toBe('Needs you')
    expect(palabraDeCasa('encargar', 'es')).toBe('Empezar')
    expect(PALABRAS.equipo).toBe('Tus agentes')
  })
})
