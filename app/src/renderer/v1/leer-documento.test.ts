import { describe, expect, it } from 'vitest'
import type { ItemLinea } from '../taller/linea'
import { cuadroDeRespuesta, documentoDe } from './leer-documento'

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
      { tipo: 'acciones', clave: 'a', titulos: ['Leer expediente.md', 'Leer demanda.pdf', 'Ejecutar pandoc'], fallidas: 1 },
      { tipo: 'escrito', clave: 't3', texto: 'El borrador está listo.' },
    ])
  })
  it('el pensamiento interno no se enseña, y no parte un párrafo en dos', () => {
    const d = documentoDe([{ tipo: 'texto', clave: 'a', texto: 'Uno ' }, { tipo: 'pensamiento', clave: 'p', texto: '…' }, { tipo: 'texto', clave: 'b', texto: 'dos.' }])
    expect(d).toEqual([{ tipo: 'escrito', clave: 'a', texto: 'Uno dos.' }])
  })
  it('lo que pasa por el camino se cuenta en una línea: la herencia de tu mente, lo que aprobaste, los fallos y el final', () => {
    const d = documentoDe([
      { tipo: 'herencia', clave: 'm', tokens: 300, recuerdos: 2 }, { tipo: 'aprobado', clave: 'ap', titulo: 'Guardar el borrador' },
      { tipo: 'fallo', clave: 'f', mensaje: 'Free usage limit reached' }, { tipo: 'fin', clave: 'fin', motivo: 'end_turn', ms: 94_000 },
    ])
    expect(d).toEqual([
      { tipo: 'nota', clave: 'm', texto: 'Empezó con 2 recuerdos de tu mente.' },
      { tipo: 'nota', clave: 'ap', texto: 'Aprobaste: Guardar el borrador' },
      { tipo: 'fallo', clave: 'f', texto: 'Free usage limit reached' },
      { tipo: 'nota', clave: 'fin', texto: 'Terminó en 1:34.' },
    ])
  })
  it('un solo recuerdo se dice en singular', () => {
    expect(documentoDe([{ tipo: 'herencia', clave: 'm', tokens: 10, recuerdos: 1 }])).toEqual([{ tipo: 'nota', clave: 'm', texto: 'Empezó con 1 recuerdo de tu mente.' }])
  })
  it('un texto vacío no deja un párrafo vacío, y una línea vacía es un documento vacío', () => {
    expect(documentoDe([{ tipo: 'texto', clave: 'a', texto: '   ' }])).toEqual([])
    expect(documentoDe([])).toEqual([])
  })
})

describe('el cuadro de respuesta del documento', () => {
  it('mientras espera tu permiso no deja enviar (antes el texto se perdía con un error) y dice qué hacer', () => {
    const c = cuadroDeRespuesta('esperando', 'Qwen Code')
    expect(c.bloqueado).toBe(true)
    expect(c.pista).toMatch(/decide/)
  })
  it('trabajando corrige sin parar; quieta responde o encarga', () => {
    expect(cuadroDeRespuesta('trabajando', 'Esme')).toMatchObject({ bloqueado: false, corrige: true })
    expect(cuadroDeRespuesta('preparando', 'Esme').corrige).toBe(true)
    expect(cuadroDeRespuesta('lista', 'Esme')).toMatchObject({ bloqueado: false, corrige: false })
  })
})
