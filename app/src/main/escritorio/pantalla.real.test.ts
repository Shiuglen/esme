// La prueba de verdad: un Xvfb propio en esta máquina (se salta sola si no hay Xvfb). Abre el escritorio aislado,
// lanza programas, captura, mueve, pulsa y teclea por XTEST, y mira que la huella de la captura cambia (o que no
// cambia cuando no tiene que cambiar). La ventana de prueba la pinta un segundo cliente de X hecho con el paquete x11.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { XClient, XDisplay } from 'x11'
import { buscarPrograma, PantallaXvfb } from './pantalla'
import { decodificarPNG } from './png'

const hayXvfb = process.platform === 'linux' && !!buscarPrograma('Xvfb')
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Una ventana mínima en ese escritorio: blanca; negra al pulsarla; cuenta las teclas que le llegan. */
async function ventanaDePrueba(p: PantallaXvfb) {
  const x11 = await import('x11')
  const galleta = readFileSync(join(p.dir, 'xauth')).subarray(-16)
  const d = await new Promise<XDisplay>((ok, mal) => x11.createClient({ display: p.display, auth: { name: 'MIT-MAGIC-COOKIE-1', data: galleta.toString('latin1') } }, (e, r) => (e ? mal(e) : ok(r))))
  const X: XClient = d.client, s = d.screen[0]
  const wid = X.AllocID(), gc = X.AllocID()
  X.CreateWindow(wid, s.root, 100, 100, 200, 100, 0, 0, 0, 0, { backgroundPixel: s.white_pixel, eventMask: x11.eventMask.ButtonPress | x11.eventMask.KeyPress })
  X.CreateGC(gc, wid, { foreground: s.black_pixel })
  const estado = { clics: 0, teclas: 0 }
  X.on('event', (e) => {
    if (e.name === 'ButtonPress') { estado.clics++; X.PolyFillRectangle(wid, gc, [0, 0, 200, 50]) }
    if (e.name === 'KeyPress') { estado.teclas++; X.PolyFillRectangle(wid, gc, [estado.teclas * 6, 60, 4, 30]) }
  })
  X.MapWindow(wid)
  await dormir(200)
  return { estado, cerrar: () => X.terminate() }
}

describe.skipIf(!hayXvfb)('el escritorio aislado de verdad (Xvfb en esta máquina)', () => {
  it('abre su propia pantalla, lanza un programa, pulsa y teclea, y la huella cambia solo cuando algo cambia', async () => {
    const p = await PantallaXvfb.abrir({ env: { ...process.env, PRUEBA_API_KEY: 'falsa-de-prueba', WAYLAND_DISPLAY: 'wayland-tuyo' } })
    const dir = p.dir
    try {
      expect(p.display).toMatch(/^:\d+$/)
      expect(p.display).not.toBe(process.env.DISPLAY)
      expect(p.tamano()).toEqual({ ancho: 1280, alto: 800 })
      const vacia = await p.captura()
      expect(decodificarPNG(vacia.png)).toMatchObject({ ancho: 1280, alto: 800 })
      // la captura para la IA, reducida
      expect(await p.captura({ max: { ancho: 1024, alto: 768 } })).toMatchObject({ ancho: 1024, alto: 640 })

      // un programa de verdad, con su entorno aislado: aquí, un sh que apunta lo que ve
      await p.accion({ op: 'abrir', programa: 'sh', args: ['-c', 'env > "$HOME/entorno.txt"'] })
      await dormir(100)
      const visto = readFileSync(join(dir, 'home', 'entorno.txt'), 'utf8')
      expect(visto).toContain(`DISPLAY=${p.display}\n`)
      expect(visto).toContain(`HOME=${join(dir, 'home')}\n`)
      expect(visto).not.toContain('PRUEBA_API_KEY')
      expect(visto).not.toContain('WAYLAND_DISPLAY')

      // un programa gráfico, si está: su ventana cambia la pantalla
      if (buscarPrograma('xterm')) {
        await p.accion({ op: 'abrir', programa: 'xterm', args: ['-geometry', '40x8+700+400'] })
        const conXterm = await p.captura()
        expect(conXterm.sha256).not.toBe(vacia.sha256)
        // teclear en él (el foco sigue al puntero: no hay gestor de ventanas)
        await p.accion({ op: 'mover', x: 800, y: 450 })
        await p.accion({ op: 'escribir', texto: 'echo hola\n' })
        await dormir(400)
        expect((await p.captura()).sha256).not.toBe(conXterm.sha256)
      }

      // la ventana de prueba: pulsar fuera no cambia nada; pulsar dentro, sí
      const v = await ventanaDePrueba(p)
      // el puntero, primero, a la nada (al salir de xterm, su cursor se vacía: eso sí cambia la pantalla)
      await p.accion({ op: 'mover', x: 20, y: 780 })
      await dormir(150)
      const conVentana = await p.captura()
      await p.accion({ op: 'clic', x: 20, y: 780 })
      await dormir(100)
      expect((await p.captura()).sha256).toBe(conVentana.sha256)   // «no pasó nada»
      await p.accion({ op: 'mover', x: 150, y: 120 })
      await p.accion({ op: 'clic', x: 150, y: 120 })
      await dormir(150)
      expect(v.estado.clics).toBe(1)
      const pulsada = await p.captura()
      expect(pulsada.sha256).not.toBe(conVentana.sha256)
      // teclas: una combinación, y un texto con caracteres que no están en el teclado (se reasigna un keycode libre)
      await p.accion({ op: 'tecla', teclas: 'shift+a' })
      await p.accion({ op: 'escribir', texto: 'ñ€' })
      await dormir(150)
      expect(v.estado.teclas).toBeGreaterThanOrEqual(3)
      expect((await p.captura()).sha256).not.toBe(pulsada.sha256)
      // la zona: a su resolución de verdad
      expect(await p.captura({ zona: [100, 100, 300, 200] })).toMatchObject({ ancho: 200, alto: 100 })
      v.cerrar()
    } finally {
      await p.cerrar()
    }
    expect(existsSync(dir)).toBe(false)
    await expect(p.captura()).rejects.toThrow(/cerrado/)
  }, 30_000)
})
