// El reposo (regla madre: «en reposo, 0 animaciones y casi 0 % de CPU»). Lo que de verdad lo mide es
// `scripts/reposo.mjs`, con la app empaquetada. Esto es la alarma barata: atrapa las dos formas más probables de volver
// a romperlo sin arrancar nada. (1) Una animación sin fin nueva: tiene que declararse aquí, con el estado en el que
// corre. (2) Un muestrario que enseña piezas «trabajando»: el de Apariencia tuvo 4 animaciones sin fin y 5 bucles de
// pintado con la página quieta (13-nov); ahora sus piezas solo se mueven mientras las miras.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { MuestrarioDePiezas } from './paginas/Apariencia'
import { PIEZAS, PIEZAS_BASE } from './tinta/piezas'

const RAIZ = __dirname
const ficheros = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n)
  return statSync(p).isDirectory() ? ficheros(p) : /\.(tsx?|css)$/.test(p) && !p.includes('.test.') ? [p] : []
})
const rel = (f: string) => relative(RAIZ, f).split(sep).join('/')

/** Lo que no se acaba solo: una animación de CSS sin fin, las de serie de Tailwind, Motion con repetición infinita y SVG. */
const SIN_FIN = /infinite\b|\banimate-(?:spin|pulse|ping|bounce)\b|repeat: ?Infinity|repeatCount="indefinite"/

// Dónde hay hoy animaciones sin fin. Todas corren SOLO mientras algo trabaja, carga o espera (un punto que respira con
// la tarea en marcha, un giro mientras llega una respuesta); ninguna con la app quieta. Si añades una en un fichero
// nuevo, apúntalo aquí y comprueba con `xvfb-run -a node scripts/reposo.mjs dist/linux-unpacked/esme` que en reposo no corre.
const CON_ANIMACION_SIN_FIN = `
  casa/BarraDeLaCasa.tsx casa/MientrasNoEstabas.tsx casa/Partitura.tsx casa/TusIAs.tsx casa/VistaFuturos.tsx chat/PasosVivos.tsx
  lanzador/Lanzador.tsx
  marca/SerVista.tsx paginas/Ajustes.tsx paginas/AnadirIA.tsx paginas/Apariencia.tsx paginas/CuentasIA.tsx paginas/Espejo.tsx
  paginas/MandoVista.tsx paginas/Taller.tsx paginas/TiendaAgentes.tsx paginas/TiendaHerramientas.tsx paginas/TiendaSkills.tsx
  paginas/TiendaVista.tsx paginas/TuCuenta.tsx panels/ChatPanel.tsx panels/TraerHistorial.tsx proyectos/Conversacion.tsx
  proyectos/Estado.tsx shell/BarraSuperior.tsx styles/esme.css taller/Aparato.tsx taller/Arena.tsx taller/CadenaComite.tsx
  taller/Consejo.tsx taller/Detalle.tsx taller/Escena.tsx taller/FilaMotor.tsx taller/Micrografica.tsx taller/NuevaTarea.tsx
  taller/Revision.tsx taller/VistaPrevia.tsx tinta/PiezasVivas.tsx ui/ai-loading.tsx ui/border-beam.tsx
  ui/motion/animated-toast-stack.tsx ui/skeleton.tsx ui/spinner.tsx ui/status-island.tsx v1/Arranque.tsx v1/Documento.tsx
  v1/Personaje.tsx v1/RegistroPrueba.tsx v1/UsarClaude.tsx v1/lienzo/VistaLienzo.tsx`.trim().split(/\s+/)

describe('el reposo', () => {
  it('una animación sin fin en un fichero nuevo se declara (y se comprueba que no corre en reposo)', () => {
    // los fondos y efectos de ui/ (fondos/, efectos/) pintan con lienzo y se vigilan en la app de verdad, no aquí
    const hoy = ficheros(RAIZ).filter((f) => !rel(f).startsWith('laboratorio/') && SIN_FIN.test(readFileSync(f, 'utf8'))).map(rel).sort()
    expect(hoy, 'apunta el fichero en CON_ANIMACION_SIN_FIN (reposo.test.ts) y pasa scripts/reposo.mjs: en reposo no puede correr').toEqual([...CON_ANIMACION_SIN_FIN].sort())
  })

  describe('el muestrario de Apariencia', () => {
    // las piezas leen colores de la piel al pintar: en node basta con que la pregunta tenga respuesta
    vi.stubGlobal('document', { documentElement: {} })
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
    const html = renderToStaticMarkup(createElement(MuestrarioDePiezas, { piezas: PIEZAS_BASE, onElegir: () => {} }))
    vi.unstubAllGlobals()
    const muestras = [...html.matchAll(/<button[^>]*data-muestra="(quieta|viva)"[^>]*>(.*?)<\/button>/gs)]

    it('enseña sus piezas quietas: ninguna se mueve hasta que la miras', () => {
      expect(muestras.length).toBeGreaterThan(10)
      expect(muestras.filter((m) => m[1] !== 'quieta')).toEqual([])
    })

    it('lo que pinta en bucle (un lienzo con su requestAnimationFrame) no se monta en una pieza quieta', () => {
      expect(muestras.filter((m) => /<canvas/.test(m[2] ?? ''))).toEqual([])
    })

    it('ni los saludos que no acaban (brillo, degradado, interferencia): quietos, son el texto tal cual', () => {
      // cada uno deja su marca en el DOM: el brillo y el degradado pintan con background-clip, la interferencia con data-text
      const saludos = muestras.filter((m) => /Hola\./.test(m[2] ?? ''))
      expect(saludos.length).toBe(PIEZAS.saludo.variantes.length)
      expect(saludos.filter((m) => /background-clip|bg-clip-text|data-text=|shiny|glitch|gradient/i.test(m[2] ?? ''))).toEqual([])
    })

    it('fuera de las piezas, el muestrario no lleva ninguna animación sin fin', () => {
      const fuera = html.replace(/<button[^>]*data-muestra=.*?<\/button>/gs, '')
      expect(fuera.match(/[\w-]*\[[^\]]*infinite\]|animate-(?:spin|pulse|ping|bounce)\b|punto-muare/g) ?? []).toEqual([])
    })

    it('y la hoja de estilos deja en pausa lo que hay dentro de una pieza quieta', () => {
      const css = readFileSync(join(RAIZ, 'styles', 'esme.css'), 'utf8')
      expect(css).toMatch(/\[data-muestra="quieta"\] \*[^{]*\{\s*animation-play-state:\s*paused\s*!important/)
    })
  })
})
