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
    const h = manos()
    await h.escribir({ ruta: 'src/nuevo/a.ts', contenido: 'hola' })
    expect(await readFile(join(copia, 'src', 'nuevo', 'a.ts'), 'utf8')).toBe('hola')
    responder = false
    await h.leer({ ruta: 'src/reloj.ts' })
    await expect(h.editar({ ruta: 'src/reloj.ts', viejo: '12:00', nuevo: '12:01' })).rejects.toThrow(/permiso/)
    expect(await readFile(join(copia, 'src', 'reloj.ts'), 'utf8')).toContain('12:00')
    expect(permisos.map((p) => p.clase)).toEqual(['edit', 'edit'])
  })
  it('editar cambia un trozo que aparece una vez; si no está, o está varias veces sin pedirlo, lo dice', async () => {
    const h = manos()
    await h.leer({ ruta: 'src/reloj.ts' })
    await h.editar({ ruta: 'src/reloj.ts', viejo: '12:00', nuevo: '12:01' })
    expect(await readFile(join(copia, 'src', 'reloj.ts'), 'utf8')).toContain('12:01')
    await expect(h.editar({ ruta: 'src/reloj.ts', viejo: 'no está', nuevo: 'x' })).rejects.toThrow(/no aparece/)
    await writeFile(join(copia, 'b.ts'), 'a a a')
    await h.leer({ ruta: 'b.ts' })
    await expect(h.editar({ ruta: 'b.ts', viejo: 'a', nuevo: 'b' })).rejects.toThrow(/aparece 3 veces/)
    await h.editar({ ruta: 'b.ts', viejo: 'a', nuevo: 'b', todas: true })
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

describe('editar v2: la escalera de tolerancia, solo si queda una coincidencia (OpenCode, Codex, Aider, Goose, Cline)', () => {
  const editarEn = async (fichero: string, contenido: string, viejo: string, nuevo: string, todas?: boolean) => {
    await writeFile(join(copia, fichero), contenido)
    const h = manos()
    await h.leer({ ruta: fichero })
    const r = await h.editar({ ruta: fichero, viejo, nuevo, ...(todas ? { todas } : {}) })
    return { r, queda: await readFile(join(copia, fichero), 'utf8') }
  }
  it('exacto: devuelve el cambio como un mini-diff con sus números de línea', async () => {
    const { r } = await editarEn('a.ts', 'uno\nconst h = "12:00"\ntres\n', 'const h = "12:00"', 'const h = "12:01"')
    expect(r).toBe('Editado a.ts:\n- 2: const h = "12:00"\n+ 2: const h = "12:01"')
  })
  it('comillas y guiones tipográficos: casa por equivalencia y lo dice', async () => {
    const { r, queda } = await editarEn('b.md', 'dijo “hola” — y se fue\n', 'dijo "hola" - y se fue', 'dijo "adiós"')
    expect(queda).toBe('dijo "adiós"\n')
    expect(r).toMatch(/casó tras igualar comillas, guiones y espacios duros: revisa que quedó bien/)
  })
  it('espacios al final de las líneas: casa sin ellos', async () => {
    const { queda, r } = await editarEn('c.ts', 'const a = 1\nconst b = 2\n', 'const a = 1   \nconst b = 2  ', 'const a = 10\nconst b = 20')
    expect(queda).toBe('const a = 10\nconst b = 20\n')
    expect(r).toMatch(/espacios al final/)
  })
  it('sangría distinta: casa por las líneas y reaplica la sangría del fichero al texto nuevo', async () => {
    const { queda, r } = await editarEn('d.ts', 'function f() {\n    if (x) {\n        return 1\n    }\n}\n', 'if (x) {\n    return 1\n}', 'if (x) {\n    return 2\n}')
    expect(queda).toBe('function f() {\n    if (x) {\n        return 2\n    }\n}\n')
    expect(r).toMatch(/sangría/)
  })
  it('si un nivel tolerante da dos sitios, no adivina: lo dice', async () => {
    await writeFile(join(copia, 'e.ts'), '  x()\n    x()\n')
    const h = manos(); await h.leer({ ruta: 'e.ts' })
    await expect(h.editar({ ruta: 'e.ts', viejo: 'x()  ', nuevo: 'y()' })).rejects.toThrow(/aparece 2 veces/)
  })
  it('respeta los finales de línea de Windows y la marca BOM', async () => {
    expect((await editarEn('f.txt', 'a\r\nb\r\n', 'a\nb', 'x\ny')).queda).toBe('x\r\ny\r\n')
    expect((await editarEn('g.txt', '﻿hola\n', 'hola', 'adiós')).queda).toBe('﻿adiós\n')
  })
  it('lo que no tiene sentido lo dice antes de pedir permiso: iguales, o el cambio ya está hecho', async () => {
    await writeFile(join(copia, 'h.ts'), 'const h = "12:01"\n')
    const h = manos(); await h.leer({ ruta: 'h.ts' })
    await expect(h.editar({ ruta: 'h.ts', viejo: 'x', nuevo: 'x' })).rejects.toThrow(/iguales/)
    await expect(h.editar({ ruta: 'h.ts', viejo: 'const h = "12:00"', nuevo: 'const h = "12:01"' })).rejects.toThrow(/ya está hecho/)
    expect(permisos).toEqual([])
  })
  it('si no aparece, enseña lo más parecido con su número de línea para que vuelva a intentarlo bien', async () => {
    await writeFile(join(copia, 'i.ts'), 'import x from "y"\nexport const hora = () => "12:00"\nexport default hora\n')
    const h = manos(); await h.leer({ ruta: 'i.ts' })
    await expect(h.editar({ ruta: 'i.ts', viejo: 'export const horas = () => "12:00"', nuevo: 'z' }))
      .rejects.toThrow(/no aparece en i\.ts[\s\S]*Lo más parecido:\n {2}2: export const hora = \(\) => "12:00"/)
  })
  it('si aparece varias veces sin pedir todas, dice dónde (las líneas)', async () => {
    await writeFile(join(copia, 'j.ts'), 'x\ny\nx\ny\nx\n')
    const h = manos(); await h.leer({ ruta: 'j.ts' })
    await expect(h.editar({ ruta: 'j.ts', viejo: 'x', nuevo: 'z' })).rejects.toThrow('El trozo aparece 3 veces en j.ts (líneas 1, 3 y 5): da más contexto para que sea único, o pide cambiarlas todas.')
  })
})

describe('leer antes de escribir, y si cambió, otra vez (Qwen Code, Cline)', () => {
  it('no edita lo que no ha visto: primero leerlo', async () => {
    await expect(manos().editar({ ruta: 'src/reloj.ts', viejo: '12:00', nuevo: '12:01' })).rejects.toThrow('Antes de cambiar «src/reloj.ts», léelo: así no escribes sobre lo que no has visto.')
    expect(permisos).toEqual([])
  })
  it('lo encontrado con buscar cuenta como visto para editar, no para reescribirlo entero', async () => {
    const h = manos()
    await h.buscar({ patron: 'reloj' })
    await h.editar({ ruta: 'src/reloj.ts', viejo: '12:00', nuevo: '12:01' })
    await expect(h.escribir({ ruta: 'src/reloj.ts', contenido: 'todo nuevo' })).rejects.toThrow(/léelo entero/)
    await h.leer({ ruta: 'src/reloj.ts' })
    await h.escribir({ ruta: 'src/reloj.ts', contenido: 'todo nuevo' })
  })
  it('si el fichero cambió desde que lo leyó (otro motor, tú), no lo pisa: que lo lea otra vez', async () => {
    const h = manos()
    await h.leer({ ruta: 'src/reloj.ts' })
    await writeFile(join(copia, 'src', 'reloj.ts'), 'export const hora = () => "13:00"\n// cambiado por otro\n')
    await expect(h.editar({ ruta: 'src/reloj.ts', viejo: '13:00', nuevo: '13:01' })).rejects.toThrow('«src/reloj.ts» cambió desde que lo leíste: léelo otra vez antes de cambiarlo.')
  })
  it('lo que escribe ella misma cuenta como visto: puede seguir editándolo sin releer', async () => {
    const h = manos()
    await h.escribir({ ruta: 'nuevo.ts', contenido: 'const a = 1\n' })
    await h.editar({ ruta: 'nuevo.ts', viejo: 'const a = 1', nuevo: 'const a = 2' })
    await h.editar({ ruta: 'nuevo.ts', viejo: 'const a = 2', nuevo: 'const a = 3' })
    expect(await readFile(join(copia, 'nuevo.ts'), 'utf8')).toBe('const a = 3\n')
  })
})

