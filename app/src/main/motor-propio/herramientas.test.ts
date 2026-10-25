import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CLASE, dentro, manosDe, tituloDe } from './herramientas'

let raiz = '', copia = '', fuera = ''
const permisos: { titulo: string; clase: string }[] = []
let responder = true
const manos = (extra: object = {}) => manosDe({ cwd: copia, pedirPermiso: async (p) => { permisos.push(p); return responder }, ...extra })

beforeEach(async () => {
  raiz = await mkdtemp(join(tmpdir(), 'esme-manos-'))
  copia = join(raiz, 'copia'); fuera = join(raiz, 'fuera')
  await mkdir(join(copia, 'src'), { recursive: true }); await mkdir(fuera)
  await writeFile(join(copia, 'src', 'reloj.ts'), 'export const hora = () => "12:00"\n// el reloj\n')
  await writeFile(join(fuera, 'secreto.txt'), 'no debe leerse')
  permisos.length = 0; responder = true
})
afterEach(async () => { await rm(raiz, { recursive: true, force: true }) })

describe('la jaula: nada sale de la copia de la tarea', () => {
  it('ni con «..», ni con una ruta absoluta, ni por un enlace simbólico que apunta fuera', async () => {
    await symlink(fuera, join(copia, 'atajo'))
    await expect(dentro(copia, '../fuera/secreto.txt')).rejects.toThrow(/fuera de la copia/)
    await expect(dentro(copia, join(fuera, 'secreto.txt'))).rejects.toThrow(/fuera de la copia/)
    await expect(dentro(copia, 'atajo/secreto.txt')).rejects.toThrow(/fuera de la copia/)
    await expect(manos().leer({ ruta: 'atajo/secreto.txt' })).rejects.toThrow(/fuera de la copia/)
  })
  it('lo de dentro sí, también lo que aún no existe (para crearlo)', async () => {
    expect(await dentro(copia, 'src/reloj.ts')).toMatch(/copia\/src\/reloj\.ts$/)
    expect(await dentro(copia, 'src/nuevo/fichero.ts')).toMatch(/copia\/src\/nuevo\/fichero\.ts$/)
  })
})

describe('las manos de Esme en la copia', () => {
  it('lee un fichero con sus números de línea, entero o por tramos', async () => {
    expect(await manos().leer({ ruta: 'src/reloj.ts' })).toBe('«src/reloj.ts» · líneas 1-2 de 2\n1: export const hora = () => "12:00"\n2: // el reloj')
    expect(await manos().leer({ ruta: 'src/reloj.ts', desde: 2, limite: 1 })).toBe('«src/reloj.ts» · líneas 2-2 de 2\n2: // el reloj')
  })
  it('lista una carpeta (las carpetas, con su barra) y busca en el código saltándose .git y node_modules', async () => {
    await mkdir(join(copia, 'node_modules', 'x'), { recursive: true }); await writeFile(join(copia, 'node_modules', 'x', 'i.js'), 'reloj')
    await mkdir(join(copia, '.git')); await writeFile(join(copia, '.git', 'HEAD'), 'reloj')
    expect(await manos().listar({})).toEqual(expect.arrayContaining(['src/', 'node_modules/']))
    expect(await manos().buscar({ patron: 'reloj' })).toEqual(['src/reloj.ts:2: // el reloj'])
  })
  it('escribir y editar piden permiso como «edit»; sin él, no tocan nada', async () => {
    await manos().escribir({ ruta: 'src/nuevo/a.ts', contenido: 'hola' })
    expect(await readFile(join(copia, 'src', 'nuevo', 'a.ts'), 'utf8')).toBe('hola')
    responder = false
    await expect(manos().editar({ ruta: 'src/reloj.ts', viejo: '12:00', nuevo: '12:01' })).rejects.toThrow(/permiso/)
    expect(await readFile(join(copia, 'src', 'reloj.ts'), 'utf8')).toContain('12:00')
    expect(permisos.map((p) => p.clase)).toEqual(['edit', 'edit'])
  })
  it('editar cambia un trozo que aparece una vez; si no está, o está varias veces sin pedirlo, lo dice', async () => {
    await manos().editar({ ruta: 'src/reloj.ts', viejo: '12:00', nuevo: '12:01' })
    expect(await readFile(join(copia, 'src', 'reloj.ts'), 'utf8')).toContain('12:01')
    await expect(manos().editar({ ruta: 'src/reloj.ts', viejo: 'no está', nuevo: 'x' })).rejects.toThrow(/no aparece/)
    await writeFile(join(copia, 'b.ts'), 'a a a')
    await expect(manos().editar({ ruta: 'b.ts', viejo: 'a', nuevo: 'b' })).rejects.toThrow(/aparece 3 veces/)
    await manos().editar({ ruta: 'b.ts', viejo: 'a', nuevo: 'b', todas: true })
    expect(await readFile(join(copia, 'b.ts'), 'utf8')).toBe('b b b')
  })
  it('ejecutar pide permiso como «execute», corre en la copia y devuelve su salida; si falla, falla con ella', async () => {
    expect(await manos().ejecutar({ orden: 'pwd && echo hola' })).toMatch(/copia\nhola/)
    await expect(manos().ejecutar({ orden: 'echo roto >&2; exit 3' })).rejects.toThrow(/código 3[\s\S]*roto/)
    expect(permisos.every((p) => p.clase === 'execute')).toBe(true)
  })
  it('una orden que no acaba se corta a su tiempo', async () => {
    await expect(manos({ ordenMs: 300 }).ejecutar({ orden: 'sleep 5' })).rejects.toThrow(/tiempo/)
  })
  it('las órdenes ven solo su entorno: lo que no se les da (tus secretos) no existe para ellas', async () => {
    process.env.ESME_PRUEBA_SECRETO = 'no-deberia-verse'
    try {
      expect(await manos({ entorno: { PATH: process.env.PATH ?? '', SALUDO: 'hola' } }).ejecutar({ orden: 'echo "[$SALUDO][$ESME_PRUEBA_SECRETO]"' })).toContain('[hola][]')
    } finally { delete process.env.ESME_PRUEBA_SECRETO }
  })
})

describe('cómo se ven en el Taller', () => {
  it('cada herramienta con su clase y un título que se entiende', () => {
    expect(CLASE).toMatchObject({ leer: 'read', listar: 'search', buscar: 'search', escribir: 'edit', editar: 'edit', ejecutar: 'execute' })
    expect(tituloDe('leer', { ruta: 'src/reloj.ts' })).toBe('Leer src/reloj.ts')
    expect(tituloDe('buscar', { patron: 'hora' })).toBe('Buscar «hora»')
    expect(tituloDe('ejecutar', { orden: 'pnpm test' })).toBe('pnpm test')
    expect(tituloDe('rara', {})).toBe('rara')
  })
})


describe('leer v2: lo justo, numerado y sin llenar el contexto (OpenCode, Gemini, Cline)', () => {
  it('pagina de 2000 en 2000 líneas y avisa de cómo seguir; al final, no', async () => {
    await writeFile(join(copia, 'largo.txt'), Array.from({ length: 5000 }, (_, i) => `línea ${i + 1}`).join('\n') + '\n')
    const primera = await manos().leer({ ruta: 'largo.txt' })
    expect(primera.split('\n')[0]).toBe('«largo.txt» · líneas 1-2000 de 5000')
    expect(primera.split('\n').at(-1)).toBe('[Continúa con desde: 2001]')
    const ultima = await manos().leer({ ruta: 'largo.txt', desde: 4500, limite: 1000 })
    expect(ultima.split('\n')[0]).toBe('«largo.txt» · líneas 4500-5000 de 5000')
    expect(ultima.split('\n').at(-1)).toBe('5000: línea 5000')
  })
  it('una línea enorme se recorta (y lo dice)', async () => {
    await writeFile(join(copia, 'min.js'), 'x'.repeat(3000))
    const l = (await manos().leer({ ruta: 'min.js' })).split('\n')[1]
    expect(l).toBe(`1: ${'x'.repeat(2000)}… [línea recortada: 3000 caracteres]`)
  })
  it('una carpeta se lista; un fichero vacío lo dice', async () => {
    expect(await manos().leer({ ruta: 'src' })).toBe('«src» es una carpeta:\nreloj.ts')
    await writeFile(join(copia, 'vacio.txt'), '')
    expect(await manos().leer({ ruta: 'vacio.txt' })).toBe('«vacio.txt» está vacío.')
  })
  it('si no existe, propone los nombres más parecidos que sí existen', async () => {
    await writeFile(join(copia, 'src', 'relojes.ts'), ''); await writeFile(join(copia, 'src', 'otro.ts'), '')
    await expect(manos().leer({ ruta: 'src/relog.ts' })).rejects.toThrow('No existe «src/relog.ts». ¿Quisiste decir: src/reloj.ts, src/relojes.ts, src/otro.ts?')
  })
})
