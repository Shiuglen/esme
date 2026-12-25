// La anatomía de las páginas (etapa 5b): una sola cabecera (components/Pagina) y nada de etiquetas en mayúsculas
// espaciadas. Antes cada página traía su título (de 32 a 78 px, en negrita o cursiva) y sus «TUS AGENTES»; esto vigila
// que no vuelvan por la puerta de atrás.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const RAIZ = __dirname
const ficheros = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n)
  return statSync(p).isDirectory() ? ficheros(p) : p.endsWith('.tsx') && !p.includes('.test.') ? [p] : []
})
const rel = (f: string) => relative(RAIZ, f).split(sep).join('/')

describe('la anatomía de las páginas', () => {
  it('ninguna etiqueta en mayúsculas espaciadas: los nombres se dicen en minúsculas, como una frase', () => {
    // el sello «Dev» es una marca dibujada, no una etiqueta
    const PERDONADOS = new Set(['shell/MarcaEdicion.tsx'])
    const culpables = ficheros(RAIZ)
      .filter((f) => !rel(f).startsWith('laboratorio/') && !rel(f).startsWith('ui/') && !PERDONADOS.has(rel(f)))
      .filter((f) => [...readFileSync(f, 'utf8').matchAll(/(?:className=)?["'`][^"'`]*["'`]/g)].some((m) => /\buppercase\b/.test(m[0]) && /\btracking-(?:\[0?\.\d+em\]|wide|wider|widest)/.test(m[0])))
      .map(rel)
    expect(culpables).toEqual([])
  })

  it('las páginas usan la cabecera común: un <h1> propio solo en las vistas que son su propio documento', () => {
    // cada una con su motivo: el título ES el contenido (la hoja de una tarea, la orden de Inicio, los futuros)
    const PROPIOS = new Set([
      'v1/Conversar.tsx', // Inicio: la orden es la cabecera
      'v1/Documento.tsx', // la hoja de una tarea: su título es el de la tarea
      'casa/VistaFuturos.tsx', // comparar futuros: el título es lo que se pidió
      'proyectos/ProyectoAbierto.tsx', // un proyecto abierto: su nombre
      'proyectos/NuevoProyecto.tsx', // el proyecto que nace: su nombre mientras lo escribes
      'v1/TallerPlantilla.tsx', // personalizar un espacio: su nombre
      'paginas/MandoVista.tsx', // el saludo de la interfaz clásica
      'paginas/Taller.tsx', // la lista de la interfaz clásica
      'v1/Arranque.tsx', // la bienvenida: no es una página, es el saludo de Esme la primera vez
    ])
    const dirs = ['paginas', 'proyectos', 'panels', 'v1', 'casa'].map((d) => join(RAIZ, d))
    const conH1 = dirs.flatMap(ficheros).filter((f) => /<h1[\s>]/.test(readFileSync(f, 'utf8'))).map(rel).filter((f) => !PROPIOS.has(f))
    expect(conH1, 'usa <Pagina titulo=…> de components/Pagina').toEqual([])
  })

  it('la cabecera común existe y es la única fuente del título de página', () => {
    const t = readFileSync(join(RAIZ, 'components', 'Pagina.tsx'), 'utf8')
    expect(t).toMatch(/<h1 className="[^"]*font-display/)
    for (const p of ['paginas/Ajustes.tsx', 'paginas/Uso.tsx', 'paginas/TiendaVista.tsx', 'proyectos/Proyectos.tsx', 'panels/MemoryPanel.tsx', 'v1/OficioApp.tsx']) {
      expect(readFileSync(join(RAIZ, p), 'utf8'), p).toMatch(/<Pagina[\s>]/)
    }
  })
})
