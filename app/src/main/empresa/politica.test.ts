import { describe, it, expect } from 'vitest'
import { coincide, debePreguntar, decidir, dentroDe, leerPolitica, nombresDe, resumen, type Peticion, type Politica } from './politica'

const base = { formato: 'esme-politica/1', organizacion: { id: 'acme', nombre: 'Acme' }, version: 1 }
const pol = (extra: object = {}): Politica => {
  const r = leerPolitica({ ...base, ...extra })
  if (!r.ok) throw new Error(r.motivo)
  return r.politica
}
const claude = { id: 'claude', nombre: 'Claude', alias: ['anthropic'], local: false }
const openrouter = { id: 'clave:openrouter', nombre: 'OpenRouter', local: false }
const ollama = { id: 'ollama', nombre: 'Ollama', local: true }
const regla = (p: Politica | null, q: Peticion) => { const d = decidir(p, q, { casa: '/home/ana' }); return d.permitido ? null : d.regla }

describe('leerPolitica', () => {
  it('lee la mínima y pone lo de serie: no se quita, avisa al 80 % y bloquea', () => {
    const p = pol({ gasto: { personaDia: 5 } })
    expect(p.permitirQuitar).toBe(false)
    expect(p.gasto).toEqual({ personaDia: 5, aviso: 0.8, alLlegar: 'bloquear' })
  })
  it('rechaza un campo que no conoce: una regla que no sabe cumplir no se ignora', () => {
    const r = leerPolitica({ ...base, reglaDelFuturo: true })
    expect(r.ok).toBe(false)
  })
  it('rechaza otro formato con una frase que pide actualizar', () => {
    const r = leerPolitica({ ...base, formato: 'esme-politica/2' })
    expect(r).toMatchObject({ ok: false, motivo: expect.stringContaining('actualiza') })
  })
  it('rechaza versiones no enteras, gasto negativo, esfuerzo inventado y «lista» sin lista', () => {
    for (const malo of [{ version: 1.5 }, { version: 0 }, { gasto: { personaDia: -1 } }, { esfuerzoMaximo: 'turbo' }, { datos: { salida: 'lista' } },
      { herramientas: { vetadas: ['volar'] } }, { organizacion: { id: 'Acme Corp', nombre: 'x' } }]) {
      expect(leerPolitica({ ...base, ...malo }).ok, JSON.stringify(malo)).toBe(false)
    }
  })
})

describe('decidir: sin política, todo permitido', () => {
  it('Esme sola no cambia', () => {
    expect(decidir(null, { proveedor: openrouter, modelo: 'x', esfuerzo: 'maximo', carpeta: '/', costeEstimado: 1e6, gasto: { dia: 1e6, mes: 1e6 }, herramienta: 'execute' }))
      .toEqual({ permitido: true, avisos: [] })
  })
})

describe('decidir: proveedores', () => {
  it('un vetado no se usa, con la frase que lee la persona', () => {
    const d = decidir(pol({ proveedores: { vetados: ['openrouter'] } }), { proveedor: openrouter })
    expect(d).toEqual({ permitido: false, regla: 'proveedor-vetado', frase: 'Tu organización (Acme) no deja usar OpenRouter.' })
  })
  it('vetar la familia veta la suscripción y la clave («anthropic» veta Claude)', () => {
    expect(regla(pol({ proveedores: { vetados: ['anthropic'] } }), { proveedor: claude })).toBe('proveedor-vetado')
  })
  it('con lista de permitidos, lo que no está no entra; lo que está, sí', () => {
    const p = pol({ proveedores: { permitidos: ['claude', 'ollama'] } })
    expect(regla(p, { proveedor: openrouter })).toBe('proveedor-fuera-de-lista')
    expect(regla(p, { proveedor: claude })).toBeNull()
    expect(regla(p, { proveedor: ollama })).toBeNull()
  })
  it('comodines: «open*» cubre OpenRouter', () => {
    expect(regla(pol({ proveedores: { vetados: ['open*'] } }), { proveedor: openrouter })).toBe('proveedor-vetado')
  })
  it('un veto gana a un permiso', () => {
    expect(regla(pol({ proveedores: { permitidos: ['*'], vetados: ['claude'] } }), { proveedor: claude })).toBe('proveedor-vetado')
  })
})

describe('decidir: qué datos salen', () => {
  it('«solo locales»: una IA de fuera no; la local sí', () => {
    const p = pol({ datos: { salida: 'locales' } })
    expect(regla(p, { proveedor: claude })).toBe('datos-solo-locales')
    expect(regla(p, { proveedor: ollama })).toBeNull()
  })
  it('«lista»: solo a las de la lista o a las locales', () => {
    const p = pol({ datos: { salida: 'lista', lista: ['anthropic'] } })
    expect(regla(p, { proveedor: claude })).toBeNull()
    expect(regla(p, { proveedor: ollama })).toBeNull()
    expect(regla(p, { proveedor: openrouter })).toBe('datos-fuera-de-lista')
  })
  it('«todos»: no frena nada', () => {
    expect(regla(pol({ datos: { salida: 'todos' } }), { proveedor: openrouter })).toBeNull()
  })
})

describe('decidir: modelos', () => {
  it('vetado por id y por comodín, solo o con su proveedor delante', () => {
    expect(regla(pol({ modelos: { vetados: ['gpt-4o*'] } }), { proveedor: openrouter, modelo: 'gpt-4o-mini' })).toBe('modelo-vetado')
    expect(regla(pol({ modelos: { vetados: ['openrouter/*'] } }), { proveedor: openrouter, modelo: 'qwen3-coder' })).toBe('modelo-vetado')
    expect(regla(pol({ modelos: { vetados: ['gpt-4o*'] } }), { proveedor: openrouter, modelo: 'qwen3-coder' })).toBeNull()
  })
  it('con permitidos, el resto queda fuera', () => {
    const p = pol({ modelos: { permitidos: ['claude-sonnet-*'] } })
    expect(regla(p, { modelo: 'claude-opus-4' })).toBe('modelo-fuera-de-lista')
    expect(regla(p, { modelo: 'claude-sonnet-4-5' })).toBeNull()
  })
})

describe('decidir: esfuerzo máximo', () => {
  const p = pol({ esfuerzoMaximo: 'normal' })
  it('por encima, no; igual o por debajo, sí; sin nivel (Auto), sí', () => {
    expect(regla(p, { esfuerzo: 'a-fondo' })).toBe('esfuerzo-maximo')
    expect(regla(p, { esfuerzo: 'normal' })).toBeNull()
    expect(regla(p, { esfuerzo: 'rapido' })).toBeNull()
    expect(regla(p, {})).toBeNull()
  })
  it('la frase dice hasta dónde se puede', () => {
    const d = decidir(p, { esfuerzo: 'maximo' })
    expect(!d.permitido && d.frase).toContain('«Normal»')
  })
})

describe('decidir: carpetas', () => {
  it('vetada: la carpeta y todo lo de dentro', () => {
    const p = pol({ carpetas: { vetadas: ['~/secretos'] } })
    expect(regla(p, { carpeta: '/home/ana/secretos' })).toBe('carpeta-vetada')
    expect(regla(p, { carpeta: '/home/ana/secretos/rrhh' })).toBe('carpeta-vetada')
    expect(regla(p, { carpeta: '/home/ana/secretosx' })).toBeNull()
  })
  it('permitidas: fuera de ellas, no; una carpeta nueva y vacía, sí', () => {
    const p = pol({ carpetas: { permitidas: ['/srv/proyectos/*'] } })
    expect(regla(p, { carpeta: '/srv/proyectos/web/src' })).toBeNull()
    expect(regla(p, { carpeta: '/home/ana' })).toBe('carpeta-fuera-de-lista')
    expect(regla(p, { carpeta: null })).toBeNull()
  })
  it('«**» cruza carpetas y en Windows no importan mayúsculas ni barras', () => {
    expect(dentroDe('/srv/**/clientes', '/srv/a/b/clientes/x')).toBe(true)
    expect(dentroDe('C:/Trabajo', 'c:\\trabajo\\web', { sinMayusculas: true })).toBe(true)
    expect(dentroDe('C:/Trabajo', 'c:\\trabajo\\web')).toBe(false)
  })
})

describe('decidir: herramientas', () => {
  const p = pol({ herramientas: { vetadas: ['execute'], preguntar: ['fetch', 'edit'] } })
  it('una clase vetada no se usa', () => {
    const d = decidir(p, { herramienta: 'execute' })
    expect(d).toEqual({ permitido: false, regla: 'herramienta-vetada', frase: 'Tu organización (Acme) no deja ejecutar órdenes.' })
    expect(regla(p, { herramienta: 'read' })).toBeNull()
  })
  it('las de «preguntar» piden permiso siempre; sin política, nunca se fuerza', () => {
    expect(debePreguntar(p, 'fetch')).toBe(true)
    expect(debePreguntar(p, 'read')).toBe(false)
    expect(debePreguntar(null, 'fetch')).toBe(false)
  })
})

describe('decidir: gasto', () => {
  const p = pol({ gasto: { personaDia: 10, personaMes: 100, tarea: 2 } })
  it('una tarea que costaría más que el tope por tarea no empieza', () => {
    expect(regla(p, { costeEstimado: 2.5 })).toBe('gasto-tarea')
    expect(regla(p, { costeEstimado: 2 })).toBeNull()
  })
  it('al 80 % del día avisa; al 100 % bloquea', () => {
    const aviso = decidir(p, { gasto: { dia: 8, mes: 8 } })
    expect(aviso).toEqual({ permitido: true, avisos: ['Llevas 8,00 $ de 10,00 $ al día (80 %).'] })
    expect(regla(p, { gasto: { dia: 10, mes: 10 } })).toBe('gasto-dia')
    expect(regla(p, { gasto: { dia: 1, mes: 100 } })).toBe('gasto-mes')
  })
  it('con «avisar», al 100 % sigue y avisa', () => {
    const d = decidir(pol({ gasto: { personaDia: 10, alLlegar: 'avisar' } }), { gasto: { dia: 11, mes: 11 } })
    expect(d.permitido).toBe(true)
    expect(d.permitido && d.avisos[0]).toContain('110 %')
  })
  it('la frase del tope dice cuánto llevas y cuánto deja', () => {
    const d = decidir(p, { gasto: { dia: 10.5, mes: 20 } })
    expect(!d.permitido && d.frase).toBe('Hoy ya llevas 10,50 $ de los 10,00 $ que tu organización (Acme) deja al día.')
  })
})

describe('piezas', () => {
  it('coincide entero y sin mayúsculas; los puntos no son comodines', () => {
    expect(coincide('GPT-4o', 'gpt-4o')).toBe(true)
    expect(coincide('gpt-4o', 'gpt-4o-mini')).toBe(false)
    expect(coincide('a.b', 'axb')).toBe(false)
    expect(coincide('qwen?', 'qwen3')).toBe(true)
  })
  it('los nombres de un proveedor, sin prefijos y con su familia', () => {
    expect(nombresDe({ id: 'clave:openrouter', local: false })).toEqual(['clave:openrouter', 'openrouter'])
    expect(nombresDe(claude)).toEqual(['claude', 'anthropic'])
  })
  it('el resumen dice las reglas en frases', () => {
    const r = resumen(pol({ proveedores: { permitidos: ['claude', 'ollama'] }, esfuerzoMaximo: 'a-fondo', gasto: { personaDia: 5, tarea: 1 }, datos: { salida: 'locales' }, herramientas: { vetadas: ['delete'] } }))
    expect(r).toContain('Solo estas IAs: claude y ollama.')
    expect(r).toContain('Esfuerzo hasta «A fondo».')
    expect(r).toContain('Gasto hasta 5,00 $ al día y 1,00 $ por tarea; avisa al 80 % y, al llegar, no deja empezar más.')
    expect(r).toContain('Tu trabajo no sale de este ordenador: solo IAs locales.')
    expect(r).toContain('Nunca deja borrar ficheros.')
    expect(r.at(-1)).toContain('no se quita')
    expect(resumen(null)).toEqual([])
  })
})
