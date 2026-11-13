import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Guarda contra el repintado por cada lote del streaming. Mientras un motor escribe, su línea cambia en cada lote y App
// vuelve a pintar Oficio; lo que no depende de esa línea tiene que estar memoizado y recibir manejadores estables, o se
// repinta entero. Medido el 1-nov en el laboratorio: el equipo y la muesca se repintaban en cada lote y el Markdown
// del documento volvía a analizar todos los bloques anteriores. Esta prueba lee el código y falla si alguien quita la
// memoización o vuelve a pasar a la muesca una función nueva en cada pintado.
const leer = (r: string) => readFileSync(join(__dirname, '..', r), 'utf8')

describe('lo que no cambia con el streaming no se repinta', () => {
  const oficio = leer('v1/OficioApp.tsx')
  it('el equipo y la muesca van memoizados', () => {
    for (const c of ['Equipo', 'Muesca']) expect(oficio, c).toMatch(new RegExp(`const ${c} = memo\\(function ${c}\\(`))
  })
  it('la muesca recibe manejadores estables, no el objeto de props entero ni flechas nuevas', () => {
    const muesca = oficio.slice(oficio.indexOf('<Muesca '), oficio.indexOf('/>', oficio.indexOf('<Muesca ')))
    expect(muesca).not.toContain('{...p}')
    expect(muesca).not.toMatch(/=\{\(\) =>/)
    expect(muesca).toContain('onEncargar={encargar}')
  })
  it('la barra de la casa y tus IAs van memoizadas y reciben manejadores estables', () => {
    expect(leer('casa/BarraDeLaCasa.tsx')).toMatch(/export const BarraDeLaCasa = memo\(function BarraDeLaCasa\(/)
    expect(leer('casa/TusIAs.tsx')).toMatch(/export const TusIAs = memo\(function TusIAs\(/)
    const barra = oficio.slice(oficio.indexOf('<BarraDeLaCasa '), oficio.indexOf('/>', oficio.indexOf('<BarraDeLaCasa ')))
    expect(barra).not.toMatch(/=\{\(\w*\) =>/)
    expect(oficio).toMatch(/const abrir = useCallback\(/)
    expect(oficio).toMatch(/const irAConexiones = useCallback\(/)
  })
  it('el Markdown del documento va memoizado', () => {
    expect(leer('chat/Markdown.tsx')).toMatch(/export const Markdown = memo\(function Markdown\(/)
  })
  it('la carpeta de trabajo que llega a Oficio no se crea de nuevo en cada pintado', () => {
    expect(leer('App.tsx')).toMatch(/const carpetaOficio = useMemo\(/)
  })
})
