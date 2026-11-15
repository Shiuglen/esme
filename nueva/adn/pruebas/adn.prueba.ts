import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CARPETA_GENERADO, RAIZ, validarAdn } from '../src/cargar.js'
import { contrastesQueFallan, medirContrastes } from '../src/contraste.js'
import { fichasDelFragmento, paginaHtml } from '../src/productos.js'
import { NOMBRES, productos } from '../src/todos.js'
import { detectarVocabulario } from '../src/vocabulario.js'
import type { Adn } from '../src/tipos.js'

const { adn, huella, archivos } = productos()
const copia = (): Adn => structuredClone(adn)
const leerGenerado = (n: string) => readFileSync(join(CARPETA_GENERADO, n), 'utf8')

describe('los cuatro productos corresponden al adn.json vigente', () => {
  for (const nombre of NOMBRES) {
    it(`generado/${nombre} es exactamente lo que sale de adn.json (si falla: npm run generar)`, () => {
      expect(leerGenerado(nombre)).toBe(archivos[nombre])
    })
  }
  it('cada producto lleva la huella de adn.json (salvo el fragmento, que gasta fichas)', () => {
    for (const n of ['tokens.css', 'por-que-esme-es-asi.html', 'comprobaciones.json'] as const) {
      expect(archivos[n]).toContain(huella)
    }
  })
})

describe('adn.json es coherente', () => {
  it('no tiene ningún problema de validación', () => {
    expect(validarAdn(adn)).toEqual([])
  })
  it('son siete rasgos, numerados del 1 al 7', () => {
    expect(adn.rasgos.map((r) => r.numero)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })
  it('no hay rasgo sin comprobación', () => {
    for (const r of adn.rasgos) expect(r.comprobaciones.length, r.id).toBeGreaterThan(0)
  })
  it('cada rasgo tiene frase, qué es y prueba de entrada', () => {
    for (const r of adn.rasgos) {
      expect(r.frase.trim(), r.id).not.toBe('')
      expect(r.que_es.length, r.id).toBeGreaterThan(0)
      expect(r.entra_si.length, r.id).toBeGreaterThan(0)
    }
  })
  it('los ids de comprobación no se repiten', () => {
    const ids = adn.rasgos.flatMap((r) => r.comprobaciones.map((c) => c.id))
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('la validación atrapa un rasgo sin comprobación', () => {
    const roto = copia()
    roto.rasgos[2]!.comprobaciones = []
    expect(validarAdn(roto).join('\n')).toContain('no tiene ninguna comprobación')
  })
  it('la validación atrapa un id repetido', () => {
    const roto = copia()
    roto.rasgos[1]!.comprobaciones[0]!.id = roto.rasgos[0]!.comprobaciones[0]!.id
    expect(validarAdn(roto).join('\n')).toContain('repetido')
  })
  it('comprobaciones.json lista todas, repartidas por paquete', () => {
    const j = JSON.parse(archivos['comprobaciones.json']) as { total: number; comprobaciones: unknown[]; por_paquete: Record<string, string[]> }
    const esperadas = adn.rasgos.reduce((n, r) => n + r.comprobaciones.length, 0)
    expect(j.total).toBe(esperadas)
    expect(j.comprobaciones.length).toBe(esperadas)
    expect(Object.values(j.por_paquete).flat().length).toBe(esperadas)
  })
})

describe('el fragmento que reciben todas las IAs', () => {
  it('no pasa de su tope de fichas', () => {
    expect(fichasDelFragmento(adn)).toBeLessThanOrEqual(adn.limite_fichas)
  })
  it('nombra los siete rasgos', () => {
    for (const r of adn.rasgos) expect(archivos['fragmento-ia.md']).toContain(`${r.numero}. ${r.nombre}:`)
  })
  it('un fragmento pasado de peso se detecta', () => {
    const largo = copia()
    largo.rasgos[0]!.ia = 'palabra '.repeat(400)
    expect(fichasDelFragmento(largo)).toBeGreaterThan(largo.limite_fichas)
  })
})

describe('vocabulario prohibido en pantalla', () => {
  const p = adn.vocabulario_prohibido
  it('detecta palabras técnicas en un texto de ejemplo', () => {
    const texto = '<p>Instala el MCP con la CLI y revisa el JSON de cada token.</p>'
    const hallados = detectarVocabulario(texto, p).map((h) => h.palabra.toLowerCase())
    expect(hallados).toEqual(['mcp', 'cli', 'json', 'token'])
  })
  it('las deja pasar dentro de «Detalles»', () => {
    const texto = '<p>Se instala con un toque.</p><details><summary>Detalles</summary>El MCP usa JSON y un token.</details>'
    expect(detectarVocabulario(texto, p)).toEqual([])
  })
  it('no confunde palabras parecidas (clic, tokenizar, rápido)', () => {
    expect(detectarVocabulario('<p>Haz clic y no tokenizar nada; es rápido.</p>', p)).toEqual([])
  })
  it('ADN-PAL-1: la página generada no tiene vocabulario técnico fuera de «Detalles»', () => {
    expect(detectarVocabulario(archivos['por-que-esme-es-asi.html'], p)).toEqual([])
  })
  it('ADN-PAL-1: un rasgo con «MCP» a la vista hace caer la página', () => {
    const roto = copia()
    roto.rasgos[3]!.que_es.push('Conecta cualquier MCP sin preguntar.')
    expect(detectarVocabulario(paginaHtml(roto, 'prueba'), p).length).toBeGreaterThan(0)
  })
})

describe('Escena: un solo color vivo y contraste comprobado', () => {
  it('ADN-ESC-3: todos los pares declarados llegan al mínimo en claro y en oscuro', () => {
    expect(contrastesQueFallan(adn)).toEqual([])
    const medidas = medirContrastes(adn)
    expect(medidas.length).toBe(adn.escena.pares.length * 2)
  })
  it('ADN-ESC-3: un vivo pálido se detecta', () => {
    const roto = copia()
    roto.escena.tokens.claro.vivo = '#9BE3DE'
    expect(contrastesQueFallan(roto).length).toBeGreaterThan(0)
    expect(validarAdn(roto).join('\n')).toContain('Contraste bajo')
  })
  it('ADN-ESC-3: tokens.css define --vivo una sola vez por tema y ningún otro color vivo', () => {
    const css = archivos['tokens.css']
    expect(css.match(/--vivo:/g)?.length).toBe(3) // claro, oscuro por preferencia, oscuro forzado
    expect(css).not.toMatch(/--(vivo-2|acento|alerta|exito|error|peligro)\b/)
  })
  it('tokens.css respeta el contrato de temas', () => {
    const css = archivos['tokens.css']
    expect(css).toContain('@media (prefers-color-scheme: dark)')
    expect(css).toContain(':root:not([data-theme="light"])')
    expect(css).toContain(':root[data-theme="dark"]')
  })
})

describe('la página «Por qué Esme es así»', () => {
  const html = archivos['por-que-esme-es-asi.html']
  it('nada se mueve en reposo: sin animaciones ni transiciones', () => {
    expect(html).not.toMatch(/@keyframes|animation\s*:|transition\s*:|scroll-behavior\s*:\s*smooth/)
  })
  it('explica los siete rasgos', () => {
    for (const r of adn.rasgos) expect(html).toContain(`id="${r.id}"`)
  })
  it('tiene tema claro y oscuro y se adapta al móvil', () => {
    expect(html).toContain('prefers-color-scheme: dark')
    expect(html).toContain('name="viewport"')
  })
})

describe('las comprobaciones propias del ADN están cubiertas aquí', () => {
  it('cada comprobación con donde:"adn" aparece por id en esta prueba', () => {
    const fuente = readFileSync(join(RAIZ, 'pruebas', 'adn.prueba.ts'), 'utf8')
    const propias = adn.rasgos.flatMap((r) => r.comprobaciones).filter((c) => c.donde === 'adn')
    expect(propias.length).toBeGreaterThan(0)
    for (const c of propias) expect(fuente, c.id).toContain(`${c.id}:`)
  })
})
