// El reductor del proyecto: de su registro a lo que se enseña. Puro y determinista: el mismo registro da siempre el
// mismo proyecto, en cualquier aparato. Lo que no se puede aplicar (un tipo del futuro, un hilo que no existe, un valor
// imposible) no rompe nada: se cuenta en `ignorados` y se sigue. Sin dependencias de Node.
import { AUTONOMIAS, ESTADOS_HILO, type Autonomia, type Decision, type Efecto, type EstadoProyecto, type EventoLeido, type EventoProyecto, type Hilo, type Paso, type Proyecto, type Resultado, type Uso } from './modelo'

export const CUPO_CASA = 3
export const CUPO_MAX = 16
const MAX_PASOS = 50
const MAX_FICHEROS = 500
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/
/** Los efectos de una opción que se pueden cumplir (los de un hilo que no existe, o de un tipo que no es un efecto, no). */
function efectosDe(v: unknown, e: EstadoProyecto): Efecto[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((x): Efecto[] => {
    if (!x || typeof x !== 'object') return []
    if (x.tipo === 'hilo-estado' && e.hilos[x.hilo] && (x.estado === 'parado' || x.estado === 'en-cola'))
      return [{ tipo: 'hilo-estado', hilo: x.hilo, estado: x.estado, ...(typeof x.motivo === 'string' && x.motivo ? { motivo: x.motivo } : {}) }]
    if (x.tipo === 'ajuste' && x.cambios && typeof x.cambios === 'object' && !Array.isArray(x.cambios)) return [{ tipo: 'ajuste', cambios: { ...x.cambios } }]
    if (x.tipo === 'nota' && typeof x.tema === 'string' && x.tema.trim() && typeof x.texto === 'string') return [{ tipo: 'nota', tema: x.tema, texto: x.texto }]
    return []
  })
}

export const ESTADOS_PROYECTO: readonly Proyecto['estado'][] = ['activo', 'pausado', 'hecho', 'archivado']

const textos = (v: unknown): string[] => Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean))] : []
const cupoValido = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= CUPO_MAX
const autonomiaValida = (v: unknown): v is Autonomia => AUTONOMIAS.includes(v as Autonomia)
const presupuestoValido = (v: unknown): v is { tope: number; moneda: string } => !!v && typeof v === 'object'
  && Number.isFinite((v as { tope: unknown }).tope) && (v as { tope: number }).tope >= 0 && typeof (v as { moneda: unknown }).moneda === 'string'
const cantidad = (v: unknown) => (v === undefined ? 0 : typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
const suma = (a: Uso, b: Uso): Uso => ({ entrada: a.entrada + b.entrada, salida: a.salida + b.salida, coste: a.coste + b.coste })
const pasoLimpio = (p: Paso): Paso | null => {
  const texto = typeof p?.texto === 'string' ? p.texto.trim() : ''
  return texto ? { texto, estado: p.estado === 'hecho' || p.estado === 'en-curso' ? p.estado : 'pendiente' } : null
}

/** El proyecto que nace de su primer evento. */
function nacer(e: Extract<EventoProyecto, { tipo: 'proyecto' }>, ts: number): EstadoProyecto {
  const proyecto: Proyecto = {
    id: e.id, nombre: e.nombre.trim(), objetivo: e.objetivo.trim(), reglas: textos(e.reglas), carpetas: textos(e.carpetas),
    autonomia: autonomiaValida(e.autonomia) ? e.autonomia : 'equilibrio', cupo: cupoValido(e.cupo) ? e.cupo : CUPO_CASA,
    ...(presupuestoValido(e.presupuesto) ? { presupuesto: { ...e.presupuesto } } : {}),
    ...(e.plantilla ? { plantilla: e.plantilla } : {}), ...(e.coordinadora ? { coordinadora: { ...e.coordinadora } } : {}),
    estado: 'activo', creado: ts,
  }
  return { proyecto, hilos: {}, orden: [], mensajes: [], decisiones: {}, memoria: {}, resultados: [], uso: { entrada: 0, salida: 0, coste: 0 }, ultimo: ts, ignorados: 0 }
}

/** El proyecto entero desde su registro. Sin el evento «proyecto» delante, no hay proyecto. */
export function reducir(eventos: EventoLeido[]): EstadoProyecto | null {
  const primero = eventos[0]
  if (!primero || primero.tipo !== 'proyecto') return null
  let e = nacer(primero, primero.ts)
  for (const ev of eventos.slice(1)) e = aplicar(e, ev)
  return e
}

/** Un evento más. No cambia el estado que recibe: devuelve otro (lo de antes sigue valiendo para quien lo tenga). */
export function aplicar(antes: EstadoProyecto, ev: EventoLeido): EstadoProyecto {
  const e = structuredClone(antes)
  e.ultimo = Math.max(e.ultimo, ev.ts)
  if (!aplicarEn(e, ev)) e.ignorados++
  return e
}

// aplica sobre `e` (ya copiado); false si el evento no se pudo aplicar
function aplicarEn(e: EstadoProyecto, ev: EventoLeido): boolean {
  const ts = ev.ts
  const tocar = (h: Hilo) => { h.actualizado = ts }
  switch (ev.tipo) {
    case 'proyecto': return false   // un proyecto nace una vez
    case 'ajuste': {
      const c = ev.cambios ?? {}, p = e.proyecto
      if (c.cupo !== undefined && !cupoValido(c.cupo)) return false
      if (c.autonomia !== undefined && !autonomiaValida(c.autonomia)) return false
      if (c.estado !== undefined && !ESTADOS_PROYECTO.includes(c.estado)) return false
      if (c.presupuesto !== undefined && !presupuestoValido(c.presupuesto)) return false
      if (typeof c.nombre === 'string' && c.nombre.trim()) p.nombre = c.nombre.trim()
      if (typeof c.objetivo === 'string' && c.objetivo.trim()) p.objetivo = c.objetivo.trim()
      if (c.reglas !== undefined) p.reglas = textos(c.reglas)
      if (c.carpetas !== undefined) p.carpetas = textos(c.carpetas)
      if (c.cupo !== undefined) p.cupo = c.cupo
      if (c.autonomia !== undefined) p.autonomia = c.autonomia
      if (c.estado !== undefined) p.estado = c.estado
      if (c.presupuesto !== undefined) p.presupuesto = { ...c.presupuesto }
      if (c.coordinadora !== undefined) p.coordinadora = { ...c.coordinadora }
      return true
    }
    case 'hilo': {
      if (typeof ev.id !== 'string' || !ID.test(ev.id) || e.hilos[ev.id]) return false
      const titulo = typeof ev.titulo === 'string' ? ev.titulo.trim() : '', encargo = typeof ev.encargo === 'string' ? ev.encargo.trim() : ''
      if (!titulo || !encargo) return false
      const dependeDe = textos(ev.dependeDe)
      // solo de hilos que ya existen (y nunca de sí mismo): el registro no puede contener un ciclo
      if (dependeDe.some((d) => !e.hilos[d])) return false
      e.hilos[ev.id] = { id: ev.id, titulo, encargo, dependeDe, zonas: textos(ev.zonas), ...(ev.motor ? { motor: ev.motor } : {}),
        ejecutor: typeof ev.ejecutor === 'string' && ev.ejecutor.trim() ? ev.ejecutor.trim() : 'pc', estado: 'en-cola', tareas: [], lleva: [], checklist: [], ficheros: [],
        resultados: [], uso: { entrada: 0, salida: 0, coste: 0 }, usoTareas: {}, creado: ts, actualizado: ts, por: ev.por }
      e.orden.push(ev.id)
      return true
    }
    case 'hilo-estado': {
      const h = e.hilos[ev.hilo]
      if (!h || !ESTADOS_HILO.includes(ev.estado)) return false
      h.estado = ev.estado
      if (ev.motivo?.trim()) h.motivo = ev.motivo.trim(); else delete h.motivo
      tocar(h); return true
    }
    case 'hilo-tarea': {
      const h = e.hilos[ev.hilo]
      if (!h || typeof ev.tarea !== 'string' || !ev.tarea) return false
      if (!h.tareas.includes(ev.tarea)) h.tareas.push(ev.tarea)
      tocar(h); return true
    }
    case 'testigo': {
      const h = e.hilos[ev.hilo]
      const desde = textos(ev.desde)
      // solo el trabajo de hilos de los que depende (es lo único que puede necesitar en su copia)
      if (!h || !desde.length || desde.some((d) => !h.dependeDe.includes(d))) return false
      h.lleva = [...new Set([...h.lleva, ...desde])]
      tocar(h); return true
    }
    case 'checklist': {
      const h = e.hilos[ev.hilo]
      if (!h || !Array.isArray(ev.pasos)) return false
      h.checklist = ev.pasos.map(pasoLimpio).filter((p): p is Paso => p !== null).slice(0, MAX_PASOS)
      tocar(h); return true
    }
    case 'ficheros': {
      const h = e.hilos[ev.hilo]
      if (!h) return false
      h.ficheros = [...new Set([...h.ficheros, ...textos(ev.rutas)])].sort().slice(0, MAX_FICHEROS)
      tocar(h); return true
    }
    case 'resultado': {
      const h = ev.hilo === undefined ? null : e.hilos[ev.hilo]
      const r = ev.resultado
      if ((ev.hilo !== undefined && !h) || !r || typeof r.ref !== 'string' || !r.ref.trim()) return false
      const nuevo: Resultado = { tipo: r.tipo, ref: r.ref.trim(), ...(r.titulo ? { titulo: r.titulo } : {}), ...(h ? { hilo: h.id } : {}), ts }
      const igual = (x: Resultado) => x.tipo === nuevo.tipo && x.ref === nuevo.ref
      if (h && !h.resultados.some(igual)) { h.resultados.push(nuevo); tocar(h) }
      if (!e.resultados.some(igual)) e.resultados.push(nuevo)
      return true
    }
    case 'uso': {
      const h = ev.hilo === undefined ? null : e.hilos[ev.hilo]
      const entrada = cantidad(ev.entrada), salida = cantidad(ev.salida), coste = cantidad(ev.coste)
      if ((ev.hilo !== undefined && !h) || entrada === null || salida === null || coste === null) return false
      if (ev.tarea !== undefined && (!h || typeof ev.tarea !== 'string' || !ev.tarea)) return false
      // lo que suma: todo, o lo que creció la cuenta de esa tarea desde la última vez
      const antes = h && ev.tarea ? h.usoTareas[ev.tarea] ?? { entrada: 0, salida: 0, coste: 0 } : { entrada: 0, salida: 0, coste: 0 }
      const d = { entrada: entrada - antes.entrada, salida: salida - antes.salida, coste: coste - antes.coste }
      if (h) {
        if (ev.tarea) h.usoTareas[ev.tarea] = { entrada, salida, coste }
        h.uso = suma(h.uso, d); tocar(h)
      }
      e.uso = suma(e.uso, d)
      return true
    }
    case 'mensaje': {
      const texto = typeof ev.texto === 'string' ? ev.texto.trim() : ''
      if (!texto || !ev.id || e.mensajes.some((m) => m.id === ev.id)) return false
      if (!ev.a || ('hilo' in ev.a ? !e.hilos[ev.a.hilo] : ev.a.proyecto !== true)) return false
      e.mensajes.push({ id: ev.id, por: ev.por, a: ev.a, texto, ts, ...(ev.respondeA ? { respondeA: ev.respondeA } : {}) })
      return true
    }
    case 'decision': {
      const ops = Array.isArray(ev.opciones) ? ev.opciones.filter((o) => o && typeof o.etiqueta === 'string' && o.etiqueta.trim()) : []
      if (!ev.id || e.decisiones[ev.id] || !ev.pregunta?.trim() || ops.length < 2 || ops.length > 4) return false
      if (!Number.isInteger(ev.recomendada) || ev.recomendada < 0 || ev.recomendada >= ops.length) return false
      if (ev.hilo !== undefined && !e.hilos[ev.hilo]) return false
      const d: Decision = { id: ev.id, pregunta: ev.pregunta.trim(), opciones: ops.map((o) => ({ etiqueta: o.etiqueta.trim(), consecuencia: (o.consecuencia ?? '').trim(), ...(efectosDe(o.efectos, e).length ? { efectos: efectosDe(o.efectos, e) } : {}) })),
        recomendada: ev.recomendada, ...(ev.motivo ? { motivo: ev.motivo } : {}), ...(ev.hilo ? { hilo: ev.hilo } : {}), bloquea: ev.bloquea === true, por: ev.por, ts, estado: 'abierta' }
      e.decisiones[ev.id] = d
      return true
    }
    case 'decidido': {
      const d = e.decisiones[ev.decision]
      if (!d || d.estado !== 'abierta') return false   // se decide una vez
      if (ev.elegida === undefined) { d.estado = 'retirada' }
      else if (Number.isInteger(ev.elegida) && ev.elegida >= 0 && ev.elegida < d.opciones.length) { d.estado = 'elegida'; d.elegida = ev.elegida }
      else return false
      d.quien = ev.quien; d.cuando = ts
      return true
    }
    case 'nota': {
      const tema = typeof ev.tema === 'string' ? ev.tema.trim() : ''
      if (!tema) return false
      const texto = typeof ev.texto === 'string' ? ev.texto.trim() : ''
      const previa = e.memoria[tema]
      if (!texto) { delete e.memoria[tema]; return true }
      e.memoria[tema] = { tema, texto, version: (previa?.version ?? 0) + 1, autor: ev.autor, ts }
      return true
    }
    default: return false   // un tipo del futuro: se conserva en el registro y no se aplica
  }
}
