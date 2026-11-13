import { describe, expect, it } from 'vitest'
import { firmadaParaActualizar, MOTIVO_MAC, motivoWebMac, paqueteDe } from './firma-mac'

// Lo que `codesign -dv --verbose=2` escribe (en stderr) en cada caso. Son las líneas que mira la comprobación.
const DEVELOPER_ID = [
  'Executable=/Applications/Esme.app/Contents/MacOS/Esme',
  'Identifier=app.esme.escritorio',
  'Format=app bundle with Mach-O thin (arm64)',
  'Signature size=9037',
  'Authority=Developer ID Application: Esme (AB12CD34EF)',
  'Authority=Developer ID Certification Authority',
  'Authority=Apple Root CA',
  'TeamIdentifier=AB12CD34EF',
].join('\n')
const AD_HOC = ['Executable=/Applications/Esme.app/Contents/MacOS/Esme', 'Identifier=Esme', 'Signature=adhoc', 'TeamIdentifier=not set'].join('\n')
const SIN_FIRMA = '/Applications/Esme.app: code object is not signed at all'
const DE_DESARROLLO = ['Identifier=app.esme.escritorio', 'Authority=Apple Development: alguien@esme.app (XYZ)', 'Authority=Apple Root CA'].join('\n')

describe('¿puede macOS instalar sola una versión nueva?', () => {
  it('solo con la firma de un Developer ID: Squirrel.Mac compara la de la nueva con la de la que corre', () => {
    expect(firmadaParaActualizar(DEVELOPER_ID)).toBe(true)
    expect(firmadaParaActualizar(AD_HOC)).toBe(false)
    expect(firmadaParaActualizar(SIN_FIRMA)).toBe(false)
    expect(firmadaParaActualizar(DE_DESARROLLO)).toBe(false)
    expect(firmadaParaActualizar('')).toBe(false)
  })

  it('una firma ad hoc no cuenta aunque alguien escriba «Developer ID» en otro sitio', () => {
    expect(firmadaParaActualizar(`${AD_HOC}\nIdentifier=Developer ID Application: trampa`)).toBe(false)
    expect(firmadaParaActualizar(`${DEVELOPER_ID}\nSignature=adhoc`)).toBe(false)
  })

  it('el paquete .app sale del ejecutable que corre', () => {
    expect(paqueteDe('/Applications/Esme.app/Contents/MacOS/Esme')).toBe('/Applications/Esme.app')
    expect(paqueteDe('/Users/ana/Applications/Esme Dev.app/Contents/MacOS/Esme Dev')).toBe('/Users/ana/Applications/Esme Dev.app')
    expect(paqueteDe('/usr/local/bin/electron')).toBeNull()
  })

  it('dice por qué se va a la web, y nada si la app va firmada', async () => {
    const vistos: string[] = []
    const correr = (salida: string) => async (paquete: string) => { vistos.push(paquete); return salida }
    expect(await motivoWebMac('/Applications/Esme.app/Contents/MacOS/Esme', correr(DEVELOPER_ID))).toBeNull()
    expect(await motivoWebMac('/Applications/Esme.app/Contents/MacOS/Esme', correr(AD_HOC))).toBe(MOTIVO_MAC)
    expect(vistos).toEqual(['/Applications/Esme.app', '/Applications/Esme.app'])
  })

  it('si no se puede comprobar, se va a la web: mejor un enlace que un error de Squirrel que nadie entiende', async () => {
    expect(await motivoWebMac('/Applications/Esme.app/Contents/MacOS/Esme', async () => { throw new Error('codesign no está') })).toBe(MOTIVO_MAC)
    expect(await motivoWebMac('/usr/local/bin/electron', async () => DEVELOPER_ID)).toBe(MOTIVO_MAC)
  })
})
