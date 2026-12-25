#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
// La línea de órdenes del Faro. Lo que no se hace por la web (nombrar al creador la primera vez, una llave de
// publicar para la CI, rotar la llave de los tokens) se hace aquí, en el servidor, con la configuración del entorno.
import { inspect, parseArgs } from 'node:util'
import { serve } from '@hono/node-server'
import { crearApp, crearContexto } from './app.ts'
import { avisosDe, leerConfig, type Config } from './config.ts'
import type { Ctx } from './contexto.ts'
import { accesosDe, quitarAccesos, type Quitado } from './cuentas/accesos.ts'
import { crearLlave } from './cuentas/llaves-api.ts'
import { NOMBRES, type ProveedorId } from './cuentas/proveedores.ts'
import { ACTOR_LINEA, anotar, cuentasTocadasPor } from './cuentas/registro.ts'
import { asegurarLlave, rotarLlave } from './cuentas/tokens.ts'
import { cambiarEstado, cambiarPapel, comoSeGuarda, crearCreador, creadores, normalizarCorreo, PAPELES, porCorreo, type Cortado, type Papel, type Usuario } from './cuentas/usuarios.ts'
import { uno } from './db/base.ts'
import { carteroSmtp, cartas, servidorDe, sinSecretos } from './cuentas/cartero.ts'
import { hacerCopia } from './copia.ts'
import { limpiar } from './mantenimiento.ts'
import { desescapar, opcion, t, type Linea } from './terminal.ts'

// Todo lo que sale por la terminal pasa por aquí, y solo una `Linea`: la hace `t`, que escapa cada valor (los correos,
// los nombres de passkeys y de llaves, los proveedores y las IPs vienen de la base; las opciones, de lo que se escribió).
// Lo invisible sale escrito (\u{9b}) y las órdenes que se proponen se pegan sin que la terminal ejecute nada de ellas.
const decir = (...lineas: Linea[]) => console.log(lineas.join('\n'))
const avisar = (...lineas: Linea[]) => console.error(lineas.join('\n'))
const fallar = (...lineas: Linea[]): never => {
  avisar(...lineas)
  process.exit(1)
}
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** Un objeto como lo enseña Node (sin colores), línea a línea. */
const lineasDe = (valor: unknown) => inspect(valor).split('\n').map((l) => t`${l}`)

const AYUDA = t`El Faro de Esme

  faro iniciar                                  arranca el servidor (FARO_URL, FARO_DATOS, FARO_PUERTO…)
  faro crear-creador --correo <c> [--nombre <n>] nombra al creador (la primera vez, o si pierde el acceso). Si la cuenta
                                                estaba suspendida y tiene passkeys o cuentas enlazadas, pide elegir:
                                                --quitar-accesos (las borra) o --conservar-accesos (las deja)
  faro quitar-creador --correo <c>              quita a un creador: pasa a usuario y se suspende (como con suspender)
  faro suspender --correo <c>                   suspende una cuenta (también la de un creador): cierra sus sesiones y
                                                revoca sus llaves de publicar y sus invitaciones sin usar
  faro quitar-accesos --correo <c>              borra las passkeys y las cuentas enlazadas (Google, Apple, GitHub) de
                                                una cuenta y cierra sus sesiones: para entrar le queda el código del correo.
                                                Revoca también las llaves de publicar y las invitaciones sin usar que hizo
                                                desde el panel (las de la línea de órdenes se quedan). No la suspende
  faro papel --correo <c> --papel <p>           cambia el papel de alguien (${PAPELES.filter((p) => p !== 'creador').join(', ')})
  faro llave-publicar --nombre <n>              una llave para publicar versiones (se enseña una vez)
  faro rotar-llave [--comprometida]             llave nueva para los tokens de la app (la vieja deja de valer en 10 minutos;
                                                con --comprometida, al momento)
  faro limpiar                                  borra lo caducado (también se hace solo cada hora)
  faro copia --a <carpeta> [--sin-ficheros]     copia de seguridad en marcha (base sin la llave privada de los tokens,
                                                secreto, llaves de versiones, instaladores)
  faro comprobar                                dice cómo está configurado, sin enseñar secretos
  faro probar-correo --correo <c>               manda un correo de prueba con el SMTP de la configuración (sin abrir
                                                la base) y dice si salió; si no, por qué, sin enseñar la contraseña
  faro comprobar --solo-config                  dice solo si la configuración vale, sin abrir la base (lo usa
                                                desplegar.sh con el código nuevo antes de ponerlo)

  Lo invisible o de control que traiga un correo o un nombre sale escrito, como \\u{202e}. Un correo escrito así
  también vale en --correo: es como se encuentra una cuenta de antes cuyo correo hoy no se aceptaría.
`

const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/** Cuántas sesiones tiene abiertas una cuenta (web y Esme conectadas), para decir cuántas se cierran. */
const abiertas = (ctx: Ctx, usuario: string) =>
  Number(uno<{ n: number }>(ctx.db, 'select count(*) as n from sesiones where usuario_id = ? and revocada_en is null', usuario)?.n ?? 0)

/** Cuenta lo que se cortó al suspender (llaves e invitaciones sin usar) y lo que ya no se puede deshacer desde aquí: lo
 *  que sigue dejando entrar en esa cuenta (passkeys, cuentas enlazadas) y las cuentas que tocó (esas hay que mirarlas
 *  una a una). */
function contarCortado(ctx: Ctx, u: Usuario, cortado: Cortado) {
  if (cortado.llaves.length) decir(t`Llaves de publicar revocadas: ${cortado.llaves.map((l) => `«${l.nombre}» (${l.id})`).join(', ')}.`)
  if (cortado.invitaciones.length) decir(t`Invitaciones sin usar anuladas: ${cortado.invitaciones.map((i) => `${i.correo} (${i.papel})`).join(', ')}.`)
  contarAccesos(ctx, u, { orden: true })
  contarCuentasTocadas(ctx, u.id)
}

/** Si a esa cuenta le puede llegar el código para entrar: solo si su correo se aceptaría hoy. A una de antes con uno que
 *  ya no vale (caracteres de control o invisibles) no se le puede pedir: entra solo con sus passkeys o cuentas enlazadas. */
const recibeCodigos = (correo: string) => normalizarCorreo(correo) === correo
const SIN_CODIGOS = 'su correo no se aceptaría hoy y no le llegan códigos'

const dia = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const desde = (ip: string | null) => (ip ? ` desde la IP ${ip}` : '')
const proveedor = (p: string) => NOMBRES[p as ProveedorId] ?? p

/** Lo que deja entrar en esa cuenta sin un código al correo (sus passkeys y cuentas enlazadas) y sus últimos cambios de
 *  correo: quien robó la sesión pudo dejarse cualquiera de las tres cosas. Con `orden`, dice cómo quitarlas. */
function contarAccesos(ctx: Ctx, u: Usuario, o: { orden: boolean }) {
  const a = accesosDe(ctx, u.id)
  if (a.passkeys.length) {
    decir(t`\nPasskeys de esta cuenta (con una se entra sin correo ni código):`)
    for (const p of a.passkeys) decir(t`  «${p.nombre}», añadida el ${dia(p.creada_en)}${desde(p.ip)}${p.usada_en ? `, usada por última vez el ${dia(p.usada_en)}` : ', sin usar'}`)
  }
  if (a.identidades.length) {
    decir(t`\nCuentas enlazadas (con una se entra sin correo ni código):`)
    for (const i of a.identidades) decir(t`  ${proveedor(i.proveedor)}${i.correo ? ` (${i.correo})` : ''}, enlazada el ${dia(i.creada_en)}${desde(i.ip)}`)
  }
  if (o.orden && a.passkeys.length + a.identidades.length) {
    decir(t`Siguen ahí aunque la cuenta esté suspendida: si se reactiva, vuelven a dejar entrar. Si alguna no es tuya, quítalas todas (${recibeCodigos(u.correo) ? 'para entrar le quedará el código del correo' : `ojo: ${SIN_CODIGOS}, así que sin ellas nadie podrá entrar en esta cuenta`}):`)
    decir(t`  faro quitar-accesos ${opcion('correo', u.correo)}`)
  }
  if (a.correos.length) {
    decir(t`\nCambios de correo de esta cuenta (los más nuevos primero):`)
    for (const c of a.correos) decir(t`  ${dia(c.creado_en)}: ${c.de && c.a ? `de ${c.de} a ${c.a}` : 'cambió el correo'}${c.ip ? `, desde la IP ${c.ip}` : ''}`)
    if (a.correosMas) decir(t`  y ${cuantos(a.correosMas, 'cambio más', 'cambios más')}: míralos en /panel/registro`)
    decir(recibeCodigos(u.correo)
      ? t`El código para entrar llega hoy a ${u.correo}. Si ese correo no es tuyo, quien lo tenga puede entrar: no reactives la cuenta.`
      : t`Hoy tiene ${u.correo}: ${SIN_CODIGOS}. Si ese cambio no lo hiciste tú, no reactives la cuenta.`)
  }
}

/** Lo que se quitó con quitar-accesos (o con crear-creador --quitar-accesos): las passkeys y cuentas enlazadas, las
 *  sesiones, y lo que esa cuenta dejó hecho (llaves de publicar, invitaciones sin usar). */
function decirQuitado(correo: string, q: Quitado) {
  const partes = [
    ...(q.passkeys.length ? [`${cuantos(q.passkeys.length, 'passkey', 'passkeys')} (${q.passkeys.map((n) => `«${n}»`).join(', ')})`] : []),
    ...(q.identidades.length ? [`${cuantos(q.identidades.length, 'cuenta enlazada', 'cuentas enlazadas')} (${q.identidades.map((i) => `${proveedor(i.proveedor)}${i.correo ? ` de ${i.correo}` : ''}`).join(', ')})`] : []),
  ]
  decir(partes.length
    ? t`${correo}: ${q.passkeys.length + q.identidades.length === 1 ? 'se quitó' : 'se quitaron'} ${partes.join(' y ')}.`
    : t`${correo} no tenía passkeys ni cuentas enlazadas.`)
  decir(t`${q.sesiones ? `Se ${q.sesiones === 1 ? 'cerró 1 sesión' : `cerraron ${q.sesiones} sesiones`} (web y Esme conectadas).` : 'No tenía sesiones abiertas.'} ${recibeCodigos(correo) ? `Para entrar le queda el código que llega a ${correo}.` : `Ojo: ${SIN_CODIGOS}, así que ya no puede entrar nadie en esta cuenta.`}`)
  if (q.llaves.length) decir(t`Llaves de publicar revocadas: ${q.llaves.map((l) => `«${l.nombre}» (${l.id})`).join(', ')}. Si alguna era tuya (la de tu CI), crea otra: faro llave-publicar --nombre <nombre>`)
  if (q.invitaciones.length) decir(t`Invitaciones sin usar anuladas: ${q.invitaciones.map((i) => `${i.correo} (${i.papel})`).join(', ')}. Si alguna era tuya, invita otra vez desde el panel.`)
}

/** Lo que se escribió en --correo, en las dos formas en que se busca, y con lo invisible que la terminal enseña escrito
 *  (\u{9b}) vuelto a su carácter: tal cual (lo que llevan las órdenes que se proponen: pegadas, encuentran su cuenta
 *  siempre) y como se guarda (minúsculas, sin espacios a los lados). Así una cuenta de antes cuyo correo hoy no valdría
 *  se encuentra con su correo copiado del panel o con lo que enseña la terminal. Solo para encontrar: una cuenta nueva
 *  pide un correo válido (normalizarCorreo). */
const formas = (escrito: string) => [desescapar(escrito.trim()), desescapar(comoSeGuarda(escrito))] as const
const porEscrito = (ctx: Ctx, escrito: string) => formas(escrito).map((c) => porCorreo(ctx, c)).find((u) => u)

/** La cuenta de ese correo. Si no hay ninguna pero ese correo fue el de una cuenta que lo cambió (quien robó la sesión
 *  pudo hacerlo), dice cuál es hoy y la orden con su correo de ahora. */
function cuentaDe(ctx: Ctx, orden: string, escrito: string): Usuario {
  const u = porEscrito(ctx, escrito)
  if (u) return u
  const [tal, correo] = formas(escrito)
  const fue = uno<{ correo: string; creado_en: number }>(ctx.db, `select u.correo, r.creado_en from registro r join usuarios u on u.id = r.usuario_id
    where r.evento = 'correo_cambiado' and json_extract(r.datos, '$.de') in (?, ?) order by r.id desc limit 1`, tal, correo)
  if (fue) return fallar(t`No hay nadie con el correo ${correo}, pero fue el de una cuenta que lo cambió el ${dia(fue.creado_en)} y hoy es ${fue.correo}. Si es esa: faro ${orden} ${opcion('correo', fue.correo)}`)
  return fallar(t`No hay nadie con el correo ${correo}.`)
}

/** Lo que esa cuenta hizo a otras (cambios desde el panel e invitaciones que alguien aceptó): no se deshace solo (pudo
 *  ser legítimo), pero se nombra cada cuenta, cómo está hoy y la orden que la devuelve a su sitio. Salen todas las
 *  cuentas; de cada una, solo sus últimos cambios. */
function contarCuentasTocadas(ctx: Ctx, usuario: string) {
  const cuentas = cuentasTocadasPor(ctx, usuario)
  if (!cuentas.length) return
  decir(t`\nCuentas que tocó esta cuenta: las que cambió desde el panel y las que entraron con sus invitaciones. Primero las que hoy tienen más que una cuenta normal. Si algo no lo hiciste tú, deshazlo:`)
  for (const c of cuentas) {
    decir(t`  ${c.correo} (hoy: ${c.papel}, plan ${c.plan}, ${c.estado})`)
    for (const x of c.detalle) {
      const d = JSON.parse(x.datos) as { papel?: string; plan?: string; estado?: string }
      const que = x.evento === 'invitacion_usada' ? `entró con una invitación suya, como ${d.papel}`
        : x.evento === 'papel_cambiado' ? `papel → ${d.papel}` : x.evento === 'plan_cambiado' ? `plan → ${d.plan}` : `estado → ${d.estado}`
      decir(t`    ${dia(x.cuando)}: ${que}`)
    }
    if (c.total > c.detalle.length) decir(t`    y ${cuantos(c.total - c.detalle.length, 'cambio más', 'cambios más')}: míralos en /panel/registro`)
    if (c.papel !== 'usuario' && c.papel !== 'creador') decir(t`    para quitarle el papel: faro papel ${opcion('correo', c.correo)} --papel usuario`)
    if (c.estado === 'activa' && (c.reactivada || c.invitada || c.papel !== 'usuario')) decir(t`    para sacarla: faro suspender ${opcion('correo', c.correo)}`)
    if (c.estado === 'suspendida' && c.suspendida) decir(t`    si era de confianza, reactívala desde el panel, en Personas`)
  }
}

function contexto(): { config: Config; ctx: Ctx } {
  let config: Config
  try { config = leerConfig(process.env) } catch (e) { return fallar(t`La configuración no vale: ${mensaje(e)}`) }
  // Lo que impide abrir la carpeta de datos (un secreto que no vale, una base que no se abre) se dice sin más: es para
  // quien restaura o configura, no un fallo del programa.
  try { return { config, ctx: crearContexto(config) } } catch (e) { return fallar(t`El Faro no puede abrir su carpeta de datos (${config.datos}): ${mensaje(e)}`) }
}

function iniciar() {
  const { config, ctx } = contexto()
  // Con qué se firman los tokens: si no hay llave (la primera vez, o una copia restaurada, que no lleva la privada), otra.
  asegurarLlave(ctx)
  const app = crearApp(ctx)
  // Detrás de Caddy, escucha solo en local; FARO_HOST=0.0.0.0 para una red privada.
  const hostname = process.env.FARO_HOST ?? '127.0.0.1'
  const servidor = serve({ fetch: app.fetch, port: config.puerto, hostname }, (info) => {
    const si = (x: unknown) => (x ? 'sí' : 'no')
    decir(t`[faro] ${config.url} · escuchando en ${hostname}:${info.port} · correo: ${config.correo.modo} · Google: ${si(config.google)} · Apple: ${si(config.apple)} · GitHub: ${si(config.github)} · llaves de versiones: ${config.llavesVersiones.length}`)
    for (const aviso of avisosDe(config)) avisar(t`[faro] ${aviso}`)
  })
  const limpieza = () => {
    try {
      const r = limpiar(ctx)
      const total = Object.values(r).reduce((a, b) => a + b, 0)
      if (total) decir(t`[faro] limpieza: ${Object.entries(r).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ')}`)
    } catch (e) { avisar(t`[faro] la limpieza falló: ${mensaje(e)}`) }
  }
  limpieza()
  const reloj = setInterval(limpieza, 3_600_000)
  reloj.unref()
  let cerrando = false
  const cerrar = (senal: string) => {
    if (cerrando) return
    cerrando = true
    decir(t`[faro] ${senal}: cierro`)
    clearInterval(reloj)
    // Deja terminar lo que está en marcha (una subida, una descarga) hasta 10 s; luego cierra la base y sale.
    const tope = setTimeout(() => { ctx.db.close(); process.exit(0) }, 10_000)
    tope.unref()
    servidor.close(() => { ctx.db.close(); process.exit(0) })
  }
  process.on('SIGTERM', () => cerrar('SIGTERM'))
  process.on('SIGINT', () => cerrar('SIGINT'))
}

const leerOpciones = (args: string[]) => parseArgs({ args, options: { correo: { type: 'string' }, nombre: { type: 'string' }, papel: { type: 'string' }, a: { type: 'string' }, 'sin-ficheros': { type: 'boolean' }, comprometida: { type: 'boolean' }, 'quitar-accesos': { type: 'boolean' }, 'conservar-accesos': { type: 'boolean' }, 'solo-config': { type: 'boolean' } }, strict: true }).values

function main(argv: string[]) {
  const [orden, ...resto] = argv
  let o: ReturnType<typeof leerOpciones>
  // Una opción que no existe o sin su valor: se dice (con lo que se escribió, escapado) en vez de acabar en una traza.
  try { o = leerOpciones(resto) } catch (e) { return fallar(...mensaje(e).split('\n').map((l) => t`${l}`), t`Las órdenes y sus opciones: faro ayuda`) }
  switch (orden) {
    case 'iniciar':
      return iniciar()
    case 'crear-creador': {
      if (!o.correo) return fallar(t`Falta --correo.`)
      if (o['quitar-accesos'] && o['conservar-accesos']) return fallar(t`Elige una: --quitar-accesos o --conservar-accesos.`)
      const { ctx } = contexto()
      // Una cuenta que ya existe se encuentra aunque su correo sea de antes y hoy no valdría; una nueva pide uno válido.
      const antes = porEscrito(ctx, o.correo)
      const correo = antes?.correo ?? normalizarCorreo(o.correo) ?? fallar(t`Ese correo no es válido: ${o.correo}`)
      // Una cuenta suspendida (un creador robado al que se sacó) puede tener las passkeys o las cuentas enlazadas que se
      // dejó quien la robó. Reactivarla las vuelve a abrir, así que primero se elige qué hacer con ellas.
      if (antes) {
        const a = accesosDe(ctx, antes.id)
        if (o['quitar-accesos']) decirQuitado(antes.correo, quitarAccesos(ctx, antes.id, ACTOR_LINEA, ACTOR_LINEA))
        else if (antes.estado === 'suspendida' && a.passkeys.length + a.identidades.length > 0 && !o['conservar-accesos']) {
          decir(t`${antes.correo} está suspendida y tiene passkeys o cuentas enlazadas: si la reactivas, vuelven a dejar entrar a quien las añadió.`)
          contarAccesos(ctx, antes, { orden: false })
          decir(t`\nElige qué hacer con ellas:`)
          decir(t`  faro crear-creador ${opcion('correo', antes.correo)} --quitar-accesos      # las borra y sigue (para entrar queda el código del correo)`)
          decir(t`  faro crear-creador ${opcion('correo', antes.correo)} --conservar-accesos   # sigue y las deja (solo si todas son tuyas)`)
          avisar(t`No se ha cambiado nada: elige una de las dos.`)
          process.exitCode = 1
          return ctx.db.close()
        }
      }
      const u = crearCreador(ctx, correo, o.nombre ?? '')
      decir(recibeCodigos(u.correo)
        ? t`Creador: ${u.correo} (${u.id}). Entra en ${ctx.config.url}/entrar con ese correo.`
        : t`Creador: ${u.correo} (${u.id}). Ojo: ${SIN_CODIGOS}. Entra solo con sus passkeys o cuentas enlazadas, si le queda alguna.`)
      // Si había otro creador (un correo que ya no es tuyo, o que te quitaron), sigue teniendo el panel entero.
      const otros = creadores(ctx).filter((x) => x.id !== u.id)
      if (otros.length) {
        decir(t`\nOjo: ${otros.length === 1 ? 'hay otro creador' : `hay otros ${otros.length} creadores`}, con el panel entero y sus sesiones abiertas:`)
        for (const x of otros) decir(t`  ${x.correo}${x.estado === 'suspendida' ? ' (suspendida)' : ''}`)
        decir(t`Si alguno ya no es tuyo, quítalo (pasa a usuario, se suspende y se cierran sus sesiones):`)
        for (const x of otros) decir(t`  faro quitar-creador ${opcion('correo', x.correo)}`)
      }
      return ctx.db.close()
    }
    case 'quitar-creador': {
      if (!o.correo) return fallar(t`Falta --correo.`)
      const { ctx } = contexto()
      const u = cuentaDe(ctx, 'quitar-creador', o.correo)
      if (u.papel !== 'creador') return fallar(t`${u.correo} no es creador (es ${u.papel}). Para suspender su cuenta: faro suspender ${opcion('correo', u.correo)}`)
      if (!creadores(ctx).some((x) => x.id !== u.id && x.estado === 'activa')) {
        return fallar(t`${u.correo} es el único creador activo: si lo quitas, nadie tendría el panel. Nombra antes otro con faro crear-creador --correo <tu correo nuevo>, o suspéndelo con faro suspender ${opcion('correo', u.correo)}.`)
      }
      const cerradas = abiertas(ctx, u.id)
      cambiarPapel(ctx, u.id, 'usuario', ACTOR_LINEA, ACTOR_LINEA)
      const cortado = cambiarEstado(ctx, u.id, 'suspendida', ACTOR_LINEA, ACTOR_LINEA)
      decir(t`${u.correo} ya no es creador: ahora es usuario, su cuenta está suspendida y se ${cerradas === 1 ? 'cerró 1 sesión' : `cerraron ${cerradas} sesiones`} (web y Esme conectadas).`)
      contarCortado(ctx, u, cortado)
      const a = accesosDe(ctx, u.id)
      decir(t`\nSi solo cambiabas de correo y esa cuenta sigue siendo tuya, reactívala desde el panel, en Personas${a.passkeys.length + a.identidades.length ? ' (antes, si alguna de sus passkeys o cuentas enlazadas no es tuya, faro quitar-accesos)' : ''}.`)
      return ctx.db.close()
    }
    case 'suspender': {
      if (!o.correo) return fallar(t`Falta --correo.`)
      const { ctx } = contexto()
      const u = cuentaDe(ctx, 'suspender', o.correo)
      const cerradas = abiertas(ctx, u.id)
      const cortado = cambiarEstado(ctx, u.id, 'suspendida', ACTOR_LINEA, ACTOR_LINEA)
      decir(t`${u.correo}: cuenta suspendida. Se ${cerradas === 1 ? 'cerró 1 sesión' : `cerraron ${cerradas} sesiones`} (web y Esme conectadas) y no puede volver a entrar.`)
      contarCortado(ctx, u, cortado)
      if (u.papel === 'creador' && !creadores(ctx).some((x) => x.estado === 'activa')) {
        decir(t`Era el único creador activo: nadie tiene ahora el panel. Para volver a tener uno: faro crear-creador --correo <correo>`)
      }
      return ctx.db.close()
    }
    case 'quitar-accesos': {
      if (!o.correo) return fallar(t`Falta --correo.`)
      const { ctx } = contexto()
      const u = cuentaDe(ctx, 'quitar-accesos', o.correo)
      decirQuitado(u.correo, quitarAccesos(ctx, u.id, ACTOR_LINEA, ACTOR_LINEA))
      return ctx.db.close()
    }
    case 'papel': {
      if (!o.correo) return fallar(t`Falta --correo.`)
      if (!PAPELES.includes(o.papel as Papel) || o.papel === 'creador') return fallar(t`--papel tiene que ser uno de: ${PAPELES.filter((p) => p !== 'creador').join(', ')}. Para el creador, crear-creador.`)
      const { ctx } = contexto()
      const u = cuentaDe(ctx, 'papel', o.correo)
      if (u.papel === 'creador') return fallar(t`Esa cuenta es la del creador: su papel no se cambia desde aquí. Para quitarlo: faro quitar-creador ${opcion('correo', u.correo)}`)
      cambiarPapel(ctx, u.id, o.papel as Papel, ACTOR_LINEA, ACTOR_LINEA)
      decir(t`${u.correo}: ${u.papel} → ${o.papel}`)
      return ctx.db.close()
    }
    case 'llave-publicar': {
      const nombre = (o.nombre ?? '').trim()
      if (!nombre) return fallar(t`Falta --nombre (para saber luego qué la usa: «CI de GitHub», «portátil»…).`)
      const { ctx } = contexto()
      const { id, llave } = crearLlave(ctx, nombre.slice(0, 60), null, ACTOR_LINEA, ACTOR_LINEA)
      decir(t`Llave «${nombre}» (${id}). Guárdala ahora: no se vuelve a enseñar.\n\n${llave}\n`)
      return ctx.db.close()
    }
    case 'rotar-llave': {
      const { ctx } = contexto()
      const comprometida = !!o.comprometida
      const l = rotarLlave(ctx, { comprometida })
      anotar(ctx, 'llave_jwt_rotada', { datos: { kid: l.kid, comprometida }, actor: ACTOR_LINEA, ip: ACTOR_LINEA })
      decir(comprometida
        ? t`Llave nueva de los tokens: ${l.kid}. La anterior se ha borrado: sus tokens ya no valen. Las Esmes conectadas piden otro con su refresco, sin que nadie haga nada.`
        : t`Llave nueva de los tokens: ${l.kid}. La anterior ya no firma y deja de valer en 10 minutos (lo que vive un token). Si crees que alguien la tiene, usa --comprometida.`)
      return ctx.db.close()
    }
    case 'limpiar': {
      const { ctx } = contexto()
      decir(...lineasDe(limpiar(ctx)))
      return ctx.db.close()
    }
    case 'copia': {
      if (!o.a) return fallar(t`Falta --a <carpeta> (una carpeta nueva o vacía, mejor en otro disco).`)
      const { config, ctx } = contexto()
      return hacerCopia(ctx, o.a, { conFicheros: !o['sin-ficheros'] })
        .then((r) => {
          decir(t`Copia hecha y comprobada en ${r.carpeta}: ${cuantos(r.usuarios, 'cuenta', 'cuentas')}, ${cuantos(r.versiones, 'versión', 'versiones')}, ${cuantos(r.ficheros, 'instalador', 'instaladores')} y ${cuantos(r.llavesVersiones, 'llave de versiones', 'llaves de versiones')} (base sha256 ${r.sha256.slice(0, 16)}…).`)
          // Un Faro sin llaves de versiones vale, pero uno restaurado de esta copia no podrá publicar: que se sepa hoy.
          if (!r.llavesVersiones) avisar(t`Ojo: la copia no lleva llaves de versiones (no hay ninguna en ${config.rutaLlavesVersiones}): un Faro restaurado con ella no podrá publicar versiones hasta que se las pongas.`)
        })
        .catch((e: unknown) => fallar(t`La copia no se hizo: ${mensaje(e)}`))
        .finally(() => ctx.db.close())
    }
    case 'comprobar': {
      if (o['solo-config']) {
        try { leerConfig(process.env) } catch (e) { return fallar(t`La configuración no vale: ${mensaje(e)}`) }
        return decir(t`La configuración vale.`)
      }
      const { config } = contexto()
      decir(...lineasDe({
        url: config.url, rpId: config.rpId, segura: config.segura, datos: config.datos, puerto: config.puerto,
        correo: config.correo.modo, google: !!config.google, apple: !!config.apple, github: !!config.github,
        llavesVersiones: config.llavesVersiones.length, establePublico: config.establePublico, proxyConfiable: config.proxyConfiable,
        freno: config.freno, firmados: config.firmados,
        avisos: avisosDe(config),
      }))
      return
    }
    case 'probar-correo': {
      if (!o.correo) return fallar(t`Falta --correo (a quién se manda el correo de prueba).`)
      let config: Config
      try { config = leerConfig(process.env) } catch (e) { return fallar(t`La configuración no vale: ${mensaje(e)}`) }
      if (config.correo.modo !== 'smtp') return fallar(t`El correo va a la consola (FARO_CORREO=consola): no sale nada que probar. Para mandarlo de verdad, FARO_CORREO=smtp con FARO_SMTP_URL y FARO_REMITENTE.`)
      const destino = normalizarCorreo(o.correo) ?? fallar(t`Ese correo no es válido: ${o.correo}`)
      const { url, remitente } = config.correo
      const servidor = servidorDe(url)
      // El cartero se crea dentro de la promesa: si algo lanza al prepararlo, también pasa por sinSecretos y no sale
      // como una excepción sin recoger, que Node imprime con todas sus propiedades (la URL entera, entre ellas).
      return Promise.resolve()
        .then(() => carteroSmtp(url, remitente).enviar(cartas.prueba(destino, config.url)))
        .then(() => decir(t`Correo de prueba mandado a ${destino} desde ${remitente}, por ${servidor}. Míralo en su bandeja (y en el spam).`))
        .catch((e: unknown) => fallar(t`El correo no salió (${servidor}): ${sinSecretos(mensaje(e), url)}`))
    }
    case undefined: case 'ayuda': case '--help': case '-h':
      return decir(AYUDA)
    default:
      return fallar(t`No conozco «${orden}».`, t``, AYUDA)
  }
}

main(process.argv.slice(2))
