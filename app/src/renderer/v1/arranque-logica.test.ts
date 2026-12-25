import { describe, expect, it } from 'vitest'
import { faltaCarpeta, fraseDeTusIAs, lugarEnLaReunion, pideTusFicheros, quienLaHara, TAREA_CON_CARPETA, TAREA_SIN_FICHEROS, tareaSegunCarpeta } from './arranque-logica'
import { PLANTILLAS_APARCADAS } from './plantillas-aparcadas'
import { PLANTILLAS_CASA } from './plantillas-casa'

// 14-nov: la bienvenida es una sola escena, sin pasos ni nada que avance solo. Lo primero que enseña son TUS IAs, las que
// encontró en este ordenador, reunidas alrededor de Esme: la promesa («todas tus IAs, una sola mente») con tus datos.
describe('la bienvenida dice qué IAs encontró', () => {
  const ia = (nombre: string, id = nombre.toLowerCase()) => ({ id, nombre })
  it('mientras busca, lo dice', () => {
    expect(fraseDeTusIAs(null)).toBe('Buscando tus IAs en este ordenador…')
  })
  it('sin ninguna, pide conectar la que ya pagas', () => {
    expect(fraseDeTusIAs([])).toBe('No encontré ninguna de tus IAs en este ordenador. Conecta la que ya pagas y empezamos.')
  })
  it('con una, la nombra y dice qué gana conectando otra', () => {
    expect(fraseDeTusIAs([ia('Claude')])).toBe('Encontré Claude. Si conectas otra, cuando a una se le acabe el límite seguirá la otra con tu trabajo.')
  })
  it('con varias, cuántas y cuáles, y que trabajan como una', () => {
    expect(fraseDeTusIAs([ia('Claude'), ia('Gemini'), ia('OpenRouter')]))
      .toBe('Encontré 3: Claude, Gemini y OpenRouter. Trabajan como una: si a una se le acaba el límite, sigue otra con tu trabajo.')
    expect(fraseDeTusIAs([ia('Claude'), ia('Gemini')])).toMatch(/^Encontré 2: Claude y Gemini\. /)
  })
  it('con muchas, las cuatro primeras y cuántas más', () => {
    const muchas = ['Claude', 'ChatGPT', 'Gemini', 'Qwen', 'Kimi', 'OpenRouter'].map((n) => ia(n))
    expect(fraseDeTusIAs(muchas)).toMatch(/^Encontré 6: Claude, ChatGPT, Gemini, Qwen y 2 más\. /)
  })
  it('«Tus claves» va en minúscula dentro de la frase', () => {
    expect(fraseDeTusIAs([ia('Claude'), ia('Tus claves', 'claves')])).toMatch(/^Encontré 2: Claude y tus claves\. /)
  })
})

describe('quién hará la primera tarea', () => {
  it('sin IAs, nadie; con una, ella; con varias, la que tenga sitio (lo pagado con sitio, primero)', () => {
    expect(quienLaHara(null)).toBeNull()
    expect(quienLaHara([])).toBeNull()
    expect(quienLaHara([{ id: 'claude', nombre: 'Claude' }])).toBe('Lo hará Claude.')
    expect(quienLaHara([{ id: 'claves', nombre: 'Tus claves' }])).toBe('Lo hará una IA con tus claves.')
    expect(quienLaHara([{ id: 'claude', nombre: 'Claude' }, { id: 'gemini', nombre: 'Gemini' }])).toBe('Lo hará la de tus IAs que tenga sitio.')
  })
})

describe('el sitio de cada IA, en corona sobre Esme', () => {
  const r = (p: { x: number; y: number }) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100]
  const todas = (n: number) => Array.from({ length: n }, (_, i) => lugarEnLaReunion(i, n))
  it('una, encima; dos, arriba a los lados', () => {
    expect(r(lugarEnLaReunion(0, 1))).toEqual([0, -1])
    expect(todas(2).map(r)).toEqual([[-0.5, -0.87], [0.5, -0.87]])
  })
  it('todas por encima de Esme, de izquierda a derecha, simétricas y en el borde', () => {
    for (let n = 1; n <= 6; n++) {
      const ps = todas(n)
      for (const p of ps) { expect(p.y).toBeLessThan(0); expect(Math.hypot(p.x, p.y)).toBeCloseTo(1) }
      for (let i = 1; i < n; i++) expect(ps[i].x).toBeGreaterThan(ps[i - 1].x)
      for (let i = 0; i < n; i++) expect(ps[i].x).toBeCloseTo(-ps[n - 1 - i].x)
    }
  })
  it('cuantas más, más abierta la corona, sin bajar nunca hasta la línea de Esme', () => {
    expect(todas(3)[0].x).toBeGreaterThan(todas(4)[0].x)
    expect(todas(6)[0].y).toBeLessThan(-0.2)
  })
})

// Medido el 8-nov (scripts/primer-resultado.mjs, perfil limpio): la primera tarea de Esme pedía «mira los ficheros de mi
// carpeta», pero sin carpeta elegida trabajaba en una vacía y el primer resultado era «la carpeta está vacía». El arreglo de
// ese día (avisar y ofrecer otra tarea) dejaba dos avisos, dos «Elegir carpeta…» y cinco salidas (P0-3 del replanteo, 9-nov).
// Ahora la tarea de muestra no necesita carpeta y, si eliges una, pasa sola a leer tus ficheros.
describe('el primer arranque: la tarea de muestra sirve con carpeta y sin ella', () => {
  const esme = PLANTILLAS_CASA.find((p) => p.id === 'esme.casa.esme')!.success.task
  it('la de Esme no necesita tu carpeta: deja algo tuyo y te contesta', () => {
    expect(esme).toBe(TAREA_SIN_FICHEROS)
    expect(pideTusFicheros(esme)).toBe(false)
    expect(faltaCarpeta(esme, null)).toBe(false)
  })
  it('si eliges carpeta, la tarea sin tocar pasa a leer tus ficheros; si la quitas, vuelve', () => {
    expect(tareaSegunCarpeta(TAREA_SIN_FICHEROS, '/home/ana/obra')).toBe(TAREA_CON_CARPETA)
    expect(pideTusFicheros(TAREA_CON_CARPETA)).toBe(true)
    expect(tareaSegunCarpeta(TAREA_CON_CARPETA, '/home/ana/otra')).toBe(TAREA_CON_CARPETA)
    expect(tareaSegunCarpeta(TAREA_CON_CARPETA, null)).toBe(TAREA_SIN_FICHEROS)
    expect(tareaSegunCarpeta(TAREA_SIN_FICHEROS, null)).toBe(TAREA_SIN_FICHEROS)
  })
  it('lo que escribiste tú no se toca nunca', () => {
    for (const t of ['Escribe un correo a mi jefa', 'Mira mis ficheros y ordénalos', `${TAREA_SIN_FICHEROS} y mándamelo`, ''])
      for (const ruta of [null, '/home/ana/obra']) expect(tareaSegunCarpeta(t, ruta), `${t} · ${ruta}`).toBe(t)
  })
  it('reconoce otras maneras de pedir tus ficheros', () => {
    for (const t of ['Resume mis documentos en una tabla', 'Revisa el código de este proyecto y dime qué falla', 'Lee los archivos de la carpeta y ordénalos', 'Mira tu repo']) expect(pideTusFicheros(t), t).toBe(true)
  })
  it('una tarea que crea algo desde cero no los pide', () => {
    for (const t of ['Prepara una tabla de plazos procesales civiles habituales', 'Escribe un correo a mi jefa', TAREA_SIN_FICHEROS]) expect(pideTusFicheros(t), t).toBe(false)
  })
  it('de las aparcadas, solo el Lienzo estrena leyendo tu carpeta', () => {
    for (const p of PLANTILLAS_APARCADAS) expect(pideTusFicheros(p.success.task), p.id).toBe(p.id === 'esme.casa.lienzo')
  })
  it('falta carpeta solo si la tarea lee tus ficheros y no has elegido ninguna', () => {
    expect(faltaCarpeta(TAREA_CON_CARPETA, null)).toBe(true)
    expect(faltaCarpeta(TAREA_CON_CARPETA, '/home/ana/obra')).toBe(false)
    expect(faltaCarpeta(TAREA_SIN_FICHEROS, null)).toBe(false)
  })
})
