// Un correo es lo que se ve en el panel, en los correos y en la terminal del creador. Uno con caracteres de control o
// invisibles (una secuencia que oculta el texto, un cambio de dirección que da la vuelta a lo que se lee, un espacio de
// anchura cero) no es un correo de nadie: es una trampa para quien lo lea.
import { describe, expect, it } from 'vitest'
import { crearSesionWeb } from '../../src/cuentas/sesiones.ts'
import { normalizarCorreo, obtenerOCrear, porCorreo } from '../../src/cuentas/usuarios.ts'
import { montar } from '../ayuda.ts'

describe('un correo con caracteres de control o invisibles no es un correo', () => {
  it.each([
    ['un control C1 (NEL)', 'a\u0085b@malo.example'],
    ['un CSI que oculta el texto', 'cuate\u009b8m@malo.example'],
    ['un OSC', 'a\u009d0titulo@malo.example'],
    ['un cambio de dirección (RLO)', 'a\u202eb@malo.example'],
    ['un aislamiento de dirección (LRI)', 'a\u2066b@malo.example'],
    ['un espacio de anchura cero', 'a\u200bb@malo.example'],
    ['un guion invisible', 'a\u00adb@malo.example'],
    ['una marca de orden de bytes en medio', 'a\ufeffb@malo.example'],
  ])('%s', (_, correo) => expect(normalizarCorreo(correo)).toBeNull())

  it('los de siempre siguen valiendo, también con letras de otros idiomas', () => {
    expect(normalizarCorreo(' Ana@Ejemplo.com ')).toBe('ana@ejemplo.com')
    expect(normalizarCorreo('José@Correo.es')).toBe('josé@correo.es')
    expect(normalizarCorreo("o'brien+esme@ejemplo.com")).toBe("o'brien+esme@ejemplo.com")
  })

  it('no se puede pedir un código para entrar con uno así', async () => {
    const f = montar()
    const r = await f.navegador().formulario('/entrar/correo', { correo: 'cuate\u009b8m@malo.example' })
    expect(r.status).toBe(400)
    expect(f.cartero.buzon).toHaveLength(0)
    expect(porCorreo(f.ctx, 'cuate\u009b8m@malo.example')).toBeUndefined()
  })

  it('una cuenta de antes con un correo así se sigue pudiendo borrar escribiendo su correo', async () => {
    const f = montar()
    const vieja = 'vieja‮@antes.example' // de antes del arreglo, cuando el correo pasaba
    const u = obtenerOCrear(f.ctx, vieja, { via: 'prueba' }).usuario
    const n = f.navegador()
    n.cookies.set('faro_sesion', crearSesionWeb(f.ctx, u, { metodo: 'passkey', ip: '198.51.100.7' }).cookie)
    expect((await n.get('/cuenta')).status).toBe(200)
    expect((await n.formulario('/cuenta/borrar', { confirmar: 'otra@antes.example' })).headers.get('location')).toMatch(/no-confirmado/)
    expect(porCorreo(f.ctx, vieja)).toBeTruthy()
    const r = await n.formulario('/cuenta/borrar', { confirmar: ` ${vieja.toUpperCase()} ` })
    expect(r.headers.get('location')).toBe('/entrar?aviso=borrada')
    expect(porCorreo(f.ctx, vieja)).toBeUndefined()
  })
})
