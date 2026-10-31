// Esme en la muesca. El CONTRATO son los cuatro gestos (gestos-esme.ts), que salen de los cuatro estados del producto:
// quieta (quieto), respira (trabajando), asoma (te necesita) y celebra (terminado). La FORMA la pone la plantilla, en su
// carácter (`personaje`), y la capa del usuario puede cambiarla (decisión de operador, 31-oct: que no sea fija en el núcleo).
// Cuatro formas de casa —gota, luz, trazo y partículas—, cada una con los cuatro gestos. Dos reglas que ninguna rompe:
// en reposo (quieta) y con «menos movimiento» no se anima nada, y nunca se finge afecto (el gesto se lee en la postura).
import type { Gesto } from './gestos-esme'

export type PersonajeForma = 'gota' | 'luz' | 'trazo' | 'particulas'
export const FORMAS_PERSONAJE: PersonajeForma[] = ['gota', 'luz', 'trazo', 'particulas']

export function Personaje({ gesto, tam = 26, forma = 'gota' }: { gesto: Gesto; tam?: number; forma?: PersonajeForma }) {
  const Cuerpo = { gota: Gota, luz: Luz, trazo: Trazo, particulas: Particulas }[forma]
  return (
    <span className={`es-personaje es-${gesto} es-f-${forma} relative inline-grid shrink-0 place-items-center`} style={{ width: tam, height: tam }} aria-hidden>
      <style>{CSS}</style>
      <Cuerpo gesto={gesto} tam={tam} />
    </span>
  )
}

type Props = { gesto: Gesto; tam: number }

// (a) LA GOTA: una gota de tinta con ojos. La punta arriba, un poco ladeada, con brillo de tinta fresca.
function Gota({ gesto, tam }: Props) {
  const ojo = gesto === 'asoma' ? { dx: 1.4, dy: -1.3 } : { dx: 0, dy: 0 }
  return (
    <svg viewBox="0 0 26 26" width={tam} height={tam} className="es-cuerpo overflow-visible">
      <g transform="rotate(12 13 15)">
        <path d="M13 1.6C14.2 4.6 21.6 10.4 21.6 16.1a8.6 8.6 0 0 1-17.2 0C4.4 10.4 11.8 4.6 13 1.6Z" fill="var(--acento)" />
        <path d="M8.2 13.4c.4-2.2 1.9-4.2 3.4-5.6" stroke="var(--sobre-acento)" strokeOpacity=".35" strokeWidth="1.3" strokeLinecap="round" fill="none" />
      </g>
      {gesto === 'celebra'
        ? <g stroke="var(--sobre-acento)" strokeWidth="1.4" strokeLinecap="round" fill="none"><path d="M9.2 16.4q1.2-1.4 2.4 0" /><path d="M14.6 16.4q1.2-1.4 2.4 0" /><path d="M11.3 19.4q2 1.6 4 0" /></g>
        : <g fill="var(--sobre-acento)"><ellipse cx={10.6 + ojo.dx} cy={16.6 + ojo.dy} rx="1.2" ry="1.6" /><ellipse cx={15.8 + ojo.dx} cy={16.6 + ojo.dy} rx="1.2" ry="1.6" /></g>}
      {gesto === 'celebra' && <g className="es-chispas">{[0, 1, 2, 3, 4].map((i) => <circle key={i} className="es-gota" cx="13" cy="10" r="2" fill="var(--acento)" style={{ ['--a' as string]: `${-150 + i * 30}deg` }} />)}</g>}
    </svg>
  )
}

// (b) LUZ PURA: sin figura. Un halo que late y se abre; la muesca se ilumina. Quieta, una brasa tenue.
function Luz({ gesto, tam }: Props) {
  return (
    <svg viewBox="0 0 26 26" width={tam} height={tam} className="es-cuerpo overflow-visible">
      <defs>
        <radialGradient id="es-luz-g" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--acento)" stopOpacity="0.95" />
          <stop offset="55%" stopColor="var(--acento)" stopOpacity="0.45" />
          <stop offset="100%" stopColor="var(--acento)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle className="es-halo" cx="13" cy="13" r="12" fill="url(#es-luz-g)" />
      <circle className="es-nucleo" cx="13" cy="13" r="3.4" fill="var(--acento)" />
      {gesto === 'celebra' && <circle className="es-anillo" cx="13" cy="13" r="6" fill="none" stroke="var(--acento)" strokeWidth="1.6" />}
    </svg>
  )
}

// (c) TRAZO VIVO: una sola línea que se dibuja y se reorganiza. Quieta, un lazo sereno; al asomar, sube; al celebrar, florece.
const TRAZOS: Record<Gesto, string> = {
  quieta: 'M5 15 C8 9, 18 9, 21 15 C18 20, 8 20, 5 15',
  respira: 'M5 16 C8 9, 12 9, 13 13 C14 17, 18 17, 21 11',
  asoma: 'M5 18 C9 15, 11 8, 14 7 C18 6, 20 9, 21 12',
  celebra: 'M4 16 C8 12, 10 20, 13 15 C16 10, 18 18, 22 13',
}
function Trazo({ gesto, tam }: Props) {
  return (
    <svg viewBox="0 0 26 26" width={tam} height={tam} className="es-cuerpo overflow-visible" fill="none">
      <path className="es-linea" d={TRAZOS[gesto]} stroke="var(--acento)" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" pathLength={100} />
      {gesto === 'celebra' && <circle className="es-punto" cx="22" cy="13" r="1.9" fill="var(--acento)" />}
    </svg>
  )
}

// (d) PARTÍCULAS: Esme hecha de puntos que se recolocan. Quieta, un racimo; trabajando, orbitan; al asomar, suben; al celebrar, se esparcen.
const NUBES: Record<Gesto, [number, number][]> = {
  quieta: [[13, 11], [10, 14], [16, 14], [11, 17], [15, 17]],
  respira: [[13, 9], [9, 12], [17, 12], [10, 16], [16, 16]],
  asoma: [[16, 8], [13, 11], [18, 12], [12, 15], [16, 15]],
  celebra: [[13, 4], [5, 12], [21, 12], [8, 20], [18, 20]],
}
function Particulas({ gesto, tam }: Props) {
  return (
    <svg viewBox="0 0 26 26" width={tam} height={tam} className="es-cuerpo overflow-visible">
      {NUBES[gesto].map(([cx, cy], i) => (
        <circle key={i} className="es-punto" cx={cx} cy={cy} r="2" fill="var(--acento)" style={{ ['--i' as string]: i }} />
      ))}
    </svg>
  )
}

const CSS = `
/* el cuerpo: en reposo (quieta) no se mueve; sube al asomar; salta al celebrar */
.es-cuerpo { transform-origin: 50% 90%; transition: transform .35s cubic-bezier(.3,1.4,.5,1) }
.es-asoma .es-cuerpo { transform: translateY(-4px) rotate(-10deg); animation: es-asoma .6s cubic-bezier(.3,1.5,.5,1) }
@keyframes es-asoma { from { transform: translateY(6px) } }
.es-f-gota.es-respira .es-cuerpo { animation: es-respira 2.4s ease-in-out infinite }
@keyframes es-respira { 50% { transform: scale(1.06, .96) } }
.es-f-gota.es-celebra .es-cuerpo, .es-f-particulas.es-celebra .es-cuerpo { animation: es-salto .7s cubic-bezier(.3,1.3,.5,1) }
@keyframes es-salto { 40% { transform: translateY(-7px) scale(.94, 1.08) } 70% { transform: translateY(0) scale(1.08, .92) } }
.es-gota { opacity: 0; transform-box: fill-box; transform-origin: center; animation: es-gota .8s ease-out .12s }
@keyframes es-gota { 0% { opacity: 1; transform: rotate(var(--a)) translateX(2px) } 100% { opacity: 0; transform: rotate(var(--a)) translateX(10px) scale(.4) } }

/* luz: la brasa en reposo; late al trabajar; brilla y sube al asomar; el anillo se abre al celebrar */
.es-halo { transform-origin: center; opacity: .5; transition: opacity .4s }
.es-nucleo { transform-origin: center }
.es-respira .es-halo { animation: es-latido 2.4s ease-in-out infinite }
.es-asoma .es-halo { opacity: .95 }
@keyframes es-latido { 0%,100% { opacity: .4; transform: scale(.9) } 50% { opacity: .85; transform: scale(1.08) } }
.es-anillo { transform-origin: center; opacity: 0; animation: es-abre .7s ease-out }
@keyframes es-abre { 0% { opacity: .9; transform: scale(.3) } 100% { opacity: 0; transform: scale(1.6) } }

/* trazo: la línea se dibuja al trabajar; el remate aparece al celebrar */
.es-linea { transition: d .45s cubic-bezier(.3,1.2,.5,1) }
.es-f-trazo.es-respira .es-linea { stroke-dasharray: 100; animation: es-dibuja 2.2s ease-in-out infinite }
@keyframes es-dibuja { 0% { stroke-dashoffset: 100 } 55%,100% { stroke-dashoffset: 0 } }
.es-punto { transform-box: fill-box; transform-origin: center }
.es-f-trazo .es-punto { animation: es-aparece .4s ease-out .25s both }
@keyframes es-aparece { from { transform: scale(0) } }

/* partículas: cada punto viaja a su sitio; en reposo quietas */
.es-f-particulas .es-punto { transition: cx .5s cubic-bezier(.3,1.3,.5,1), cy .5s cubic-bezier(.3,1.3,.5,1) }
.es-f-particulas.es-respira .es-punto { animation: es-orbita 2.6s ease-in-out infinite; animation-delay: calc(var(--i) * .12s) }
@keyframes es-orbita { 50% { transform: translateY(-1.4px) } }

@media (prefers-reduced-motion: reduce) {
  .es-cuerpo, .es-gota, .es-halo, .es-nucleo, .es-anillo, .es-linea, .es-punto { animation: none !important; transition: none !important }
}
`
