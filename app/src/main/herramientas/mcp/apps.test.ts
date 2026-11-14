import { describe, it, expect } from 'vitest'
import { appsDe, paraLaIA, politicaDeApp } from './apps'

describe('MCP Apps: datos y política, sin ejecutar nada', () => {
  const tools = [
    { name: 'grafica', _meta: { ui: { resourceUri: 'ui://grafica/vista' } } },
    { name: 'refrescar', _meta: { ui: { resourceUri: 'ui://grafica/vista', visibility: ['app'] } } },
    { name: 'vieja', _meta: { 'ui/resourceUri': 'ui://vieja' } },
    { name: 'normal' },
    { name: 'rara', _meta: { ui: { resourceUri: 'https://fuera.com/app.html' } } },
  ]
  it('qué herramienta trae interfaz y cuáles son solo de la interfaz (esas no viajan a la IA)', () => {
    expect(appsDe(tools)).toEqual([
      { herramienta: 'grafica', uri: 'ui://grafica/vista', soloParaLaApp: false },
      { herramienta: 'refrescar', uri: 'ui://grafica/vista', soloParaLaApp: true },
      { herramienta: 'vieja', uri: 'ui://vieja', soloParaLaApp: false },
    ])
    expect(tools.filter(paraLaIA).map((t) => t.name)).toEqual(['grafica', 'vieja', 'normal', 'rara'])
  })
  it('el marco nunca lleva allow-same-origin y la CSP solo deja los dominios https que pide', () => {
    const p = politicaDeApp({ csp: { connectDomains: ['https://api.ejemplo.com'], resourceDomains: ['https://cdn.ejemplo.com', '*', 'http://x.com', 'javascript:alert(1)', 'https://*.fuentes.com'] }, permissions: { microphone: {}, camera: {} } })
    expect(p.sandbox).not.toMatch(/allow-same-origin/)
    expect(p.csp).toMatch(/^default-src 'none'/)
    expect(p.csp).toContain("script-src 'unsafe-inline' https://cdn.ejemplo.com https://*.fuentes.com;")
    expect(p.csp).toContain('connect-src https://api.ejemplo.com;')
    expect(p.csp).not.toMatch(/ \*[ ;]|http:\/\/|javascript:/)
    expect(p.permisosPedidos).toEqual(['camera', 'microphone'])
  })
  it('sin dominios declarados no habla con nadie ni carga marcos', () => {
    const p = politicaDeApp(undefined)
    expect(p.csp).toContain("connect-src 'none'"); expect(p.csp).toContain("frame-src 'none'")
    expect(p.permisosPedidos).toEqual([]); expect(p.borde).toBe(true)
  })
})
