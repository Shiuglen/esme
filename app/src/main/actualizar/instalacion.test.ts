import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { instalacionDe, sistemaDe } from './instalacion'

const carpeta = () => mkdtempSync(join(tmpdir(), 'esme-instalacion-'))

describe('el id de esta instalación', () => {
  it('nace aleatorio la primera vez y se guarda solo para ti', () => {
    const c = carpeta()
    const id = instalacionDe(c)
    expect(id).toMatch(/^[0-9a-f]{32}$/)
    expect(JSON.parse(readFileSync(join(c, 'instalacion.json'), 'utf8')).id).toBe(id)
    if (process.platform !== 'win32') expect(statSync(join(c, 'instalacion.json')).mode & 0o777).toBe(0o600)
  })
  it('es el mismo cada vez que se pregunta', () => {
    const c = carpeta()
    expect(instalacionDe(c)).toBe(instalacionDe(c))
  })
  it('cada instalación tiene el suyo', () => {
    expect(instalacionDe(carpeta())).not.toBe(instalacionDe(carpeta()))
  })
  it('si el fichero está roto o trae otra cosa, nace otro', () => {
    const c = carpeta()
    writeFileSync(join(c, 'instalacion.json'), '{roto')
    expect(instalacionDe(c)).toMatch(/^[0-9a-f]{32}$/)
    writeFileSync(join(c, 'instalacion.json'), JSON.stringify({ id: '../../etc' }))
    expect(instalacionDe(c)).toMatch(/^[0-9a-f]{32}$/)
  })
})

describe('el sistema, como lo nombra el Faro', () => {
  it('los cinco que hay', () => {
    expect(sistemaDe('linux', 'x64')).toBe('linux-x64')
    expect(sistemaDe('linux', 'arm64')).toBe('linux-arm64')
    expect(sistemaDe('win32', 'x64')).toBe('win-x64')
    expect(sistemaDe('darwin', 'arm64')).toBe('mac-arm64')
    expect(sistemaDe('darwin', 'x64')).toBe('mac-x64')
  })
  it('los demás no tienen versión todavía', () => {
    expect(sistemaDe('win32', 'arm64')).toBeNull()
    expect(sistemaDe('freebsd', 'x64')).toBeNull()
  })
})
