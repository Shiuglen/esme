import { describe, expect, it } from 'vitest'
import { actividadActual, aplicar, aplicarLote, describirHerramienta, leerReintento, plegar, type Evento, type ItemLinea } from './linea'

describe('aplicarLote', () => {
  it('da lo mismo que aplicar evento a evento', () => {
    const eventos: Evento[] = [
      { tipo: 'usuario', texto: 'hazlo' },
      { tipo: 'pensamiento', texto: 'pien' }, { tipo: 'pensamiento', texto: 'so' },
      { tipo: 'herramienta', id: 't1', titulo: 'Leer a.ts', estado: 'pending', clase: 'read' },
      { tipo: 'texto', texto: 'Ho' }, { tipo: 'texto', texto: 'la' },
      { tipo: 'herramienta', id: 't1', estado: 'completed', detalle: 'el fichero' },
      { tipo: 'plan', pasos: [{ texto: 'uno', estado: 'pending' }] },
      { tipo: 'fin', motivo: 'hecho', ms: 12 },
    ]
    const unoAUno = eventos.reduce((l, e) => aplicar(l, e), [] as ItemLinea[])
    expect(aplicarLote([] as ItemLinea[], eventos)).toEqual(unoAUno)
  })

  it('no toca la línea que le dan (copia antes de aplicar)', () => {
    const antes: ItemLinea[] = [{ tipo: 'usuario', clave: 'u', texto: 'a' }]
    const l = aplicarLote(antes, [{ tipo: 'texto', texto: 'b' }])
    expect(antes).toHaveLength(1)
    expect(l).toHaveLength(2)
  })

  it('con miles de eventos, el lote es mucho más rápido que ir de uno en uno', () => {
    // La sesión real del 21-oct: 78.134 eventos y una línea de 17.000 elementos.
    const eventos: Evento[] = []
    for (let i = 0; i < 20000; i++) eventos.push({ tipo: 'pensamiento', texto: 'p' })
    for (let i = 0; i < 5000; i++) eventos.push({ tipo: 'herramienta', id: `t${i}`, titulo: 'x', estado: 'completed' })

    const t0 = performance.now()
    aplicarLote([] as ItemLinea[], eventos)
    const lote = performance.now() - t0

    const t1 = performance.now()
    eventos.reduce((l, e) => aplicar(l, e), [] as ItemLinea[])
    const unoAUno = performance.now() - t1

    expect(lote).toBeLessThan(unoAUno)      // el lote no puede ser más lento
    expect(unoAUno / Math.max(lote, 0.01)).toBeGreaterThan(5)   // y tiene que ganar por mucho
  })
})

describe('plegar', () => {
  it('une los trozos de texto seguidos y separa por tipo', () => {
    const l = plegar([
      { tipo: 'usuario', texto: 'hazlo' },
      { tipo: 'pensamiento', texto: 'pien' }, { tipo: 'pensamiento', texto: 'so' },
      { tipo: 'texto', texto: 'Ho' }, { tipo: 'texto', texto: 'la' },
    ])
    expect(l.map((i) => i.tipo)).toEqual(['usuario', 'pensamiento', 'texto'])
    expect(l[1]).toMatchObject({ texto: 'pienso' })
    expect(l[2]).toMatchObject({ texto: 'Hola' })
  })

  it('una herramienta se actualiza en su sitio por id sin perder el título', () => {
    const l = plegar([
      { tipo: 'herramienta', id: 't1', titulo: 'Leer a.ts', estado: 'pending', clase: 'read' },
      { tipo: 'texto', texto: 'mientras' },
      { tipo: 'herramienta', id: 't1', estado: 'completed' },
    ])
    expect(l).toHaveLength(2)
    expect(l[0]).toMatchObject({ tipo: 'herramienta', titulo: 'Leer a.ts', estado: 'completed', clase: 'read' })
  })

  it('el plan se sustituye dentro del turno y cada turno nuevo tiene el suyo', () => {
    const p = (estado: string) => ({ tipo: 'plan' as const, pasos: [{ texto: 'uno', estado }] })
    const l = plegar([{ tipo: 'usuario', texto: 'a' }, p('pending'), p('completed'), { tipo: 'usuario', texto: 'b' }, p('pending')])
    expect(l.map((i) => i.tipo)).toEqual(['usuario', 'plan', 'usuario', 'plan'])
    expect(l[1]).toMatchObject({ pasos: [{ estado: 'completed' }] })
  })

  it('uso y contexto no cambian la línea', () => {
    const l = plegar([{ tipo: 'texto', texto: 'x' }])
    expect(aplicar(l, { tipo: 'uso', entrada: 1, salida: 2 })).toBe(l)
    expect(aplicar(l, { tipo: 'contexto', usado: 1, total: 9 })).toBe(l)
  })

  it('cada elemento tiene una clave estable y única', () => {
    const ev: Evento[] = [{ tipo: 'usuario', texto: 'a' }, { tipo: 'texto', texto: 'b' }, { tipo: 'herramienta', id: 'h', titulo: 'c' }, { tipo: 'fin', motivo: 'end_turn', ms: 5 }]
    const claves = plegar(ev).map((i) => i.clave)
    expect(new Set(claves).size).toBe(claves.length)
    expect(plegar(ev).map((i) => i.clave)).toEqual(claves)
  })
})

describe('actividadActual', () => {
  it('cuenta qué está haciendo el motor ahora mismo', () => {
    expect(actividadActual(plegar([{ tipo: 'herramienta', id: 'a', titulo: 'Editar app.tsx', estado: 'in_progress' }]))).toBe('Editar app.tsx')
    expect(actividadActual(plegar([{ tipo: 'pensamiento', texto: 'mmm' }]))).toBe('Pensando…')
    expect(actividadActual(plegar([{ tipo: 'texto', texto: 'Primera línea\nÚltima línea' }]))).toBe('Última línea')
    expect(actividadActual(plegar([{ tipo: 'texto', texto: 'x' }, { tipo: 'fin', motivo: 'end_turn', ms: 9 }]))).toBeNull()
  })
})

describe('describirHerramienta', () => {
  const h = (p: Partial<Extract<ItemLinea, { tipo: 'herramienta' }>>) => ({ tipo: 'herramienta' as const, clave: 'h', id: 'h', titulo: '', estado: 'completed', ...p })
  it('los títulos escuetos se cuentan en castellano con su fichero u orden', () => {
    expect(describirHerramienta(h({ titulo: 'write', nombre: 'write', clase: 'edit', rutas: ['src/a.txt'] }))).toEqual({ texto: 'Escribe', objeto: 'src/a.txt' })
    expect(describirHerramienta(h({ titulo: 'edit', clase: 'edit', rutas: ['b.ts'] }))).toEqual({ texto: 'Edita', objeto: 'b.ts' })
    expect(describirHerramienta(h({ titulo: 'read', clase: 'read', rutas: ['c.md'] }))).toEqual({ texto: 'Lee', objeto: 'c.md' })
    expect(describirHerramienta(h({ titulo: 'bash', clase: 'execute', detalle: 'npm test' }))).toEqual({ texto: 'Ejecuta', codigo: 'npm test' })
    expect(describirHerramienta(h({ titulo: 'grep', clase: 'search', detalle: 'TODO' }))).toEqual({ texto: 'Busca', objeto: '«TODO»' })
    expect(describirHerramienta(h({ titulo: 'webfetch', clase: 'fetch', detalle: 'https://docs.ejemplo.com/a/b' }))).toEqual({ texto: 'Consulta', objeto: 'docs.ejemplo.com' })
    expect(describirHerramienta(h({ titulo: 'todowrite', nombre: 'todowrite', clase: 'other' }))).toEqual({ texto: 'Actualiza su lista de pasos' })
  })
  it('un título que ya es una frase se respeta', () => {
    expect(describirHerramienta(h({ titulo: 'Editar a.txt', clase: 'edit', rutas: ['a.txt'] }))).toEqual({ texto: 'Editar a.txt' })
  })
  it('sin nada que contar, una palabra neutra', () => {
    expect(describirHerramienta(h({ titulo: '' }))).toEqual({ texto: 'Usa una herramienta' })
  })
})

describe('reintentos', () => {
  it('un reintento por límite del proveedor aparece en la línea y explica la espera', () => {
    const l = plegar([{ tipo: 'usuario', texto: 'a' }, { tipo: 'reintento', ms: 20000, motivo: 'Rate limit exceeded' }])
    expect(l[1]).toMatchObject({ tipo: 'reintento', ms: 20000 })
    expect(actividadActual(l)).toBe('Esperando al proveedor: límite de peticiones')
  })
  it('una espera dice qué espera: el límite, la sesión que se cerró o un fallo del proveedor', () => {
    expect(leerReintento(20000, 'Rate limit exceeded')).toEqual({ tipo: 'espera', titulo: 'El proveedor limita las peticiones: lo reintento en 20 s', detalle: 'Rate limit exceeded' })
    expect(leerReintento(4000, 'session closed · abro sesión nueva')).toEqual({ tipo: 'espera', titulo: 'Se cerró la sesión de la IA: abro otra en 4 s', detalle: 'session closed' })
    expect(leerReintento(8000, 'Internal error')).toEqual({ tipo: 'espera', titulo: 'El proveedor falló: lo reintento en 8 s', detalle: 'Internal error' })
  })
  it('con 0 ms no es una espera: es un cambio de camino, y se lee lo que hizo (sin el #gratis) con su motivo debajo', () => {
    expect(leerReintento(0, 'Bucle: repites la misma llamada (leer) 5 veces seguidas · paso a cerebras/llama3.1-8b#gratis'))
      .toEqual({ tipo: 'cambio', titulo: 'Se atascó en un bucle: paso a cerebras/llama3.1-8b', detalle: 'repites la misma llamada (leer) 5 veces seguidas' })
    expect(leerReintento(0, 'Rate limit exceeded · paso a openrouter/kimi:free')).toEqual({ tipo: 'cambio', titulo: 'Paso a openrouter/kimi:free', detalle: 'Rate limit exceeded' })
    expect(leerReintento(0, 'Free usage limit reached · sigo con otra cuenta: openrouter/x:free')).toMatchObject({ tipo: 'cambio', titulo: 'Sigo con otra cuenta: openrouter/x:free' })
    expect(leerReintento(0, 'algo raro')).toEqual({ tipo: 'cambio', titulo: 'Cambio de camino', detalle: 'algo raro' })
    const l = plegar([{ tipo: 'usuario', texto: 'a' }, { tipo: 'reintento', ms: 0, motivo: 'Rate limit exceeded · paso a openrouter/kimi:free' }])
    expect(actividadActual(l)).toBe('Paso a openrouter/kimi:free')
  })
})

describe('lo que Esme aprobó sola por el modo de la tarea', () => {
  it('queda en la línea de tiempo con su título', () => {
    expect(plegar([{ tipo: 'aprobado', titulo: 'Editar a.ts', clase: 'edit' }])).toEqual([{ tipo: 'aprobado', clave: 'aprobado-0', titulo: 'Editar a.ts' }])
  })
})

// «Aprendí: …» con Deshacer (V1.md, paso 5 del bucle).
describe('lo que aprendió la tarea', () => {
  const conLeccion: Evento[] = [
    { tipo: 'texto', texto: 'Hecho: dejé el plan.\n\n' }, { tipo: 'texto', texto: 'Aprendí: prefieres los planes en cinco pasos.' },
    { tipo: 'fin', motivo: 'end_turn', ms: 1000 },
    { tipo: 'aprendido', id: 'a1b2c3d4e5f60718', texto: 'prefieres los planes en cinco pasos.', nuevo: true },
  ]
  it('sale en su fila y la línea «Aprendí:» deja de verse en lo que escribió el motor', () => {
    const l = plegar(conLeccion)
    expect(l.filter((x) => x.tipo === 'texto').map((x) => (x as { texto: string }).texto)).toEqual(['Hecho: dejé el plan.'])
    expect(l.at(-1)).toMatchObject({ tipo: 'aprendido', id: 'a1b2c3d4e5f60718', texto: 'prefieres los planes en cinco pasos.', nuevo: true, deshecho: false })
    expect(actividadActual(l)).toBeNull()   // el turno ya acabó
  })
  it('Deshacer marca su fila, sin añadir otra; un olvido de otra cosa no cambia nada', () => {
    const l = plegar(conLeccion)
    const d = aplicar(l, { tipo: 'olvidado', id: 'a1b2c3d4e5f60718' })
    expect(d).toHaveLength(l.length)
    expect(d.at(-1)).toMatchObject({ tipo: 'aprendido', deshecho: true })
    expect(aplicar(l, { tipo: 'olvidado', id: 'ffffffffffffffff' })).toEqual(l)
  })
  it('si choca con lo que ya sabías, la fila lo guarda: su número en la mente y con cuál choca', () => {
    const l = plegar([{ tipo: 'aprendido', id: 'a1b2c3d4e5f60718', texto: 'el proyecto usa pnpm', nuevo: true, aclarar: true, hecho: 7, choca: { hecho: 3, texto: 'Uso npm para todo' } }])
    expect(l[0]).toMatchObject({ tipo: 'aprendido', hecho: 7, choca: { hecho: 3, texto: 'Uso npm para todo' } })
    // sin choque, la fila no lleva nada de eso
    expect(plegar([{ tipo: 'aprendido', id: 'a1b2c3d4e5f60718', texto: 'x', nuevo: true, hecho: 8 }])[0]).not.toHaveProperty('choca')
  })
  it('si el motor no escribió esa línea, su texto se queda como estaba', () => {
    const l = plegar([{ tipo: 'texto', texto: 'Hecho.' }, { tipo: 'aprendido', id: 'a1b2c3d4e5f60718', texto: 'otra cosa distinta', nuevo: true }])
    expect(l[0]).toMatchObject({ tipo: 'texto', texto: 'Hecho.' })
  })
})

// «Me acuerdo: …» (P0-1): la herencia trae el recuerdo más cercano y la línea lo guarda para decirlo antes de contestar
describe('de qué se acuerda al empezar', () => {
  const primero = { texto: 'La web usa Next 15.', cuando: '2026-11-03T10:00:00', fuente: 'mcp' }
  it('la línea guarda el recuerdo concreto con la herencia, y sin él cuenta cuántos', () => {
    expect(plegar([{ tipo: 'herencia', tokens: 90, recuerdos: 3, primero }])).toEqual([{ tipo: 'herencia', clave: 'herencia-0', tokens: 90, recuerdos: 3, primero }])
    expect(plegar([{ tipo: 'herencia', tokens: 90, recuerdos: 3 }])).toEqual([{ tipo: 'herencia', clave: 'herencia-0', tokens: 90, recuerdos: 3 }])
  })
  it('y las tareas parecidas que recibió, con cómo acabaron', () => {
    const parecidas = [{ tarea: 't1', titulo: 'Arreglar el login', desenlace: 'la corregiste', correcciones: ['usa pnpm'] }]
    expect(plegar([{ tipo: 'herencia', tokens: 90, recuerdos: 3, primero, parecidas }])[0]).toMatchObject({ tipo: 'herencia', parecidas })
  })
  it('mientras empieza, dice de qué se acuerda, no «le heredé»', () => {
    expect(actividadActual(plegar([{ tipo: 'herencia', tokens: 90, recuerdos: 3, primero }]))).toBe('Me acuerdo: La web usa Next 15.')
    expect(actividadActual(plegar([{ tipo: 'herencia', tokens: 90, recuerdos: 1 }]))).toBe('Me acuerdo de 1 cosa tuya sobre esto')
  })
})

describe('la escalera de modelos y el recibo en la línea', () => {
  it('por qué modelo empezó y a cuál subió salen en su fila; mientras sube lo dice, y el recibo cierra el turno', () => {
    const l = plegar([{ tipo: 'usuario', texto: 'arregla el login' },
      { tipo: 'escalera', accion: 'empezar', modelo: 'Haiku', texto: 'Empiezo con Haiku: aquí hay con qué comprobar el resultado.' },
      { tipo: 'fin', motivo: 'end_turn', ms: 1000 }, { tipo: 'recibo', estado: 'falla', frase: 'Su última comprobación falló: «npm test».', prueba: 'npm test' },
      { tipo: 'escalera', accion: 'subir', modelo: 'Sonnet', texto: 'La comprobación falló con Haiku («npm test»): sigo con Sonnet.' }])
    expect(l[1]).toEqual({ tipo: 'escalera', clave: 'escalera-1', accion: 'empezar', texto: 'Empiezo con Haiku: aquí hay con qué comprobar el resultado.' })
    expect(l[3]).toEqual({ tipo: 'recibo', clave: 'recibo-3', estado: 'falla', texto: 'Su última comprobación falló: «npm test».' })
    expect(actividadActual(l)).toBe('Siguiendo con un modelo más capaz')
    expect(actividadActual(l.slice(0, 4))).toBeNull()   // con el recibo, el turno ya acabó
  })
})

describe('el relevo por contexto en la línea', () => {
  const aviso = 'Conversación nueva con una nota: la anterior ya pesaba 182.340 fichas y cada llamada las releía enteras.'
  it('sale en su fila, con lo que el Taller dijo, y mientras abre lo dice', () => {
    const l = plegar([{ tipo: 'usuario', texto: 'sigue' }, { tipo: 'relevo-contexto', por: 'grande', contexto: 182_340, texto: aviso }])
    expect(l[1]).toEqual({ tipo: 'relevo-contexto', clave: 'relevo-1', texto: aviso })
    expect(actividadActual(l)).toBe('Abriendo una conversación nueva con una nota')
  })
  it('el cambio de proveedor antes del corte también sale en su fila, y mientras pasa el turno lo dice', () => {
    const cambio = 'Sigue ChatGPT · tu suscripción: a Claude · tu suscripción le quedaba un 2 % de su ventana de 5 horas y este turno no cabía.'
    const l = plegar([{ tipo: 'usuario', texto: 'sigue' }, { tipo: 'relevo-proveedor', de: 'Claude · tu suscripción', a: 'ChatGPT · tu suscripción', texto: cambio }])
    expect(l[1]).toEqual({ tipo: 'relevo-proveedor', clave: 'proveedor-1', texto: cambio })
    expect(actividadActual(l)).toBe('Pasando el turno a otro proveedor con una nota')
  })
})
