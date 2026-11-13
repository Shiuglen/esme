// La película de una tarea en el laboratorio: una tarea creíble (la sesión que caduca a los 5 minutos), con dos turnos,
// una espera de 40 minutos entre medias, el relevo de Claude a OpenRouter, una prueba que falla y luego pasa, y lo que
// aprendió. Los eventos pasan por el mismo montaje que en la app (main/taller/pelicula.ts): lo que se ve es lo que saldría.
import { useCallback, useEffect, useState } from 'react'
import type { EventoGuardado } from '../../main/taller/taller'
import { peliculaDe } from '../../main/taller/pelicula'
import { PIEL_BASE } from '../tinta/piel'
import { vestirApp } from '../tinta/vestir'
import { LaPelicula } from '../v1/LaPelicula'

const TOKEN_ANTES = `import { decode } from './jwt'
import { pedirToken } from '../api/sesion'

const MARGEN = 0

let temporizador: ReturnType<typeof setTimeout> | null = null

/** Programa la renovación del token antes de que caduque. */
export function programarRenovacion(token: string) {
  const { exp } = decode(token)
  const vida = exp - Math.floor(Date.now() / 1000)
  if (temporizador) clearTimeout(temporizador)
  temporizador = setTimeout(renovar, vida - MARGEN)
}

export async function renovar() {
  const nuevo = await pedirToken()
  guardar(nuevo)
  programarRenovacion(nuevo)
}

function guardar(token: string) {
  sessionStorage.setItem('token', token)
}

export function cerrarSesion() {
  if (temporizador) clearTimeout(temporizador)
  sessionStorage.removeItem('token')
}`

const TOKEN_DESPUES = `import { decode } from './jwt'
import { pedirToken } from '../api/sesion'

/** Cuánto antes de caducar se renueva: con la red lenta, la petición también tarda. */
const MARGEN_MS = 30_000

let temporizador: ReturnType<typeof setTimeout> | null = null

/** Programa la renovación del token antes de que caduque. */
export function programarRenovacion(token: string) {
  const { exp } = decode(token)
  // exp viene en segundos y setTimeout espera milisegundos
  const vidaMs = exp * 1000 - Date.now()
  if (temporizador) clearTimeout(temporizador)
  temporizador = setTimeout(renovar, Math.max(0, vidaMs - MARGEN_MS))
}

export async function renovar() {
  try {
    const nuevo = await pedirToken()
    guardar(nuevo)
    programarRenovacion(nuevo)
  } catch {
    // sin red: se reintenta en 5 s en vez de dejar caducar la sesión
    temporizador = setTimeout(renovar, 5_000)
  }
}

function guardar(token: string) {
  sessionStorage.setItem('token', token)
}

export function cerrarSesion() {
  if (temporizador) clearTimeout(temporizador)
  sessionStorage.removeItem('token')
}`

const PRUEBA_ANTES = `import { describe, expect, it, vi } from 'vitest'
import { programarRenovacion } from './token'
import { firmar } from './jwt'

describe('la renovación', () => {
  it('renueva justo al caducar', () => {
    vi.useFakeTimers()
    const renovar = vi.spyOn(globalThis, 'setTimeout')
    programarRenovacion(firmar({ exp: Date.now() / 1000 + 300 }))
    expect(renovar).toHaveBeenCalledWith(expect.any(Function), 300)
  })
})`

const PRUEBA_DESPUES = `import { describe, expect, it, vi } from 'vitest'
import { programarRenovacion, renovar } from './token'
import { firmar } from './jwt'
import * as sesion from '../api/sesion'

describe('la renovación', () => {
  it('renueva 30 s antes de caducar, en milisegundos', () => {
    vi.useFakeTimers()
    const programa = vi.spyOn(globalThis, 'setTimeout')
    programarRenovacion(firmar({ exp: Date.now() / 1000 + 300 }))
    expect(programa).toHaveBeenCalledWith(expect.any(Function), 270_000)
  })

  it('sin red, lo vuelve a intentar en 5 s', async () => {
    vi.useFakeTimers()
    vi.spyOn(sesion, 'pedirToken').mockRejectedValueOnce(new Error('sin red'))
    const programa = vi.spyOn(globalThis, 'setTimeout')
    await renovar()
    expect(programa).toHaveBeenLastCalledWith(expect.any(Function), 5_000)
  })
})`

/** Los eventos de la tarea, con su hora: lo que el Taller guardaría. */
function guion(): EventoGuardado[] {
  let ts = Date.UTC(2026, 10, 13, 8, 41, 12)
  const ev: EventoGuardado[] = []
  const pon = (ms: number, e: EventoGuardado) => { ts += ms; ev.push({ ...e, ts } as EventoGuardado) }
  let entrada = 0, salida = 0, cache = 0, coste = 0
  const gasta = (e: number, s: number, c: number) => {
    entrada += e; salida += s; cache += c; coste += (e * 3 + s * 15) / 1_000_000 + (c * 0.3) / 1_000_000
    pon(40, { tipo: 'uso', entrada, salida, cacheLectura: cache, modo: 'acumulado' })
    pon(10, { tipo: 'contexto', usado: 18_000 + cache / 40, total: 200_000, coste: { cantidad: coste, moneda: 'USD' } })
  }
  const escribe = (tipo: 'texto' | 'pensamiento', texto: string) => {
    for (const trozo of texto.match(/.{1,14}/g) ?? []) pon(70 + Math.round(Math.random() * 60), { tipo, texto: trozo })
  }
  const herramienta = (ms: number, id: string, h: Omit<Extract<EventoGuardado, { tipo: 'herramienta' }>, 'tipo' | 'id' | 'estado'>, dura: number, final = 'completed') => {
    pon(ms, { tipo: 'herramienta', id, estado: 'pending', ...h, diff: undefined } as EventoGuardado)
    pon(dura, { tipo: 'herramienta', id, estado: final, ...h } as EventoGuardado)
  }

  pon(0, { tipo: 'usuario', texto: 'Los clientes se quedan fuera a los 5 minutos aunque estén usando la tienda. Arregla la renovación de la sesión.' })
  pon(380, { tipo: 'herencia', tokens: 1_840, recuerdos: 4, primero: { texto: 'La sesión usa un token JWT de 5 minutos y otro de renovación de 7 días (src/auth).', cuando: '2026-11-02', fuente: 'tarea «Entrar con Google»' } })
  pon(200, { tipo: 'escalera', accion: 'empezar', modelo: 'claude-sonnet', texto: 'Empieza con Sonnet: el cambio se puede comprobar con tus pruebas.' })
  gasta(14_200, 120, 0)
  escribe('pensamiento', 'El token caduca a los 5 minutos y la renovación debería saltar antes. Miro dónde se programa.')
  herramienta(900, 'r1', { nombre: 'read', titulo: 'read', clase: 'read', rutas: ['src/auth/token.ts'] }, 600)
  gasta(2_100, 60, 15_000)
  herramienta(700, 's1', { nombre: 'grep', titulo: 'grep', clase: 'search', detalle: 'programarRenovacion' }, 900)
  herramienta(400, 'r2', { nombre: 'read', titulo: 'read', clase: 'read', rutas: ['src/api/sesion.ts'] }, 500)
  herramienta(300, 'r3', { nombre: 'read', titulo: 'read', clase: 'read', rutas: ['src/auth/jwt.ts'] }, 450)
  gasta(3_400, 210, 31_000)
  escribe('texto', 'Ya lo veo: la renovación se programa con la vida del token en segundos, pero setTimeout espera milisegundos, así que salta casi enseguida y luego nunca más. Lo corrijo y dejo 30 segundos de margen.')
  herramienta(1_400, 'e1', { nombre: 'edit', titulo: 'edit', clase: 'edit', rutas: ['src/auth/token.ts'], diff: [{ ruta: 'src/auth/token.ts', antes: TOKEN_ANTES, despues: TOKEN_DESPUES }] }, 2_200)
  gasta(1_900, 1_250, 47_000)
  herramienta(800, 'x1', { nombre: 'bash', titulo: 'npm test -- auth', clase: 'execute', detalle: 'npm test -- auth', orden: 'npm test -- auth' }, 14_500, 'failed')
  gasta(3_100, 140, 52_000)
  escribe('texto', 'Una prueba falla: esperaba la renovación justo al caducar y en segundos. Era la prueba la que fijaba el fallo; la pongo al día en el siguiente paso.')
  pon(600, { tipo: 'recibo', estado: 'falla', frase: 'Falla 1 de 13 pruebas de auth: «renueva justo al caducar».', prueba: 'npm test -- auth' })
  pon(300, { tipo: 'fin', motivo: 'end_turn', ms: 58_000 })

  // te fuiste a comer: 41 minutos sin nada
  pon(41 * 60_000, { tipo: 'usuario', texto: 'Sigue, y que pasen todas las pruebas.' })
  pon(500, { tipo: 'relevo-proveedor', de: 'Claude · tu suscripción', a: 'OpenRouter · tu clave', texto: 'A tu suscripción de Claude no le quedaba sitio para este turno: lo sigue OpenRouter, con la misma conversación.' })
  gasta(21_000, 90, 0)
  escribe('pensamiento', 'La prueba fija el comportamiento viejo. La reescribo para el margen de 30 s y añado el caso sin red.')
  herramienta(800, 'r4', { nombre: 'read', titulo: 'read', clase: 'read', rutas: ['src/auth/token.test.ts'] }, 400)
  herramienta(1_100, 'e2', { nombre: 'edit', titulo: 'edit', clase: 'edit', rutas: ['src/auth/token.test.ts'], diff: [{ ruta: 'src/auth/token.test.ts', antes: PRUEBA_ANTES, despues: PRUEBA_DESPUES }] }, 1_900)
  gasta(2_600, 980, 26_000)
  herramienta(700, 'x2', { nombre: 'bash', titulo: 'npm test -- auth', clase: 'execute', detalle: 'npm test -- auth', orden: 'npm test -- auth' }, 13_800)
  herramienta(500, 'x3', { nombre: 'bash', titulo: 'npm run typecheck', clase: 'execute', detalle: 'npm run typecheck', orden: 'npm run typecheck' }, 9_200)
  gasta(1_800, 160, 29_000)
  escribe('texto', 'Listo. La sesión se renueva 30 segundos antes de caducar y, si no hay red, lo vuelve a intentar a los 5 segundos en vez de echarte. Pasan las 14 pruebas de auth y los tipos.')
  pon(500, { tipo: 'recibo', estado: 'verificado', frase: 'Pasan las 14 pruebas de auth y los tipos.', prueba: 'npm test -- auth' })
  pon(300, { tipo: 'aprendido', id: 'm-91', texto: 'En esta tienda, la renovación del token se programa en milisegundos y con 30 s de margen.', nuevo: true })
  pon(200, { tipo: 'fin', motivo: 'end_turn', ms: 49_000 })
  return ev
}

/** La película de muestra, para las piezas que abren una desde otro sitio (la hoja, «Mientras no estabas»). */
export const peliculaDeMuestra = async () => ({ ok: true as const, pelicula: peliculaDe(guion(), 'Claude · tu suscripción') })

export function PiezaPelicula({ tema }: { tema: 'noche' | 'dia' }) {
  useEffect(() => { vestirApp(PIEL_BASE, tema) }, [tema])
  const [abierta, setAbierta] = useState(true)
  const cargar = useCallback(peliculaDeMuestra, [])
  return (
    <div className="grid h-full place-items-center bg-fondo">
      {abierta ? <LaPelicula titulo="Arreglar la renovación de la sesión" cargar={cargar} onCerrar={() => setAbierta(false)} />
        : <button type="button" onClick={() => setAbierta(true)} className="rounded-full border border-linea px-4 py-2 text-[13px] text-texto-2">Ver cómo lo hizo</button>}
    </div>
  )
}
