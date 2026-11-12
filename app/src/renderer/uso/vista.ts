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
 *  Releer lleva el color de atención porque es lo que se puede recortar; el trabajo de verdad, tres pasos de la
 *  rampa del acento, que cada piel define. Vecinos comprobados con el validador de paletas (daltonismo y visión
 *  normal) en la piel por defecto, de día y de noche. */
export const PARTES = [
  { id: 'releer', nombre: 'Releer', que: 'volver a mandar la conversación en cada llamada', color: 'var(--atencion)' },
  { id: 'nuevo', nombre: 'Leer de nuevas', que: 'tus ficheros, lo que devuelven las herramientas y lo que pides', color: 'var(--actividad-2)' },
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
export function releerDelRango(uso: { peso: number; releer: number; porProveedor: { proveedor: string; conCache: boolean }[] }): { fraccion: number | null; mudos: string[] } {
  const mudos = uso.porProveedor.filter((p) => !p.conCache).map((p) => p.proveedor)
  const hayDato = uso.porProveedor.some((p) => p.conCache) && uso.peso > 0
  return { fraccion: hayDato ? Math.min(1, Math.max(0, uso.releer / uso.peso)) : null, mudos }
}
