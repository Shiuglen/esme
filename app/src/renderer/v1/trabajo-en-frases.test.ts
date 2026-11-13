import { describe, expect, it } from 'vitest'
import { fraseDeTrabajo, type Paso } from './trabajo-en-frases'

const p = (titulo: string, o: Partial<Paso> = {}): Paso => ({ titulo, fallo: false, ...o })

describe('el trabajo, contado en una frase', () => {
  it('lo que hizo el motor propio: leer, buscar, editar y correr una orden', () => {
    expect(fraseDeTrabajo([
      p('Leer expedientes/214-26/demanda.pdf'), p('Leer plantillas/contestacion-2025.docx'), p('Buscar «lucro cesante»'),
      p('Editar escritos/contestacion.md'), p('npm test', { clase: 'execute' }),
    ])).toBe('Leyó demanda.pdf y contestacion-2025.docx, buscó «lucro cesante», editó contestacion.md y corrió `npm test`.')
  })
  it('lo que hizo Claude Code: sus nombres en inglés, sus rutas absolutas y sus órdenes', () => {
    expect(fraseDeTrabajo([
      p('Read /home/ana/portal/src/sesion.ts', { nombre: 'Read', clase: 'read', rutas: ['/home/ana/portal/src/sesion.ts'] }),
      p('Edit /home/ana/portal/src/sesion.ts', { nombre: 'Edit', clase: 'edit', rutas: ['/home/ana/portal/src/sesion.ts'] }),
      p('Write /home/ana/portal/src/sesion.test.ts', { nombre: 'Write', clase: 'edit', rutas: ['/home/ana/portal/src/sesion.test.ts'] }),
      p('Bash: npm test', { nombre: 'Bash', clase: 'execute' }),
      p('Grep «Max-Age»', { nombre: 'Grep', clase: 'search' }),
    ])).toBe('Leyó sesion.ts, editó sesion.ts, escribió sesion.test.ts, corrió `npm test` y buscó «Max-Age».')
  })
  it('lo que falló se dice en su sitio', () => {
    expect(fraseDeTrabajo([p('Editar src/sesion.ts'), p('npm test', { clase: 'execute', fallo: true })])).toBe('Editó sesion.ts y corrió `npm test`, que falló.')
  })
  it('lo repetido cuenta una vez, con su último resultado', () => {
    expect(fraseDeTrabajo([p('npm test', { clase: 'execute', fallo: true }), p('Editar a.ts'), p('npm test', { clase: 'execute' })])).toBe('Corrió `npm test` y editó a.ts.')
  })
  it('muchos ficheros se cuentan; muchas órdenes también', () => {
    const leidos = ['a', 'b', 'c', 'd', 'e'].map((x) => p(`Leer src/${x}.ts`))
    const ordenes = ['npm test', 'npm run build', 'npm run lint', 'git status'].map((x) => p(x, { clase: 'execute' }))
    expect(fraseDeTrabajo([...leidos, ...ordenes])).toBe('Leyó 5 ficheros y corrió 4 órdenes.')
  })
  it('lo que no sabe contar no lo inventa: lo deja como «N pasos más»', () => {
    expect(fraseDeTrabajo([p('Leer a.ts'), p('Hace algo raro'), p('Otra cosa')])).toBe('Leyó a.ts y 2 pasos más.')
    expect(fraseDeTrabajo([p('Leer a.ts'), p('Leer b.ts'), p('Hace algo raro')])).toBe('Leyó a.ts y b.ts, y un paso más.')
    expect(fraseDeTrabajo([p('Hace algo raro')])).toBe('Hace algo raro.')
  })
  it('consultar la web dice dónde; mirar carpetas y su lista de pasos no hacen ruido', () => {
    expect(fraseDeTrabajo([p('WebFetch https://docs.python.org/3/library/sqlite3.html', { nombre: 'WebFetch', clase: 'fetch', detalle: 'https://docs.python.org/3/library/sqlite3.html' }),
      p('todowrite', { nombre: 'TodoWrite' }), p('Listar src'),
    ])).toBe('Consultó docs.python.org y miró una carpeta.')
  })
  it('se escribe bien: «e» ante el sonido i, y una coma cuando la cláusula de antes ya lleva su «y»', () => {
    expect(fraseDeTrabajo([p('Leer a.ts'), p('Leer index.ts')])).toBe('Leyó a.ts e index.ts.')
    expect(fraseDeTrabajo([p('Leer a.ts'), p('Leer hielo.md')])).toBe('Leyó a.ts y hielo.md.')
    expect(fraseDeTrabajo([p('Leer expediente.md'), p('Leer demanda.pdf'), p('Ejecutar pandoc', { fallo: true })])).toBe('Leyó expediente.md y demanda.pdf, y corrió `pandoc`, que falló.')
  })
  it('una orden larga se acorta; sin pasos, nada', () => {
    expect(fraseDeTrabajo([p('python -m pytest tests/test_un_nombre_muy_largo.py -k "caso and otro caso" -x --maxfail=1', { clase: 'execute' })]))
      .toBe('Corrió `python -m pytest tests/test_un_nombre_muy_largo.py -k "caso…`.')
    expect(fraseDeTrabajo([])).toBe('')
  })
})
