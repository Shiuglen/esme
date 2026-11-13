// La cuenta en la app: entrar por el navegador, ver quién eres, salir y elegir el Faro. El token de refresco vive cifrado
// en el llavero del sistema (sin un llavero de verdad, solo en la memoria de este proceso, hasta que cierres Esme) y el de
// acceso en memoria: la ventana solo ve nombres, estados y el código que tiene que comprobar en el navegador. Las actualizaciones y «Contar algo» piden el token aquí (cuentaActiva()).
import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { instalacionDe, sistemaDe } from '../actualizar/instalacion'
import type { Edicion } from '../edicion'
import { keys } from '../keys'
import { crearCuenta, guardadoDeSesion, type Cuenta, type Guardado, type VistaCuenta } from './cuenta'
import { abrirVuelta } from './vuelta'
import { crearInfoFaro, enlaceDeEntrada, enlaceDelFaro, faroDe, FARO_POR_DEFECTO, guardarFaro, leerFaroGuardado, validarFaro, type Faro, type PaginaFaro } from './faro'

const llavero: Guardado = { leer: () => keys.get('cuenta'), guardar: (v) => keys.set('cuenta', v), borrar: () => keys.remove('cuenta') }
const ficheroAjustes = () => join(app.getPath('userData'), 'ajustes.json')
export const faroActual = (): Faro => faroDe({ env: process.env, guardada: leerFaroGuardado(ficheroAjustes()), porDefecto: FARO_POR_DEFECTO })
/** El sistema como lo nombran los manifiestos; si aún no hay versiones para el tuyo, tal cual lo dice Node. */
export const sistemaActual = () => sistemaDe(process.platform, process.arch) ?? `${process.platform}-${process.arch}`

let cuenta: Cuenta | null = null
const oyentes = new Set<(v: VistaCuenta) => void>()
export const cuentaActiva = () => cuenta
/** Para quien depende de la cuenta (los canales de versiones): se le avisa cuando entras, sales o cambia tu papel. */
export const alCambiarCuenta = (fn: (v: VistaCuenta) => void) => { oyentes.add(fn); return () => { oyentes.delete(fn) } }
/** Lo que se manda a las ventanas: lo mismo que ven al preguntar (con el aviso del Faro mal escrito, si lo hay). */
const conFaro = (v: VistaCuenta): VistaCuenta => { const f = faroActual(); return v.estado === 'sin-faro' && f.aviso ? { ...v, aviso: f.aviso } : v }
const emitir = (v: VistaCuenta) => {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('cuenta:cambio', conFaro(v))
  for (const fn of oyentes) { try { fn(v) } catch (e) { console.error('[cuenta] un oyente falló:', e instanceof Error ? e.message : e) } }
}

export function registerCuenta(o: { edicion: Edicion }) {
  // Si el llavero es de verdad solo se sabe con la app lista: por eso se mira aquí y no al cargar el módulo. Sin él
  // (basic_text), el refresco no se escribe en keys.json: con la clave fija de Chromium, sería casi texto plano. Si ni
  // siquiera se puede saber, se hace como si no lo hubiera (nada nuevo al disco). Nada de lo que hace la cuenta al
  // registrarse puede lanzar: un keys.json roto no puede impedir que Esme arranque.
  let seguro = false
  try { seguro = keys.secure() } catch { /* ver arriba */ }
  const sesion = guardadoDeSesion(llavero, seguro)
  const c = crearCuenta({
    faro: () => faroActual().url, http: fetch, guardado: sesion.guardado, soloMemoria: sesion.soloMemoria, alCambiar: emitir, alRotar: sesion.rotada, abrirVuelta,
    dispositivo: () => ({ nombre: hostname(), sistema: sistemaActual(), edicion: o.edicion, version: app.getVersion(), instalacion: instalacionDe(app.getPath('userData')) }),
  })
  cuenta = c
  // La sesión que una versión anterior dejó en keys.json sin llavero se rota ahora, contra el Faro que la dio: la copia del
  // disco deja de valer (si alguien la usa después, el Faro lo ve como reutilización y cierra la sesión) y solo entonces
  // sale de ahí. Si el Faro no responde, se queda en el disco: se vuelve a intentar cuando se pida un token o al volver a
  // abrir Esme.
  if (sesion.heredada) c.rotar().catch((e) => console.error('[cuenta] no se pudo rotar la sesión heredada:', e instanceof Error ? e.message : e))
  ipcMain.handle('cuenta:estado', async () => conFaro(await c.estado()))
  // Abre el navegador en el Faro. Primero con un clic: la ficha «¿Entrar en Esme?», y el navegador vuelve solo a este
  // equipo. Si este equipo no puede escuchar la vuelta, o el Faro aún no sabe, o la ventana pide el código (el navegador
  // está en otro equipo), con el código ya puesto. Si el navegador no se abre, la ventana enseña la dirección. La ventana
  // puede decir con qué quieres entrar (Google, Apple o GitHub): entonces el navegador va derecho a esa entrada y vuelve a
  // la ficha o a la página del código. La dirección la compone este proceso (enlaceDeEntrada), nunca la ventana.
  ipcMain.handle('cuenta:entrar', async (_e, con: unknown, modo: unknown) => {
    const abrir = (pagina: string) => {
      const faro = faroActual().url
      return shell.openExternal(faro ? enlaceDeEntrada(faro, pagina, con) : pagina).then(() => true, () => false)
    }
    if (modo !== 'codigo') {
      const n = await c.entrarConNavegador()
      if (n.ok) return { ok: true, via: 'navegador', url: n.url, abierto: await abrir(n.url) }
      if (!n.usarCodigo) return { ok: false, motivo: n.motivo }
    }
    const r = await c.entrar()
    if (!r.ok) return r
    return { ok: true, via: 'codigo', user_code: r.user_code, verification_uri_complete: r.verification_uri_complete, abierto: await abrir(r.verification_uri_complete) }
  })
  // Cómo se entra en este Faro y si pide la cuenta siempre: para proponerla al abrir Esme. Si no responde, null.
  const info = crearInfoFaro({ http: fetch })
  ipcMain.handle('cuenta:infoFaro', () => info(faroActual().url))
  ipcMain.handle('cuenta:cancelar', () => conFaro(c.cancelar()))
  // Abrir en el navegador una página del Faro: la ventana dice cuál, la dirección la pone este proceso. «conectar» es la
  // del código que se está esperando (ya comprobada: es del mismo Faro); las demás, de una lista fija.
  ipcMain.handle('cuenta:abrir', async (_e, pagina: unknown) => {
    const v = c.vista(), faro = faroActual().url
    const url = pagina === 'conectar' ? (v.estado === 'esperando' ? v.url : null)
      : faro && (pagina === 'cuenta' || pagina === 'sesiones' || pagina === 'descargas') ? enlaceDelFaro(faro, pagina as PaginaFaro) : null
    if (!url) return { ok: false, motivo: 'Esa página no está disponible ahora.' }
    return shell.openExternal(url).then(() => ({ ok: true }), () => ({ ok: false, motivo: 'No se pudo abrir el navegador.' }))
  })
  ipcMain.handle('cuenta:salir', async () => conFaro(await c.salir()))
  ipcMain.handle('cuenta:faro', () => faroActual())
  // Cambiar de Faro es cambiar de servidor: la sesión del anterior se cierra allí antes (no vale en el nuevo).
  ipcMain.handle('cuenta:ponerFaro', async (_e, url: unknown) => {
    if (faroActual().origen === 'entorno') return { ok: false, motivo: 'En este arranque manda ESME_FARO: la dirección no se cambia desde aquí.' }
    const texto = typeof url === 'string' ? url.trim() : ''
    const v = texto ? validarFaro(texto) : null
    if (v && !v.ok) return { ok: false, motivo: v.motivo }
    const nueva = v?.ok ? v.url : null
    if (nueva !== faroActual().url) {
      c.cancelar()
      if (c.vista().estado === 'dentro') await c.salir()
    }
    guardarFaro(ficheroAjustes(), nueva)
    const vista = conFaro(c.vista())
    emitir(vista)
    return { ok: true, faro: faroActual(), cuenta: vista }
  })
}
