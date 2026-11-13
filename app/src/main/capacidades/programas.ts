// Un programa de tu ordenador como capacidad, descrito por un manifiesto: qué orden, qué argumentos y qué parámetros
// tipados le puede pasar la IA. Las reglas:
// 1. **Sin shell, nunca.** Cada argumento es un elemento de argv: «; rm -rf ~» llega literal al programa como un texto,
//    no como otra orden. Un valor no se vuelve a expandir aunque lleve «{otro}».
// 2. **Cada parámetro, validado** contra su tipo, sus opciones, su rango y su patrón. Un texto que empieza por «-» se
//    rechaza salvo que el manifiesto lo permita (`guion`): así la IA no cuela una opción (`--exec=…`) donde iba un nombre.
// 3. **El entorno, mínimo.** Tus claves de entorno no viajan: solo lo básico para que el programa arranque y las
//    variables que el manifiesto nombra.
// 4. **Con plazo y con tope** de salida. Su clase es 'execute': pide permiso.
import type { ChildProcess, SpawnOptions } from 'node:child_process'
import type { Capacidad, Esquema, ManifiestoPrograma, ParametroPrograma, Resultado } from './tipos'

export const PLAZO_PROGRAMA_MS = 60_000
export const TOPE_SALIDA = 20_000
const NOMBRE = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/
// «{nombre}» es un parámetro; cualquier otra llave es texto (un argumento puede ser código con llaves)
const HUECO = /\{([a-zA-Z_][a-zA-Z0-9_]{0,63})\}/g
const BASICAS = ['PATH', 'HOME', 'USERPROFILE', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL', 'PATHEXT', 'COMSPEC']

export type Spawn = (orden: string, args: string[], o: SpawnOptions) => ChildProcess

/** ¿Es un manifiesto que se puede usar? Devuelve el error en palabras, o null. */
export function validarManifiesto(m: ManifiestoPrograma): string | null {
  if (!m || typeof m !== 'object') return 'El manifiesto no es un objeto.'
  if (typeof m.nombre !== 'string' || !NOMBRE.test(m.nombre)) return 'El nombre tiene que ser una palabra (letras, números y _).'
  if (typeof m.descripcion !== 'string' || !m.descripcion.trim()) return 'Falta la descripción: la IA la lee para saber cuándo usarlo.'
  if (typeof m.orden !== 'string' || !m.orden.trim() || /[\0\n\r]/.test(m.orden)) return 'Falta la orden (el programa).'
  const params = m.parametros ?? []
  const nombres = new Set<string>()
  for (const p of params) {
    if (!NOMBRE.test(p?.nombre ?? '')) return `Parámetro con nombre no válido: «${p?.nombre}».`
    if (nombres.has(p.nombre)) return `Parámetro repetido: «${p.nombre}».`
    nombres.add(p.nombre)
    if (!['texto', 'numero', 'entero', 'booleano', 'opcion'].includes(p.tipo)) return `Tipo no válido en «${p.nombre}».`
    if (p.tipo === 'opcion' && !(Array.isArray(p.opciones) && p.opciones.length)) return `«${p.nombre}» es de opciones y no tiene opciones.`
    if (p.patron !== undefined) { try { new RegExp(p.patron) } catch { return `El patrón de «${p.nombre}» no es válido.` } }
  }
  const usados = (texto: string) => [...texto.matchAll(HUECO)].map((x) => x[1])
  for (const a of m.argumentos ?? []) {
    const textos = typeof a === 'string' ? [a] : a && typeof a === 'object' && typeof a.si === 'string' && Array.isArray(a.poner) ? a.poner : null
    if (!textos) return 'Un argumento no es un texto ni un grupo { si, poner }.'
    if (typeof a !== 'string' && !nombres.has(a.si)) return `El grupo depende de «${a.si}», que no es un parámetro.`
    for (const t of textos) { if (typeof t !== 'string') return 'Un argumento no es un texto.'; for (const u of usados(t)) if (!nombres.has(u)) return `El argumento usa «{${u}}», que no es un parámetro.` }
  }
  if (m.tiempoMs !== undefined && !(Number.isFinite(m.tiempoMs) && m.tiempoMs >= 100 && m.tiempoMs <= 30 * 60_000)) return 'El tiempo máximo va de 0,1 s a 30 min.'
  if (m.entorno !== undefined && !(Array.isArray(m.entorno) && m.entorno.every((v) => typeof v === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(v)))) return 'Las variables de entorno tienen que ser nombres.'
  return null
}

/** El JSON Schema de entrada que ve la IA. */
export function esquemaDePrograma(m: ManifiestoPrograma): Esquema {
  const props: Record<string, unknown> = {}, req: string[] = []
  for (const p of m.parametros ?? []) {
    const s: Record<string, unknown> =
      p.tipo === 'texto' ? { type: 'string', maxLength: 4000, ...(p.patron ? { pattern: p.patron } : {}) }
      : p.tipo === 'numero' ? { type: 'number' } : p.tipo === 'entero' ? { type: 'integer' }
      : p.tipo === 'booleano' ? { type: 'boolean' } : { type: 'string', enum: p.opciones }
    if ((p.tipo === 'numero' || p.tipo === 'entero') && p.min !== undefined) s.minimum = p.min
    if ((p.tipo === 'numero' || p.tipo === 'entero') && p.max !== undefined) s.maximum = p.max
    if (p.descripcion) s.description = p.descripcion
    props[p.nombre] = s
    if (p.requerido) req.push(p.nombre)
  }
  return { type: 'object', properties: props, ...(req.length ? { required: req } : {}), additionalProperties: false }
}

function validarValor(p: ParametroPrograma, v: unknown): string | null {
  switch (p.tipo) {
    case 'booleano': return typeof v === 'boolean' ? null : `«${p.nombre}» tiene que ser sí o no.`
    case 'numero': case 'entero': {
      if (typeof v !== 'number' || !Number.isFinite(v)) return `«${p.nombre}» tiene que ser un número.`
      if (p.tipo === 'entero' && !Number.isInteger(v)) return `«${p.nombre}» tiene que ser un entero.`
      if (p.min !== undefined && v < p.min) return `«${p.nombre}» no puede ser menor que ${p.min}.`
      if (p.max !== undefined && v > p.max) return `«${p.nombre}» no puede ser mayor que ${p.max}.`
      return null
    }
    case 'opcion': return typeof v === 'string' && p.opciones!.includes(v) ? null : `«${p.nombre}» tiene que ser una de: ${p.opciones!.join(', ')}.`
    default: {
      if (typeof v !== 'string') return `«${p.nombre}» tiene que ser un texto.`
      if (v.length > 4000) return `«${p.nombre}» es demasiado largo.`
      if (v.includes('\0')) return `«${p.nombre}» lleva un carácter nulo.`
      if (!p.guion && v.startsWith('-')) return `«${p.nombre}» no puede empezar por «-» (parecería una opción del programa).`
      if (p.patron && !new RegExp(p.patron).test(v)) return `«${p.nombre}» no cumple su formato.`
      return null
    }
  }
}

/** La entrada de la IA convertida en argv, elemento a elemento. Nada se parte por espacios ni se interpreta. */
export function armarArgumentos(m: ManifiestoPrograma, entrada: Record<string, unknown>): { ok: true; args: string[] } | { ok: false; error: string } {
  const params = new Map((m.parametros ?? []).map((p) => [p.nombre, p]))
  for (const k of Object.keys(entrada ?? {})) if (!params.has(k)) return { ok: false, error: `«${k}» no es un parámetro de este programa.` }
  for (const p of params.values()) {
    const v = entrada?.[p.nombre]
    if (v === undefined || v === null) { if (p.requerido) return { ok: false, error: `Falta «${p.nombre}».` }; continue }
    const e = validarValor(p, v)
    if (e) return { ok: false, error: e }
  }
  const presente = (n: string) => entrada?.[n] !== undefined && entrada?.[n] !== null && entrada?.[n] !== false
  // una sola pasada: el valor sustituido no se vuelve a mirar
  const poner = (t: string) => t.replace(HUECO, (_m, n: string) => String(entrada?.[n] ?? ''))
  const args: string[] = []
  for (const a of m.argumentos ?? []) {
    if (typeof a === 'string') {
      const usados = [...a.matchAll(HUECO)].map((x) => x[1])
      if (usados.some((n) => !presente(n))) continue          // un argumento con un parámetro que no vino, fuera
      args.push(poner(a))
    } else if (presente(a.si)) for (const t of a.poner) args.push(poner(t))
  }
  return { ok: true, args }
}

/** Solo lo básico y lo que el manifiesto nombra. */
export function entornoMinimo(m: ManifiestoPrograma, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {}
  const permitidas = new Set([...BASICAS, ...(m.entorno ?? [])].map((x) => x.toUpperCase()))
  for (const [k, v] of Object.entries(env)) if (v !== undefined && permitidas.has(k.toUpperCase())) out[k] = v
  return out
}

export async function ejecutarPrograma(m: ManifiestoPrograma, entrada: Record<string, unknown>,
  d: { spawn: Spawn; env?: NodeJS.ProcessEnv; tope?: number }, senal?: AbortSignal): Promise<Resultado> {
  const a = armarArgumentos(m, entrada)
  if (!a.ok) return { ok: false, fallo: 'entrada', texto: a.error }
  const tope = d.tope ?? TOPE_SALIDA
  return new Promise<Resultado>((resolve) => {
    let hijo: ChildProcess
    try {
      hijo = d.spawn(m.orden, a.args, { shell: false, cwd: m.carpeta || undefined, env: entornoMinimo(m, d.env ?? process.env), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (e) { resolve({ ok: false, fallo: 'otro', texto: `No se pudo arrancar: ${(e as Error).message}` }); return }
    let salida = '', errores = '', recortado = false, porTiempo = false, acabado = false
    const juntar = (prev: string, c: Buffer | string) => { const s = prev + String(c); if (s.length > tope) { recortado = true; return s.slice(0, tope) } return s }
    hijo.stdout?.on('data', (c) => { salida = juntar(salida, c) })
    hijo.stderr?.on('data', (c) => { errores = juntar(errores, c) })
    const matar = () => { try { hijo.kill('SIGKILL') } catch { /* ya no está */ } }
    const reloj = setTimeout(() => { porTiempo = true; matar() }, m.tiempoMs ?? PLAZO_PROGRAMA_MS)
    const cortar = () => { porTiempo = true; matar() }
    senal?.addEventListener('abort', cortar, { once: true })
    const fin = (r: Resultado) => { if (acabado) return; acabado = true; clearTimeout(reloj); senal?.removeEventListener('abort', cortar); resolve(r) }
    hijo.on('error', (e: NodeJS.ErrnoException) => fin({ ok: false, fallo: 'otro', texto: e.code === 'ENOENT' ? `No encuentro el programa «${m.orden}».` : `No se pudo arrancar: ${e.message}` }))
    hijo.on('close', (codigo) => {
      const nota = recortado ? '\n… (recortado)' : ''
      if (porTiempo) return fin({ ok: false, fallo: 'tiempo', texto: senal?.aborted ? 'Cortado.' : `Pasó de ${Math.round((m.tiempoMs ?? PLAZO_PROGRAMA_MS) / 1000)} s y se paró.` })
      if (codigo === 0) return fin({ ok: true, texto: (salida.trimEnd() || '(sin salida)') + nota, datos: { codigo } })
      fin({ ok: false, fallo: 'rechazo', texto: `Salió con el código ${codigo}.${errores.trim() ? `\n${errores.trimEnd()}` : ''}${salida.trim() ? `\n${salida.trimEnd()}` : ''}${nota}`, datos: { codigo } })
    })
  })
}

export function capacidadDePrograma(m: ManifiestoPrograma, fuente: string, d: { spawn: Spawn; env?: NodeJS.ProcessEnv }): Capacidad {
  return { id: `programa:${fuente}:${m.nombre}`, origen: 'programa', fuente, nombre: m.nombre, descripcion: m.descripcion.slice(0, 400),
    esquema: esquemaDePrograma(m), clase: 'execute', ejecutar: (entrada, ctx) => ejecutarPrograma(m, entrada ?? {}, d, ctx.senal) }
}
