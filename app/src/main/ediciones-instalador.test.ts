// Los instaladores de las dos ediciones, leídos como los lee electron-builder (con su propio cargador, que resuelve el
// `extends`): la Dev cambia solo lo que la separa de la normal; todo lo demás tiene que ir a la par.
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getConfig } from 'app-builder-lib/out/util/config/config'
import { EDICIONES, edicionDe } from './edicion'

const APP = resolve(import.meta.dirname, '../..')
const leer = (fichero: string) => getConfig(APP, join(APP, fichero), null) as Promise<Record<string, any>>   // eslint-disable-line @typescript-eslint/no-explicit-any

describe('el instalador de Esme Dev', () => {
  it('se instala al lado: otro id, otro nombre, otro ejecutable y otra clase de ventana', async () => {
    const [normal, dev] = await Promise.all([leer('electron-builder.yml'), leer('electron-builder.dev.yml')])
    expect(dev.appId).toBe('app.esme.dev')
    expect(dev.appId).not.toBe(normal.appId)
    expect(dev.productName).toBe('Esme Dev')
    expect(dev.extraMetadata).toMatchObject({ name: 'esme-dev', productName: 'Esme Dev', desktopName: 'esme-dev.desktop' })
    expect(dev.linux.executableName).toBe('esme-dev')
    expect(dev.linux.desktop.entry.StartupWMClass).toBe('esme-dev')
    expect(normal.linux.executableName).toBe('esme')
  })
  it('la app instalada se reconoce Dev por el nombre que le pone el instalador', async () => {
    const dev = await leer('electron-builder.dev.yml')
    expect(edicionDe({ nombreApp: dev.extraMetadata.productName, empaquetada: true, env: {} })).toBe('esme-dev')
    expect(edicionDe({ nombreApp: dev.extraMetadata.name, empaquetada: true, env: {} })).toBe('esme-dev')
  })
  it('sus ficheros se llaman Esme-Dev-… y su icono existe', async () => {
    const dev = await leer('electron-builder.dev.yml')
    expect(dev.artifactName).toMatch(/^Esme-Dev-\$\{version\}/)
    expect(dev.appImage.artifactName).toMatch(/^Esme-Dev-\$\{version\}/)
    for (const s of ['linux', 'win', 'mac']) {
      expect(dev[s].icon).toBe(`resources/${EDICIONES['esme-dev'].icono}`)
      expect(existsSync(join(APP, dev[s].icon))).toBe(true)
    }
  })
  it('sale a su propia carpeta: firmar una no se lleva los instaladores de la otra', async () => {
    const [normal, dev] = await Promise.all([leer('electron-builder.yml'), leer('electron-builder.dev.yml')])
    expect(normal.directories.output).toBe('dist')
    expect(dev.directories.output).toBe('dist-dev')
    expect(dev.directories.buildResources).toBe(normal.directories.buildResources)
  })
  it('fuera de su identidad, las dos configuraciones son la misma', async () => {
    const [normal, dev] = await Promise.all([leer('electron-builder.yml'), leer('electron-builder.dev.yml')])
    const sinIdentidad = (c: Record<string, any>) => {   // eslint-disable-line @typescript-eslint/no-explicit-any
      const x = structuredClone(c)
      delete x.extends; delete x.appId; delete x.productName; delete x.extraMetadata; delete x.artifactName; delete x.directories.output
      delete x.linux.icon; delete x.linux.executableName; delete x.linux.synopsis; delete x.linux.desktop
      delete x.win.icon; delete x.mac.icon; delete x.appImage.artifactName
      return x
    }
    expect(sinIdentidad(dev)).toEqual(sinIdentidad(normal))
  })
})
