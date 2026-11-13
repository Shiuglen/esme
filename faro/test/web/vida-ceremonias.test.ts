// Lo que vive cada ceremonia es lo que dura su cookie y lo que se le dice a la persona. El código para cambiar el
// correo «vale 10 minutos»: vale 10, también si entretanto hay que volver a confirmar quién eres. Volver de Google,
// Apple o GitHub tiene los mismos 10 minutos que su cookie. Una passkey sigue con sus 5.
import { describe, expect, it } from 'vitest'
import { montar, Passkey, URL_FARO, type Faro, type Navegador } from '../ayuda.ts'

const GITHUB = { FARO_GITHUB_ID: 'gh-id', FARO_GITHUB_SECRETO: 'gh-secreto' }
const MINUTO = 60_000
const correoActual = (f: Faro) => (f.ctx.db.prepare('select correo from usuarios').get() as { correo: string }).correo
const texto = async (r: Response) => (await r.text()).replace(/\s+/g, ' ')
const maxAge = (r: Response, cookie: string) => Number(r.headers.getSetCookie().find((l) => l.startsWith(`${cookie}=`))?.match(/Max-Age=(\d+)/i)?.[1])
const expira = (f: Faro, tipo: string) => (f.ctx.db.prepare('select expira_en from ceremonias where tipo = ? order by expira_en desc').get(tipo) as { expira_en: number }).expira_en

/** Pide cambiar el correo y devuelve la respuesta (con su cookie). */
async function pedirCambio(n: Navegador, nuevo: string) {
  const r = await n.formulario('/cuenta/correo', { nuevo })
  expect(r.status).toBe(303)
  return r
}

/** Vuelve a confirmar quién eres con el código del correo y devuelve adónde le manda el Faro. */
async function reautenticarse(f: Faro, n: Navegador, correo: string, siguiente?: string) {
  expect((await n.formulario('/reautenticar/correo', siguiente ? { siguiente } : {})).status).toBe(303)
  const r = await n.formulario('/reautenticar/codigo', { codigo: f.codigoPara(correo) })
  expect(r.status).toBe(303)
  return r.headers.get('location')
}

describe('el código para cambiar el correo vale lo que dice', () => {
  it('la página, el correo y la cookie dicen 10 minutos, y a los 9:59 el código cambia el correo', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const t0 = f.ahora
    const r = await pedirCambio(n, 'ana@nuevo.com')
    expect(maxAge(r, 'faro_cambio_correo')).toBe(600)
    expect(expira(f, 'cambio-correo') - t0).toBe(600_000)
    expect(await texto(await n.get('/cuenta/correo?paso=codigo'))).toContain('Vale 10 minutos y un solo intento.')
    expect(f.cartero.buzon.at(-1)!.texto).toContain('Vale 10 minutos.')
    f.avanzar(9 * MINUTO + 59_000)
    const ok = await n.formulario('/cuenta/correo/confirmar', { codigo: f.codigoPara('ana@nuevo.com') })
    expect(ok.status).toBe(303)
    expect(correoActual(f)).toBe('ana@nuevo.com')
  })

  it('a los 10:01 ya no vale, aunque se acabe de confirmar quién eres', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    await pedirCambio(n, 'ana@nuevo.com')
    const codigo = f.codigoPara('ana@nuevo.com')
    f.avanzar(10 * MINUTO + 1_000)
    await reautenticarse(f, n, 'ana@ejemplo.com')
    const r = await n.formulario('/cuenta/correo/confirmar', { codigo })
    expect(r.status).toBe(400)
    expect(await texto(r)).toContain('Ese código no es o caducó')
    expect(correoActual(f)).toBe('ana@ejemplo.com')
  })

  it('si el modo seguro se acaba antes que el código, al volver de confirmar quién eres el código sigue sirviendo', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    f.avanzar(8 * MINUTO) // aún en modo seguro: pide el código
    await pedirCambio(n, 'ana@nuevo.com')
    const codigo = f.codigoPara('ana@nuevo.com')
    f.avanzar(6 * MINUTO) // el modo seguro se acabó a los 10; el código vale hasta los 18
    // El navegador manda el Referer de la página del código (la política es same-origin).
    const confirmar = await n.pedir('/cuenta/correo/confirmar', {
      method: 'POST', body: new URLSearchParams({ codigo }),
      headers: { 'content-type': 'application/x-www-form-urlencoded', referer: `${URL_FARO}/cuenta/correo?paso=codigo` },
    })
    expect(confirmar.status).toBe(303)
    const siguiente = new URL(confirmar.headers.get('location')!, URL_FARO).searchParams.get('siguiente')!
    // Vuelve a la página del código, no a la de pedir otro.
    const vuelta = await reautenticarse(f, n, 'ana@ejemplo.com', siguiente)
    expect(await texto(await n.get(vuelta!))).toContain('Escribe el código')
    expect((await n.formulario('/cuenta/correo/confirmar', { codigo })).status).toBe(303)
    expect(correoActual(f)).toBe('ana@nuevo.com')
  })
})

describe('volver de GitHub', () => {
  /** Empieza a entrar con GitHub, espera y vuelve con el state bueno. La vuelta llega a cambiar el código con GitHub
   *  (un fetch falso que falla) solo si la ceremonia seguía viva. */
  async function volverTras(f: Faro, ms: number) {
    f.ctx.fetch = (async () => { throw new Error('github-alcanzado') }) as typeof fetch
    const n = f.navegador()
    const inicio = await n.get('/entrar/github')
    const state = new URL(inicio.headers.get('location')!).searchParams.get('state')!
    f.avanzar(ms)
    const r = await n.get(`/entrar/github/vuelta?code=x&state=${state}`)
    return { cookie: maxAge(inicio, 'faro_ceremonia'), viva: !(await texto(r)).includes('La entrada caducó') }
  }

  it('la ceremonia vive lo que su cookie: a los 9:59 sigue, a los 10:01 no', async () => {
    const f = montar({ env: GITHUB })
    const antes = await volverTras(f, 9 * MINUTO + 59_000)
    expect(antes).toEqual({ cookie: 600, viva: true })
    expect(await volverTras(f, 10 * MINUTO + 1_000)).toEqual({ cookie: 600, viva: false })
  })

  it('enlazar GitHub desde la cuenta, igual', async () => {
    const f = montar({ env: GITHUB })
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const t0 = f.ahora
    const r = await n.formulario('/cuenta/enlazar/github', {})
    expect(maxAge(r, 'faro_ceremonia')).toBe(600)
    expect(expira(f, 'oauth-github') - t0).toBe(600_000)
  })
})

describe('una passkey', () => {
  it('sigue caducando a los 5 minutos', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const anadirTras = async (ms: number) => {
      const o = await (await n.json('/cuenta/passkeys/opciones')).json() as { opciones: { challenge: string; user: { id: string } }; ceremonia: string }
      expect(expira(f, 'passkey-registro') - f.ahora).toBe(5 * MINUTO)
      f.avanzar(ms)
      return (await n.json('/cuenta/passkeys', { ceremonia: o.ceremonia, respuesta: new Passkey().registrar(o.opciones) })).status
    }
    expect(await anadirTras(4 * MINUTO + 59_000)).toBe(200)
    await reautenticarse(f, n, 'ana@ejemplo.com')
    expect(await anadirTras(5 * MINUTO + 1_000)).toBe(400)
  })
})
