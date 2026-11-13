import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { apuntarRecomprobacion, guardar, leerGuardado, recomprobar } from './guardado'
import { investigar } from './nucleo'
import { PAGINAS, iaFalsa, webFalsa } from './falsos-prueba'

let dir = ''
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'investigar-')) })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

const AF = JSON.stringify({ afirmaciones: [
  { afirmacion: 'Entró en vigor en 2025.', cita_literal: 'La ley entró en vigor el 1 de enero de 2025', url: 'https://www.boe.es/ley/1' },
  { afirmacion: 'Hay seis meses.', cita_literal: 'El plazo para adaptarse es de seis meses desde la entrada en vigor', url: 'https://www.boe.es/ley/1' },
  { afirmacion: 'Deben publicar precios.', cita_literal: 'los proveedores deben publicar sus precios', url: 'https://blog.ejemplo.com/ley' },
  { afirmacion: 'El Gobierno dice un año.', cita_literal: 'el plazo para adaptarse es de un año', url: 'https://noticias.ej.org/plazo' },
] })

async function hecha() {
  const ia = iaFalsa({ plan: () => '{"subpreguntas": ["q"]}', extraer: () => AF, redactar: () => 'Entró en vigor en 2025 [1]. Hay seis meses [2]. Hay que publicar precios [3]. El Gobierno dice un año [4].' })
  const r = await investigar({ pregunta: '¿Qué dice la ley?', esfuerzo: 'rapido' }, { web: webFalsa(), ia: { modelo: ia.modelo, nombre: 'x' } })
  await guardar(dir, { id: 'i1', pregunta: '¿Qué dice la ley?', esfuerzo: 'rapido', creada: 5 }, r)
  return r
}

describe('guardar y volver a comprobar', () => {
  it('guarda informe.md y fuentes.json con la URL, la fecha, el sha256 y las citas', async () => {
    const r = await hecha()
    expect(await readFile(join(dir, 'informe.md'), 'utf8')).toBe(r.informe)
    const { guardado } = await leerGuardado(dir)
    expect(guardado).toMatchObject({ version: 1, id: 'i1', esfuerzo: 'rapido', recomprobaciones: [] })
    const boe = guardado.fuentes.find((f) => f.url === 'https://www.boe.es/ley/1')!
    expect(boe).toMatchObject({ dominio: 'boe.es', primaria: true, citas: [{ n: 1, cita: 'La ley entró en vigor el 1 de enero de 2025' }, { n: 2 }] })
    expect(typeof boe.leida).toBe('number')
  })

  it('sin cambios en la web, todas las citas siguen: verificado', async () => {
    await hecha()
    const { guardado, informe } = await leerGuardado(dir)
    const r = await recomprobar(guardado, informe, webFalsa().leer, () => 9)
    expect(r).toMatchObject({ cuando: 9, siguen: 4, cambiaron: 0, muertas: 0, citasRotas: 0, estado: 'verificado' })
    expect(r.fuentes.every((f) => f.estado === 'igual')).toBe(true)
  })

  it('una página cambiada y otra muerta: dice qué cita sigue, cuál cambió y qué enlace murió', async () => {
    await hecha()
    const { guardado, informe } = await leerGuardado(dir)
    const cambiadas = {
      ...PAGINAS,
      // cambió la página, pero la cita [1] sigue en ella; la [2] ya no
      'https://www.boe.es/ley/1': { titulo: 'Ley 1', texto: 'Artículo 1. La ley entró en vigor el 1 de enero de 2025 y se aplica a todos.\nArtículo 2. El plazo se amplió a un año.' },
    }
    const r = await recomprobar(guardado, informe, webFalsa(cambiadas, { muertas: ['https://blog.ejemplo.com/ley'] }).leer)
    expect(r.citas).toEqual([
      { n: 1, url: 'https://www.boe.es/ley/1', estado: 'sigue' },
      { n: 2, url: 'https://www.boe.es/ley/1', estado: 'cambio' },
      { n: 3, url: 'https://blog.ejemplo.com/ley', estado: 'muerta' },
      { n: 4, url: 'https://noticias.ej.org/plazo', estado: 'sigue' },
    ])
    expect(r.fuentes.map((f) => f.estado)).toEqual(['cambio', 'muerta', 'igual'])
    expect(r.fuentes[1].error).toContain('404')
    expect(r).toMatchObject({ siguen: 2, cambiaron: 1, muertas: 1, estado: 'falla' })
    expect(r.frase).toBe('2 de 4 citas siguen en su fuente; 1 ya no está en su página (cambió) y 1 tiene el enlace caído.')
    await apuntarRecomprobacion(dir, r)
    expect((await leerGuardado(dir)).guardado.recomprobaciones).toHaveLength(1)
  })

  it('si alguien tocó el informe y metió una [n] que no existe, se dice', async () => {
    await hecha()
    await writeFile(join(dir, 'informe.md'), `${(await readFile(join(dir, 'informe.md'), 'utf8')).replace('# ¿Qué dice la ley?', '# ¿Qué dice la ley?\n\nY además esto otro [12].')}`)
    const { guardado, informe } = await leerGuardado(dir)
    const r = await recomprobar(guardado, informe, webFalsa().leer)
    expect(r).toMatchObject({ citasRotas: 1, estado: 'falla' })
  })

  it('un fuentes.json de una versión más nueva no se lee a ciegas', async () => {
    await writeFile(join(dir, 'fuentes.json'), JSON.stringify({ version: 99, fuentes: [] }))
    await expect(leerGuardado(dir)).rejects.toThrow('más nueva')
  })
})
