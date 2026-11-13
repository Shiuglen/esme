import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { claseDeFallo, diaLocal, esLinea, registroPrueba, VERSION_REGISTRO } from './registro-prueba'

let dir = ''
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'esme-registro-')) })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

const lineas = async () => (await readFile(join(dir, 'prueba.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l))

describe('el registro local de la prueba', () => {
  it('apagado por defecto: no escribe nada hasta que el probador lo activa', async () => {
    const r = registroPrueba(dir)
    r.anotar({ tipo: 'abrir' })
    r.anotar({ tipo: 'lanzar', tarea: 'abc12345', motor: 'claude' })
    expect(r.estado()).toMatchObject({ activo: false, hechos: 0 })
    expect(readdirSync(dir)).toEqual([])
  })

  it('activado, apunta cada hecho en una línea con versión, hora y el día del probador', async () => {
    const reloj = new Date(2026, 10, 9, 23, 30)   // las 23:30 en la hora del probador: sigue siendo su día 9
    const r = registroPrueba(dir, { ahora: () => reloj })
    expect(r.activar()).toMatchObject({ activo: true, desde: reloj.toISOString(), hechos: 1 })
    r.anotar({ tipo: 'abrir' })
    r.anotar({ tipo: 'aplicar', tarea: 'abc12345', motor: 'claude', ficheros: 2 })
    const [activar, abrir, aplicar] = await lineas()
    expect(activar).toEqual({ v: VERSION_REGISTRO, t: reloj.toISOString(), dia: '2026-11-09', tipo: 'activar' })
    expect(abrir).toEqual({ v: VERSION_REGISTRO, t: reloj.toISOString(), dia: '2026-11-09', tipo: 'abrir' })
    expect(aplicar).toEqual({ v: VERSION_REGISTRO, t: reloj.toISOString(), dia: '2026-11-09', tipo: 'aplicar', tarea: 'abc12345', motor: 'claude', ficheros: 2 })
    expect(r.estado().hechos).toBe(3)
  })

  it('sigue activo al volver a abrir la app (el interruptor vive en disco)', () => {
    registroPrueba(dir).activar()
    const otra = registroPrueba(dir)
    otra.anotar({ tipo: 'abrir' })
    expect(otra.estado()).toMatchObject({ activo: true, hechos: 2 })
  })

  it('desactivar apunta que se apagó y deja de escribir; lo ya escrito se queda (es del probador)', async () => {
    const r = registroPrueba(dir)
    r.activar()
    expect(r.desactivar()).toMatchObject({ activo: false, hechos: 2 })
    r.anotar({ tipo: 'abrir' })
    expect((await lineas()).map((l) => l.tipo)).toEqual(['activar', 'desactivar'])
  })

  it('nunca guarda texto libre: ni el encargo, ni rutas, ni el mensaje de un fallo', async () => {
    const r = registroPrueba(dir)
    r.activar()
    // lo que llega de más (un llamador descuidado) se queda fuera: solo pasan los campos del formato
    r.anotar({ tipo: 'fallo', tarea: 'abc12345', motor: 'claude', clase: 'cuota', mensaje: 'Incorrect API key para nominas-de-ana en /home/ana' } as never)
    r.anotar({ tipo: 'lanzar', tarea: 'abc12345', motor: 'claude', texto: 'Arregla las nóminas de Ana', carpeta: '/home/ana' } as never)
    const todo = await readFile(join(dir, 'prueba.jsonl'), 'utf8')
    expect(todo).not.toMatch(/Incorrect|nominas|nóminas|home|Ana/)
    const [, fallo, lanzar] = await lineas()
    expect(Object.keys(fallo).sort()).toEqual(['clase', 'dia', 'motor', 't', 'tarea', 'tipo', 'v'])
    expect(Object.keys(lanzar).sort()).toEqual(['dia', 'motor', 't', 'tarea', 'tipo', 'v'])
  })

  it('el relevo se apunta con su manera: tras el corte, a mano o adelantado (antes del corte, en la misma tarea)', async () => {
    const r = registroPrueba(dir)
    r.activar()
    r.anotar({ tipo: 'relevo', tarea: 'abc12345', de: 'abc12345', motor: 'codex', como: 'adelantado' })
    r.anotar({ tipo: 'relevo', tarea: 'def67890', de: 'abc12345', motor: 'qwen', como: 'automático' })
    r.anotar({ tipo: 'relevo', tarea: 'def67890', de: 'abc12345', motor: 'qwen', como: 'porque sí' } as never)
    expect((await lineas()).slice(1).map((l) => [l.tipo, l.como])).toEqual([['relevo', 'adelantado'], ['relevo', 'automático']])
  })

  it('un hecho que no es del formato no se apunta', async () => {
    const r = registroPrueba(dir)
    r.activar()
    r.anotar({ tipo: 'inventado' } as never)
    r.anotar({ tipo: 'aplicar', tarea: 'abc12345' } as never)   // le falta el motor y los ficheros
    expect((await lineas()).map((l) => l.tipo)).toEqual(['activar'])
  })

  it('nunca lanza: con la carpeta imposible, la app sigue', async () => {
    await writeFile(join(dir, 'fichero'), 'x')
    const r = registroPrueba(join(dir, 'fichero', 'registro'))   // un fichero donde debería ir una carpeta
    expect(() => r.activar()).not.toThrow()
    expect(() => r.anotar({ tipo: 'abrir' })).not.toThrow()
    expect(r.estado().activo).toBe(false)
  })

  it('un interruptor roto en disco cuenta como apagado', async () => {
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'prueba.json'), '{roto')
    const r = registroPrueba(dir)
    r.anotar({ tipo: 'abrir' })
    expect(r.estado().activo).toBe(false)
    expect(existsSync(join(dir, 'prueba.jsonl'))).toBe(false)
  })

  it('tiene tope: pasado el tamaño máximo deja de crecer', async () => {
    const r = registroPrueba(dir, { topeBytes: 400 })
    r.activar()
    for (let i = 0; i < 50; i++) r.anotar({ tipo: 'abrir' })
    const n = r.estado().hechos
    expect(n).toBeGreaterThan(1)
    expect(n).toBeLessThan(10)
  })
})

describe('el día del probador', () => {
  it('es la fecha de su reloj, no la de Greenwich', () => {
    expect(diaLocal(new Date(2026, 0, 2, 0, 5))).toBe('2026-01-02')
    expect(diaLocal(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31')
  })
})

describe('la clase de un fallo', () => {
  it('dice qué tipo de fallo fue sin copiar el mensaje', () => {
    expect(claseDeFallo('Internal error: Free usage limit reached. Subscribe to OpenCode Go to keep going')).toBe('cuota')
    expect(claseDeFallo('429 Too Many Requests: rate limit')).toBe('ritmo')
    expect(claseDeFallo('El motor dejó de responder (31 min sin señales).')).toBe('otro')
  })
})

describe('el formato', () => {
  it('el ejemplo que lee la terminal (scripts/puerta_v1.py) cumple el mismo formato que escribe la app', async () => {
    const carpeta = fileURLToPath(new URL('../../../tests/fixtures/registro-prueba/', import.meta.url))
    const ficheros = readdirSync(carpeta).filter((f) => f.endsWith('.jsonl'))
    expect(ficheros.length).toBeGreaterThanOrEqual(5)
    for (const f of ficheros) {
      const texto = await readFile(join(carpeta, f), 'utf8')
      // las dos líneas malas de dani.jsonl están ahí a propósito: el lector las salta y las cuenta
      for (const l of texto.split('\n').filter((x) => x.trim() && !x.includes('"roto"') && !x.includes('"v":2'))) {
        expect(esLinea(JSON.parse(l)), `${f}: ${l}`).toBe(true)
      }
    }
  })
})
