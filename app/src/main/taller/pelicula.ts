// La tarea como una película: lo que hizo tu IA, paso a paso, para verlo otra vez arrastrando una línea de tiempo.
// Sale de los eventos que la tarea ya guarda (con su hora desde el 25-oct), igual que la traza (traza.ts): es pura, el
// Taller la calcula con el historial y a la vista solo viaja la película, no los miles de eventos.
//
// Cómo se monta:
// - Cada fotograma es algo que se puede contar en una frase: tu pedido, lo que dijo, lo que pensó, cada herramienta (con
//   los ficheros que tocó y cómo quedaron), el recuerdo con que empezó, lo que aprendió, tu permiso, el relevo a otro
//   proveedor o a otra conversación, la subida de modelo, el recibo de la comprobación, lo retomado y los fallos.
// - Los trozos seguidos de texto (o de pensamiento) son un solo fotograma; una herramienta que se actualiza (pendiente,
//   en marcha, hecha) también: queda con su último estado y aparece cuando empezó.
// - El reloj de la película recorta los silencios: un hueco de más de 20 s (esperarte, la noche entre dos pedidos) dura
//   20 s y queda apuntado como un corte, con lo que duró de verdad. Sin horas (tareas de antes), cada paso dura 1 s.
// - Las fichas se cuentan como el Taller (uso.ts): el acumulado de la sesión o el del turno, sin saltos imposibles. Se
//   separan las nuevas de las releídas (la caché), que es adónde se va el gasto. El coste, solo si el proveedor lo dice.
// - Para que la vista no cargue con una tarea de 100.000 eventos: 800 fotogramas como mucho (los que cuentan la historia
//   no se tiran nunca) y un presupuesto para el texto de los ficheros.
import type { EventoGuardado } from './taller'
import { deltaDeUso, type Estado } from './uso'

export type ClaseFotograma = 'pedido' | 'dijo' | 'penso' | 'herramienta' | 'plan' | 'recuerdo' | 'aprendido' | 'permiso'
  | 'relevo' | 'modelo' | 'recibo' | 'retomada' | 'fallo' | 'fin'
export type CambioFichero = { ruta: string; mas: number; menos: number; antes?: string; despues?: string; recortado: boolean }
export type Fotograma = {
  n: number
  t: number               // ms en la película (con los silencios recortados)
  real: number | null     // la hora de verdad, si la hay
  clase: ClaseFotograma
  texto: string           // lo que se ve, recortado
  turno: number
  proveedor: string       // quién trabajaba en ese momento
  herramienta?: { id: string; clase?: string; titulo?: string; nombre?: string; detalle?: string; estado?: string; rutas?: string[]; orden?: string }
  cambios?: CambioFichero[]
  estado?: string         // recibo: verificado, falla…; permiso: concedido o no; relevo: proveedor o contexto; fin: el motivo
  ms?: number             // fin: lo que duró el turno de verdad
  fichas: { nuevas: number; releidas: number }   // acumuladas al acabar este fotograma
  coste?: number          // acumulado, si el proveedor lo dice
}
export type Pelicula = {
  duracion: number
  conHoras: boolean
  fotogramas: Fotograma[]
  omitidos: number
  densidad: number[]      // DENSIDAD cubos con cuántas señales hubo (el pulso de la línea de tiempo)
  cortes: { t: number; ms: number }[]
  ficheros: { ruta: string; veces: number; mas: number; menos: number }[]
  fichas: { nuevas: number; releidas: number }
  coste?: { cantidad: number; moneda: string }
  turnos: number
}

export const SILENCIO_PELICULA_MS = 20_000
export const MAX_FOTOGRAMAS = 800
export const DENSIDAD = 120
const MAX_TEXTO = 420
const MAX_FICHERO = 6_000            // caracteres de cada lado de un cambio
const PRESUPUESTO_FICHEROS = 1_200_000   // en toda la película: lo que pase de aquí se cuenta, no se manda
const SIN_HORA_MS = 1_000

/** Lo que cuenta la historia: nunca se tira al recortar. */
const CLAVE = new Set<ClaseFotograma>(['pedido', 'recuerdo', 'aprendido', 'permiso', 'relevo', 'modelo', 'recibo', 'retomada', 'fallo', 'fin'])

const recorta = (s: string, n = MAX_TEXTO) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t
}

/** Líneas que entran y salen entre dos versiones de un fichero (multiconjunto de líneas: rápido y suficiente para contar). */
export function contarCambio(antes: string | undefined, despues: string | undefined): { mas: number; menos: number } {
  const a = antes ? antes.split('\n') : []
  const d = despues ? despues.split('\n') : []
  const quedan = new Map<string, number>()
  for (const l of a) quedan.set(l, (quedan.get(l) ?? 0) + 1)
  let mas = 0
  for (const l of d) { const k = quedan.get(l) ?? 0; if (k > 0) quedan.set(l, k - 1); else mas++ }
  let menos = 0
  for (const k of quedan.values()) menos += k
  return { mas, menos }
}

type Fichas = { nuevas: number; releidas: number }

export function peliculaDe(eventos: EventoGuardado[], proveedorInicial: string): Pelicula {
  const conHoras = eventos.length > 0 && eventos.every((e) => typeof e.ts === 'number')
  // el reloj de la película
  const cortes: Pelicula['cortes'] = []
  const tiempos: number[] = []
  let reloj = 0
  for (let i = 0; i < eventos.length; i++) {
    if (!conHoras) { reloj = i * SIN_HORA_MS; tiempos.push(reloj); continue }
    if (i > 0) {
      const hueco = eventos[i]!.ts! - eventos[i - 1]!.ts!
      if (hueco > SILENCIO_PELICULA_MS) { cortes.push({ t: reloj, ms: hueco }); reloj += SILENCIO_PELICULA_MS }
      else reloj += Math.max(0, hueco)
    }
    tiempos.push(reloj)
  }
  const duracion = tiempos.length ? tiempos[tiempos.length - 1]! + (conHoras ? 0 : SIN_HORA_MS) : 0

  const fotos: Fotograma[] = []
  const porHerramienta = new Map<string, Fotograma>()
  const crudo = new Map<Fotograma, string>()
  const fichas: Fichas = { nuevas: 0, releidas: 0 }
  let coste: { cantidad: number; moneda: string } | undefined
  let estadoUso: Estado | undefined
  let ventana = 0
  let proveedor = proveedorInicial
  let turno = 0
  const densidad = new Array<number>(DENSIDAD).fill(0)

  const nuevo = (i: number, clase: ClaseFotograma, texto: string, extra: Partial<Fotograma> = {}): Fotograma => {
    const e = eventos[i]!
    const f: Fotograma = { n: fotos.length, t: tiempos[i]!, real: e.ts ?? null, clase, texto: recorta(texto), turno: Math.max(turno, 1),
      proveedor, fichas: { ...fichas }, ...(coste ? { coste: coste.cantidad } : {}), ...extra }
    fotos.push(f)
    return f
  }
  const ultima = () => fotos[fotos.length - 1]
  // al acabar cada evento, el último fotograma lleva lo gastado hasta ahí
  const sellar = () => { const f = ultima(); if (f) { f.fichas = { ...fichas }; if (coste) f.coste = coste.cantidad } }

  for (let i = 0; i < eventos.length; i++) {
    const e = eventos[i]!
    if (duracion > 0) densidad[Math.min(DENSIDAD - 1, Math.floor((tiempos[i]! / duracion) * DENSIDAD))]!++
    switch (e.tipo) {
      case 'usuario':
        turno++
        nuevo(i, 'pedido', e.texto)
        break
      case 'texto':
      case 'pensamiento': {
        const clase = e.tipo === 'texto' ? 'dijo' : 'penso'
        const u = ultima()
        if (u && u.clase === clase && u.turno === Math.max(turno, 1)) {
          // los trozos llegan partidos por cualquier sitio (también entre dos palabras): se juntan en crudo y se recorta al final
          const antes = crudo.get(u) ?? u.texto
          if (antes.length <= MAX_TEXTO) { const junto = antes + e.texto; crudo.set(u, junto); u.texto = recorta(junto) }
        } else if (e.texto.trim()) crudo.set(nuevo(i, clase, e.texto), e.texto)
        break
      }
      case 'herramienta': {
        let f = porHerramienta.get(e.id)
        const datos = { id: e.id, ...(e.clase ? { clase: e.clase } : {}), ...(e.titulo ? { titulo: e.titulo } : {}), ...(e.estado ? { estado: e.estado } : {}),
          ...(e.nombre ? { nombre: e.nombre } : {}), ...(e.detalle ? { detalle: recorta(e.detalle, 200) } : {}),
          ...(e.rutas?.length ? { rutas: e.rutas } : {}), ...(e.orden ? { orden: recorta(e.orden, 200) } : {}) }
        if (!f) { f = nuevo(i, 'herramienta', e.titulo ?? e.nombre ?? e.clase ?? 'Herramienta', { herramienta: datos }); porHerramienta.set(e.id, f) }
        else { f.herramienta = { ...f.herramienta!, ...datos }; if (e.titulo) f.texto = recorta(e.titulo) }
        if (e.diff?.length) {
          const previos = new Map((f.cambios ?? []).map((c) => [c.ruta, c]))
          for (const d of e.diff) {
            const { mas, menos } = contarCambio(d.antes, d.despues)
            previos.set(d.ruta, { ruta: d.ruta, mas, menos, ...(d.antes !== undefined ? { antes: d.antes } : {}), despues: d.despues, recortado: false })
          }
          f.cambios = [...previos.values()]
        }
        break
      }
      case 'plan': {
        const u = ultima()
        const texto = `Un plan de ${e.pasos.length} ${e.pasos.length === 1 ? 'paso' : 'pasos'}: ${e.pasos.map((p) => p.texto).join(', ')}`
        // el plan se reescribe a menudo (cada paso que se marca): si no ha pasado nada entre medias, es el mismo fotograma
        if (u && u.clase === 'plan' && u.turno === Math.max(turno, 1)) u.texto = recorta(texto)
        else nuevo(i, 'plan', texto)
        break
      }
      case 'herencia':
        if (e.primero) nuevo(i, 'recuerdo', `Me acuerdo: ${e.primero.texto}`, { estado: e.primero.fuente })
        else if (e.recuerdos > 0) nuevo(i, 'recuerdo', `Empezó con ${e.recuerdos} ${e.recuerdos === 1 ? 'recuerdo' : 'recuerdos'} de tu memoria`)
        break
      case 'aprendido':
        nuevo(i, 'aprendido', `Aprendí: ${e.texto}`)
        break
      case 'permiso':
        nuevo(i, 'permiso', e.titulo, { estado: e.concedido ? 'concedido' : 'denegado' })
        break
      case 'relevo-proveedor':
        proveedor = e.a
        nuevo(i, 'relevo', e.texto, { estado: 'proveedor' })
        break
      case 'relevo-contexto':
        estadoUso = estadoUso ? { ...estadoUso, reabierta: true } : estadoUso
        nuevo(i, 'relevo', e.texto, { estado: 'contexto' })
        break
      case 'escalera':
        if (e.accion === 'subir' || e.accion === 'empezar') nuevo(i, 'modelo', e.texto, { estado: e.accion })
        break
      case 'recibo':
        nuevo(i, 'recibo', e.frase, { estado: e.estado })
        break
      case 'retomada':
        nuevo(i, 'retomada', e.texto, { estado: e.por })
        break
      case 'fallo':
        nuevo(i, 'fallo', e.mensaje)
        break
      case 'fin':
        // la frase la pone la vista (motivoFin), como en la hoja
        nuevo(i, 'fin', '', { estado: e.motivo, ms: e.ms })
        break
      case 'contexto':
        ventana = e.total || ventana
        if (e.coste) coste = { cantidad: e.coste.cantidad, moneda: e.coste.moneda }
        break
      case 'uso': {
        const d = deltaDeUso({ entrada: e.entrada, salida: e.salida, pensamiento: e.pensamiento ?? 0,
          ...(e.cacheLectura != null ? { cacheLectura: e.cacheLectura } : {}), ...(e.cacheEscritura != null ? { cacheEscritura: e.cacheEscritura } : {}) }, estadoUso, ventana, e.modo)
        estadoUso = d.estado
        fichas.nuevas += d.delta.entrada + d.delta.salida + d.delta.pensamiento + (d.delta.cacheEscritura ?? 0)
        fichas.releidas += d.delta.cacheLectura ?? 0
        break
      }
      default:
        break
    }
    sellar()
  }

  // lo que cuesta mandarla: primero, 800 fotogramas como mucho, sin tirar los que cuentan la historia
  let elegidos = fotos
  let omitidos = 0
  if (fotos.length > MAX_FOTOGRAMAS) {
    const tocan = (f: Fotograma) => CLAVE.has(f.clase) || !!f.cambios?.length
    const fijos = fotos.filter(tocan)
    const resto = fotos.filter((f) => !tocan(f))
    const sitio = Math.max(0, MAX_FOTOGRAMAS - fijos.length)
    const paso = resto.length / Math.max(1, sitio)
    const muestra = new Set(sitio ? Array.from({ length: Math.min(sitio, resto.length) }, (_, k) => resto[Math.floor(k * paso)]!) : [])
    elegidos = fotos.filter((f) => tocan(f) || muestra.has(f)).slice(0, Math.max(MAX_FOTOGRAMAS, fijos.length))
    omitidos = fotos.length - elegidos.length
  }
  // y el texto de los ficheros, hasta el presupuesto; lo demás se cuenta pero no viaja
  let gastado = 0
  const ficheros = new Map<string, { ruta: string; veces: number; mas: number; menos: number }>()
  const salida = elegidos.map((f, n) => {
    if (!f.cambios) return { ...f, n }
    const cambios = f.cambios.map((c) => {
      const r = ficheros.get(c.ruta) ?? { ruta: c.ruta, veces: 0, mas: 0, menos: 0 }
      r.veces++; r.mas += c.mas; r.menos += c.menos; ficheros.set(c.ruta, r)
      const antes = c.antes?.slice(0, MAX_FICHERO), despues = c.despues?.slice(0, MAX_FICHERO)
      const peso = (antes?.length ?? 0) + (despues?.length ?? 0)
      const recortado = (c.antes?.length ?? 0) > MAX_FICHERO || (c.despues?.length ?? 0) > MAX_FICHERO
      if (gastado + peso > PRESUPUESTO_FICHEROS) return { ruta: c.ruta, mas: c.mas, menos: c.menos, recortado: true }
      gastado += peso
      return { ruta: c.ruta, mas: c.mas, menos: c.menos, ...(antes !== undefined ? { antes } : {}), ...(despues !== undefined ? { despues } : {}), recortado }
    })
    return { ...f, n, cambios }
  })

  return {
    duracion, conHoras, fotogramas: salida, omitidos, densidad, cortes,
    ficheros: [...ficheros.values()].sort((a, b) => b.veces - a.veces || (b.mas + b.menos) - (a.mas + a.menos)),
    fichas: { ...fichas }, ...(coste ? { coste } : {}), turnos: turno,
  }
}
