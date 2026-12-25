import { describe, expect, it } from 'vitest'
import type { TareaTaller } from '../lib/bridge'
import { asuntosDe, cortadaQueEspera, cuentaDe } from './asuntos'

const AHORA = Date.UTC(2026, 9, 31, 12)
const H = 3_600_000
const t = (x: Partial<TareaTaller> & { id: string }): TareaTaller => ({
  titulo: x.id, texto: '', motor: 'qwen', motorNombre: 'Qwen Code', carpeta: null, estado: 'lista', copia: null, inicio: AHORA - H, turnos: 1,
  herramientas: 0, cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null, actividad: [], opciones: [], modelo: null, actividadMs: 0, ...x,
}) as TareaTaller
// una copia de tu carpeta: lo que cambia se lleva allí (sin repo ni destino, nació en una carpeta nueva)
const MIA = { id: 'c', ruta: '/copias/c', rama: null, base: 'b', repo: null, destino: '/home/ana/despacho' }

describe('Hoy: las tareas reales del Taller, ordenadas por lo que piden de ti', () => {
  it('te necesita: un permiso que espera, un error sin relevo y un resultado sin aplicar', () => {
    const r = asuntosDe([
      t({ id: 'p', estado: 'esperando', permiso: { titulo: 'Ejecutar npm test', opciones: [] } }),
      t({ id: 'e', estado: 'error', error: 'Free usage limit reached' }),
      t({ id: 'l', estado: 'lista', fin: AHORA - 1000, copia: MIA, cambios: { ficheros: 2, mas: 30, menos: 4, lista: [] } }),
    ], AHORA)
    expect(r.map((a) => [a.id, a.estado])).toEqual([['p', 'te-necesita'], ['e', 'te-necesita'], ['l', 'te-necesita']])
    expect(r[0].motivo).toBe('Pide permiso: Ejecutar npm test')
    expect(r[1].motivo).toBe('No pudo: Free usage limit reached')
    expect(r[2].motivo).toBe('2 ficheros listos para revisar (+30 −4)')
    expect(asuntosDe([t({ id: 'uno', estado: 'lista', fin: AHORA, copia: MIA, cambios: { ficheros: 1, mas: 3, menos: 0, lista: [] } })], AHORA)[0].motivo).toBe('1 fichero listo para revisar (+3 −0)')
  })
  it('en marcha, terminado y quieto; lo terminado viejo y lo parado viejo no salen en Hoy', () => {
    const r = asuntosDe([
      t({ id: 'w', estado: 'trabajando', inicio: AHORA - 600_000 }),
      t({ id: 'prep', estado: 'preparando', inicio: AHORA - 1000 }),
      t({ id: 'apl', estado: 'lista', fin: AHORA - 2 * H, cambios: { ficheros: 1, mas: 1, menos: 0, lista: [] }, aplicada: { cuando: AHORA - H, modo: 'carpeta', ficheros: 1 } }),
      t({ id: 'nada', estado: 'lista', fin: AHORA - 3 * H, cambios: null }),
      t({ id: 'vieja', estado: 'lista', fin: AHORA - 30 * H, cambios: null }),
      t({ id: 'par', estado: 'parada', inicio: AHORA - 2 * 24 * H }),
      t({ id: 'parvieja', estado: 'parada', inicio: AHORA - 9 * 24 * H }),
    ], AHORA)
    expect(r.map((a) => [a.id, a.estado])).toEqual([
      ['prep', 'en-marcha'], ['w', 'en-marcha'], ['apl', 'terminado'], ['nada', 'terminado'], ['par', 'quieto']])
    expect(r.find((a) => a.id === 'apl')!.motivo).toBe('Aplicado: 1 fichero')
  })
  it('lo que se cortó a medias te necesita (como dice la campana); lo que paraste tú, no', () => {
    const cortada = { cuando: AHORA - H, por: 'cierre' as const, caidas: 0 }
    const r = asuntosDe([
      t({ id: 'par', estado: 'parada', inicio: AHORA - 2 * H, fin: AHORA - H }),
      t({ id: 'cor', estado: 'parada', inicio: AHORA - 2 * H, fin: AHORA - H, cortada }),
      t({ id: 'seguida', estado: 'parada', inicio: AHORA - 2 * H, fin: AHORA - H, cortada, relevoA: 'otra' }),
    ], AHORA)
    expect(r.map((a) => [a.id, a.estado, a.motivo])).toEqual([['cor', 'te-necesita', 'Se cortó a medias'], ['par', 'quieto', 'Parada'], ['seguida', 'quieto', 'Parada']])
    expect(cortadaQueEspera({ estado: 'parada', cortada })).toBe(true)
    expect(cortadaQueEspera({ estado: 'trabajando', cortada })).toBe(false)
    expect(cortadaQueEspera({ estado: 'parada' })).toBe(false)
    expect(cortadaQueEspera({ estado: 'parada', cortada, arena: 'consejo-p:x' })).toBe(false)
  })
  it('sin carpeta, lo que escribió queda en su carpeta nueva: no te necesita, está hecho', () => {
    const nueva = { ...MIA, destino: null }
    const r = asuntosDe([
      t({ id: 'muda', estado: 'lista', fin: AHORA - 1000, copia: nueva, cambios: { ficheros: 2, mas: 30, menos: 0, lista: [] } }),
      t({ id: 'dijo', estado: 'lista', fin: AHORA - 2000, copia: nueva, cambios: { ficheros: 1, mas: 9, menos: 0, lista: [] }, respuesta: 'Te dejé el plan en plan.md.' }),
    ], AHORA)
    expect(r.map((a) => [a.id, a.estado, a.motivo])).toEqual([['muda', 'terminado', '2 ficheros en una carpeta nueva'], ['dijo', 'terminado', 'Te dejé el plan en plan.md.']])
    // en un repositorio sí se lleva: a su rama o a tu carpeta
    expect(asuntosDe([t({ id: 'repo', estado: 'lista', fin: AHORA, copia: { ...nueva, repo: '/home/ana/web' }, cambios: { ficheros: 1, mas: 1, menos: 0, lista: [] } })], AHORA)[0].estado).toBe('te-necesita')
  })
  it('un error que ya siguió con otro motor no te necesita: está en marcha en su relevo', () => {
    const r = asuntosDe([t({ id: 'e', estado: 'error', error: 'sin cuota', relevoA: 'r' }), t({ id: 'r', estado: 'trabajando', relevoDe: 'e' })], AHORA)
    expect(r.map((a) => a.id)).toEqual(['r'])
  })
  it('dentro de «te necesita» primero los permisos, luego los errores y luego lo que revisar; y lo más reciente antes', () => {
    const r = asuntosDe([
      t({ id: 'l', estado: 'lista', fin: AHORA - 10, copia: MIA, cambios: { ficheros: 1, mas: 1, menos: 0, lista: [] } }),
      t({ id: 'e1', estado: 'error', inicio: AHORA - 5 * H }), t({ id: 'e2', estado: 'error', inicio: AHORA - H }),
      t({ id: 'p', estado: 'esperando', permiso: { titulo: 'x', opciones: [] }, inicio: AHORA - 9 * H }),
    ], AHORA)
    expect(r.map((a) => a.id)).toEqual(['p', 'e2', 'e1', 'l'])
  })
  it('lo terminado que contestó enseña el principio de su respuesta, no «Terminó sin cambios»', () => {
    const r = asuntosDe([
      t({ id: 'resp', estado: 'lista', fin: AHORA - 1000, respuesta: '## Tu carpeta\n\nTiene **3 planos** y un `presupuesto.xlsx`:\n- plano-1.pdf\n- plano-2.pdf' }),
      t({ id: 'muda', estado: 'lista', fin: AHORA - 2000 }),
      t({ id: 'blanca', estado: 'lista', fin: AHORA - 3000, respuesta: '  \n```\n```\n' }),
    ], AHORA)
    expect(r.map((a) => a.motivo)).toEqual(['Tu carpeta · Tiene 3 planos y un presupuesto.xlsx: plano-1.pdf · plano-2.pdf', 'Terminó sin cambios', 'Terminó sin cambios'])
  })
  it('la respuesta, en una línea que se lee: sin bloques de código ni enlaces crudos, y cortada en una palabra', async () => {
    const { principioDe } = await import('./asuntos')
    expect(principioDe('Hecho. Mira [el plan](https://x.es/plan.md).\n```ts\nconst a = 1\n```\nY nada más.')).toBe('Hecho. Mira el plan. Y nada más.')
    expect(principioDe('1. Primero esto\n2) Luego aquello\n> cita')).toBe('Primero esto · Luego aquello · cita')
    const largo = principioDe('palabras '.repeat(40))!
    expect(largo.length).toBeLessThanOrEqual(121)
    expect(largo).toMatch(/ palabras…$/)
    expect(principioDe('Creé __mi_plan_semanal.md__ con _cinco_ pasos')).toBe('Creé mi_plan_semanal.md con cinco pasos')
    expect(principioDe(undefined)).toBeNull()
    expect(principioDe('   ')).toBeNull()
  })
  it('la cuenta de la muesca: cuántos te necesitan y cuántos están en marcha', () => {
    const r = asuntosDe([t({ id: 'p', estado: 'esperando', permiso: { titulo: 'x', opciones: [] } }), t({ id: 'w', estado: 'trabajando' }), t({ id: 'w2', estado: 'trabajando' })], AHORA)
    expect(cuentaDe(r)).toEqual({ teNecesita: 1, enMarcha: 2 })
  })
})

describe('hace cuánto: lo que se lee junto a cada asunto', () => {
  it('de ahora mismo a hace días, sin «hace 0 min» ni horas en el futuro', async () => {
    const { haceCuanto } = await import('./asuntos')
    expect(haceCuanto(AHORA - 20_000, AHORA)).toBe('ahora mismo')
    expect(haceCuanto(AHORA + 60_000, AHORA)).toBe('ahora mismo')
    expect(haceCuanto(AHORA - 5 * 60_000, AHORA)).toBe('hace 5 min')
    expect(haceCuanto(AHORA - 2 * H, AHORA)).toBe('hace 2 h')
    expect(haceCuanto(AHORA - 30 * H, AHORA)).toBe('ayer')
    expect(haceCuanto(AHORA - 4 * 24 * H, AHORA)).toBe('hace 4 días')
  })
})

describe('lo que no terminó porque le dijiste que no', () => {
  it('te necesita, y se dice tal cual (sin «No pudo: No terminó»)', () => {
    const error = 'No terminó: le dijiste que no a «Bash: npm test». Contéstale para que siga, o revisa lo que hizo.'
    const [a] = asuntosDe([t({ id: 'd', estado: 'error', error })], AHORA)
    expect(a).toMatchObject({ estado: 'te-necesita', motivo: error })
  })
})
