// Cálculos de la vista de Uso: días seguidos (rellenando huecos) y la rejilla de actividad tipo GitHub.
export type Dia = { dia: string; costeUSD: number; tokens: number }
export type Celda = { dia: string; tokens: number; costeUSD: number; nivel: 0 | 1 | 2 | 3 | 4; futuro: boolean }

const clave = (f: Date) => `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
const mas = (f: Date, n: number) => { const x = new Date(f); x.setDate(x.getDate() + n); return x }

/** Los últimos `n` días hasta hoy (incluido), con ceros donde no hubo uso. */
export function diasSeguidos(datos: Dia[], hoy: Date, n: number): Dia[] {
  const por = new Map(datos.map((d) => [d.dia, d]))
  return Array.from({ length: n }, (_, i) => { const k = clave(mas(hoy, i - n + 1)); return por.get(k) ?? { dia: k, costeUSD: 0, tokens: 0 } })
}

/** `semanas` columnas de lunes a domingo; la última contiene hoy. Nivel por cuantiles de los días con actividad. */
export function rejillaActividad(datos: Dia[], hoy: Date, semanas: number): Celda[][] {
  const por = new Map(datos.map((d) => [d.dia, d]))
  const valores = datos.map((d) => d.tokens).filter((t) => t > 0).sort((a, b) => a - b)
  const q = (p: number) => valores[Math.min(valores.length - 1, Math.floor(p * valores.length))] ?? Infinity
  const cortes = [q(0.25), q(0.5), q(0.75)]
  const nivel = (t: number): Celda['nivel'] => (t <= 0 ? 0 : t <= cortes[0] ? 1 : t <= cortes[1] ? 2 : t <= cortes[2] ? 3 : 4)
  const lunes = mas(hoy, -((hoy.getDay() + 6) % 7))                    // lunes de esta semana
  const inicio = mas(lunes, -7 * (semanas - 1)), hoyK = clave(hoy)
  return Array.from({ length: semanas }, (_, s) => Array.from({ length: 7 }, (_, d) => {
    const f = mas(inicio, s * 7 + d), k = clave(f), x = por.get(k)
    return { dia: k, tokens: x?.tokens ?? 0, costeUSD: x?.costeUSD ?? 0, nivel: nivel(x?.tokens ?? 0), futuro: k > hoyK }
  }))
}

/** Las partes del peso, siempre en este orden y con este color: el color sigue a la parte, no a su tamaño.
 *  Releer lleva el color de atención porque es lo que se puede recortar. Leer de nuevas, la tercera luz de la piel
 *  (otro tono, no otro paso del mismo verde: con tres verdes, el más apagado no llegaba a 3:1 contra la superficie
 *  en ninguna piel). Responder y guardar, dos pasos de la rampa del acento.
 *  Pasado por el validador de paletas en las seis pieles de la casa (daltonismo, visión normal y contraste): los
 *  vecinos pasan en todas. Queda un aviso: de día, «guardar» está a 2,81:1; por eso cada parte va también con
 *  su nombre, en la lectura de cada columna y en la tabla. */
export const PARTES = [
  { id: 'releer', nombre: 'Releer', que: 'volver a mandar la conversación en cada llamada', color: 'var(--atencion)' },
  { id: 'nuevo', nombre: 'Leer de nuevas', que: 'tus ficheros, lo que devuelven las herramientas y lo que pides', color: 'var(--luz-3)' },
  { id: 'respuesta', nombre: 'Responder', que: 'lo que escribe el modelo', color: 'var(--actividad-4)' },
  { id: 'cache', nombre: 'Guardar en caché', que: 'dejar la conversación lista para releerla barata', color: 'var(--actividad-3)' },
] as const
export type ParteId = (typeof PARTES)[number]['id']
export type Partes = Record<ParteId, number>
export type Trozo = (typeof PARTES)[number] & { valor: number; fraccion: number }

const pos = (x: number) => (Number.isFinite(x) && x > 0 ? x : 0)
export const pesoDePartes = (p: Partes) => PARTES.reduce((s, x) => s + pos(p[x.id]), 0)

/** El reparto de un peso en sus cuatro partes, en el orden fijo. La fracción es sobre la suma; sin peso, todo 0. */
export function anatomia(p: Partes): Trozo[] {
  const total = pesoDePartes(p)
  return PARTES.map((x) => ({ ...x, valor: pos(p[x.id]), fraccion: total > 0 ? pos(p[x.id]) / total : 0 }))
}

const veces = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: n < 10 ? 1 : 0 })

/** Cómo cambió lo releído de una tarea entre el primer turno a la vista y el último, en una frase.
 *  `turnos` es el total de la tarea: si solo viajan los últimos, la cuenta empieza donde toca. */
export function lecturaDeTurnos(porTurno: Partes[], turnos: number, fmt: (n: number) => string): string | null {
  if (porTurno.length < 2) return null
  const a = pos(porTurno[0].releer), b = pos(porTurno[porTurno.length - 1].releer), n1 = Math.max(1, turnos - porTurno.length + 1)
  if (a === 0 && b === 0) return null
  if (a === 0) return `En el turno ${n1} no había nada que releer; en el ${turnos} ya fueron ${fmt(b)}.`
  if (b >= a * 2) return `Releer pasó de ${fmt(a)} en el turno ${n1} a ${fmt(b)} en el ${turnos}: se multiplicó por ${veces(b / a)}.`
  if (b > a) return `Releer pasó de ${fmt(a)} en el turno ${n1} a ${fmt(b)} en el ${turnos}: creció un ${Math.round((b / a - 1) * 100)} %.`
  return `Releer no creció: ${fmt(a)} en el turno ${n1} y ${fmt(b)} en el ${turnos}.`
}

export type FilaTurno = Partes & { turno: number; peso: number }
export const SIN_CACHE = 'Este proveedor no cuenta su caché: lo releído va dentro de «leer de nuevas».'

/** Las filas de la gráfica turno a turno: cada turno con su número de verdad (si solo viajan los últimos, empieza
 *  donde toca) y su peso. Lo que no es una cantidad vale 0, para que una columna no salga rota. */
export function filasDeTurnos(porTurno: Partes[], turnos: number): FilaTurno[] {
  const desde = Math.max(1, turnos - porTurno.length + 1)
  return porTurno.map((t, i) => {
    const fila = { turno: desde + i, peso: pesoDePartes(t) } as FilaTurno
    for (const x of PARTES) fila[x.id] = pos(t[x.id])
    return fila
  })
}

/** Una cantidad para las marcas de un eje: redonda y corta. Los decimales van en la lectura de cada columna. */
export const fmtEje = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 1 })} M` : n >= 1e3 ? `${Math.round(n / 1e3)} mil` : String(Math.round(pos(n))))

/** Lo que dice un turno al pasar por él: cada parte con su cantidad y su porción, en el orden fijo. Un 0 de un
 *  proveedor que cuenta su caché es un dato y sale; si no la cuenta, releer y guardar no son 0, son «sin dato»:
 *  no salen, y la nota lo dice. */
export function detalleDelTurno(t: Partes, conCache: boolean): { peso: number; lineas: Trozo[]; nota: string | null } {
  const lineas = anatomia(t).filter((x) => conCache || (x.id !== 'releer' && x.id !== 'cache'))
  return { peso: pesoDePartes(t), lineas, nota: conCache ? null : SIN_CACHE }
}

export type ConMochila = { base?: number; llamadas?: number; releidas?: number }
export type Mochila = { base: number; llamadas: number; fraccion: number | null }

/** La mochila de una tarea: lo que su primera llamada leyó antes de trabajar (las instrucciones y las herramientas
 *  que lleva el motor, con sus conectores si los tiene, más el encargo) y qué parte de lo releído fue volver a cargarla en las demás llamadas.
 *  Es una cuenta gruesa: supone que cada llamada después de la primera la releyó entera. Si eso da más de lo que la
 *  tarea releyó de verdad (la caché caducó, o el motor compactó), no se da porcentaje. */
export function mochilaDe(t: ConMochila): Mochila | null {
  const base = pos(t.base ?? 0), llamadas = Math.floor(pos(t.llamadas ?? 0)), releidas = pos(t.releidas ?? 0)
  if (base === 0 || llamadas === 0) return null
  const suya = base * (llamadas - 1)
  return { base, llamadas, fraccion: suya > 0 && suya <= releidas ? suya / releidas : null }
}

/** La mochila de una tarea, en una frase. */
export function lecturaDeMochila(m: Mochila | null, fmt: (n: number) => string): string | null {
  if (!m) return null
  const que = `${fmt(m.base)} fichas ya puestas antes de trabajar: las instrucciones y las herramientas que lleva el motor, más tu encargo`
  if (m.llamadas === 1) return `Su única llamada al modelo empezó con ${que}.`
  const parte = m.fraccion === null ? '' : ` Volver a cargar esa mochila fue cerca del ${Math.round(m.fraccion * 100)} % de lo releído.`
  return `Hizo ${m.llamadas.toLocaleString('es-ES')} llamadas al modelo y cada una empezó con ${que}.${parte}`
}

/** La mochila más reciente del rango: las filas llegan de la última tarea a la primera. */
export const mochilaDelRango = (porTarea: ConMochila[]): number | null => {
  for (const t of porTarea) { const b = pos(t.base ?? 0); if (b > 0) return b }
  return null
}

/** Las filas ordenadas de la que más pesa a la que menos (sin tocar la lista que llega). */
export const porPeso = <T extends { peso: number }>(filas: T[]): T[] => [...filas].sort((a, b) => b.peso - a.peso)

export type ConPeso = { peso: number; releer: number; conCache: boolean }

/** Qué parte del peso fue releer la conversación, dicho para una persona. Si el motor no contó su caché no se
 *  inventa un 0 %: lo releído va entonces dentro de la entrada y no se puede separar. */
export function parteReleer(x: ConPeso): { fraccion: number | null; texto: string } {
  if (!x.conCache || !(x.peso > 0)) return { fraccion: null, texto: 'sin dato de relectura' }
  const fraccion = Math.min(1, Math.max(0, x.releer / x.peso))
  return { fraccion, texto: `${Math.round(fraccion * 100)} % releer` }
}

/** La parte de releer de todo el rango, sobre el peso entero: así la cifra grande y la barra dicen lo mismo.
 *  Si algún proveedor no cuenta su caché, lo suyo releído va dentro de «leer de nuevas»: la cifra es un mínimo, y
 *  `mudos` dice quiénes son. Si ninguno la cuenta, no hay cifra. */
export function releerDelRango(uso: { peso: number; releer: number; porProveedor: { proveedor: string; corto?: string; conCache: boolean }[] }): { fraccion: number | null; mudos: string[] } {
  const mudos = uso.porProveedor.filter((p) => !p.conCache).map((p) => p.corto || p.proveedor)
  const hayDato = uso.porProveedor.some((p) => p.conCache) && uso.peso > 0
  return { fraccion: hayDato ? Math.min(1, Math.max(0, uso.releer / uso.peso)) : null, mudos }
}
