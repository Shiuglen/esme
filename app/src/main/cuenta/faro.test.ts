import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { enlaceDelFaro, faroDe, FARO_POR_DEFECTO, guardarFaro, leerFaroGuardado, validarFaro } from './faro'

describe('una dirección de Faro', () => {
  it('por internet, solo https', () => {
    expect(validarFaro('https://faro.esme.app')).toEqual({ ok: true, url: 'https://faro.esme.app' })
    expect(validarFaro('http://faro.esme.app').ok).toBe(false)
    expect(validarFaro('http://8.8.8.8:8787').ok).toBe(false)
  })
  it('sin cifrar, solo en tu máquina o en una red privada', () => {
    expect(validarFaro('http://localhost:8787')).toEqual({ ok: true, url: 'http://localhost:8787' })
    expect(validarFaro('http://127.0.0.1:8787').ok).toBe(true)
    expect(validarFaro('http://192.168.1.20:8787').ok).toBe(true)
    expect(validarFaro('http://100.101.1.2:8787').ok).toBe(true)
  })
  it('se limpia la barra final y se admite una ruta', () => {
    expect(validarFaro('  https://esme.app/faro/  ')).toEqual({ ok: true, url: 'https://esme.app/faro' })
  })
  it('sin usuario, consulta ni fragmento; y lo que no es una dirección, se dice', () => {
    expect(validarFaro('https://ana:secreto@faro.esme.app').ok).toBe(false)
    expect(validarFaro('https://faro.esme.app/?x=1').ok).toBe(false)
    expect(validarFaro('https://faro.esme.app/#a').ok).toBe(false)
    expect(validarFaro('ftp://faro.esme.app').ok).toBe(false)
    const r = validarFaro('faro')
    expect(r.ok).toBe(false)
    expect(!r.ok && r.motivo).toMatch(/dirección/)
  })
})

describe('qué Faro usa esta Esme', () => {
  it('ESME_FARO manda; si no, la guardada; si no, la de serie', () => {
    expect(faroDe({ env: { ESME_FARO: 'https://a.esme.app' }, guardada: 'https://b.esme.app' })).toEqual({ url: 'https://a.esme.app', origen: 'entorno' })
    expect(faroDe({ env: {}, guardada: 'https://b.esme.app' })).toEqual({ url: 'https://b.esme.app', origen: 'ajustes' })
    expect(faroDe({ env: {}, guardada: null, porDefecto: 'https://c.esme.app' })).toEqual({ url: 'https://c.esme.app', origen: 'serie' })
  })
  it('la de serie está vacía hasta que se despliegue el Faro', () => {
    expect(FARO_POR_DEFECTO).toBe('')
    expect(faroDe({ env: {}, guardada: null })).toEqual({ url: null, origen: 'ninguno' })
  })
  it('una dirección que no es segura no se usa, y se dice por qué', () => {
    const f = faroDe({ env: { ESME_FARO: 'http://faro.esme.app' }, guardada: 'https://b.esme.app' })
    expect(f).toMatchObject({ url: null, origen: 'entorno', aviso: expect.stringMatching(/https/) })
  })
})

describe('la dirección guardada', () => {
  it('vive en ajustes.json sin pisar lo demás, y se puede quitar', () => {
    const fichero = join(mkdtempSync(join(tmpdir(), 'esme-faro-')), 'ajustes.json')
    expect(leerFaroGuardado(fichero)).toBeNull()
    writeFileSync(fichero, JSON.stringify({ alCerrar: 'siempre' }))
    guardarFaro(fichero, 'https://faro.esme.app')
    expect(leerFaroGuardado(fichero)).toBe('https://faro.esme.app')
    expect(JSON.parse(readFileSync(fichero, 'utf8')).alCerrar).toBe('siempre')
    guardarFaro(fichero, null)
    expect(leerFaroGuardado(fichero)).toBeNull()
    expect(JSON.parse(readFileSync(fichero, 'utf8'))).toEqual({ alCerrar: 'siempre' })
  })
})

describe('los enlaces a la web del Faro', () => {
  it('solo a sus páginas conocidas, en el mismo Faro', () => {
    expect(enlaceDelFaro('https://faro.esme.app', 'cuenta')).toBe('https://faro.esme.app/cuenta')
    expect(enlaceDelFaro('https://faro.esme.app', 'sesiones')).toBe('https://faro.esme.app/cuenta#sesiones')
    expect(enlaceDelFaro('https://faro.esme.app', 'descargas')).toBe('https://faro.esme.app/descargas')
    expect(enlaceDelFaro('https://faro.esme.app', 'otra' as never)).toBeNull()
  })
})
