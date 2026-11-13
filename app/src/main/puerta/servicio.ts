// La puerta con su estado: la política guardada (puerta.json, sin ningún token en claro: solo huellas), el núcleo y el
// servidor, que solo escucha mientras la persona la tiene encendida. Sin Electron: ipc.ts le da las manos (la pregunta a
// la persona, el Taller de verdad) y las pruebas, unas falsas.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { crearNucleo, type TallerPuerta, type TareaFuera, type VistaTarea, type Quien } from './nucleo'
import { marcarUso, nuevoCliente, politicaDe, quitarCliente, validarCambio, type ClientePuerta, type PoliticaPuerta } from './politica'
import { arrancarServidor, type ServidorPuerta } from './servidor'
import { conectar as escribirConexion, esPrograma, instrucciones, PROGRAMAS, type Instrucciones } from './instrucciones'
import type { EstadoPuerta, ClienteVisible } from './tipos'

export type DepsServicio = {
  fichero: string
  puertoDeSerie: number
  version: string
  taller: TallerPuerta
  home: string
  plataforma?: NodeJS.Platform
  real?: (ruta: string) => string
  preguntar?: (p: { tarea: VistaTarea; quien: Quien }) => Promise<boolean>
  alCambiar?: (e: EstadoPuerta) => void
  ahora?: () => number
}
type Fallo = { ok: false; error: string }
const USO_CADA_MS = 60_000

export function crearPuerta(d: DepsServicio) {
  const ahora = d.ahora ?? Date.now
  let politica: PoliticaPuerta = politicaDe(leer(), d.puertoDeSerie)
  let servidor: ServidorPuerta | null = null
  let errorServidor: string | null = null
  let ultimoGuardadoUso = 0
  // arrancar y parar van en fila: dos ajustes seguidos no dejan dos servidores
  let fila: Promise<void> = Promise.resolve()

  function leer(): unknown {
    try { return existsSync(d.fichero) ? JSON.parse(readFileSync(d.fichero, 'utf8')) : null } catch { return null }
  }
  function guardar() {
    mkdirSync(dirname(d.fichero), { recursive: true })
    writeFileSync(`${d.fichero}.tmp`, JSON.stringify(politica, null, 2), { mode: 0o600 })
    renameSync(`${d.fichero}.tmp`, d.fichero)
  }
  const nucleo = crearNucleo({ taller: d.taller, politica: () => politica, ...(d.real ? { real: d.real } : {}), ...(d.preguntar ? { preguntar: d.preguntar } : {}), ahora })

  const visible = (c: ClientePuerta): ClienteVisible => ({ id: c.id, nombre: c.nombre, creado: c.creado, ...(c.usado ? { usado: c.usado } : {}) })
  function estado(): EstadoPuerta {
    const { clientes, ...resto } = politica
    return { ...resto, clientes: clientes.map(visible), escuchando: !!servidor, url: servidor?.url ?? null, ...(errorServidor ? { error: errorServidor } : {}),
      tareas: nucleo.deFuera(), programas: PROGRAMAS.map((p) => ({ ...p })) }
  }
  const avisar = () => { try { d.alCambiar?.(estado()) } catch { /* la ventana no está */ } }

  function sincronizar(): Promise<void> {
    fila = fila.then(async () => {
      const quiere = politica.encendida
      // cambiar de puerto es cerrar y abrir en el nuevo (el 0, solo en pruebas, es «cualquiera»)
      if (servidor && (!quiere || (politica.puerto !== 0 && servidor.puerto !== politica.puerto))) { await servidor.cerrar(); servidor = null }
      if (!quiere) errorServidor = null
      if (quiere && !servidor) {
        try {
          servidor = await arrancarServidor({ nucleo, politica: () => politica, version: d.version, alUsar: usar }, politica.puerto)
          errorServidor = null
        } catch (e) {
          const code = (e as NodeJS.ErrnoException).code
          errorServidor = code === 'EADDRINUSE' ? `El puerto ${politica.puerto} ya lo usa otro programa: elige otro.` : `No pude abrir la puerta: ${(e as Error).message}`
        }
      }
    }).catch(() => undefined)
    return fila.then(avisar)
  }

  function usar(c: ClientePuerta) {
    politica = marcarUso(politica, c.id, ahora())
    // apuntarlo no merece escribir el disco en cada petición
    if (ahora() - ultimoGuardadoUso > USO_CADA_MS) { ultimoGuardadoUso = ahora(); try { guardar() } catch { /* se guardará con lo siguiente */ } }
  }
  const base = () => servidor?.url ?? `http://127.0.0.1:${politica.puerto}`

  return {
    nucleo,
    /** Arranca el servidor si lo dejó encendido. */
    iniciar: () => sincronizar(),
    estado,
    async ajustar(cambios: unknown): Promise<{ ok: true; estado: EstadoPuerta } | Fallo> {
      const v = validarCambio(cambios)
      if (!v.ok) return v
      politica = { ...politica, ...v.valor }
      guardar()
      await sincronizar()
      return { ok: true, estado: estado() }
    },
    clientes: (): ClienteVisible[] => politica.clientes.map(visible),
    /** Un programa nuevo con su token. El token sale de aquí una sola vez: no se guarda en ningún sitio. */
    nuevoCliente(nombre: unknown): { ok: true; cliente: ClienteVisible; token: string } | Fallo {
      const r = nuevoCliente(politica, nombre, { ahora: ahora() })
      if (!r.ok) return r
      politica = r.politica; guardar(); avisar()
      return { ok: true, cliente: visible(r.cliente), token: r.token }
    },
    quitarCliente(id: unknown): { ok: true } | Fallo {
      const r = quitarCliente(politica, id)
      if (!r.ok) return r
      politica = r.politica; guardar(); avisar()
      return { ok: true }
    },
    instrucciones(programa: unknown, token?: unknown): { ok: true; instrucciones: Instrucciones } | Fallo {
      if (!esPrograma(programa)) return { ok: false, error: 'No conozco ese programa.' }
      return { ok: true, instrucciones: instrucciones(programa, base(), typeof token === 'string' && token ? token : undefined, d.plataforma ?? process.platform) }
    },
    /** Dejar la puerta escrita en la configuración del programa, con una llave nueva para él: la que tuviera con ese
     *  mismo nombre deja de valer (así reconectar no deja llaves sueltas). */
    conectar(programa: unknown): { ok: true; fichero: string; cliente: ClienteVisible } | Fallo {
      if (!esPrograma(programa) || programa === 'a2a') return { ok: false, error: 'Ese programa no tiene configuración que escribir.' }
      const nombre = PROGRAMAS.find((p) => p.id === programa)!.nombre
      const sinViejas: PoliticaPuerta = { ...politica, clientes: politica.clientes.filter((c) => c.nombre !== nombre) }
      const r = nuevoCliente(sinViejas, nombre, { ahora: ahora() })
      if (!r.ok) return r
      let escrito: ReturnType<typeof escribirConexion>
      try { escrito = escribirConexion(programa, { home: d.home, base: base(), token: r.token, plataforma: d.plataforma ?? process.platform }) } catch (e) { return { ok: false, error: (e as Error).message } }
      if (!escrito.ok) return escrito
      politica = r.politica; guardar(); avisar()
      return { ok: true, fichero: escrito.fichero, cliente: visible(r.cliente) }
    },
    tareas: (): TareaFuera[] => nucleo.deFuera(),
    async cerrar() { await fila; if (servidor) { await servidor.cerrar(); servidor = null } },
  }
}
export type Puerta = ReturnType<typeof crearPuerta>
