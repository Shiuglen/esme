import { generateKeyPairSync } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { avisosDe, leerConfig } from '../../src/config.ts'

const base = { FARO_DATOS: '/tmp/faro-config-prueba', FARO_CORREO: 'consola' }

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

describe('las passkeys en una dirección provisional (FARO_PASSKEYS)', () => {
  it('en un *.ts.net, DuckDNS o parecido se paran: una passkey atada ahí se rehace al pasar al dominio propio', () => {
    for (const url of ['https://esme-faro.mi-red.ts.net', 'https://esme-faro.duckdns.org', 'https://a-b.trycloudflare.com', 'https://ESME.TS.NET.']) {
      const c = leerConfig({ ...base, FARO_URL: url })
      expect(c.passkeys, url).toBe(false)
      expect(avisosDe(c).join('\n')).toMatch(/Passkeys paradas/)
    }
  })

  it('con el dominio propio (o en localhost) se encienden solas', () => {
    expect(leerConfig({ ...base, FARO_URL: 'https://faro.esme.app' }).passkeys).toBe(true)
    expect(leerConfig({ ...base, FARO_URL: 'https://fakets.net' }).passkeys).toBe(true)
    expect(leerConfig({ ...base, FARO_URL: 'http://localhost:8787' }).passkeys).toBe(true)
    expect(avisosDe(leerConfig({ ...base, FARO_URL: 'https://faro.esme.app' })).join('\n')).not.toMatch(/Passkeys paradas/)
  })

  it('FARO_PASSKEYS manda sobre la dirección, en los dos sentidos', () => {
    expect(leerConfig({ ...base, FARO_URL: 'https://esme-faro.mi-red.ts.net', FARO_PASSKEYS: 'si' }).passkeys).toBe(true)
    expect(leerConfig({ ...base, FARO_URL: 'https://faro.esme.app', FARO_PASSKEYS: 'no' }).passkeys).toBe(false)
    expect(leerConfig({ ...base, FARO_URL: 'https://faro.esme.app', FARO_PASSKEYS: ' ' }).passkeys).toBe(true)
  })
})

describe('el correo (FARO_CORREO)', () => {
  const datos = { FARO_DATOS: '/tmp/faro-config-prueba' }
  const smtp = { FARO_CORREO: 'smtp', FARO_SMTP_URL: 'smtps://u:p@smtp.ejemplo.com:465', FARO_REMITENTE: 'Esme <hola@esme.app>' }

  it('con https y sin FARO_CORREO no arranca: los códigos y enlaces acabarían en el registro del servidor', () => {
    expect(() => leerConfig({ ...datos, FARO_URL: 'https://faro.esme.app' })).toThrow(/FARO_CORREO=smtp/)
    // Vacío (FARO_CORREO= en faro.env) es lo mismo que no ponerlo.
    expect(() => leerConfig({ ...datos, FARO_URL: 'https://faro.esme.app', FARO_CORREO: '' })).toThrow(/FARO_CORREO=smtp/)
    expect(leerConfig({ ...datos, FARO_URL: 'http://localhost:8787', FARO_CORREO: '' }).correo.modo).toBe('consola')
  })

  it('solo vale «consola» o «smtp»: un valor mal escrito no cae a la consola en silencio', () => {
    for (const malo of ['SMTP', 'smtp ', ' consola', 'correo']) {
      expect(() => leerConfig({ ...datos, ...smtp, FARO_URL: 'https://faro.esme.app', FARO_CORREO: malo }), JSON.stringify(malo)).toThrow(/FARO_CORREO/)
      expect(() => leerConfig({ ...datos, FARO_URL: 'http://localhost:8787', FARO_CORREO: malo }), JSON.stringify(malo)).toThrow(/FARO_CORREO/)
    }
  })

  it('con smtp, el correo es de verdad y no hay aviso', () => {
    const c = leerConfig({ ...datos, ...smtp, FARO_URL: 'https://faro.esme.app' })
    expect(c.correo).toEqual({ modo: 'smtp', url: smtp.FARO_SMTP_URL, remitente: smtp.FARO_REMITENTE })
    expect(avisosDe(c).join(' ')).not.toMatch(/consola/)
  })

  it('consola puesta a mano con https arranca (un Faro de prueba), pero avisa claro de lo que pasa', () => {
    const c = leerConfig({ ...datos, FARO_URL: 'https://faro.esme.app', FARO_CORREO: 'consola' })
    expect(c.correo.modo).toBe('consola')
    const aviso = avisosDe(c).find((a) => /consola/.test(a))
    expect(aviso).toMatch(/registro/)
    expect(aviso).toMatch(/FARO_CORREO=smtp/)
  })

  // Una contraseña con «#», «/» o «?» sin cifrar parte la URL. nodemailer lanza entonces un TypeError con la URL
  // entera dentro (contraseña incluida), y Node lo imprime en la terminal o en el registro. Por eso la configuración no
  // vale, y el motivo no repite nada de la URL.
  it('una FARO_SMTP_URL que no se lee no vale, y el motivo no lleva nada de ella', () => {
    const malas = [
      'smtps://yo%40gmail.com:Secreta#123@smtp.gmail.com:465',  // no se lee
      'smtps://yo%40gmail.com:Sec/reta123@smtp.gmail.com:465',
      'smtps://yo%40gmail.com:Sec?reta123@smtp.gmail.com:465',
      'smtps://yo%40gmail.com:123#abc@smtp.gmail.com:465',      // se lee, pero el servidor sería «yo%40gmail.com»
      'smtps://yo%40gmail.com:12/xyz@smtp.gmail.com:465',
      'smtps://yo%40gmail.com:12?xyz@smtp.gmail.com:465',
      'https://yo%40gmail.com:Secreta123@smtp.gmail.com:465',    // otro protocolo
      'smtps://',                                                // sin servidor
      'smtps://yo%40gmail.com:Secreta123@smtp.gmail.com:465#x',  // nada va detrás de un «#»
    ]
    for (const mala of malas) {
      let motivo = ''
      try { leerConfig({ ...datos, ...smtp, FARO_URL: 'https://faro.esme.app', FARO_SMTP_URL: mala }) } catch (e) { motivo = (e as Error).message }
      expect(motivo, mala).toMatch(/FARO_SMTP_URL/)
      expect(motivo, mala).toMatch(/cifrad/)
      expect(motivo, mala).toMatch(/%40/)
      expect(motivo, mala).toMatch(/poner-correo\.sh/)
      for (const trozo of ['Secreta', 'Sec/reta', 'Sec?reta', '123#abc', '12/xyz', '12?xyz', 'yo%40gmail', 'smtp.gmail.com']) {
        expect(motivo, mala).not.toContain(trozo)
      }
    }
  })

  it('las FARO_SMTP_URL bien escritas valen tal cual: TLS de entrada, STARTTLS y un relé sin contraseña', () => {
    for (const buena of [
      'smtps://yo%40gmail.com:p%23ss%2Fw%3Fo%40rd@smtp.gmail.com:465',
      'smtp://yo%40ejemplo.org:abc@smtp.ejemplo.org:587?requireTLS=true',
      'smtp://localhost:25',
    ]) {
      const c = leerConfig({ ...datos, ...smtp, FARO_URL: 'https://faro.esme.app', FARO_SMTP_URL: buena })
      expect(c.correo, buena).toEqual({ modo: 'smtp', url: buena, remitente: smtp.FARO_REMITENTE })
    }
  })

  it('en localhost, sin FARO_CORREO, la consola sigue siendo lo normal para probar', () => {
    const c = leerConfig({ ...datos, FARO_URL: 'http://localhost:8787' })
    expect(c.correo.modo).toBe('consola')
    expect(avisosDe(c).some((a) => /consola/.test(a))).toBe(true)
  })
})

describe('las llaves de versiones (FARO_LLAVES_VERSIONES)', () => {
  const carpetas: string[] = []
  afterEach(() => { for (const d of carpetas.splice(0)) rmSync(d, { recursive: true, force: true }) })
  const datos = () => { const d = mkdtempSync(join(tmpdir(), 'faro-llaves-')); carpetas.push(d); return d }
  const pem = () => generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString()

  it('vacía (FARO_LLAVES_VERSIONES= en faro.env) es lo mismo que no ponerla: las de <datos>, y arranca', () => {
    const d = datos()
    writeFileSync(join(d, 'llaves-versiones.pem'), pem())
    for (const vacia of ['', '   ']) {
      const c = leerConfig({ FARO_URL: 'http://localhost:8787', FARO_DATOS: d, FARO_LLAVES_VERSIONES: vacia })
      expect(c.rutaLlavesVersiones, JSON.stringify(vacia)).toBe(join(d, 'llaves-versiones.pem'))
      expect(c.llavesVersiones, JSON.stringify(vacia)).toHaveLength(1)
    }
  })

  it('si apunta a una carpeta, lo dice claro en vez de un EISDIR', () => {
    const d = datos()
    mkdirSync(join(d, 'llaves'))
    expect(() => leerConfig({ FARO_URL: 'http://localhost:8787', FARO_DATOS: d, FARO_LLAVES_VERSIONES: join(d, 'llaves') }))
      .toThrow(/FARO_LLAVES_VERSIONES.*carpeta/)
  })
})

describe('el freno automático de una tirada (FARO_FRENO_MINIMO y FARO_FRENO_PORCENTAJE)', () => {
  it('por defecto frena con 2 instalaciones y el 25 %', () => {
    expect(leerConfig({ ...base, FARO_URL: 'http://localhost:8787' }).freno).toEqual({ minimo: 2, porcentaje: 25 })
  })

  it('se cambian con números enteros; 0 en el mínimo apaga el freno', () => {
    expect(leerConfig({ ...base, FARO_FRENO_MINIMO: '3', FARO_FRENO_PORCENTAJE: '10' }).freno).toEqual({ minimo: 3, porcentaje: 10 })
    expect(leerConfig({ ...base, FARO_FRENO_MINIMO: '0' }).freno.minimo).toBe(0)
  })

  it('un valor que no es un número entero en su rango no arranca, y dice cuál', () => {
    expect(() => leerConfig({ ...base, FARO_FRENO_MINIMO: 'dos' })).toThrow(/FARO_FRENO_MINIMO/)
    expect(() => leerConfig({ ...base, FARO_FRENO_MINIMO: '-1' })).toThrow(/FARO_FRENO_MINIMO/)
    expect(() => leerConfig({ ...base, FARO_FRENO_PORCENTAJE: '0' })).toThrow(/FARO_FRENO_PORCENTAJE/)
    expect(() => leerConfig({ ...base, FARO_FRENO_PORCENTAJE: '101' })).toThrow(/FARO_FRENO_PORCENTAJE/)
    expect(() => leerConfig({ ...base, FARO_FRENO_PORCENTAJE: '2.5' })).toThrow(/FARO_FRENO_PORCENTAJE/)
  })
})

describe('qué instaladores llevan la firma del sistema (FARO_FIRMADOS)', () => {
  it('sin ponerla, ninguno: la web avisa de SmartScreen y de Gatekeeper', () => {
    expect(leerConfig(base).firmados).toEqual({})
  })

  it('por sistema, y desde qué versión (sin versión, todas)', () => {
    expect(leerConfig({ ...base, FARO_FIRMADOS: 'win-x64@0.3.0, mac-arm64@0.3.0,mac-x64' }).firmados)
      .toEqual({ 'win-x64': '0.3.0', 'mac-arm64': '0.3.0', 'mac-x64': '0.0.0' })
  })

  it('un sistema que no existe o una versión que no se lee no arrancan', () => {
    expect(() => leerConfig({ ...base, FARO_FIRMADOS: 'windows' })).toThrow(/FARO_FIRMADOS/)
    expect(() => leerConfig({ ...base, FARO_FIRMADOS: 'win-x64@pronto' })).toThrow(/FARO_FIRMADOS/)
  })
})
