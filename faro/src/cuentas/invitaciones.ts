// Invitaciones: el alta es abierta, así que una invitación sirve para dar un papel de entrada (equipo o probador) a
// alguien por su correo. El enlace llega a ese correo, así que abrirlo y aceptarlo demuestra que el correo es suyo.
import { ejecutar, enTransaccion, todos, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { nuevoId, secreto, sha256 } from '../nucleo/azar.ts'
import { cartas } from './cartero.ts'
import { anotar } from './registro.ts'
import { normalizarCorreo, obtenerOCrear, porId, type Papel, type Usuario } from './usuarios.ts'

export const VIDA_INVITACION_MS = 7 * 86_400_000
const RANGO: Record<Papel, number> = { usuario: 0, probador: 1, equipo: 2, creador: 3 }
export const NOMBRE_PAPEL: Record<Papel, string> = { usuario: 'usuario', probador: 'probador', equipo: 'parte del equipo', creador: 'creador' }

export type Invitacion = { id: string; correo: string; papel: Exclude<Papel, 'creador'>; nota: string; token_hash: string; invitado_por: string | null; creada_en: number; expira_en: number; usada_en: number | null; usada_por: string | null; anulada_en: number | null }

export async function invitar(ctx: Ctx, d: { correo: unknown; papel: unknown; nota?: unknown }, quien: Usuario, ip: string | null): Promise<{ ok: true; id: string } | { ok: false; motivo: string }> {
  const correo = normalizarCorreo(d.correo)
  if (!correo) return { ok: false, motivo: 'Ese correo no es válido.' }
  if (!['equipo', 'probador', 'usuario'].includes(String(d.papel))) return { ok: false, motivo: 'Papel no válido.' }
  const papel = d.papel as Invitacion['papel']
  const nota = String(d.nota ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 300)
  const token = secreto(), id = nuevoId('i'), ahora = ctx.ahora()
  ejecutar(ctx.db, 'insert into invitaciones (id, correo, papel, nota, token_hash, invitado_por, creada_en, expira_en) values (?, ?, ?, ?, ?, ?, ?, ?)',
    id, correo, papel, nota, sha256(token), quien.id, ahora, ahora + VIDA_INVITACION_MS)
  anotar(ctx, 'invitacion_creada', { usuario: quien.id, ip, datos: { correo, papel } })
  await ctx.cartero.enviar(cartas.invitacion(correo, quien.nombre || 'El equipo de Esme', NOMBRE_PAPEL[papel], `${ctx.config.url}/invitacion/${token}`, nota))
  return { ok: true, id }
}

export function verInvitacion(ctx: Ctx, token: string): Invitacion | null {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null
  const i = uno<Invitacion>(ctx.db, 'select * from invitaciones where token_hash = ?', sha256(token))
  return i && !i.usada_en && ctx.ahora() < i.expira_en ? i : null
}

/** Acepta: crea la cuenta (o usa la de ese correo) y le sube el papel si la invitación da más. Nunca lo baja. */
export function aceptar(ctx: Ctx, token: string, ip: string | null): { ok: true; usuario: Usuario; nueva: boolean } | { ok: false; motivo: string } {
  return enTransaccion(ctx.db, () => {
    const i = verInvitacion(ctx, token)
    if (!i) return { ok: false, motivo: 'La invitación ya se usó o caducó. Pide otra.' }
    const { usuario, nueva } = obtenerOCrear(ctx, i.correo, { ip, via: 'invitacion' })
    if (RANGO[i.papel] > RANGO[usuario.papel]) ejecutar(ctx.db, 'update usuarios set papel = ? where id = ?', i.papel, usuario.id)
    ejecutar(ctx.db, 'update invitaciones set usada_en = ?, usada_por = ? where id = ?', ctx.ahora(), usuario.id, i.id)
    anotar(ctx, 'invitacion_usada', { usuario: usuario.id, actor: usuario.id, ip, datos: { papel: i.papel } })
    return { ok: true, usuario: porId(ctx, usuario.id)!, nueva }
  })
}

/** Anula una invitación sin usar: deja de valer ya (caduca ahora) y queda marcada como anulada. Una ya usada no se
 * toca (la cuenta ya existe: eso se arregla cambiando su papel o suspendiéndola). */
export function anularInvitacion(ctx: Ctx, id: string, quien: string | null, actor: string, ip: string | null): boolean {
  return enTransaccion(ctx.db, () => {
    const i = uno<Invitacion>(ctx.db, 'select * from invitaciones where id = ? and usada_en is null and anulada_en is null', id)
    if (!i) return false
    const ahora = ctx.ahora()
    ejecutar(ctx.db, 'update invitaciones set anulada_en = ?, expira_en = min(expira_en, ?) where id = ?', ahora, ahora, id)
    anotar(ctx, 'invitacion_anulada', { usuario: quien, actor, ip, datos: { correo: i.correo, papel: i.papel } })
    return true
  })
}

/** Las invitaciones de esa cuenta que ya se aceptaron, con la cuenta que entró por ellas (para revisarlas a mano). */
export const invitacionesUsadasDe = (ctx: Ctx, usuario: string) =>
  todos<Invitacion & { cuenta: string | null }>(ctx.db, `select i.*, u.correo as cuenta from invitaciones i left join usuarios u on u.id = i.usada_por
    where i.invitado_por = ? and i.usada_en is not null order by i.usada_en desc limit 20`, usuario)

export const invitacionesRecientes = (ctx: Ctx) =>
  todos<Invitacion>(ctx.db, 'select * from invitaciones order by creada_en desc limit 100')
