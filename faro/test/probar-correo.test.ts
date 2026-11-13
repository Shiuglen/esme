// faro probar-correo: manda una carta de verdad por el SMTP de la configuración y dice si salió. Contra un servidor SMTP
// diminuto en 127.0.0.1 (lo justo del protocolo para que nodemailer entregue o le digan que no): lo que llega es la carta
// de prueba, al destino y desde el remitente de la configuración; si el servidor rechaza la contraseña, el error lo dice
// sin enseñarla; y con el correo a la consola no finge que probó nada.
import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inspect } from 'node:util'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { carteroSmtp, sinSecretos } from '../src/cuentas/cartero.ts'

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
const CONTRASENA = 'abcd efgh ijkl mnop'
let datos: string
let servidor: Server
let puerto: number
const recibidas: { de: string; para: string; datos: string; usuario: string; contrasena: string }[] = []

/** Un servidor SMTP sin TLS que entiende AUTH PLAIN: acepta la contraseña CONTRASENA y rechaza cualquier otra. */
function smtp(): Promise<void> {
  servidor = createServer((s: Socket) => {
    let buf = ''
    let enDatos = false
    const c = { de: '', para: '', datos: '', usuario: '', contrasena: '' }
    const di = (l: string) => s.write(`${l}\r\n`)
    di('220 prueba ESMTP')
    s.on('data', (b) => {
      buf += b.toString('utf8')
      let i: number
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const l = buf.slice(0, i)
        buf = buf.slice(i + 2)
        if (enDatos) {
          if (l === '.') { enDatos = false; recibidas.push({ ...c }); di('250 recibido') } else c.datos += `${l}\n`
          continue
        }
        const v = l.toUpperCase()
        if (v.startsWith('EHLO')) { s.write('250-prueba\r\n250 AUTH PLAIN\r\n') }
        else if (v.startsWith('AUTH PLAIN')) {
          const [, usuario, contrasena] = Buffer.from(l.split(' ')[2] ?? '', 'base64').toString('utf8').split('\0')
          c.usuario = usuario ?? ''; c.contrasena = contrasena ?? ''
          // Un servidor torpe que repite en su rechazo la contraseña que le llegó (las que empiezan por «eco-»): así el
          // error de nodemailer la lleva dentro, y se ve que sinSecretos la quita antes de enseñarlo.
          if (contrasena?.startsWith('eco-')) di(`535 5.7.8 la contraseña ${contrasena} no vale`)
          else di(contrasena === CONTRASENA ? '235 dentro' : '535 5.7.8 Username and Password not accepted')
        } else if (v.startsWith('MAIL FROM')) { c.de = l; di('250 vale') }
        else if (v.startsWith('RCPT TO')) { c.para = l; di('250 vale') }
        else if (v === 'DATA') { enDatos = true; di('354 adelante') }
        else if (v === 'QUIT') { di('221 adiós'); s.end() }
        else di('250 vale')
      }
    })
    s.on('error', () => {})
  })
  return new Promise((ok) => servidor.listen(0, '127.0.0.1', () => { puerto = (servidor.address() as { port: number }).port; ok() }))
}

/** La orden de verdad, en otro proceso y sin bloquear este: el servidor SMTP de mentira vive aquí y tiene que contestar. */
function faro(env: Record<string, string>, ...args: string[]): Promise<{ codigo: number | null; salida: string }> {
  return new Promise((ok) => {
    const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', CLI, ...args], {
      env: { PATH: process.env.PATH, FARO_URL: 'https://faro.ejemplo.com', FARO_DATOS: datos, ...env },
    })
    let salida = ''
    p.stdout.on('data', (b) => { salida += b })
    p.stderr.on('data', (b) => { salida += b })
    const tope = setTimeout(() => p.kill('SIGKILL'), 30_000)
    p.on('close', (codigo) => { clearTimeout(tope); ok({ codigo, salida }) })
  })
}
const conSmtp = (contrasena: string) => ({
  FARO_CORREO: 'smtp',
  FARO_SMTP_URL: `smtp://esme%40ejemplo.com:${encodeURIComponent(contrasena)}@127.0.0.1:${puerto}?ignoreTLS=true`,
  FARO_REMITENTE: 'Esme <esme@ejemplo.com>',
})

beforeAll(async () => {
  datos = mkdtempSync(join(tmpdir(), 'faro-correo-'))
  await smtp()
})
afterAll(() => {
  servidor?.close()
  rmSync(datos, { recursive: true, force: true })
})

describe('faro probar-correo', () => {
  it('manda la carta de prueba al destino, desde el remitente, y lo dice', async () => {
    const r = await faro(conSmtp(CONTRASENA), 'probar-correo', '--correo', 'usuario@ejemplo.com')
    expect(r.salida).toContain('Correo de prueba mandado a usuario@ejemplo.com')
    expect(r.codigo).toBe(0)
    const c = recibidas.at(-1)!
    expect(c.usuario).toBe('esme@ejemplo.com')
    expect(c.para).toContain('usuario@ejemplo.com')
    expect(c.de).toContain('esme@ejemplo.com')
    expect(c.datos).toContain('El correo de tu Faro funciona')
    // Y no ha tocado la carpeta de datos: probar el correo no abre la base.
    expect(readdirSync(datos)).toEqual([])
  })

  it('una contraseña que no vale: falla, dice por qué y no la enseña', async () => {
    const mala = 'zz-otra-clave-zz'
    const r = await faro(conSmtp(mala), 'probar-correo', '--correo', 'usuario@ejemplo.com')
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain('El correo no salió')
    expect(r.salida).toContain('not accepted')
    expect(r.salida).not.toContain(mala)
    expect(r.salida).not.toContain('esme%40ejemplo.com:')
  })

  // Una URL que leerConfig acepta pero nodemailer no (su servidor, descifrado, lleva una «@»): el fallo pasa por la
  // promesa como cualquier otro, y no sale como una excepción sin recoger con la pila y la URL.
  it('si nodemailer rechaza la URL al preparar el envío, lo dice como un fallo más y sin la contraseña', async () => {
    const url = 'smtps://yo%40gmail.com:clave-secreta@h%40x:465'
    const r = await faro({ ...conSmtp(CONTRASENA), FARO_SMTP_URL: url }, 'probar-correo', '--correo', 'usuario@ejemplo.com')
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain('El correo no salió')
    expect(r.salida).toContain('FARO_SMTP_URL')
    expect(r.salida).not.toContain('clave-secreta')
    expect(r.salida).not.toContain('at carteroSmtp')
  })

  it('si el servidor repite la contraseña en su error, no sale ni cifrada ni descifrada', async () => {
    const clave = 'eco-p@ss/con#cosas'
    const r = await faro(conSmtp(clave), 'probar-correo', '--correo', 'usuario@ejemplo.com')
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain('El correo no salió')
    expect(r.salida).toContain('535')
    expect(r.salida).toContain('no vale')
    expect(r.salida).not.toContain(clave)
    expect(r.salida).not.toContain(encodeURIComponent(clave))
  })

  it('con el correo a la consola no finge que probó nada', async () => {
    const r = await faro({ FARO_URL: 'http://localhost:8787', FARO_CORREO: 'consola' }, 'probar-correo', '--correo', 'usuario@ejemplo.com')
    expect(r.codigo).toBe(1)
    expect(r.salida).toContain('consola')
  })

  it('sin --correo, o con uno que no vale, no manda nada', async () => {
    const antes = recibidas.length
    expect((await faro(conSmtp(CONTRASENA), 'probar-correo')).salida).toContain('Falta --correo')
    // El destino lo rechaza el Faro antes de hablar con el servidor de correo (no nodemailer después): un «;» o un
    // salto de línea en un destino no llegan nunca a la conversación SMTP.
    for (const malo of ['no-es-un-correo', 'usuario@ejemplo.com;otro@ejemplo.com', 'usuario@ejemplo.com\r\nBcc: otro@ejemplo.com']) {
      const r = await faro(conSmtp(CONTRASENA), 'probar-correo', '--correo', malo)
      expect(r.codigo, malo).toBe(1)
      expect(r.salida, malo).toContain('Ese correo no es válido')
      expect(r.salida, malo).not.toContain('El correo no salió')
    }
    expect(recibidas.length).toBe(antes)
  })

  // Una contraseña escrita a mano con «#», «/» o «?» sin cifrar parte la URL. Antes, nodemailer lanzaba al crear el
  // transporte, fuera de la promesa, y Node imprimía el error con la URL entera: la contraseña salía por la terminal en
  // la orden que promete no enseñarla.
  it('una FARO_SMTP_URL mal escrita no enseña ni la contraseña ni la URL, y dice cómo escribirla', async () => {
    for (const clave of ['Secreta#123', 'Sec/reta123', 'Sec?reta123', '123#abc', '12/xyz', '12?xyz']) {
      const url = `smtps://yo%40gmail.com:${clave}@smtp.gmail.com:465`
      const r = await faro({ ...conSmtp(CONTRASENA), FARO_SMTP_URL: url }, 'probar-correo', '--correo', 'usuario@ejemplo.com')
      expect(r.codigo, clave).toBe(1)
      expect(r.salida, clave).toContain('La configuración no vale')
      expect(r.salida, clave).toContain('poner-correo.sh')
      expect(r.salida, clave).not.toContain(clave)
      expect(r.salida, clave).not.toContain(url)
      expect(r.salida, clave).not.toContain('yo%40gmail.com')
      expect(r.salida, clave).not.toContain('Invalid URL')
    }
  })
})

describe('sinSecretos', () => {
  const url = 'smtps://yo%40gmail.com:p%40ss-muy-larga@smtp.gmail.com:465'

  it('quita la URL entera, la contraseña cifrada y la contraseña descifrada', () => {
    const texto = `fallo con ${url}; AUTH p%40ss-muy-larga rechazada; la clave p@ss-muy-larga no vale`
    const limpio = sinSecretos(texto, url)
    expect(limpio).not.toContain(url)
    expect(limpio).not.toContain('p%40ss-muy-larga')
    expect(limpio).not.toContain('p@ss-muy-larga')
    expect(limpio).toContain('fallo con')
    expect(limpio).toContain('rechazada')
  })

  it('también quita la contraseña como la escribe el lector de URLs (con lo que cifra él)', () => {
    const conEspacios = 'smtps://yo%40gmail.com:clave con espacios@smtp.gmail.com:465'
    const limpio = sinSecretos(`no se pudo con ${new URL(conEspacios).href}`, conEspacios)
    expect(limpio).not.toContain('clave%20con%20espacios')
    expect(limpio).not.toContain('clave con espacios')
  })

  it('deja el texto como estaba si no lleva nada de la URL', () => {
    expect(sinSecretos('535 5.7.8 Username and Password not accepted', url)).toBe('535 5.7.8 Username and Password not accepted')
  })

  it('con una URL que no se lee, quita lo que hay entre «:» y la última «@» además de la URL entera', () => {
    const rota = 'smtps://yo%40gmail.com:Secreta#123@smtp.gmail.com:465'
    const limpio = sinSecretos(`no sé leer ${rota}; ni Secreta#123 ni Secreta#123 tampoco`, rota)
    expect(limpio).not.toContain(rota)
    expect(limpio).not.toContain('Secreta#123')
  })
})

// app.ts crea el cartero al arrancar el servidor: si nodemailer lanzara ahí con la URL dentro, la contraseña acabaría en
// el registro del servidor. leerConfig ya rechaza esas URL; esto cubre lo que nodemailer rechace y ella no.
describe('carteroSmtp', () => {
  it('si nodemailer no puede leer la URL, el error no la lleva dentro (ni en sus propiedades)', () => {
    // «h%40x» se lee como dirección, pero nodemailer no acepta su servidor (descifrado es «h@x») y lanza con la URL.
    for (const url of ['smtps://yo%40gmail.com:clave-secreta@h%40x:465', 'smtps://yo%40gmail.com:123#abc@smtp.gmail.com:465']) {
      let error: unknown
      try { carteroSmtp(url, 'Esme <esme@ejemplo.com>') } catch (e) { error = e }
      expect(error, url).toBeInstanceOf(Error)
      const visto = inspect(error, { depth: 5 })
      expect(visto, url).toContain('FARO_SMTP_URL')
      for (const trozo of ['clave-secreta', '123#abc', 'yo%40gmail.com', 'Invalid URL']) expect(visto, url).not.toContain(trozo)
    }
  })

  // Con una URL que el lector de URLs no entiende, nodemailer prueba el lector antiguo de Node, y ese avisa por stderr
  // («The URL … is invalid») con la URL entera: un try no lo para, porque el aviso sale antes de lanzar.
  it('una URL que no se lee no llega a nodemailer: ningún aviso de Node la enseña', async () => {
    const avisos: string[] = []
    const oir = (w: Error) => { avisos.push(`${w.name} ${w.message}`) }
    process.on('warning', oir)
    try {
      expect(() => carteroSmtp('smtps://yo%40gmail.com:clave-del-aviso@[::1:465', 'Esme <esme@ejemplo.com>')).toThrow(/FARO_SMTP_URL/)
      await new Promise((ok) => setTimeout(ok, 20))
    } finally { process.off('warning', oir) }
    expect(avisos.join('\n')).not.toContain('clave-del-aviso')
  })
})
