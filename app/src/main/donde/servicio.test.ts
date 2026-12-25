import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { comprobarSalida, type Contexto } from '../empresa/control'
import { leerPolitica, type Politica } from '../empresa/politica'
import type { HechoAuditoria } from '../empresa/auditoria'
import { lugarLocal } from './disco'
import type { Lugar } from './lugar'
import { correrReal, type Correr } from './proceso'
import { ServicioDonde, normalizar, type DepsDonde } from './servicio'
import { lugarSsh } from './ssh'
import type { ConfigLugar } from './tipos'

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })
const tmp = (p: string) => { const d = mkdtempSync(join(tmpdir(), p)); dirs.push(d); return d }

/** La política de una organización, con el control de verdad (empresa/control.ts). */
function organizacion(datos: object | null) {
  const anotado: HechoAuditoria[] = []
  const r = leerPolitica({ formato: 'esme-politica/1', organizacion: { id: 'acme', nombre: 'Acme' }, version: 1, ...(datos ? { datos } : {}) })
  if (!r.ok) throw new Error(r.motivo)
  const pol: Politica = r.politica
  const ctx: Contexto = { politica: () => pol, danada: () => null, gasto: () => ({ dia: 0, mes: 0 }), rutas: { casa: '/home/ana' }, auditar: (h) => anotado.push(h), local: () => false }
  return { salidaVetada: (s: Parameters<typeof comprobarSalida>[1], o?: { silencio?: boolean }) => comprobarSalida(ctx, s, o), anotado }
}

const claves = new Map<string, string>()
function servicio(o: Partial<DepsDonde> = {}) {
  const fichero = join(tmp('esme-donde-estado-'), 'donde.json')
  const s = new ServicioDonde({ fichero, clave: (id) => claves.get(id), guardarClave: (id, v) => claves.set(id, v), quitarClave: (id) => claves.delete(id),
    salidaVetada: () => null, ...o })
  return { s, fichero }
}
function repo(): string {
  const d = realpathSync(tmp('esme-donde-copia-'))
  const g = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: d })
  g('init', '-q'); writeFileSync(join(d, 'a.txt'), 'uno\n'); mkdirSync(join(d, 'app')); writeFileSync(join(d, 'app', 'b.txt'), 'b\n')
  g('add', '-A'); g('commit', '-q', '-m', 'base')
  return d
}

describe('añadir, quitar y elegir sitios', () => {
  it('normaliza campo a campo y rechaza lo raro', () => {
    expect(normalizar({ clase: 'ssh', host: 'build.ejemplo.test', puerto: 22, malicioso: 'x' }, 'ssh-00000000')).toEqual({ clase: 'ssh', id: 'ssh-00000000', nombre: 'Mi servidor', host: 'build.ejemplo.test', puerto: 22 })
    expect(normalizar({ clase: 'ssh', host: '-oProxyCommand=x' }, 'i')).toMatch(/no es un nombre de servidor/)
    expect(normalizar({ clase: 'contenedor', imagen: '--privileged' }, 'i')).toMatch(/imagen/)
    expect(normalizar({ clase: 'nube', servicio: 'e2b' }, 'i')).toMatch(/Daytona/)
    expect(normalizar({ clase: 'nube', url: 'http://x.test' }, 'i')).toMatch(/https/)
    expect(normalizar({ clase: 'local' }, 'i')).toMatch(/contenedor/)
  })
  it('la clave de la nube va al llavero y no al fichero; se guarda, se elige y se quita', () => {
    const { s, fichero } = servicio()
    const r = s.anadir({ clase: 'nube', servicio: 'daytona', nombre: 'Mi Daytona', clave: 'clave-falsa-nube' })
    expect(r.ok).toBe(true)
    const id = (r as { id: string }).id
    expect(id).toMatch(/^nube-[0-9a-f]{8}$/)
    expect(claves.get(id)).toBe('clave-falsa-nube')
    expect(readFileSync(fichero, 'utf8')).not.toContain('clave-falsa-nube')
    expect(s.elegir(id)).toEqual({ ok: true, porDefecto: id })
    // otra instancia lee lo guardado
    const otra = new ServicioDonde({ fichero, clave: (x) => claves.get(x), guardarClave: () => {}, quitarClave: () => {}, salidaVetada: () => null })
    expect(otra.porDefecto).toBe(id)
    expect(s.quitar('local').ok).toBe(false)
    expect(s.quitar(id)).toEqual({ ok: true })
    expect(claves.has(id)).toBe(false)
    expect(s.porDefecto).toBe('local')
    expect(s.elegir('no-existe').ok).toBe(false)
    expect(s.elegir(null)).toEqual({ ok: true, porDefecto: 'local' })
  })
})

describe('la lista dice qué hay y por qué falta lo que falta', () => {
  it('sin ssh ni contenedores en el sistema, y sin clave de la nube', async () => {
    const nada: Correr = async () => ({ codigo: null, salida: Buffer.alloc(0), error: 'ENOENT', motivo: 'no-corre' })
    const { s } = servicio({ correr: nada })
    s.anadir({ clase: 'contenedor' }); s.anadir({ clase: 'ssh', host: 'build.ejemplo.test' }); s.anadir({ clase: 'nube' })
    const { lugares, porDefecto } = await s.lista()
    expect(porDefecto).toBe('local')
    expect(lugares.map((l) => [l.clase, l.disponible, l.sale])).toEqual([['local', true, false], ['contenedor', false, false], ['ssh', false, true], ['nube', false, true]])
    expect(lugares[1].motivo).toMatch(/No hay contenedores/)
    expect(lugares[2].motivo).toMatch(/No encuentro ssh/)
    expect(lugares[3].motivo).toMatch(/Falta tu clave/)
    expect(lugares[1].red).toBe(false)
  })
  it('con una política «solo locales», ssh y nube no están disponibles y lo dice tu organización; el contenedor sí', async () => {
    const org = organizacion({ salida: 'locales' })
    const hay: Correr = async () => ({ codigo: 0, salida: Buffer.alloc(0), error: '' })
    const { s } = servicio({ correr: hay, salidaVetada: org.salidaVetada })
    s.anadir({ clase: 'contenedor' }); s.anadir({ clase: 'ssh', host: 'build.ejemplo.test', nombre: 'El de casa' }); s.anadir({ clase: 'nube', clave: 'falsa' })
    const { lugares } = await s.lista()
    expect(lugares.find((l) => l.clase === 'contenedor')?.disponible).toBe(true)
    expect(lugares.find((l) => l.clase === 'ssh')?.motivo).toMatch(/Acme\) no deja que tu trabajo salga de este ordenador.*El de casa/)
    expect(lugares.find((l) => l.clase === 'nube')?.disponible).toBe(false)
    expect(org.anotado).toEqual([])   // mirar la lista no anota bloqueos
  })
  it('con una lista, solo el servidor que está en ella', async () => {
    const org = organizacion({ salida: 'lista', lista: ['ssh:build.ejemplo.test'] })
    const { s } = servicio({ correr: async () => ({ codigo: 0, salida: Buffer.alloc(0), error: '' }), salidaVetada: org.salidaVetada })
    s.anadir({ clase: 'ssh', host: 'build.ejemplo.test' }); s.anadir({ clase: 'ssh', host: 'otro.ejemplo.test' })
    const ssh = (await s.lista()).lugares.filter((l) => l.clase === 'ssh')
    expect(ssh.map((l) => l.disponible)).toEqual([true, false])
  })
})

describe('probar un sitio de punta a punta', () => {
  it('tu ordenador: cada paso en su recibo', async () => {
    const { s } = servicio()
    const r = await s.probar('local')
    expect(r.ok).toBe(true)
    expect(r.pasos.map((p) => p.paso)).toEqual(['preparar', 'ejecutar', 'escribir', 'traer', 'aplicar', 'cerrar'])
    expect(r.parche).toEqual({ ficheros: 1, lineas: 1 })
    expect(r.frase).toMatch(/funciona/)
  })
  it('un servidor por ssh (falso): el parche vuelve a tu copia', async () => {
    const remoto = tmp('esme-donde-remoto-')
    const falso: Correr = (p, a, x = {}) => (p === 'ssh' ? (a.includes('-O') || a.includes('-V') ? Promise.resolve({ codigo: 0, salida: Buffer.alloc(0), error: '' }) : correrReal('sh', ['-c', a[a.length - 1]], x)) : correrReal(p, a, x))
    const { s } = servicio({ correr: falso })
    const id = (s.anadir({ clase: 'ssh', host: 'build.ejemplo.test', carpeta: remoto }) as { id: string }).id
    const r = await s.probar(id)
    expect(r.frase).toMatch(/funciona/)
    expect(r.ok).toBe(true)
  })
  it('vetado por tu organización: no prepara nada y el recibo dice la frase (y se anota el bloqueo)', async () => {
    const org = organizacion({ salida: 'locales' })
    let preparado = false
    const { s } = servicio({ salidaVetada: org.salidaVetada, lugar: () => ({ id: 'x', clase: 'ssh', nombre: 'x', preparar: async () => { preparado = true; throw new Error('no') } }) })
    const id = (s.anadir({ clase: 'ssh', host: 'build.ejemplo.test' }) as { id: string }).id
    const r = await s.probar(id)
    expect(r.ok).toBe(false)
    expect(r.frase).toMatch(/no deja que tu trabajo salga/)
    expect(preparado).toBe(false)
    expect(org.anotado).toEqual([expect.objectContaining({ tipo: 'bloqueo', regla: 'datos-solo-locales', proveedor: 'ssh:build.ejemplo.test' })])
  })
  it('un fallo dice en qué paso', async () => {
    const { s } = servicio({ lugar: () => ({ id: 'x', clase: 'contenedor', nombre: 'x', preparar: async () => { throw new Error('sin imagen') } }) })
    const id = (s.anadir({ clase: 'contenedor' }) as { id: string }).id
    const r = await s.probar(id)
    expect(r).toMatchObject({ ok: false, pasos: [{ paso: 'preparar', ok: false, nota: 'sin imagen' }] })
    expect(r.frase).toMatch(/falló al preparar: sin imagen/)
  })
})

/** Un sitio de juguete que corre en tu ordenador pero dice ser otro, y cuenta lo que hace. */
function sitioEspia(clase: ConfigLugar['clase']) {
  const hechos: string[] = []
  const lugar = (): Lugar => ({ id: 'e', clase, nombre: 'e', async preparar(c) {
    hechos.push(`preparar ${c.ruta} ${Object.keys(c.entorno).sort().join(',')}`)
    const s = await lugarLocal().preparar({ ...c, entorno: { ...c.entorno, PATH: process.env.PATH ?? '/usr/bin:/bin' } })
    return { ...s, clase, ejecutar: (o, x) => { hechos.push(`ejecutar ${x?.cwd} ${o}`); return s.ejecutar(o, x) }, cerrar: async () => { hechos.push('cerrar'); await s.cerrar() } }
  } })
  return { lugar, hechos }
}

describe('las tareas del motor propio en su sitio', () => {
  it('en tu ordenador no cambia nada', () => {
    const { s } = servicio()
    expect(s.paraMotor({ cwd: '/x' })).toEqual({})
    expect(s.comprobar('/x', 'npm test')).toBeNull()
    expect(s.dondeDe('/x')).toBeNull()
  })
  it('las órdenes y la comprobación del recibo corren en el sitio elegido, con solo lo declarado; se prepara una vez y se cierra', async () => {
    const espia = sitioEspia('contenedor')
    const { s } = servicio({ lugar: espia.lugar, entorno: () => ({ PATH: '/usr/bin', HOME: '/home/ana', OPENAI_API_KEY: 'sk-falsa', NPM_TOKEN: 'npm-falso', LANG: 'C' }) })
    s.elegir((s.anadir({ clase: 'contenedor' }) as { id: string }).id)
    const copia = repo()
    const m = s.paraMotor({ cwd: join(copia, 'app'), permitidas: ['NPM_TOKEN'] })
    expect(s.dondeDe(join(copia, 'app'))).toBeNull()   // aún no corrió nada allí
    const r = await m.ejecutar!('cat b.txt', { cwd: join(copia, 'app'), plazoMs: 10_000 })
    expect(r).toMatchObject({ codigo: 0, salida: 'b\n' })
    await m.ejecutar!('true', { cwd: copia, plazoMs: 10_000 })
    expect(espia.hechos[0]).toBe(`preparar ${copia} LANG,NPM_TOKEN`)   // ni tu PATH ni tu HOME ni la clave sin declarar
    expect(espia.hechos.filter((h) => h.startsWith('preparar'))).toHaveLength(1)
    expect(espia.hechos).toContain('ejecutar app cat b.txt')
    expect(espia.hechos).toContain('ejecutar . true')
    const res = await s.comprobar(join(copia, 'app'), 'exit 1')
    expect(res).toMatchObject({ ok: false, codigo: 1 })
    expect(await s.comprobar(join(copia, 'app'), 'printf %s "$CI" | grep -q 1')).toMatchObject({ ok: true })
    expect(s.dondeDe(join(copia, 'app'))).toMatchObject({ clase: 'contenedor', frase: expect.stringMatching(/contenedor/) })
    m.alCerrar!()
    await new Promise((r) => setTimeout(r, 50))
    expect(espia.hechos.at(-1)).toBe('cerrar')
  })
  it('una sesión ociosa se cierra sola y la siguiente orden la vuelve a preparar', async () => {
    const espia = sitioEspia('contenedor')
    const { s } = servicio({ lugar: espia.lugar, ociosoMs: 30 })
    s.elegir((s.anadir({ clase: 'contenedor' }) as { id: string }).id)
    const copia = repo()
    const m = s.paraMotor({ cwd: copia })
    await m.ejecutar!('true', { cwd: copia, plazoMs: 5000 })
    await new Promise((r) => setTimeout(r, 120))
    expect(espia.hechos.at(-1)).toBe('cerrar')
    await m.ejecutar!('true', { cwd: copia, plazoMs: 5000 })
    expect(espia.hechos.filter((h) => h.startsWith('preparar'))).toHaveLength(2)
    await s.cerrarTodo()
  })
  it('si tu organización no deja salir el trabajo, no se prepara, la orden falla con su frase y el recibo lo dice', async () => {
    const org = organizacion({ salida: 'locales' })
    const espia = sitioEspia('ssh')
    const { s } = servicio({ lugar: espia.lugar, salidaVetada: org.salidaVetada })
    s.elegir((s.anadir({ clase: 'ssh', host: 'build.ejemplo.test', nombre: 'Servidor' }) as { id: string }).id)
    const copia = repo()
    const m = s.paraMotor({ cwd: copia })
    await expect(m.ejecutar!('ls', { cwd: copia, plazoMs: 5000 })).rejects.toThrow(/Acme\) no deja que tu trabajo salga/)
    expect(espia.hechos).toEqual([])
    expect(await s.comprobar(copia, 'npm test')).toMatchObject({ ok: null, motivo: 'no-corre' })
    await expect(m.ejecutar!('ls', { cwd: copia, plazoMs: 5000 })).rejects.toThrow(/Acme/)
    expect(org.anotado.filter((h) => h.tipo === 'bloqueo')).toHaveLength(1)   // un bloqueo por tarea, no uno por orden
    expect(s.dondeDe(copia)).toMatchObject({ clase: 'ssh', vetado: true, frase: expect.stringMatching(/Acme/) })
    expect(s.dondeDe(copia)?.huella).toMatch(/^[0-9a-f]{16}$/)
    expect(JSON.stringify(s.dondeDe(copia))).not.toContain('build.ejemplo.test')
  })
  it('la tarea puede pedir su propio sitio', async () => {
    const espia = sitioEspia('contenedor')
    const { s } = servicio({ lugar: espia.lugar })
    const id = (s.anadir({ clase: 'contenedor' }) as { id: string }).id
    expect(s.paraMotor({ cwd: '/a' })).toEqual({})
    expect(s.paraMotor({ cwd: '/b', config: { donde: id } }).ejecutar).toBeTypeOf('function')
  })
  it('un servidor por ssh (falso) de verdad: el motor escribe allí y aparece en tu copia', async () => {
    const remoto = tmp('esme-donde-remoto-')
    const falso: Correr = (p, a, x = {}) => (p === 'ssh' ? (a.includes('-O') ? Promise.resolve({ codigo: 0, salida: Buffer.alloc(0), error: '' }) : correrReal('sh', ['-c', a[a.length - 1]], x)) : correrReal(p, a, x))
    const { s } = servicio({ correr: falso, lugar: (c) => lugarSsh(c as Parameters<typeof lugarSsh>[0], { correr: falso }) })
    s.elegir((s.anadir({ clase: 'ssh', host: 'build.ejemplo.test', carpeta: remoto }) as { id: string }).id)
    const copia = repo()
    const m = s.paraMotor({ cwd: copia })
    expect((await m.ejecutar!('echo desde-alli > c.txt && echo ok', { cwd: copia, plazoMs: 10_000 })).salida).toContain('ok')
    expect(readFileSync(join(copia, 'c.txt'), 'utf8')).toBe('desde-alli\n')
    m.alCerrar!()
    await s.cerrarTodo()
    expect(existsSync(copia)).toBe(true)
  })
})
