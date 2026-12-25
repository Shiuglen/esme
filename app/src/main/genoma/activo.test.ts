// La variante activa: se activa sin tocar el código, se deshace en un gesto, y nada de lo que haya en el fichero rompe
// el trabajo: con un fichero roto o una variante que ya no vale, trabaja la base y se dice por qué.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { abrirGenoma } from './activo'
import { aplicarVariante, GENOMA_BASE, type Genoma } from './genoma'
import { huella } from './huella'

let dir = ''
let ruta = ''
let reloj = 1000
const abrir = (base?: Genoma) => abrirGenoma({ ruta, ahora: () => reloj, ...(base ? { base } : {}) })
const enDisco = () => JSON.parse(readFileSync(ruta, 'utf8'))

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'esme-genoma-')); ruta = join(dir, 'taller', 'genoma.json'); reloj = 1000 })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

describe('sin fichero, la base', () => {
  it('trabaja la base, sin aviso y sin escribir nada', () => {
    const g = abrir()
    expect(g.genomaActivo()).toBe(GENOMA_BASE)
    expect(g.estado()).toMatchObject({ activa: null, aviso: null, huella: huella(GENOMA_BASE), base: huella(GENOMA_BASE), frase: 'Trabaja como siempre.', puedeDeshacer: false })
    expect(existsSync(ruta)).toBe(false)
  })
})

describe('activar', () => {
  it('cambia el genoma en marcha y guarda solo los cambios, con su motivo, su hora y sus huellas', () => {
    const g = abrir()
    reloj = 5000
    const r = g.activar({ 'escalera.umbral': 0.2, 'escalera.muestras': 5 }, 'En el banco de la noche, 12 % menos de fichas con las mismas pruebas pasadas.')
    expect(r.ok).toBe(true)
    expect(g.genomaActivo().escalera.umbral).toBe(0.2)
    const esperado = aplicarVariante(GENOMA_BASE, { 'escalera.umbral': 0.2 }).genoma
    expect(enDisco()).toEqual({ v: 1, activa: { cambios: { 'escalera.umbral': 0.2 }, motivo: 'En el banco de la noche, 12 % menos de fichas con las mismas pruebas pasadas.',
      cuando: 5000, huella: huella(esperado), base: huella(GENOMA_BASE) }, anteriores: [null],
      historia: [{ cuando: 5000, accion: 'activar', motivo: 'En el banco de la noche, 12 % menos de fichas con las mismas pruebas pasadas.', huella: huella(esperado) }] })
    expect(g.estado()).toMatchObject({ huella: huella(esperado), frase: 'Empieza por el modelo ligero más a menudo.', puedeDeshacer: true, aviso: null })
    // otra instancia (la app que vuelve a abrir) lee lo mismo
    expect(abrir().genomaActivo()).toEqual(esperado)
  })

  it('una variante que no valida no entra, y no se toca nada', () => {
    const g = abrir()
    g.activar({ 'escalera.reprobar': 4 }, 'primera')
    const antes = readFileSync(ruta, 'utf8')
    const r = g.activar({ 'escalera.umbral': 2, 'escalera.inventado': 1 }, 'segunda')
    expect(r).toEqual({ ok: false, errores: ['«escalera.umbral» va de 0,05 a 0,6; llegó 2.', '«escalera.inventado» no es un gen: solo se varía lo que está en la lista de genes.'] })
    expect(readFileSync(ruta, 'utf8')).toBe(antes)
    expect(g.genomaActivo().escalera.reprobar).toBe(4)
  })

  it('sin motivo no se activa: lo que cambia cómo trabaja Esme dice por qué', () => {
    const r = abrir().activar({ 'escalera.umbral': 0.2 }, '  ')
    expect(r.ok).toBe(false)
    expect(existsSync(ruta)).toBe(false)
  })

  it('activar sin cambios es volver a la base, como un paso más que se puede deshacer', () => {
    const g = abrir()
    g.activar({ 'escalera.umbral': 0.2 }, 'la de la noche')
    g.activar({}, 'el usuario prefiere la de siempre')
    expect(g.genomaActivo()).toBe(GENOMA_BASE)
    expect(g.estado().activa).toBeNull()
    g.deshacer()
    expect(g.genomaActivo().escalera.umbral).toBe(0.2)
  })
})

describe('deshacer', () => {
  it('vuelve a la anterior en un gesto, hasta la base; ahí ya no hay nada que deshacer', () => {
    const g = abrir()
    g.activar({ 'escalera.umbral': 0.2 }, 'una')
    reloj = 2000
    g.activar({ 'escalera.umbral': 0.25, 'relevoContexto.margen': 0.4 }, 'otra')
    reloj = 3000
    expect(g.deshacer().ok).toBe(true)
    expect(g.genomaActivo().escalera.umbral).toBe(0.2)
    expect(g.genomaActivo().relevoContexto.margen).toBe(0.3)
    expect(g.deshacer().ok).toBe(true)
    expect(g.genomaActivo()).toBe(GENOMA_BASE)
    expect(g.estado().puedeDeshacer).toBe(false)
    expect(g.deshacer()).toEqual({ ok: false, error: 'No hay nada que deshacer: ya trabaja la base.' })
    // la historia lo cuenta todo, y sobrevive a cerrar y abrir
    expect(abrir().historia().map((p) => [p.cuando, p.accion])).toEqual([[1000, 'activar'], [2000, 'activar'], [3000, 'deshacer'], [3000, 'deshacer']])
    expect(enDisco()).toMatchObject({ activa: null, anteriores: [] })
  })

  it('la historia y las anteriores no crecen sin fin', () => {
    const g = abrir()
    for (let i = 0; i < 260; i++) g.activar({ 'escalera.reprobar': 2 + (i % 40) }, `vuelta ${i}`)
    const f = enDisco()
    expect(f.anteriores.length).toBeLessThanOrEqual(20)
    expect(f.historia.length).toBeLessThanOrEqual(200)
    expect(f.historia.at(-1).motivo).toBe('vuelta 259')
  })
})

describe('nada de lo que haya en el fichero rompe el trabajo', () => {
  it('un fichero roto: trabaja la base, se aparta para mirarlo y se dice', () => {
    abrir().activar({ 'escalera.umbral': 0.2 }, 'una')
    writeFileSync(ruta, '{"v": 1, "activa": {"camb')
    const g = abrir()
    expect(g.genomaActivo()).toBe(GENOMA_BASE)
    expect(g.estado().aviso).toMatch(/no se pudo leer/)
    expect(readFileSync(`${ruta}.roto`, 'utf8')).toBe('{"v": 1, "activa": {"camb')
    // y se puede seguir: activar escribe uno nuevo
    expect(g.activar({ 'escalera.umbral': 0.25 }, 'otra').ok).toBe(true)
    expect(abrir().genomaActivo().escalera.umbral).toBe(0.25)
  })

  it('un fichero con otra forma (u otra versión) cuenta como roto', () => {
    for (const raro of ['[]', 'null', '{"v": 2, "activa": null, "anteriores": [], "historia": []}', '{"v": 1, "activa": {"cambios": 3}, "anteriores": [], "historia": []}']) {
      abrir().activar({}, 'que exista la carpeta')
      writeFileSync(ruta, raro)
      const g = abrir()
      expect(g.genomaActivo(), raro).toBe(GENOMA_BASE)
      expect(g.estado().aviso, raro).toMatch(/no se pudo leer/)
    }
  })

  it('una variante que ya no valida (cambió la lista de genes o su rango): la base, y por qué', () => {
    const g = abrir()
    g.activar({ 'escalera.umbral': 0.2 }, 'una')
    const f = enDisco()
    f.activa.cambios = { 'escalera.umbral': 0.9 }   // como si el rango hubiera encogido en una versión nueva
    writeFileSync(ruta, JSON.stringify(f))
    const otra = abrir()
    expect(otra.genomaActivo()).toBe(GENOMA_BASE)
    expect(otra.estado().activa).toBeNull()
    expect(otra.estado().aviso).toBe('La variante activa («una») ya no vale con esta versión: «escalera.umbral» va de 0,05 a 0,6; llegó 0,9. Trabaja la base.')
    // se puede deshacer igual: vuelve a la anterior (aquí, la base) sin perder nada
    expect(otra.deshacer().ok).toBe(true)
    expect(otra.estado().aviso).toBeNull()
  })

  it('una variante probada con otra base no se aplica sobre esta: no es lo que se probó', () => {
    abrir().activar({ 'escalera.umbral': 0.2 }, 'la de la noche')
    const nueva = aplicarVariante(GENOMA_BASE, { 'relevoContexto.grande': 180_000 }).genoma   // la base de una versión nueva
    const g = abrir(nueva)
    expect(g.genomaActivo()).toBe(nueva)
    expect(g.estado().aviso).toBe('La variante activa («la de la noche») se probó con otra base: trabaja la base hasta que se vuelva a probar.')
    // sigue en el fichero: el banco la puede volver a probar, y con la base de antes vuelve a valer
    expect(enDisco().activa.motivo).toBe('la de la noche')
    expect(abrir().genomaActivo().escalera.umbral).toBe(0.2)
  })

  it('sin disco donde escribir, activar lo dice y no cambia nada', () => {
    writeFileSync(join(dir, 'taller'), 'no soy una carpeta')
    const g = abrir()
    const r = g.activar({ 'escalera.umbral': 0.2 }, 'una')
    expect(r.ok).toBe(false)
    expect(g.genomaActivo()).toBe(GENOMA_BASE)
  })
})
