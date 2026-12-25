import { describe, expect, it } from 'vitest'
import type { ToolSet } from 'ai'
import { soloRecordar } from './mente'

const t = (d: string) => ({ description: d }) as unknown as ToolSet[string]

describe('la mente del creador, para Esme a mitad de la tarea', () => {
  it('de todo lo que ofrece el cerebro, solo recordar: anotar en tu memoria no se le da', () => {
    expect(soloRecordar({ recall: t('r'), remember: t('w'), browse: t('b') })).toEqual({ recordar: t('r') })
  })
  it('si el cerebro no sabe recordar, no hay herramienta', () => {
    expect(soloRecordar({ remember: t('w') })).toBeNull()
  })
})
