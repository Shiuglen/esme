// Esme dibujada: una gota de tinta con ojos (gestos-esme.ts decide el gesto). Quieta no se mueve; respira solo mientras
// trabaja; al asomarse sube una vez y se queda mirando hacia lo que te espera; al celebrar da un salto y suelta unas
// gotas, una vez. Con «menos movimiento», ninguno se anima: el gesto se lee en la postura y en los ojos.
import type { Gesto } from './gestos-esme'

export function Personaje({ gesto, tam = 26 }: { gesto: Gesto; tam?: number }) {
  // los ojos miran adonde importa: arriba a la derecha (lo que te necesita) al asomarse; cerrados de gusto al celebrar
  const ojo = gesto === 'asoma' ? { dx: 1.4, dy: -1.3 } : { dx: 0, dy: 0 }
  return (
    <span className={`es-personaje es-${gesto} relative inline-grid shrink-0 place-items-center`} style={{ width: tam, height: tam }} aria-hidden>
      <style>{CSS}</style>
      <svg viewBox="0 0 26 26" width={tam} height={tam} className="es-cuerpo overflow-visible">
        {/* la gota: la punta arriba, un poco ladeada (tinta que acaba de caer), y un brillo de tinta fresca */}
        <g transform="rotate(12 13 15)">
          <path d="M13 1.6C14.2 4.6 21.6 10.4 21.6 16.1a8.6 8.6 0 0 1-17.2 0C4.4 10.4 11.8 4.6 13 1.6Z" fill="var(--acento)" />
          <path d="M8.2 13.4c.4-2.2 1.9-4.2 3.4-5.6" stroke="var(--sobre-acento)" strokeOpacity=".35" strokeWidth="1.3" strokeLinecap="round" fill="none" />
        </g>
        {gesto === 'celebra'
          ? <g stroke="var(--sobre-acento)" strokeWidth="1.4" strokeLinecap="round" fill="none"><path d="M9.2 16.4q1.2-1.4 2.4 0" /><path d="M14.6 16.4q1.2-1.4 2.4 0" /><path d="M11.3 19.4q2 1.6 4 0" /></g>
          : <g fill="var(--sobre-acento)"><ellipse cx={10.6 + ojo.dx} cy={16.6 + ojo.dy} rx="1.2" ry="1.6" /><ellipse cx={15.8 + ojo.dx} cy={16.6 + ojo.dy} rx="1.2" ry="1.6" /></g>}
      </svg>
      {gesto === 'celebra' && [0, 1, 2, 3, 4].map((i) => <span key={i} className="es-gota absolute size-[4px] rounded-full bg-acento" style={{ ['--a' as string]: `${-150 + i * 30}deg` }} />)}
    </span>
  )
}

const CSS = `
.es-cuerpo { transform-origin: 50% 90%; transition: transform .35s cubic-bezier(.3,1.4,.5,1) }
.es-asoma .es-cuerpo { transform: translateY(-4px) rotate(-10deg) }
.es-respira .es-cuerpo { animation: es-respira 2.4s ease-in-out infinite }
@keyframes es-respira { 50% { transform: scale(1.06, .96) } }
.es-asoma .es-cuerpo { animation: es-asoma .6s cubic-bezier(.3,1.5,.5,1) }
@keyframes es-asoma { from { transform: translateY(6px) } }
.es-celebra .es-cuerpo { animation: es-salto .7s cubic-bezier(.3,1.3,.5,1) }
@keyframes es-salto { 40% { transform: translateY(-7px) scale(.94, 1.08) } 70% { transform: translateY(0) scale(1.08, .92) } }
.es-gota { left: 50%; top: 40%; opacity: 0; animation: es-gota .8s ease-out .12s }
@keyframes es-gota { 0% { opacity: 1; transform: rotate(var(--a)) translateX(4px) } 100% { opacity: 0; transform: rotate(var(--a)) translateX(17px) scale(.4) } }
@media (prefers-reduced-motion: reduce) { .es-cuerpo, .es-gota { animation: none !important; transition: none } }
`
