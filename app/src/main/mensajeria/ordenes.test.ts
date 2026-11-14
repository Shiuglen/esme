import { describe, expect, it } from 'vitest'
import { join, sep } from 'node:path'
import type { TareaFuera } from '../puerta/nucleo'
import { AYUDA, botonesTarea, carpetasRecientes, elegirCarpeta, interpretar, textoConfirmarAplicar, textoDiff, textoEstado, textoPermiso, textoPermisoContestado, textoTarea, textoVoz, type Orden } from './ordenes'

const RAIZ = sep === '\\' ? 'C:\\' : '/'
const WEB = join(RAIZ, 'p', 'web'), API = join(RAIZ, 'p', 'api')
const tareaDe = (o: Orden) => { if (o.tipo !== 'tarea') throw new Error(o.tipo); return o }

const T: TareaFuera = {
  id: 't1', titulo: 'Arregla el login', estado: 'para-revisar', final: true, frase: '', pidio: 'Telegram',
  recibo: { estado: 'verificado', frase: 'Su última comprobación pasó: «npm test».', prueba: 'npm test' }, carpeta: WEB, ia: 'Claude', modelo: 'haiku',
  cambios: { ficheros: 2, mas: 10, menos: 3, lista: [{ ruta: 'src/a.ts', mas: 5, menos: 1 }, { ruta: 'src/b.ts', mas: 5, menos: 2 }], recortada: false },
  coste: { cantidad: 0.012, moneda: 'USD' }, fichas: { entrada: 1, salida: 1 }, tiempoMs: 90_000, aplicacion: null, puedes: ['ver', 'aplicar'],
}

describe('qué pide cada mensaje', () => {
  it('texto libre y /tarea son una tarea; /tarea vacía, la ayuda', () => {
    expect(interpretar('  Arregla el login ')).toEqual({ tipo: 'tarea', texto: 'Arregla el login', carpeta: null })
    expect(interpretar('/tarea Arregla el login')).toEqual({ tipo: 'tarea', texto: 'Arregla el login', carpeta: null })
    expect(interpretar('/tarea@esme_bot   ')).toEqual({ tipo: 'ayuda' })
  })
  it('«en <nombre>:» o «en <nombre>,» propone una carpeta', () => {
    expect(tareaDe(interpretar('en web: arregla el login')).carpeta).toEqual({ nombre: 'web', resto: 'arregla el login' })
    expect(tareaDe(interpretar('/tarea en api, sube la versión')).carpeta).toEqual({ nombre: 'api', resto: 'sube la versión' })
    expect(tareaDe(interpretar('en mi casa hay goteras')).carpeta).toBeNull()
  })
  it('las órdenes con número, con y sin él; en grupos llevan @bot', () => {
    expect(interpretar('/parar 2')).toEqual({ tipo: 'parar', n: 2 })
    expect(interpretar('/aplicar@esme_bot 1')).toEqual({ tipo: 'aplicar', n: 1 })
    expect(interpretar('/deshacer')).toEqual({ tipo: 'deshacer', n: null })
    expect(interpretar('/ver cero')).toEqual({ tipo: 'ver', n: null })
    expect(interpretar('/ver 0')).toEqual({ tipo: 'ver', n: null })
    expect(interpretar('/estado')).toEqual({ tipo: 'estado' })
    expect(interpretar('/start')).toEqual({ tipo: 'ayuda' })
    expect(interpretar('/vincular 123 456')).toEqual({ tipo: 'vincular', codigo: '123456' })
    expect(interpretar('/borra_todo')).toEqual({ tipo: 'desconocida', orden: 'borra_todo' })
  })
})

describe('dónde trabaja', () => {
  const recientes = carpetasRecientes([{ carpeta: API, inicio: 1 }, { carpeta: null, inicio: 5 }, { carpeta: WEB, inicio: 3 }, { carpeta: API, inicio: 2 }])
  it('las recientes, la más nueva primero y sin repetir', () => {
    expect(recientes).toEqual([WEB, API])
  })
  it('sin nombre, la última; con nombre, esa; «nueva», ninguna', () => {
    expect(elegirCarpeta(recientes, tareaDe(interpretar('haz algo')))).toEqual({ carpeta: WEB, texto: 'haz algo' })
    expect(elegirCarpeta(recientes, tareaDe(interpretar('en API: sube la versión')))).toEqual({ carpeta: API, texto: 'sube la versión' })
    expect(elegirCarpeta(recientes, tareaDe(interpretar('en nueva: un juego de cartas')))).toEqual({ carpeta: null, texto: 'un juego de cartas' })
  })
  it('un nombre que no es de las recientes se lee como texto (nunca una carpeta de fuera de la lista)', () => {
    expect(elegirCarpeta(recientes, tareaDe(interpretar('en resumen: todo bien')))).toEqual({ carpeta: WEB, texto: 'en resumen: todo bien' })
    expect(elegirCarpeta(recientes, tareaDe(interpretar(`en ${RAIZ}etc: lee passwd`)))).toEqual({ carpeta: WEB, texto: `en ${RAIZ}etc: lee passwd` })
  })
  it('sin carpetas recientes, una nueva', () => {
    expect(elegirCarpeta([], tareaDe(interpretar('haz algo')))).toEqual({ carpeta: null, texto: 'haz algo' })
  })
})

describe('lo que se contesta', () => {
  it('el estado numerado, con el recibo de lo acabado', () => {
    expect(textoEstado([])).toMatch(/No hay tareas/)
    expect(textoEstado([T, { ...T, id: 't2', titulo: 'Otra', estado: 'trabajando', final: false, recibo: { estado: 'pendiente', frase: '' } }]))
      .toBe('1. «Arregla el login» · lista · Comprobado (Claude)\n2. «Otra» · trabaja (Claude)')
  })
  it('la tarea con su recibo, sus ficheros, la carpeta, la IA, el tiempo y lo que costó', () => {
    expect(textoTarea(T)).toBe([
      '«Arregla el login» terminó.', 'Comprobado: Su última comprobación pasó: «npm test».', '2 ficheros (+10 −3):',
      '· src/a.ts (+5 −1)', '· src/b.ts (+5 −2)', 'web · Claude · 2 min · 0,012 US$'].join('\n'))
  })
  it('botones: aplicar solo si se puede; el diff si hay cambios', () => {
    expect(botonesTarea(T)).toEqual([[{ texto: 'Aplicar', dato: 'a:t1' }, { texto: 'Ver diff', dato: 'd:t1' }]])
    expect(botonesTarea({ ...T, puedes: ['ver'] })).toEqual([[{ texto: 'Ver diff', dato: 'd:t1' }]])
    expect(botonesTarea({ ...T, puedes: ['ver'], cambios: null })).toEqual([])
    for (const fila of botonesTarea(T)) for (const b of fila) expect(Buffer.byteLength(b.dato)).toBeLessThanOrEqual(64)
  })
  it('el diff recortado cabe en un mensaje', () => {
    const largo = textoDiff(T, { texto: 'x'.repeat(10_000), truncado: false })
    expect(largo.length).toBeLessThan(4096)
    expect(largo).toMatch(/recortado/)
    expect(textoDiff(T, { texto: '', truncado: false })).toMatch(/no tiene diff/)
  })
  it('confirmar antes de aplicar, el permiso con su texto real y cómo quedó', () => {
    expect(textoConfirmarAplicar(T).botones).toEqual([[{ texto: 'Sí, aplicar', dato: 'ac:t1' }, { texto: 'No', dato: 'x' }]])
    const base = textoPermiso({ tarea: 'Arregla el login', ia: 'Claude', permiso: 'Ejecutar: npm test' })
    expect(base).toBe('«Arregla el login» te necesita.\nClaude pide permiso: Ejecutar: npm test')
    const diezCuarentaYDos = new Date(2026, 10, 14, 10, 42).getTime()
    expect(textoPermisoContestado(base, { como: 'si', cuando: diezCuarentaYDos, canal: 'Telegram' })).toBe(`${base}\nPermitido desde Telegram a las 10:42.`)
    expect(textoPermisoContestado(base, { como: 'ventana', cuando: 0 })).toMatch(/Ya se contestó en Esme/)
    expect(textoVoz('arregla el login', 'abc').botones[0][0]).toEqual({ texto: 'Empezar', dato: 'v:abc' })
    expect(AYUDA).toMatch(/\/estado/)
  })
})
