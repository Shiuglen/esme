// La prueba de verdad: este guion es el proceso principal de un Electron de usar y tirar (real.test.ts lo empaqueta
// con esbuild y lo lanza bajo xvfb). Sirve una tienda de mentira en 127.0.0.1, la navega con la sesión y la pestaña
// reales, y escribe lo que vio en un JSON. No es parte de la app.
import { app } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { navegacionElectron } from './pestana-electron'
import { SesionNavegador } from './sesion'

const SALIDA = process.env.ESME_REAL_SALIDA!
const PAGINA = process.env.ESME_REAL_PAGINA!
const CARPETA = process.env.ESME_REAL_CARPETA!
app.commandLine.appendSwitch('no-proxy-server')
app.on('window-all-closed', () => {})

const html = (titulo: string, cuerpo: string) => `<!doctype html><meta charset="utf-8"><title>${titulo}</title><body>${cuerpo}</body>`
async function servir() {
  const pagina = readFileSync(PAGINA, 'utf8')
  const srv = createServer((q, s) => {
    const u = new URL(q.url ?? '/', 'http://x')
    const manda = (cuerpo: string, extra: Record<string, string> = {}) => { s.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...extra }); s.end(cuerpo) }
    if (u.pathname === '/') return manda(pagina)
    if (u.pathname === '/buscar') return manda(html('Resultados', `<h1>Resultados de ${u.searchParams.get('q')}</h1><a href="/">Volver</a>`))
    if (u.pathname === '/entrar') return manda(html('Dentro', '<p>Hola, Ana</p>'))
    if (u.pathname === '/ventana') return manda(html('Ventanas', '<a href="/ofertas" target="_blank">Ofertas</a> <a href="/factura.txt">Factura</a>'))
    if (u.pathname === '/ofertas') return manda(html('Ofertas', '<p>Todo a mitad de precio</p>'))
    if (u.pathname === '/factura.txt') { s.writeHead(200, { 'content-type': 'text/plain', 'content-disposition': 'attachment; filename="factura.txt"' }); s.end('factura de prueba\n'); return }
    if (u.pathname === '/galleta') {
      const tiene = q.headers.cookie ?? ''
      return manda(html('Galleta', `<p>galleta: ${tiene || '(ninguna)'}</p>`), tiene ? {} : { 'set-cookie': 'quien=ana; Path=/' })
    }
    s.writeHead(404); s.end()
  })
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok))
  return `http://127.0.0.1:${(srv.address() as { port: number }).port}`
}

app.whenReady().then(async () => {
  const r: Record<string, unknown> = {}
  try {
    const base = await servir()
    mkdirSync(CARPETA, { recursive: true })
    const a = new SesionNavegador('real-a', true, { navegacion: navegacionElectron({ id: 'real-a', aislada: true }), carpeta: CARPETA })
    const f1 = await a.abrir(`${base}/`)
    r.foto1 = f1.texto
    r.refs1 = f1.elementos.map((e) => `${e.ref}:${e.nombre}`)
    r.refs2 = (await a.foto()).foto.elementos.map((e) => `${e.ref}:${e.nombre}`)
    const ref = (nombre: string) => f1.elementos.find((e) => e.nombre === nombre)!.ref
    const pide: { clase: string }[] = []
    const lote = await a.actuar([
      { op: 'escribir', ref: ref('Correo'), texto: 'ana@ejemplo.org' },
      { op: 'marcar', ref: ref('Recordarme') },
      { op: 'elegir', ref: ref('País'), opcion: 'Portugal' },
    ], async (c) => { pide.push(c); return true })
    r.lote = lote.hechas.map((h) => [h.linea, h.ok, h.comprobada, h.nota ?? ''])
    r.fotoTrasLote = lote.foto.texto
    // el botón se rehace a sí mismo al pulsarlo (como React): su referencia tiene que seguir siendo la misma
    const carrito = ref('Añadir al carrito')
    const rehecho = await a.actuar([{ op: 'clic', ref: carrito }], async () => true)
    r.carrito = { antes: carrito, despues: rehecho.foto.elementos.find((e) => e.nombre === 'Añadir al carrito')?.ref, ok: rehecho.hechas[0].ok, comprobada: rehecho.hechas[0].comprobada }
    // el div con onclick y cursor de mano también se toca
    const ofertas = await a.actuar([{ op: 'clic', ref: ref('Ver ofertas') }], async () => true)
    r.verOfertas = { ok: ofertas.hechas[0].ok, comprobada: ofertas.hechas[0].comprobada, aviso: ofertas.foto.texto.includes('Aviso pulsado') }
    // entrar: formulario con contraseña → te necesita
    const entrar = await a.actuar([{ op: 'clic', ref: ref('Entrar') }], async (c) => { pide.push(c); return false })
    r.entrar = { teNecesita: entrar.teNecesita?.clase ?? null, url: a.vista().pestanas[0].url }
    // buscar con Intro (sin contraseña: no pregunta) y comprobar el objetivo
    const buscar = await a.actuar([{ op: 'escribir', ref: ref('Buscar productos'), texto: 'zapatos', enviar: true }], async (c) => { pide.push(c); return true })
    r.buscar = { hechas: buscar.hechas.map((h) => [h.ok, h.comprobada]), url: buscar.foto.url }
    r.objetivo = await a.comprobar({ contiene: 'Resultados de zapatos', url: '/buscar' })
    const atras = await a.actuar([{ op: 'atras' }], async () => true)
    r.atras = { ok: atras.hechas[0].ok, comprobada: atras.hechas[0].comprobada, url: atras.foto.url }
    // ventanas y descargas
    const v = await a.abrir(`${base}/ventana`)
    const vref = (n: string) => v.elementos.find((e) => e.nombre === n)!.ref
    const popup = await a.actuar([{ op: 'clic', ref: vref('Ofertas') }], async () => true)
    r.popup = { nota: popup.hechas[0].nota ?? '', titulo: popup.foto.titulo, pestanas: a.vista().pestanas.length }
    await a.actuar([{ op: 'pestana', pestana: 'p1' }], async () => true)
    const sinArmar = await a.actuar([{ op: 'clic', ref: vref('Factura') }], async () => true)
    r.sinArmar = sinArmar.hechas[0].ok
    const desc = await a.actuar([{ op: 'descargar', ref: vref('Factura') }], async (c) => { pide.push(c); return true })
    r.descarga = { ok: desc.hechas[0].ok, comprobada: desc.hechas[0].comprobada, nota: desc.hechas[0].nota ?? '' }
    try { r.ficheroDescargado = readFileSync(join(CARPETA, 'factura.txt'), 'utf8') } catch { r.ficheroDescargado = null }
    r.pide = pide.map((c) => c.clase)
    // aislamiento: la galleta de una sesión no la ve otra
    await a.abrir(`${base}/galleta`)
    const a2 = await a.abrir(`${base}/galleta`)
    const b = new SesionNavegador('real-b', true, { navegacion: navegacionElectron({ id: 'real-b', aislada: true }) })
    const b1 = await b.abrir(`${base}/galleta`)
    r.galletas = { a: a2.texto.includes('galleta: quien=ana'), b: b1.texto.includes('galleta: (ninguna)') }
    const cap = await a.foto({ captura: true })
    r.captura = { bytes: cap.captura?.png.length ?? 0, sha: cap.captura?.sha256 ?? '' }
    r.huellas = a.rastro.pasos.map((p) => [p.op, p.antes, p.despues])
    r.recibo = a.recibo()
    // ESME_REAL_MUESTRA=<ruta> rehace muestras/arbol.json (el árbol que leen las pruebas puras)
    if (process.env.ESME_REAL_MUESTRA) {
      const p = navegacionElectron({ id: 'muestra', aislada: true }).nuevaPestana('m', () => {})
      await p.cargar(`${base}/`)
      writeFileSync(process.env.ESME_REAL_MUESTRA, JSON.stringify(await p.foto()).split(base).join('https://tienda.ejemplo') + '\n')
      p.cerrar()
    }
    await a.cerrar(); await b.cerrar()
  } catch (e) {
    r.error = e instanceof Error ? `${e.message}\n${e.stack}` : String(e)
  }
  writeFileSync(SALIDA, JSON.stringify(r, null, 1))
  app.exit(0)
})
