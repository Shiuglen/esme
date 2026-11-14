// La mensajería con su estado: el bot (su token en el llavero, nunca en un fichero), los chats vinculados, el sondeo que
// sigue con Esme sin ventana, los botones de permiso de un solo uso, los avisos (Telegram y ntfy) y el rastro.
//
// Lo de las tareas no se escribe otra vez: un chat vinculado es otro «de fuera» de la puerta (puerta/nucleo.ts), con su
// identidad («Telegram» y la huella del chat) y una política hecha para él: las carpetas son las tuyas recientes, y aplicar
// va siempre con tu botón de confirmar. Sin Electron: ipc.ts le da las manos (el Taller, el llavero, el oído de medios).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'
import { avisosDeCambio, type AvisoFondo, type TareaAviso } from '../fondo/avisos'
import { crearNucleo, type Quien, type TallerPuerta, type VistaTarea } from '../puerta/nucleo'
import { POLITICA_DE_SERIE, quienPidio, type PoliticaPuerta } from '../puerta/politica'
import { AYUDA, botonesTarea, carpetasRecientes, elegirCarpeta, interpretar, MAX_TAREA, textoConfirmarAplicar, textoDiff, textoEmpezada, textoEstado,
  textoPermiso, textoPermisoContestado, textoTarea, textoVoz, type Orden } from './ordenes'
import { enviarNtfy, mensajeNtfy } from './ntfy'
import { datoBoton, leerDato, opcionDe, Permisos } from './permisos'
import { aplicarCambio, preferenciasDe, validarCambio } from './preferencias'
import type { Rastro } from './rastro'
import { canalTelegram, crearTelegram, ErrorTelegram, ESPERA_SONDEO, FORMA_TOKEN, tapar, type Fetch, type Telegram } from './telegram'
import type { Canal, Entrante, EstadoMensajeria, PreferenciasMensajeria } from './tipos'
import * as V from './vincular'

export type TallerMensajeria = TallerPuerta & { responder(id: string, opcion: string): void }
/** El oído: una nota de voz (OGG/Opus de Telegram) a texto, con el proveedor que tengas. null: no hay con qué. */
export type Transcriptor = (audio: Uint8Array, o: { formato: string }) => Promise<{ texto: string }>
export type Llavero = { leer(): string | undefined; guardar(token: string): void; borrar(): void }
export type DepsMensajeria = {
  fichero: string
  llavero: Llavero
  taller: TallerMensajeria
  transcriptor?: () => Transcriptor | null
  rastro?: Rastro
  fetch?: Fetch
  /** Telegram (las pruebas, su servidor falso). */
  base?: string
  real?: (ruta: string) => string
  alCambiar?: (e: EstadoMensajeria) => void
  /** Adónde va lo que hay que contar (la consola). Todo pasa antes por `tapar`. */
  registro?: (linea: string) => void
  ahora?: () => number
  esperar?: (ms: number, signal?: AbortSignal) => Promise<void>
  /** Segundos de cada sondeo largo (50; las pruebas, menos). */
  espera?: number
  intervaloMs?: number
}
type Fallo = { ok: false; error: string }
type Bot = { id: number; usuario: string; nombre: string }

export const CANAL = 'telegram'
export const MAX_VOZ_BYTES = 10 * 1024 * 1024
export const MAX_VOZ_SEGUNDOS = 300
const VIDA_VOZ = 30 * 60_000
const NOMBRE_CANAL = 'Telegram'
/** Los avisos que salen de los cambios de una tarea (aquí se ven en directo); el resto llega de fondo/servicio.ts. */
const DE_TAREA: readonly AvisoFondo['tipo'][] = ['permiso', 'error', 'lista']

const esperarDeVerdad = (ms: number, signal?: AbortSignal) => new Promise<void>((ok) => {
  if (signal?.aborted) return ok()
  const t = setTimeout(ok, ms)
  signal?.addEventListener('abort', () => { clearTimeout(t); ok() }, { once: true })
})

export function crearMensajeria(d: DepsMensajeria) {
  const ahora = d.ahora ?? Date.now
  const esperar = d.esperar ?? esperarDeVerdad
  const f = d.fetch ?? fetch
  const taller = d.taller
  let token: string | undefined
  let tg: Telegram | null = null
  let canal: Canal | null = null
  let bucle: { ctrl: AbortController; hecho: Promise<void> } | null = null
  let ultimoError: string | null = null
  const permisos = new Permisos()
  const bases = new Map<string, string>()          // el texto de cada mensaje de permiso, para dejar dicho cómo acabó
  const voces = new Map<string, { chat: string; texto: string; caduca: number }>()
  const vistas = new Map<string, TareaAviso>()

  // --- lo guardado: preferencias, chats, el offset del sondeo y qué bot era. Nunca el token. ---
  const g = leer()
  let prefs: PreferenciasMensajeria = preferenciasDe(g.preferencias)
  let vinculos: V.Vinculos = V.vinculosDe(g, CANAL)
  let offset = typeof g.offset === 'number' && Number.isInteger(g.offset) && g.offset > 0 ? g.offset : 0
  let bot: Bot | null = botDe(g.bot)

  function leer(): Record<string, unknown> {
    try { const x = existsSync(d.fichero) ? JSON.parse(readFileSync(d.fichero, 'utf8')) : null; return x && typeof x === 'object' ? x : {} } catch { return {} }
  }
  function botDe(x: unknown): Bot | null {
    const b = x as Partial<Bot> | null
    return b && typeof b.id === 'number' && typeof b.usuario === 'string' && typeof b.nombre === 'string' ? { id: b.id, usuario: b.usuario.slice(0, 64), nombre: b.nombre.slice(0, 64) } : null
  }
  function guardar() {
    try {
      mkdirSync(dirname(d.fichero), { recursive: true })
      writeFileSync(`${d.fichero}.tmp`, JSON.stringify({ preferencias: prefs, ...V.guardable(vinculos), offset, bot }, null, 2), { mode: 0o600 })
      renameSync(`${d.fichero}.tmp`, d.fichero)
    } catch (e) { contar(`no pude guardar: ${e instanceof Error ? e.message : String(e)}`) }
  }
  const contar = (linea: string) => { try { (d.registro ?? ((l) => console.error('[mensajeria]', l)))(tapar(linea, token)) } catch { /* sin consola */ } }
  const frase = (e: unknown) => tapar(e instanceof Error ? e.message : String(e), token)

  // --- un chat vinculado es otro «de fuera» de la puerta ---
  const quienDe = (v: V.Vinculo): Quien => ({ id: `tg${v.huella}`, nombre: NOMBRE_CANAL })
  const recientes = () => carpetasRecientes(taller.lista())
  const politica = (): PoliticaPuerta => ({ ...POLITICA_DE_SERIE, encendida: prefs.encendido && !!tg, carpetas: recientes(), aplicar: 'siempre', maxALaVez: 5, clientes: [] })
  const nucleo = crearNucleo({ taller, politica, ...(d.real ? { real: d.real } : {}), ahora })
  const chatDe = (origen: string | undefined): V.Vinculo | null => {
    const q = quienPidio(origen)
    return q ? vinculos.vinculados.find((v) => `tg${v.huella}` === q.id) ?? null : null
  }
  // primero se apunta que ya se vio: lo que falle al hacerlo no se repite al volver (mejor perdido que hecho dos veces)
  const sondeo = { espera: d.espera ?? ESPERA_SONDEO, esperar, offset: { leer: () => offset, guardar: (n: number) => { offset = Math.max(offset, n); guardar() } } }
  const autorDe = (autor: string) => V.huellaPersona(CANAL, autor)
  const apuntar = (v: V.Vinculo, autor: string | null, h: { accion: 'vincular' | 'desvincular' | 'tarea' | 'permiso' | 'aplicar' | 'deshacer' | 'parar'; tarea?: string; concedido?: boolean; clase?: string }) =>
    d.rastro?.apuntar({ canal: CANAL, chat: v.huella, ...(autor ? { autor: autorDe(autor) } : {}), ...h })

  function estado(): EstadoMensajeria {
    const c = vinculos.codigo
    return {
      conectado: !!tg && !!bot, escuchando: !!bucle, bot: bot ? { usuario: bot.usuario, nombre: bot.nombre } : null,
      chats: vinculos.vinculados.map((v) => ({ huella: v.huella, nombre: v.nombre, desde: v.desde })), ignorados: vinculos.ignorados,
      ultimoError, codigo: c && c.caduca >= ahora() ? { caduca: c.caduca } : null, preferencias: prefs,
    }
  }
  const avisar = () => { try { d.alCambiar?.(estado()) } catch { /* la ventana no está */ } }

  const enviar = async (chat: string, texto: string, botones?: Parameters<Canal['enviar']>[2]) => {
    if (!canal) return null
    try { return await canal.enviar(chat, texto, botones) } catch (e) { contar(`no pude mandar un mensaje: ${frase(e)}`); return null }
  }
  const editar = async (chat: string, mensaje: string, texto: string) => { try { await canal?.editar(chat, mensaje, texto) } catch (e) { contar(`no pude editar un mensaje: ${frase(e)}`) } }
  const contestar = async (id: string, texto?: string) => { try { await canal?.contestarBoton(id, texto) } catch { /* el botón se queda cargando: nada más */ } }

  // --- el sondeo ---
  // escuchar es cosa del canal (cada uno a su manera: Telegram, sondeo largo); aquí solo se decide qué hacer con un fallo
  async function correr(signal: AbortSignal) {
    await canal?.escuchar({
      signal,
      manejar: (e) => manejar(e).catch((err) => contar(`no pude con un mensaje: ${frase(err)}`)),
      alVolver: () => { if (ultimoError) { ultimoError = null; avisar() } },
      alFallar: (e) => {
        const codigo = e instanceof ErrorTelegram ? e.codigo : null
        ultimoError = codigo === 401 || codigo === 404 ? 'Telegram ya no reconoce este bot: conéctalo otra vez con su token.'
          : codigo === 409 ? 'Otro programa está leyendo este bot (¿otra Esme abierta?). Ciérralo o usa otro bot.' : frase(e)
        contar(ultimoError); avisar()
        return codigo === 401 || codigo === 404 ? 'parar' : 'seguir'
      },
    })
  }
  async function sincronizar() {
    const quiere = prefs.encendido && !!tg
    if (quiere && !bucle) {
      const ctrl = new AbortController()
      const este = { ctrl, hecho: Promise.resolve() }
      bucle = este
      este.hecho = correr(ctrl.signal).finally(() => { if (bucle === este) { bucle = null; avisar() } })
    } else if (!quiere && bucle) {
      const b = bucle; bucle = null
      b.ctrl.abort(); await b.hecho
    }
  }

  // --- lo que llega ---
  async function manejar(e: Entrante) {
    const v = V.vinculado(vinculos, e.chat)
    if (!v) {
      // de un chat ajeno solo se atiende «/vincular <código>»; lo demás, ni se contesta: se cuenta
      const o = e.tipo === 'texto' ? interpretar(e.texto) : null
      if (o?.tipo === 'vincular') return intentarVincular(e, o.codigo)
      vinculos = V.ignorar(vinculos); guardar(); avisar()
      return
    }
    // en un chat vinculado solo manda quien lo vinculó: lo de otra persona del grupo se ignora y se cuenta (y su botón lo dice)
    if (!V.esDeLaPersona(v, CANAL, e.autor)) {
      vinculos = V.ignorar(vinculos); guardar(); avisar()
      if (e.tipo === 'boton') await contestar(e.id, 'Solo quien vinculó este chat puede usarlo.')
      return
    }
    if (e.tipo === 'texto') return orden(v, e.autor, interpretar(e.texto))
    if (e.tipo === 'voz') return voz(v, e)
    if (e.tipo === 'boton') return boton(v, e)
    await enviar(v.chat, 'Solo entiendo texto y notas de voz.')
  }

  async function intentarVincular(e: Entrante, codigo: string) {
    const r = V.vincular(vinculos, { canal: CANAL, chat: e.chat, autor: e.autor, nombre: e.nombre, codigo, ahora: ahora() })
    vinculos = r.ok ? r.vinculos : V.ignorar(r.vinculos)
    guardar(); avisar()
    if (!r.ok) { await enviar(e.chat, r.frase); return }
    apuntar(r.vinculo, e.autor, { accion: 'vincular' })
    await enviar(e.chat, `Vinculado: desde aquí puedes pedirle tareas a tu Esme.\n${AYUDA}`)
  }

  async function porNumero(v: V.Vinculo, n: number | null, accion: string) {
    if (n === null) { await enviar(v.chat, `Dime el número: /${accion} 1 (míralo con /estado).`); return null }
    const r = nucleo.recientes(quienDe(v))
    const t = r.ok ? r.tareas[n - 1] : undefined
    if (!t) await enviar(v.chat, `No hay tarea n.º ${n}: mira /estado.`)
    return t ?? null
  }

  async function orden(v: V.Vinculo, autor: string, o: Orden) {
    const quien = quienDe(v)
    switch (o.tipo) {
      case 'vincular': await enviar(v.chat, 'Este chat ya está vinculado.'); return
      case 'ayuda': await enviar(v.chat, AYUDA); return
      case 'desconocida': await enviar(v.chat, `No conozco /${o.orden}.\n${AYUDA}`); return
      case 'tarea': await empezar(v, autor, o); return
      case 'estado': { const r = nucleo.recientes(quien); await enviar(v.chat, r.ok ? textoEstado(r.tareas) : r.error); return }
      case 'ver': {
        const t = await porNumero(v, o.n, 'ver'); if (!t) return
        const r = await nucleo.ver(t.id, quien, { diff: false })
        if (r.ok) await enviar(v.chat, textoTarea(r.tarea), botonesTarea(r.tarea)); else await enviar(v.chat, r.error)
        return
      }
      case 'parar': {
        const t = await porNumero(v, o.n, 'parar'); if (!t) return
        const r = await nucleo.parar(t.id, quien)
        if (!r.ok) { await enviar(v.chat, r.error); return }
        apuntar(v, autor, { accion: 'parar', tarea: t.id })
        await enviar(v.chat, t.final ? `«${t.titulo}» ya había acabado.` : `Parada: «${t.titulo}».`)
        return
      }
      case 'aplicar': {
        const t = await porNumero(v, o.n, 'aplicar'); if (!t) return
        await pedirAplicar(v, t.id)
        return
      }
      case 'deshacer': {
        const t = await porNumero(v, o.n, 'deshacer'); if (!t) return
        const r = await nucleo.deshacer(t.id, quien)
        if (!r.ok) { await enviar(v.chat, `No pude deshacerla: ${r.error}`); return }
        apuntar(v, autor, { accion: 'deshacer', tarea: t.id })
        await enviar(v.chat, `Deshecho: «${t.titulo}» ya no está en tu carpeta.`)
      }
    }
  }

  async function empezar(v: V.Vinculo, autor: string, o: Extract<Orden, { tipo: 'tarea' }>) {
    if (o.texto.length > MAX_TAREA) { await enviar(v.chat, `Es demasiado larga (${MAX_TAREA} letras como mucho).`); return }
    const { carpeta, texto } = elegirCarpeta(recientes(), o)
    const r = await nucleo.hazlo({ texto, carpeta, quien: quienDe(v) })
    if (!r.ok) { await enviar(v.chat, `No pude empezarla: ${r.error}`); return }
    apuntar(v, autor, { accion: 'tarea', tarea: r.id })
    await enviar(v.chat, textoEmpezada(r.titulo, carpeta, r.aviso))
  }

  async function pedirAplicar(v: V.Vinculo, id: string) {
    const r = await nucleo.ver(id, quienDe(v), { diff: false })
    if (!r.ok) { await enviar(v.chat, r.error); return }
    if (!r.tarea.puedes.includes('aplicar')) {
      await enviar(v.chat, r.tarea.aplicacion?.estado === 'aplicada' ? 'Ya está aplicada.' : r.tarea.final ? 'No hay cambios que aplicar a una carpeta tuya.' : 'Aún no ha terminado: te aviso al acabar.')
      return
    }
    const c = textoConfirmarAplicar(r.tarea)
    await enviar(v.chat, c.texto, c.botones)
  }

  async function voz(v: V.Vinculo, e: Extract<Entrante, { tipo: 'voz' }>) {
    const oir = d.transcriptor?.() ?? null
    if (!oir) { await enviar(v.chat, 'Para entender notas de voz, conecta OpenAI o Google en Esme (Ajustes).'); return }
    if (e.segundos > MAX_VOZ_SEGUNDOS || (e.bytes ?? 0) > MAX_VOZ_BYTES) { await enviar(v.chat, 'La nota es demasiado larga (5 minutos como mucho).'); return }
    let texto: string
    try {
      const audio = await canal!.descargar(e.fichero, MAX_VOZ_BYTES)
      texto = (await oir(audio, { formato: 'ogg' })).texto.replace(/\s+/g, ' ').trim().slice(0, MAX_TAREA)
    } catch (err) { await enviar(v.chat, `No pude entender la nota: ${frase(err)}`); return }
    if (!texto) { await enviar(v.chat, 'No entendí nada en la nota.'); return }
    for (const [k, x] of voces) if (x.caduca < ahora()) voces.delete(k)
    const ficha = randomBytes(9).toString('base64url')
    voces.set(ficha, { chat: v.chat, texto, caduca: ahora() + VIDA_VOZ })
    const m = textoVoz(texto, ficha)
    await enviar(v.chat, m.texto, m.botones)
  }

  async function boton(v: V.Vinculo, e: Extract<Entrante, { tipo: 'boton' }>) {
    const dato = e.dato
    const p = leerDato(dato)
    if (p) return botonPermiso(v, e, p)
    if (dato === 'x') { await contestar(e.id, 'Vale.'); await editar(e.chat, e.mensaje, 'Vale: no hago nada.'); return }
    const [tipo, id] = [dato.slice(0, dato.indexOf(':')), dato.slice(dato.indexOf(':') + 1)]
    const quien = quienDe(v)
    if (tipo === 'v') {
      const x = voces.get(id)
      voces.delete(id)
      if (!x || x.chat !== v.chat || x.caduca < ahora()) { await contestar(e.id, 'Ese botón ya no vale.'); return }
      await contestar(e.id, 'Empiezo.')
      await editar(e.chat, e.mensaje, `Entendí: «${x.texto}»`)
      const o = interpretar(x.texto)
      await empezar(v, e.autor, o.tipo === 'tarea' ? o : { tipo: 'tarea', texto: x.texto, carpeta: null })
    } else if (tipo === 'a') {
      await contestar(e.id)
      await pedirAplicar(v, id)
    } else if (tipo === 'ac') {
      const r = await nucleo.aplicar(id, quien)
      if (!r.ok) { await contestar(e.id, 'No se pudo.'); await editar(e.chat, e.mensaje, `No pude aplicarla: ${r.error}`); return }
      apuntar(v, e.autor, { accion: 'aplicar', tarea: id })
      await contestar(e.id, 'Aplicada.')
      await editar(e.chat, e.mensaje, `${r.tarea.aplicacion?.frase ?? 'Aplicada.'} «${r.tarea.titulo}». Para quitarla: /deshacer.`)
    } else if (tipo === 'd') {
      const r = await nucleo.ver(id, quien)
      await contestar(e.id)
      await enviar(v.chat, r.ok ? textoDiff(r.tarea, r.tarea.diff) : r.error)
    } else await contestar(e.id, 'Ese botón ya no vale.')
  }

  async function botonPermiso(v: V.Vinculo, e: Extract<Entrante, { tipo: 'boton' }>, p: NonNullable<ReturnType<typeof leerDato>>) {
    const abierto = permisos.vivos().find((a) => a.token === p.token)
    // solo vale en el chat al que se mandó (un botón no se contesta desde otro chat, aunque también sea tuyo)
    if (abierto && !abierto.enviados.some((x) => x.chat === v.chat)) { await contestar(e.id, 'Ese botón no es de este chat.'); return }
    const actual = abierto ? taller.lista().find((t) => t.id === abierto.tarea) : undefined
    const r = permisos.usar(p.token, actual)
    if (!r.ok) {
      await contestar(e.id, r.motivo === 'usado' ? 'Ya se contestó.' : 'Ese botón ya no vale: el permiso ya no espera.')
      if (r.abierto) await cerrarMensajes(r.abierto.token, r.abierto.enviados, { como: actual?.estado === 'trabajando' ? 'ventana' : 'siguio', cuando: ahora() })
      return
    }
    const opcion = opcionDe(r.permiso, p.respuesta)
    if (!opcion) { await contestar(e.id, 'Ese permiso no se puede contestar desde aquí: hazlo en Esme.'); return }
    taller.responder(r.abierto.tarea, opcion)
    apuntar(v, e.autor, { accion: 'permiso', tarea: r.abierto.tarea, concedido: p.respuesta === 'si', ...(r.abierto.clase ? { clase: r.abierto.clase } : {}) })
    await contestar(e.id, p.respuesta === 'si' ? 'Permitido.' : 'No permitido.')
    await cerrarMensajes(r.abierto.token, r.abierto.enviados, { como: p.respuesta, cuando: ahora(), canal: NOMBRE_CANAL })
  }

  async function cerrarMensajes(token: string, enviados: { chat: string; mensaje: string }[], c: Parameters<typeof textoPermisoContestado>[1]) {
    const base = bases.get(token)
    bases.delete(token)
    if (base === undefined) return
    for (const x of enviados) await editar(x.chat, x.mensaje, textoPermisoContestado(base, c))
  }

  // --- lo que sale: avisos, permisos con botón y el recibo al acabar ---
  const telegramVivo = () => prefs.encendido && !!canal
  const pasa = (a: AvisoFondo) => prefs.avisos === 'todos' || (prefs.avisos === 'urgentes' && a.urgente)
  const textoAviso = (a: AvisoFondo) => `${a.titulo}${a.cuerpo ? `\n${a.cuerpo}` : ''}`

  async function difundir(a: AvisoFondo) {
    const t = a.tarea ? taller.lista().find((x) => x.id === a.tarea) : undefined
    const de = t ? chatDe(t.origen) : null
    if (prefs.ntfy.encendido && prefs.ntfy.tema && pasa(a))
      void enviarNtfy(f, prefs.ntfy, mensajeNtfy(a, prefs.ntfy.detalles)).catch((e) => { ultimoError = frase(e); contar(ultimoError); avisar() })
    if (!telegramVivo()) return
    const conBoton = a.tipo === 'permiso' && !!t?.permiso && t.estado === 'esperando'
    const destinos = new Map<string, V.Vinculo>()
    if (de) destinos.set(de.chat, de)
    if (pasa(a) || (conBoton && prefs.permisos === 'todas')) for (const v of vinculos.vinculados) destinos.set(v.chat, v)
    if (!destinos.size || (!t && a.tarea)) return
    if (conBoton && t?.permiso) {
      const abierto = permisos.abrir(t.id, t.permiso, ahora())
      const base = textoPermiso({ tarea: t.titulo, ia: t.motorNombre, permiso: t.permiso.titulo })
      bases.set(abierto.token, base)
      for (const v of destinos.values()) {
        if (v !== de && prefs.permisos !== 'todas') { await enviar(v.chat, textoAviso(a)); continue }
        if (abierto.enviados.some((x) => x.chat === v.chat)) continue
        const m = await enviar(v.chat, base, [[{ texto: 'Permitir una vez', dato: datoBoton(abierto.token, 'si') }, { texto: 'No', dato: datoBoton(abierto.token, 'no') }]])
        if (m) permisos.enviado(abierto.token, { chat: v.chat, mensaje: m.mensaje })
      }
      return
    }
    for (const v of destinos.values()) {
      if (a.tipo === 'lista' && t && v === de) {
        const r = await nucleo.ver(t.id, quienDe(v), { diff: false })
        if (r.ok) { await enviar(v.chat, textoTarea(r.tarea), botonesTarea(r.tarea)); continue }
      }
      await enviar(v.chat, textoAviso(a))
    }
  }

  // cada cambio de una tarea: los botones de un permiso que ya no espera caducan, y lo que hay que avisar sale
  const dejarDeOir = taller.oir((canalTaller, dato) => {
    if (canalTaller !== 'cambio' || !dato || typeof (dato as { id?: unknown }).id !== 'string') return
    const t = dato as VistaTarea & TareaAviso
    for (const a of permisos.alCambiar(t)) void cerrarMensajes(a.token, a.enviados, { como: t.estado === 'trabajando' ? 'ventana' : 'siguio', cuando: ahora() })
    const avisos = avisosDeCambio(vistas.get(t.id), t)
    vistas.set(t.id, t)
    for (const a of avisos) void difundir(a).catch((e) => contar(`no pude avisar: ${frase(e)}`))
  })
  for (const t of taller.lista()) vistas.set(t.id, t as VistaTarea & TareaAviso)

  return {
    /** Al arrancar Esme: con el token del llavero y encendida, el sondeo empieza (también sin ventana). */
    async iniciar(): Promise<void> {
      try { token = d.llavero.leer() } catch { token = undefined }
      if (token && FORMA_TOKEN.test(token)) {
        tg = crearTelegram({ token, ...(d.fetch ? { fetch: d.fetch } : {}), ...(d.base ? { base: d.base } : {}), ...(d.esperar ? { esperar: d.esperar } : {}), ...(d.intervaloMs !== undefined ? { intervaloMs: d.intervaloMs } : {}), ahora })
        canal = canalTelegram(tg, sondeo)
      }
      await sincronizar(); avisar()
    },
    estado,
    /** El token se comprueba con Telegram (getMe) antes de guardarlo; lo rechazado no se guarda en ningún sitio. */
    async conectarTelegram(nuevo: unknown): Promise<{ ok: true; estado: EstadoMensajeria } | Fallo> {
      const limpio = typeof nuevo === 'string' ? nuevo.trim() : ''
      if (!FORMA_TOKEN.test(limpio)) return { ok: false, error: 'Eso no parece el token de un bot de Telegram (te lo da @BotFather: números, dos puntos y letras).' }
      const prueba = crearTelegram({ token: limpio, ...(d.fetch ? { fetch: d.fetch } : {}), ...(d.base ? { base: d.base } : {}), ...(d.esperar ? { esperar: d.esperar } : {}), ...(d.intervaloMs !== undefined ? { intervaloMs: d.intervaloMs } : {}), ahora })
      let yo: Bot
      try { yo = await prueba.getMe() } catch (e) {
        const codigo = e instanceof ErrorTelegram ? e.codigo : null
        return { ok: false, error: codigo === 401 || codigo === 404 ? 'Telegram no reconoce ese token: cópialo otra vez de @BotFather.' : tapar(frase(e), limpio) }
      }
      try { d.llavero.guardar(limpio) } catch (e) { return { ok: false, error: `No pude guardarlo en el llavero: ${tapar(frase(e), limpio)}` } }
      prefs = { ...prefs, encendido: false }; await sincronizar()
      // otro bot: los chats eran del anterior (a este no le han escrito) y su offset no vale
      if (bot?.id !== yo.id) { vinculos = { vinculados: [], ignorados: 0, codigo: null }; offset = 0 }
      token = limpio; tg = prueba; canal = canalTelegram(prueba, sondeo); bot = yo; ultimoError = null
      prefs = { ...prefs, encendido: true }
      guardar(); await sincronizar(); avisar()
      return { ok: true, estado: estado() }
    },
    async desconectarTelegram(): Promise<{ ok: true; estado: EstadoMensajeria }> {
      prefs = { ...prefs, encendido: false }
      await sincronizar()
      try { d.llavero.borrar() } catch { /* si no estaba, ya está */ }
      token = undefined; tg = null; canal = null; ultimoError = null
      guardar(); avisar()
      return { ok: true, estado: estado() }
    },
    codigo(): { ok: true; codigo: string; caduca: number; bot: string } | Fallo {
      if (!tg || !bot) return { ok: false, error: 'Conecta primero tu bot de Telegram.' }
      if (!prefs.encendido) return { ok: false, error: 'Enciende Telegram en Esme: el código lo lee Esme mientras está encendido.' }
      const r = V.nuevoCodigo(vinculos, ahora())
      vinculos = r.vinculos; avisar()
      return { ok: true, codigo: r.codigo, caduca: r.caduca, bot: bot.usuario ? `@${bot.usuario}` : bot.nombre }
    },
    async desvincular(huella: unknown): Promise<{ ok: true; estado: EstadoMensajeria } | Fallo> {
      const r = V.desvincular(vinculos, huella)
      if (!r.ok) return r
      vinculos = r.vinculos; guardar()
      apuntar(r.vinculo, null, { accion: 'desvincular' })
      void enviar(r.vinculo.chat, 'Este chat ya no está vinculado a Esme.')
      avisar()
      return { ok: true, estado: estado() }
    },
    preferencias: (): PreferenciasMensajeria => prefs,
    async ajustar(cambio: unknown): Promise<{ ok: true; estado: EstadoMensajeria } | Fallo> {
      const v = validarCambio(cambio)
      if (!v.ok) return v
      if (v.valor.encendido && !tg) return { ok: false, error: 'Conecta primero tu bot de Telegram.' }
      prefs = aplicarCambio(prefs, v.valor)
      guardar(); await sincronizar(); avisar()
      return { ok: true, estado: estado() }
    },
    async probar(): Promise<{ ok: true; enviados: number } | Fallo> {
      let enviados = 0
      const fallos: string[] = []
      if (telegramVivo()) for (const v of vinculos.vinculados) {
        try { await canal!.enviar(v.chat, 'Prueba de Esme: si lees esto, los avisos llegan aquí.'); enviados++ } catch (e) { fallos.push(frase(e)) }
      }
      if (prefs.ntfy.encendido && prefs.ntfy.tema) {
        try { await enviarNtfy(f, prefs.ntfy, { cuerpo: 'Prueba de Esme: si lees esto, los avisos llegan aquí.', prioridad: 'default' }); enviados++ } catch (e) { fallos.push(frase(e)) }
      }
      if (enviados) return { ok: true, enviados }
      return { ok: false, error: fallos[0] ?? 'No hay a dónde mandarlo: vincula un chat de Telegram o enciende ntfy.' }
    },
    /** Los avisos de Esme sin ventana que no salen de una tarea (lo retomado, lo programado, lo de la noche): fondo/servicio.ts. */
    alAvisoFondo(a: AvisoFondo): void {
      if (DE_TAREA.includes(a.tipo)) return
      void difundir(a).catch((e) => contar(`no pude avisar: ${frase(e)}`))
    },
    /** ¿Hay que quedarse sin ventana por esto? (el sondeo encendido). */
    escuchando: (): boolean => !!bucle,
    async cerrar(): Promise<void> {
      dejarDeOir()
      const b = bucle; bucle = null
      if (b) { b.ctrl.abort(); await b.hecho }
    },
  }
}
export type Mensajeria = ReturnType<typeof crearMensajeria>
