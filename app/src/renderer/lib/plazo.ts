// Cuándo se renueva una ventana, dicho como lo diría una persona: «a las 17:00», «mañana a las 9:00», «el lunes a las
// 9:00», y cuánto falta: «en 2 h 14 min». Puro; la zona horaria se puede fijar para las pruebas.

/** Cuánto falta, redondeado a lo que importa: minutos si es hoy, días si es lejos. */
export function enCuanto(ms: number): string {
  const min = Math.ceil(ms / 60_000)
  if (min <= 1) return 'en menos de un minuto'
  if (min < 60) return `en ${min} min`
  const h = Math.floor(min / 60), resto = min % 60
  if (h < 24) return resto ? `en ${h} h ${resto} min` : `en ${h} h`
  const dias = Math.round(h / 24)
  return dias === 1 ? 'en 1 día' : `en ${dias} días`
}

/** Lo que dura algo, sin el «en»: «10 min antes de renovarse». */
export const durante = (ms: number): string => enCuanto(ms).slice(3)

/** La hora a la que pasa, relativa a hoy. */
export function aLaHora(ts: number, ahora: number, zona?: string): string {
  const con = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-ES', { ...o, ...(zona ? { timeZone: zona } : {}) })
  const dia = (t: number) => con({ year: 'numeric', month: '2-digit', day: '2-digit' }).format(t)
  const hora = con({ hour: 'numeric', minute: '2-digit', hour12: false }).format(ts)
  const DIA = 24 * 3600_000
  if (dia(ts) === dia(ahora)) return `a las ${hora}`
  if (dia(ts) === dia(ahora + DIA)) return `mañana a las ${hora}`
  if (ts - ahora < 7 * DIA) return `el ${con({ weekday: 'long' }).format(ts)} a las ${hora}`
  return `el ${con({ day: 'numeric', month: 'short' }).format(ts).replace('.', '')}`
}
