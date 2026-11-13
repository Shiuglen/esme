import { describe, expect, it } from 'vitest'
import { aceptarCandado, quitarRecuerdos, recuerdosDePartida, type RecuerdoParaMente, type MenteCostura } from './recuerdos-partida'
import { PLANTILLAS_CASA, type PlantillaCasa } from './plantillas-casa'
import { PLANTILLAS_APARCADAS } from './plantillas-aparcadas'

// una mente simulada: un Map por clave (así «si existe, se actualiza» y «olvidar por prefijo» son de verdad)
function menteSimulada() {
  const m = new Map<string, RecuerdoParaMente>()
  const mente: MenteCostura = {
    escribir: (r) => void m.set(r.clave, r),
    olvidarPorPrefijo: (p) => { for (const k of [...m.keys()]) if (k.startsWith(p)) m.delete(k) },
  }
  return { m, mente }
}

const auditoria = PLANTILLAS_APARCADAS.find((p) => p.id === 'esme.casa.auditoria')!     // trae un recuerdo (decision)
const despacho = PLANTILLAS_APARCADAS.find((p) => p.id === 'esme.casa.despacho')!       // trae un recuerdo (nota)

describe('los recuerdos de partida de una plantilla', () => {
  it('cada uno con su clave «<plantilla>/<id>», su kind y su procedencia', () => {
    const rs = recuerdosDePartida(auditoria)
    expect(rs.length).toBe(auditoria.recuerdos.length)
    const r = rs[0]
    expect(r.clave).toBe(`esme.casa.auditoria/${auditoria.recuerdos[0].id}`)
    expect(r.kind).toBe(r.tipo === 'decision' ? 'decision' : r.tipo === 'preferencia' ? 'preference' : 'note')
    expect(r.procedencia).toEqual({ plantilla: 'esme.casa.auditoria', version: auditoria.version })
  })

  it('aceptar el candado escribe sus recuerdos en la mente', async () => {
    const { m, mente } = menteSimulada()
    const n = await aceptarCandado(auditoria, mente)
    expect(n).toBe(auditoria.recuerdos.length)
    expect([...m.keys()].every((k) => k.startsWith('esme.casa.auditoria/'))).toBe(true)
  })

  it('quitar la plantilla olvida SOLO sus recuerdos, no los de otra', async () => {
    const { m, mente } = menteSimulada()
    await aceptarCandado(auditoria, mente)
    await aceptarCandado(despacho, mente)
    const antes = m.size
    await quitarRecuerdos(auditoria, mente)
    expect([...m.keys()].some((k) => k.startsWith('esme.casa.auditoria/'))).toBe(false)   // los suyos, fuera
    expect([...m.keys()].some((k) => k.startsWith('esme.casa.despacho/'))).toBe(true)      // los de otra, intactos
    expect(m.size).toBe(antes - auditoria.recuerdos.length)
  })

  it('aceptar dos veces no duplica: la clave manda (se actualiza)', async () => {
    const { m, mente } = menteSimulada()
    await aceptarCandado(auditoria, mente)
    const uno = m.size
    await aceptarCandado({ ...auditoria, recuerdos: auditoria.recuerdos.map((r) => ({ ...r, texto: r.texto + ' (v2)' })) } as PlantillaCasa, mente)
    expect(m.size).toBe(uno)   // misma clave, no gemelos
    expect([...m.values()][0].texto).toMatch(/\(v2\)$/)
  })

  it('una plantilla sin recuerdos no escribe nada', async () => {
    const { m, mente } = menteSimulada()
    const esme = PLANTILLAS_CASA.find((p) => p.id === 'esme.casa.esme')!
    expect(await aceptarCandado(esme, mente)).toBe(0)
    expect(m.size).toBe(0)
  })
})
