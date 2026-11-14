// La reunión: tus IAs en corona sobre Esme, cada una unida a ella por una línea que baja hasta ella. Es lo primero que
// ves al abrir Esme por primera vez, y es la promesa dicha con tus datos: todas tus IAs, una sola mente. Se mueve solo
// mientras algo trabaja: mientras busca, los sitios vacíos laten y el símbolo piensa; al llegar, cada IA entra a su
// sitio, su línea se dibuja y Esme las recibe, una vez. Después, quieta. Con «menos movimiento», todo aparece ya puesto.
// La frase de debajo lo dice en palabras: aquí todo es aria-hidden.
import { motion, useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'
import { IconoIA } from '../casa/TusIAs'
import { cn } from '../lib/cn'
import { Senal } from '../marca/SenalVista'
import { lugarEnLaReunion } from './arranque-logica'

export type IAVista = { id: string; nombre: string; etiqueta: string }

// lo que Esme busca primero: si no encuentra nada, sus sitios se quedan vacíos (y mientras busca, laten)
const BUSCADAS: IAVista[] = [
  { id: 'claude', nombre: 'Claude', etiqueta: 'Claude' }, { id: 'chatgpt', nombre: 'ChatGPT', etiqueta: 'ChatGPT' },
  { id: 'gemini', nombre: 'Gemini', etiqueta: 'Gemini' }, { id: 'openrouter', nombre: 'OpenRouter', etiqueta: 'OpenRouter' },
]
const W = 560, H = 268, ICONO = 48, CENTRO = 92, RX = 212, RY = 150, CX = W / 2, CY = H - CENTRO / 2 - 6

export function Reunion({ ias, ocupada = false }: { ias: IAVista[] | null; ocupada?: boolean }) {
  const quieto = useReducedMotion() ?? false
  const buscando = ias === null
  const vacia = !ias?.length
  const sitios = vacia ? BUSCADAS : ias.slice(0, 6)
  const n = sitios.length
  // cuando la última línea llega a Esme, la cresta se eleva una vez (la mente las recibe) y vuelve a quedarse quieta
  const [recibe, setRecibe] = useState(false)
  const llegan = !vacia && !quieto
  useEffect(() => {
    if (!llegan) return
    const a = setTimeout(() => setRecibe(true), (0.35 + n * 0.08 + 0.45) * 1000), b = setTimeout(() => setRecibe(false), (0.35 + n * 0.08 + 1.6) * 1000)
    return () => { clearTimeout(a); clearTimeout(b) }
  }, [llegan, n])
  const puestos = sitios.map((ia, i) => {
    const l = lugarEnLaReunion(i, n)
    const x = CX + l.x * RX, y = CY + l.y * RY
    const d = Math.hypot(CX - x, CY - y), ux = (CX - x) / d, uy = (CY - y) / d
    // la línea va del borde del icono al borde del centro, sin tocarlos
    const desde = { x: x + ux * (ICONO / 2 + 6), y: y + uy * (ICONO / 2 + 6) }, hasta = { x: CX - ux * (CENTRO / 2 + 8), y: CY - uy * (CENTRO / 2 + 8) }
    return { ia, i, x, y, l, desde, hasta }
  })
  return (
    <div aria-hidden className="relative w-full max-w-[560px] select-none" style={{ aspectRatio: `${W} / ${H}` }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full overflow-visible">
        {puestos.map(({ ia, i, desde, hasta }) => vacia ? (
          <line key={`vacio-${ia.id}`} x1={desde.x} y1={desde.y} x2={hasta.x} y2={hasta.y} strokeWidth="1" strokeDasharray="2 6" strokeLinecap="round" style={{ stroke: 'var(--linea)' }} />
        ) : (
          <motion.line key={ia.id} x1={desde.x} y1={desde.y} x2={hasta.x} y2={hasta.y} strokeWidth="1.25" strokeLinecap="round" style={{ stroke: 'color-mix(in oklab, var(--acento) 55%, var(--linea))' }}
            initial={quieto ? false : { pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }}
            transition={{ delay: 0.35 + i * 0.08, duration: 0.55, ease: [0.3, 0, 0.2, 1] }} />
        ))}
      </svg>

      {/* el centro: Esme, que piensa mientras busca o encarga y, si no, está quieta */}
      <div className="absolute grid place-items-center rounded-full border border-linea bg-s1 shadow-[0_0_0_10px_color-mix(in_oklab,var(--acento)_6%,transparent)]"
        style={{ width: CENTRO, height: CENTRO, left: `${(CX / W) * 100}%`, top: `${(CY / H) * 100}%`, transform: 'translate(-50%, -50%)' }}>
        <Senal tam={58} estado={buscando || ocupada ? 'pensando' : recibe ? 'recordando' : 'reposo'} despertar titulo="" />
      </div>

      {puestos.map(({ ia, i, l, x, y }) => {
        const [quien, como] = ia.etiqueta.split(' · ')   // «Claude · tu suscripción»: quién y cómo lo pagas
        return (
          // el centro del icono cae justo en su sitio (de ahí sale su línea); su nombre va encima
          // al llegar tus IAs, cada una entra de nuevo a su sitio: no hereda el sitio vacío que ocupaba mientras buscaba
          <div key={vacia ? `vacio-${ia.id}` : ia.id} className="absolute" style={{ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%`, transform: 'translate(-50%, -50%)' }}>
            <motion.div className="relative"
              initial={quieto || vacia ? false : { opacity: 0, scale: 0.6, x: l.x * 46, y: l.y * 30 }} animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
              transition={{ delay: 0.1 + i * 0.08, type: 'spring', stiffness: 260, damping: 22 }}>
              <span className={cn('absolute bottom-full left-1/2 mb-1.5 grid -translate-x-1/2 justify-items-center leading-tight', vacia && 'opacity-50')}>
                <span className="text-[12.5px] whitespace-nowrap text-texto">{quien}</span>
                {como && <span className="text-[11px] whitespace-nowrap text-texto-3">{como}</span>}
              </span>
              <span className={cn('grid place-items-center rounded-full border bg-s1', vacia ? 'border-dashed border-linea' : 'border-linea shadow-sm',
                buscando && 'motion-safe:animate-[respirar_1.6s_ease-in-out_infinite]')}
                style={{ width: ICONO, height: ICONO, ...(buscando ? { animationDelay: `${i * 0.2}s` } : {}) }}>
                <IconoIA id={ia.id} nombre={ia.nombre} px={22} className={cn(vacia && 'opacity-35 grayscale')} />
              </span>
            </motion.div>
          </div>
        )
      })}
    </div>
  )
}
