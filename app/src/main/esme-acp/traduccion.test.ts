import type { ContentBlock } from '@agentclientprotocol/sdk'
import { describe, expect, it } from 'vitest'
import { MAX_TEXTO, actualizacionDeEncargo, encargoDesdePrompt } from './traduccion'

const texto = (t: string): ContentBlock => ({ type: 'text', text: t })
const ok = (r: ReturnType<typeof encargoDesdePrompt>) => { if (!r.ok) throw new Error(r.error); return r.encargo }

describe('el prompt de un editor, hecho encargo para la puerta del Taller', () => {
  it('el texto es la orden; el título, su primera línea; el origen dice de qué editor viene', () => {
    const e = ok(encargoDesdePrompt([texto('Añade un modo oscuro a la página de ajustes\ncon sus tests.')], { editor: 'Zed' }))
    expect(e.texto).toContain('Añade un modo oscuro')
    expect(e.titulo).toBe('Añade un modo oscuro a la página de ajustes')
    expect(e.origen).toBe('acp:zed')
  })
  it('el proyecto abierto en el editor viaja como contexto', () => {
    const e = ok(encargoDesdePrompt([texto('Arregla el test que falla en el login, por favor.')], { cwd: '/home/tu/web' }))
    expect(e.texto).toContain('En el proyecto abierto en el editor: /home/tu/web')
  })
  it('los enlaces a ficheros se citan y los recursos con texto entran como contexto', () => {
    const e = ok(encargoDesdePrompt([
      texto('Revisa este componente y simplifícalo sin cambiar lo que hace.'),
      { type: 'resource_link', name: 'Boton.tsx', uri: 'file:///home/tu/web/Boton.tsx' },
      { type: 'resource', resource: { uri: 'file:///home/tu/web/estilos.css', text: '.boton { color: red }' } },
    ]))
    expect(e.texto).toContain('Fichero: Boton.tsx (file:///home/tu/web/Boton.tsx)')
    expect(e.texto).toContain('Contenido de file:///home/tu/web/estilos.css:\n.boton { color: red }')
  })
  it('lo que no es texto (imagen, audio) se menciona: no se pierde en silencio', () => {
    const e = ok(encargoDesdePrompt([texto('Haz que la portada se parezca a esta captura.'), { type: 'image', data: 'AAAA', mimeType: 'image/png' }]))
    expect(e.texto).toMatch(/una imagen adjunta/i)
  })
  it('el mínimo se mide sobre TU orden, no sobre el contexto: un «hazlo» no pasa aunque la ruta lo alargue', () => {
    const corto = encargoDesdePrompt([texto('hazlo')], { cwd: '/home/tu/un-proyecto-con-nombre-largo' })
    expect(corto).toEqual({ ok: false, error: 'Con más detalle: mínimo 20 caracteres.' })
    expect(encargoDesdePrompt([texto('x'.repeat(19))]).ok).toBe(false)
    expect(encargoDesdePrompt([texto('x'.repeat(20))]).ok).toBe(true)
  })
  it('si un recurso no cabe, se cita por su ruta en vez de tirar el encargo', () => {
    const e = ok(encargoDesdePrompt([texto('Refactoriza este fichero enorme en módulos.'),
      { type: 'resource', resource: { uri: 'file:///big.ts', text: 'a'.repeat(MAX_TEXTO) } }]))
    expect(e.texto.length).toBeLessThanOrEqual(MAX_TEXTO)
    expect(e.texto).toMatch(/file:\/\/\/big\.ts.*no cabe/)
  })
  it('una orden más larga que el tope del Taller se rechaza con las palabras de la cola', () => {
    expect(encargoDesdePrompt([texto('y'.repeat(MAX_TEXTO + 1))])).toEqual({ ok: false, error: 'Tarea demasiado larga: hasta 20000 caracteres (es el tope de Esme).' })
  })
  it('el origen se limpia y el título se corta a 120', () => {
    const e = ok(encargoDesdePrompt([texto('t'.repeat(150))], { editor: 'Zed Editor! 2' }))
    expect(e.origen).toBe('acp:zed-editor-2')
    expect(e.titulo).toHaveLength(120)
    expect(ok(encargoDesdePrompt([texto('una orden suficientemente larga')])).origen).toBe('acp')
  })
})

describe('la vida del encargo, contada en el editor', () => {
  it('pendiente: el turno sigue abierto esperando tu decisión', () => {
    const a = actualizacionDeEncargo({ estado: 'pendiente' })
    expect(a.texto).toMatch(/aprobación/)
    expect(a.fin).toBeUndefined()
  })
  it('aceptado cierra el turno con end_turn y dice dónde seguirlo', () => {
    expect(actualizacionDeEncargo({ estado: 'aceptado' })).toMatchObject({ fin: 'end_turn' })
    expect(actualizacionDeEncargo({ estado: 'aceptado' }).texto).toMatch(/Tareas/)
  })
  it('rechazado es refusal; caducado termina sin trabajo', () => {
    expect(actualizacionDeEncargo({ estado: 'rechazado' }).fin).toBe('refusal')
    const c = actualizacionDeEncargo({ estado: 'caducado' })
    expect(c.fin).toBe('end_turn')
    expect(c.texto).toMatch(/24 horas/)
  })
  it('si la puerta no lo acepta, lo dice con su motivo', () => {
    const a = actualizacionDeEncargo({ error: 'La puerta está llena: 5 encargos en la última hora.' })
    expect(a.fin).toBe('refusal')
    expect(a.texto).toContain('La puerta está llena')
  })
})
