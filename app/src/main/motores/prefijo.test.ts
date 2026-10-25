import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { argsInstalar, binDePrefijo, pathConPrefijo, prefijoMotores, sinVersion } from './prefijo'

describe('el sitio propio de los motores: cambiar de Node no los borra', () => {
  it('vive dentro de los datos de Esme, no en el npm global de la versión de Node activa', () => {
    expect(prefijoMotores('/datos')).toBe(join('/datos', 'motores', 'npm'))
    expect(binDePrefijo('/p', 'linux')).toBe(join('/p', 'bin'))
    expect(binDePrefijo('C:\\p', 'win32')).toBe('C:\\p')   // en Windows npm deja los ejecutables en la raíz del prefijo
  })
  it('instala con -g en su prefijo y solo permite el script del propio paquete (no los de sus dependencias)', () => {
    expect(argsInstalar('@qwen-code/qwen-code@0.26.1', '/p')).toEqual(
      ['install', '-g', '--prefix', '/p', '--no-audit', '--no-fund', '--allow-scripts=@qwen-code/qwen-code', '@qwen-code/qwen-code@0.26.1'])
  })
  it('el nombre de un paquete sin su versión', () => {
    expect(sinVersion('@a/b@1.2.3')).toBe('@a/b')
    expect(sinVersion('c@0.1.0')).toBe('c')
    expect(sinVersion('c')).toBe('c')
    expect(sinVersion('@a/b')).toBe('@a/b')
  })
  it('su carpeta va la primera del PATH, una sola vez, sin perder nada de lo que ya había', () => {
    expect(pathConPrefijo('/usr/bin:/bin', '/p', 'linux')).toBe(`${join('/p', 'bin')}:/usr/bin:/bin`)
    expect(pathConPrefijo(`${join('/p', 'bin')}:/usr/bin`, '/p', 'linux')).toBe(`${join('/p', 'bin')}:/usr/bin`)
    expect(pathConPrefijo(undefined, '/p', 'linux')).toBe(join('/p', 'bin'))
    expect(pathConPrefijo('C:\\x;C:\\y', 'C:\\p', 'win32')).toBe('C:\\p;C:\\x;C:\\y')
  })
})
