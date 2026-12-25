import { describe, expect, it } from 'vitest'
import type { Episodio } from '../lib/bridge'
import { detalleDe, ultimaVezDe } from './ultima-vez'

const DIA = 86_400_000, AHORA = Date.parse('2026-11-14T10:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()
let n = 0
const ep = (x: Partial<Episodio> = {}): Episodio => {
  n += 1
  return { tarea: `t${n}`, id: `e${n}`, ambito: 'proyecto:/home/ana/web', donde: 'web', titulo: `Tarea ${n}`, motor: 'claude-code', motor_nombre: 'Claude Code', modelo: null,
    veredicto: null, recibo: 'verificado', prueba: null, correcciones: [], ficheros: 1, turnos: 1, fin: iso(AHORA - 3 * DIA), apuntado: iso(AHORA - 3 * DIA),
    desenlace: 'sin decidir', enseña: false, parecido: 0.8, aqui: true, ...x }
}

describe('«La última vez le dijiste…»: lo que la caja te recuerda antes de pedir', () => {
  it('lo que le corregiste en la tarea parecida, con tus palabras, de qué tarea, con quién y cuándo', () => {
    const u = ultimaVezDe([ep({ titulo: 'Arreglar el login', correcciones: ['usa pnpm, no npm'], desenlace: 'la corregiste', enseña: true })], AHORA)
    expect(u).toMatchObject({ titulo: 'Arreglar el login', quien: 'Claude', cuando: 'hace 3 días', dijiste: 'usa pnpm, no npm', mas: 0, paso: null })
  })
  it('de varias correcciones, la última (la que quedó), y cuántas más hubo', () => {
    const u = ultimaVezDe([ep({ correcciones: ['hazlo en TypeScript', 'sin any', 'y con pruebas'], desenlace: 'la corregiste', enseña: true })], AHORA)
    expect(u).toMatchObject({ dijiste: 'y con pruebas', mas: 2 })
    // con tus palabras basta: lo que pasó después no se añade
    expect(ultimaVezDe([ep({ veredicto: 'descartada', correcciones: ['otra vez no'], enseña: true })], AHORA)?.paso).toBeNull()
  })
  it('sin correcciones, lo que pasó: la descartaste, la deshiciste o su comprobación falló', () => {
    expect(ultimaVezDe([ep({ veredicto: 'descartada', desenlace: 'la descartaste', enseña: true })], AHORA)?.paso).toBe('La descartaste.')
    expect(ultimaVezDe([ep({ veredicto: 'retirado', desenlace: 'la aplicaste y luego la deshiciste', enseña: true })], AHORA)?.paso).toBe('La aplicaste y luego la deshiciste.')
    expect(ultimaVezDe([ep({ recibo: 'falla', enseña: true })], AHORA)?.paso).toBe('Su comprobación falló.')
    expect(ultimaVezDe([ep({ recibo: 'error', enseña: true })], AHORA)?.paso).toBe('Acabó en error.')
  })
  it('lo que salió bien no se recuerda aquí: no hay nada que no repetir', () => {
    expect(ultimaVezDe([ep({ veredicto: 'te-lo-quedaste', desenlace: 'te la quedaste' })], AHORA)).toBeNull()
    expect(ultimaVezDe([], AHORA)).toBeNull()
    // si la mente dice que no enseña nada, no se recuerda aunque algo fallara
    expect(ultimaVezDe([ep({ recibo: 'falla', enseña: false })], AHORA)).toBeNull()
    // una corrección vacía no es nada que decir
    expect(ultimaVezDe([ep({ correcciones: ['  '], enseña: true })], AHORA)).toBeNull()
  })
  it('la primera que enseña algo, en el orden de la mente (este proyecto y lo que enseña, primero)', () => {
    const u = ultimaVezDe([ep({ titulo: 'Bien' }), ep({ titulo: 'Corregida', correcciones: ['otra vez no'], enseña: true }), ep({ titulo: 'Otra', recibo: 'falla', enseña: true })], AHORA)
    expect(u?.titulo).toBe('Corregida')
  })
  it('si fue en otro proyecto, lo dice', () => {
    expect(ultimaVezDe([ep({ aqui: false, donde: 'api', correcciones: ['x'], enseña: true })], AHORA)?.donde).toBe('api')
    expect(ultimaVezDe([ep({ aqui: true, correcciones: ['x'], enseña: true })], AHORA)?.donde).toBeNull()
    expect(ultimaVezDe([ep({ aqui: false, ambito: 'tú', donde: 'ti', correcciones: ['x'], enseña: true })], AHORA)?.donde).toBeNull()
  })
  it('la IA por su proveedor, nunca por el programa; sin ella, nadie', () => {
    expect(ultimaVezDe([ep({ motor: 'codex', motor_nombre: 'Codex', correcciones: ['x'], enseña: true })], AHORA)?.quien).toBe('ChatGPT')
    expect(ultimaVezDe([ep({ motor: null, motor_nombre: null, correcciones: ['x'], enseña: true })], AHORA)?.quien).toBeNull()
  })
  it('lo que dijiste, largo, se corta sin partir palabras', () => {
    const largo = 'no toques la base de datos de producción bajo ningún concepto, usa siempre la copia local que está en la carpeta de pruebas y avísame antes de migrar nada'
    const u = ultimaVezDe([ep({ correcciones: [largo], enseña: true })], AHORA)!
    expect(u.dijiste!.length).toBeLessThanOrEqual(121)
    expect(u.dijiste!.endsWith('…')).toBe(true)
    expect(largo.startsWith(u.dijiste!.slice(0, -1))).toBe(true)
    expect(u.dijiste!.slice(0, -1).endsWith(' ')).toBe(false)
    // y corta entre palabras: lo que seguía era un espacio o una coma
    expect(largo[u.dijiste!.length - 1]).toMatch(/[\s,]/)
  })
})

describe('el detalle de la tarea parecida', () => {
  it('con quién, en qué otro proyecto y cuándo; lo que no se sabe no se dice', () => {
    const u = ultimaVezDe([ep({ aqui: false, donde: 'api', correcciones: ['x'], enseña: true })], AHORA)!
    expect(detalleDe(u)).toBe('Claude, en api, hace 3 días')
    expect(detalleDe({ ...u, quien: null, donde: null })).toBe('hace 3 días')
  })
})
