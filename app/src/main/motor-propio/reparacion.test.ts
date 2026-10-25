import { describe, expect, it } from 'vitest'
import { repararLlamada } from './reparacion'

const NUESTRAS = ['leer', 'listar', 'buscar', 'escribir', 'editar', 'ejecutar', 'recordar', 'consultar']

describe('reparar una llamada mal hecha antes de gastar una vuelta (Cline, Goose, AI SDK)', () => {
  it('los nombres que el modelo aprendió con otros agentes pasan a los de Esme, con sus claves y sus números', () => {
    expect(repararLlamada({ toolName: 'read_file', input: '{"file_path":"a.ts","offset":"5","limit":null}' }, NUESTRAS))
      .toEqual({ toolName: 'leer', input: '{"ruta":"a.ts","desde":5}' })
    expect(repararLlamada({ toolName: 'str_replace', input: '{"path":"a.ts","old_str":"x","new_str":"y","replace_all":"true"}' }, NUESTRAS))
      .toEqual({ toolName: 'editar', input: '{"ruta":"a.ts","viejo":"x","nuevo":"y","todas":true}' })
    expect(repararLlamada({ toolName: 'run_shell_command', input: '{"command":"pnpm test"}' }, NUESTRAS))
      .toEqual({ toolName: 'ejecutar', input: '{"orden":"pnpm test"}' })
  })
  it('un JSON con vallas de código o una coma de más se arregla en local', () => {
    expect(repararLlamada({ toolName: 'leer', input: '```json\n{"ruta": "a.ts",}\n```' }, NUESTRAS)).toEqual({ toolName: 'leer', input: '{"ruta":"a.ts"}' })
  })
  it('las claves de otra herramienta no se tocan: recordar sigue con su query', () => {
    expect(repararLlamada({ toolName: 'recall', input: '{"query":"cómo nombra las cosas"}' }, NUESTRAS)).toEqual({ toolName: 'recordar', input: '{"query":"cómo nombra las cosas"}' })
  })
  it('lo que no se puede arreglar con seguridad, no se arregla: una herramienta que no existe, o nada que cambiar', () => {
    expect(repararLlamada({ toolName: 'volar', input: '{}' }, NUESTRAS)).toBeNull()
    expect(repararLlamada({ toolName: 'leer', input: '{"ruta":"a.ts"}' }, NUESTRAS)).toBeNull()
    expect(repararLlamada({ toolName: 'leer', input: 'esto no es json' }, NUESTRAS)).toBeNull()
    expect(repararLlamada({ toolName: 'read_file', input: '{"file_path":"a.ts"}' }, ['buscar'])).toBeNull()   // si no la tiene, no
  })
})
