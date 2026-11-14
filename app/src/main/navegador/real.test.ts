// El navegador de verdad, en el Electron de la app bajo xvfb: empaqueta electron-prueba.ts con esbuild, lo lanza y
// mira lo que vio. Si no hay Electron o xvfb-run (Windows, macOS, una máquina sin pantalla virtual), se salta.
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

const APP = fileURLToPath(new URL('../../../', import.meta.url))
const ELECTRON = join(APP, 'node_modules/electron/dist/electron')
const hayXvfb = (() => { try { execFileSync('which', ['xvfb-run'], { stdio: 'ignore' }); return true } catch { return false } })()
const puede = process.platform === 'linux' && hayXvfb && existsSync(ELECTRON)
const tmp = mkdtempSync(join(tmpdir(), 'esme-nav-real-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

describe('el navegador de verdad, en Electron', () => {
  it.skipIf(!puede)('navega una tienda de mentira: foto, acciones comprobadas, permisos, pestañas, descargas y aislamiento', async () => {
    const { build } = await import('esbuild')
    await build({ entryPoints: [join(APP, 'src/main/navegador/electron-prueba.ts')], bundle: true, platform: 'node', external: ['electron'], format: 'cjs', outfile: join(tmp, 'main.cjs'), logLevel: 'silent' })
    const env = { ...process.env, ESME_REAL_SALIDA: join(tmp, 'salida.json'), ESME_REAL_PAGINA: join(APP, 'src/main/navegador/muestras/pagina.html'), ESME_REAL_CARPETA: join(tmp, 'descargas'), NODE_OPTIONS: '' }
    await new Promise<void>((ok) => execFile('xvfb-run', ['-a', ELECTRON, '--no-sandbox', join(tmp, 'main.cjs')], { env, timeout: 90_000 }, () => ok()))
    const r = JSON.parse(readFileSync(join(tmp, 'salida.json'), 'utf8'))
    expect(r.error).toBeUndefined()
    // la foto, y las mismas referencias en la segunda
    expect(r.foto1).toContain('e3 campo «Correo» (email, obligatorio)')
    expect(r.foto1).toContain('e7 campo «Número de tarjeta» (pago)')
    expect(r.foto1).not.toContain('escondido')
    expect(r.refs2).toEqual(r.refs1)
    // tres acciones en una llamada, cada una leída de vuelta
    expect(r.lote.map((x: unknown[]) => [x[1], x[2]])).toEqual([[true, true], [true, true], [true, true]])
    expect(r.fotoTrasLote).toContain('= "ana@ejemplo.org"')
    expect(r.fotoTrasLote).toContain('e5 casilla «Recordarme» (marcado')
    expect(r.fotoTrasLote).toContain('e8 lista «País» = "Portugal"')
    // el botón que se rehace conserva su referencia; el div con onclick se pulsa
    expect(r.carrito).toEqual({ antes: 'e12', despues: 'e12', ok: true, comprobada: true })
    expect(r.verOfertas).toEqual({ ok: true, comprobada: true, aviso: true })
    // un formulario con contraseña no se envía sin tu sí
    expect(r.entrar.teNecesita).toBe('formulario-sensible')
    expect(r.entrar.url).not.toContain('/entrar')
    // buscar con Intro, comprobar el objetivo y volver atrás
    expect(r.buscar.url).toContain('/buscar?q=zapatos')
    expect(r.objetivo.pasa).toBe(true)
    expect(r.atras).toMatchObject({ ok: true, comprobada: true })
    // la ventana que abre la página es una pestaña nuestra; la descarga, solo armada y con permiso
    expect(r.popup).toMatchObject({ nota: 'se abrió una pestaña nueva: p2', titulo: 'Ofertas', pestanas: 2 })
    expect(r.descarga).toMatchObject({ ok: true, comprobada: true })
    expect(r.ficheroDescargado).toBe('factura de prueba\n')
    expect(r.pide).toEqual(['formulario-sensible', 'descarga'])
    // cada sesión en su partición: la galleta de una no la ve la otra
    expect(r.galletas).toEqual({ a: true, b: true })
    // huellas de verdad: cambian si la página cambia; el recibo cuadra y la cadena está entera
    expect(r.captura.bytes).toBeGreaterThan(1000)
    const escribir = r.huellas.find((h: string[]) => h[0] === 'escribir')
    expect(escribir[1]).toMatch(/^[0-9a-f]{64}$/)
    expect(escribir[2]).not.toBe(escribir[1])
    expect(r.recibo).toMatchObject({ estado: 'verificado', objetivos: { pasaron: 1, total: 1 }, cadena: { ok: true } })
    expect(r.recibo.llamadas.navegador).toBeGreaterThan(0)
  }, 120_000)
})
