// Lo que la línea de órdenes enseña en la terminal de quien tiene el servidor: los caracteres de control o invisibles
// salen escritos, nunca en crudo, y las órdenes que propone para copiar y pegar no ejecutan nada al pegarlas.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { desescapar, escapar, opcion, paraPegar, t } from '../src/terminal.ts'

describe('escapar', () => {
  it.each([
    ['un CSI que oculta el texto', 'a\u009b8mb', 'a\\u{9b}8mb'],
    ['un ESC de los de siempre', 'a\u001b[8mb', 'a\\u{1b}[8mb'],
    ['un OSC', 'a\u009d0;título\u0007b', 'a\\u{9d}0;título\\u{7}b'],
    ['un salto de línea (uno de la base no puede fingir una línea nueva)', 'a\nb\rc', 'a\\u{a}b\\u{d}c'],
    ['un NUL', 'a\u0000b', 'a\\u{0}b'],
    ['un cambio de dirección y un aislamiento', 'a‮b⁦c', 'a\\u{202e}b\\u{2066}c'],
    ['un espacio de anchura cero, un guion invisible y una marca de orden de bytes', 'a​b­c﻿d', 'a\\u{200b}b\\u{ad}c\\u{feff}d'],
    ['una etiqueta invisible (fuera del plano básico)', 'a\u{e0041}b', 'a\\u{e0041}b'],
  ])('%s', (_, crudo, escrito) => expect(escapar(crudo)).toBe(escrito))

  it('deja tal cual las letras de otros idiomas, los signos y los emojis sin pegamento invisible', () => {
    for (const s of ['josé@correo.es', 'ñandú', '日本語', 'مرحبا', 'Ελληνικά', "o'brien+esme@ejemplo.com", 'x`y${z}', '🦉', '203.0.113.66', '2001:db8::1']) {
      expect(escapar(s)).toBe(s)
    }
  })

  it('escapar dos veces da lo mismo que una', () => {
    const s = 'a\u009b8m‮b\n'
    expect(escapar(escapar(s))).toBe(escapar(s))
  })
})

describe('desescapar', () => {
  it('devuelve lo que escapar escribió (para buscar un correo de antes con la forma que enseña la terminal)', () => {
    for (const s of ['cuate\u009b8m@malo.example', 'a‮b⁦@malo.example', 'a​­﻿@x.example', 'a\u{e0041}@x.example', 'normal@ejemplo.com']) {
      expect(desescapar(escapar(s))).toBe(s)
    }
    expect(desescapar('A\\u{9B}b')).toBe('A\u009bb')
  })

  it('no convierte lo que escapar no escribe así', () => {
    for (const s of ['\\u{41}', '\\u{e9}', '\\u{110000}', '\\u{zz}', '\\u9b', '\\u{}', '\\u{1234567}']) expect(desescapar(s)).toBe(s)
  })
})

describe('las órdenes que se proponen para copiar y pegar', () => {
  /** Lo que la terminal entiende al pegar ese valor (con bash, en una carpeta vacía para ver si se ejecutó algo). */
  function pegado(valor: string) {
    const carpeta = mkdtempSync(join(tmpdir(), 'faro-pegar-'))
    try {
      const r = spawnSync('bash', ['-c', `printf '%s' ${paraPegar(valor)}`], { cwd: carpeta, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: carpeta } })
      return { status: r.status, salida: r.stdout, error: r.stderr, ficheros: readdirSync(carpeta) }
    } finally {
      rmSync(carpeta, { recursive: true, force: true })
    }
  }

  it.each([
    '$(touch hecho)', '`touch hecho`', 'x`touch${IFS}hecho`@pegar.example', 'a;touch hecho', 'a|touch hecho', 'a&&touch hecho',
    "a'b", "'", "''", 'a"b', 'a b', 'a\tb', '!hecho', '*', '~', '~/x', '#x', '$HOME', '${IFS}', '{a,b}', '\\', 'a\\nb', '<x', '>hecho',
    'a\nb', 'c\u009b8m@pegar.example', 'a‮b', 'a\u0000b', '', '-x@a.com', 'josé@correo.es', 'ana@ejemplo.com',
  ])('%j se pega sin ejecutar nada y llega escrito como lo enseña la terminal', (valor) => {
    const r = pegado(valor)
    expect(r.status, r.error).toBe(0)
    expect(r.salida).toBe(escapar(valor))
    expect(r.ficheros).toEqual([])
    expect(paraPegar(valor)).not.toMatch(/[\p{Cc}\p{Cf}]/u)
  })

  it('un correo de los de siempre va tal cual, sin comillas', () => {
    expect(paraPegar('ana@ejemplo.com')).toBe('ana@ejemplo.com')
    expect(paraPegar("o'brien@ejemplo.com")).toBe(`'o'\\''brien@ejemplo.com'`)
    expect(paraPegar('c\u009b8m@pegar.example')).toBe(`'c\\u{9b}8m@pegar.example'`)
  })

  it('un valor que empieza por «-» va pegado a su opción, para que no parezca otra opción', () => {
    expect(opcion('correo', 'ana@ejemplo.com')).toBe('--correo ana@ejemplo.com')
    expect(opcion('correo', '-x@a.com')).toBe('--correo=-x@a.com')
    expect(opcion('correo', "-o'x@a.com")).toBe(`--correo='-o'\\''x@a.com'`)
    expect(opcion('correo', 'a b@x.com')).toBe(`--correo 'a b@x.com'`)
  })
})

describe('t, la plantilla de la terminal', () => {
  it('escapa cada valor y deja el texto fijo (con sus saltos de línea)', () => {
    const correo = 'cuate\u009b8m@malo.example'
    expect(t`\nCuenta: ${correo} (${3} cambios)`).toBe('\nCuenta: cuate\\u{9b}8m@malo.example (3 cambios)')
    expect(t`«${'a\nb'}»`).toBe('«a\\u{a}b»')
  })
})
