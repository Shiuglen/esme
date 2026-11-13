import { describe, expect, it } from 'vitest'
import { MAX_HUECO, MIN_CITA, comprobarCita, normalizar, partir, prepararTexto } from './citas'

const PAGINA = `
El protocolo se publicó en noviembre de 2024 y lo mantiene un grupo abierto.
Según la norma, «el servidor no debe aceptar peticiones sin cabecera de origen» en ningún caso.
La versión 2 — la primera estable — llegó a 1 200 instalaciones en su primer mes.
The specification says that “clients MUST validate the token before any call”, and nothing else.
Un párrafo de relleno que separa las dos mitades del documento y que no dice nada de interés.
Al final, el informe concluye que la adopción se duplicó entre 2024 y 2025.[12] Después bajó.
`

describe('normalizar', () => {
  it('iguala comillas tipográficas, guiones, espacios y formas de compatibilidad', () => {
    expect(normalizar('«hola»  “mundo” ‘así’')).toBe('"hola" "mundo" \'así\'')
    expect(normalizar('2024–2025 — o 2024−2025')).toBe('2024-2025 - o 2024-2025')
    expect(normalizar('la ﬁnal\ncon\tsaltos')).toBe('la final con saltos')
    expect(normalizar('ｆｕｌｌ ｗｉｄｔｈ')).toBe('full width')
    expect(normalizar('co­ope​ra')).toBe('coopera')
  })
  it('no toca las letras: una palabra distinta sigue siendo distinta', () => {
    expect(normalizar('Canción')).toBe('Canción')
    expect(normalizar('cancion')).not.toBe(normalizar('canción'))
  })
})

describe('partir', () => {
  it('parte por puntos suspensivos, con o sin corchetes', () => {
    expect(partir(normalizar('el servidor no debe … sin cabecera de origen'))).toEqual(['el servidor no debe', 'sin cabecera de origen'])
    expect(partir(normalizar('uno dos tres [...] cuatro cinco (…) seis siete'))).toEqual(['uno dos tres', 'cuatro cinco', 'seis siete'])
  })
})

describe('comprobarCita', () => {
  it('una cita literal está', () => {
    const r = comprobarCita('El protocolo se publicó en noviembre de 2024', PAGINA)
    expect(r).toMatchObject({ ok: true, modo: 'literal', trozos: 1 })
    expect(r.ok && r.contexto).toContain('lo mantiene un grupo abierto')
  })

  it('una cita inventada no está, aunque suene igual', () => {
    expect(comprobarCita('El protocolo se publicó en noviembre de 2023', PAGINA)).toEqual({ ok: false, motivo: 'no-aparece' })
    expect(comprobarCita('el servidor debe aceptar peticiones sin cabecera de origen', PAGINA)).toEqual({ ok: false, motivo: 'no-aparece' })
  })

  it('las comillas y los guiones tipográficos no cuentan como diferencia', () => {
    expect(comprobarCita('"el servidor no debe aceptar peticiones sin cabecera de origen"', PAGINA)).toMatchObject({ ok: true, modo: 'literal' })
    expect(comprobarCita('says that "clients MUST validate the token before any call"', PAGINA)).toMatchObject({ ok: true, modo: 'literal' })
    expect(comprobarCita('La versión 2 - la primera estable - llegó a 1 200 instalaciones', PAGINA)).toMatchObject({ ok: true, modo: 'literal' })
    // y al revés: la página con rectas y la cita con tipográficas
    expect(comprobarCita('dijo “vale, lo hacemos mañana” y se fue', 'Ella dijo "vale, lo hacemos mañana" y se fue.')).toMatchObject({ ok: true })
  })

  it('una cita partida por «…» pasa si cada trozo aparece, en orden', () => {
    const r = comprobarCita('el servidor no debe aceptar peticiones … en ningún caso', PAGINA)
    expect(r).toMatchObject({ ok: true, modo: 'literal', trozos: 2 })
    expect(comprobarCita('El protocolo se publicó [...] lo mantiene un grupo abierto', PAGINA)).toMatchObject({ ok: true, trozos: 2 })
  })

  it('los trozos en desorden no pasan: así se le haría decir a la página lo que no dice', () => {
    expect(comprobarCita('en ningún caso … el servidor no debe aceptar peticiones', PAGINA)).toEqual({ ok: false, motivo: 'no-aparece' })
  })

  it('un trozo que está y otro que no: no pasa', () => {
    expect(comprobarCita('el servidor no debe aceptar peticiones … salvo los martes y festivos', PAGINA)).toEqual({ ok: false, motivo: 'no-aparece' })
  })

  it('los trozos no se pueden coser de una punta a otra de la página', () => {
    const lejos = `La empresa ganó dinero en 2020. ${'Relleno sin interés. '.repeat(60)}Los directivos fueron condenados por otro caso.`
    expect(lejos.length).toBeGreaterThan(MAX_HUECO * 2)
    expect(comprobarCita('La empresa ganó dinero … fueron condenados por otro caso', lejos)).toEqual({ ok: false, motivo: 'no-aparece' })
    // cerca sí
    expect(comprobarCita('La empresa ganó dinero … Relleno sin interés', lejos)).toMatchObject({ ok: true, trozos: 2 })
  })

  it('si el primer trozo sale varias veces, vale la vez que tiene cerca al segundo', () => {
    const t = `El informe anual dice poco. ${'Nada que ver aquí. '.repeat(50)}El informe anual dice que las ventas subieron un diez por ciento.`
    expect(comprobarCita('El informe anual dice … las ventas subieron un diez por ciento', t)).toMatchObject({ ok: true, trozos: 2 })
  })

  it('una cita corta no prueba nada', () => {
    expect('en 2024'.length).toBeLessThan(MIN_CITA)
    expect(comprobarCita('en 2024', PAGINA)).toEqual({ ok: false, motivo: 'corta' })
    // un solo trozo que está en la página, pero es más corto que el mínimo de una cita
    expect(comprobarCita('noviembre de 2024', PAGINA)).toEqual({ ok: false, motivo: 'corta' })
    expect(comprobarCita('en noviembre de 2024 y lo', PAGINA)).toMatchObject({ ok: true })
    expect(comprobarCita('el servidor no debe aceptar peticiones … de', PAGINA)).toEqual({ ok: false, motivo: 'corta' })
    expect(comprobarCita('   ', PAGINA)).toEqual({ ok: false, motivo: 'vacia' })
    expect(comprobarCita('"…"', PAGINA)).toEqual({ ok: false, motivo: 'vacia' })
  })

  it('demasiados trozos tampoco', () => {
    expect(comprobarCita('El protocolo … se publicó … en noviembre … de 2024 y lo … mantiene un grupo', PAGINA)).toEqual({ ok: false, motivo: 'demasiados-trozos' })
  })

  it('las mayúsculas solo se perdonan si hace falta, y se dice', () => {
    expect(comprobarCita('the specification says that "clients must validate the token', PAGINA)).toMatchObject({ ok: true, modo: 'sin-mayusculas' })
    expect(comprobarCita('The specification says that "clients MUST validate the token', PAGINA)).toMatchObject({ ok: true, modo: 'literal' })
  })

  it('las llamadas a nota de la página no rompen la cita, y se dice', () => {
    expect(comprobarCita('la adopción se duplicó entre 2024 y 2025. Después bajó', PAGINA)).toMatchObject({ ok: true, modo: 'sin-notas' })
    expect(comprobarCita('la adopción se duplicó entre 2024 y 2025.[12] Después bajó', PAGINA)).toMatchObject({ ok: true, modo: 'literal' })
  })

  it('la puntuación del final y las comillas que envuelven son de quien cita', () => {
    expect(comprobarCita('«lo mantiene un grupo abierto.»', PAGINA)).toMatchObject({ ok: true, modo: 'literal' })
    expect(comprobarCita('y lo mantiene un grupo abierto;', PAGINA)).toMatchObject({ ok: true })
  })

  it('una cita con sus propios puntos suspensivos se busca primero entera', () => {
    expect(comprobarCita('Y entonces dijo... nada de nada', 'Lo pensó. Y entonces dijo... nada de nada. Fin.')).toMatchObject({ ok: true, trozos: 1 })
  })

  it('el texto preparado sirve para muchas citas', () => {
    const t = prepararTexto(PAGINA)
    expect(comprobarCita('lo mantiene un grupo abierto', t).ok).toBe(true)
    expect(comprobarCita('LO MANTIENE UN GRUPO ABIERTO', t)).toMatchObject({ ok: true, modo: 'sin-mayusculas' })
    expect(comprobarCita('lo mantiene un grupo cerrado', t).ok).toBe(false)
  })

  it('el contexto marca que hay más página antes y después', () => {
    const r = comprobarCita('Un párrafo de relleno que separa las dos mitades', PAGINA)
    expect(r.ok && r.contexto.startsWith('…')).toBe(true)
    expect(r.ok && r.contexto.endsWith('…')).toBe(true)
  })
})
