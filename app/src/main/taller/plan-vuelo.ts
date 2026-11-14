// El plan de vuelo: antes de empezar, quién hará la tarea, cuánto tardará, cuánto costará y cómo se comprobará. Y al
// acabar, el mismo plan frente a lo que pasó de verdad.
//
// No es un cálculo a ojo. Sale de lo que ya decide Esme (el proveedor que toca y el peldaño de la escalera, con las
// mismas funciones que lo deciden: escalera.ts) y de lo que rindieron las tareas parecidas del libro de resultados
// (resultados.ts): su tiempo trabajando y sus fichas, puestas al precio del modelo que va a trabajar. Cada cifra lleva
// su margen y de dónde sale («8 tareas de arreglar con Haiku»), y si no hay nada parecido lo dice: «un supuesto».
//
// Y se corrige solo. Cada resultado guarda el plan que tuvo; con eso Esme sabe cuántas veces acertó su margen y si se
// equivoca siempre hacia el mismo lado, y en ese caso corrige el siguiente plan por ese factor. Un plan que no rinde
// cuentas es una promesa; este las rinde.
//
// Vale para cualquier encargo: un arreglo se comprueba con las pruebas de la carpeta; un escrito, un análisis o una
// respuesta los compruebas tú al leerlos (aplicar es tu sí). Puro: quien llama reúne los datos.
import { costeDe } from '../uso/registro'
import { dicho, etiqueta, modeloDicho, proveedorDe, quienDicho, type Forma } from '../motores/proveedor-persona'
import type { OpcionConfig } from '../motores/sesion-acp'
import type { ModeloCatalogo } from '../catalogo/modelsdev'
import { avisoDeInicio, empezar, nivelPorNombre, peldanosDe, pideCambio, type Historial, type Nivel } from './escalera'
import { NOMBRE_TIPO, peso, tipoDeTarea, type Estimacion, type EstadoResultado, type PlanEnResultado, type Resultado, type TipoTarea } from './resultados'
export type { Estimacion, PlanEnResultado }
import { fichas as fmtFichas, rangoCoste, rangoTiempo, usd } from './formato'
import { porProveedorDe } from './por-proveedor'
import { delProveedor } from './del-proveedor'

/** medida: tareas como esta con este modelo; parecida: del mismo tipo o del mismo modelo; supuesto: aún no hay nada. */
export type Confianza = 'medida' | 'parecida' | 'supuesto'
export type ComoSeComprueba = 'pruebas' | 'tu'
export type PlanVuelo = {
  id: string; creado: number
  tipo: TipoTarea; tipoNombre: string
  quien: {
    motor: string; motorNombre: string; proveedor: string; forma: Forma
    /** «Claude · tu suscripción». */
    etiqueta: string
    /** Quién hará el trabajo, en palabras de persona: «Claude · Opus», «OpenRouter · DeepSeek V3» o, sin modelo propio,
     *  la etiqueta. Nunca el programa que lo mueve ni el id crudo del modelo (proveedor-persona.ts → quienDicho). */
    nombre: string
    /** El modelo con que empieza (como lo anuncia el proveedor: con él se cuentan los resultados), o null si trabaja el
     *  que el proveedor tenga por defecto. Para enseñarlo, `nombre`. */
    modelo: string | null; modeloId: string | null
    /** Si empieza por un peldaño de la escalera: a cuál sube si la comprobación falla (dicho como persona: «Sonnet 4.5»), y
     *  cuántas veces pasa eso aquí. */
    escalera: { siguiente: string | null; pSubir: number } | null
    porque: string
    /** Con cuántas de tus tareas acertó este proveedor con esta forma de pago (por-proveedor.ts), o null si nada suyo se ha
     *  juzgado. Opcional: los planes de antes no lo traen. */
    aciertos?: { tareas: number; bien: number } | null
  }
  tiempo: Estimacion & { confianza: Confianza; base: string }
  /** USD. Con una suscripción, lo que costaría por API: `dentroDelPlan` dice que no pagas aparte. null: sin precio. */
  coste: (Estimacion & { confianza: Confianza; base: string; dentroDelPlan: boolean }) | null
  /** Fichas equivalentes (la unidad de la ventana de una suscripción). */
  peso: Estimacion | null
  comprobacion: { como: ComoSeComprueba; orden: string | null; carpeta: string | null; frase: string }
  /** Cómo le ha ido a Esme con sus planes: cuántos acertaron su margen y por cuánto se corrigió este. */
  precision: Precision | null
  frase: string
}
export type Precision = { planes: number; costeDentro: number; tiempoDentro: number; factorCoste: number; factorTiempo: number }

export type Precio = (motor: string, modelo: string | null) => Pick<ModeloCatalogo, 'coste'> | undefined
export type EntradaPlan = {
  id: string; ahora: number; texto: string
  motor: { id: string; nombre: string }
  /** Por qué este proveedor: lo elegiste tú, o el reparto (preferido.ts) lo dice. */
  porqueMotor?: string
  /** El modelo de la tarea si se fija desde fuera (`config.model`), o la escalera apagada («fija»). */
  config?: Record<string, string>
  /** Los modelos que anuncia el proveedor (la opción «model»): de aquí salen los peldaños y el modelo por defecto. */
  opcionModelo?: OpcionConfig
  /** Cómo se comprobaría en la carpeta (comprobable.ts → comoComprobar); null: no trae con qué, o no hay carpeta. */
  comprobar: { orden: string; carpeta: string } | null
  historial?: Historial
  resultados: readonly Resultado[]
  precio?: Precio
}

const MIN = 3                   // con menos tareas parecidas no se toma su medida: se baja un nivel de parecido
const MIN_PRECISION = 5         // con menos planes juzgados no se corrige nada
const ULTIMOS_PLANES = 20
// La escalera, antes de tener historial en este equipo: en el banco, Haiku pasó 9 de 9 (resultados/2026-11-12-escalera.md).
// Se parte de 4 aciertos y 1 fallo: optimista pero no ciego, y lo medido aquí lo pisa enseguida.
const PRIOR_PASA = 4, PRIOR_FALLA = 1
// Lo que pesa una tarea típica antes de tener ninguna medida: la mochila justa son ~15.000 fichas por llamada
// (resultados/2026-11-12-herramientas-justas.md) y una tarea corta hace unas 8 llamadas, casi todo releído de la caché.
const PERFIL_TIPICO = { entrada: 6_000, salida: 4_000, cacheLectura: 110_000, cacheEscritura: 22_000 }
// Precios por nivel (USD por millón) para cuando el catálogo no conoce el modelo: los de Anthropic para Haiku, Sonnet y
// Opus. Fuera de Anthropic son una aproximación, y por eso cuentan como supuesto.
const PRECIO_NIVEL: Record<Nivel, Pick<ModeloCatalogo, 'coste'>> = {
  bajo: { coste: { entrada: 1, salida: 5, cacheLectura: 0.1, cacheEscritura: 1.25 } },
  medio: { coste: { entrada: 3, salida: 15, cacheLectura: 0.3, cacheEscritura: 3.75 } },
  alto: { coste: { entrada: 5, salida: 25, cacheLectura: 0.5, cacheEscritura: 6.25 } },
}
const TIEMPO_SUPUESTO: Record<Nivel | 'otro', number> = { bajo: 90_000, medio: 150_000, alto: 240_000, otro: 150_000 }

/** El cuantil p de una lista (interpolado). */
export function cuantil(xs: readonly number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b)
  if (!s.length) return 0
  const i = (s.length - 1) * p, a = Math.floor(i), b = Math.ceil(i)
  return s[a] + (s[b] - s[a]) * (i - a)
}
/** Lo más probable y su margen: del 15 al 85 %. Con pocas muestras el margen se abre, porque se sabe menos. */
export function estimar(xs: readonly number[]): Estimacion {
  const abre = xs.length < 5 ? 1.3 : 1
  return { p50: cuantil(xs, 0.5), lo: cuantil(xs, 0.15) / abre, hi: cuantil(xs, 0.85) * abre }
}
const escalar = (e: Estimacion, f: number): Estimacion => ({ p50: e.p50 * f, lo: e.lo * f, hi: e.hi * f })
const sumar = (a: Estimacion, b: Estimacion, p: number): Estimacion =>
  ({ p50: a.p50 + p * b.p50, lo: a.lo, hi: p >= 0.1 ? Math.max(a.hi, a.p50 + b.p50) : a.hi })

type Nivelado = { xs: number[]; confianza: Confianza; base: string }
/** La medida de lo más parecido que haya con al menos MIN tareas, bajando de nivel de parecido. */
function parecidas(rs: readonly Resultado[], niveles: [Confianza, string, (r: Resultado) => boolean][], valor: (r: Resultado) => number | null): Nivelado | null {
  for (const [confianza, base, f] of niveles) {
    const xs = rs.filter(f).map(valor).filter((x): x is number => x !== null && Number.isFinite(x) && x >= 0)
    if (xs.length >= MIN) return { xs, confianza, base: base.replace('{n}', String(xs.length)) }
  }
  return null
}

const tareas = (n: string) => `{n} tareas${n}`

/** Lo que rindió el plan de cada resultado frente a lo que pasó: cuántos acertaron y cuánto se desvían, de media. */
export function precisionDe(rs: readonly Resultado[], precio?: Precio): Precision | null {
  const con = rs.filter((r) => r.plan).slice(-ULTIMOS_PLANES)
  // lo real es el de su primer encargo (plan.real) si se guardó; si no, el de la tarea entera
  const tiempo = con.flatMap((r) => {
    const real = r.plan!.real ? r.plan!.real.ms : r.estado !== 'parada' ? r.ms : null
    return real !== null ? [{ real, plan: r.plan!.tiempo }] : []
  })
  const coste = con.flatMap((r) => {
    const real = r.plan!.real ? r.plan!.real.coste
      : r.coste ?? (precio?.(r.motor, r.modelo) ? costeDe({ ts: 0, proveedor: r.motor, modelo: r.modelo ?? '', origen: 'taller', ...r.fichas }, precio(r.motor, r.modelo)!) : null)
    return real !== null && r.plan!.coste ? [{ real, plan: r.plan!.coste }] : []
  })
  if (tiempo.length + coste.length === 0) return null
  const dentro = (xs: { real: number; plan: Estimacion }[]) => xs.filter((x) => x.real >= x.plan.lo && x.real <= x.plan.hi).length
  const factor = (xs: { real: number; plan: Estimacion }[]) => {
    const ratios = xs.filter((x) => x.plan.p50 > 0).map((x) => x.real / x.plan.p50)
    return ratios.length >= MIN_PRECISION ? Math.min(2, Math.max(0.5, cuantil(ratios, 0.5))) : 1
  }
  return { planes: con.length, costeDentro: dentro(coste), tiempoDentro: dentro(tiempo), factorCoste: factor(coste), factorTiempo: factor(tiempo) }
}

/** El modelo con que empezaría la tarea, con las mismas reglas que el Taller (taller.ts → empezarEscalera). */
function modeloInicial(o: EntradaPlan, proveedor: string, cambio: boolean) {
  const config = o.config ?? {}
  const valores = o.opcionModelo?.valores ?? []
  const nombreDe = (id: string) => valores.find((v) => v.id === id)?.nombre ?? id
  if (config.model && config.model !== 'default') return { id: config.model, nombre: nombreDe(config.model), inicio: null, porque: 'El modelo que elegiste.' }
  const peldanos = config.escalera === 'fija' ? [] : peldanosDe(o.opcionModelo)
  const inicio = peldanos.length ? empezar({ texto: o.texto, comprobable: !!o.comprobar, peldanos, proveedor, historial: o.historial }) : null
  if (inicio) return { id: inicio.peldano.id, nombre: inicio.peldano.nombre, inicio, porque: avisoDeInicio(inicio, o.historial, proveedor) }
  const actual = o.opcionModelo?.actual
  const nombre = actual && actual !== 'default' ? nombreDe(actual) : null
  const porque = peldanos.length && !cambio ? 'Es una pregunta: la contesta el modelo de tu plan.'
    : peldanos.length && !o.comprobar ? 'Aquí no hay con qué comprobar el resultado: trabaja el modelo de tu plan.'
    : 'El modelo que el proveedor tiene por defecto.'
  return { id: actual ?? null, nombre, inicio: null, porque }
}

/** Lo que costaría una tarea ya hecha si la hiciera este modelo: lo que costó si fue él; si no, sus fichas a este precio. */
function costeComo(r: Resultado, motor: string, modelo: string | null, precio: Pick<ModeloCatalogo, 'coste'> | undefined): number | null {
  if (r.motor === motor && r.modelo === modelo && r.coste !== null) return r.coste
  if (precio) return costeDe({ ts: 0, proveedor: motor, modelo: modelo ?? '', origen: 'taller', ...r.fichas }, precio)
  return null
}

const minutos = (ms: number): string => {
  const m = ms / 60_000
  return m < 1 ? 'menos de 1 min' : `${Math.round(m)} min`
}
export { rangoCoste, rangoTiempo }

function comprobacionDe(o: EntradaPlan, tipo: TipoTarea, cambio: boolean): PlanVuelo['comprobacion'] {
  if (cambio && o.comprobar) {
    const donde = o.comprobar.carpeta ? ` en ${o.comprobar.carpeta}/` : ''
    return { como: 'pruebas', orden: o.comprobar.orden, carpeta: o.comprobar.carpeta || null,
      frase: `Con ${o.comprobar.orden}${donde}. Si la IA corta su salida, Esme la vuelve a correr; si no pasa, no se da por bueno.` }
  }
  const frase = tipo === 'escribir' ? 'Es un escrito: lo compruebas tú al leerlo, y aplicarlo es tu sí.'
    : cambio ? 'Aquí no hay pruebas que correr: lo revisas tú antes de aplicarlo.'
    : 'Es una respuesta: la compruebas tú al leerla.'
  return { como: 'tu', orden: null, carpeta: null, frase }
}

export function planDeVuelo(o: EntradaPlan): PlanVuelo {
  const tipo = tipoDeTarea(o.texto)
  const p = proveedorDe(o.motor.id, null, o.motor.nombre)
  const cambio = pideCambio(o.texto)
  const ini = modeloInicial(o, p.id, cambio)
  const nivel = ini.nombre ? nivelPorNombre(ini.nombre) : null
  const rs = o.resultados.filter((r) => r.estado !== 'parada')
  const precision = precisionDe(o.resultados, o.precio)
  const mismoModelo = (r: Resultado) => r.motor === o.motor.id && r.modelo === ini.nombre
  const deTipo = (r: Resultado) => r.tipo === tipo
  const tipoN = NOMBRE_TIPO[tipo].toLowerCase()
  const conModelo = ini.nombre ? ` con ${ini.nombre}` : ''

  // Tiempo: el de tareas parecidas, del mismo modelo antes que de otro (la velocidad depende mucho del modelo).
  const medT = parecidas(rs, [
    ['medida', tareas(` de ${tipoN}${conModelo}`), (r) => deTipo(r) && mismoModelo(r)],
    ['parecida', tareas(` de ${tipoN} con ${o.motor.nombre}`), (r) => deTipo(r) && r.motor === o.motor.id],
    ['parecida', tareas(conModelo || ` con ${o.motor.nombre}`), mismoModelo],
    ['parecida', tareas(` de ${tipoN}`), deTipo],
    ['parecida', tareas(' tuyas'), () => true],
  ], (r) => r.ms)
  const supT = TIEMPO_SUPUESTO[nivel ?? 'otro']
  let tiempo: PlanVuelo['tiempo'] = medT ? { ...estimar(medT.xs), confianza: medT.confianza, base: medT.base }
    : { p50: supT, lo: supT * 0.4, hi: supT * 3, confianza: 'supuesto', base: 'Aún no hay tareas parecidas: es un supuesto.' }

  // Coste: lo que costaron las parecidas, puesto al precio del modelo que va a trabajar.
  const precioDe = (modelo: string | null): Pick<ModeloCatalogo, 'coste'> | undefined => {
    const n = modelo ? nivelPorNombre(modelo) : null
    return o.precio?.(o.motor.id, modelo) ?? (n ? PRECIO_NIVEL[n] : undefined)
  }
  const costeCon = (modelo: string | null) => {
    const pr = precioDe(modelo)
    const med = parecidas(rs, [
      ['medida', tareas(` de ${tipoN}${modelo ? ` con ${modelo}` : ''}`), (r) => deTipo(r) && r.motor === o.motor.id && r.modelo === modelo && r.coste !== null],
      ['parecida', tareas(` de ${tipoN}`), deTipo],
      ['parecida', tareas(' tuyas'), () => true],
    ], (r) => costeComo(r, o.motor.id, modelo, pr))
    if (med) return { e: estimar(med.xs), confianza: med.confianza, base: med.base }
    if (!pr) return null
    const c = costeDe({ ts: 0, proveedor: o.motor.id, modelo: modelo ?? '', origen: 'taller', ...PERFIL_TIPICO }, pr)
    return { e: { p50: c, lo: c * 0.3, hi: c * 3 }, confianza: 'supuesto' as Confianza, base: 'Aún no hay tareas parecidas: es un supuesto.' }
  }
  const c0 = costeCon(ini.nombre)
  let coste: PlanVuelo['coste'] = c0 ? { ...c0.e, confianza: c0.confianza, base: c0.base, dentroDelPlan: p.forma === 'suscripcion' || p.forma === 'cuenta' } : null
  const medP = parecidas(o.resultados, [['parecida', '', deTipo], ['parecida', '', () => true]], (r) => peso(r))
  let pesoE: Estimacion | null = medP ? estimar(medP.xs) : null

  // La escalera: si empieza por un peldaño, a veces sube. Se suma lo que costaría el de arriba por lo a menudo que pasa.
  let escalera: PlanVuelo['quien']['escalera'] = null
  if (ini.inicio) {
    const c = o.historial?.[`${p.id}|${ini.inicio.peldano.id}`] ?? { pasa: 0, falla: 0 }
    const pSubir = ini.inicio.siguiente ? 1 - (c.pasa + PRIOR_PASA) / (c.pasa + c.falla + PRIOR_PASA + PRIOR_FALLA) : 0
    escalera = { siguiente: ini.inicio.siguiente ? modeloDicho(ini.inicio.siguiente.nombre, p.nombre) ?? ini.inicio.siguiente.nombre : null, pSubir }
    const arriba = ini.inicio.siguiente ? costeCon(ini.inicio.siguiente.nombre) : null
    if (coste && arriba) coste = { ...coste, ...sumar(coste, arriba.e, pSubir) }
    tiempo = { ...tiempo, ...sumar(tiempo, tiempo, pSubir) }
  }

  // Lo aprendido de los planes de antes: si Esme se equivoca siempre hacia el mismo lado, se corrige.
  if (precision) {
    tiempo = { ...tiempo, ...escalar(tiempo, precision.factorTiempo) }
    if (coste) coste = { ...coste, ...escalar(coste, precision.factorCoste) }
    if (pesoE) pesoE = escalar(pesoE, precision.factorCoste)
  }

  const comprobacion = comprobacionDe(o, tipo, cambio)
  // quién, como lo diría una persona: con tu clave, el proveedor sale del modelo («DeepSeek V3 · OpenRouter»)
  const q = quienDicho(o.motor.id, ini.nombre, o.motor.nombre)
  const forma = q.proveedor.forma
  const de = delProveedor(porProveedorDe(o.resultados), q.proveedor.id, forma)
  const aciertos = de ? { tareas: de.tareas, bien: de.bien } : null
  const coletilla = q.proveedor.id === 'claves' ? 'tus claves' : forma === 'suscripcion' ? 'tu suscripción' : forma === 'cuenta' ? 'tu cuenta' : forma === 'clave' ? 'tu clave' : ''
  const quienTexto = q.modelo ? `${q.modelo} con ${dicho(q.proveedor)}` : `${q.corto}${coletilla ? ` con ${coletilla}` : ''}`
  const costeTexto = coste ? `${rangoCoste(coste)}${coste.dentroDelPlan ? ', dentro de tu plan' : ''}` : pesoE ? `unas ${fmtFichas(pesoE.p50)}` : 'coste sin saber'
  const compTexto = comprobacion.como === 'pruebas' ? `se comprueba con ${comprobacion.orden}` : 'lo compruebas tú'
  return {
    id: o.id, creado: o.ahora, tipo, tipoNombre: NOMBRE_TIPO[tipo],
    quien: { motor: o.motor.id, motorNombre: o.motor.nombre, proveedor: q.proveedor.id, forma: q.proveedor.forma, etiqueta: etiqueta(q.proveedor), nombre: q.nombre,
      modelo: ini.nombre, modeloId: ini.id, escalera, porque: [o.porqueMotor, ini.porque].filter(Boolean).join(' '), aciertos },
    tiempo, coste, peso: pesoE, comprobacion, precision,
    frase: `${quienTexto} · ${rangoTiempo(tiempo)} · ${costeTexto} · ${compTexto}`,
  }
}

export type Contraste = {
  quien: { plan: string; real: string; igual: boolean }
  tiempo: { plan: Estimacion; real: number | null; dentro: boolean | null }
  coste: { plan: Estimacion | null; real: number | null; dentro: boolean | null }
  comprobacion: { plan: ComoSeComprueba; real: EstadoResultado; cumplio: boolean }
  frase: string
}

const dentroDe = (x: number | null, e: Estimacion | null): boolean | null => (x === null || !e ? null : x >= e.lo && x <= e.hi)
const comparado = (dentro: boolean | null, x: number, e: Estimacion, fmt: (n: number) => string, rango: string): string =>
  dentro ? `${fmt(x)} (calculé ${rango})` : x > e.hi ? `${fmt(x)}, más de lo calculado (${rango})` : `${fmt(x)}, menos de lo calculado (${rango})`

/** El plan frente a lo que pasó: quién lo hizo, cuánto tardó, cuánto costó y si se comprobó como se dijo. */
export function contrastar(plan: PlanVuelo, r: Resultado, precio?: Precio): Contraste {
  // en una frase, el modelo o el proveedor (quienDicho): «Lo hizo Haiku», «Lo hizo Claude»; nunca el programa
  const dePlan = quienDicho(plan.quien.motor, plan.quien.modelo, plan.quien.motorNombre), deReal = quienDicho(r.motor, r.modelo, r.motorNombre)
  const real = r.subidas && plan.quien.modelo && r.modelo !== plan.quien.modelo ? `${dePlan.corto} → ${deReal.corto}` : deReal.corto
  const planQuien = dePlan.corto
  const igual = r.motor === plan.quien.motor && (plan.quien.modelo === null || r.modelo === plan.quien.modelo)
  const costeReal = r.coste ?? (precio?.(r.motor, r.modelo) ? costeDe({ ts: 0, proveedor: r.motor, modelo: r.modelo ?? '', origen: 'taller', ...r.fichas }, precio(r.motor, r.modelo)!) : null)
  const dT = dentroDe(r.ms, plan.tiempo), dC = dentroDe(costeReal, plan.coste)
  const cumplio = plan.comprobacion.como === 'pruebas' ? r.estado === 'verificado' : r.estado !== 'error' && r.estado !== 'falla'
  const partes: string[] = []
  if (r.ms !== null) partes.push(`Tardó ${comparado(dT, r.ms, plan.tiempo, minutos, rangoTiempo(plan.tiempo))}`)
  if (costeReal !== null && plan.coste) partes.push(`${partes.length ? 'costó' : 'Costó'} ${comparado(dC, costeReal, plan.coste, usd, rangoCoste(plan.coste))}`)
  let quienFrase: string
  if (igual) quienFrase = `Lo hizo ${real}, como estaba previsto`
  else if (r.subidas) quienFrase = `Empezó con ${dePlan.corto} y subió a ${deReal.corto} porque falló la comprobación`
  else quienFrase = `Lo hizo ${real} en vez de ${planQuien}`
  const comp = plan.comprobacion.como === 'pruebas'
    ? (r.estado === 'verificado' ? `y pasó ${plan.comprobacion.orden}` : r.estado === 'falla' ? `y ${plan.comprobacion.orden} sigue fallando` : 'pero no llegó a comprobarse')
    : (r.estado === 'error' ? 'pero no terminó' : 'y te toca comprobarlo a ti')
  const frase = `${partes.length ? `${partes.join(' y ')}. ` : ''}${quienFrase}, ${comp}.`
  return {
    quien: { plan: planQuien, real, igual },
    tiempo: { plan: plan.tiempo, real: r.ms, dentro: dT },
    coste: { plan: plan.coste, real: costeReal, dentro: dC },
    comprobacion: { plan: plan.comprobacion.como, real: r.estado, cumplio },
    frase,
  }
}
