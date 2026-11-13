// Las cifras del panel del creador: cuántas personas hay, cuántas vuelven y qué versión y sistema usa cada
// instalación. Sale de las cuentas y de las comprobaciones de actualización (instalación anónima: un id al azar, la
// versión y el sistema). Nada de lo que se hace dentro de Esme.
import { ejecutar, todos, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { fallosNuevos } from '../fallos/fallos.ts'

const DIA = 86_400_000

/** Apunta que una instalación ha preguntado por actualizaciones (y de quién es, si vino con cuenta). */
export function apuntarInstalacion(ctx: Ctx, d: { id: string; producto: string; canal: string; version: string; sistema: string; usuario: string | null }) {
  const ahora = ctx.ahora()
  ejecutar(ctx.db, `insert into instalaciones (id, producto, canal, version, sistema, usuario_id, primera_vez, ultima_vez) values (?, ?, ?, ?, ?, ?, ?, ?)
    on conflict(id) do update set producto = excluded.producto, canal = excluded.canal, version = excluded.version, sistema = excluded.sistema,
    usuario_id = coalesce(excluded.usuario_id, instalaciones.usuario_id), ultima_vez = excluded.ultima_vez`,
  d.id, d.producto, d.canal, d.version, d.sistema, d.usuario, ahora, ahora)
}

export type Cifras = {
  cuentas: number; nuevasHoy: number; nuevas7: number; activas1: number; activas7: number; activas30: number
  porPapel: { papel: string; n: number }[]; porPlan: { plan: string; n: number }[]
  altasPorDia: { dia: string; n: number }[]
  instalaciones7: number; instalaciones30: number; dispositivosConectados: number
  porVersion: { producto: string; version: string; n: number }[]; porSistema: { sistema: string; n: number }[]
  opinionesNuevas: number
  /** Fallos distintos (por huella) que nadie ha mirado todavía. */
  fallosNuevos: number
}

export function cifras(ctx: Ctx): Cifras {
  const ahora = ctx.ahora()
  const n = (sql: string, ...p: (string | number)[]) => Number(uno<{ n: number }>(ctx.db, sql, ...p)?.n ?? 0)
  const hoy = new Date(ahora); hoy.setUTCHours(0, 0, 0, 0)
  const desde30 = ahora - 30 * DIA
  const altas = todos<{ dia: string; n: number }>(ctx.db,
    `select strftime('%Y-%m-%d', creada_en / 1000, 'unixepoch') dia, count(*) n from usuarios where creada_en >= ? group by dia order by dia`, hoy.getTime() - 29 * DIA)
  return {
    cuentas: n('select count(*) n from usuarios'),
    nuevasHoy: n('select count(*) n from usuarios where creada_en >= ?', hoy.getTime()),
    nuevas7: n('select count(*) n from usuarios where creada_en >= ?', ahora - 7 * DIA),
    activas1: n('select count(*) n from usuarios where ultima_vez >= ?', ahora - DIA),
    activas7: n('select count(*) n from usuarios where ultima_vez >= ?', ahora - 7 * DIA),
    activas30: n('select count(*) n from usuarios where ultima_vez >= ?', desde30),
    porPapel: todos(ctx.db, 'select papel, count(*) n from usuarios group by papel order by n desc'),
    porPlan: todos(ctx.db, 'select plan, count(*) n from usuarios group by plan order by n desc'),
    altasPorDia: altas,
    instalaciones7: n('select count(*) n from instalaciones where ultima_vez >= ?', ahora - 7 * DIA),
    instalaciones30: n('select count(*) n from instalaciones where ultima_vez >= ?', desde30),
    dispositivosConectados: n(`select count(*) n from sesiones where tipo = 'dispositivo' and revocada_en is null and expira_en > ? and usada_en > ?`, ahora, ahora - 60 * DIA),
    porVersion: todos(ctx.db, 'select producto, version, count(*) n from instalaciones where ultima_vez >= ? group by producto, version order by n desc limit 20', desde30),
    porSistema: todos(ctx.db, 'select sistema, count(*) n from instalaciones where ultima_vez >= ? group by sistema order by n desc', desde30),
    opinionesNuevas: n(`select count(*) n from opiniones where estado = 'nueva'`),
    fallosNuevos: fallosNuevos(ctx),
  }
}
