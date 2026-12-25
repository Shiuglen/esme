import { describe, expect, it } from 'vitest'
import type { TareaTaller } from '../lib/bridge'
import { cierreDe } from './cierre'

// Lo que espera tu decisión al final de una conversación (P0-1, esquema «Te lo da»): se decide ahí, sin ir al Taller.
const MIA = { id: 'c', ruta: '/copias/c', rama: null, base: 'b', repo: null, destino: '/home/ana/despacho' }
const NUEVA = { ...MIA, destino: null }
const CAMBIOS = { ficheros: 2, mas: 30, menos: 4, lista: [] }
const t = (x: Partial<TareaTaller>): TareaTaller => ({
  id: 'x', titulo: 'x', texto: '', motor: 'qwen', motorNombre: 'Qwen Code', carpeta: '/home/ana/despacho', estado: 'lista', copia: MIA, inicio: 0, turnos: 1,
  herramientas: 0, cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null, actividad: [], opciones: [], modelo: null, actividadMs: 0, ...x,
}) as TareaTaller

describe('el cierre de una conversación', () => {
  it('lo que cambió en una copia de tu carpeta se aplica ahí, con lo que es y adónde va', () => {
    expect(cierreDe(t({ cambios: CAMBIOS }))).toEqual({ tipo: 'aplicar', ficheros: 2, mas: 30, menos: 4, carpeta: 'despacho', consejo: null })
    expect(cierreDe(t({ cambios: CAMBIOS, consejo: { estado: 'revisando', revisiones: [], frase: '', cuando: 0 } }))).toMatchObject({ tipo: 'aplicar', consejo: 'revisando' })
  })
  it('aplicado a tu carpeta se puede deshacer; guardado en su rama o como proyecto, se dice dónde', () => {
    expect(cierreDe(t({ cambios: CAMBIOS, aplicada: { cuando: 1, modo: 'carpeta', ficheros: 2 } }))).toEqual({ tipo: 'aplicada', ficheros: 2, carpeta: 'despacho' })
    expect(cierreDe(t({ cambios: CAMBIOS, copia: { ...MIA, repo: '/home/ana/web', rama: 'esme/x' }, aplicada: { cuando: 1, modo: 'rama', ficheros: 2, commit: 'abc1234def' } })))
      .toEqual({ tipo: 'rama', rama: 'esme/x', commit: 'abc1234' })
    expect(cierreDe(t({ carpeta: null, copia: NUEVA, cambios: CAMBIOS, aplicada: { cuando: 1, modo: 'exportada', ficheros: 2, destino: '/home/ana/Documentos/plan' } })))
      .toEqual({ tipo: 'exportada', destino: '/home/ana/Documentos/plan' })
  })
  it('sin carpeta, lo que escribió está en una carpeta nueva: se abre o se guarda, no se revisa', () => {
    expect(cierreDe(t({ carpeta: null, copia: NUEVA, cambios: CAMBIOS }))).toEqual({ tipo: 'nueva', ficheros: 2 })
    expect(cierreDe(t({ estado: 'trabajando', carpeta: null, copia: NUEVA, cambios: CAMBIOS }))).toBeNull()   // aún no lo ha dejado
  })
  it('un permiso y un fallo sin relevo esperan; mientras trabaja, sin cambios o con relevo, nada', () => {
    expect(cierreDe(t({ estado: 'esperando', permiso: { titulo: 'Guardar', opciones: [] } }))).toEqual({ tipo: 'permiso' })
    expect(cierreDe(t({ estado: 'error', error: 'sin cuota' }))).toEqual({ tipo: 'fallo' })
    expect(cierreDe(t({ estado: 'error', error: 'sin cuota', relevoA: 'y' }))).toBeNull()
    expect(cierreDe(t({ estado: 'trabajando', cambios: CAMBIOS }))).toBeNull()
    expect(cierreDe(t({ cambios: null }))).toBeNull()
    expect(cierreDe(t({ cambios: { ficheros: 0, mas: 0, menos: 0, lista: [] } }))).toBeNull()
  })
})
