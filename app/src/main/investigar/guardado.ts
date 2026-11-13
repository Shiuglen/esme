// Lo que queda de una investigación, para volver a comprobarla meses después sin fiarse de nadie: `informe.md` (lo que
// lee la persona) y `fuentes.json` (cada URL con la fecha en que se leyó, el sha256 del texto que se leyó y las citas
// que salieron de ella). `recomprobar` vuelve a descargar cada fuente y busca otra vez cada cita, con la misma
// comprobación mecánica: dice qué citas siguen, cuáles ya no están (la página cambió) y qué enlaces murieron.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { NivelEsfuerzo } from '../esfuerzo/niveles'
import { comprobarCita, prepararTexto } from './citas'
import { comprobarInforme } from './informe'
import { MAX_TEXTO_LEIDO, sha256, type FuenteGuardada, type ResultadoInvestigacion, type Web } from './nucleo'
import { reciboDeRecomprobacion } from './recibo'
import type { AfirmacionComprobada, Contradiccion, ReciboInvestigacion, Recomprobacion } from './tipos'

export const VERSION_GUARDADO = 1
export const INFORME = 'informe.md'
export const FUENTES = 'fuentes.json'

export type Guardado = {
  version: number
  id: string
  pregunta: string
  esfuerzo: NivelEsfuerzo
  creada: number
  subpreguntas: string[]
  fuentes: FuenteGuardada[]
  afirmaciones: AfirmacionComprobada[]
  contradicciones: Contradiccion[]
  recibo: ReciboInvestigacion
  /** cada vez que se volvió a mirar, la más reciente al final */
  recomprobaciones: Recomprobacion[]
}

// escribir y luego renombrar: un corte a medias no deja un fichero roto
async function escribirAtomico(ruta: string, texto: string): Promise<void> {
  await writeFile(`${ruta}.tmp`, texto, 'utf8')
  await rename(`${ruta}.tmp`, ruta)
}

export async function guardar(carpeta: string, o: { id: string; pregunta: string; esfuerzo: NivelEsfuerzo; creada: number }, r: ResultadoInvestigacion): Promise<Guardado> {
  await mkdir(carpeta, { recursive: true })
  const g: Guardado = {
    version: VERSION_GUARDADO, ...o, subpreguntas: r.subpreguntas, fuentes: r.fuentes, afirmaciones: r.comprobadas,
    contradicciones: r.contradicciones, recibo: r.recibo, recomprobaciones: [],
  }
  await escribirAtomico(join(carpeta, INFORME), r.informe)
  await escribirAtomico(join(carpeta, FUENTES), JSON.stringify(g, null, 2))
  return g
}

export async function leerGuardado(carpeta: string): Promise<{ guardado: Guardado; informe: string }> {
  const g = JSON.parse(await readFile(join(carpeta, FUENTES), 'utf8')) as Guardado
  if (!g || typeof g !== 'object' || !Array.isArray(g.fuentes) || typeof g.version !== 'number') throw new Error('fuentes.json no tiene la forma esperada.')
  if (g.version > VERSION_GUARDADO) throw new Error(`fuentes.json es de una versión más nueva de Esme (${g.version}).`)
  let informe = ''
  try { informe = await readFile(join(carpeta, INFORME), 'utf8') } catch { /* sin informe: solo se miran las citas */ }
  return { guardado: { ...g, recomprobaciones: g.recomprobaciones ?? [], contradicciones: g.contradicciones ?? [], afirmaciones: g.afirmaciones ?? [] }, informe }
}

/** Vuelve a descargar cada fuente y busca otra vez cada cita. No toca el informe; devuelve lo que vio. */
export async function recomprobar(g: Pick<Guardado, 'fuentes'>, informe: string, leer: Web['leer'], ahora: () => number = Date.now, signal?: AbortSignal): Promise<Recomprobacion> {
  const fuentes: Recomprobacion['fuentes'] = []
  const citas: Recomprobacion['citas'] = []
  for (const f of g.fuentes) {
    if (signal?.aborted) throw new Error('Se paró.')
    let texto: string
    try { texto = (await leer(f.url, signal)).texto.slice(0, MAX_TEXTO_LEIDO) } catch (e) {
      fuentes.push({ url: f.url, estado: 'muerta', error: e instanceof Error ? e.message : String(e) })
      for (const c of f.citas) citas.push({ n: c.n, url: f.url, estado: 'muerta' })
      continue
    }
    const igual = sha256(texto) === f.sha256
    fuentes.push({ url: f.url, estado: igual ? 'igual' : 'cambio' })
    // aunque la página haya cambiado, la cita puede seguir: se busca otra vez, letra a letra
    const prep = prepararTexto(texto)
    for (const c of f.citas) citas.push({ n: c.n, url: f.url, estado: igual || comprobarCita(c.cita, prep).ok ? 'sigue' : 'cambio' })
  }
  citas.sort((a, b) => a.n - b.n)
  const siguen = citas.filter((c) => c.estado === 'sigue').length
  const cambiaron = citas.filter((c) => c.estado === 'cambio').length
  const muertas = citas.filter((c) => c.estado === 'muerta').length
  const citasRotas = informe ? comprobarInforme(informe, citas.map((c) => c.n)).rotas.length : 0
  const { estado, frase } = reciboDeRecomprobacion({ siguen, cambiaron, muertas, citasRotas })
  return { cuando: ahora(), fuentes, citas, siguen, cambiaron, muertas, citasRotas, estado, frase }
}

/** Apunta la recomprobación en `fuentes.json` (se guardan todas: así se ve cuándo empezó a fallar una cita). */
export async function apuntarRecomprobacion(carpeta: string, r: Recomprobacion): Promise<void> {
  const { guardado } = await leerGuardado(carpeta)
  guardado.recomprobaciones = [...guardado.recomprobaciones, r].slice(-50)
  await escribirAtomico(join(carpeta, FUENTES), JSON.stringify(guardado, null, 2))
}
