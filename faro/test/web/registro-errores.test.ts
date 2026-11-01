// El registro de errores del propio Faro (stdout: el journal o `docker logs`) dice dónde falló algo, pero no guarda
// los tokens que viajan en la ruta: el de una invitación (/invitacion/<token>) dejaría entrar a quien lea el registro.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { invitar } from '../../src/cuentas/invitaciones.ts'
import { crearCreador } from '../../src/cuentas/usuarios.ts'
import { montar } from '../ayuda.ts'

afterEach(() => { vi.restoreAllMocks() })

describe('el registro de errores del Faro', () => {
  it('si algo falla al abrir una invitación, la ruta sale sin el token', async () => {
    const f = montar()
    const operador = crearCreador(f.ctx, 'usuario@ejemplo.com', 'Operador')
    expect(await invitar(f.ctx, { correo: 'bea@ejemplo.com', papel: 'equipo' }, operador, null)).toMatchObject({ ok: true })
    const token = f.cartero.buzon.at(-1)!.texto.match(/\/invitacion\/([\w-]+)/)![1]
    const escrito: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { escrito.push(a.map(String).join(' ')) })
    // La base se cae a mitad: la ruta de la invitación lanza un error y el Faro lo apunta.
    f.ctx.db.close()
    for (const metodo of ['GET', 'POST']) {
      const r = await f.navegador().pedir(`/invitacion/${token}`, { method: metodo })
      expect(r.status, metodo).toBe(500)
    }
    expect(escrito).toHaveLength(2)
    for (const linea of escrito) {
      expect(linea).toContain('/invitacion/oculto')
      expect(linea).not.toContain(token)
    }
  })
})
