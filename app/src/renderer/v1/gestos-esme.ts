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
const FRASES: Record<Gesto, ((c: Cuentas) => string)[]> = {
  quieta: [
    () => 'Pide algo, o escribe / para una orden',
    () => 'Todo en calma. Escribe, o / para una orden',
    () => 'Nada a medias. ¿Qué toca? (o / para una orden)',
  ],
  respira: [
    (c) => `Trabajo en ${n(c.enMarcha, 'cosa', 'cosas')}. Tú sigue con lo tuyo.`,
    (c) => `${n(c.enMarcha, 'cosa', 'cosas')} en marcha. Puedes pedir otra.`,
    (c) => `Con ${n(c.enMarcha, 'cosa', 'cosas')} entre manos. Cabe una más.`,
    (c) => `${c.enMarcha === 1 ? 'Una tarea' : `${c.enMarcha} tareas`} en el Taller. Sin prisa, sin pausa.`,
  ],
  asoma: [
    (c) => `Psst: ${c.teNecesita} ${c.teNecesita === 1 ? 'cosa espera' : 'cosas esperan'} tu sí.`,
    (c) => `Hay ${n(c.teNecesita, 'decisión', 'decisiones')} con tu nombre en Inicio.`,
    (c) => `${c.teNecesita === 1 ? 'Una tarea no sigue' : `${c.teNecesita} tareas no siguen`} sin ti. Están en Inicio.`,
  ],
  celebra: [
    (c) => `Hecho: «${c.terminada}».`,
    (c) => `«${c.terminada}» está lista para que la mires.`,
    (c) => `Terminado «${c.terminada}». Ni una gota de tinta fuera.`,
  ],
}
/** La frase del momento. La semilla la elige (la hora, el número de tareas): lo mismo da siempre lo mismo. */
// respira también mientras piensa en la conversación, sin nada en el Taller: entonces no hay cosas que contar
const PENSANDO = ['Dándole vueltas a lo tuyo.', 'Pensando. Tú sigue con lo tuyo.']
export const fraseDe = (g: Gesto, c: Cuentas, semilla: number) => {
  const i = Math.abs(Math.trunc(semilla))
  if (g === 'respira' && c.enMarcha === 0) return PENSANDO[i % PENSANDO.length]
  const l = FRASES[g]; return l[i % l.length](c)
}
