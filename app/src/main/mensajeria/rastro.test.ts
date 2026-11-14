import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { limpiarHecho, Rastro, type HechoFuera } from './rastro'

let dir = ''
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'esme-rastro-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('el rastro de lo hecho desde fuera', () => {
  it('apunta quién, desde qué chat, qué tarea y cuándo; y se lo pasa a la organización', () => {
    const vistos: HechoFuera[] = []
    const r = new Rastro({ fichero: join(dir, 'rastro.jsonl'), ahora: () => 42, alApuntar: (h) => vistos.push(h) })
    r.apuntar({ canal: 'telegram', chat: 'a1b2c3d4e5f6', autor: '0f0f0f0f0f0f', accion: 'permiso', tarea: 't000001', concedido: true, clase: 'execute' })
    expect(r.leer()).toEqual([{ t: 42, canal: 'telegram', chat: 'a1b2c3d4e5f6', autor: '0f0f0f0f0f0f', accion: 'permiso', tarea: 't000001', concedido: true, clase: 'execute' }])
    expect(vistos).toHaveLength(1)
  })
  it('nunca el texto: lo que no es un id se cae, y una acción desconocida no se apunta', () => {
    const r = new Rastro({ fichero: join(dir, 'rastro.jsonl') })
    r.apuntar({ canal: 'telegram', chat: 'a1b2c3d4e5f6', accion: 'tarea', tarea: 'Borra la base de datos de clientes' } as never)
    r.apuntar({ canal: 'telegram', chat: 'a1b2c3d4e5f6', accion: 'leer-claves' } as never)
    const texto = readFileSync(join(dir, 'rastro.jsonl'), 'utf8')
    expect(texto).not.toContain('Borra')
    expect(r.leer()).toHaveLength(1)
    expect(limpiarHecho({ canal: 'telegram', chat: 'no vale con espacios', accion: 'tarea' })).toBeNull()
  })
})
