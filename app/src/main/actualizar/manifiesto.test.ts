// La app lleva una copia del núcleo del Faro (canonico, semver, manifiesto): la misma firma tiene que valer en los dos
// lados. Los vectores compartidos (faro/test/vectores) lo exigen caso por caso, y la copia tiene que ser la misma letra
// por letra: una copia que se aleja en silencio es justo el fallo que una firma no perdona.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { leerManifiesto } from './manifiesto'

const FARO = resolve(import.meta.dirname, '../../../../faro')
const { vectores } = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../faro/test/vectores/manifiestos.json'), 'utf8')) as {
  vectores: { nombre: string; texto: string; firma: string; llaves: string[]; ok: boolean }[]
}

describe('los vectores del Faro, en la app', () => {
  it('hay vectores que valen y vectores que no', () => {
    expect(vectores.some((v) => v.ok)).toBe(true)
    expect(vectores.some((v) => !v.ok)).toBe(true)
  })
  for (const v of vectores) {
    it(`vector «${v.nombre}» → ${v.ok ? 'vale' : 'no vale'}`, () => {
      const r = leerManifiesto(v.texto, v.firma, v.llaves)
      expect(r.ok).toBe(v.ok)
      if (r.ok) expect(JSON.parse(v.texto)).toEqual(r.manifiesto)
    })
  }
})

describe('la copia del núcleo', () => {
  it('es la del Faro letra por letra (salvo la extensión de los imports)', () => {
    for (const f of ['canonico', 'semver', 'manifiesto']) {
      const delFaro = readFileSync(join(FARO, 'src', 'nucleo', `${f}.ts`), 'utf8').replace(/from '(\.\/[a-z]+)\.ts'/g, "from '$1'")
      expect(readFileSync(join(import.meta.dirname, `${f}.ts`), 'utf8'), `${f}.ts`).toBe(delFaro)
    }
  })
})
