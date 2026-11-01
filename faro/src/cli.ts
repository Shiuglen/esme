#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
// La línea de órdenes del Faro. Lo que no se hace por la web (nombrar al creador la primera vez, una llave de
// publicar para la CI, rotar la llave de los tokens) se hace aquí, en el servidor, con la configuración del entorno.
import { parseArgs } from 'node:util'
import { serve } from '@hono/node-server'
import { crearApp, crearContexto } from './app.ts'
import { avisosDe, leerConfig, type Config } from './config.ts'
import type { Ctx } from './contexto.ts'
import { invitacionesUsadasDe } from './cuentas/invitaciones.ts'
import { crearLlave } from './cuentas/llaves-api.ts'
import { ACTOR_LINEA, anotar, cambiosHechosPor } from './cuentas/registro.ts'
import { asegurarLlave, rotarLlave } from './cuentas/tokens.ts'
import { cambiarEstado, cambiarPapel, crearCreador, creadores, normalizarCorreo, PAPELES, porCorreo, type Cortado, type Papel } from './cuentas/usuarios.ts'
import { uno } from './db/base.ts'
import { hacerCopia } from './copia.ts'
import { limpiar } from './mantenimiento.ts'

const AYUDA = `El Faro de Esme

  faro iniciar                                  arranca el servidor (FARO_URL, FARO_DATOS, FARO_PUERTO…)
  faro crear-creador --correo <c> [--nombre <n>] nombra al creador (la primera vez, o si pierde el acceso)
  faro quitar-creador --correo <c>              quita a un creador: pasa a usuario y se suspende (como con suspender)
  faro suspender --correo <c>                   suspende una cuenta (también la de un creador): cierra sus sesiones y
                                                revoca sus llaves de publicar y sus invitaciones sin usar
  faro papel --correo <c> --papel <p>           cambia el papel de alguien (${PAPELES.filter((p) => p !== 'creador').join(', ')})
  faro llave-publicar --nombre <n>              una llave para publicar versiones (se enseña una vez)
  faro rotar-llave [--comprometida]             llave nueva para los tokens de la app (la vieja deja de valer en 10 minutos;
                                                con --comprometida, al momento)
  faro limpiar                                  borra lo caducado (también se hace solo cada hora)
  faro copia --a <carpeta> [--sin-ficheros]     copia de seguridad en marcha (base sin la llave privada de los tokens,
                                                secreto, llaves de versiones, instaladores)
  faro comprobar                                dice cómo está configurado, sin enseñar secretos
`

const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/** Cuántas sesiones tiene abiertas una cuenta (web y Esme conectadas), para decir cuántas se cierran. */
const abiertas = (ctx: Ctx, usuario: string) =>
  Number(uno<{ n: number }>(ctx.db, 'select count(*) as n from sesiones where usuario_id = ? and revocada_en is null', usuario)?.n ?? 0)

/** Cuenta lo que se cortó al suspender (llaves e invitaciones sin usar) y lo que ya no se puede deshacer desde aquí:
 * las invitaciones que alguien ya aceptó (esas cuentas hay que mirarlas una a una). */
function contarCortado(ctx: Ctx, usuario: string, cortado: Cortado) {
  if (cortado.llaves.length) console.log(`Llaves de publicar revocadas: ${cortado.llaves.map((l) => `«${l.nombre}» (${l.id})`).join(', ')}.`)
  if (cortado.invitaciones.length) console.log(`Invitaciones sin usar anuladas: ${cortado.invitaciones.map((i) => `${i.correo} (${i.papel})`).join(', ')}.`)
  const usadas = invitacionesUsadasDe(ctx, usuario)
  if (usadas.length) {
    console.log(`\nInvitaciones suyas que alguien ya aceptó (las más nuevas primero). Si alguna no la mandaste tú, suspende esa cuenta:`)
    for (const i of usadas) console.log(`  ${i.cuenta ?? i.correo} (entró como ${i.papel}, ${new Date(i.usada_en!).toISOString().slice(0, 10)}): faro suspender --correo ${i.cuenta ?? i.correo}`)
  }
  contarCambios(ctx, usuario)
}

/** Lo que esa cuenta cambió a otras desde el panel: no se deshace solo (pudo ser legítimo), pero se nombra cada cuenta,
 *  cómo está hoy y la orden que la devuelve a su sitio. */
function contarCambios(ctx: Ctx, usuario: string) {
  const cambios = cambiosHechosPor(ctx, usuario)
  if (!cambios.length) return
  const porCuenta = new Map<string, typeof cambios>()
  for (const x of cambios) porCuenta.set(x.correo, [...(porCuenta.get(x.correo) ?? []), x])
  console.log(`\nCambios que hizo esta cuenta a otras personas desde el panel (los más nuevos primero). Si alguno no lo hiciste tú, deshazlo:`)
  for (const [correo, lista] of porCuenta) {
    const hoy = lista[0]
    console.log(`  ${correo} (hoy: ${hoy.papel}, plan ${hoy.plan}, ${hoy.estado})`)
    for (const x of lista) {
      const d = JSON.parse(x.datos) as { papel?: string; plan?: string; estado?: string }
      const que = x.evento === 'papel_cambiado' ? `papel → ${d.papel}` : x.evento === 'plan_cambiado' ? `plan → ${d.plan}` : `estado → ${d.estado}`
      console.log(`    ${new Date(x.creado_en).toISOString().slice(0, 10)}: ${que}`)
    }
    const estados = lista.filter((x) => x.evento === 'estado_cambiado').map((x) => (JSON.parse(x.datos) as { estado?: string }).estado)
    if (hoy.papel !== 'usuario' && hoy.papel !== 'creador') console.log(`    para quitarle el papel: faro papel --correo ${correo} --papel usuario`)
    if (hoy.estado === 'activa' && (estados.includes('activa') || hoy.papel !== 'usuario')) console.log(`    para sacarla: faro suspender --correo ${correo}`)
    if (hoy.estado === 'suspendida' && estados.includes('suspendida')) console.log(`    si era de confianza, reactívala desde el panel, en Personas`)
  }
}

const fallar = (texto: string): never => {
  console.error(texto)
  process.exit(1)
}

function contexto(): { config: Config; ctx: Ctx } {
  let config: Config
  try { config = leerConfig(process.env) } catch (e) { return fallar(`La configuración no vale: ${e instanceof Error ? e.message : String(e)}`) }
  return { config, ctx: crearContexto(config) }
}

function iniciar() {
  const { config, ctx } = contexto()
  // Con qué se firman los tokens: si no hay llave (la primera vez, o una copia restaurada, que no lleva la privada), otra.
  asegurarLlave(ctx)
  const app = crearApp(ctx)
  // Detrás de Caddy, escucha solo en local; FARO_HOST=0.0.0.0 para una red privada.
  const hostname = process.env.FARO_HOST ?? '127.0.0.1'
  const servidor = serve({ fetch: app.fetch, port: config.puerto, hostname }, (info) => {
    console.log(`[faro] ${config.url} · escuchando en ${hostname}:${info.port} · correo: ${config.correo.modo}` +
      ` · Google: ${config.google ? 'sí' : 'no'} · Apple: ${config.apple ? 'sí' : 'no'} · GitHub: ${config.github ? 'sí' : 'no'} · llaves de versiones: ${config.llavesVersiones.length}`)
    for (const aviso of avisosDe(config)) console.warn(`[faro] ${aviso}`)
  })
  const limpieza = () => {
    try {
      const r = limpiar(ctx)
      const total = Object.values(r).reduce((a, b) => a + b, 0)
      if (total) console.log(`[faro] limpieza: ${Object.entries(r).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ')}`)
    } catch (e) { console.error(`[faro] la limpieza falló: ${e instanceof Error ? e.message : String(e)}`) }
  }
  limpieza()
  const reloj = setInterval(limpieza, 3_600_000)
  reloj.unref()
  let cerrando = false
  const cerrar = (senal: string) => {
    if (cerrando) return
    cerrando = true
    console.log(`[faro] ${senal}: cierro`)
    clearInterval(reloj)
    // Deja terminar lo que está en marcha (una subida, una descarga) hasta 10 s; luego cierra la base y sale.
    const tope = setTimeout(() => { ctx.db.close(); process.exit(0) }, 10_000)
    tope.unref()
    servidor.close(() => { ctx.db.close(); process.exit(0) })
  }
  process.on('SIGTERM', () => cerrar('SIGTERM'))
  process.on('SIGINT', () => cerrar('SIGINT'))
}

function main(argv: string[]) {
  const [orden, ...resto] = argv
  const { values: o } = parseArgs({ args: resto, options: { correo: { type: 'string' }, nombre: { type: 'string' }, papel: { type: 'string' }, a: { type: 'string' }, 'sin-ficheros': { type: 'boolean' }, comprometida: { type: 'boolean' } }, strict: true })
  switch (orden) {
    case 'iniciar':
      return iniciar()
    case 'crear-creador': {
      if (!o.correo) return fallar('Falta --correo.')
      const { ctx } = contexto()
      const u = crearCreador(ctx, o.correo, o.nombre ?? '')
      console.log(`Creador: ${u.correo} (${u.id}). Entra en ${ctx.config.url}/entrar con ese correo.`)
      // Si había otro creador (un correo que ya no es tuyo, o que te quitaron), sigue teniendo el panel entero.
      const otros = creadores(ctx).filter((x) => x.id !== u.id)
      if (otros.length) {
        console.log(`\nOjo: ${otros.length === 1 ? 'hay otro creador' : `hay otros ${otros.length} creadores`}, con el panel entero y sus sesiones abiertas:`)
        for (const x of otros) console.log(`  ${x.correo}${x.estado === 'suspendida' ? ' (suspendida)' : ''}`)
        console.log(`Si alguno ya no es tuyo, quítalo (pasa a usuario, se suspende y se cierran sus sesiones):`)
        for (const x of otros) console.log(`  faro quitar-creador --correo ${x.correo}`)
      }
      return ctx.db.close()
    }
    case 'quitar-creador': {
      const correo = normalizarCorreo(o.correo)
      if (!correo) return fallar('Falta --correo (válido).')
      const { ctx } = contexto()
      const u = porCorreo(ctx, correo) ?? fallar(`No hay nadie con el correo ${correo}.`)
      if (u.papel !== 'creador') return fallar(`${u.correo} no es creador (es ${u.papel}). Para suspender su cuenta: faro suspender --correo ${u.correo}`)
      if (!creadores(ctx).some((x) => x.id !== u.id && x.estado === 'activa')) {
        return fallar(`${u.correo} es el único creador activo: si lo quitas, nadie tendría el panel. Nombra antes otro con faro crear-creador --correo <tu correo nuevo>, o suspéndelo con faro suspender --correo ${u.correo}.`)
      }
      const cerradas = abiertas(ctx, u.id)
      cambiarPapel(ctx, u.id, 'usuario', ACTOR_LINEA, ACTOR_LINEA)
      const cortado = cambiarEstado(ctx, u.id, 'suspendida', ACTOR_LINEA, ACTOR_LINEA)
      console.log(`${u.correo} ya no es creador: ahora es usuario, su cuenta está suspendida y se ${cerradas === 1 ? 'cerró 1 sesión' : `cerraron ${cerradas} sesiones`} (web y Esme conectadas).`)
      contarCortado(ctx, u.id, cortado)
      console.log('\nSi solo cambiabas de correo y esa cuenta sigue siendo tuya, reactívala desde el panel, en Personas.')
      return ctx.db.close()
    }
    case 'suspender': {
      const correo = normalizarCorreo(o.correo)
      if (!correo) return fallar('Falta --correo (válido).')
      const { ctx } = contexto()
      const u = porCorreo(ctx, correo) ?? fallar(`No hay nadie con el correo ${correo}.`)
      const cerradas = abiertas(ctx, u.id)
      const cortado = cambiarEstado(ctx, u.id, 'suspendida', ACTOR_LINEA, ACTOR_LINEA)
      console.log(`${u.correo}: cuenta suspendida. Se ${cerradas === 1 ? 'cerró 1 sesión' : `cerraron ${cerradas} sesiones`} (web y Esme conectadas) y no puede volver a entrar.`)
      contarCortado(ctx, u.id, cortado)
      if (u.papel === 'creador' && !creadores(ctx).some((x) => x.estado === 'activa')) {
        console.log(`Era el único creador activo: nadie tiene ahora el panel. Para volver a tener uno: faro crear-creador --correo <correo>`)
      }
      return ctx.db.close()
    }
    case 'papel': {
      const correo = normalizarCorreo(o.correo)
      if (!correo) return fallar('Falta --correo (válido).')
      if (!PAPELES.includes(o.papel as Papel) || o.papel === 'creador') return fallar(`--papel tiene que ser uno de: ${PAPELES.filter((p) => p !== 'creador').join(', ')}. Para el creador, crear-creador.`)
      const { ctx } = contexto()
      const u = porCorreo(ctx, correo) ?? fallar(`No hay nadie con el correo ${correo}.`)
      if (u.papel === 'creador') return fallar(`Esa cuenta es la del creador: su papel no se cambia desde aquí. Para quitarlo: faro quitar-creador --correo ${u.correo}`)
      cambiarPapel(ctx, u.id, o.papel as Papel, ACTOR_LINEA, ACTOR_LINEA)
      console.log(`${u.correo}: ${u.papel} → ${o.papel}`)
      return ctx.db.close()
    }
    case 'llave-publicar': {
      const nombre = (o.nombre ?? '').trim()
      if (!nombre) return fallar('Falta --nombre (para saber luego qué la usa: «CI de GitHub», «portátil»…).')
      const { ctx } = contexto()
      const { id, llave } = crearLlave(ctx, nombre.slice(0, 60), null, ACTOR_LINEA, ACTOR_LINEA)
      console.log(`Llave «${nombre}» (${id}). Guárdala ahora: no se vuelve a enseñar.\n\n${llave}\n`)
      return ctx.db.close()
    }
    case 'rotar-llave': {
      const { ctx } = contexto()
      const comprometida = !!o.comprometida
      const l = rotarLlave(ctx, { comprometida })
      anotar(ctx, 'llave_jwt_rotada', { datos: { kid: l.kid, comprometida }, actor: ACTOR_LINEA, ip: ACTOR_LINEA })
      console.log(comprometida
        ? `Llave nueva de los tokens: ${l.kid}. La anterior se ha borrado: sus tokens ya no valen. Las Esmes conectadas piden otro con su refresco, sin que nadie haga nada.`
        : `Llave nueva de los tokens: ${l.kid}. La anterior ya no firma y deja de valer en 10 minutos (lo que vive un token). Si crees que alguien la tiene, usa --comprometida.`)
      return ctx.db.close()
    }
    case 'limpiar': {
      const { ctx } = contexto()
      console.log(limpiar(ctx))
      return ctx.db.close()
    }
    case 'copia': {
      if (!o.a) return fallar('Falta --a <carpeta> (una carpeta nueva o vacía, mejor en otro disco).')
      const { ctx } = contexto()
      return hacerCopia(ctx, o.a, { conFicheros: !o['sin-ficheros'] })
        .then((r) => console.log(`Copia hecha y comprobada en ${r.carpeta}: ${cuantos(r.usuarios, 'cuenta', 'cuentas')}, ${cuantos(r.versiones, 'versión', 'versiones')} y ${cuantos(r.ficheros, 'instalador', 'instaladores')} (base sha256 ${r.sha256.slice(0, 16)}…).`))
        .catch((e: unknown) => fallar(`La copia no se hizo: ${e instanceof Error ? e.message : String(e)}`))
        .finally(() => ctx.db.close())
    }
    case 'comprobar': {
      const { config } = contexto()
      console.log({
        url: config.url, rpId: config.rpId, segura: config.segura, datos: config.datos, puerto: config.puerto,
        correo: config.correo.modo, google: !!config.google, apple: !!config.apple, github: !!config.github,
        llavesVersiones: config.llavesVersiones.length, establePublico: config.establePublico, proxyConfiable: config.proxyConfiable,
        avisos: avisosDe(config),
      })
      return
    }
    case undefined: case 'ayuda': case '--help': case '-h':
      return console.log(AYUDA)
    default:
      return fallar(`No conozco «${orden}».\n\n${AYUDA}`)
  }
}

main(process.argv.slice(2))
