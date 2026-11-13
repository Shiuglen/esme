import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { motorDe, type AutoUpdaterComo } from './actualizador'
import type { InfoFeed } from './decidir'

const FEED: InfoFeed = { version: '0.3.0', files: [{ url: 'f/0.3.0/Esme-0.3.0-x86_64.AppImage', sha512: 'x', size: 1 }] }

function falso(r: { isUpdateAvailable: boolean; updateInfo: InfoFeed } | null = { isUpdateAvailable: true, updateInfo: FEED }) {
  const pasos: string[] = []
  const oyentes = new Set<(p: { percent: number }) => void>()
  const deError = new Set<(e: Error) => void>()
  let ruta: string | null = null
  const au = {
    autoDownload: true, autoInstallOnAppQuit: true, allowDowngrade: true, disableDifferentialDownload: false, disableWebInstaller: false,
    logger: undefined as unknown, requestHeaders: null as Record<string, string> | null, feed: null as unknown, instalado: null as unknown,
    set updateConfigPath(v: string | null) { pasos.push('config'); ruta = v },
    get updateConfigPath(): string | null { return ruta },
    setFeedURL(o: unknown) { pasos.push('feed'); au.feed = o },
    async checkForUpdates() { pasos.push(`buscar:${au.requestHeaders?.Authorization ?? '-'}`); return r },
    async downloadUpdate() { pasos.push(`descargar:${au.requestHeaders?.Authorization ?? '-'}`); for (const f of oyentes) { f({ percent: 12.5 }); f({ percent: 100 }) } return [] },
    quitAndInstall(silencioso?: boolean, abrir?: boolean) { au.instalado = { silencioso, abrir } },
    on(e: 'download-progress' | 'error', f: never) { (e === 'error' ? deError : oyentes).add(f); return au },
    removeListener(e: 'download-progress' | 'error', f: never) { (e === 'error' ? deError : oyentes).delete(f); return au },
  }
  return { au, pasos, oyentes, deError }
}
const carpeta = () => mkdtempSync(join(tmpdir(), 'esme-actualizador-'))

describe('electron-updater, adaptado', () => {
  it('no hace nada solo: ni descarga, ni instala al salir, ni va hacia atrás, ni descarga a trozos', () => {
    const { au } = falso()
    motorDe(au as unknown as AutoUpdaterComo, { carpeta: carpeta(), cache: 'esme-actualizaciones' })
    expect(au).toMatchObject({ autoDownload: false, autoInstallOnAppQuit: false, allowDowngrade: false, disableDifferentialDownload: true, disableWebInstaller: true })
    expect(au.logger).toBeTruthy()
  })
  it('buscar escribe su app-update.yml, apunta al feed (después, para que no se pierda) y lleva las cabeceras', async () => {
    const { au, pasos } = falso()
    const c = carpeta()
    const m = motorDe(au as unknown as AutoUpdaterComo, { carpeta: c, cache: 'esme-dev-actualizaciones' })
    const info = await m.buscar({ url: 'https://faro.esme.app/v1/feed/esme-dev/dev/', cabeceras: { 'X-Esme-Instalacion': '8c1f', Authorization: 'Bearer a1' } })
    expect(info).toEqual(FEED)
    expect(pasos).toEqual(['config', 'feed', 'buscar:Bearer a1'])
    expect(au.updateConfigPath).toBe(join(c, 'app-update.yml'))
    const yml = readFileSync(join(c, 'app-update.yml'), 'utf8')
    expect(yml).toContain('provider: generic')
    expect(yml).toContain('url: "https://faro.esme.app/v1/feed/esme-dev/dev/"')
    expect(yml).toContain('updaterCacheDirName: "esme-dev-actualizaciones"')
    expect(au.feed).toEqual({ provider: 'generic', url: 'https://faro.esme.app/v1/feed/esme-dev/dev/' })
    expect(au.requestHeaders).toEqual({ 'X-Esme-Instalacion': '8c1f', Authorization: 'Bearer a1' })
  })
  it('si esta instalación no se puede actualizar sola, buscar da null', async () => {
    const { au } = falso(null)
    expect(await motorDe(au as unknown as AutoUpdaterComo, { carpeta: carpeta(), cache: 'x' }).buscar({ url: 'https://f/', cabeceras: {} })).toBeNull()
  })
  it('si el feed dice que no hay nada más nuevo, es un error (el Faro dijo que sí)', async () => {
    const { au } = falso({ isUpdateAvailable: false, updateInfo: { ...FEED, version: '0.2.0' } })
    await expect(motorDe(au as unknown as AutoUpdaterComo, { carpeta: carpeta(), cache: 'x' }).buscar({ url: 'https://f/', cabeceras: {} })).rejects.toThrow(/0\.2\.0/)
  })
  it('descargar lleva las cabeceras de ese momento, cuenta el progreso y suelta al oyente', async () => {
    const { au, pasos, oyentes } = falso()
    const m = motorDe(au as unknown as AutoUpdaterComo, { carpeta: carpeta(), cache: 'x' })
    const visto: number[] = []
    await m.descargar({ cabeceras: { Authorization: 'Bearer a2' }, alProgreso: (p) => visto.push(p) })
    expect(pasos).toEqual(['descargar:Bearer a2'])
    expect(visto).toEqual([12.5, 100])
    expect(oyentes.size).toBe(0)
  })
  it('instalar reinicia la app con la versión nueva', () => {
    const { au } = falso()
    motorDe(au as unknown as AutoUpdaterComo, { carpeta: carpeta(), cache: 'x' }).instalar()
    expect(au.instalado).toEqual({ silencioso: true, abrir: true })
  })
  it('si electron-updater no pudo instalar, lo cuenta por su evento de error y vuelve como si nada: aquí se lanza', () => {
    const { au, deError } = falso()
    au.quitAndInstall = () => { for (const f of [...deError]) f(new Error('EACCES: permission denied, unlink')) }
    const m = motorDe(au as unknown as AutoUpdaterComo, { carpeta: carpeta(), cache: 'x' })
    expect(() => m.instalar()).toThrow(/EACCES/)
    expect(deError.size).toBe(0)
  })
})
