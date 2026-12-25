#!/usr/bin/env node
// Comprueba, SIN un Mac, que una Esme.app compilada desde Linux lleva un sello que macOS acepta (docs/FIRMA.md). No se
// fía de rcodesign («verify» no sirve para lo ad hoc): rehace las cuentas con sus propias manos, como el núcleo de macOS.
//   1. Cada Mach-O del paquete (cada arquitectura de un universal) lleva LC_CODE_SIGNATURE, su CodeDirectory es ad hoc
//      o de un certificado, y el hash de CADA página de código cuadra. En Apple Silicon, una página que no cuadra mata
//      el proceso al cargarla; un Mach-O sin firma ni arranca.
//   2. Cada paquete (la app, sus Helper y sus .framework): las ranuras especiales de su ejecutable cuadran con su
//      Info.plist y su _CodeSignature/CodeResources, y cada fichero que CodeResources lista existe y tiene ese sha256.
//      Si no, Gatekeeper dice «Esme está dañada» y no deja abrirla.
// Uso: node scripts/sello-mac.mjs dist/mac-arm64/Esme.app   (sale con 1 si algo no cuadra)
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const LC_CODE_SIGNATURE = 0x1d
const CSMAGIC_EMBEDDED_SIGNATURE = 0xfade0cc0
const CSMAGIC_CODEDIRECTORY = 0xfade0c02
const CS_ADHOC = 0x2
const HASH = { 1: 'sha1', 2: 'sha256', 3: 'sha256' }   // 3 = sha256 truncado a 20 bytes
const MACHO = [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe]

/** Las arquitecturas de un fichero: [{ inicio, fin }] (una sola si no es universal), o null si no es Mach-O. */
export function rodajas(buf) {
  if (buf.length < 8) return null
  const m = buf.readUInt32BE(0)
  if (MACHO.includes(m)) return [{ inicio: 0, fin: buf.length }]
  if (m !== 0xcafebabe && m !== 0xcafebabf) return null
  const n = buf.readUInt32BE(4)
  if (n === 0 || n >= 30) return null   // «cafebabe» también es una clase de Java (versión ≥ 45 ahí)
  const ancho = m === 0xcafebabf ? 32 : 20
  const out = []
  for (let i = 0; i < n; i++) {
    const p = 8 + i * ancho
    const inicio = m === 0xcafebabf ? Number(buf.readBigUInt64BE(p + 8)) : buf.readUInt32BE(p + 8)
    const tam = m === 0xcafebabf ? Number(buf.readBigUInt64BE(p + 16)) : buf.readUInt32BE(p + 12)
    out.push({ inicio, fin: inicio + tam })
  }
  return out
}

/** El CodeDirectory de una arquitectura, comprobado página a página. Devuelve { adhoc, id, especiales } o lanza. */
export function codeDirectory(buf, { inicio, fin }) {
  const s = buf.subarray(inicio, fin)
  const le = s.readUInt32BE(0) === 0xcffaedfe || s.readUInt32BE(0) === 0xcefaedfe
  const u32 = (o) => (le ? s.readUInt32LE(o) : s.readUInt32BE(o))
  const de64 = s.readUInt32BE(0) === 0xcffaedfe || s.readUInt32BE(0) === 0xfeedfacf
  const ncmds = u32(16)
  let p = de64 ? 32 : 28
  let firma = null
  for (let i = 0; i < ncmds; i++) {
    const cmd = u32(p), tam = u32(p + 4)
    if (cmd === LC_CODE_SIGNATURE) firma = { off: u32(p + 8), tam: u32(p + 12) }
    p += tam
  }
  if (!firma) throw new Error('sin firma (no tiene LC_CODE_SIGNATURE)')
  const sb = s.subarray(firma.off, firma.off + firma.tam)
  if (sb.readUInt32BE(0) !== CSMAGIC_EMBEDDED_SIGNATURE) throw new Error('la firma no es un SuperBlob')
  const n = sb.readUInt32BE(8)
  let cd = null
  for (let i = 0; i < n; i++) {
    const tipo = sb.readUInt32BE(12 + i * 8), off = sb.readUInt32BE(16 + i * 8)
    if (tipo === 0 && sb.readUInt32BE(off) === CSMAGIC_CODEDIRECTORY) cd = sb.subarray(off, off + sb.readUInt32BE(off + 4))
  }
  if (!cd) throw new Error('sin CodeDirectory')
  const flags = cd.readUInt32BE(12), hashOff = cd.readUInt32BE(16), idOff = cd.readUInt32BE(20)
  const nEsp = cd.readUInt32BE(24), nCod = cd.readUInt32BE(28), limite = cd.readUInt32BE(32)
  const hashTam = cd[36], hashTipo = cd[37], pagina = cd[39] ? 2 ** cd[39] : limite
  const alg = HASH[hashTipo]
  if (!alg) throw new Error(`hash de tipo ${hashTipo} desconocido`)
  const id = cd.subarray(idOff, cd.indexOf(0, idOff)).toString('utf8')
  for (let i = 0; i < nCod; i++) {
    const trozo = s.subarray(i * pagina, Math.min((i + 1) * pagina, limite))
    const real = createHash(alg).update(trozo).digest().subarray(0, hashTam)
    if (!real.equals(cd.subarray(hashOff + i * hashTam, hashOff + (i + 1) * hashTam))) throw new Error(`la página ${i} no cuadra con su hash`)
  }
  const especiales = {}
  for (let k = 1; k <= nEsp; k++) especiales[k] = cd.subarray(hashOff - k * hashTam, hashOff - (k - 1) * hashTam)
  return { adhoc: (flags & CS_ADHOC) !== 0, id, especiales, alg, hashTam }
}

/** Las entradas de files2 de un CodeResources (plist XML): { ruta: { hash2 } | { cdhash } | { symlink } }. */
export function files2(xml) {
  const i = xml.indexOf('<key>files2</key>')
  if (i < 0) throw new Error('CodeResources sin files2')
  // El <dict> de files2 hasta SU </dict> (contando los de dentro): lo que viene detrás son las reglas, no ficheros.
  // Un Helper sin recursos lo lleva vacío: <dict/>.
  if (/^<key>files2<\/key>\s*<dict\/>/.test(xml.slice(i))) return {}
  const abre = xml.indexOf('<dict>', i) + 6
  const etiqueta = /<\/?dict>/g
  etiqueta.lastIndex = abre
  let nivel = 1, cierre = -1, t
  while (nivel > 0 && (t = etiqueta.exec(xml))) { nivel += t[0] === '<dict>' ? 1 : -1; if (nivel === 0) cierre = t.index }
  if (cierre < 0) throw new Error('CodeResources mal cerrado')
  const cuerpo = xml.slice(abre, cierre)
  const out = {}
  const re = /<key>([^<]*)<\/key>\s*<dict>([\s\S]*?)<\/dict>/g
  let m
  while ((m = re.exec(cuerpo))) {
    const ruta = m[1].replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>')
    const hash2 = /<key>hash2<\/key>\s*<data>\s*([^<]+?)\s*<\/data>/.exec(m[2])
    const cdhash = /<key>cdhash<\/key>/.test(m[2])
    const symlink = /<key>symlink<\/key>\s*<string>([^<]*)<\/string>/.exec(m[2])
    out[ruta] = hash2 ? { hash2: hash2[1].replace(/\s+/g, '') } : symlink ? { symlink: symlink[1] } : cdhash ? { cdhash: true } : {}
  }
  return out
}

function* recorrer(dir) {
  for (const n of readdirSync(dir)) {
    const r = join(dir, n)
    const st = lstatSync(r)
    if (st.isSymbolicLink()) continue
    if (st.isDirectory()) yield* recorrer(r)
    else yield r
  }
}

/** Los paquetes a comprobar: la app y lo que lleva dentro con su propio sello (Helper.app y .framework). */
function paquetes(app) {
  const out = [{ raiz: app, contenido: join(app, 'Contents'), plist: join(app, 'Contents', 'Info.plist') }]
  const fw = join(app, 'Contents', 'Frameworks')
  if (existsSync(fw)) for (const n of readdirSync(fw)) {
    if (n.endsWith('.app')) out.push({ raiz: join(fw, n), contenido: join(fw, n, 'Contents'), plist: join(fw, n, 'Contents', 'Info.plist') })
    if (n.endsWith('.framework')) {
      const v = join(fw, n, 'Versions', 'A')
      out.push({ raiz: join(fw, n), contenido: v, plist: join(v, 'Resources', 'Info.plist') })
    }
  }
  return out
}

export function comprobar(app) {
  const fallos = []
  let machos = 0, adhoc = 0
  // 1) cada Mach-O, cada arquitectura, página a página
  for (const f of recorrer(app)) {
    const buf = readFileSync(f)
    const rs = rodajas(buf)
    if (!rs) continue
    machos++
    for (const r of rs) {
      try { if (codeDirectory(buf, r).adhoc) adhoc++ } catch (e) { fallos.push(`${relative(app, f)}: ${e.message}`) }
    }
  }
  // 2) cada paquete: Info.plist y CodeResources atados al ejecutable, y cada fichero listado con su sha256
  let listados = 0
  for (const p of paquetes(app)) {
    const cr = join(p.contenido, '_CodeSignature', 'CodeResources')
    if (!existsSync(cr)) { fallos.push(`${relative(app, p.raiz) || 'Esme.app'}: sin _CodeSignature/CodeResources`); continue }
    const plist = readFileSync(p.plist, 'utf8')
    const exe = /<key>CFBundleExecutable<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)?.[1]
    const ruta = p.raiz.endsWith('.framework') ? join(p.contenido, exe) : join(p.contenido, 'MacOS', exe)
    const buf = readFileSync(ruta)
    for (const r of rodajas(buf) ?? []) {
      try {
        const cd = codeDirectory(buf, r)
        const h = (b) => createHash(cd.alg).update(b).digest().subarray(0, cd.hashTam)
        if (!cd.especiales[1]?.equals(h(readFileSync(p.plist)))) fallos.push(`${relative(app, ruta)}: su Info.plist no es el sellado`)
        if (!cd.especiales[3]?.equals(h(readFileSync(cr)))) fallos.push(`${relative(app, ruta)}: su CodeResources no es el sellado`)
      } catch (e) { fallos.push(`${relative(app, ruta)}: ${e.message}`) }
    }
    for (const [rel, e] of Object.entries(files2(readFileSync(cr, 'utf8')))) {
      const f = join(p.contenido, rel)
      listados++
      if (!existsSync(f) && !e.symlink) { fallos.push(`${relative(app, f)}: lo sella CodeResources y no está`); continue }
      if (e.hash2 && createHash('sha256').update(readFileSync(f)).digest('base64') !== e.hash2) fallos.push(`${relative(app, f)}: no es el sellado`)
    }
  }
  return { machos, adhoc, listados, fallos }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = process.argv[2]
  if (!app || !existsSync(app)) { console.error('Uso: node scripts/sello-mac.mjs <ruta a Esme.app>'); process.exit(2) }
  const r = comprobar(resolve(app))
  for (const f of r.fallos.slice(0, 30)) console.error(`  ✗ ${f}`)
  console.log(`[sello] ${r.machos} Mach-O (${r.adhoc} arquitecturas ad hoc), ${r.listados} ficheros sellados: ${r.fallos.length ? `${r.fallos.length} fallos` : 'todo cuadra'}`)
  process.exit(r.fallos.length ? 1 : 0)
}
