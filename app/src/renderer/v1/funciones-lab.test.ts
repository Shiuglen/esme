import { beforeEach, describe, expect, it, vi } from 'vitest'
import { guardarLaboratorio, leerLaboratorio } from './interfaz'
import { conTerminal, pestanaAjustesVisible, pestanasAjustes, seccionesTienda, seccionTiendaVisible, verSelectorInterfaz } from './funciones-lab'

const almacen = new Map<string, string>()
beforeEach(() => {
  almacen.clear()
  vi.stubGlobal('localStorage', { getItem: (k: string) => almacen.get(k) ?? null, setItem: (k: string, v: string) => void almacen.set(k, v), removeItem: (k: string) => void almacen.delete(k) })
  vi.stubGlobal('dispatchEvent', vi.fn())
})

describe('Funciones de laboratorio: apagadas por defecto, nada se borra', () => {
  it('el interruptor empieza apagado, se guarda y avisa a la app', () => {
    expect(leerLaboratorio()).toBe(false)
    guardarLaboratorio(true)
    expect(leerLaboratorio()).toBe(true)
    expect(dispatchEvent).toHaveBeenCalledTimes(1)
    guardarLaboratorio(false)
    expect(leerLaboratorio()).toBe(false)
  })
  it('un valor raro en el almacén cuenta como apagado', () => {
    almacen.set('esme:laboratorio', '"quizá"')
    expect(leerLaboratorio()).toBe(false)
    almacen.set('esme:laboratorio', '{roto')
    expect(leerLaboratorio()).toBe(false)
  })
  it('Extensiones abre en Conectores y esconde los programas, los diseños, las peticiones y los módulos; con el laboratorio vuelven los siete', () => {
    expect(seccionesTienda(false).map((s) => s.id)).toEqual(['herramientas', 'skills', 'plantillas'])
    expect(seccionesTienda(true).map((s) => s.id)).toEqual(['herramientas', 'skills', 'plantillas', 'agentes', 'disenos', 'deseos', 'modulos'])
    expect(seccionesTienda(false, 'es').map((s) => s.nombre)).toEqual(['Conectores', 'Skills', 'Espacios'])
    expect(seccionesTienda(false, 'en').map((s) => s.nombre)).toEqual(['Connectors', 'Skills', 'Spaces'])
  })
  it('si apagas el laboratorio estando en Diseños, la Tienda vuelve a Herramientas en vez de quedarse en blanco', () => {
    expect(seccionTiendaVisible('disenos', false)).toBe('herramientas')
    expect(seccionTiendaVisible('disenos', true)).toBe('disenos')
    expect(seccionTiendaVisible('skills', false)).toBe('skills')
  })
  it('Ajustes esconde el Espejo sin laboratorio y vuelve a Motores si estabas en él', () => {
    expect(pestanasAjustes(false).map((p) => p.id)).not.toContain('espejo')
    expect(pestanasAjustes(true).map((p) => p.id)).toContain('espejo')
    expect(pestanasAjustes(false, 'es').map((p) => p.texto)).toEqual(['Tus IAs', 'Gasto', 'Apariencia', 'Plan y equipo', 'Cuenta', 'Sistema'])
    expect(pestanasAjustes(false, 'en').map((p) => p.texto)).toEqual(['Your AIs', 'Spending', 'Appearance', 'Plan and team', 'Account', 'System'])
    expect(pestanaAjustesVisible('espejo', false)).toBe('motores')
    expect(pestanaAjustesVisible('espejo', true)).toBe('espejo')
    expect(pestanaAjustesVisible('sistema', false)).toBe('sistema')
    // La cuenta es de todos, no del laboratorio: el aviso de actualizaciones lleva a ella.
    expect(pestanasAjustes(false).map((p) => p.id)).toContain('cuenta')
    expect(pestanaAjustesVisible('cuenta', false)).toBe('cuenta')
  })
  it('el selector de interfaz se esconde, salvo a quien ya está en la clásica (si no, no tendría vuelta)', () => {
    expect(verSelectorInterfaz(false, 'oficio')).toBe(false)
    expect(verSelectorInterfaz(false, 'clasica')).toBe(true)
    expect(verSelectorInterfaz(true, 'oficio')).toBe(true)
  })
  it('la terminal solo sale con el laboratorio, al final, y nunca dos veces', () => {
    const t = { id: 'terminal', nombre: 'Terminal', vista: 'esme.terminal' }
    const base = [{ id: 'hoy', nombre: 'Inicio' }, { id: 'tareas', nombre: 'Tareas', vista: 'esme.tareas' }]
    expect(conTerminal(base, false, t).map((s) => s.id)).toEqual(['hoy', 'tareas'])
    expect(conTerminal(base, true, t).map((s) => s.id)).toEqual(['hoy', 'tareas', 'terminal'])
    const conLaSuya = [...base, { id: 'consola', nombre: 'Consola', vista: 'esme.terminal' }]
    expect(conTerminal(conLaSuya, true, t).map((s) => s.id)).toEqual(['hoy', 'tareas', 'consola'])
  })
})
