// La sombra del chat: cada guardado de una conversación, además de su JSON, se apunta en su registro (el contrato de
// sesiones del kit). Lo que se prueba es lo que la hace de fiar: reproducir el registro da la conversación tal como
// quedó en disco, después de CADA guardado; lo apuntado nunca se reescribe; un registro roto o ajeno no se continúa;
// y si la sombra falla, el chat no se entera.
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { leerFichero } from '../sesiones/fichero'
import { hiloDe } from '../sesiones/hilo'
import { borrarHilo, guardarHilo, leerHilo, nuevoId, type Hilo, type TurnoHilo } from './hilos'
import { aparatoDe } from './sombra'

const carpetas: string[] = []
const dir = () => { const d = mkdtempSync(join(tmpdir(), 'sombra-')); carpetas.push(d); return d }
afterAll(() => { for (const d of carpetas) rmSync(d, { recursive: true, force: true }) })
afterEach(() => { vi.restoreAllMocks() })

const DE = { de: 'pc-prueba' }
const hilo = (p: Partial<Hilo> = {}): Hilo => ({ id: nuevoId(), titulo: 'Plan de la portada', creado: 1, actualizado: 1, motor: 'openrouter', modelo: 'x:free',
  turnos: [{ role: 'user', content: '¿Cómo hago la portada?' }, { role: 'assistant', content: 'Con una esfera de luz viva.', who: 'qwen', ids: ['m1'] }], ...p })

const registro = (d: string, id: string) => join(d, `${id}.jsonl`)
const leido = (d: string, id: string) => leerFichero(registro(d, id))
/** Lo que dice el registro, contra lo que quedó en disco: tienen que ser la misma conversación. */
const reproduce = (d: string, id: string) => {
  const l = leido(d, id)
  expect(l.valida, l.problemas.map((p) => `línea ${p.linea}: ${p.problema}`).join('; ')).toBe(true)
  expect(hiloDe(l)).toEqual(JSON.parse(readFileSync(join(d, `${id}.json`), 'utf8')))
}

describe('la sombra del chat: cada guardado se apunta en su registro', () => {
  it('el primer guardado abre el registro, y reproducirlo da la conversación tal como quedó en disco', () => {
    const d = dir(), h = hilo()
    guardarHilo(d, h, DE)
    const l = leido(d, h.id)
    expect(l.eventos[0]).toMatchObject({ tipo: 'dueno', sesion: h.id, de: 'pc-prueba', epoca: 1 })
    expect(l.eventos[0]).not.toHaveProperty('origen')   // el chat es la propia Esme: no viene de fuera
    reproduce(d, h.id)
  })

  it('sin aparato no hay sombra: solo el JSON, como antes', () => {
    const d = dir(), h = hilo()
    const avisos = vi.spyOn(console, 'error')
    guardarHilo(d, h)
    expect(readdirSync(d)).toEqual([`${h.id}.json`])
    expect(avisos).not.toHaveBeenCalled()
  })

  it('un guardado que no cambia nada no apunta nada; una respuesta más, solo lo suyo', () => {
    const d = dir(), h = hilo()
    guardarHilo(d, h, DE)
    const antes = leido(d, h.id).lineas.length
    guardarHilo(d, h, DE)
    expect(leido(d, h.id).lineas.length).toBe(antes)
    // la pregunta, la respuesta y el punto con la fecha nueva: tres líneas, aunque la conversación sea larga
    const mas = { ...h, actualizado: 2, turnos: [...h.turnos, { role: 'user' as const, content: '¿Y de noche?' }, { role: 'assistant' as const, content: 'Luz.' }] }
    guardarHilo(d, mas, DE)
    expect(leido(d, h.id).lineas.length).toBe(antes + 3)
    reproduce(d, h.id)
  })

  it('juzgar, corregir un turno de atrás, acortar y cambiar el título: el registro da cada versión y solo crece', () => {
    const d = dir()
    const t: TurnoHilo[] = [{ role: 'user', content: 'uno' }, { role: 'assistant', content: 'dos', ids: ['m1'] }, { role: 'user', content: 'tres' }, { role: 'assistant', content: 'cuatro' }]
    const versiones: Hilo[] = []
    let h = hilo({ turnos: t })
    versiones.push(h)
    versiones.push(h = { ...h, turnos: h.turnos.map((x, i) => (i === 1 ? { ...x, judged: true } : x)) })      // el recuerdo sirvió
    versiones.push(h = { ...h, turnos: h.turnos.map((x, i) => (i === 0 ? { ...x, content: 'uno, mejor dicho' } : x)) })   // corrige el primero
    versiones.push(h = { ...h, turnos: h.turnos.slice(0, 2) })                                                  // borra los dos últimos
    versiones.push(h = { ...h, titulo: 'Otro título', actualizado: 9 })
    versiones.push(h = { ...h, turnos: h.turnos.map((x, i) => (i === 1 ? { ...x, judged: false } : x)) })     // y deja de valer
    let lineas: string[] = []
    for (const v of versiones) {
      guardarHilo(d, v, DE)
      const ahora = leido(d, v.id).lineas
      expect(ahora.slice(0, lineas.length), 'lo apuntado no se reescribe').toEqual(lineas)
      lineas = ahora
      reproduce(d, v.id)
    }
    expect(leido(d, h.id).eventos.some((e) => e.tipo === 'orden' && e.que === 'juzgar')).toBe(true)
    expect(leido(d, h.id).eventos.some((e) => e.tipo === 'orden' && e.que === 'rebobinar')).toBe(true)
  })

  it('una última línea cortada por un apagón se quita, y el registro sigue', () => {
    const d = dir(), h = hilo()
    guardarHilo(d, h, DE)
    appendFileSync(registro(d, h.id), '{"tipo":"texto","texto":"a med')
    guardarHilo(d, { ...h, actualizado: 5 }, DE)
    reproduce(d, h.id)
    expect(existsSync(`${registro(d, h.id)}.roto`)).toBe(false)
  })

  it('un registro que no verifica se aparta (.roto, tal cual) y se empieza otro, que da la conversación', () => {
    const d = dir(), h = hilo()
    guardarHilo(d, h, DE)
    const f = registro(d, h.id)
    const roto = readFileSync(f, 'utf8').replace('esfera de luz viva', 'esfera de luz MUERTA')   // alguien cambió una línea
    writeFileSync(f, roto)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    guardarHilo(d, { ...h, actualizado: 5 }, DE)
    expect(readFileSync(`${f}.roto`, 'utf8')).toBe(roto)
    reproduce(d, h.id)
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/^\[sombra\] .*no verifica.*: lo aparto/))
  })

  it('un registro de otra conversación tampoco se continúa: se aparta', () => {
    const d = dir(), a = hilo(), b = hilo()
    guardarHilo(d, a, DE)
    writeFileSync(registro(d, b.id), readFileSync(registro(d, a.id)))   // el de «a», con el nombre de «b»
    vi.spyOn(console, 'error').mockImplementation(() => {})
    guardarHilo(d, b, DE)
    expect(existsSync(`${registro(d, b.id)}.roto`)).toBe(true)
    reproduce(d, b.id)
    expect(leido(d, b.id).eventos[0]).toMatchObject({ tipo: 'dueno', sesion: b.id })
  })

  it('un registro de otro aparato se toma: un dueño nuevo, una época más, y sigue dando la conversación', () => {
    const d = dir(), h = hilo()
    guardarHilo(d, h, { de: 'pc-viejo' })
    guardarHilo(d, { ...h, actualizado: 3, turnos: [...h.turnos, { role: 'user', content: 'sigo aquí' }] }, DE)
    const duenos = leido(d, h.id).eventos.filter((e) => e.tipo === 'dueno')
    expect(duenos.map((e) => [e.de, e.epoca])).toEqual([['pc-viejo', 1], ['pc-prueba', 2]])
    reproduce(d, h.id)
  })

  it('si lo que no cabe en el contrato es la conversación (un turno sin texto), el registro no se toca', () => {
    const d = dir(), h = hilo()
    guardarHilo(d, h, DE)
    const antes = readFileSync(registro(d, h.id), 'utf8')
    const avisos = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const raro of [{ role: 'assistant' }, { role: 'user' }] as TurnoHilo[]) {
      guardarHilo(d, { ...h, actualizado: 2, turnos: [...h.turnos, { role: 'user', content: 'bien' }, raro] }, DE)   // ni el bueno
      expect(readFileSync(registro(d, h.id), 'utf8'), 'tocó el registro').toBe(antes)
    }
    expect(avisos).toHaveBeenCalledTimes(2)
    expect(existsSync(`${registro(d, h.id)}.roto`), 'apartó un registro sano').toBe(false)
    // cuando la conversación vuelve a caber, el mismo registro sigue
    guardarHilo(d, { ...h, actualizado: 3, turnos: [...h.turnos, { role: 'user', content: 'ya' }] }, DE)
    expect(readFileSync(registro(d, h.id), 'utf8').startsWith(antes)).toBe(true)
    reproduce(d, h.id)
  })

  it('si ni en un registro nuevo cabe, no se deja uno a medias', () => {
    const d = dir(), h = hilo({ turnos: [{ role: 'user' } as TurnoHilo] })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    guardarHilo(d, h, DE)
    expect(readdirSync(d)).toEqual([`${h.id}.json`])
  })

  it('si la sombra falla, la conversación se guarda igual y el chat no se entera', () => {
    const d = dir(), h = hilo()
    mkdirSync(registro(d, h.id))   // donde iría el registro hay una carpeta: escribir ahí falla
    const avisos = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => guardarHilo(d, h, DE)).not.toThrow()
    expect(leerHilo(d, h.id)).toEqual(h)
    expect(avisos).toHaveBeenCalledTimes(1)
    expect(avisos.mock.calls[0][0]).toMatch(/^\[sombra\] /)
  })

  it('borrar una conversación se lleva también su registro y su copia rota: lo hablado no se queda en la sombra', () => {
    const d = dir(), h = hilo(), otra = hilo()
    guardarHilo(d, h, DE); guardarHilo(d, otra, DE)
    writeFileSync(`${registro(d, h.id)}.roto`, 'lo de antes')
    borrarHilo(d, h.id)
    expect(readdirSync(d).sort()).toEqual([`${otra.id}.json`, `${otra.id}.jsonl`])
  })
})

describe('el aparato que escribe', () => {
  it('es el mismo en la misma carpeta, otro en otra, y solo lo lee su dueño', () => {
    const a = dir(), b = dir()
    const id = aparatoDe(a)
    expect(id).toMatch(/^a-[0-9a-f]{16}$/)
    expect(aparatoDe(a)).toBe(id)
    expect(aparatoDe(b)).not.toBe(id)
    if (process.platform !== 'win32') expect(statSync(join(a, 'aparato')).mode & 0o777).toBe(0o600)
  })

  it('si su fichero no dice un id, se hace otro (y se queda)', () => {
    const a = dir()
    writeFileSync(join(a, 'aparato'), 'no es un id\n')
    const id = aparatoDe(a)
    expect(id).toMatch(/^a-[0-9a-f]{16}$/)
    expect(aparatoDe(a)).toBe(id)
  })
})

// Guardados al azar (con una semilla: si algo falla, se repite igual): después de cada uno, el registro verifica, da
// la conversación tal como quedó en disco y no reescribió nada de lo que ya tenía.
describe('la sombra aguanta cualquier secuencia de guardados', () => {
  const azar = (semilla: number) => () => {
    semilla = (semilla + 0x6d2b79f5) | 0
    let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const TEXTOS = ['hola', '', '¿y la portada?', 'línea uno\nlínea dos', 'comillas "dobles" y \\barras\\', 'ñandú 🌙 漢字', ' espacios ', '{"tipo":"dueno"}']

  it('300 conversaciones, 10 guardados cada una', () => {
    for (let s = 1; s <= 300; s++) {
      const r = azar(s)
      const de = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]
      const turno = (): TurnoHilo => {
        const t: TurnoHilo = { role: r() < 0.5 ? 'user' : 'assistant', content: de(TEXTOS) }
        if (t.role === 'assistant') {
          if (r() < 0.5) t.who = de(['qwen', 'gemini', 'esme'])
          if (r() < 0.3) t.ids = ['m1', 'm2'].slice(0, 1 + Math.floor(r() * 2))
          if (r() < 0.2) t.pensamiento = de(TEXTOS)
          if (r() < 0.2) t.pasos = [{ id: 'p1', nombre: 'buscar', estado: de(['hecho', 'error'] as const), args: { q: de(TEXTOS) } }]
          if (r() < 0.1) t.error = true
          if (r() < 0.1) t.who = undefined   // un campo sin valor: el JSON no lo guarda, y el registro tampoco
        }
        return t
      }
      const d = dir()
      let h = hilo({ turnos: [turno()] })
      let lineas: string[] = []
      for (let k = 0; k < 10; k++) {
        const op = r()
        const turnos = [...h.turnos]
        const i = Math.floor(r() * turnos.length)
        if (op < 0.35) turnos.push(turno(), ...(r() < 0.5 ? [turno()] : []))
        else if (op < 0.5 && turnos.length) turnos[i] = { ...turnos[i], judged: r() < 0.8 }
        else if (op < 0.65 && turnos.length) turnos[i] = { ...turnos[i], content: de(TEXTOS) }
        else if (op < 0.75) turnos.splice(Math.floor(r() * (turnos.length + 1)))
        else if (op < 0.85) h = { ...h, titulo: de(TEXTOS), actualizado: h.actualizado + 1 }
        else if (op < 0.92) h = { ...h, motor: de(['openrouter', 'qwen', 'auto']), modelo: de(['', 'x:free', 'y']) }
        h = { ...h, turnos }
        guardarHilo(d, h, r() < 0.15 ? { de: 'pc-otro' } : DE)   // a veces escribe otro aparato: lo toma
        const ahora = leido(d, h.id).lineas
        expect(ahora.slice(0, lineas.length), `semilla ${s}, guardado ${k}: reescribió lo apuntado`).toEqual(lineas)
        lineas = ahora
        reproduce(d, h.id)
      }
      expect(existsSync(`${registro(d, h.id)}.roto`), `semilla ${s}: apartó un registro sano`).toBe(false)
      rmSync(d, { recursive: true, force: true })
    }
    // Son 3.000 guardados de verdad en disco, cada uno verificado entero: 2,2 s a solas, pero
    // 5,5 s con la suite en paralelo y la máquina ocupada (2-nov). Los 5 s por defecto de vitest
    // la tumbaban por reloj, no por un fallo; el plazo es suyo y las 300 semillas siguen todas.
  }, 30_000)
})
