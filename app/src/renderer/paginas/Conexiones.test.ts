// El panel de conexiones, pintado sin pantalla: lo que tiene que haber en la página para quien mira y para quien escucha.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { componer, type Hechos } from '../../main/conexiones/componer'
import { PanelConexiones } from './Conexiones'

// el panel puro no habla con la app; el icono de marca se lee del paquete al compilar y aquí no hace falta
vi.mock('../lib/bridge', () => ({ bridge: {}, EVENTO_MOTORES: 'motores' }))
vi.mock('../marca/IconoProveedor', () => ({ IconoProveedor: ({ nombre }: { nombre: string }) => createElement('i', { 'data-icono': nombre }) }))

const AHORA = Date.UTC(2026, 10, 12, 11, 0, 0)
const H = 3_600_000
const clave = (id: string, nombre: string, estado: Hechos['claves'][number]['estado'] = null) => ({ id, nombre, guardada: estado !== null, estado })
const hechos = (cambios: Partial<Hechos> = {}): Hechos => ({
  motores: [{ id: 'claude-code', instalado: true }, { id: 'codex', instalado: true }],
  claves: [clave('anthropic', 'Anthropic (Claude)'), clave('openai', 'OpenAI', 'sin-comprobar'), clave('openrouter', 'OpenRouter', 'comprobada'), clave('groq', 'Groq', 'rechazada')],
  sesion: { 'claude-code': true },
  lecturas: {
    claude: { fuente: 'Claude Code', leido: AHORA - 4 * 60_000, ventanas: [{ clase: '5h', usado: 62, renueva: AHORA + 2 * H, agotada: false }, { clase: 'semana', usado: 38, renueva: AHORA + 100 * H, agotada: false }] },
    chatgpt: { fuente: 'Codex', leido: AHORA - 21 * 60_000, plan: 'plus', ventanas: [{ clase: '5h', usado: 100, renueva: AHORA + 47 * 60_000, agotada: true }] },
  },
  tropiezos: {}, buenas: { 'claude-code': AHORA - 4 * 60_000 }, ahora: AHORA, sinSalidaMs: 6 * H, ...cambios,
})
const pinta = (cambios: Partial<Hechos> = {}, props: { compacto?: boolean; conectar?: boolean } = {}) => renderToStaticMarkup(createElement(PanelConexiones, {
  tarjetas: componer(hechos(cambios)), ahora: AHORA, zona: 'Europe/Madrid', compacto: props.compacto ?? false,
  ...(props.conectar === false ? {} : { conectar: () => createElement('form', { 'data-formulario': true }) }),
}))
const veces = (html: string, trozo: string) => html.split(trozo).length - 1

describe('el panel de conexiones', () => {
  it('pinta una fila por conexión, en su grupo, y cada grupo dice cuántas tiene', () => {
    const html = pinta()
    expect(veces(html, 'role="listitem"')).toBe(5)
    expect(html).toMatch(/Pueden trabajar ahora<span[^>]*>2<\/span>/)
    expect(html).toMatch(/En pausa<span[^>]*>1<\/span>/)
    expect(html).toMatch(/Les falta un paso<span[^>]*>2<\/span>/)
    expect(html.indexOf('Pueden trabajar ahora')).toBeLessThan(html.indexOf('En pausa'))
    expect(html.indexOf('En pausa')).toBeLessThan(html.indexOf('Les falta un paso'))
  })
  it('la frase de arriba cuenta conexiones, lo mismo que los grupos', () => {
    // le pueden seguir Claude y OpenRouter: no se nombra una, el orden lo decide su historial
    expect(pinta()).toContain('2 de 5 pueden trabajar ahora. ChatGPT se quedó sin cuota: sigue otra de las tuyas.')
    expect(pinta({ claves: [] })).toContain('1 de 2 pueden trabajar ahora. ChatGPT se quedó sin cuota: sigue Claude.')
    expect(pinta({ motores: [], claves: [clave('openrouter', 'OpenRouter', 'comprobada')], lecturas: {}, sesion: {}, buenas: {} })).toContain('Tu conexión puede trabajar ahora. Con otra más, tu trabajo sigue cuando esta se agote.')
    expect(pinta({ motores: [], claves: [], lecturas: {}, sesion: {}, buenas: {} })).toContain('Conecta lo que ya pagas.')
  })
  it('si a este ritmo una no llega a renovarse, lo dice arriba y en su fila, y el anillo avisa', () => {
    // sin nada agotado: Claude lleva el 62 % con 3 h de 5 pasadas
    const html = pinta({ lecturas: { claude: hechos().lecturas.claude } })
    expect(html).toContain('A este ritmo, Claude llega al tope a las 13:50: entonces sigue OpenRouter.')
    expect(html).toContain('Ventana de 5 h: a este ritmo llega al tope a las 13:50, 10 min antes de renovarse. Entonces sigue OpenRouter.')
    // el anillo avisa con su tono, no solo la frase: el aro pasa al color de atención
    expect(html).toMatch(/aria-label="Claude, tu suscripción"[^>]*>.*?stroke-atencion/s)
    // con algo ya agotado manda eso: una sola noticia arriba
    expect(pinta()).not.toContain('A este ritmo, Claude')
  })
  it('si Claude gasta uso extra, lo dice arriba antes que el ritmo, y en su fila con cuándo vuelve el plan', () => {
    const html = pinta({ lecturas: { claude: { fuente: 'Claude Code', leido: AHORA - 60_000, extra: 'gastando', ventanas: [{ clase: '5h', usado: 100, renueva: AHORA + 2 * H, agotada: false }] } } })
    expect(html).toContain('Claude está gastando uso extra, que se paga aparte de tu plan.')
    expect(html).toContain('Está gastando uso extra, que se paga aparte de tu plan. Tu plan vuelve a las 14:00, en 2 h.')
    expect(html).not.toContain('A este ritmo, Claude')
  })
  it('el dinero no se calla porque otra se haya agotado: arriba van las dos noticias', () => {
    const html = pinta({ lecturas: { ...hechos().lecturas, claude: { fuente: 'Claude Code', leido: AHORA - 60_000, extra: 'gastando', ventanas: [{ clase: '5h', usado: 100, renueva: AHORA + 2 * H, agotada: false }] } } })
    expect(html).toContain('ChatGPT se quedó sin cuota: sigue otra de las tuyas. Claude está gastando uso extra, que se paga aparte de tu plan.')
  })
  it('cada anillo se anuncia como una medida, con lo que queda dicho en palabras', () => {
    const html = pinta()
    const anillo = (de: string) => html.match(new RegExp(`<div[^>]*aria-label="${de}"[^>]*>`))?.[0] ?? ''
    expect(anillo('Claude, tu suscripción')).toContain('role="meter"')
    expect(anillo('Claude, tu suscripción')).toContain('aria-valuetext="queda 38 %"')
    expect(anillo('ChatGPT, tu suscripción')).toContain('aria-valuetext="agotada"')
    // sin lectura no hay medida que anunciar: se dice con palabras, no con un cero inventado
    expect(html).toContain('aria-label="OpenRouter, tu clave: se paga por uso"')
    expect(html).toContain('aria-label="Groq, tu clave: clave rechazada"')
  })
  it('toda fila se puede abrir con el teclado y dice de quién es el detalle', () => {
    const html = pinta()
    expect(html).toContain('aria-label="Ver el detalle de Claude, tu suscripción"')
    expect(html).toContain('aria-label="Ver el detalle de ChatGPT, tu clave"')
    expect(veces(html, 'aria-expanded="false"')).toBeGreaterThanOrEqual(5)
  })
  it('a la que le falta un paso se le ofrece ese paso, y solo si hay con qué darlo', () => {
    expect(pinta()).toContain('>Cambiar la clave</button>')
    expect(pinta()).toContain('>Probar la clave</button>')
    expect(pinta({}, { conectar: false })).not.toContain('>Cambiar la clave</button>')
    // la que trabaja o espera no lleva botón: no hay nada que hacer con ella
    expect(veces(pinta(), 'data-slot="button"')).toBe(2)
  })
  it('lo que falta por conectar es una lista con buscador, repartida por cómo entra', () => {
    const html = pinta()
    expect(html).toContain('placeholder="Busca un proveedor"')
    expect(html).toContain('Con lo que ya pagas')
    expect(html).toContain('Conecta otra')
    expect(html).toContain('Grok')
    // lo ya conectado no se ofrece otra vez
    expect(html).not.toMatch(/cmdk-item[^>]*data-value="OpenRouter"/)
  })
  it('en la bienvenida salen primero los que más gente paga, sin cabecera ni buscador, y el resto a un paso', () => {
    const html = pinta({ motores: [], claves: [clave('openrouter', 'OpenRouter'), clave('groq', 'Groq')], lecturas: {}, sesion: {}, buenas: {} }, { compacto: true })
    expect(html).not.toContain('Tus conexiones</h3>')
    expect(html).not.toContain('placeholder="Busca un proveedor"')
    expect(html.indexOf('Claude')).toBeLessThan(html.indexOf('ChatGPT'))
    expect(html).toContain('OpenRouter')
    expect(html).toMatch(/Ver los \d+ que faltan/)
    expect(veces(html, 'role="listitem"')).toBe(0)
  })
  it('a la lista de lo que falta se llega con el teclado: por el buscador, y sin él, por la lista misma', () => {
    const raiz = (html: string) => html.match(/<div[^>]*cmdk-root=""[^>]*>/)?.[0] ?? ''
    expect(raiz(pinta({ motores: [], claves: [], lecturas: {}, sesion: {}, buenas: {} }, { compacto: true }))).toContain('tabindex="0"')
    expect(raiz(pinta())).toContain('tabindex="-1"')
    // en reposo no hay nada marcado: lo marca quien entra, con el foco o con el puntero
    expect(pinta()).not.toContain('data-selected="true"')
  })
  it('habla de proveedores y de lo que pagas, nunca de programas de terminal', () => {
    const texto = pinta().replace(/<[^>]+>/g, ' ')
    expect(texto).not.toMatch(/\bCLI\b|\bmotor(es)?\b|terminal/i)
  })
})
