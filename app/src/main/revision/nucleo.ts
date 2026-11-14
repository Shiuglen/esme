// La revisión con prueba, de principio a fin: leer el cambio, correr las pruebas en la base y en la cabeza, pedir la
// revisión a una IA de otro laboratorio (y a una tercera con A fondo o Máximo), tirar lo que no apunta a una línea real
// y dejar el recibo. Sin Electron: lo de fuera (GitHub, las IAs, las órdenes) entra por `DepsRevision`.
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { NivelEsfuerzo } from '../esfuerzo/niveles'
import type { Generar, IA } from '../investigar/nucleo'
import { comoComprobar as comoComprobarReal, type ComoComprobar } from '../taller/comprobable'
import { gitReal, raizRepo, type Git } from '../taller/copias'
import { autorDe, elegirRevisores, laboratorioDe, type Modelo } from './autoria'
import { diffNumerado, indiceDeLineas, leerDiff, tamañoDiff } from './diff'
import { clasificar, fallosDeSalida, type Clasificacion } from './fallos'
import { leerUrlPR, type PR, type RefPR } from './github'
import { comprobarHallazgos, pedidoDeRevision, pedirRevision, type Descartado, type Hallazgo, type HallazgoValido } from './hallazgos'
import { abrirLados, correrLado, leerLocal, prestarDependencias, traerPR, type Corrida } from './lados'
import { reciboDeRevision } from './recibo'
import type { EntradaRevision, FaseRevision, LadoPrueba, OrigenRevision, ReciboRevision, Revisor } from './tipos'

export type DepsRevision = {
  /** dónde se hacen las copias de cada revisión (se borran al acabar) */
  dir: string
  modelos(): Promise<Modelo[]>
  hacerIA(m: Modelo): IA
  leerPR(ref: RefPR): Promise<PR>
  token?(): Promise<string | null>
  /** la IA que hizo la rama, si la hizo una tarea de Esme («proveedor/modelo») */
  iaDeLaRama?(repo: string, cabeza: string): Promise<string | null>
  generar?: Generar
  git?: Git
  comoComprobar?(dir: string): Promise<ComoComprobar | null>
  correr?(dir: string, orden: string, o: { senal?: AbortSignal; plazoMs?: number }): Promise<Corrida>
  traer?: typeof traerPR
  plazoMs?: number
  progreso?(fase: FaseRevision, texto: string): void
  senal?: AbortSignal
  ahora?: () => number
}

export type Pedido = { entrada: EntradaRevision; esfuerzo: NivelEsfuerzo; probar: boolean; id: string }
export type ResultadoRevision = {
  titulo: string; origen: OrigenRevision; cabeza: string
  hallazgos: HallazgoValido[]; descartados: Descartado[]; recibo: ReciboRevision
}

const CON_SEGUNDO: readonly NivelEsfuerzo[] = ['a-fondo', 'maximo']

/** El origen ya validado de lo que se pide revisar, o el porqué no. */
export function origenDe(e: unknown): { url: string; ref: RefPR; carpeta?: string } | { carpeta: string; base: string; cabeza: string } | { error: string } {
  if (!e || typeof e !== 'object') return { error: 'Di qué revisar: la URL de una PR o una carpeta con su rama base.' }
  const x = e as Record<string, unknown>
  const carpeta = typeof x.carpeta === 'string' && x.carpeta.trim() ? x.carpeta.trim() : undefined
  if (typeof x.url === 'string') {
    const ref = leerUrlPR(x.url)
    return ref ? { url: x.url.trim(), ref, ...(carpeta ? { carpeta } : {}) } : { error: 'Esa URL no es una PR de GitHub (https://github.com/dueño/repo/pull/N).' }
  }
  if (!carpeta) return { error: 'Falta la carpeta del repositorio.' }
  if (typeof x.base !== 'string' || !x.base.trim()) return { error: 'Falta la rama base (por ejemplo, main).' }
  // nada que git pueda leer como opción
  const ok = (r: string) => /^[\w./@^~{}-]+$/.test(r) && !r.startsWith('-')
  const cabeza = typeof x.cabeza === 'string' && x.cabeza.trim() ? x.cabeza.trim() : 'HEAD'
  if (!ok(x.base.trim()) || !ok(cabeza)) return { error: 'Ese nombre de rama no vale.' }
  return { carpeta, base: x.base.trim(), cabeza }
}

const ladoDe = (c: ComoComprobar, r: Corrida): LadoPrueba =>
  ({ orden: c.orden, carpeta: c.carpeta, ok: r.ok, ...(r.codigo ? { codigo: r.codigo } : {}), ...(r.motivo ? { motivo: r.motivo } : {}), ms: r.ms, fallos: r.ok === false ? fallosDeSalida(r.salida) : [] })

export async function revisar(p: Pedido, d: DepsRevision): Promise<ResultadoRevision> {
  const t0 = (d.ahora ?? Date.now)()
  const git = d.git ?? gitReal
  const aviso = (f: FaseRevision, t: string) => d.progreso?.(f, t)
  const parado = () => { if (d.senal?.aborted) throw new Error('La paraste.') }
  const o = origenDe(p.entrada)
  if ('error' in o) throw new Error(o.error)

  // 1. El cambio
  aviso('leer', 'Leyendo el cambio')
  let titulo: string, cuerpo = '', diff: string, textos: string[], shas: { base: string; cabeza: string }
  let origen: OrigenRevision, repo: string | null = null, deDondePrestar: string | null = null, iaDeLaRama: string | null = null
  let pr: PR | null = null
  if ('url' in o) {
    pr = await d.leerPR(o.ref)
    titulo = pr.titulo; cuerpo = pr.cuerpo; diff = pr.diff; textos = pr.textos; shas = { base: pr.base, cabeza: pr.cabeza }
    origen = { tipo: 'github', url: o.url, ...o.ref }
    deDondePrestar = o.carpeta ?? null
  } else {
    repo = await raizRepo(o.carpeta, git)
    if (!repo) throw new Error('Esa carpeta no es un repositorio git.')
    const l = await leerLocal(repo, o.base, o.cabeza, git)
    diff = l.diff; textos = l.textos; shas = { base: l.base, cabeza: l.cabeza }
    titulo = textos.at(-1)?.split('\n')[0] || `${o.cabeza} frente a ${o.base}`
    origen = { tipo: 'local', carpeta: o.carpeta, base: o.base, cabeza: o.cabeza }
    deDondePrestar = repo
    iaDeLaRama = (await d.iaDeLaRama?.(repo, o.cabeza).catch(() => null)) ?? null
  }
  const ficheros = leerDiff(diff)
  if (!ficheros.length) throw new Error('No hay cambios entre la base y la cabeza.')
  const indice = indiceDeLineas(ficheros)
  const numerado = diffNumerado(ficheros)

  // 2. Quién revisa: de otro laboratorio que quien escribió
  const autor = iaDeLaRama ? laboratorioDe(iaDeLaRama) : autorDe([cuerpo, ...textos])
  const elegidos = elegirRevisores(await d.modelos(), autor, CON_SEGUNDO.includes(p.esfuerzo))
  if (!elegidos.primero) throw new Error('Esme aún no tiene con qué revisar: conecta una IA en Ajustes.')

  // 3. La prueba: base y cabeza, cada una en su copia
  let base: LadoPrueba | null = null, cabeza: LadoPrueba | null = null, notaPrueba: string | undefined, prestadas: string[] = []
  if (!p.probar) notaPrueba = 'Sin pruebas: en una PR de GitHub corren código de otra persona en tu ordenador, y no se pidieron.'
  else {
    parado()
    const dir = join(d.dir, p.id)
    try {
      aviso('copias', 'Preparando la base y la cabeza en copias aisladas')
      if (pr) repo = await (d.traer ?? traerPR)({ clon: pr.clonBase, numero: pr.ref.numero, base: shas.base, cabeza: shas.cabeza, dir, token: await d.token?.(), git })
      const lados = await abrirLados(repo!, shas, join(dir, 'lados'), git)
      try {
        const como = d.comoComprobar ?? comoComprobarReal
        const c = (await como(lados.cabeza)) ?? (await como(lados.base))
        if (!c) notaPrueba = 'El proyecto no trae con qué comprobarse (ni pruebas ni tipos que se puedan correr).'
        else {
          if (deDondePrestar) prestadas = await prestarDependencias(deDondePrestar, c.carpeta, [lados.base, lados.cabeza])
          const correr = d.correr ?? ((x: string, orden: string, oo: { senal?: AbortSignal; plazoMs?: number }) => correrLado(x, orden, oo))
          parado()
          aviso('base', `Corriendo ${c.orden} en la base`)
          base = ladoDe(c, await correr(join(lados.base, c.carpeta), c.orden, { senal: d.senal, plazoMs: d.plazoMs }))
          parado()
          aviso('cabeza', `Corriendo ${c.orden} en la cabeza`)
          cabeza = ladoDe(c, await correr(join(lados.cabeza, c.carpeta), c.orden, { senal: d.senal, plazoMs: d.plazoMs }))
          if (base.ok === null || cabeza.ok === null) {
            const m = (base.ok === null ? base.motivo : cabeza.motivo)
            notaPrueba = m === 'tiempo' ? 'se acabó el tiempo' : m === 'parada' ? 'la paraste' : 'la orden no pudo correr aquí (¿faltan las dependencias?)'
          }
        }
      } finally { await lados.cerrar() }
    } catch (e) {
      if (d.senal?.aborted) throw e
      notaPrueba = `No se pudieron preparar las copias: ${e instanceof Error ? e.message : String(e)}`
      base = cabeza = null
    } finally { await rm(dir, { recursive: true, force: true }).catch(() => {}) }
  }
  const clasificacion: Clasificacion = base && cabeza
    ? clasificar(base, cabeza) : { veredicto: 'sin-saber', rompe: [], arregla: [], yaRoto: [] }

  // 4. La revisión
  parado()
  const quienes = [elegidos.primero, elegidos.segundo].filter((x): x is Modelo => !!x)
  aviso('revisar', `Revisa ${quienes.map((m) => m.nombre).join(' y ')}`)
  const textoPrueba = !base || !cabeza ? (notaPrueba ?? 'No se corrieron.')
    : `${cabeza.orden}: base ${base.ok ? 'pasa' : base.ok === false ? 'falla' : 'no corrió'}, cabeza ${cabeza.ok ? 'pasa' : cabeza.ok === false ? 'falla' : 'no corrió'}.`
      + (clasificacion.rompe.length ? ` Rompe: ${clasificacion.rompe.join(', ')}.` : '')
      + (clasificacion.arregla.length ? ` Arregla: ${clasificacion.arregla.join(', ')}.` : '')
      + (clasificacion.yaRoto.length ? ` Ya fallaba: ${clasificacion.yaRoto.join(', ')}.` : '')
  const pedido = pedidoDeRevision({ titulo, cuerpo, diff: numerado.texto, truncado: numerado.truncado, prueba: textoPrueba })
  const ias = quienes.map((m) => ({ m, ia: d.hacerIA(m) }))
  const respuestas = await Promise.all(ias.map(({ ia }) => pedirRevision(ia, pedido, { generar: d.generar, signal: d.senal })))
  parado()

  // 5. La comprobación mecánica
  aviso('comprobar', 'Comprobando que cada hallazgo apunta a una línea del cambio')
  const porRevisor = respuestas.map((r, i) => ({ revisor: ias[i].m.nombre, hallazgos: r.hallazgos ?? ([] as Hallazgo[]) }))
  const { validos, descartados } = comprobarHallazgos(porRevisor, indice, clasificacion)
  const revisores: Revisor[] = respuestas.map((r, i) => ({
    nombre: ias[i].m.nombre, id: ias[i].m.id, laboratorio: laboratorioDe(ias[i].m.id), ok: r.hallazgos !== null,
    ...(r.error ? { error: r.error } : {}), hallazgos: r.hallazgos?.length ?? 0, descartados: descartados.filter((x) => x.revisor === ias[i].m.nombre).length,
    fichas: { entrada: r.entrada, salida: r.salida },
  }))
  const fichas = respuestas.reduce((a, r) => ({ entrada: a.entrada + r.entrada, salida: a.salida + r.salida }), { entrada: 0, salida: 0 })
  const coste = respuestas.every((r) => r.coste !== null) ? respuestas.reduce((a, r) => a + r.coste!, 0) : null
  const recibo = reciboDeRevision({
    base, cabeza, clasificacion, notaPrueba, prestadas, validos, descartados, indice, revisores,
    autor, independiente: elegidos.independiente, fichas, coste, ms: (d.ahora ?? Date.now)() - t0,
    diff: { ...tamañoDiff(ficheros), truncado: numerado.truncado },
  })
  aviso('lista', recibo.frase)
  return { titulo, origen, cabeza: shas.cabeza, hallazgos: validos, descartados, recibo }
}
