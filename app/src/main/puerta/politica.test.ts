import { describe, expect, it } from 'vitest'
import { join, sep } from 'node:path'
import {
  carpetaPermitida, clienteDe, esfuerzoPermitido, huella, marcarUso, nuevoCliente, origenDe, POLITICA_DE_SERIE, politicaDe, PREFIJO_TOKEN,
  puedeEmpezar, quienPidio, quitarCliente, validarCambio, MAX_CLIENTES, type PoliticaPuerta,
} from './politica'

const base = (mas: Partial<PoliticaPuerta> = {}): PoliticaPuerta => ({ ...POLITICA_DE_SERIE, carpetas: [], clientes: [], ...mas })
// un azar que no lo es: cada llamada devuelve bytes distintos y conocidos
const azarFijo = () => { let n = 0; return (bytes: number) => Buffer.alloc(bytes, ++n) }
const RAIZ = sep === '\\' ? 'C:\\' : '/'
const ruta = (...p: string[]) => join(RAIZ, ...p)

describe('la política de serie', () => {
  it('está apagada, no aplica nunca, no permite ninguna carpeta y no tiene clientes', () => {
    expect(POLITICA_DE_SERIE).toMatchObject({ encendida: false, aplicar: 'nunca', carpetas: [], clientes: [], maxALaVez: 3, esfuerzoMax: 'normal' })
  })

  it('lo guardado que no se entiende vuelve a lo de serie, nunca a algo más permisivo', () => {
    const p = politicaDe({ encendida: 'sí', aplicar: 'a veces', carpetas: ['relativa'], maxALaVez: 999, esfuerzoMax: 'infinito', puerto: 80, clientes: [{ id: 'x' }, 'nada'] })
    expect(p).toEqual({ ...POLITICA_DE_SERIE })
    expect(politicaDe(null)).toEqual({ ...POLITICA_DE_SERIE })
    expect(politicaDe('basura')).toEqual({ ...POLITICA_DE_SERIE })
  })

  it('lo guardado válido se respeta, y cada edición tiene su puerto de serie', () => {
    const cliente = { id: 'abcdef012345', nombre: 'Codex', hash: 'a'.repeat(64), creado: 5 }
    const p = politicaDe({ encendida: true, aplicar: 'preguntar', carpetas: [ruta('p', 'web')], maxALaVez: 5, esfuerzoMax: 'a-fondo', puerto: 5000, clientes: [cliente] })
    expect(p).toEqual({ encendida: true, aplicar: 'preguntar', carpetas: [ruta('p', 'web')], maxALaVez: 5, esfuerzoMax: 'a-fondo', puerto: 5000, clientes: [cliente] })
    expect(politicaDe({}, 47332).puerto).toBe(47332)
  })
})

describe('los clientes y su token', () => {
  it('el token se enseña una vez: la política solo guarda su huella', () => {
    const r = nuevoCliente(base(), 'Claude Code', { ahora: 100, azar: azarFijo() })
    if (!r.ok) throw new Error(r.error)
    expect(r.token.startsWith(PREFIJO_TOKEN)).toBe(true)
    expect(r.token.length).toBeGreaterThan(40)
    expect(r.cliente).toMatchObject({ nombre: 'Claude Code', creado: 100, hash: huella(r.token) })
    expect(JSON.stringify(r.politica)).not.toContain(r.token)
    expect(JSON.stringify(r.politica)).not.toContain(r.token.slice(PREFIJO_TOKEN.length))
  })

  it('el token abre a su dueño y a nadie más', () => {
    const azar = azarFijo()
    const a = nuevoCliente(base(), 'Claude Code', { ahora: 1, azar })
    if (!a.ok) throw new Error(a.error)
    const b = nuevoCliente(a.politica, 'Codex', { ahora: 2, azar })
    if (!b.ok) throw new Error(b.error)
    expect(a.token).not.toBe(b.token)
    expect(clienteDe(b.politica, a.token)?.nombre).toBe('Claude Code')
    expect(clienteDe(b.politica, b.token)?.nombre).toBe('Codex')
    expect(clienteDe(b.politica, a.token + 'x')).toBeNull()
    expect(clienteDe(b.politica, a.token.slice(0, -1))).toBeNull()
    expect(clienteDe(b.politica, '')).toBeNull()
    expect(clienteDe(b.politica, undefined)).toBeNull()
    expect(clienteDe(b.politica, a.cliente.hash)).toBeNull()   // la huella guardada no sirve de llave
    expect(clienteDe(b.politica, PREFIJO_TOKEN + a.cliente.hash)).toBeNull()
  })

  it('quitar un cliente le quita la llave en el acto, y solo a él', () => {
    const azar = azarFijo()
    const a = nuevoCliente(base(), 'Claude Code', { ahora: 1, azar })
    if (!a.ok) throw new Error(a.error)
    const b = nuevoCliente(a.politica, 'Codex', { ahora: 2, azar })
    if (!b.ok) throw new Error(b.error)
    const sin = quitarCliente(b.politica, a.cliente.id)
    if (!sin.ok) throw new Error(sin.error)
    expect(clienteDe(sin.politica, a.token)).toBeNull()
    expect(clienteDe(sin.politica, b.token)?.id).toBe(b.cliente.id)
    expect(quitarCliente(sin.politica, a.cliente.id)).toEqual({ ok: false, error: 'No conozco ese programa.' })
  })

  it('sin nombre no hay cliente, el nombre se limpia y hay un tope de clientes', () => {
    expect(nuevoCliente(base(), '   ', { ahora: 1 }).ok).toBe(false)
    expect(nuevoCliente(base(), 42, { ahora: 1 }).ok).toBe(false)
    const r = nuevoCliente(base(), '  Claude:\n Code  ', { ahora: 1, azar: azarFijo() })
    expect(r.ok && r.cliente.nombre).toBe('Claude Code')
    let p = base()
    const azar = azarFijo()
    for (let i = 0; i < MAX_CLIENTES; i++) { const x = nuevoCliente(p, `c${i}`, { ahora: i, azar }); if (!x.ok) throw new Error(x.error); p = x.politica }
    expect(nuevoCliente(p, 'uno más', { ahora: 99, azar }).ok).toBe(false)
  })

  it('apunta cuándo se usó la llave sin tocar a los demás', () => {
    const a = nuevoCliente(base(), 'Codex', { ahora: 1, azar: azarFijo() })
    if (!a.ok) throw new Error(a.error)
    expect(marcarUso(a.politica, a.cliente.id, 77).clientes[0].usado).toBe(77)
    expect(marcarUso(a.politica, 'otro', 77).clientes[0].usado).toBeUndefined()
  })

  it('cada tarea lleva quién la pidió, y se lee de vuelta', () => {
    const o = origenDe({ id: 'abcdef012345', nombre: 'Claude Code' })
    expect(o).toBe('puerta:abcdef012345:Claude Code')
    expect(quienPidio(o)).toEqual({ id: 'abcdef012345', nombre: 'Claude Code' })
    expect(quienPidio('fuera')).toBeNull()
    expect(quienPidio(undefined)).toBeNull()
    expect(quienPidio('puerta:sin-nombre')).toBeNull()
  })
})

describe('las carpetas', () => {
  const p = base({ carpetas: [ruta('p', 'web')] })

  it('sin carpeta, una nueva y vacía: siempre se puede', () => {
    expect(carpetaPermitida(base(), undefined)).toEqual({ ok: true, carpeta: null })
    expect(carpetaPermitida(base(), null)).toEqual({ ok: true, carpeta: null })
    expect(carpetaPermitida(base(), '')).toEqual({ ok: true, carpeta: null })
  })

  it('la carpeta permitida y lo que cuelga de ella, sí', () => {
    expect(carpetaPermitida(p, ruta('p', 'web'))).toEqual({ ok: true, carpeta: ruta('p', 'web') })
    expect(carpetaPermitida(p, ruta('p', 'web', 'app', 'src'))).toEqual({ ok: true, carpeta: ruta('p', 'web', 'app', 'src') })
    expect(carpetaPermitida(p, ruta('p', 'web') + sep)).toEqual({ ok: true, carpeta: ruta('p', 'web') })
  })

  it('cualquier otra ruta se rechaza con un error que dice cuáles valen', () => {
    for (const mala of [ruta('p'), ruta('p', 'web-secreta'), ruta('p', 'webs'), ruta('otra'), RAIZ, ruta('p', 'web', '..', 'otra'), ruta('p', 'web', '..')]) {
      const r = carpetaPermitida(p, mala)
      expect(r.ok, mala).toBe(false)
      if (!r.ok) expect(r.error).toContain(ruta('p', 'web'))
    }
    const sinNinguna = carpetaPermitida(base(), ruta('p', 'web'))
    expect(sinNinguna.ok).toBe(false)
    if (!sinNinguna.ok) expect(sinNinguna.error).toContain('no hay ninguna permitida')
  })

  it('una ruta relativa o que no es texto se rechaza', () => {
    expect(carpetaPermitida(p, 'web').ok).toBe(false)
    expect(carpetaPermitida(p, './web').ok).toBe(false)
    expect(carpetaPermitida(p, 42).ok).toBe(false)
    expect(carpetaPermitida(p, ruta('p', 'web') + '\0x').ok).toBe(false)
    // ni aunque, resuelta desde donde corre Esme, cayera dentro de una permitida: lo relativo depende de quién lo lea
    expect(carpetaPermitida(base({ carpetas: [process.cwd()] }), 'src').ok).toBe(false)
    expect(carpetaPermitida(base({ carpetas: [process.cwd()] }), join(process.cwd(), 'src')).ok).toBe(true)
  })

  it('un enlace dentro de una carpeta permitida no saca de ella', () => {
    const real = (r: string) => (r === ruta('p', 'web', 'enlace') ? ruta('casa', 'secretos') : r)
    expect(carpetaPermitida(p, ruta('p', 'web', 'enlace'), real).ok).toBe(false)
    // y una carpeta permitida que es un enlace vale por adonde apunta
    const real2 = (r: string) => r.replace(ruta('atajo'), ruta('p', 'web'))
    expect(carpetaPermitida(base({ carpetas: [ruta('atajo')] }), ruta('p', 'web', 'src'), real2)).toEqual({ ok: true, carpeta: ruta('p', 'web', 'src') })
  })

  it('una carpeta que no existe (no se puede resolver) se rechaza sin romper', () => {
    const real = () => { throw new Error('ENOENT') }
    expect(carpetaPermitida(p, ruta('p', 'web'), real)).toEqual({ ok: false, error: `No encuentro la carpeta «${ruta('p', 'web')}».` })
  })
})

describe('el esfuerzo, el cupo y los cambios', () => {
  it('el esfuerzo pedido se recorta al tope, y se dice', () => {
    const p = base({ esfuerzoMax: 'normal' })
    expect(esfuerzoPermitido(p, undefined)).toEqual({ ok: true, recortado: false })
    expect(esfuerzoPermitido(p, 'rapido')).toEqual({ ok: true, esfuerzo: 'rapido', recortado: false })
    expect(esfuerzoPermitido(p, 'normal')).toEqual({ ok: true, esfuerzo: 'normal', recortado: false })
    expect(esfuerzoPermitido(p, 'a-fondo')).toEqual({ ok: true, esfuerzo: 'normal', recortado: true })
    expect(esfuerzoPermitido(p, 'maximo')).toEqual({ ok: true, esfuerzo: 'normal', recortado: true })
    expect(esfuerzoPermitido(base({ esfuerzoMax: 'maximo' }), 'maximo')).toEqual({ ok: true, esfuerzo: 'maximo', recortado: false })
    expect(esfuerzoPermitido(p, 'turbo').ok).toBe(false)
  })

  it('no empieza otra tarea de fuera si ya hay el tope a la vez', () => {
    const p = base({ maxALaVez: 3 })
    expect(puedeEmpezar(p, 0).ok).toBe(true)
    expect(puedeEmpezar(p, 2).ok).toBe(true)
    expect(puedeEmpezar(p, 3).ok).toBe(false)
    expect(puedeEmpezar(p, 4).ok).toBe(false)
    expect(puedeEmpezar(base({ maxALaVez: 1 }), 1)).toMatchObject({ ok: false, error: expect.stringContaining('1 tarea pedida') })
  })

  it('un cambio solo trae ajustes conocidos y valores válidos; los clientes no se tocan por ahí', () => {
    expect(validarCambio({ encendida: true, aplicar: 'preguntar', maxALaVez: 2, esfuerzoMax: 'a-fondo', puerto: 5000, carpetas: [ruta('p', 'web'), ruta('p', 'web')] }))
      .toEqual({ ok: true, valor: { encendida: true, aplicar: 'preguntar', maxALaVez: 2, esfuerzoMax: 'a-fondo', puerto: 5000, carpetas: [ruta('p', 'web')] } })
    for (const malo of [null, [], {}, { encendida: 'sí' }, { aplicar: 'quizá' }, { maxALaVez: 0 }, { maxALaVez: 11 }, { maxALaVez: 1.5 }, { esfuerzoMax: 'x' },
      { puerto: 80 }, { puerto: 0 }, { puerto: 70000 }, { carpetas: ['relativa'] }, { carpetas: 'no' }, { clientes: [] }, { otra: 1 },
      { encendida: true, clientes: [] }, { encendida: true, otra: 1 }]) {
      expect(validarCambio(malo).ok, JSON.stringify(malo)).toBe(false)
    }
  })
})
