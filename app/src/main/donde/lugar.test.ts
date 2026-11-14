import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { citar, detalleDe, entornoParaFuera, fraseDonde, huellaDe, medirParche, notaSinRed, rutaRelativa, sale, salidaDe } from './lugar'
import type { ConfigContenedor, ConfigSsh } from './tipos'

const ssh: ConfigSsh = { clase: 'ssh', id: 'ssh-1', nombre: 'Mi servidor', host: 'build.ejemplo.test', usuario: 'ana', puerto: 2222 }
const caja: ConfigContenedor = { clase: 'contenedor', id: 'c-1', nombre: 'Caja', programa: 'docker' }

describe('citar para un shell POSIX', () => {
  // lo que el shell recibe tiene que ser la cadena tal cual, sin interpretar nada
  const casos = ['ruta con espacios/y más', `comillas 'simples' y "dobles"`, '$(touch /tmp/esme-inyectado) `id` $HOME', 'a;b && c | d > e', 'salto\nde línea', '', `'`, `\\'`]
  for (const s of casos) it(`devuelve igual: ${JSON.stringify(s)}`, () => {
    expect(execFileSync('sh', ['-c', `printf %s ${citar(s)}`]).toString('utf8')).toBe(s)
  })
  it('una inyección no corre', () => {
    const r = execFileSync('sh', ['-c', `echo ${citar(`x'; echo INYECTADO; echo '`)}`]).toString('utf8')
    expect(r.trim()).toBe(`x'; echo INYECTADO; echo '`)
  })
})

describe('rutaRelativa', () => {
  it('normaliza dentro de la copia', () => {
    expect(rutaRelativa('src/./a.ts')).toBe('src/a.ts')
    expect(rutaRelativa('')).toBe('.')
    expect(rutaRelativa('app/')).toBe('app')
    expect(rutaRelativa('a/../b')).toBe('b')
    expect(rutaRelativa('src\\win.ts')).toBe('src/win.ts')
  })
  for (const mala of ['../fuera', '/etc/passwd', 'a/../../b', 'C:\\Windows', '..', 'x\0y'])
    it(`rechaza ${JSON.stringify(mala)}`, () => expect(() => rutaRelativa(mala)).toThrow())
})

describe('entornoParaFuera', () => {
  const env = { PATH: '/usr/bin', HOME: '/home/ana', LANG: 'es_ES.UTF-8', OPENAI_API_KEY: 'sk-falsa', NPM_TOKEN: 'npm-falso', MI_TOKEN: 'falso', TZ: 'Europe/Madrid', 'MAL-NOMBRE_TOKEN': 'x' }
  it('ni PATH ni HOME ni credenciales sin declarar', () => {
    expect(entornoParaFuera(env, [])).toEqual({ LANG: 'es_ES.UTF-8', TZ: 'Europe/Madrid' })
  })
  it('solo las declaradas', () => {
    expect(entornoParaFuera(env, ['NPM_TOKEN'])).toEqual({ LANG: 'es_ES.UTF-8', TZ: 'Europe/Madrid', NPM_TOKEN: 'npm-falso' })
  })
  it('un nombre que un shell no acepta no pasa aunque se declare', () => {
    expect(entornoParaFuera(env, ['MAL-NOMBRE_TOKEN'])).not.toHaveProperty('MAL-NOMBRE_TOKEN')
  })
})

describe('lo que sale y lo que se dice', () => {
  it('ssh y nube salen; el contenedor es local', () => {
    expect(sale('ssh')).toBe(true); expect(sale('nube')).toBe(true)
    expect(sale('contenedor')).toBe(false); expect(sale('local')).toBe(false)
    expect(salidaDe(ssh)).toEqual({ proveedor: 'ssh:build.ejemplo.test', nombre: 'Mi servidor', local: false })
    expect(salidaDe(caja).local).toBe(true)
    expect(salidaDe({ clase: 'nube', id: 'n', nombre: 'Nube', servicio: 'daytona' }).proveedor).toBe('nube:daytona')
  })
  it('la huella no deja leer la dirección y es estable', () => {
    const h = huellaDe(ssh)!
    expect(h).toMatch(/^[0-9a-f]{16}$/)
    expect(h).not.toContain('build')
    expect(huellaDe({ ...ssh })).toBe(h)
    expect(huellaDe({ ...ssh, host: 'otro.ejemplo.test' })).not.toBe(h)
    expect(huellaDe(caja)).toBeUndefined()
  })
  it('el detalle y la frase del recibo', () => {
    expect(detalleDe(caja)).toBe('docker · sin red · imagen según el proyecto')
    expect(detalleDe(ssh)).toContain('ana@build.ejemplo.test:2222')
    expect(fraseDonde(caja)).toContain('contenedor')
    expect(fraseDonde(ssh)).toContain('Mi servidor')
  })
  it('la nota de sin red solo donde la red está apagada y la orden la buscó', () => {
    expect(notaSinRed(caja, 'npm ERR! getaddrinfo ENOTFOUND registry.npmjs.org')).toContain('no tiene red')
    expect(notaSinRed({ ...caja, red: true }, 'getaddrinfo ENOTFOUND')).toBeNull()
    expect(notaSinRed(caja, 'Tests: 3 passed')).toBeNull()
    expect(notaSinRed(ssh, 'getaddrinfo ENOTFOUND')).toBeNull()
  })
  it('mide un parche', () => {
    expect(medirParche('diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\ndiff --git a/y b/y\n')).toEqual({ ficheros: 2, lineas: 2 })
  })
})
