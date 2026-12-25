import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { anotarEn, instalarRedDeErrores, MARCA, tapar } from './red-de-errores'

const nuevoProceso = () => new EventEmitter()

describe('la red de errores del proceso principal', () => {
  it('una excepción sin atender se cuenta con la marca fija y no se relanza', () => {
    const p = nuevoProceso(), anotado: string[] = [], consola = { error: vi.fn() }
    instalarRedDeErrores(p, (t) => anotado.push(t), consola)
    expect(() => p.emit('uncaughtException', new Error('spawn python3 ENOENT'))).not.toThrow()
    expect(consola.error).toHaveBeenCalledTimes(1)
    expect(consola.error.mock.calls[0][0]).toContain(MARCA)
    expect(consola.error.mock.calls[0][0]).toContain('spawn python3 ENOENT')
    expect(anotado[0]).toContain('(excepción)')
  })

  it('una promesa rechazada sin atender también, y con lo que no es Error (un texto, un objeto)', () => {
    const p = nuevoProceso(), anotado: string[] = []
    instalarRedDeErrores(p, (t) => anotado.push(t), { error: () => {} })
    p.emit('unhandledRejection', 'cadena suelta')
    p.emit('unhandledRejection', { codigo: 7 })
    expect(anotado[0]).toContain('(promesa rechazada): cadena suelta')
    expect(anotado[1]).toContain('{"codigo":7}')
  })

  it('al informe de fallos le llega el error tal cual y su clase (él lo limpia a su manera)', () => {
    const p = nuevoProceso(), vistos: [unknown, string][] = []
    instalarRedDeErrores(p, (_t, e, clase) => vistos.push([e, clase]), { error: () => {} })
    const e = new TypeError('x')
    p.emit('uncaughtException', e)
    p.emit('unhandledRejection', 'suelta')
    expect(vistos).toEqual([[e, 'excepcion'], ['suelta', 'promesa']])
  })

  it('los secretos no llegan al registro ni a la consola', () => {
    const p = nuevoProceso(), anotado: string[] = [], consola = { error: vi.fn() }
    instalarRedDeErrores(p, (t) => anotado.push(t), consola)
    const token = 'a'.repeat(64)
    p.emit('uncaughtException', new Error(`fallo con sk-or-v1-abcdefghijklmnop y Bearer xyz.123 y token=${token} y ${token}`))
    for (const salida of [anotado[0], consola.error.mock.calls[0][0]]) {
      expect(salida).not.toContain('abcdefghijklmnop')
      expect(salida).not.toContain('xyz.123')
      expect(salida).not.toContain(token)
    }
  })

  it('tapar deja intacto lo que no es secreto', () => {
    expect(tapar('Error: spawn /r/cerebro/python/bin/python3 ENOENT')).toBe('Error: spawn /r/cerebro/python/bin/python3 ENOENT')
    expect(tapar('clave: hola123')).toBe('clave: «oculto»')
    expect(tapar('AIzaSyA-1234567890abcdefghij')).toBe('«oculto»')
    expect(tapar('request to https://api.telegram.org/bot123456:FALSO_token_de_prueba_000000000000000/getUpdates failed')).toBe('request to https://api.telegram.org/bot«oculto»/getUpdates failed')
    expect(tapar('a las 10:42 en el puerto 8080')).toBe('a las 10:42 en el puerto 8080')
  })

  it('el registro se escribe en <carpeta>/errores.log con la hora, y rota al pasar de 1 MiB', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'red-')), 'registro')
    const anotar = anotarEn(dir, () => new Date('2026-11-07T22:00:00Z'))
    anotar('primero')
    expect(readFileSync(join(dir, 'errores.log'), 'utf8')).toBe('2026-11-07T22:00:00.000Z primero\n')
    writeFileSync(join(dir, 'errores.log'), 'x'.repeat(1024 * 1024 + 1))
    anotar('segundo')
    expect(existsSync(join(dir, 'errores.log.1'))).toBe(true)
    expect(readFileSync(join(dir, 'errores.log'), 'utf8')).toBe('2026-11-07T22:00:00.000Z segundo\n')
  })

  it('anotar nunca lanza, aunque no se pueda escribir', () => {
    const fichero = join(mkdtempSync(join(tmpdir(), 'red-')), 'soy-un-fichero')
    writeFileSync(fichero, '')
    expect(() => anotarEn(join(fichero, 'registro'))('algo')).not.toThrow()
  })
})
