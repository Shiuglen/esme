// Arrancar con el ordenador, sin ventana: así lo programado corre y lo cortado sigue aunque nadie abra Esme tras encender.
// En Linux, una entrada en ~/.config/autostart (lo que leen GNOME, KDE y los demás escritorios); en Windows y macOS, lo
// que ofrece Electron (setLoginItemSettings). Solo la app instalada: una de desarrollo no sabe con qué orden volver a abrirse.
import type { PreferenciasFondo } from './preferencias'

/** La orden con que Esme se abre sola: sin ventana, junto al reloj. */
export const ARG_SEGUNDO_PLANO = '--segundo-plano'

/** En «auto», Esme arranca con el ordenador solo mientras tenga algo que hacer: algo programado o algo en marcha (si el
 *  ordenador se apaga con una tarea trabajando, al encenderlo sigue donde iba). */
export function quiereArrancar(pref: PreferenciasFondo['conElOrdenador'], o: { programados: number; trabajando: number }): boolean {
  return pref === 'siempre' || (pref === 'auto' && (o.programados > 0 || o.trabajando > 0))
}

// La especificación de Desktop Entry: un argumento con algo reservado va entre comillas; dentro, " ` $ \ llevan barra; y como
// el valor es una cadena, cada barra se dobla otra vez. El % es de los códigos de campo (%f, %u): uno literal va doble.
const RESERVADOS = /[\s"'\\><~|&;$*?#()`]/
export function citarExec(arg: string): string {
  if (/[\n\r]/.test(arg)) throw new Error('Una ruta con saltos de línea no cabe en una entrada de arranque.')
  const a = arg.replace(/%/g, '%%')
  if (!RESERVADOS.test(a)) return a
  return `"${a.replace(/[\\"`$]/g, (c) => `\\${c}`).replace(/\\/g, '\\\\')}"`
}

export function entradaEscritorio(o: { nombre: string; exec: string; args: readonly string[]; icono?: string }): string {
  return [
    '[Desktop Entry]', 'Type=Application', 'Version=1.0', `Name=${o.nombre}`,
    'Comment=Sigue lo programado y lo que se cortó, sin abrir la ventana',
    `Exec=${[o.exec, ...o.args].map(citarExec).join(' ')}`,
    ...(o.icono ? [`Icon=${o.icono}`] : []),
    'Terminal=false', 'NoDisplay=true', 'X-GNOME-Autostart-enabled=true', 'X-GNOME-Autostart-Delay=10', '',
  ].join('\n')
}

/** Dónde va la entrada: $XDG_CONFIG_HOME/autostart (o ~/.config/autostart), una por edición (Esme y Esme Dev no se pisan). */
export function rutaArranqueLinux(o: { home: string; xdgConfig?: string; id: string }): string {
  const base = o.xdgConfig && o.xdgConfig.startsWith('/') ? o.xdgConfig : `${o.home.replace(/\/+$/, '')}/.config`
  return `${base}/autostart/${o.id}.desktop`
}

export type Arranque = { disponible: boolean; motivo?: string; activo(): boolean; poner(si: boolean): void }
type FsMinimo = { existe(f: string): boolean; escribir(f: string, texto: string): void; borrar(f: string): void }
type LoginItems = { getLoginItemSettings(o?: { args?: string[] }): { openAtLogin: boolean }; setLoginItemSettings(o: { openAtLogin: boolean; args?: string[] }): void }

export function crearArranque(o: {
  plataforma: NodeJS.Platform; empaquetada: boolean; id: string; nombre: string; home: string; env: Record<string, string | undefined>
  execPath: string; icono?: string; fs: FsMinimo; app: LoginItems
}): Arranque {
  const no = (motivo: string): Arranque => ({ disponible: false, motivo, activo: () => false, poner: () => {} })
  if (!o.empaquetada) return no('Solo en la app instalada.')
  if (o.plataforma === 'linux') {
    // una AppImage se mueve de sitio al actualizarse: su ruta de verdad la da $APPIMAGE, no el ejecutable montado en /tmp
    const exec = o.env.APPIMAGE || o.execPath
    const fichero = rutaArranqueLinux({ home: o.home, xdgConfig: o.env.XDG_CONFIG_HOME, id: o.id })
    const texto = entradaEscritorio({ nombre: o.nombre, exec, args: [ARG_SEGUNDO_PLANO], ...(o.icono ? { icono: o.icono } : {}) })
    return { disponible: true, activo: () => o.fs.existe(fichero), poner: (si) => (si ? o.fs.escribir(fichero, texto) : o.fs.borrar(fichero)) }
  }
  if (o.plataforma === 'win32' || o.plataforma === 'darwin') {
    const args = [ARG_SEGUNDO_PLANO]
    return { disponible: true, activo: () => o.app.getLoginItemSettings(o.plataforma === 'win32' ? { args } : undefined).openAtLogin,
      poner: (si) => o.app.setLoginItemSettings({ openAtLogin: si, ...(o.plataforma === 'win32' ? { args } : {}) }) }
  }
  return no('Este sistema no deja arrancar con el ordenador.')
}
