// Un servidor tuyo, por el `ssh` de tu sistema (sin shell local: el programa y sus argumentos tal cual). Una conexión
// maestra (ControlMaster) para que cada orden no vuelva a negociar; solo con las claves de tu ssh-agent o del fichero que
// digas, nunca con contraseña (BatchMode), y el servidor tiene que estar ya en tus known_hosts (StrictHostKeyChecking=yes:
// si su huella cambia o no la conoces, no se conecta). Lo de allí corre en una carpeta temporal que se borra al cerrar.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { enjaular } from '../motores/jaula'
import { citar, type Lugar } from './lugar'
import { correrReal, type Correr } from './proceso'
import { sesionRemota, type Canal } from './remota'
import type { ConfigSsh } from './tipos'

const HOST = /^(?:[A-Za-z0-9](?:[A-Za-z0-9._-]{0,251}[A-Za-z0-9])?|[0-9A-Fa-f:]{2,39})$/
const USUARIO = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/

/** null si vale; si no, por qué. Un host o un usuario que empiezan por «-» serían opciones de ssh (-oProxyCommand=…). */
export function validarSsh(c: Partial<ConfigSsh>): string | null {
  if (!c.host || !HOST.test(c.host)) return `«${c.host ?? ''}» no es un nombre de servidor (solo letras, números, puntos y guiones; o una IP).`
  if (c.usuario !== undefined && !USUARIO.test(c.usuario)) return `«${c.usuario}» no es un usuario válido.`
  if (c.puerto !== undefined && (!Number.isInteger(c.puerto) || c.puerto < 1 || c.puerto > 65535)) return `El puerto ${c.puerto} no vale.`
  if (c.identidad !== undefined && (!isAbsolute(c.identidad) || /[\n\0]/.test(c.identidad))) return 'El fichero de tu clave tiene que ser una ruta completa.'
  if (c.carpeta !== undefined && (!c.carpeta.startsWith('/') || /[\n\0]/.test(c.carpeta))) return 'La carpeta del servidor tiene que ser una ruta completa.'
  return null
}

/** Las opciones de cada llamada. Cada una tiene su prueba (ssh.test.ts): quitar cualquiera es un agujero. */
export function opcionesSsh(c: ConfigSsh, control: string | null): string[] {
  const o = (x: string) => ['-o', x]
  return [
    ...o('BatchMode=yes'),                    // nunca pide nada: ni contraseña ni confirmar una huella
    ...o('StrictHostKeyChecking=yes'),        // solo servidores que ya conoces
    ...o('PasswordAuthentication=no'), ...o('KbdInteractiveAuthentication=no'),
    ...o('ForwardAgent=no'), ...o('ForwardX11=no'), ...o('ClearAllForwardings=yes'),   // tu agente no viaja al servidor
    ...o('ConnectTimeout=15'), ...o('ServerAliveInterval=15'), ...o('ServerAliveCountMax=4'),
    ...(control ? [...o('ControlMaster=auto'), ...o(`ControlPath=${control}`), ...o('ControlPersist=120')] : []),
    ...(c.puerto ? ['-p', String(c.puerto)] : []),
    ...(c.usuario ? ['-l', c.usuario] : []),
    ...(c.identidad ? ['-i', c.identidad, ...o('IdentitiesOnly=yes')] : []),
  ]
}

/** La llamada entera: opciones, «--», el servidor y el script, que el shell de allí recibe entre comillas. */
export function argsSsh(c: ConfigSsh, control: string | null, script: string): string[] {
  const error = validarSsh(c)
  if (error) throw new Error(error)
  return [...opcionesSsh(c, control), '--', c.host, `sh -c ${citar(script)}`]
}

/** Lo que dice ssh cuando no se conecta, en palabras para ti. */
export function explicarSsh(error: string, host: string): string | null {
  if (/Host key verification failed|No .* host key is known|REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(error))
    return `${host} no está en tus known_hosts (o su huella cambió): conéctate una vez desde tu terminal con «ssh ${host}» y compruébala.`
  if (/Permission denied/i.test(error)) return `${host} no aceptó tu clave: añádela a tu ssh-agent (ssh-add) o di el fichero de la clave.`
  if (/Could not resolve hostname|Name or service not known/i.test(error)) return `No encuentro el servidor ${host}.`
  if (/Connection refused|Connection timed out|No route to host|Operation timed out/i.test(error)) return `No llego a ${host}: ${error.trim().split('\n').pop()}`
  return null
}

export type DepsSsh = { correr?: Correr; plataforma?: NodeJS.Platform }

export function canalSsh(c: ConfigSsh, control: string | null, d: DepsSsh = {}): Canal {
  const correr = d.correr ?? correrReal
  // ssh ve tu entorno sin credenciales: su HOME (known_hosts, config) y SSH_AUTH_SOCK (tu agente)
  const env = enjaular(process.env).env
  return {
    async correr(script, x = {}) {
      const r = await correr('ssh', argsSsh(c, control, script), { env, ...(x.entrada !== undefined ? { entrada: x.entrada } : {}),
        ...(x.plazoMs ? { plazoMs: x.plazoMs } : {}), ...(x.senal ? { senal: x.senal } : {}) })
      return { codigo: r.codigo, salida: r.salida.toString('utf8'), error: r.motivo === 'no-corre' ? `No encuentro ssh en tu sistema (${r.error.trim()}).` : r.error,
        ...(r.motivo ? { motivo: r.motivo } : {}) }
    },
    async cerrar() {
      if (!control) return
      await correr('ssh', [...opcionesSsh(c, control), '-O', 'exit', '--', c.host], { env, plazoMs: 10_000 }).catch(() => undefined)
    },
    explicar: (e) => explicarSsh(e, c.host),
  }
}

export function lugarSsh(c: ConfigSsh, d: DepsSsh = {}): Lugar {
  return {
    id: c.id, clase: 'ssh', nombre: c.nombre,
    async preparar(copia) {
      const error = validarSsh(c)
      if (error) throw new Error(error)
      // el enchufe de la conexión maestra, en una carpeta solo tuya (mkdtemp la crea 0700) y con un nombre corto: la ruta
      // de un socket no puede pasar de ~104 letras. En Windows, OpenSSH no tiene conexión maestra: una por orden.
      const dirControl = (d.plataforma ?? process.platform) === 'win32' ? null : await mkdtemp(join(tmpdir(), 'esme-ssh-'))
      const canal = canalSsh(c, dirControl ? join(dirControl, 'c') : null, d)
      const cerrar = canal.cerrar
      canal.cerrar = async () => { try { await cerrar() } finally { if (dirControl) await rm(dirControl, { recursive: true, force: true }).catch(() => undefined) } }
      return sesionRemota({ clase: 'ssh', canal, copia, ...(c.carpeta ? { carpeta: c.carpeta } : {}), ...(d.correr ? { correrProceso: d.correr } : {}) })
    },
  }
}
