import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { ResultadoRevision } from './nucleo'
import { ServicioRevision, type DepsServicioRevision } from './servicio'
import type { ReciboRevision } from './tipos'

const raiz = mkdtempSync(join(tmpdir(), 'esme-revision-servicio-'))
afterAll(() => rmSync(raiz, { recursive: true, force: true }))

const recibo = { estado: 'verificado', frase: 'Rompe 1 prueba.' } as ReciboRevision
const resultado: ResultadoRevision = {
  titulo: 'Cambia la suma', origen: { tipo: 'github', url: 'https://github.com/ana/calc/pull/3', dueño: 'ana', repo: 'calc', numero: 3 }, cabeza: 'c'.repeat(40),
  hallazgos: [{ fichero: 'suma.js', linea: 2, severidad: 'alta', problema: 'p', porque: '', sugerencia: '', revisores: ['GPT'], confianza: 'media' }], descartados: [], recibo,
}
let n = 0
const deps = (x: Partial<DepsServicioRevision> = {}): DepsServicioRevision => ({
  raiz: join(raiz, String(++n)), modelos: async () => [], hacerIA: () => { throw new Error('no') }, leerPR: async () => { throw new Error('no') },
  publicar: vi.fn(async () => ({ url: 'https://github.com/ana/calc/pull/3#pullrequestreview-9' })),
  correrRevision: vi.fn(async (_p, d) => { d.progreso?.('revisar', 'Revisa GPT'); return resultado }),
  ...x,
})

describe('ServicioRevision', () => {
  it('empieza, avisa del progreso, guarda el índice y no publica solo', async () => {
    const emitidos: string[] = []
    const d = deps({ emitir: (p) => emitidos.push(p.fase) })
    const s = new ServicioRevision(d)
    const r = await s.empezar({ url: 'https://github.com/ana/calc/pull/3' }, { esfuerzo: 'maximo' })
    expect(r.ok).toBe(true)
    const e = await s.esperar((r as { id: string }).id)
    expect(e).toMatchObject({ estado: 'lista', esfuerzo: 'maximo', cabeza: 'c'.repeat(40) })
    expect(emitidos).toEqual(['revisar'])
    expect(d.publicar).not.toHaveBeenCalled()
    expect(JSON.parse(readFileSync(join(d.raiz, 'indice.json'), 'utf8'))[0].recibo.estado).toBe('verificado')
  })

  it('una PR de GitHub no se prueba salvo que se pida; una rama tuya, sí', async () => {
    const d = deps()
    const s = new ServicioRevision(d)
    await s.esperar(((await s.empezar({ url: 'https://github.com/ana/calc/pull/3' })) as { id: string }).id)
    await s.esperar(((await s.empezar({ url: 'https://github.com/ana/calc/pull/3' }, { probar: true })) as { id: string }).id)
    await s.esperar(((await s.empezar({ carpeta: '/tmp/x', base: 'main' })) as { id: string }).id)
    const probar = vi.mocked(d.correrRevision!).mock.calls.map((c) => c[0].probar)
    expect(probar).toEqual([false, true, true])
  })

  it('publicar: solo con la llamada, una vez, y solo de GitHub', async () => {
    const d = deps()
    const s = new ServicioRevision(d)
    const id = ((await s.empezar({ url: 'https://github.com/ana/calc/pull/3' })) as { id: string }).id
    await s.esperar(id)
    expect(await s.publicar(id)).toEqual({ ok: true, url: 'https://github.com/ana/calc/pull/3#pullrequestreview-9' })
    expect(vi.mocked(d.publicar).mock.calls[0][1].resumen).toContain('Rompe 1 prueba.')
    expect(await s.publicar(id)).toEqual({ ok: false, error: 'Ya está publicada.' })
    expect(d.publicar).toHaveBeenCalledTimes(1)
    const local = new ServicioRevision(deps({ correrRevision: async () => ({ ...resultado, origen: { tipo: 'local', carpeta: '/x', base: 'main', cabeza: 'HEAD' } }) }))
    const idl = ((await local.empezar({ carpeta: '/x', base: 'main' })) as { id: string }).id
    await local.esperar(idl)
    expect((await local.publicar(idl)).ok).toBe(false)
  })

  it('una entrada mala no empieza; un fallo queda como fallo; al reabrir, lo que trabajaba pasa a fallo', async () => {
    const d = deps({ correrRevision: async () => { throw new Error('No hay cambios entre la base y la cabeza.') } })
    const s = new ServicioRevision(d)
    expect(await s.empezar({ url: 'nada' })).toMatchObject({ ok: false })
    const id = ((await s.empezar({ carpeta: '/x', base: 'main' })) as { id: string }).id
    expect(await s.esperar(id)).toMatchObject({ estado: 'fallo', error: 'No hay cambios entre la base y la cabeza.' })
    const colgada = deps({ correrRevision: () => new Promise(() => {}) })
    const s2 = new ServicioRevision(colgada)
    await s2.empezar({ carpeta: '/x', base: 'main' })
    const s3 = new ServicioRevision({ ...colgada })
    expect((await s3.lista())[0]).toMatchObject({ estado: 'fallo', error: 'Esme se cerró mientras revisaba.' })
  })
})
