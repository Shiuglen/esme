import { describe, expect, it } from 'vitest'
import { buscarPrograma, disponible, entornoAislado, ficheroXauth } from './pantalla'

describe('¿hay escritorio aislado aquí? (sin fingir)', () => {
  it('macOS y Windows dicen por qué no', () => {
    expect(disponible({ plataforma: 'darwin', buscar: () => '/x' })).toMatchObject({ ok: false, porque: expect.stringContaining('macOS') })
    expect(disponible({ plataforma: 'win32', buscar: () => '/x' })).toMatchObject({ ok: false, porque: expect.stringContaining('Windows') })
  })
  it('Linux sin Xvfb dice cómo instalarlo; con él, sí, y el árbol solo si hay agent-desktop, D-Bus y AT-SPI', () => {
    expect(disponible({ plataforma: 'linux', buscar: () => null })).toMatchObject({ ok: false, porque: expect.stringContaining('apt install xvfb') })
    expect(disponible({ plataforma: 'linux', buscar: (n) => (n === 'Xvfb' ? '/usr/bin/Xvfb' : null), existe: () => true })).toEqual({ ok: true, como: 'xvfb', arbol: false })
    expect(disponible({ plataforma: 'linux', buscar: (n) => `/usr/bin/${n}`, existe: () => false })).toEqual({ ok: true, como: 'xvfb', arbol: false })
    expect(disponible({ plataforma: 'linux', buscar: (n) => `/usr/bin/${n}`, existe: () => true })).toEqual({ ok: true, como: 'xvfb', arbol: true })
  })
  it('busca en el PATH', () => {
    expect(buscarPrograma('xv', { PATH: '/a:/b' }, (r) => r === '/b/xv')).toBe('/b/xv')
    expect(buscarPrograma('xv', { PATH: '/a' }, () => false)).toBeNull()
    expect(buscarPrograma('/opt/xv', { PATH: '' }, (r) => r === '/opt/xv')).toBe('/opt/xv')
  })
})

describe('el entorno de un programa del escritorio aislado', () => {
  const tuyo = {
    PATH: '/usr/bin', LANG: 'es_ES.UTF-8', HOME: '/home/ana',
    ANTHROPIC_API_KEY: 'sk-ant-falsa', GITHUB_TOKEN: 'falso', AWS_SECRET_ACCESS_KEY: 'falso',
    DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0', XAUTHORITY: '/home/ana/.Xauthority', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus',
    SSH_AUTH_SOCK: '/run/user/1000/ssh', XDG_RUNTIME_DIR: '/run/user/1000', XDG_CONFIG_HOME: '/home/ana/.config', XDG_SESSION_TYPE: 'wayland',
    GNOME_KEYRING_CONTROL: '/run/user/1000/keyring', CLAUDECODE: '1',
  }
  const env = entornoAislado(tuyo, { display: ':7', xauth: '/tmp/e/xauth', home: '/tmp/e/home', runtime: '/tmp/e/run' })
  it('sin tus credenciales', () => {
    for (const k of ['ANTHROPIC_API_KEY', 'GITHUB_TOKEN', 'AWS_SECRET_ACCESS_KEY']) expect(env[k], k).toBeUndefined()
  })
  it('sin nada que apunte a tu sesión: ni tu Wayland, ni tu bus, ni tu agente de SSH, ni tu llavero', () => {
    for (const k of ['WAYLAND_DISPLAY', 'DBUS_SESSION_BUS_ADDRESS', 'SSH_AUTH_SOCK', 'XDG_SESSION_TYPE', 'GNOME_KEYRING_CONTROL', 'CLAUDECODE']) expect(env[k], k).toBeUndefined()
  })
  it('con su pantalla, su autorización, su carpeta de usuario y X11 para los kits gráficos', () => {
    expect(env).toMatchObject({ DISPLAY: ':7', XAUTHORITY: '/tmp/e/xauth', HOME: '/tmp/e/home', XDG_RUNTIME_DIR: '/tmp/e/run', XDG_CONFIG_HOME: '/tmp/e/home/.config', GDK_BACKEND: 'x11', QT_QPA_PLATFORM: 'xcb' })
    expect(env.PATH).toBe('/usr/bin')
    expect(env.LANG).toBe('es_ES.UTF-8')
  })
  it('su bus propio, si lo hay', () => {
    expect(entornoAislado(tuyo, { display: ':7', xauth: 'x', home: 'h', runtime: 'r', bus: 'unix:path=r/bus' }).DBUS_SESSION_BUS_ADDRESS).toBe('unix:path=r/bus')
  })
})

describe('la galleta de X', () => {
  it('una entrada de libXau: familia cualquiera, número vacío (vale para la pantalla que elija Xvfb)', () => {
    const g = new Uint8Array(16).fill(7)
    const b = ficheroXauth(g)
    expect(b.readUInt16BE(0)).toBe(0xffff)
    expect(b.readUInt16BE(2)).toBe(0)   // dirección vacía
    expect(b.readUInt16BE(4)).toBe(0)   // número vacío
    expect(b.readUInt16BE(6)).toBe(18)
    expect(b.toString('latin1', 8, 26)).toBe('MIT-MAGIC-COOKIE-1')
    expect(b.readUInt16BE(26)).toBe(16)
    expect([...b.subarray(28)]).toEqual([...g])
  })
})
