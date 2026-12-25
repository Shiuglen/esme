// Esme en la muesca (31-oct): una gota de tinta con ojos que vive en la barra. Cuatro gestos —quieta, respira (trabaja),
// se asoma (algo te necesita) y celebra (algo acaba de terminar bien)— y una frase para cada uno, con humor seco y con los
// hechos. Dos reglas de la casa: en reposo no se mueve nada (respirar es solo mientras trabaja) y nunca finge afecto
// (cuenta lo que pasa; no dice sentir nada). Puro: Personaje.tsx solo lo dibuja.
import type { TareaTaller } from '../lib/bridge'

export type Gesto = 'quieta' | 'respira' | 'asoma' | 'celebra'
export const gestoDe = (e: { vivo: boolean; teNecesita: number; celebrando: boolean }): Gesto =>
  e.celebrando ? 'celebra' : e.teNecesita > 0 ? 'asoma' : e.vivo ? 'respira' : 'quieta'

/** Las que han pasado a «lista» desde la última vez. Sin una vez anterior (la app acaba de abrir), ninguna. */
export function recienTerminadas(antes: TareaTaller[], ahora: TareaTaller[]): TareaTaller[] {
  // sin una vez anterior, nada está en `previo`: no se celebra lo de antes de abrir
  const previo = new Map(antes.map((t) => [t.id, t.estado]))
  return ahora.filter((t) => t.estado === 'lista' && previo.has(t.id) && previo.get(t.id) !== 'lista')
}

const n = (k: number, uno: string, varios: string) => `${k} ${k === 1 ? uno : varios}`
type Cuentas = { teNecesita: number; enMarcha: number; terminada?: string }
type Frase = (c: Cuentas) => string
// Las sobrias dicen lo que pasa; las de humor esperan a que la persona conozca a Esme (una semana desde el primer uso, 9-nov):
// a quien llega, un «Psst» o una «gota de tinta» le suenan a broma interna de un producto que aún no entiende.
const FRASES: Record<Gesto, { sobrias: Frase[]; humor: Frase[] }> = {
  quieta: {
    sobrias: [() => 'Pide algo, o escribe / para una orden', () => 'Todo en calma. Escribe, o / para una orden'],
    humor: [() => 'Nada a medias. ¿Qué toca? (o / para una orden)'],
  },
  respira: {
    sobrias: [(c) => `Trabajo en ${n(c.enMarcha, 'cosa', 'cosas')}. Tú sigue con lo tuyo.`, (c) => `${n(c.enMarcha, 'cosa', 'cosas')} en marcha. Puedes pedir otra.`],
    humor: [(c) => `Con ${n(c.enMarcha, 'cosa', 'cosas')} entre manos. Cabe una más.`, (c) => `${c.enMarcha === 1 ? 'Una tarea' : `${c.enMarcha} tareas`} en marcha. Sin prisa, sin pausa.`],
  },
  asoma: {
    // lo que cuenta son decisiones (un permiso, un fallo, algo por revisar): no todas están paradas esperándote, y con Esme
    // sin ti lo demás sigue aunque cierres. Decir «N tareas no siguen sin ti» era falso (13-nov)
    sobrias: [(c) => `Hay ${n(c.teNecesita, 'decisión', 'decisiones')} esperándote.`, (c) => `${c.teNecesita === 1 ? 'Una cosa espera' : `${c.teNecesita} cosas esperan`} que decidas.`],
    humor: [(c) => `Psst: ${c.teNecesita} ${c.teNecesita === 1 ? 'cosa espera' : 'cosas esperan'} tu sí.`],
  },
  celebra: {
    sobrias: [(c) => `Hecho: «${c.terminada}».`, (c) => `«${c.terminada}» está lista para que la mires.`],
    humor: [(c) => `Terminado «${c.terminada}». Ni una gota de tinta fuera.`],
  },
}
// respira también mientras piensa en la conversación, sin nada en el Taller: entonces no hay cosas que contar
const PENSANDO = { sobrias: [() => 'Pensando. Tú sigue con lo tuyo.'], humor: [() => 'Dándole vueltas a lo tuyo.'] }

const SEMANA = 7 * 24 * 3600 * 1000
/** ¿Ya conoce a Esme? Una semana desde la primera vez que la abrió. */
export const conoceAEsme = (primerUso: number, ahora: number) => ahora - primerUso >= SEMANA

/** La frase del momento. La semilla la elige (la hora, el número de tareas): lo mismo da siempre lo mismo. Con `confianza`, entra el humor. */
export const fraseDe = (g: Gesto, c: Cuentas, semilla: number, confianza = false) => {
  const i = Math.abs(Math.trunc(semilla))
  const grupo = g === 'respira' && c.enMarcha === 0 ? PENSANDO : FRASES[g]
  const l: Frase[] = confianza ? [...grupo.sobrias, ...grupo.humor] : grupo.sobrias
  return l[i % l.length](c)
}
