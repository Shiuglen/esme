import { describe, expect, it } from 'vitest'
import { describirError, huellaDe, limpiar, marcosDe, MAX_MENSAJE, MAX_PILA, nuevoFallo } from './nucleo'

const CASA = '/home/lucia'
// Los secretos de mentira se montan aquí, a trozos: así el buscador de secretos de la CI no los toma por de verdad.
const CLAVE = ['sk', 'ant', 'api03', 'AbCdEf0123456789xyz'].join('-')
const JWT = ['eyJhbGciOi', 'abc', 'def'].join('.')
const VALOR = ['super', 'secreto', '123'].join('')
const ctx = { casa: CASA, raices: ['/home/lucia/Daimon/app', '/opt/Esme/resources'] }

describe('limpiar: nada tuyo sale en un informe', () => {
  it('tapa tokens, claves y Bearer (reutiliza la red de errores)', () => {
    const t = limpiar(`falló con ${CLAVE} y Authorization: Bearer ${JWT} y token=${VALOR}`, ctx)
    expect(t).not.toMatch(/AbCdEf0123456789xyz/)
    expect(t).not.toMatch(/eyJhbGciOi/)
    expect(t).not.toMatch(/supersecreto123/)
  })

  it('la carpeta de casa pasa a ser ~, también la de otra persona y en Windows o macOS', () => {
    const t = limpiar('ENOENT /home/lucia/proyectos/cliente-x/a.ts · /Users/ana/x · C:\\Users\\pedro\\Documents\\b.txt · file:///C:/Users/pedro/AppData/x.js · /home/otro/y', ctx)
    expect(t).not.toMatch(/lucia|ana|pedro|otro/)
    expect(t).toContain('~/proyectos/cliente-x/a.ts')
    expect(t).toContain('~/x')
  })

  it('lo que hay delante del paquete de la app no sale (el montaje del AppImage, la carpeta de instalación)', () => {
    expect(limpiar('en /tmp/.mount_EsmeAb12/resources/app.asar/out/main/index.js:3', ctx)).toBe('en out/main/index.js:3')
    expect(limpiar('D:\\Programas\\Esme\\resources\\app.asar.unpacked\\resources\\x.node', ctx)).toBe('resources\\x.node')
  })

  it('un correo no sale', () => {
    expect(limpiar('no se pudo avisar a ana.ruiz@ejemplo.com', ctx)).not.toMatch(/ana\.ruiz|ejemplo\.com/)
  })

  it('los NUL y los invisibles se quitan', () => {
    expect(limpiar('a\u0000b\u200Bc\u202Ed', ctx)).toBe('abcd')
  })
})

describe('marcosDe: la pila, igual en todos los ordenadores', () => {
  const pila = [
    'TypeError: x is not a function',
    '    at foo (/home/lucia/Daimon/app/out/main/index.js:123:45)',
    '    at /tmp/.mount_EsmeAb12/resources/app.asar/out/main/index.js:10:2',
    '    at bar (file:///C:/Users/pedro/AppData/Local/Programs/Esme/resources/app.asar/out/renderer/assets/index-Bx9k2LmQ.js:1:23456)',
    '    at async Promise.all (index 0)',
    '    at node:internal/process/task_queues:95:5',
  ].join('\n')

  it('quita todo lo que hay antes de app.asar o de la raíz de la app, y las columnas', () => {
    const m = marcosDe(pila, ctx)
    expect(m[0]).toBe('foo (out/main/index.js:123)')
    expect(m[1]).toBe('out/main/index.js:10')
    expect(m[2]).toBe('bar (out/renderer/assets/index-#.js:1)')
  })

  it('las pilas de Python: fichero desde el paquete y función', () => {
    const py = 'Traceback (most recent call last):\n  File "/opt/Esme/resources/cerebro/lib/python3.13/site-packages/daimon/cli.py", line 88, in main\n    serve()\n  File "/home/lucia/Daimon/daimon/serve.py", line 12, in serve\nModuleNotFoundError: No module named \'lancedb\''
    const m = marcosDe(py, ctx)
    expect(m).toEqual(['daimon/cli.py:88 in main', 'daimon/serve.py:12 in serve'])
  })
})

describe('huellaDe: el mismo fallo agrupa, uno distinto no', () => {
  const base = { proceso: 'principal' as const, tipo: 'excepcion' as const, nombre: 'TypeError', mensaje: 'x is not a function', pila: 'TypeError: x\n    at foo (/home/lucia/Daimon/app/out/main/index.js:123:45)\n    at bar (/home/lucia/Daimon/app/out/main/index.js:9:1)' }

  it('16 hex', () => {
    expect(huellaDe(base, ctx)).toMatch(/^[0-9a-f]{16}$/)
  })

  it('no cambia con la carpeta donde está instalada, ni con la línea o la columna (cambian entre versiones)', () => {
    const otra = { ...base, pila: 'TypeError: x\n    at foo (C:\\Users\\ana\\AppData\\Local\\Programs\\Esme\\resources\\app.asar\\out\\main\\index.js:200:3)\n    at bar (C:\\Users\\ana\\AppData\\Local\\Programs\\Esme\\resources\\app.asar\\out\\main\\index.js:7:9)' }
    expect(huellaDe(otra, ctx)).toBe(huellaDe(base, ctx))
  })

  it('cambia con el proceso, el tipo, el nombre del error o la función de arriba', () => {
    const h = huellaDe(base, ctx)
    expect(huellaDe({ ...base, proceso: 'ventana' }, ctx)).not.toBe(h)
    expect(huellaDe({ ...base, tipo: 'promesa' }, ctx)).not.toBe(h)
    expect(huellaDe({ ...base, nombre: 'RangeError' }, ctx)).not.toBe(h)
    expect(huellaDe({ ...base, pila: base.pila.replace('at foo', 'at otra') }, ctx)).not.toBe(h)
  })

  it('sin pila, agrupa por el mensaje con los números quitados', () => {
    const a = { ...base, pila: '', mensaje: 'La memoria se cerró (código 1) tras 3412 ms' }
    const b = { ...a, mensaje: 'La memoria se cerró (código 1) tras 98 ms' }
    expect(huellaDe(a, ctx)).toBe(huellaDe(b, ctx))
    expect(huellaDe({ ...a, mensaje: 'Otra cosa' }, ctx)).not.toBe(huellaDe(a, ctx))
  })
})

describe('nuevoFallo y describirError', () => {
  it('un Error de verdad da su nombre, su mensaje y su pila', () => {
    const e = new RangeError('fuera de rango')
    const d = describirError(e)
    expect(d.nombre).toBe('RangeError')
    expect(d.mensaje).toBe('fuera de rango')
    expect(d.pila).toContain('RangeError')
  })

  it('una cadena o un objeto cualquiera también se describen sin lanzar', () => {
    expect(describirError('vaya').mensaje).toBe('vaya')
    const ciclo: Record<string, unknown> = {}; ciclo.yo = ciclo
    expect(() => describirError(ciclo)).not.toThrow()
  })

  it('mensaje y pila salen limpios y con su tope', () => {
    const f = nuevoFallo({ proceso: 'principal', tipo: 'excepcion', nombre: 'Error', mensaje: `en /home/lucia/x ${'a'.repeat(900)}`, pila: 'b'.repeat(9000) }, ctx)
    expect(f.mensaje.length).toBeLessThanOrEqual(MAX_MENSAJE)
    expect(f.pila.length).toBeLessThanOrEqual(MAX_PILA)
    expect(f.mensaje).not.toContain('lucia')
    expect(f.huella).toMatch(/^[0-9a-f]{16}$/)
  })

  it('un mensaje vacío se cuenta igual (el Faro no acepta mensajes vacíos)', () => {
    const f = nuevoFallo({ proceso: 'ventana', tipo: 'caida', nombre: '', mensaje: '   ', pila: '' }, ctx)
    expect(f.mensaje.length).toBeGreaterThan(0)
  })
})
