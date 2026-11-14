#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
// Las versiones de Esme, del lado del creador (docs/superpowers/specs/2026-10-31-esme-dev-y-faro.md §5).
//   node scripts/esme-versiones.mjs llaves [--forzar] [--app ruta/claves.ts]   tu llave de versiones (una vez; la pública va a la app y al Faro)
//   node scripts/esme-versiones.mjs firmar --dir app/dist --producto esme|esme-dev --canal estable|beta|dev [--version X] [--notas notas.md]   (Esme Dev: --dir app/dist-dev)
//   node scripts/esme-versiones.mjs publicar --dir app/dist --faro https://faro… [--porcentaje 10]
//   node scripts/esme-versiones.mjs salida|detener|retirar --faro https://faro… --id v_… [--porcentaje 50]
//   node scripts/esme-versiones.mjs lista --faro https://faro…
// La llave privada vive en ~/.config/esme-versiones/privada.pem (solo tú la lees): nunca va al repo, al vault ni a la CI.
// La llave de PUBLICAR (la que deja subir al Faro) va en la variable FARO_LLAVE_PUBLICAR, nunca como argumento.
// Los instaladores suben a trozos de 8 MiB: si la línea se corta, «publicar» reintenta y sigue donde iba, y si se
// rinde, basta ejecutarlo otra vez.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto'
import { chmodSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
// El mismo código que comprueba el Faro (y la copia de la app, atada por los vectores): no hay dos formas de firmar.
import { CANALES_DE, esDeEsmeDev, firmarManifiesto, idLlave, leerManifiesto, sha256Hex } from '../faro/src/nucleo/manifiesto.ts'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIR = process.env.ESME_VERSIONES_DIR ?? join(homedir(), '.config', 'esme-versiones')
const PRIVADA = join(DIR, 'privada.pem')
const PUBLICA = join(DIR, 'publica.pem')
const SALIDA = 'esme-version.json'

const [orden, ...args] = process.argv.slice(2)
const opcion = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined }
const salir = (m) => { console.error(m); process.exit(1) }

/** Qué sistema es cada instalador, por su nombre (como los llama electron-builder). */
function sistemaDe(nombre) {
  const n = nombre.replace(/\.blockmap$/i, '')
  const arm = /arm64|aarch64/i.test(n)
  if (/\.(AppImage|deb|rpm)$/i.test(n)) return arm ? 'linux-arm64' : 'linux-x64'
  if (/\.exe$/i.test(n)) return 'win-x64'
  if (/\.(dmg|zip)$/i.test(n)) return arm ? 'mac-arm64' : 'mac-x64'
  return null
}

/** De qué edición es un instalador, por su nombre: Esme Dev se llama «Esme-Dev-…» (electron-builder.dev.yml); Esme,
 *  «Esme-…» (AppImage, dmg, zip), «Esme Setup …» (exe) o «esme_…» (deb). Lo que no se parece a ninguna, null. */
const edicionDe = (n) => (esDeEsmeDev(n) ? 'esme-dev' : /^(?:Esme-|Esme Setup |esme_)/.test(n) ? 'esme' : null)
const NOMBRE_EDICION = { esme: 'Esme', 'esme-dev': 'Esme Dev' }

/** Si el instalador es de ESTA versión: «1.4.0» no vale para «1.4.00», «1.4.0.1» ni «1.4.0-beta.1»; sí para «-arm64». */
function esDeLaVersion(nombre, version) {
  const v = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|[^0-9A-Za-z.])${v}(?=$|[_ ]|\\.[A-Za-z]|-(?:arm64|aarch64|x64|x86_64|amd64|ia32|universal|mac)(?![0-9A-Za-z]))`).test(nombre)
}

const sha512 = (ruta) => new Promise((ok, mal) => {
  const h = createHash('sha512')
  createReadStream(ruta).on('data', (d) => h.update(d)).on('error', mal).on('end', () => ok(h.digest('base64')))
})

/** La dirección del Faro: https siempre, salvo tu propia máquina (para probar). */
function baseDelFaro() {
  const texto = (opcion('faro') ?? process.env.FARO_URL ?? '').replace(/\/+$/, '')
  let url
  try { url = new URL(texto) } catch { salir('Falta --faro https://… (o FARO_URL).') }
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !local) salir(`${texto} no es https: la llave de publicar no viaja sin cifrar (solo se admite http en localhost).`)
  if (url.username || url.password || url.search || url.hash) salir('La dirección del Faro va sin usuario, sin ?consulta y sin #ancla.')
  return texto
}

/** Una petición al Faro, diga lo que diga: `status` 0 si ni siquiera se llegó a él (y en `texto`, por qué). */
async function pedir(metodo, ruta, cuerpo, cabeceras = {}) {
  const base = baseDelFaro()
  const llave = process.env.FARO_LLAVE_PUBLICAR
  if (!llave) salir('Falta la variable FARO_LLAVE_PUBLICAR (la crea el creador en el panel › Llaves, o «faro llave-publicar»).')
  try {
    const r = await fetch(`${base}${ruta}`, {
      method: metodo, headers: { authorization: `Bearer ${llave}`, ...cabeceras },
      body: cuerpo, ...(cuerpo instanceof ReadableStream ? { duplex: 'half' } : {}),
    })
    const texto = await r.text()
    let datos = null
    try { datos = JSON.parse(texto) } catch { /* no es JSON */ }
    return { status: r.status, datos, texto }
  } catch (e) {
    return { status: 0, datos: null, texto: e?.cause?.code ?? e?.cause?.message ?? e?.message ?? String(e) }
  }
}
const loQueDice = (r) => (r.status === 0 ? `No llego al Faro (${r.texto})` : `El Faro dice ${r.status}: ${r.datos?.mensaje ?? r.texto.slice(0, 300)}`)

async function faro(metodo, ruta, cuerpo, tipo = 'application/json') {
  const r = await pedir(metodo, ruta, cuerpo, cuerpo !== undefined ? { 'content-type': tipo } : {})
  if (r.status < 200 || r.status > 299) salir(loQueDice(r))
  return r.datos
}

// Un instalador pesa cientos de megas: entero en una petición, una línea lenta no lo acaba antes de que el servidor la
// corte (5 minutos). A trozos, cada petición es corta y un corte solo cuesta repetir el trozo que iba.
const TROZO = Math.max(1, Number(process.env.ESME_TROZO_BYTES) || 8 * 1024 * 1024)
const PAUSA_MS = Number(process.env.ESME_REINTENTO_MS ?? 1000)
const INTENTOS = 8
/** Lo que se arregla solo esperando: no se llegó, el Faro tardó o está caído, o pide ir más despacio. */
const pasajero = (status) => status === 0 || status === 408 || status === 409 || status === 429 || status >= 500

async function leerTrozo(ruta, desde, fin) {
  const f = await open(ruta, 'r')
  try {
    const b = Buffer.alloc(fin - desde + 1)
    const { bytesRead } = await f.read(b, 0, b.length, desde)
    return b.subarray(0, bytesRead)
  } finally { await f.close() }
}

/** Sube un instalador a trozos. Antes de empezar y después de cada corte le pregunta al Faro por dónde va, así que lo
 *  que ya llegó no se manda otra vez (tampoco lo que dejó a medias una ejecución anterior). */
async function subir(id, nombre, fichero) {
  const ruta = `/v1/versiones/${id}/ficheros/${encodeURIComponent(nombre)}`
  const tamano = statSync(fichero).size
  let fallos = 0, dicho = -1
  const esperar = async (r) => {
    if (++fallos > INTENTOS) salir(`\n${loQueDice(r)}\nNo ha podido ser tras ${INTENTOS} intentos seguidos. Lo que ya subió se queda en el Faro: vuelve a ejecutar «publicar» y sigue donde iba.`)
    process.stdout.write(`(reintento ${fallos}) `)
    await new Promise((ok) => setTimeout(ok, Math.min(PAUSA_MS * 2 ** (fallos - 1), PAUSA_MS * 30)))
  }
  const avance = (llevados) => {
    const decena = Math.floor((llevados / tamano) * 10) * 10
    if (decena > dicho && decena < 100) process.stdout.write(`${decena} % `)
    dicho = Math.max(dicho, decena)
  }
  for (;;) {
    const e = await pedir('GET', ruta)
    // Un Faro de antes de los trozos no conoce esta ruta: se le manda el fichero entero, como siempre.
    if (e.status === 404 && e.datos?.error === 'no_existe') return void await faro('PUT', ruta, Readable.toWeb(createReadStream(fichero)), 'application/octet-stream')
    if (pasajero(e.status)) { await esperar(e); continue }
    if (e.status !== 200 || typeof e.datos?.llevados !== 'number') salir(`\n${loQueDice(e)}`)
    if (e.datos.recibido) return
    let desde = e.datos.llevados
    if (dicho < 0 && desde > 0) process.stdout.write(`(iba por el ${Math.floor((desde / tamano) * 100)} %) `)
    dicho = Math.max(dicho, Math.floor((desde / tamano) * 10) * 10)
    while (desde < tamano) {
      const fin = Math.min(desde + TROZO, tamano) - 1
      const r = await pedir('PUT', ruta, await leerTrozo(fichero, desde, fin), { 'content-type': 'application/octet-stream', 'content-range': `bytes ${desde}-${fin}/${tamano}` })
      if (r.status === 200) return
      if (r.status === 202 && typeof r.datos?.llevados === 'number') { desde = r.datos.llevados; fallos = 0; avance(desde); continue }
      // Un corte (o un trozo que el Faro ya tenía porque su respuesta se perdió): se le pregunta otra vez por dónde va.
      if (pasajero(r.status)) { await esperar(r); break }
      salir(`\n${loQueDice(r)}`)
    }
    // Todos los trozos fuera y el Faro no lo da por recibido: no debería pasar; se pregunta de nuevo, sin dar vueltas sin fin.
    if (desde >= tamano) await esperar({ status: 0, texto: 'el Faro no da el fichero por recibido' })
  }
}

if (orden === 'llaves') {
  const CLAVES_APP = opcion('app') ?? join(RAIZ, 'app', 'src', 'main', 'claves.ts')
  if (existsSync(PRIVADA) && !args.includes('--forzar')) salir(`Ya tienes llave en ${PRIVADA}. Si de verdad quieres otra, añade --forzar (la vieja sigue en la app hasta que la quites: así se rota sin dejar a nadie sin actualizar).`)
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  mkdirSync(DIR, { recursive: true, mode: 0o700 }); chmodSync(DIR, 0o700)
  writeFileSync(PRIVADA, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
  const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
  writeFileSync(PUBLICA, pem)
  // La app solo instala lo firmado con una llave de su lista: la pública nueva se suma (no sustituye) a CLAVES_VERSIONES.
  if (existsSync(CLAVES_APP)) {
    const s = readFileSync(CLAVES_APP, 'utf8')
    const re = /export const CLAVES_VERSIONES: string\[\] = \[([\s\S]*?)\]\n/
    const m = s.match(re)
    if (!m) console.warn(`No encuentro CLAVES_VERSIONES en ${CLAVES_APP}: añádela a mano.`)
    else {
      const entradas = m[1].trim() ? `${m[1].replace(/\s+$/, '')}${m[1].trim().endsWith(',') ? '' : ','}\n` : '\n'
      writeFileSync(CLAVES_APP, s.replace(re, `export const CLAVES_VERSIONES: string[] = [${entradas}\`${pem.trim()}\`,\n]\n`))
      console.log(`Llave pública añadida a la app: ${CLAVES_APP}`)
    }
  }
  console.log(`Llave de versiones ${idLlave(pem)}. Privada: ${PRIVADA} (permisos 600).\n\nEn el Faro, añade esta pública al fichero de FARO_LLAVES_VERSIONES (por defecto <datos>/llaves-versiones.pem):\n\n${pem}`)
} else if (orden === 'firmar') {
  const dir = opcion('dir') ?? salir('Falta --dir (la carpeta con los instaladores: app/dist, o app/dist-dev para Esme Dev).')
  const producto = opcion('producto') ?? salir('Falta --producto esme|esme-dev.')
  const canal = opcion('canal') ?? salir('Falta --canal estable|beta|dev.')
  if (!CANALES_DE[producto]?.includes(canal)) salir(`${producto} no sale por ${canal}. Esme: estable o beta; Esme Dev: dev.`)
  if (!existsSync(PRIVADA)) salir('Aún no tienes llave: ejecuta primero «node scripts/esme-versiones.mjs llaves».')
  const version = opcion('version') ?? JSON.parse(readFileSync(join(RAIZ, 'app', 'package.json'), 'utf8')).version
  const notas = opcion('notas') ? readFileSync(opcion('notas'), 'utf8') : ''
  const deLaVersion = readdirSync(dir).filter((n) => statSync(join(dir, n)).isFile() && sistemaDe(n) && esDeLaVersion(n, version)).sort()
  // Una carpeta, una edición: con las dos de la misma versión, la Dev (la del equipo) acabaría en la versión pública.
  const otra = producto === 'esme' ? 'esme-dev' : 'esme'
  const ajenos = deLaVersion.filter((n) => edicionDe(n) === otra)
  if (ajenos.length) salir(`En ${dir} también hay instaladores de ${NOMBRE_EDICION[otra]} ${version}: ${ajenos.join(', ')}.\nNo se firma nada: compila cada edición en su carpeta (Esme Dev sale a app/dist-dev) o quita esos ficheros, y vuelve a firmar.`)
  const sueltos = deLaVersion.filter((n) => edicionDe(n) === null)
  if (sueltos.length) console.warn(`Se quedan fuera porque su nombre no es de ninguna edición: ${sueltos.join(', ')}.`)
  const nombres = deLaVersion.filter((n) => edicionDe(n) === producto)
  if (!nombres.some((n) => !n.endsWith('.blockmap'))) salir(`No hay instaladores de ${NOMBRE_EDICION[producto]} ${version} en ${dir} (AppImage, deb, exe, dmg o zip con la versión en el nombre${producto === 'esme-dev' ? ', que empiecen por «Esme-Dev-»' : ''}).`)
  const ficheros = []
  for (const n of nombres) ficheros.push({ nombre: n, sistema: sistemaDe(n), sha512: await sha512(join(dir, n)), tamano: statSync(join(dir, n)).size })
  const privada = readFileSync(PRIVADA, 'utf8')
  const publica = createPublicKey(createPrivateKey(privada)).export({ type: 'spki', format: 'pem' }).toString()
  // La serie crece siempre (son los segundos desde 1970): el Faro y la app rechazan una que no sea nueva.
  const serie = Number(opcion('serie') ?? Math.floor(Date.now() / 1000))
  const m = { formato: 'esme-version/1', producto, canal, version, serie, emitido: new Date().toISOString(), llave: idLlave(publica), notas_sha256: sha256Hex(notas), ficheros }
  const { texto, firma } = firmarManifiesto(m, privada)
  if (!leerManifiesto(texto, firma, [publica]).ok) salir('La firma no se comprueba a sí misma: no se guarda nada.')
  writeFileSync(join(dir, SALIDA), `${JSON.stringify({ manifiesto: texto, firma, notas }, null, 2)}\n`)
  console.table(ficheros.map((f) => ({ fichero: f.nombre, sistema: f.sistema, MB: (f.tamano / 1048576).toFixed(1) })))
  console.log(`Firmada ${producto} ${version} (${canal}, serie ${serie}) con la llave ${m.llave}. Manifiesto: ${join(dir, SALIDA)}`)
} else if (orden === 'publicar') {
  const dir = opcion('dir') ?? salir('Falta --dir (la carpeta que firmaste).')
  const ruta = join(dir, SALIDA)
  if (!existsSync(ruta)) salir(`No hay ${SALIDA} en ${dir}: firma primero.`)
  const v = JSON.parse(readFileSync(ruta, 'utf8'))
  const m = JSON.parse(v.manifiesto)
  const { id, faltan, nueva } = await faro('POST', '/v1/versiones', JSON.stringify(v))
  console.log(`${nueva ? 'El Faro tiene la' : 'El Faro ya tenía la'} ${m.version} (${id}). Faltan ${faltan.length} ficheros.`)
  for (const nombre of faltan) {
    const f = join(dir, basename(nombre))
    if (!existsSync(f)) salir(`Falta ${f} en la carpeta.`)
    process.stdout.write(`  subiendo ${nombre} (${(statSync(f).size / 1048576).toFixed(1)} MB)… `)
    await subir(id, nombre, f)
    console.log('bien')
  }
  const porcentaje = opcion('porcentaje')
  if (porcentaje) {
    const r = await faro('POST', `/v1/versiones/${id}/salida`, JSON.stringify({ porcentaje: Number(porcentaje) }))
    console.log(`Saliendo al ${r.porcentaje} % (${r.estado}).`)
  } else console.log(`Lista, sin salir todavía. Ábrela con: node scripts/esme-versiones.mjs salida --id ${id} --porcentaje 10 (o desde el panel).`)
} else if (['salida', 'detener', 'retirar'].includes(orden)) {
  const id = opcion('id') ?? salir('Falta --id v_… (míralo con «lista»).')
  const cuerpo = orden === 'salida' ? JSON.stringify({ porcentaje: Number(opcion('porcentaje') ?? salir('Falta --porcentaje (1-100).')) }) : '{}'
  const r = await faro('POST', `/v1/versiones/${id}/${orden}`, cuerpo)
  console.log(`${r.producto} ${r.version} (${r.canal}): ${r.estado}, ${r.porcentaje} %.`)
} else if (orden === 'lista') {
  const lista = await faro('GET', '/v1/versiones')
  console.table(lista.map((v) => ({ id: v.id, producto: v.producto, canal: v.canal, version: v.version, estado: v.estado, '%': v.porcentaje, faltan: v.faltan.length })))
} else {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 10).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'))
}
