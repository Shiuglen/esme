#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
// La línea de órdenes del Faro. Lo que no se hace por la web (nombrar al creador la primera vez, una llave de
// publicar para la CI, rotar la llave de los tokens) se hace aquí, en el servidor, con la configuración del entorno.
import { parseArgs } from 'node:util'
import { serve } from '@hono/node-server'
import { crearApp, crearContexto } from './app.ts'
import { leerConfig, type Config } from './config.ts'
import type { Ctx } from './contexto.ts'
import { crearLlave } from './cuentas/llaves-api.ts'
import { anotar } from './cuentas/registro.ts'
import { asegurarLlave, rotarLlave } from './cuentas/tokens.ts'
import { cambiarPapel, crearCreador, normalizarCorreo, PAPELES, porCorreo, type Papel } from './cuentas/usuarios.ts'
import { hacerCopia } from './copia.ts'
import { limpiar } from './mantenimiento.ts'

const AYUDA = `El Faro de Esme

  faro iniciar                                  arranca el servidor (FARO_URL, FARO_DATOS, FARO_PUERTO…)
  faro crear-creador --correo <c> [--nombre <n>] nombra al creador (la primera vez, o si pierde el acceso)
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
      ` · Google: ${config.google ? 'sí' : 'no'} · GitHub: ${config.github ? 'sí' : 'no'} · llaves de versiones: ${config.llavesVersiones.length}`)
    if (!config.llavesVersiones.length) console.warn('[faro] sin llaves de versiones: no se podrá publicar ninguna versión (FARO_LLAVES_VERSIONES).')
    if (config.correo.modo === 'consola') console.warn('[faro] el correo va a la consola: los códigos se ven aquí, no llegan a nadie.')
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
      return ctx.db.close()
    }
    case 'papel': {
      const correo = normalizarCorreo(o.correo)
      if (!correo) return fallar('Falta --correo (válido).')
      if (!PAPELES.includes(o.papel as Papel) || o.papel === 'creador') return fallar(`--papel tiene que ser uno de: ${PAPELES.filter((p) => p !== 'creador').join(', ')}. Para el creador, crear-creador.`)
      const { ctx } = contexto()
      const u = porCorreo(ctx, correo) ?? fallar(`No hay nadie con el correo ${correo}.`)
      if (u.papel === 'creador') return fallar('Esa cuenta es la del creador: su papel no se cambia desde aquí.')
      cambiarPapel(ctx, u.id, o.papel as Papel, u.id, 'linea-de-ordenes')
      console.log(`${u.correo}: ${u.papel} → ${o.papel}`)
      return ctx.db.close()
    }
    case 'llave-publicar': {
      const nombre = (o.nombre ?? '').trim()
      if (!nombre) return fallar('Falta --nombre (para saber luego qué la usa: «CI de GitHub», «portátil»…).')
      const { ctx } = contexto()
      const { id, llave } = crearLlave(ctx, nombre.slice(0, 60), null, 'linea-de-ordenes')
      console.log(`Llave «${nombre}» (${id}). Guárdala ahora: no se vuelve a enseñar.\n\n${llave}\n`)
      return ctx.db.close()
    }
    case 'rotar-llave': {
      const { ctx } = contexto()
      const comprometida = !!o.comprometida
      const l = rotarLlave(ctx, { comprometida })
      anotar(ctx, 'llave_jwt_rotada', { datos: { kid: l.kid, comprometida }, ip: 'linea-de-ordenes' })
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
        correo: config.correo.modo, google: !!config.google, github: !!config.github,
        llavesVersiones: config.llavesVersiones.length, establePublico: config.establePublico, proxyConfiable: config.proxyConfiable,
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
