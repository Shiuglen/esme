// Un instalador pesa cientos de megas y la línea de quien publica puede ser lenta: entero en una sola petición, el
// servidor la corta a los 5 minutos (el 14-nov, 285 MB a 0,8 MB/s por el Funnel: 408). A trozos, cada petición es
// corta, y si una se pierde se sigue donde se quedó. Lo que no cambia: solo entra el fichero del manifiesto firmado.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { crearLlave } from '../../src/cuentas/llaves-api.ts'
import { limpiar, CONSERVAR } from '../../src/mantenimiento.ts'
import { firmarManifiesto, idLlave, sha256Hex, type Manifiesto } from '../../src/nucleo/manifiesto.ts'
import { llaveDeVersiones, montar, type Faro } from '../ayuda.ts'

const sha512 = (b: Buffer) => createHash('sha512').update(b).digest('base64')
/** Bytes que no se repiten (un trozo puesto en otro sitio cambia el fichero). */
const instalador = (semilla: string, tamano: number) => {
  const trozos: Buffer[] = []
  for (let i = 0; Buffer.concat(trozos).length < tamano; i++) trozos.push(createHash('sha512').update(`${semilla}:${i}`).digest())
  return Buffer.from(Buffer.concat(trozos).subarray(0, tamano))
}
/** Un pedazo de un instalador, copiado (lo que viaja en la petición). */
const pedazo = (b: Buffer) => Uint8Array.from(b)

/** Un Faro con una versión recibida a la que le falta su instalador (y un segundo fichero pequeño). */
async function conVersion(tamano = 10_000) {
  const llaves = llaveDeVersiones()
  const f = montar({ config: { llavesVersiones: [llaves.publica] } })
  const auth = { authorization: `Bearer ${crearLlave(f.ctx, 'creador', null, null).llave}` }
  const datos = instalador('linux', tamano), otro = instalador('windows', 300)
  const notas = '- Sube a trozos'
  const m: Manifiesto = {
    formato: 'esme-version/1', producto: 'esme', canal: 'beta', version: '0.2.0', serie: 1, emitido: new Date(f.ahora).toISOString(),
    llave: idLlave(llaves.publica), notas_sha256: sha256Hex(notas),
    ficheros: [
      { nombre: 'Esme-0.2.0-x86_64.AppImage', sistema: 'linux-x64', sha512: sha512(datos), tamano: datos.length },
      { nombre: 'Esme Setup 0.2.0.exe', sistema: 'win-x64', sha512: sha512(otro), tamano: otro.length },
    ],
  }
  const { texto, firma } = firmarManifiesto(m, llaves.privada)
  const r = await f.pedir('/v1/versiones', { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ manifiesto: texto, firma, notas }) })
  expect(r.status).toBe(201)
  const { id } = await r.json() as { id: string }
  const ruta = `/v1/versiones/${id}/ficheros/Esme-0.2.0-x86_64.AppImage`
  const trozo = (cuerpo: Buffer, inicio: number, o: { fin?: number; total?: number | string } = {}) =>
    f.pedir(ruta, { method: 'PUT', headers: { ...auth, 'content-range': `bytes ${inicio}-${o.fin ?? inicio + cuerpo.length - 1}/${o.total ?? datos.length}` }, body: pedazo(cuerpo) })
  const estado = async () => await (await f.pedir(ruta, { headers: auth })).json() as { recibido: boolean; llevados: number; tamano: number }
  return { f, auth, id, datos, otro, ruta, trozo, estado }
}

const enCurso = (f: Faro) => readdirSync(join(f.datos, 'subiendo'))
const guardados = (f: Faro) => readdirSync(join(f.datos, 'ficheros'))

describe('subir un instalador a trozos', () => {
  it('cada trozo se suma al anterior, el Faro dice por dónde va y el último lo deja guardado', async () => {
    const { f, id, datos, auth, trozo, estado } = await conVersion()
    expect(await estado()).toEqual({ recibido: false, llevados: 0, tamano: 10_000 })

    const uno = await trozo(datos.subarray(0, 4_000), 0)
    expect(uno.status).toBe(202)
    expect(await uno.json()).toEqual({ llevados: 4_000 })
    expect(await estado()).toEqual({ recibido: false, llevados: 4_000, tamano: 10_000 })
    // Aún no es un fichero del Faro: nadie lo puede bajar a medias.
    expect(guardados(f)).toHaveLength(0)

    expect((await trozo(datos.subarray(4_000, 8_000), 4_000)).status).toBe(202)
    const ultimo = await trozo(datos.subarray(8_000), 8_000)
    expect(ultimo.status).toBe(200)
    expect(await ultimo.json()).toEqual({ faltan: ['Esme Setup 0.2.0.exe'] })
    expect(await estado()).toEqual({ recibido: true, llevados: 10_000, tamano: 10_000 })
    expect(enCurso(f)).toHaveLength(0)
    // Solo el Faro lo lee, como los que llegan enteros.
    expect(statSync(join(f.datos, 'ficheros', guardados(f)[0])).mode & 0o777).toBe(0o600)

    // Y es, byte a byte, el firmado.
    expect(readFileSync(join(f.datos, 'ficheros', guardados(f)[0])).equals(datos)).toBe(true)
    // Con el otro fichero (entero, como siempre) la versión ya puede salir.
    const otro = await f.pedir(`/v1/versiones/${id}/ficheros/${encodeURIComponent('Esme Setup 0.2.0.exe')}`, { method: 'PUT', headers: auth, body: instalador('windows', 300) })
    expect(await otro.json()).toEqual({ faltan: [] })
    expect((await f.pedir(`/v1/versiones/${id}/salida`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: '{"porcentaje":100}' })).status).toBe(200)
  })

  it('un trozo que no empieza donde se quedó no se escribe: el Faro dice por dónde va', async () => {
    const { datos, trozo, estado } = await conVersion()
    expect((await trozo(datos.subarray(0, 4_000), 0)).status).toBe(202)
    // El mismo otra vez (la respuesta se perdió y quien sube lo repite): no se duplica.
    const repetido = await trozo(datos.subarray(0, 4_000), 0)
    expect(repetido.status).toBe(409)
    expect(await repetido.json()).toMatchObject({ error: 'fichero', llevados: 4_000 })
    // Uno que se salta un hueco: tampoco.
    const salto = await trozo(datos.subarray(6_000, 8_000), 6_000)
    expect(salto.status).toBe(409)
    expect((await salto.json() as { llevados: number }).llevados).toBe(4_000)
    expect((await estado()).llevados).toBe(4_000)
    // Y se sigue desde ahí.
    expect((await trozo(datos.subarray(4_000), 4_000)).status).toBe(200)
  })

  it('un trozo que llega cortado no cuenta: se repite entero', async () => {
    const { datos, trozo, estado } = await conVersion()
    expect((await trozo(datos.subarray(0, 4_000), 0)).status).toBe(202)
    // Dice 4000-7999 y llegan 1500 bytes (la conexión se cayó a medias).
    const corto = await trozo(datos.subarray(4_000, 5_500), 4_000, { fin: 7_999 })
    expect(corto.status).toBe(400)
    expect((await estado()).llevados).toBe(4_000)
    // Dice 4000-4999 y llegan 4000: lo que sobra tampoco se queda.
    const largo = await trozo(datos.subarray(4_000, 8_000), 4_000, { fin: 4_999 })
    expect(largo.status).toBe(400)
    // Y se corta en cuanto se pasa, sin escribir primero todo lo que mande (un cuerpo sin fin llenaría el disco).
    expect((await largo.json() as { mensaje: string }).mensaje).toMatch(/el trozo es más grande de lo que dice/)
    expect((await estado()).llevados).toBe(4_000)
    expect((await trozo(datos.subarray(4_000), 4_000)).status).toBe(200)
  })

  it('a trozos tampoco entra un fichero que no es el firmado, y hay que empezarlo de nuevo', async () => {
    const { f, id, auth, datos, trozo, estado } = await conVersion()
    const cambiado = Buffer.from(datos)
    cambiado[5_000] ^= 1
    expect((await trozo(cambiado.subarray(0, 6_000), 0)).status).toBe(202)
    const ultimo = await trozo(cambiado.subarray(6_000), 6_000)
    expect(ultimo.status).toBe(400)
    expect((await ultimo.json() as { mensaje: string }).mensaje).toMatch(/no vale: el sha512 no es el del manifiesto firmado/)
    expect(guardados(f)).toHaveLength(0)
    expect(enCurso(f)).toHaveLength(0)
    expect(await estado()).toEqual({ recibido: false, llevados: 0, tamano: 10_000 })
    expect((await f.pedir(`/v1/versiones/${id}/salida`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: '{"porcentaje":100}' })).status).toBe(409)
  })

  it('el trozo no puede decir otro tamaño que el firmado, pasarse del final ni venir mal escrito', async () => {
    const { f, auth, ruta, datos, trozo, estado } = await conVersion()
    expect((await trozo(datos.subarray(0, 4_000), 0, { total: 20_000 })).status).toBe(400)
    expect((await trozo(datos.subarray(0, 4_000), 0, { total: '*' })).status).toBe(400)
    expect((await trozo(Buffer.concat([datos, datos]), 0, { fin: 19_999 })).status).toBe(400)
    expect((await trozo(datos.subarray(0, 1), 5, { fin: 4 })).status).toBe(400)
    for (const mala of ['bytes 0-3999', 'octetos 0-3999/10000', 'bytes -1-3999/10000', 'bytes 0-3999/10000, 4000-4999/10000', 'bytes 00000000000000000000000-3999/10000'])
      expect((await f.pedir(ruta, { method: 'PUT', headers: { ...auth, 'content-range': mala }, body: pedazo(datos.subarray(0, 4_000)) })).status, mala).toBe(400)
    expect(await estado()).toEqual({ recibido: false, llevados: 0, tamano: 10_000 })
    expect(enCurso(f)).toHaveLength(0)
  })

  it('sin la llave de publicar no se sube ni se pregunta por dónde va', async () => {
    const { f, ruta, datos } = await conVersion()
    expect((await f.pedir(ruta)).status).toBe(401)
    expect((await f.pedir(ruta, { method: 'PUT', headers: { 'content-range': 'bytes 0-3999/10000' }, body: pedazo(datos.subarray(0, 4_000)) })).status).toBe(401)
    expect(enCurso(f)).toHaveLength(0)
  })

  it('de un fichero que no está en el manifiesto no hay nada que decir', async () => {
    const { f, auth, id } = await conVersion()
    expect((await f.pedir(`/v1/versiones/${id}/ficheros/otro.AppImage`, { headers: auth })).status).toBe(404)
    expect((await f.pedir('/v1/versiones/v_no_existe/ficheros/Esme-0.2.0-x86_64.AppImage', { headers: auth })).status).toBe(404)
  })

  it('entero, como siempre, también vale, y se lleva por delante lo que hubiera a medias', async () => {
    const { f, auth, ruta, datos, trozo, estado } = await conVersion()
    expect((await trozo(datos.subarray(0, 4_000), 0)).status).toBe(202)
    const entero = await f.pedir(ruta, { method: 'PUT', headers: auth, body: datos })
    expect(entero.status).toBe(200)
    expect(await estado()).toEqual({ recibido: true, llevados: 10_000, tamano: 10_000 })
    expect(enCurso(f)).toHaveLength(0)
    // Un trozo de más, cuando ya está: no hace nada y lo dice.
    const tarde = await trozo(datos.subarray(0, 4_000), 0)
    expect(tarde.status).toBe(200)
    expect(guardados(f)).toHaveLength(1)
  })

  it('dos trozos del mismo fichero a la vez: uno entra y el otro espera su turno', async () => {
    const { datos, trozo, estado } = await conVersion()
    const [a, b] = await Promise.all([trozo(datos.subarray(0, 4_000), 0), trozo(datos.subarray(0, 4_000), 0)])
    expect([a.status, b.status].sort()).toEqual([202, 409])
    expect((await estado()).llevados).toBe(4_000)
  })

  it('una subida que nadie termina se borra a la semana', async () => {
    const { f, datos, trozo, estado } = await conVersion()
    expect((await trozo(datos.subarray(0, 4_000), 0)).status).toBe(202)
    const [parcial] = enCurso(f)
    const ruta = join(f.datos, 'subiendo', parcial)
    // Tocada hace seis días: aún se puede seguir.
    const hace = (ms: number) => new Date(f.ahora - ms)
    utimesSync(ruta, hace(6 * 86_400_000), hace(6 * 86_400_000))
    expect(limpiar(f.ctx).subidas).toBe(0)
    expect(existsSync(ruta)).toBe(true)
    utimesSync(ruta, hace(CONSERVAR.subidas + 1000), hace(CONSERVAR.subidas + 1000))
    expect(limpiar(f.ctx).subidas).toBe(1)
    expect(existsSync(ruta)).toBe(false)
    expect((await estado()).llevados).toBe(0)
  })
})
