// El informe de fallos: lo que la app cuenta cuando algo falla (una excepción, una caída, un arranque que no llegó a
// sano), agrupado por su huella. No pide cuenta: un fallo no se pierde porque la sesión caducara. La app ya tapa los
// secretos y cambia las rutas de tu casa por «~»; aquí se limpia otra vez (invisibles, NUL, longitud), porque lo que
// llega por la red lo escribe cualquiera.
//
// Y el freno: una tirada que tumba a quien la recibe se detiene sola. Si en 48 h las instalaciones distintas con
// fallos graves de una versión que está saliendo llegan al mínimo y a un porcentaje de las activas en ella, pasa a
// `detenida`, queda en el registro y se avisa al creador. Una versión `completa` no se toca: ya la tiene todo el mundo,
// y detenerla solo frenaría a quien instala de nuevo, sin avisar de nada que el panel no diga ya.
import { ejecutar, enTransaccion, todos, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { ACTOR_FRENO, anotar } from '../cuentas/registro.ts'
import { PRODUCTOS, SISTEMAS, type Producto } from '../nucleo/manifiesto.ts'
import { compararSemver, leerSemver } from '../nucleo/semver.ts'
import { lineaLimpia, textoLargoLimpio } from '../nucleo/texto.ts'
import type { Version } from '../versiones/versiones.ts'

export const FORMATO = 'esme-fallos/1'
export const PROCESOS = ['principal', 'ventana', 'cerebro', 'nativo', 'gpu', 'otro'] as const
export const TIPOS = ['excepcion', 'promesa', 'caida', 'cuelgue', 'salida', 'arranque'] as const
export type Proceso = (typeof PROCESOS)[number]
export type Tipo = (typeof TIPOS)[number]
export const SISTEMAS_FALLO = [...SISTEMAS, 'otro'] as const

export const MAXIMO_CUERPO = 64 * 1024
export const MAXIMO_FALLOS = 20
export const MAXIMO_MENSAJE = 500
export const MAXIMO_PILA = 4000
export const MAXIMO_VECES = 100_000

/** Lo grave: que Esme se cierre, no arranque o pierda su mente. Lo demás (un cuelgue de la ventana, una promesa sin
 *  atender, el proceso del GPU que Chromium vuelve a levantar) se mira en el panel, pero no detiene una tirada. */
export const GRAVES = { tipos: ['excepcion', 'caida', 'arranque', 'salida'] as Tipo[], procesos: ['principal', 'nativo', 'cerebro'] as Proceso[] }
export const VENTANA_FRENO_MS = 48 * 3_600_000
export const VENTANA_ACTIVAS_MS = 7 * 86_400_000

export type FalloEntrante = { huella: string; proceso: Proceso; tipo: Tipo; mensaje: string; pila: string; veces: number; primera: number; ultima: number; tras_actualizar: boolean }
export type Informe = { producto: Producto; version: string; sistema: string; fallos: FalloEntrante[] }

const CAMPOS_INFORME = ['formato', 'producto', 'version', 'sistema', 'fallos']
const CAMPOS_FALLO = ['huella', 'proceso', 'tipo', 'mensaje', 'pila', 'veces', 'primera', 'ultima', 'tras_actualizar']
const esObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const fecha = (v: unknown) => (typeof v === 'string' && v.length <= 40 ? Date.parse(v) : Number.NaN)

/** Lee un informe con todo el rigor: un campo de más, un tipo que no existe o un texto demasiado largo es un «no» con
 *  su motivo. Las fechas del futuro (un reloj adelantado) se quedan en `ahora`. */
export function leerInforme(d: unknown, ahora: number): { ok: true; informe: Informe } | { ok: false; motivo: string } {
  const no = (motivo: string) => ({ ok: false as const, motivo })
  if (!esObjeto(d)) return no('El informe tiene que ser un objeto JSON.')
  const sobra = Object.keys(d).find((k) => !CAMPOS_INFORME.includes(k))
  if (sobra) return no(`Campo desconocido: ${sobra}.`)
  if (d.formato !== FORMATO) return no(`El formato tiene que ser ${FORMATO}.`)
  if (!PRODUCTOS.includes(d.producto as Producto)) return no('Producto desconocido.')
  if (typeof d.version !== 'string' || d.version.length > 40 || !leerSemver(d.version)) return no('Versión no válida.')
  if (!(SISTEMAS_FALLO as readonly unknown[]).includes(d.sistema)) return no('Sistema desconocido.')
  if (!Array.isArray(d.fallos) || !d.fallos.length) return no('No hay fallos.')
  if (d.fallos.length > MAXIMO_FALLOS) return no(`Como mucho ${MAXIMO_FALLOS} fallos por informe.`)
  const fallos: FalloEntrante[] = []
  for (const [i, f] of d.fallos.entries()) {
    const n = `fallo ${i + 1}`
    if (!esObjeto(f)) return no(`El ${n} no es un objeto.`)
    const ajeno = Object.keys(f).find((k) => !CAMPOS_FALLO.includes(k))
    if (ajeno) return no(`Campo desconocido en el ${n}: ${ajeno}.`)
    if (typeof f.huella !== 'string' || !/^[0-9a-f]{16}$/.test(f.huella)) return no(`La huella del ${n} no son 16 cifras hexadecimales.`)
    if (!PROCESOS.includes(f.proceso as Proceso)) return no(`Proceso desconocido en el ${n}.`)
    if (!TIPOS.includes(f.tipo as Tipo)) return no(`Tipo desconocido en el ${n}.`)
    if (typeof f.mensaje !== 'string' || f.mensaje.length > MAXIMO_MENSAJE) return no(`El mensaje del ${n} tiene que ser un texto de ${MAXIMO_MENSAJE} caracteres como mucho.`)
    // En el panel el mensaje es el título del fallo: en una línea y sin nada que no se vea.
    const mensaje = lineaLimpia(f.mensaje, MAXIMO_MENSAJE)
    if (!mensaje) return no(`El mensaje del ${n} está vacío.`)
    if (f.pila !== undefined && (typeof f.pila !== 'string' || f.pila.length > MAXIMO_PILA)) return no(`La pila del ${n} tiene que ser un texto de ${MAXIMO_PILA} caracteres como mucho.`)
    if (!Number.isSafeInteger(f.veces) || (f.veces as number) < 1 || (f.veces as number) > MAXIMO_VECES) return no(`Las veces del ${n} van de 1 a ${MAXIMO_VECES}.`)
    const primera = fecha(f.primera), ultima = fecha(f.ultima)
    if (Number.isNaN(primera) || Number.isNaN(ultima)) return no(`Las fechas del ${n} no se leen (ISO 8601).`)
    if (primera > ultima) return no(`En el ${n}, la primera vez es después de la última.`)
    if (f.tras_actualizar !== undefined && typeof f.tras_actualizar !== 'boolean') return no(`tras_actualizar del ${n} es sí o no (true o false).`)
    fallos.push({
      huella: f.huella, proceso: f.proceso as Proceso, tipo: f.tipo as Tipo, mensaje, pila: textoLargoLimpio(f.pila ?? '', MAXIMO_PILA),
      veces: f.veces as number, primera: Math.min(primera, ahora), ultima: Math.min(ultima, ahora), tras_actualizar: f.tras_actualizar === true,
    })
  }
  return { ok: true, informe: { producto: d.producto as Producto, version: d.version, sistema: d.sistema as string, fallos } }
}

export type Recibidos = { recibidos: number; frenadas: (Version & { conFallos: number; activas: number })[] }

/** Guarda un informe: suma las veces de lo que ya se había visto en esa instalación y versión, reabre un fallo resuelto
 *  que vuelve en una versión más nueva y, si toca, frena la tirada. Todo o nada. */
export function recibirFallos(ctx: Ctx, inf: Informe, quien: { instalacion: string; usuario: string | null }): Recibidos {
  const ahora = ctx.ahora()
  return enTransaccion(ctx.db, () => {
    for (const f of inf.fallos) {
      ejecutar(ctx.db, `insert into fallos (huella, producto, version, instalacion, usuario_id, sistema, proceso, tipo, mensaje, pila, veces, primera, ultima, tras_actualizar, recibido_en)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict (huella, producto, version, instalacion) do update set
          veces = min(fallos.veces + excluded.veces, 1000000000), primera = min(fallos.primera, excluded.primera), ultima = max(fallos.ultima, excluded.ultima),
          mensaje = excluded.mensaje, pila = excluded.pila, sistema = excluded.sistema, proceso = excluded.proceso, tipo = excluded.tipo,
          usuario_id = coalesce(excluded.usuario_id, fallos.usuario_id), tras_actualizar = max(fallos.tras_actualizar, excluded.tras_actualizar),
          recibido_en = excluded.recibido_en`,
      f.huella, inf.producto, inf.version, quien.instalacion, quien.usuario, inf.sistema, f.proceso, f.tipo, f.mensaje, f.pila, f.veces,
      f.primera, f.ultima, f.tras_actualizar ? 1 : 0, ahora)
      ejecutar(ctx.db, `insert into fallos_estado (huella, estado, cambiado_en) values (?, 'nuevo', ?) on conflict (huella) do nothing`, f.huella, ahora)
      const e = uno<{ estado: string; version_resuelta: string | null }>(ctx.db, 'select estado, version_resuelta from fallos_estado where huella = ?', f.huella)
      if (e?.estado === 'resuelto' && e.version_resuelta && compararSemver(inf.version, e.version_resuelta) > 0) {
        ejecutar(ctx.db, `update fallos_estado set estado = 'nuevo', version_resuelta = null, cambiado_en = ? where huella = ?`, ahora, f.huella)
      }
    }
    const grave = inf.fallos.some((f) => GRAVES.tipos.includes(f.tipo) && GRAVES.procesos.includes(f.proceso))
    return { recibidos: inf.fallos.length, frenadas: grave ? frenarSiToca(ctx, inf.producto, inf.version) : [] }
  })
}

const enLista = (xs: readonly string[]) => xs.map(() => '?').join(', ')
const condicionGrave = `tipo in (${enLista(GRAVES.tipos)}) and proceso in (${enLista(GRAVES.procesos)})`

/** Cuántas instalaciones con la versión han tenido fallos graves en 48 h, y cuántas hay activas en ella: las que
 *  preguntaron por actualizaciones con esa versión en 7 días, más las que cayeron sin llegar a preguntar. */
export function saludDe(ctx: Ctx, producto: string, version: string): { conFallos: number; activas: number } {
  const ahora = ctx.ahora()
  const desde = ahora - VENTANA_FRENO_MS
  const conFallos = Number(uno<{ n: number }>(ctx.db, `select count(distinct instalacion) n from fallos where producto = ? and version = ? and recibido_en >= ? and ${condicionGrave}`,
    producto, version, desde, ...GRAVES.tipos, ...GRAVES.procesos)?.n ?? 0)
  const activas = Number(uno<{ n: number }>(ctx.db, `select count(*) n from (
      select id from instalaciones where producto = ? and version = ? and ultima_vez >= ?
      union select instalacion from fallos where producto = ? and version = ? and recibido_en >= ? and ${condicionGrave})`,
  producto, version, ahora - VENTANA_ACTIVAS_MS, producto, version, desde, ...GRAVES.tipos, ...GRAVES.procesos)?.n ?? 0)
  return { conFallos, activas }
}

/** Detiene las tiradas de esa versión que están saliendo si los fallos graves pasan del freno. Devuelve las frenadas. */
export function frenarSiToca(ctx: Ctx, producto: string, version: string): Recibidos['frenadas'] {
  const { minimo, porcentaje } = ctx.config.freno
  if (minimo < 1) return []
  const saliendo = todos<Version>(ctx.db, `select * from versiones where producto = ? and version = ? and estado = 'saliendo'`, producto, version)
  if (!saliendo.length) return []
  const { conFallos, activas } = saludDe(ctx, producto, version)
  if (conFallos < minimo || conFallos * 100 < porcentaje * activas) return []
  const frenadas: Recibidos['frenadas'] = []
  for (const v of saliendo) {
    if (!Number(ejecutar(ctx.db, `update versiones set estado = 'detenida' where id = ? and estado = 'saliendo'`, v.id).changes)) continue
    anotar(ctx, 'version_frenada', { actor: ACTOR_FRENO, datos: { id: v.id, version: v.version, canal: v.canal, porcentaje: v.porcentaje, con_fallos: conFallos, activas } })
    frenadas.push({ ...v, estado: 'detenida', conFallos, activas })
  }
  return frenadas
}

// ——— Lo que ve el creador ———

export type EstadoFallo = 'nuevo' | 'visto' | 'resuelto'
export const ESTADOS: readonly EstadoFallo[] = ['nuevo', 'visto', 'resuelto']

export type Grupo = {
  huella: string; estado: EstadoFallo; proceso: Proceso; tipo: Tipo; mensaje: string; pila: string
  veces: number; instalaciones: number; versiones: string[]; sistemas: string[]; productos: string[]
  primera: number; ultima: number; tras_actualizar: number
}

/** Los fallos agrupados por huella: lo nuevo primero, y dentro, lo último que llegó. El mensaje, la pila, el proceso y
 *  el tipo son los del informe más reciente. Nada que diga de qué instalación o de quién es. */
export function agrupados(ctx: Ctx, limite = 200): Grupo[] {
  const filas = todos<Omit<Grupo, 'versiones' | 'sistemas' | 'productos'> & { versiones: string; sistemas: string; productos: string }>(ctx.db, `
    select f.huella, coalesce(e.estado, 'nuevo') estado, sum(f.veces) veces, count(distinct f.instalacion) instalaciones,
      group_concat(distinct f.version) versiones, group_concat(distinct f.sistema) sistemas, group_concat(distinct f.producto) productos,
      min(f.primera) primera, max(f.ultima) ultima, sum(f.tras_actualizar) tras_actualizar,
      (select g.mensaje from fallos g where g.huella = f.huella order by g.recibido_en desc, g.rowid desc limit 1) mensaje,
      (select g.pila from fallos g where g.huella = f.huella order by g.recibido_en desc, g.rowid desc limit 1) pila,
      (select g.proceso from fallos g where g.huella = f.huella order by g.recibido_en desc, g.rowid desc limit 1) proceso,
      (select g.tipo from fallos g where g.huella = f.huella order by g.recibido_en desc, g.rowid desc limit 1) tipo
    from fallos f left join fallos_estado e on e.huella = f.huella
    group by f.huella
    order by (coalesce(e.estado, 'nuevo') = 'nuevo') desc, max(f.recibido_en) desc
    limit ?`, limite)
  const lista = (s: string | null) => (s ? s.split(',') : [])
  return filas.map((x) => ({
    ...x, versiones: lista(x.versiones).sort((a, b) => compararSemver(b, a)), sistemas: lista(x.sistemas).sort(), productos: lista(x.productos).sort(),
  }))
}

/** Visto, resuelto o de vuelta a nuevo. Al resolverlo se apunta la versión más nueva en la que se vio: si vuelve en
 *  una posterior, se reabre solo. */
export function marcar(ctx: Ctx, huella: string, estado: EstadoFallo): boolean {
  if (!/^[0-9a-f]{16}$/.test(huella) || !ESTADOS.includes(estado)) return false
  const versiones = todos<{ version: string }>(ctx.db, 'select distinct version from fallos where huella = ?', huella).map((x) => x.version)
  if (!versiones.length) return false
  const ultima = versiones.sort((a, b) => compararSemver(b, a))[0]
  return Number(ejecutar(ctx.db, `insert into fallos_estado (huella, estado, version_resuelta, cambiado_en) values (?, ?, ?, ?)
    on conflict (huella) do update set estado = excluded.estado, version_resuelta = excluded.version_resuelta, cambiado_en = excluded.cambiado_en`,
  huella, estado, estado === 'resuelto' ? ultima : null, ctx.ahora()).changes) === 1
}

/** Cuántos fallos distintos nadie ha mirado todavía. */
export const fallosNuevos = (ctx: Ctx) => Number(uno<{ n: number }>(ctx.db,
  `select count(distinct f.huella) n from fallos f left join fallos_estado e on e.huella = f.huella where coalesce(e.estado, 'nuevo') = 'nuevo'`)?.n ?? 0)

export type FalloGuardado = { huella: string; producto: string; version: string; sistema: string; proceso: Proceso; tipo: Tipo; mensaje: string; pila: string; veces: number; primera: number; ultima: number; tras_actualizar: number; recibido_en: number }

/** Los fallos que llegaron con la cuenta de una persona (para que se los pueda llevar con sus datos). */
export const fallosDe = (ctx: Ctx, usuario: string) =>
  todos<FalloGuardado>(ctx.db, 'select huella, producto, version, sistema, proceso, tipo, mensaje, pila, veces, primera, ultima, tras_actualizar, recibido_en from fallos where usuario_id = ? order by ultima desc', usuario)
