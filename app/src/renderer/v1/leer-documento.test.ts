import { describe, expect, it } from 'vitest'
import type { ItemLinea } from '../taller/linea'
import { documentoDe } from './leer-documento'

const h = (id: string, titulo: string, estado = 'completed'): ItemLinea => ({ tipo: 'herramienta', clave: id, id, titulo, estado })

describe('un asunto abierto se lee como un documento', () => {
  it('tu pedido como cita, lo que escribe el agente en párrafos y las herramientas seguidas plegadas en una línea', () => {
    const d = documentoDe([
      { tipo: 'usuario', clave: 'u', texto: 'Prepara la contestación' },
      { tipo: 'texto', clave: 't1', texto: 'Voy a leer el expediente. ' }, { tipo: 'texto', clave: 't2', texto: 'Empiezo.' },
      h('a', 'Leer expediente.md'), h('b', 'Leer demanda.pdf'), h('c', 'Ejecutar pandoc', 'failed'),
      { tipo: 'texto', clave: 't3', texto: 'El borrador está listo.' },
    ])
    expect(d).toEqual([
      { tipo: 'pedido', clave: 'u', texto: 'Prepara la contestación' },
      { tipo: 'escrito', clave: 't1', texto: 'Voy a leer el expediente. Empiezo.' },
      { tipo: 'acciones', clave: 'a', titulos: ['Leer expediente.md', 'Leer demanda.pdf', 'Ejecutar pandoc'], fallidas: 1, frase: 'Leyó expediente.md y demanda.pdf, y corrió `pandoc`, que falló.' },
      { tipo: 'escrito', clave: 't3', texto: 'El borrador está listo.' },
    ])
  })
  it('el pensamiento interno no se enseña, y no parte un párrafo en dos', () => {
    const d = documentoDe([{ tipo: 'texto', clave: 'a', texto: 'Uno ' }, { tipo: 'pensamiento', clave: 'p', texto: '…' }, { tipo: 'texto', clave: 'b', texto: 'dos.' }])
    expect(d).toEqual([{ tipo: 'escrito', clave: 'a', texto: 'Uno dos.' }])
  })
  it('lo que pasa por el camino se cuenta en una línea: de qué se acuerda, lo que aprobaste, los fallos y el final', () => {
    const d = documentoDe([
      { tipo: 'herencia', clave: 'm', tokens: 300, recuerdos: 2 }, { tipo: 'aprobado', clave: 'ap', titulo: 'Guardar el borrador' },
      { tipo: 'fallo', clave: 'f', mensaje: 'Free usage limit reached' }, { tipo: 'fin', clave: 'fin', motivo: 'end_turn', ms: 94_000 },
    ])
    expect(d).toEqual([
      { tipo: 'recuerdo', clave: 'm', recuerdos: 2 },
      { tipo: 'nota', clave: 'ap', texto: 'Aprobaste: Guardar el borrador' },
      { tipo: 'fallo', clave: 'f', texto: 'Free usage limit reached' },
      { tipo: 'nota', clave: 'fin', texto: 'Terminó en 1:34.' },
    ])
  })
  // «Me acuerdo: …» (P0-1): el recuerdo concreto llega con la herencia y se dice antes de la respuesta (taller/me-acuerdo.ts)
  it('de qué se acuerda va con el recuerdo concreto, si lo trae', () => {
    const primero = { texto: 'La web usa Next 15.', cuando: '2026-11-03T10:00:00', fuente: 'mcp' }
    expect(documentoDe([{ tipo: 'herencia', clave: 'm', tokens: 10, recuerdos: 3, primero }])).toEqual([{ tipo: 'recuerdo', clave: 'm', recuerdos: 3, primero }])
  })
  it('y las tareas parecidas que recibió la IA, para decírtelas en la hoja', () => {
    const parecidas = [{ tarea: 't1', titulo: 'Arreglar el login', desenlace: 'la corregiste', correcciones: ['usa pnpm'] }]
    expect(documentoDe([{ tipo: 'herencia', clave: 'm', tokens: 10, recuerdos: 0, parecidas }])).toEqual([{ tipo: 'recuerdo', clave: 'm', recuerdos: 0, parecidas }])
  })
  it('un texto vacío no deja un párrafo vacío, y una línea vacía es un documento vacío', () => {
    expect(documentoDe([{ tipo: 'texto', clave: 'a', texto: '   ' }])).toEqual([])
    expect(documentoDe([])).toEqual([])
  })
})

describe('lo que aprendió', () => {
  it('sale como su propio bloque, con lo que hace falta para deshacerlo', () => {
    expect(documentoDe([{ tipo: 'aprendido', clave: 'ap', id: 'a1b2c3d4e5f60718', texto: 'prefieres cinco pasos', nuevo: true, deshecho: false }]))
      .toEqual([{ tipo: 'aprendido', clave: 'ap', id: 'a1b2c3d4e5f60718', texto: 'prefieres cinco pasos', nuevo: true, deshecho: false }])
  })
  it('si choca con lo que ya sabías, lleva su número y con cuál choca, para decidirlo en la hoja', () => {
    expect(documentoDe([{ tipo: 'aprendido', clave: 'ap', id: 'x', texto: 'usa pnpm', nuevo: true, deshecho: false, hecho: 7, choca: { hecho: 3, texto: 'npm' } }]))
      .toEqual([{ tipo: 'aprendido', clave: 'ap', id: 'x', texto: 'usa pnpm', nuevo: true, deshecho: false, hecho: 7, choca: { hecho: 3, texto: 'npm' } }])
  })
  it('si la tarea siguió en una conversación nueva, se dice en su fila, con su porqué (y allí va su interruptor)', () => {
    expect(documentoDe([{ tipo: 'relevo-contexto', clave: 'r', texto: 'Conversación nueva con una nota: llevabas 3 h sin tocar esta tarea.' }]))
      .toEqual([{ tipo: 'relevo', clave: 'r', texto: 'Conversación nueva con una nota: llevabas 3 h sin tocar esta tarea.' }])
  })
  it('si el turno lo hizo otro proveedor, sale en la misma fila pero con el interruptor del proveedor', () => {
    expect(documentoDe([{ tipo: 'relevo-proveedor', clave: 'p', texto: 'Sigue ChatGPT · tu suscripción: a Claude · tu suscripción le quedaba un 2 %.' }]))
      .toEqual([{ tipo: 'relevo', clave: 'p', texto: 'Sigue ChatGPT · tu suscripción: a Claude · tu suscripción le quedaba un 2 %.', de: 'proveedor' }])
  })
})

describe('la escalera y el recibo en la conversación', () => {
  it('el recibo que dice algo sale en su línea; el de un escrito o sin cambios, no', () => {
    expect(documentoDe([
      { tipo: 'escalera', clave: 'e', accion: 'empezar', texto: 'Empiezo con Haiku.' },
      { tipo: 'recibo', clave: 'r1', estado: 'falla', texto: 'Su última comprobación falló: «npm test».' },
      { tipo: 'recibo', clave: 'r2', estado: 'texto', texto: 'Cambió 1 fichero de texto.' },
      { tipo: 'recibo', clave: 'r3', estado: 'sin-cambios', texto: 'No cambió ningún fichero.' },
    ])).toEqual([
      { tipo: 'escalera', clave: 'e', accion: 'empezar', texto: 'Empiezo con Haiku.' },
      { tipo: 'recibo', clave: 'r1', estado: 'falla', texto: 'Su última comprobación falló: «npm test».' },
    ])
  })
})
