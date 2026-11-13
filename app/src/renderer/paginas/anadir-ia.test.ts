import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Tarjeta } from '../../main/conexiones/componer'
import type { VistaConexion } from '../../main/enchufe/servicio'
import { ICONO_DEL_CATALOGO } from '../marca/iconos-de-proveedor'
import { cuantas, datosDichos, delCatalogo, destacadas, detalleDe, dondeDicho, enEsteOrdenador, esDireccion, estadoLocal } from './anadir-ia'

const v = (id: string, o: Partial<VistaConexion> = {}): VistaConexion => ({
  id, nombre: id.charAt(0).toUpperCase() + id.slice(1), origen: 'catalogo', dialecto: 'openai-compatible', baseURL: `https://api.${id}.com/v1`,
  local: false, clave: 'necesaria', campos: [], retiene: 'depends', modelos: 10, gratis: 0,
  conectada: false, automatica: false, claveGuardada: false, estadoClave: null, faltan: ['clave'], tusCampos: {}, viva: false, ...o,
})
const tarjeta = (id: string, cons: string[] = []): Tarjeta => ({ id, nombre: id, conexiones: cons.map((con) => ({ via: 'clave' as const, forma: 'clave' as const, estado: 'sin-conectar' as const, con })), puertas: [], conectada: false })

describe('lo del catálogo que falta por conectar', () => {
  it('sale una vez: ni lo que ya es una tarjeta (por su id o por su llave) ni lo conectado ni lo de este ordenador', () => {
    const vistas = [v('deepinfra'), v('groq'), v('anthropic', { origen: 'fija' }), v('zai'), v('chutes', { conectada: true, faltan: [] }),
      v('baseten', { claveGuardada: true }), v('lmstudio', { local: true, origen: 'catalogo' }), v('mio', { origen: 'propia' })]
    const r = delCatalogo(vistas, [tarjeta('zai'), tarjeta('groq-tarjeta', ['groq'])])
    expect(r.conectables.map((x) => x.id)).toEqual(['deepinfra'])
  })
  it('lo que aún no se puede va aparte, con su motivo, y todo por orden alfabético sin mirar mayúsculas', () => {
    const r = delCatalogo([v('zeta'), v('alfa'), v('bedrock', { dialecto: null, motivo: 'Necesita firmar con AWS.' }), v('Beta')], [])
    expect(r.conectables.map((x) => x.id)).toEqual(['alfa', 'Beta', 'zeta'])
    expect(r.todaviaNo.map((x) => detalleDe(x))).toEqual(['Necesita firmar con AWS.'])
  })
  it('sin buscar, solo las que se reconocen por su marca, las de más modelos primero', () => {
    const conMarca = Object.keys(ICONO_DEL_CATALOGO)
    const vs = [v('nadie-la-conoce', { modelos: 900 }), v(conMarca[0], { modelos: 3 }), v(conMarca[1], { modelos: 40 })]
    expect(destacadas(vs).map((x) => x.id)).toEqual([conMarca[1], conMarca[0]])
    expect(destacadas(vs, 1)).toHaveLength(1)
  })
})

describe('cómo se dice cada una', () => {
  it('cuántos modelos y cuántos gratis, en palabras; sin modelos sabidos, que se ven al conectarla', () => {
    expect(detalleDe(v('a', { modelos: 84, gratis: 3 }))).toBe('84 modelos, 3 gratis')
    expect(detalleDe(v('a', { modelos: 1 }))).toBe('1 modelo')
    expect(detalleDe(v('a', { modelos: 12000 }))).toBe('12.000 modelos')
    expect(detalleDe(v('a', { modelos: 0 }))).toBe('Sus modelos se ven al conectarla')
  })
  it('lo que pasa con tus datos, sin jerga', () => {
    expect(datosDichos({ local: true, retiene: 'depends' })).toBe('Nada sale de tu ordenador.')
    expect(datosDichos({ local: false, retiene: false })).toMatch(/No guarda/)
    expect(datosDichos({ local: false, retiene: true })).toMatch(/no le pases nada privado/)
    expect(datosDichos({ local: false, retiene: 'depends' })).toMatch(/depende del modelo/)
  })
  it('las cuentas de la cabecera no cuentan dos veces lo que es tarjeta y catálogo, ni lo que no se puede usar', () => {
    const r = cuantas([v('a', { modelos: 10 }), v('b', { modelos: 5 }), v('c', { dialecto: null, modelos: 99 })], [tarjeta('a'), tarjeta('claude')])
    expect(r).toEqual({ ias: 3, modelos: 15 })
  })
})

describe('tu dirección', () => {
  it('reconoce lo que es una dirección y la completa con su protocolo', () => {
    expect(esDireccion('localhost:8000')).toBe('http://localhost:8000')
    expect(esDireccion('192.168.1.20:11434/v1/')).toBe('http://192.168.1.20:11434/v1')
    expect(esDireccion('https://llm.miempresa.com/v1')).toBe('https://llm.miempresa.com/v1')
    expect(esDireccion('llm.miempresa.com')).toBe('https://llm.miempresa.com')
    expect(esDireccion('gpu-casa.local:8080')).toBe('http://gpu-casa.local:8080')
  })
  it('un nombre a secas o una frase no lo son', () => {
    for (const q of ['groq', 'open router', '', '   ', 'deep-infra', 'mistral large']) expect(esDireccion(q), q).toBeNull()
  })
  it('dónde está, sin el protocolo ni el /v1', () => {
    expect(dondeDicho('http://127.0.0.1:11434')).toBe('127.0.0.1:11434')
    expect(dondeDicho('http://localhost:1234/v1')).toBe('localhost:1234')
  })
})

describe('en este ordenador', () => {
  it('lo encendido primero; lo apagado que conoces también sale, y tus direcciones de fuera van aparte', () => {
    const vistas = [
      v('llamacpp', { origen: 'fija', local: true, viva: false, conectada: true, faltan: [] }),
      v('ollama', { origen: 'fija', local: true, viva: true, conectada: true, faltan: [], modelos: 3 }),
      v('lmstudio', { origen: 'local', local: true, viva: true, conectada: true, faltan: [] }),
      v('vllm-de-la-oficina', { origen: 'propia', local: false, conectada: true, faltan: [] }),
      v('deepinfra'),
      v('jan', { origen: 'catalogo', local: true }),
    ]
    const r = enEsteOrdenador(vistas)
    expect(r.locales.map((x) => x.id)).toEqual(['lmstudio', 'ollama', 'llamacpp'])
    expect(r.direcciones.map((x) => x.id)).toEqual(['vllm-de-la-oficina'])
  })
  it('su estado en una frase', () => {
    expect(estadoLocal(v('o', { local: true, viva: true, conectada: true, faltan: [], modelos: 3 }))).toBe('Encendido, 3 modelos')
    expect(estadoLocal(v('o', { local: true, viva: false, origen: 'fija' }))).toBe('Apagado ahora')
    expect(estadoLocal(v('o', { local: true, viva: false, origen: 'propia' }))).toBe('No contesta ahora')
    expect(estadoLocal(v('o', { local: false, origen: 'propia', conectada: false, faltan: ['clave'] }))).toBe('Le falta su clave')
    expect(estadoLocal(v('o', { local: false, origen: 'propia', conectada: true, faltan: [], modelos: 0 }))).toBe('Conectada')
  })
})

describe('las marcas del catálogo', () => {
  it('cada marca nombrada existe en la colección y está en la lista que se carga al verse', () => {
    const iconos = join(__dirname, '../../../node_modules/@lobehub/icons-static-svg/icons')
    const listas = [...readFileSync(join(__dirname, '../marca/IconoProveedor.tsx'), 'utf8').matchAll(/icons\/\{([^}]+)\}/g)]
    expect(listas).toHaveLength(2)
    const perezosos = listas[1][1].split(',')
    for (const nombre of new Set(Object.values(ICONO_DEL_CATALOGO))) {
      expect(existsSync(join(iconos, `${nombre}.svg`)), nombre).toBe(true)
      expect(perezosos, nombre).toContain(nombre)
    }
  })
})

describe('el filtro del buscador', () => {
  it('cada palabra tiene que estar, sin tildes ni mayúsculas; «deep» no saca Qwen ni OpenCode', async () => {
    const { filtroIA } = await import('./anadir-ia')
    expect(filtroIA('Deep Infra deepinfra', 'deep')).toBe(1)
    expect(filtroIA('Qwen', 'deep', ['Plus o Pro de chat.qwen.ai, o el Coding Plan de Alibaba'])).toBe(0)
    expect(filtroIA('OpenCode Go opencode-go', 'deep')).toBe(0)
    expect(filtroIA('Moonshot AI moonshotai', 'MOONSHOT')).toBe(1)
    expect(filtroIA('Zhipu AI zhipuai', 'zhípu')).toBe(1)
    expect(filtroIA('Alibaba (China) alibaba-cn', 'china ali')).toBeGreaterThan(0)
  })
  it('lo que empieza por lo buscado va antes que lo que solo lo contiene', async () => {
    const { filtroIA } = await import('./anadir-ia')
    expect(filtroIA('Groq groq', 'gro')).toBeGreaterThan(filtroIA('Ai Gro Studio x', 'studio'))
  })
  it('con una dirección pegada, solo sale su fila', async () => {
    const { filtroIA } = await import('./anadir-ia')
    expect(filtroIA('direccion http://localhost:8000', 'localhost:8000')).toBe(1)
    expect(filtroIA('Ollama ollama', 'localhost:8000')).toBe(0)
  })
})
