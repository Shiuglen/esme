// Las personas del Faro. Una cuenta es un correo verificado, su papel (qué canales ve), su plan y lo que ella quiera
// contar de sí misma (nombre, foto, idioma). Nada de lo que vive en su mente.
import { ejecutar, enTransaccion, todos, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { nuevoId } from '../nucleo/azar.ts'
import { nombreLimpio } from '../nucleo/texto.ts'
import type { Canal, Producto } from '../nucleo/manifiesto.ts'
import { ACTOR_LINEA, anotar } from './registro.ts'

export const PAPELES = ['creador', 'equipo', 'probador', 'usuario'] as const
export const PLANES = ['gratis', 'colaborador', 'pro', 'equipo'] as const
export type Papel = (typeof PAPELES)[number]
export type Plan = (typeof PLANES)[number]

export type Usuario = {
  id: string; correo: string; correo_verificado: number; nombre: string; avatar: string | null; idioma: string
  papel: Papel; plan: Plan; estado: 'activa' | 'suspendida'; avisos_producto: number; creada_en: number; ultima_vez: number | null
}

/** Los canales que ve cada papel (spec §3). Esme Dev (`esme-dev/dev`) solo para el equipo y el creador. */
export function canalesDe(papel: Papel): { producto: Producto; canal: Canal }[] {
  const c: { producto: Producto; canal: Canal }[] = [{ producto: 'esme', canal: 'estable' }]
  if (papel !== 'usuario') c.push({ producto: 'esme', canal: 'beta' })
  if (papel === 'equipo' || papel === 'creador') c.push({ producto: 'esme-dev', canal: 'dev' })
  return c
}

export const puedeVer = (papel: Papel, producto: string, canal: string) =>
  canalesDe(papel).some((c) => c.producto === producto && c.canal === canal)

/** Lo que alguien escribió como correo, en la forma en que se guarda (minúsculas, sin espacios a los lados), sin mirar
 *  si vale. Solo para encontrar o confirmar una cuenta que ya existe: una de antes puede tener un correo que hoy no
 *  valdría y tiene que seguir encontrándose. Para dar de alta o cambiar un correo, normalizarCorreo. */
export const comoSeGuarda = (texto: unknown) => String(texto ?? '').trim().toLowerCase()

/** Un correo a su forma única (minúsculas, sin espacios) o null si no puede ser un correo. Uno con caracteres de control
 *  (también los C1, que una terminal lee como órdenes: el CSI que oculta el texto) o invisibles (cambios de dirección,
 *  anchura cero, guion invisible) no es un correo de nadie: es una trampa para quien lo lea en el panel o en la terminal. */
export function normalizarCorreo(texto: unknown): string | null {
  const c = comoSeGuarda(texto)
  if (c.length > 254 || /[\s\p{Cc}\p{Cf}<>()[\]\\,;:"]/u.test(c)) return null
  return /^[^@]+@[^@]+\.[^@.]{2,}$/.test(c) && !c.startsWith('.') && !c.includes('..') ? c : null
}

export const porId = (ctx: Ctx, id: string) => uno<Usuario>(ctx.db, 'select * from usuarios where id = ?', id)
export const porCorreo = (ctx: Ctx, correo: string) => uno<Usuario>(ctx.db, 'select * from usuarios where correo = ?', correo)

/** La cuenta de ese correo, o una nueva si no la hay (el alta es abierta). Se llama solo con el correo ya verificado. */
export function obtenerOCrear(ctx: Ctx, correo: string, o: { nombre?: string; avatar?: string | null; papel?: Papel; ip?: string | null; via: string }): { usuario: Usuario; nueva: boolean } {
  return enTransaccion(ctx.db, () => {
    const hay = porCorreo(ctx, correo)
    if (hay) {
      if (!hay.correo_verificado) ejecutar(ctx.db, 'update usuarios set correo_verificado = 1 where id = ?', hay.id)
      return { usuario: { ...hay, correo_verificado: 1 }, nueva: false }
    }
    const id = nuevoId('u')
    const nombre = nombreLimpio(o.nombre, 80) || nombreLimpio(correo.split('@')[0], 80) || correo.slice(0, 80)
    ejecutar(ctx.db, `insert into usuarios (id, correo, correo_verificado, nombre, avatar, papel, creada_en) values (?, ?, 1, ?, ?, ?, ?)`,
      id, correo, nombre, o.avatar ?? null, o.papel ?? 'usuario', ctx.ahora())
    anotar(ctx, 'cuenta_creada', { usuario: id, ip: o.ip, datos: { via: o.via } })
    return { usuario: porId(ctx, id)!, nueva: true }
  })
}

/** Nombra creador a ese correo (desde la línea de órdenes del servidor). Si la cuenta estaba suspendida, la reactiva.
 *  Con el correo tal como está guardado, una cuenta que ya existe se encuentra aunque sea de antes y hoy no valdría; una
 *  nueva pide uno válido. */
export function crearCreador(ctx: Ctx, correo: string, nombre: string): Usuario {
  const c = porCorreo(ctx, correo)?.correo ?? normalizarCorreo(correo)
  if (!c) throw new Error(`Ese correo no es válido: ${correo}`)
  return enTransaccion(ctx.db, () => {
    const { usuario } = obtenerOCrear(ctx, c, { nombre, via: ACTOR_LINEA })
    ejecutar(ctx.db, `update usuarios set papel = 'creador', estado = 'activa' where id = ?`, usuario.id)
    anotar(ctx, 'papel_cambiado', { usuario: usuario.id, actor: ACTOR_LINEA, ip: ACTOR_LINEA, datos: { papel: 'creador', via: ACTOR_LINEA } })
    if (usuario.estado !== 'activa') anotar(ctx, 'estado_cambiado', { usuario: usuario.id, actor: ACTOR_LINEA, ip: ACTOR_LINEA, datos: { estado: 'activa' } })
    return porId(ctx, usuario.id)!
  })
}

/** Las cuentas con papel de creador (normalmente una; dos mientras se cambia de correo o tras perder el acceso). */
export const creadores = (ctx: Ctx) => todos<Usuario>(ctx.db, `select * from usuarios where papel = 'creador' order by creada_en`)

/** Marca que la persona ha estado aquí (como mucho una escritura por minuto). */
export function visto(ctx: Ctx, u: Usuario) {
  const ahora = ctx.ahora()
  if (!u.ultima_vez || ahora - u.ultima_vez > 60_000) ejecutar(ctx.db, 'update usuarios set ultima_vez = ? where id = ?', ahora, u.id)
}

export function cambiarPerfil(ctx: Ctx, id: string, p: { nombre?: string; idioma?: string; avisos_producto?: boolean }, ip?: string | null) {
  const u = porId(ctx, id)
  if (!u) return
  const nombre = p.nombre === undefined ? u.nombre : nombreLimpio(p.nombre, 80) || u.nombre
  const idioma = p.idioma === 'en' || p.idioma === 'es' ? p.idioma : u.idioma
  const avisos = p.avisos_producto === undefined ? u.avisos_producto : (p.avisos_producto ? 1 : 0)
  ejecutar(ctx.db, 'update usuarios set nombre = ?, idioma = ?, avisos_producto = ? where id = ?', nombre, idioma, avisos, id)
  anotar(ctx, 'perfil_cambiado', { usuario: id, ip })
}

export function cambiarPapel(ctx: Ctx, id: string, papel: Papel, actor: string, ip?: string | null) {
  if (!PAPELES.includes(papel)) throw new Error('Papel desconocido.')
  ejecutar(ctx.db, 'update usuarios set papel = ? where id = ?', papel, id)
  anotar(ctx, 'papel_cambiado', { usuario: id, actor, ip, datos: { papel } })
}

export function cambiarPlan(ctx: Ctx, id: string, plan: Plan, actor: string, ip?: string | null) {
  if (!PLANES.includes(plan)) throw new Error('Plan desconocido.')
  ejecutar(ctx.db, 'update usuarios set plan = ? where id = ?', plan, id)
  anotar(ctx, 'plan_cambiado', { usuario: id, actor, ip, datos: { plan } })
}

/** Lo que una cuenta deja de tener al suspenderla o al quitarle los accesos: sus llaves de publicar y sus invitaciones
 *  sin usar. */
export type Cortado = { llaves: { id: string; nombre: string }[]; invitaciones: { id: string; correo: string; papel: string }[] }

/** Revoca las llaves de publicar de esa cuenta y anula sus invitaciones sin usar, y lo anota. Es lo que un creador robado
 *  pudo dejar hecho (una llave para retirar versiones, la invitación a un cómplice) y que, desde el Faro, no se distingue
 *  de lo suyo: por eso se corta todo, y lo que sea de verdad suyo se vuelve a crear. Lo usan suspender una cuenta y
 *  quitarle los accesos sin suspenderla (al recuperar la suya). Va dentro de la transacción de quien llama. */
export function cortarLoHecho(ctx: Ctx, id: string, actor: string, ip?: string | null): Cortado {
  const ahora = ctx.ahora()
  const cortado: Cortado = {
    llaves: todos<{ id: string; nombre: string }>(ctx.db, 'select id, nombre from llaves_api where creada_por = ? and revocada_en is null order by creada_en', id),
    invitaciones: todos<{ id: string; correo: string; papel: string }>(ctx.db, `select id, correo, papel from invitaciones
      where invitado_por = ? and usada_en is null and anulada_en is null and expira_en > ? order by creada_en`, id, ahora),
  }
  ejecutar(ctx.db, 'update llaves_api set revocada_en = ? where creada_por = ? and revocada_en is null', ahora, id)
  ejecutar(ctx.db, `update invitaciones set anulada_en = ?, expira_en = ? where invitado_por = ? and usada_en is null and anulada_en is null and expira_en > ?`, ahora, ahora, id, ahora)
  for (const l of cortado.llaves) anotar(ctx, 'llave_api_revocada', { usuario: id, actor, ip, datos: { id: l.id, nombre: l.nombre } })
  for (const i of cortado.invitaciones) anotar(ctx, 'invitacion_anulada', { usuario: id, actor, ip, datos: { correo: i.correo, papel: i.papel } })
  return cortado
}

export function cambiarEstado(ctx: Ctx, id: string, estado: 'activa' | 'suspendida', actor: string, ip?: string | null): Cortado {
  return enTransaccion(ctx.db, () => {
    ejecutar(ctx.db, 'update usuarios set estado = ? where id = ?', estado, id)
    // Suspender cierra todo lo abierto: una cuenta suspendida no puede seguir dentro con una sesión vieja, ni dejar
    // hecho lo que hizo mientras estaba dentro (un creador robado: su llave de publicar, la invitación a un cómplice).
    if (estado === 'suspendida') {
      ejecutar(ctx.db, `update sesiones set revocada_en = ?, motivo = 'suspendida' where usuario_id = ? and revocada_en is null`, ctx.ahora(), id)
    }
    anotar(ctx, 'estado_cambiado', { usuario: id, actor, ip, datos: { estado } })
    return estado === 'suspendida' ? cortarLoHecho(ctx, id, actor, ip) : { llaves: [], invitaciones: [] }
  })
}

/** Cambia el correo de una cuenta (ya verificado el nuevo). Devuelve false si otra cuenta lo tiene. El registro guarda el
 *  de antes y el nuevo (al borrar la cuenta se borran, como todo lo suyo del registro). */
export function cambiarCorreo(ctx: Ctx, id: string, nuevo: string, ip?: string | null): boolean {
  return enTransaccion(ctx.db, () => {
    if (porCorreo(ctx, nuevo)) return false
    const antes = porId(ctx, id)?.correo ?? null
    ejecutar(ctx.db, 'update usuarios set correo = ?, correo_verificado = 1 where id = ?', nuevo, id)
    // De cuál a cuál: si quien robó la sesión cambia el correo, el de antes ya no encuentra la cuenta en la terminal.
    anotar(ctx, 'correo_cambiado', { usuario: id, ip, datos: { de: antes, a: nuevo } })
    return true
  })
}

/** Borra la cuenta y todo lo suyo (en cascada). El registro guarda solo el hecho, sin el correo. */
export function borrarCuenta(ctx: Ctx, id: string, ip?: string | null) {
  enTransaccion(ctx.db, () => {
    ejecutar(ctx.db, 'delete from usuarios where id = ?', id)
    ejecutar(ctx.db, `update registro set datos = '{}', ip = null where usuario_id = ?`, id)
    anotar(ctx, 'cuenta_borrada', { usuario: id, ip: null, datos: {} })
    void ip
  })
}

export const listarUsuarios = (ctx: Ctx, limite = 500) =>
  todos<Usuario>(ctx.db, 'select * from usuarios order by creada_en desc limit ?', limite)
