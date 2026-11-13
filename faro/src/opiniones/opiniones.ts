// «Contar algo»: lo que los probadores y usuarios cuentan desde la app (un fallo, una idea) llega al buzón del creador
// con la versión, la edición y el sistema. Solo texto: nada de capturas ni registros sin que la persona lo decida.
import { ejecutar, todos } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { nuevoId } from '../nucleo/azar.ts'
import { nombreLimpio } from '../nucleo/texto.ts'

export const TIPOS = ['fallo', 'idea', 'otro'] as const
export const MAXIMO_TEXTO = 8000
export type Opinion = { id: string; usuario_id: string | null; tipo: (typeof TIPOS)[number]; texto: string; version: string | null; edicion: string | null; sistema: string | null; estado: 'nueva' | 'vista' | 'resuelta'; creada_en: number }

/** Lo que la app cuenta de sí misma sale en el buzón entre otras palabras: en una línea y sin invisibles (como un nombre). */
const corto = (v: unknown, n: number) => (typeof v === 'string' ? nombreLimpio(v, n) : '') || null

export function contar(ctx: Ctx, usuario: string, d: Record<string, unknown>): { ok: true; id: string } | { ok: false; motivo: string } {
  if (!TIPOS.includes(d.tipo as Opinion['tipo'])) return { ok: false, motivo: 'Elige qué es: un fallo, una idea u otra cosa.' }
  const texto = typeof d.texto === 'string' ? d.texto.replace(/\u0000/g, '').trim() : ''
  if (!texto) return { ok: false, motivo: 'Cuéntalo con alguna palabra.' }
  if (texto.length > MAXIMO_TEXTO) return { ok: false, motivo: `Como mucho ${MAXIMO_TEXTO} caracteres.` }
  const id = nuevoId('o')
  ejecutar(ctx.db, 'insert into opiniones (id, usuario_id, tipo, texto, version, edicion, sistema, creada_en) values (?, ?, ?, ?, ?, ?, ?, ?)',
    id, usuario, d.tipo as string, texto, corto(d.version, 40), corto(d.edicion, 20), corto(d.sistema, 20), ctx.ahora())
  return { ok: true, id }
}

export type OpinionConAutor = Opinion & { correo: string | null; nombre: string | null }
export const buzon = (ctx: Ctx, limite = 200) => todos<OpinionConAutor>(ctx.db,
  `select o.*, u.correo, u.nombre from opiniones o left join usuarios u on u.id = o.usuario_id order by (o.estado = 'nueva') desc, o.creada_en desc limit ?`, limite)

export function marcar(ctx: Ctx, id: string, estado: Opinion['estado']): boolean {
  if (!['nueva', 'vista', 'resuelta'].includes(estado)) return false
  return Number(ejecutar(ctx.db, 'update opiniones set estado = ? where id = ?', estado, id).changes) === 1
}

/** Lo que una persona ha contado (para que pueda descargarlo con sus datos). */
export const opinionesDe = (ctx: Ctx, usuario: string) => todos<Opinion>(ctx.db, 'select * from opiniones where usuario_id = ? order by creada_en desc', usuario)
