import { describe, expect, it } from 'vitest'
import { enlacesDudosos, problemaDeEnlace } from './enlaces'
import { LIENZO_VACIO, type Pieza } from './modelo'

const enlace = (id: string, url: string): Pieza => ({ id, tipo: 'enlace', x: 0, y: 0, ancho: 10, alto: 10, url })

describe('un lienzo de plantilla solo enlaza a https público (la regla del kit), y Esme lo dice antes de exportar', () => {
  it('https a un dominio de internet vale', () => {
    for (const u of ['https://www.boe.es/buscar', 'https://ejemplo.com', 'https://sub.dominio.org:8443/a?b=c']) expect(problemaDeEnlace(u), u).toBeNull()
  })
  it('http se puede pasar a https si el sitio es público', () => {
    expect(problemaDeEnlace('http://www.boe.es/x')).toEqual({ motivo: 'es http: una plantilla solo enlaza con https', https: 'https://www.boe.es/x' })
  })
  it('la red local no se puede arreglar: solo quitarla', () => {
    for (const [u, que] of [['http://localhost:3000', 'localhost'], ['https://192.168.1.10/panel', '192.168.1.10'], ['https://nas.local', 'nas.local'],
      ['https://intranet', 'intranet'], ['https://router.home.arpa', 'router.home.arpa'], ['https://[::1]/', '[::1]'], ['http://10.0.0.1', '10.0.0.1']] as const) {
      const p = problemaDeEnlace(u)
      expect(p?.motivo, u).toContain(que)
      expect(p?.https, u).toBeUndefined()
    }
  })
  it('ni usuario ni contraseña en la dirección, ni algo que no sea una URL', () => {
    expect(problemaDeEnlace('https://ana:secreto@ejemplo.com')?.motivo).toMatch(/usuario o contraseña/)
    expect(problemaDeEnlace('https://ana:secreto@ejemplo.com')?.https).toBeUndefined()
    expect(problemaDeEnlace('no es una url')?.motivo).toMatch(/no es una dirección/)
    expect(problemaDeEnlace('ftp://ejemplo.com')?.motivo).toMatch(/no es una dirección web/)
    expect(problemaDeEnlace('https://ejemplo.com/' + 'a'.repeat(2048))?.motivo).toMatch(/2048/)
  })
  it('del lienzo entero, solo los enlaces con problema, cada uno con su pieza', () => {
    const l = { ...LIENZO_VACIO, piezas: [enlace('a', 'https://bien.es'), enlace('b', 'http://boe.es'), { id: 'n', tipo: 'nota', x: 0, y: 0, ancho: 1, alto: 1, texto: 'http://x' } as Pieza, enlace('c', 'http://localhost')] }
    expect(enlacesDudosos(l).map((d) => [d.pieza, d.https ?? null])).toEqual([['b', 'https://boe.es/'], ['c', null]])
  })
})
