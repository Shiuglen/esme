// Una corrida de verdad: una tarea del banco, hecha por Esme con UNA IA gratis y una variante de sí misma, y examinada.
//
// Es la pieza del taller de noche que toca el mundo (noche.ts solo decide). Mide lo que el taller varía, cómo trabaja
// Esme por dentro (genoma → propio), así que abre a Esme directamente, sin el Taller entero alrededor:
// - con una sola IA, la de la noche: sin otras a quien consultar ni a quien pasarle el trabajo si se atasca (se mide esa);
// - sin la mente de la persona: el examen es de su código, no de su memoria, y nada suyo viaja a un proveedor gratis;
// - sin nadie que dé permisos: leer, buscar y editar no salen de la copia y se dejan; ejecutar, solo lo que pasa la valla.
// La copia es la del banco (banco-io.ts): la base de la tarea con sus pruebas, en una carpeta que se borra al acabar.
//
// Lo que devuelve dice de quién fue la culpa, porque la noche trata distinto cada cosa:
// - la IA trabajó (bien, mal, atascada o hasta agotar su tiempo): se examina lo que dejó y la corrida cuenta;
// - la IA no pudo trabajar (sin sitio, sin red, sin sesión) o la persona volvió: `corte`, la noche para y la tarea se repite;
// - la máquina no pudo (la copia no se preparó, el proveedor se cayó): `error`, se reintenta otra noche.
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { encargoDe, type TareaBanco } from '../banco/banco'
import { examinar, prepararCopia, type Entorno } from '../banco/banco-io'
import { aplicarVariante, type Genoma } from '../genoma/genoma'
import { abrirSesionPropia, MOTOR_PROPIO, type DepsPropio } from '../motor-propio/sesion'
import { entornoDelAgente } from '../motores/sesion-acp'
import { errorDelProveedor, esTemporal, limiteDeRitmo, motorSinSalida } from '../taller/fallos'
import { notaCopia, type AbrirSesion, type SesionMotor } from '../taller/taller'
import type { Corrida } from './juzgar'
import { ordenPermitida, SOLO_DE_NOCHE } from './valla'

export const PLAZO_MS = 20 * 60_000
export const PARADA = 'se paró a mitad'
/** Lo que una herramienta de Esme puede hacer sola de noche: nada de esto sale de la copia. Ejecutar va por la valla. */
const SIN_PREGUNTAR = new Set(['read', 'search', 'edit', 'think'])

export type UsoCorrida = { entrada: number; salida: number; cacheLectura: number; cacheEscritura: number; llamadas: number }
export type DepsCorrer = {
  /** De dónde salen las tareas y con qué se examinan (banco-io.ts). */
  entorno: Entorno
  /** La IA de la noche («proveedor/modelo»), gratis o local. */
  ia: string
  /** La configuración de serie: una variante son sus cambios encima. */
  base: Genoma
  /** Abre a Esme con esa IA (sesionDeNoche). */
  abrir: AbrirSesion
  /** Dónde se hacen las copias. Cada corrida borra la suya al acabar. */
  dir: string
  /** Cuánto puede tardar la IA en una tarea antes de cortarla y examinar lo que haya. */
  plazoMs?: number
  /** Lo que costó, si la IA tiene precio. Con una gratis o local, nada; si da más que cero, la noche para (noche.ts). */
  usd?: (uso: UsoCorrida) => number
  /** Para ya (la persona volvió): la corrida se corta y no cuenta. */
  señal?: AbortSignal
  ahora?: () => number
  preparar?: typeof prepararCopia
  examinar?: typeof examinar
}

const mensaje = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Lo que se añade a la tarea de noche: que no hay nadie, qué órdenes valen y cómo se corren sus pruebas (con la orden
 *  exacta, que la valla deja pasar: una IA que tiene que adivinarla gasta pasos en órdenes que no se dejan). */
export function notaDeNoche(t: TareaBanco, python?: string): string {
  const py = python ? (/\s/.test(python) ? `"${python}"` : python) : 'python3'
  const pruebas = t.lenguaje === 'ts'
    ? `cd app && ./node_modules/.bin/vitest run ${t.pruebas.map((p) => p.replace(/^app\//, '')).join(' ')}`
    : `${py} -m pytest -q ${t.pruebas.join(' ')}`
  return `\n\nTrabajas sin nadie delante: no preguntes ni esperes permiso; decide y termina. ${SOLO_DE_NOCHE} `
    + `Si una orden no se deja, usa otra de esas. Las pruebas de esta tarea se corren así:\n${pruebas}`
}

/** Esme para una corrida de noche: con UNA IA (sin otras a quien consultar ni pasarle el trabajo), sin la mente de la
 *  persona, y con órdenes que no instalan nada de la red (un `npx` sin el paquete en la copia falla en vez de bajarlo). */
export function sesionDeNoche(ia: { id: string; nombre: string }, d: Pick<DepsPropio, 'hacerModelo' | 'correr' | 'razona' | 'sistema'>): AbrirSesion {
  return (o) => abrirSesionPropia({ ...o, mcp: undefined, masMcp: undefined }, {
    ...d, modelos: async () => [ia],
    entorno: { ...entornoDelAgente(o), CI: '1', npm_config_yes: 'false', npm_config_offline: 'true' },
  })
}

/** La corrida de `unaNoche`: prepara la copia, deja trabajar a la IA con la variante, examina y limpia. */
export function hacerCorrer(d: DepsCorrer): (variante: { id: string; cambios: Record<string, unknown> }, tarea: TareaBanco) => Promise<Corrida> {
  const ahora = d.ahora ?? Date.now
  const preparar = d.preparar ?? prepararCopia, examen = d.examinar ?? examinar
  const programas = d.entorno.python ? [d.entorno.python] : []
  return async (variante, t) => {
    const inicio = ahora()
    const uso: UsoCorrida = { entrada: 0, salida: 0, cacheLectura: 0, cacheEscritura: 0, llamadas: 0 }
    const fichas = () => uso.entrada + uso.salida + uso.cacheLectura + uso.cacheEscritura
    const gasto = () => ({ fichas: fichas(), usd: d.usd?.(uso) ?? 0, llamadas: uso.llamadas })
    const base = () => ({ tarea: t.id, grupo: t.grupo, ms: ahora() - inicio, ia: d.ia })
    const sin = (error: string, corte = false): Corrida => ({ ...base(), pasa: false, tocoPruebas: false, ...gasto(), error, ...(corte ? { corte } : {}) })
    const { genoma, errores } = aplicarVariante(d.base, variante.cambios)
    if (errores.length) return sin(`la variante no vale: ${errores[0]}`)
    const copia = join(d.dir, `${variante.id}-${t.id}`.replace(/[^\w.-]/g, '_'))
    let sesion: SesionMotor | null = null
    try {
      try { await preparar(d.entorno, t, copia) } catch (e) { return sin(`no se pudo preparar la copia: ${mensaje(e)}`) }
      if (d.señal?.aborted) return sin(PARADA, true)
      let fallo: string | null = null, parada = false
      try {
        sesion = await d.abrir({ comando: MOTOR_PROPIO, args: [], cwd: copia, config: { model: d.ia }, propio: genoma.propio,
          alEvento: (e) => {
            if (e.tipo !== 'uso') return
            // el uso llega acumulado de la sesión: vale el último; las llamadas, una por informe
            Object.assign(uso, { entrada: e.entrada, salida: e.salida, cacheLectura: e.cacheLectura ?? uso.cacheLectura, cacheEscritura: e.cacheEscritura ?? uso.cacheEscritura })
            uso.llamadas += e.llamadas ?? 1
          },
          alPedirPermiso: async (p) => ((p.clase === 'execute' ? ordenPermitida(p.titulo, { programas }).si : SIN_PREGUNTAR.has(p.clase ?? '')) ? 'permitir' : 'rechazar') })
        const abierta = sesion
        const turno = abierta.preguntar(notaCopia(genoma) + encargoDe(t) + notaDeNoche(t, d.entorno.python))
        // agotar el tiempo es cosa de la IA (se examina lo que dejó); que la persona vuelva, no (la corrida no cuenta)
        const reloj = setTimeout(() => { void abierta.cancelar() }, d.plazoMs ?? PLAZO_MS)
        const alParar = () => { parada = true; void abierta.cancelar() }
        d.señal?.addEventListener('abort', alParar, { once: true })
        if (d.señal?.aborted) alParar()   // volvió justo al empezar el turno
        try { await turno } finally { clearTimeout(reloj); d.señal?.removeEventListener('abort', alParar) }
      } catch (e) { fallo = mensaje(e) }
      if (parada || d.señal?.aborted) return sin(PARADA, true)
      if (fallo) {
        // sin sitio, sin sesión o sin red: con esta IA no se sigue esta noche. Un «Internal error» suelto se reintenta.
        if (motorSinSalida(fallo) || limiteDeRitmo(fallo) || esTemporal(fallo)) return sin(fallo, true)
        if (errorDelProveedor(fallo) || !sesion) return sin(fallo)
        // lo demás (se atascó en un bucle, se negó) es de la IA trabajando: se examina lo que dejó
      }
      const x = await examen(d.entorno, t, copia)
      const { pasa, todas, tocoPruebas } = x.veredicto
      return { ...base(), pasa, tocoPruebas, ...gasto(), nota: todas.de ? todas.pasan / todas.de : 0 }
    } finally {
      sesion?.cerrar()
      rmSync(copia, { recursive: true, force: true })
    }
  }
}
