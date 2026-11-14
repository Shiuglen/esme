import { describe, expect, it } from 'vitest'
import { diffNumerado, indiceDeLineas, leerDiff, lineasValidas, rutaGit, tamañoDiff } from './diff'

const DOS_TROZOS = `diff --git a/src/suma.ts b/src/suma.ts
index 1111111..2222222 100644
--- a/src/suma.ts
+++ b/src/suma.ts
@@ -1,4 +1,5 @@
 export function suma(a: number, b: number) {
-  return a - b
+  // antes restaba
+  return a + b
 }

@@ -20,3 +21,3 @@ export const x = 1
 const y = 2
-const z = 3
+const z = 4
 const w = 5
`

const RENOMBRE = `diff --git a/viejo.ts b/nuevo.ts
similarity index 90%
rename from viejo.ts
rename to nuevo.ts
index 3333333..4444444 100644
--- a/viejo.ts
+++ b/nuevo.ts
@@ -3,2 +3,2 @@
 uno
-dos
+DOS
diff --git a/solo-nombre.md b/otro-nombre.md
similarity index 100%
rename from solo-nombre.md
rename to otro-nombre.md
`

const BINARIOS = `diff --git a/logo.png b/logo.png
index 5555555..6666666 100644
Binary files a/logo.png and b/logo.png differ
diff --git a/nuevo.bin b/nuevo.bin
new file mode 100644
index 0000000..7777777
Binary files /dev/null and b/nuevo.bin differ
`

const SIN_SALTO = `diff --git a/a.txt b/a.txt
--- a/a.txt
+++ b/a.txt
@@ -1 +1 @@
-hola
\\ No newline at end of file
+adiós
\\ No newline at end of file
diff --git a/borrado.ts b/borrado.ts
deleted file mode 100644
--- a/borrado.ts
+++ /dev/null
@@ -1,2 +0,0 @@
-uno
-dos
diff --git a/creado.ts b/creado.ts
new file mode 100644
--- /dev/null
+++ b/creado.ts
@@ -0,0 +1,2 @@
+uno
+dos
`

describe('leerDiff', () => {
  it('numera las líneas de la cabeza en varios trozos', () => {
    const [f] = leerDiff(DOS_TROZOS)
    expect(f.ruta).toBe('src/suma.ts')
    expect(f.estado).toBe('cambiado')
    expect(f.trozos).toHaveLength(2)
    expect([...lineasValidas(f)].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 21, 22, 23])
    const borrada = f.trozos[0].lineas.find((l) => l.tipo === '-')!
    expect(borrada).toMatchObject({ base: 2, cabeza: null })
    // la línea de contexto vacía (« » sin más) cuenta
    expect(f.trozos[0].lineas.at(-1)).toMatchObject({ tipo: ' ', texto: '', cabeza: 5 })
  })

  it('una línea borrada no es válida', () => {
    const [f] = leerDiff(DOS_TROZOS)
    const v = lineasValidas(f)
    expect(v.has(6)).toBe(false)   // fuera de los trozos
    expect(v.has(20)).toBe(false)  // antes del segundo trozo en la cabeza
  })

  it('lo borrado al final de un trozo no deja su número de la base como válido', () => {
    const [f] = leerDiff('diff --git a/c.ts b/c.ts\n--- a/c.ts\n+++ b/c.ts\n@@ -1,3 +1,1 @@\n uno\n-dos\n-tres\n')
    expect([...lineasValidas(f)]).toEqual([1])
  })

  it('renombres: con cambios y sin ellos', () => {
    const [a, b] = leerDiff(RENOMBRE)
    expect(a).toMatchObject({ ruta: 'nuevo.ts', anterior: 'viejo.ts', estado: 'renombrado' })
    expect([...lineasValidas(a)]).toEqual([3, 4])
    expect(b).toMatchObject({ ruta: 'otro-nombre.md', anterior: 'solo-nombre.md', estado: 'renombrado', trozos: [] })
    expect(lineasValidas(b).size).toBe(0)
  })

  it('binarios: sin líneas que comentar', () => {
    const fs = leerDiff(BINARIOS)
    expect(fs.map((f) => [f.ruta, f.binario, f.estado])).toEqual([['logo.png', true, 'cambiado'], ['nuevo.bin', true, 'nuevo']])
    expect(fs.every((f) => lineasValidas(f).size === 0)).toBe(true)
  })

  it('sin salto final, borrados y nuevos', () => {
    const [a, borrado, creado] = leerDiff(SIN_SALTO)
    expect(a.trozos[0].lineas.map((l) => [l.tipo, l.texto, !!l.sinSaltoFinal])).toEqual([['-', 'hola', true], ['+', 'adiós', true]])
    expect([...lineasValidas(a)]).toEqual([1])
    expect(borrado).toMatchObject({ ruta: 'borrado.ts', estado: 'borrado' })
    expect(lineasValidas(borrado).size).toBe(0)
    expect(creado).toMatchObject({ ruta: 'creado.ts', estado: 'nuevo' })
    expect([...lineasValidas(creado)]).toEqual([1, 2])
  })

  it('una línea de código que empieza por «--- » o «+++ » dentro de un trozo es código', () => {
    const t = 'diff --git a/x.md b/x.md\n--- a/x.md\n+++ b/x.md\n@@ -1,1 +1,2 @@\n uno\n+++ dos\n'
    const [f] = leerDiff(t)
    expect(f.trozos[0].lineas.map((l) => l.texto)).toEqual(['uno', '++ dos'])
    expect([...lineasValidas(f)]).toEqual([1, 2])
  })

  it('rutas con comillas de git', () => {
    expect(rutaGit('"caf\\303\\251 con espacio.txt"')).toBe('café con espacio.txt')
    const [f] = leerDiff('diff --git "a/caf\\303\\251.txt" "b/caf\\303\\251.txt"\n--- "a/caf\\303\\251.txt"\n+++ "b/caf\\303\\251.txt"\n@@ -1 +1 @@\n-a\n+b\n')
    expect(f.ruta).toBe('café.txt')
  })

  it('CRLF y basura no lo rompen', () => {
    expect(leerDiff('esto no es un diff')).toEqual([])
    const [f] = leerDiff(DOS_TROZOS.replace(/\n/g, '\r\n'))
    expect(lineasValidas(f).size).toBe(8)
  })
})

describe('para el revisor', () => {
  it('el diff numerado da el número de la cabeza a cada línea que existe', () => {
    const { texto, truncado } = diffNumerado(leerDiff(DOS_TROZOS + RENOMBRE))
    expect(truncado).toBe(false)
    expect(texto).toContain('    3 +   return a + b')
    expect(texto).toContain('      -   return a - b')
    expect(texto).toContain('### viejo.ts → nuevo.ts')
  })
  it('se corta y lo dice', () => {
    expect(diffNumerado(leerDiff(DOS_TROZOS + RENOMBRE), 200).truncado).toBe(true)
  })
  it('el índice y el tamaño', () => {
    const fs = leerDiff(DOS_TROZOS + SIN_SALTO)
    expect(indiceDeLineas(fs).get('creado.ts')?.has(2)).toBe(true)
    expect(tamañoDiff(fs)).toEqual({ ficheros: 4, mas: 6, menos: 5 })
  })
})
