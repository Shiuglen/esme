// Lo que Ajustes › Cuenta dice con palabras: el estado de las actualizaciones, cuánto hace que se miró y qué es cada
// canal. Puro, para probarlo sin ventana.
import type { Canal, Causa, EstadoActualizar, ModoActualizar } from '../lib/faro'

export type AccionActualizar = { tipo: 'buscar' | 'descargar' | 'instalar' | 'web'; texto: string; desactivada?: boolean }
export type VistaActualizar = { titulo: string; detalle: string | null; accion: AccionActualizar | null; progreso: number | null; tono: 'normal' | 'atencion' | 'peligro' }

const plural = (n: number, una: string, varias: string) => `${n} ${n === 1 ? una : varias}`

export function hace(ms: number | null, ahora: number): string {
  if (ms === null) return 'aún no'
  const s = Math.max(0, ahora - ms) / 1000
  if (s < 45) return 'ahora mismo'
  if (s < 3600) return `hace ${plural(Math.max(1, Math.round(s / 60)), 'minuto', 'minutos')}`
  if (s < 86_400) return `hace ${plural(Math.round(s / 3600), 'hora', 'horas')}`
  return `hace ${plural(Math.floor(s / 86_400), 'día', 'días')}`
}

const CANALES: Record<Canal, { nombre: string; pista: string }> = {
  estable: { nombre: 'Estable', pista: 'Lo ya probado.' },
  beta: { nombre: 'Beta', pista: 'Lo nuevo antes que nadie, con algún tropiezo.' },
  dev: { nombre: 'Dev', pista: 'Cada compilación del equipo de Esme.' },
}
export const nombreCanal = (c: Canal) => CANALES[c] ?? { nombre: c, pista: '' }

const MODOS: Record<ModoActualizar, { nombre: string; pista: string }> = {
  sola: { nombre: 'Solas', pista: 'Se bajan y se instalan cuando no usas Esme, o al salir.' },
  preguntar: { nombre: 'Preguntarme', pista: 'Te avisa y espera a que lo pidas.' },
}
export const nombreModo = (m: ModoActualizar) => MODOS[m]
/** Elegir entre «solas» y «preguntarme» solo tiene sentido si esta Esme puede instalar desde aquí. */
export const eligeModo = (e: Pick<EstadoActualizar, 'forma' | 'instalable'>) => e.instalable && (e.forma === 'silenciosa' || e.forma === 'con-permiso')

export function vistaActualizar(e: EstadoActualizar, ahora: number): VistaActualizar {
  const v = (titulo: string, detalle: string | null, accion: AccionActualizar | null = null, tono: VistaActualizar['tono'] = 'normal', progreso: number | null = null): VistaActualizar =>
    ({ titulo, detalle, accion, progreso, tono })
  switch (e.estado) {
    case 'sin-llave': return v(`Tienes la ${e.actual}`, 'Esta compilación no lleva la llave de las versiones: se actualiza a mano.')
    case 'sin-faro': return v(`Tienes la ${e.actual}`, 'Sin Faro no hay de dónde recibir versiones.')
    case 'al-dia': return v(`Estás al día: ${e.actual}`, e.nota ?? (e.comprobado === null ? 'Aún no se ha comprobado.' : `Se comprobó ${hace(e.comprobado, ahora)}.`), { tipo: 'buscar', texto: 'Buscar ahora' })
    case 'buscando': return v('Buscando versiones…', null)
    case 'disponible': return e.instalable && e.web
      ? v(`Hay una versión nueva: ${e.version}`, e.web, { tipo: 'web', texto: 'Descargar desde la web' }, 'atencion')
      : e.instalable
      ? v(`Hay una versión nueva: ${e.version}`, null, { tipo: 'descargar', texto: 'Descargar' }, 'atencion')
      : v(`Hay una versión nueva: ${e.version}`, 'Esta Esme corre desde el código: se actualiza con git, no desde aquí.', { tipo: 'descargar', texto: 'Descargar', desactivada: true }, 'atencion')
    case 'descargando': return v(`Descargando ${e.version}…`, null, null, 'normal', e.porcentaje)
    case 'lista': return e.forma === 'con-permiso'
      ? (e.taller > 0
        ? v(`La ${e.version} está lista`, `Tu equipo tiene ${plural(e.taller, 'tarea', 'tareas')} trabajando: reinicia cuando ${e.taller === 1 ? 'termine' : 'terminen'}.`, { tipo: 'instalar', texto: 'Reiniciar e instalar', desactivada: true }, 'atencion')
        : v(`La ${e.version} está lista`, 'Instalarla pide el permiso de tu ordenador (su contraseña): reinicia cuando te venga bien.', { tipo: 'instalar', texto: 'Reiniciar e instalar' }, 'atencion'))
      : e.modo === 'sola' && e.forma === 'silenciosa'
      ? v(`La ${e.version} está lista`, e.taller > 0
        ? `Se instalará sola cuando tu equipo termine y no estés usando Esme, o al salir.`
        : 'Se instalará sola en cuanto no estés usando Esme, o al salir.', { tipo: 'instalar', texto: 'Reiniciar ahora', desactivada: e.taller > 0 })
      : e.taller > 0
      ? v(`La ${e.version} está lista`, `Tu equipo tiene ${plural(e.taller, 'tarea', 'tareas')} trabajando: reinicia cuando ${e.taller === 1 ? 'termine' : 'terminen'}.`, { tipo: 'instalar', texto: 'Reiniciar e instalar', desactivada: true }, 'atencion')
      : v(`La ${e.version} está lista`, 'Se instala al reiniciar Esme; nada se reinicia sin que lo pidas.', { tipo: 'instalar', texto: 'Reiniciar e instalar' }, 'atencion')
    case 'error': return v('No se pudo actualizar', e.motivo, { tipo: 'buscar', texto: 'Reintentar' }, 'peligro')
  }
}

/** Sin un llavero de verdad (Linux sin GNOME Keyring ni KWallet), la sesión no se guarda en el disco y se pierde al cerrar
 *  Esme. Se cuenta en una frase, sin alarma y con lo que se puede hacer. */
export const SIN_LLAVERO = 'Tu sistema no tiene llavero: la sesión dura hasta que cierres Esme. Si activas uno (GNOME Keyring o KWallet) y vuelves a entrar, Esme la guardará ahí.'

export type VistaFuera = { titulo: string; texto: string; boton: string; tono: 'normal' | 'atencion' | 'peligro'; sesiones?: boolean }

/** Fuera de la cuenta, contado según por qué (la frase exacta del motivo va aparte, en el aviso). */
export function vistaFuera(causa: Causa | undefined): VistaFuera {
  switch (causa) {
    case 'caducado': return { titulo: 'Se acabó el tiempo', texto: 'Pasaron diez minutos sin confirmarlo en el navegador. Vuelve a intentarlo: es un momento.', boton: 'Volver a intentarlo', tono: 'atencion' }
    case 'denegado': return { titulo: 'No se conectó', texto: 'En el navegador dijiste que no a este equipo. Si fue sin querer, vuelve a intentarlo.', boton: 'Volver a intentarlo', tono: 'atencion' }
    case 'anulada': return { titulo: 'No llegó a conectarse', texto: 'Lo aprobaste, pero saliste de tu cuenta en el navegador antes de que Esme entrara. Vuelve a intentarlo y no salgas hasta que Esme diga que ha entrado.', boton: 'Volver a intentarlo', tono: 'atencion' }
    case 'revocada': return { titulo: 'Tu sesión se cerró', texto: 'Se cerró desde otro sitio (por ejemplo, con «Cerrar en todos» en la web) o caducó. Lo tuyo sigue aquí, entero; vuelve a entrar para recibir las versiones.', boton: 'Volver a entrar', tono: 'atencion' }
    case 'otro-faro': return { titulo: 'Tu sesión es de otro Faro', texto: 'Cambiaste la dirección del Faro y tu sesión era del anterior. Entra en este con tu cuenta.', boton: 'Entrar en este Faro', tono: 'atencion' }
    case 'no-revocada': return { titulo: 'Has salido', texto: 'En este equipo ya no hay sesión, pero el Faro no respondió. Si quieres asegurarte, ciérrala desde la web.', boton: 'Entrar otra vez', tono: 'atencion', sesiones: true }
    case 'rechazado': return { titulo: 'No se pudo entrar', texto: 'El Faro no dejó entrar a este equipo.', boton: 'Volver a intentarlo', tono: 'peligro' }
    default: return { titulo: 'Entra con tu cuenta', texto: 'Se entra en el navegador, con tu passkey o con Google, y vuelves aquí sin escribir ninguna contraseña en la app. Con la cuenta te llegan las versiones nuevas y puedes contarnos lo que veas.', boton: 'Entrar con el navegador', tono: 'normal' }
  }
}

/** «BCDF-GHJK» → «B C D F, G H J K»: un lector de pantalla lo deletrea en vez de leer una palabra rara. */
export const codigoParaLeer = (codigo: string) => codigo.split('-').map((p) => p.split('').join(' ')).join(', ')

/** Qué hacer en el Faro para conectar este equipo, con los botones como se llaman allí: «Seguir» (tras escribir el
 *  código) y «Sí, conectar» (en la ficha del equipo). */
export const comoConectar = (abierto: boolean) => abierto
  ? 'Se abrió tu navegador en el Faro: escribe allí este código (o cópialo y pégalo), pulsa «Seguir» y luego «Sí, conectar».'
  : 'No se pudo abrir el navegador: abre la página del Faro, escribe allí este código, pulsa «Seguir» y luego «Sí, conectar».'

/** Qué hacer en el Faro para entrar con un clic, con el botón como se llama allí: «Entrar en Esme». Nombra el Faro
 *  (`host`) para que puedas comprobar que el navegador está en el tuyo y no en otro sitio. */
export const comoTerminar = (abierto: boolean, host: string) => abierto
  ? `Se abrió tu navegador en ${host}. Entra con tu cuenta si te lo pide y pulsa «Entrar en Esme»: Esme lo sabrá al momento, sin escribir nada.`
  : `No se pudo abrir el navegador: abre tú la página de ${host}, entra con tu cuenta y pulsa «Entrar en Esme».`

/** Cuánto le queda a un código: en minutos redondeados, y nunca «caduca en 0». */
export function quedan(caduca: number, ahora: number): string {
  const ms = caduca - ahora
  if (ms <= 0) return 'ha caducado'
  if (ms < 60_000) return 'caduca en menos de un minuto'
  const min = Math.round(ms / 60_000)
  return `caduca en ${plural(min, 'minuto', 'minutos')}`
}
