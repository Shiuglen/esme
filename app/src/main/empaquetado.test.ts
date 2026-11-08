// La guarda del empaquetado: lo que la app necesita al arrancar tiene que viajar dentro de la versión instalada.
//
// electron-builder deja fuera del paquete todo lo que el package-lock marca como de desarrollo ("dev": true). El
// 7-nov-2026 @agentclientprotocol/sdk estaba a la vez en dependencies y en devDependencies, el lockfile lo marcaba como
// desarrollo, y la app instalada moría al abrir con «Cannot find module». Las pruebas no lo veían porque corren con
// node_modules entero. Esto lo mira sin empaquetar nada: en milisegundos y en cada corrida de la suite.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

type Paquete = { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; optionalDependencies?: Record<string, string> }
type Entrada = Paquete & { dev?: boolean; optional?: boolean; link?: boolean; resolved?: string }
type Lock = { packages: Record<string, Entrada> }

const APP = join(__dirname, '..', '..')
const leer = <T>(f: string): T => JSON.parse(readFileSync(join(APP, f), 'utf8'))

/** Dónde instaló npm la dependencia `nombre` pedida desde el paquete de la clave `desde` (la resolución de Node). */
function resolver(lock: Lock, desde: string, nombre: string): string | null {
  let base = desde
  for (;;) {
    const clave = base ? `${base}/node_modules/${nombre}` : `node_modules/${nombre}`
    if (lock.packages[clave]) return clave
    if (!base) return null
    const corte = base.lastIndexOf('/node_modules/')
    base = corte === -1 ? '' : base.slice(0, corte)
  }
}

/** Lo que el lockfile marca como de desarrollo pero cuelga de las dependencias de la app (lo que faltaría al instalarla). */
function dependenciasQueNoViajarian(paquete: Paquete, lock: Lock): string[] {
  const malas = new Set<string>()
  const vistas = new Set<string>()
  const pendientes: { desde: string; nombre: string; opcional: boolean }[] = Object.keys(paquete.dependencies ?? {}).map((nombre) => ({ desde: '', nombre, opcional: false }))
  while (pendientes.length) {
    const { desde, nombre, opcional } = pendientes.pop()!
    const clave = resolver(lock, desde, nombre)
    if (!clave) {
      if (!opcional) malas.add(`${nombre} (pedido por ${desde || 'la app'}, y no está en el lockfile)`)
      continue
    }
    if (vistas.has(clave)) continue
    vistas.add(clave)
    const e = lock.packages[clave]
    if (e.dev) malas.add(clave.replace(/^node_modules\//, ''))
    const real = e.link && e.resolved ? e.resolved : clave
    // lo que cuelga de un paquete opcional (de otra plataforma, p. ej. el wasm de tailwind) también es opcional
    const deOpcional = opcional || e.optional === true
    for (const n of Object.keys(e.dependencies ?? {})) pendientes.push({ desde: real, nombre: n, opcional: deOpcional })
    for (const n of Object.keys(e.optionalDependencies ?? {})) pendientes.push({ desde: real, nombre: n, opcional: true })
  }
  return [...malas].sort()
}

describe('lo que la app necesita viaja en la versión instalada', () => {
  const paquete = leer<Paquete>('package.json')
  const lock = leer<Lock>('package-lock.json')

  it('ningún paquete está a la vez en dependencies y en devDependencies', () => {
    const dev = new Set(Object.keys(paquete.devDependencies ?? {}))
    expect(Object.keys(paquete.dependencies ?? {}).filter((n) => dev.has(n))).toEqual([])
  })

  it('el lockfile no marca como de desarrollo nada de lo que cuelga de las dependencias de la app', () => {
    expect(dependenciasQueNoViajarian(paquete, lock)).toEqual([])
  })

  it('la guarda ve el fallo del 7-nov: una dependencia que el lockfile marca como de desarrollo', () => {
    const roto: Lock = { packages: { '': {}, 'node_modules/a': { dependencies: { b: '1' } }, 'node_modules/b': { dev: true }, 'node_modules/c': { dev: true } } }
    expect(dependenciasQueNoViajarian({ dependencies: { a: '1' }, devDependencies: { c: '1' } }, roto)).toEqual(['b'])
  })

  it('resuelve como Node: la copia anidada manda sobre la de arriba', () => {
    const lockAnidado: Lock = {
      packages: { '': {}, 'node_modules/a': { dependencies: { b: '2' } }, 'node_modules/a/node_modules/b': {}, 'node_modules/b': { dev: true } },
    }
    expect(dependenciasQueNoViajarian({ dependencies: { a: '1' } }, lockAnidado)).toEqual([])
  })

  it('una dependencia opcional que no está (de otra plataforma) no es un fallo; una obligatoria sí', () => {
    const l: Lock = { packages: { '': {}, 'node_modules/a': { optionalDependencies: { 'solo-mac': '1' }, dependencies: { falta: '1' } } } }
    expect(dependenciasQueNoViajarian({ dependencies: { a: '1' } }, l)).toEqual(['falta (pedido por node_modules/a, y no está en el lockfile)'])
  })

  it('lo que cuelga de un paquete opcional también es opcional', () => {
    const l: Lock = { packages: { '': {}, 'node_modules/a': { optionalDependencies: { w: '1' } }, 'node_modules/w': { optional: true, dependencies: { 'solo-wasm': '1' } } } }
    expect(dependenciasQueNoViajarian({ dependencies: { a: '1' } }, l)).toEqual([])
  })
})
