import { describe, expect, it, vi } from 'vitest'
import { ARG_SEGUNDO_PLANO, citarExec, crearArranque, entradaEscritorio, quiereArrancar, rutaArranqueLinux } from './arranque'

describe('arrancar con el ordenador', () => {
  it('en auto, solo mientras haya algo programado o en marcha', () => {
    expect(quiereArrancar('auto', { programados: 0, trabajando: 0 })).toBe(false)
    expect(quiereArrancar('auto', { programados: 1, trabajando: 0 })).toBe(true)
    expect(quiereArrancar('auto', { programados: 0, trabajando: 2 })).toBe(true)
    expect(quiereArrancar('siempre', { programados: 0, trabajando: 0 })).toBe(true)
    expect(quiereArrancar('nunca', { programados: 5, trabajando: 5 })).toBe(false)
  })
  it('cita la orden como pide Desktop Entry', () => {
    expect(citarExec('/opt/Esme/esme')).toBe('/opt/Esme/esme')
    expect(citarExec('/home/ana/Aplicaciones/Esme 1.0.AppImage')).toBe('"/home/ana/Aplicaciones/Esme 1.0.AppImage"')
    expect(citarExec('/a/b$c"d')).toBe('"/a/b\\\\$c\\\\"d"')
    expect(citarExec('/a\\b')).toBe('"/a\\\\\\\\b"')
    expect(citarExec('/a/100%')).toBe('/a/100%%')
    expect(() => citarExec('/a\nb')).toThrow()
  })
  it('la entrada abre Esme sin ventana', () => {
    const e = entradaEscritorio({ nombre: 'Esme', exec: '/opt/Esme/esme', args: [ARG_SEGUNDO_PLANO], icono: '/opt/Esme/esme.png' })
    expect(e).toContain('[Desktop Entry]\nType=Application')
    expect(e).toContain('\nExec=/opt/Esme/esme --segundo-plano\n')
    expect(e).toContain('\nIcon=/opt/Esme/esme.png\n')
    expect(e).toContain('\nX-GNOME-Autostart-enabled=true\n')
    expect(e).not.toMatch(/taller|motor|agenda/i)
  })
  it('la entrada va en la carpeta de autostart de cada edición', () => {
    expect(rutaArranqueLinux({ home: '/home/ana/', id: 'esme' })).toBe('/home/ana/.config/autostart/esme.desktop')
    expect(rutaArranqueLinux({ home: '/home/ana', xdgConfig: '/cfg', id: 'esme-dev' })).toBe('/cfg/autostart/esme-dev.desktop')
    expect(rutaArranqueLinux({ home: '/home/ana', xdgConfig: 'relativa', id: 'esme' })).toBe('/home/ana/.config/autostart/esme.desktop')
  })
  const fsFalso = () => { const f = new Map<string, string>(); return { f, fs: { existe: (x: string) => f.has(x), escribir: (x: string, t: string) => { f.set(x, t) }, borrar: (x: string) => { f.delete(x) } } } }
  const app = () => ({ getLoginItemSettings: vi.fn(() => ({ openAtLogin: true })), setLoginItemSettings: vi.fn() })
  it('en Linux escribe y quita su entrada; una AppImage se abre por su ruta de verdad', () => {
    const { f, fs } = fsFalso()
    const a = crearArranque({ plataforma: 'linux', empaquetada: true, id: 'esme', nombre: 'Esme', home: '/home/ana', env: { APPIMAGE: '/home/ana/Esme.AppImage' }, execPath: '/tmp/.mount_x/esme', fs, app: app() })
    expect(a.disponible).toBe(true); expect(a.activo()).toBe(false)
    a.poner(true)
    expect(a.activo()).toBe(true)
    expect(f.get('/home/ana/.config/autostart/esme.desktop')).toContain('Exec=/home/ana/Esme.AppImage --segundo-plano')
    a.poner(false)
    expect(a.activo()).toBe(false)
  })
  it('en Windows usa los argumentos; en macOS, sin ellos', () => {
    const w = app()
    crearArranque({ plataforma: 'win32', empaquetada: true, id: 'esme', nombre: 'Esme', home: 'C:\\', env: {}, execPath: 'C:\\Esme.exe', fs: fsFalso().fs, app: w }).poner(true)
    expect(w.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true, args: ['--segundo-plano'] })
    const m = app()
    crearArranque({ plataforma: 'darwin', empaquetada: true, id: 'esme', nombre: 'Esme', home: '/Users/ana', env: {}, execPath: '/Applications/Esme.app', fs: fsFalso().fs, app: m }).poner(false)
    expect(m.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: false })
  })
  it('sin instalar, no se ofrece', () => {
    const { f, fs } = fsFalso()
    const a = crearArranque({ plataforma: 'linux', empaquetada: false, id: 'esme', nombre: 'Esme', home: '/h', env: {}, execPath: '/x/electron', fs, app: app() })
    expect(a).toMatchObject({ disponible: false, motivo: 'Solo en la app instalada.' })
    a.poner(true)
    expect(f.size).toBe(0)
  })
})
