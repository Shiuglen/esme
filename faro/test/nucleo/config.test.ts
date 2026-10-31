import { describe, expect, it } from 'vitest'
import { leerConfig } from '../../src/config.ts'

const base = { FARO_DATOS: '/tmp/faro-config-prueba' }

describe('el dominio de las passkeys (rpId)', () => {
  it('sin FARO_RP_ID es el nombre de FARO_URL', () => {
    expect(leerConfig({ ...base, FARO_URL: 'https://faro.esme.app' }).rpId).toBe('faro.esme.app')
  })

  it('FARO_RP_ID ata las passkeys al dominio raíz, para poder mover el Faro de subdominio sin rehacerlas', () => {
    const c = leerConfig({ ...base, FARO_URL: 'https://faro.esme.app', FARO_RP_ID: 'Esme.App.' })
    expect(c.rpId).toBe('esme.app')
    expect(c.origen).toBe('https://faro.esme.app')
  })

  it('FARO_RP_ID igual al nombre de FARO_URL también vale', () => {
    expect(leerConfig({ ...base, FARO_URL: 'https://esme.app', FARO_RP_ID: 'esme.app' }).rpId).toBe('esme.app')
  })

  it('no acepta un dominio que no contiene al de FARO_URL', () => {
    expect(() => leerConfig({ ...base, FARO_URL: 'https://faro.esme.app', FARO_RP_ID: 'otra.app' })).toThrow(/FARO_RP_ID/)
    expect(() => leerConfig({ ...base, FARO_URL: 'https://faro.esme.app', FARO_RP_ID: 'me.app' })).toThrow(/FARO_RP_ID/)
  })

  it('no acepta un nombre de una sola pieza ni un sufijo público conocido', () => {
    expect(() => leerConfig({ ...base, FARO_URL: 'https://faro.esme.app', FARO_RP_ID: 'app' })).toThrow(/FARO_RP_ID/)
    expect(() => leerConfig({ ...base, FARO_URL: 'https://faro.mi-red.ts.net', FARO_RP_ID: 'ts.net' })).toThrow(/FARO_RP_ID/)
    expect(() => leerConfig({ ...base, FARO_URL: 'https://esme-faro.duckdns.org', FARO_RP_ID: 'duckdns.org' })).toThrow(/FARO_RP_ID/)
  })
})
