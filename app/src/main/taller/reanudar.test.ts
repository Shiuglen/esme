import { describe, expect, it } from 'vitest'
import { contextoDeReanudacion, ficherosDe, turnosDe } from './reanudar'
import type { EventoGuardado } from './taller'

const ev = (...e: EventoGuardado[]) => e

describe('turnosDe: lo que pasó en cada turno, sacado de los eventos guardados', () => {
  it('cada turno lleva lo que se pidió, lo último que dijo el motor, sus herramientas y cómo acabó', () => {
    const t = turnosDe(ev(
      { tipo: 'usuario', texto: 'Arregla el reloj' },
      { tipo: 'texto', texto: 'Miro el ' }, { tipo: 'texto', texto: 'código.' },
      { tipo: 'herramienta', id: 'h1', titulo: 'leer reloj.ts', estado: 'pending' },
      { tipo: 'herramienta', id: 'h1', estado: 'completed' },   // la misma herramienta, otra vez: cuenta una
      { tipo: 'herramienta', id: 'h2', titulo: 'editar reloj.ts' },
      { tipo: 'texto', texto: 'Listo: el reloj ya no se adelanta.' },
      { tipo: 'fin', motivo: 'end_turn', ms: 10 },
      { tipo: 'usuario', texto: 'Ahora en verde' },
      { tipo: 'fallo', mensaje: 'La sesión del motor está cerrada.' },
    ))
    expect(t).toEqual([
      { pedido: 'Arregla el reloj', respuesta: 'Listo: el reloj ya no se adelanta.', herramientas: 2, fin: 'end_turn' },
      { pedido: 'Ahora en verde', respuesta: '', herramientas: 0, fin: 'fallo: La sesión del motor está cerrada.' },
    ])
  })
  it('si tras la última herramienta no dijo nada, vale lo que dijo antes', () => {
    const t = turnosDe(ev({ tipo: 'usuario', texto: 'x' }, { tipo: 'texto', texto: 'Voy a probarlo.' }, { tipo: 'herramienta', id: 'h', titulo: 'npm test' }, { tipo: 'fin', motivo: 'end_turn', ms: 1 }))
    expect(t[0].respuesta).toBe('Voy a probarlo.')
  })
  it('lo que llega antes del primer pedido (opciones, la copia) no es un turno', () => {
    expect(turnosDe(ev({ tipo: 'copia', texto: 'aviso' }, { tipo: 'texto', texto: 'suelto' }, { tipo: 'herramienta', id: 'h0', titulo: 'preparar' }, { tipo: 'fin', motivo: 'end_turn', ms: 1 }))).toEqual([])
  })
})

describe('contextoDeReanudacion: el motor nuevo no empieza a ciegas (B-06, B-61)', () => {
  const eventos = ev(
    { tipo: 'usuario', texto: 'Arregla el reloj' }, { tipo: 'texto', texto: 'Listo: cambié reloj.ts.' }, { tipo: 'fin', motivo: 'end_turn', ms: 1 },
    { tipo: 'usuario', texto: 'Ahora en verde' }, { tipo: 'texto', texto: 'Hecho, ahora es verde.' }, { tipo: 'fin', motivo: 'end_turn', ms: 1 },
  )
  it('lleva el encargo, lo pedido y lo respondido en cada turno, y avisa de que los cambios ya están en la carpeta', () => {
    const c = contextoDeReanudacion({ encargo: 'Arregla el reloj', eventos })
    expect(c).toContain('Arregla el reloj')
    expect(c).toContain('Listo: cambié reloj.ts.')
    expect(c).toContain('Ahora en verde')
    expect(c).toContain('Hecho, ahora es verde.')
    expect(c).toMatch(/git (status|diff)/)
    expect(c.indexOf('Arregla el reloj')).toBeLessThan(c.indexOf('Ahora en verde'))
    expect(c.endsWith('\n\n')).toBe(true)   // el pedido de ahora va detrás, separado
  })
  it('el primer turno, que es el encargo, no se repite dos veces', () => {
    const c = contextoDeReanudacion({ encargo: 'Arregla el reloj', eventos })
    expect(c.split('Arregla el reloj')).toHaveLength(2)
  })
  it('a mitad de un turno lo dice: lo que ya cambió sigue en la carpeta', () => {
    expect(contextoDeReanudacion({ encargo: 'Arregla el reloj', eventos, aMedias: true })).toMatch(/a mitad/i)
  })
  it('una tarea larga no se come el mensaje: quedan los últimos turnos y se dice cuántos se omitieron', () => {
    const muchos: EventoGuardado[] = []
    for (let i = 0; i < 40; i++) muchos.push({ tipo: 'usuario', texto: `pedido ${i} ${'x'.repeat(500)}` }, { tipo: 'texto', texto: `respuesta ${i} ${'y'.repeat(2000)}` })
    const c = contextoDeReanudacion({ encargo: 'pedido 0', eventos: muchos })
    expect(c.length).toBeLessThan(12_000)
    expect(c).toContain('respuesta 39')
    expect(c).not.toContain('respuesta 1 ')
    expect(c).toMatch(/omit/i)
  })
  it('sin turnos guardados, al menos el encargo', () => {
    const c = contextoDeReanudacion({ encargo: 'Arregla el reloj', eventos: [] })
    expect(c).toContain('Arregla el reloj')
  })
})

describe('ficherosDe: el mapa que la conversación nueva no tiene', () => {
  const eventos = ev(
    { tipo: 'usuario', texto: 'Arregla el reloj' },
    { tipo: 'herramienta', id: 'h1', titulo: 'Read', rutas: ['/copias/t1/src/reloj.ts'] },
    { tipo: 'herramienta', id: 'h1', estado: 'completed' },
    { tipo: 'herramienta', id: 'h2', titulo: 'Edit', rutas: ['/copias/t1/src/portada.tsx'] },
    { tipo: 'herramienta', id: 'h3', titulo: 'Read', rutas: ['/copias/t1/src/reloj.ts'] },
    { tipo: 'herramienta', id: 'h4', titulo: 'Read', rutas: ['/etc/hosts'] },
  )
  it('los últimos primero, una vez cada uno y dichos desde la carpeta de la tarea', () => {
    expect(ficherosDe(eventos, '/copias/t1')).toEqual(['/etc/hosts', 'src/reloj.ts', 'src/portada.tsx'])
    expect(ficherosDe(eventos, '/copias/t1/')).toEqual(['/etc/hosts', 'src/reloj.ts', 'src/portada.tsx'])
  })
  it('sin carpeta los deja como vinieron, y no pasa de veinte', () => {
    expect(ficherosDe(eventos)[1]).toBe('/copias/t1/src/reloj.ts')
    const muchos = Array.from({ length: 30 }, (_, i): EventoGuardado => ({ tipo: 'herramienta', id: `h${i}`, rutas: [`/c/f${i}.ts`] }))
    const f = ficherosDe(muchos, '/c')
    expect(f).toHaveLength(20)
    expect(f[0]).toBe('f29.ts')
  })
  it('una carpeta que solo se parece no recorta la ruta', () => {
    expect(ficherosDe(ev({ tipo: 'herramienta', id: 'h', rutas: ['/copias/t10/a.ts'] }), '/copias/t1')).toEqual(['/copias/t10/a.ts'])
  })
})

describe('contextoDeReanudacion: el relevo por contexto y los ficheros', () => {
  const eventos = ev(
    { tipo: 'usuario', texto: 'Arregla el reloj' },
    { tipo: 'herramienta', id: 'h1', titulo: 'Edit', rutas: ['/copias/t1/src/reloj.ts'] },
    { tipo: 'texto', texto: 'Listo.' }, { tipo: 'fin', motivo: 'end_turn', ms: 10 },
  )
  it('en un relevo no dice que la conversación se cerró: dice que Esme abrió otra, y por qué', () => {
    const c = contextoDeReanudacion({ encargo: 'Arregla el reloj', eventos, relevo: true, raiz: '/copias/t1' })
    expect(c).toContain('[Sigues una tarea en una conversación nueva]')
    expect(c).toContain('ya pesaba mucho')
    expect(c).not.toContain('se cerró')
    expect(c).toContain('git status')
    expect(c).toContain('Los ficheros que leíste o tocaste, los últimos primero: src/reloj.ts')
    expect(c.endsWith('[Lo que te piden ahora:]\n\n')).toBe(true)
  })
  it('si hasta aquí la llevó otro proveedor, la nota lo dice y habla de él en tercera persona: quien lee no lo hizo', () => {
    const c = contextoDeReanudacion({ encargo: 'Arregla el reloj', eventos: [...eventos, { tipo: 'usuario', texto: 'Ahora en verde' }, { tipo: 'texto', texto: 'Hecho.' }], relevo: false, raiz: '/copias/t1', de: 'Claude · tu suscripción' })
    expect(c).toContain('[Sigues una tarea que empezó otro modelo]')
    expect(c).toContain('Hasta aquí la llevó Claude · tu suscripción: a su plan no le quedaba sitio para este turno y Esme te la pasa.')
    expect(c).toContain('Lo que ya cambió sigue en esta carpeta')
    expect(c).toContain('Los ficheros que leyó o tocó, los últimos primero: src/reloj.ts')
    expect(c).toContain('— Turno 2. Le pidieron: Ahora en verde\n  Respondió: Hecho.')
    expect(c).not.toMatch(/Respondiste|Te pidieron|cambiaste|leíste|ya pesaba mucho/)
    expect(c.endsWith('[Lo que te piden ahora:]\n\n')).toBe(true)
  })
  it('si la llevó un modelo más ligero y su comprobación falló, la nota lo dice así, no como un plan sin sitio', () => {
    const c = contextoDeReanudacion({ encargo: 'Arregla el reloj', eventos, raiz: '/copias/t1', de: 'Haiku', subida: true })
    expect(c).toContain('[Sigues una tarea que empezó otro modelo]')
    expect(c).toContain('Hasta aquí la llevó Haiku, un modelo más ligero, y su comprobación falló: Esme te la pasa en una conversación nueva.')
    expect(c).not.toContain('a su plan no le quedaba sitio')
    expect(c).toContain('Lo que ya cambió sigue en esta carpeta')
    expect(c).toContain('Los ficheros que leyó o tocó')
  })
  it('al retomar tras una caída sigue diciendo que se cerró, y también lleva los ficheros', () => {
    const c = contextoDeReanudacion({ encargo: 'Arregla el reloj', eventos, raiz: '/copias/t1' })
    expect(c).toContain('[Retomas una tarea que ya estaba en marcha]')
    expect(c).toContain('La conversación anterior se cerró y no la tienes')
    expect(c).toContain('src/reloj.ts')
  })
  it('sin ficheros no deja la línea vacía', () => {
    expect(contextoDeReanudacion({ encargo: 'x', eventos: ev({ tipo: 'usuario', texto: 'x' }) })).not.toContain('Los ficheros')
  })
})
