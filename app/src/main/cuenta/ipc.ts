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
import { enlaceDelFaro, faroDe, guardarFaro, leerFaroGuardado, validarFaro, type Faro, type PaginaFaro } from './faro'

const llavero: Guardado = { leer: () => keys.get('cuenta'), guardar: (v) => keys.set('cuenta', v), borrar: () => keys.remove('cuenta') }
const ficheroAjustes = () => join(app.getPath('userData'), 'ajustes.json')
export const faroActual = (): Faro => faroDe({ env: process.env, guardada: leerFaroGuardado(ficheroAjustes()) })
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
  // (basic_text), el refresco no se escribe en keys.json: con la clave fija de Chromium, sería casi texto plano.
  const sesion = guardadoDeSesion(llavero, keys.secure())
  const c = crearCuenta({
    faro: () => faroActual().url, http: fetch, guardado: sesion.guardado, soloMemoria: sesion.soloMemoria, alCambiar: emitir,
    dispositivo: () => ({ nombre: hostname(), sistema: sistemaActual(), edicion: o.edicion, version: app.getVersion(), instalacion: instalacionDe(app.getPath('userData')) }),
  })
  cuenta = c
  // La sesión que una versión anterior dejó en keys.json sin llavero ya salió de ahí; se rota ahora, para que la copia
  // que estuvo en el disco deje de valer (si alguien la usa después, el Faro lo ve como reutilización y cierra la sesión).
  if (sesion.heredada) void c.estado()
  ipcMain.handle('cuenta:estado', async () => conFaro(await c.estado()))
  // Abre el navegador en el Faro con el código ya puesto; si no se puede abrir, la ventana enseña la dirección.
  ipcMain.handle('cuenta:entrar', async () => {
    const r = await c.entrar()
    if (!r.ok) return r
    const abierto = await shell.openExternal(r.verification_uri_complete).then(() => true, () => false)
    return { ok: true, user_code: r.user_code, verification_uri_complete: r.verification_uri_complete, abierto }
  })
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
