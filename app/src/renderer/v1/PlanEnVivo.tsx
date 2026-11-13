// La orden, antes de darla (salto de estructura, 13-nov): el dial de esfuerzo junto a la caja y, debajo, el plan que se
// dibuja mientras escribes, en cuatro casillas como una ficha de vuelo. Cambiar el esfuerzo cambia el plan delante de ti
// (las cifras se transforman letra a letra). Las cuentas: plan-en-vivo.ts; los niveles: main/taller/esfuerzo.ts.
import { AnimatePresence, motion } from 'motion/react'
import { TextMorph } from 'torph/react'
import { ESFUERZOS, type Esfuerzo } from '../../main/taller/esfuerzo'
import { IconoIA } from '../casa/TusIAs'
import { cn } from '../lib/cn'
import type { PlanMostrado } from './plan-en-vivo'

/** Cuánto pones en el encargo: Rápido, Normal, A fondo o Máximo (varias IAs a la vez). Flechas para moverse. */
export function DialEsfuerzo({ valor, onCambiar }: { valor: Esfuerzo; onCambiar(e: Esfuerzo): void }) {
  const mover = (d: number) => { const i = ESFUERZOS.findIndex((e) => e.id === valor); onCambiar(ESFUERZOS[(i + d + ESFUERZOS.length) % ESFUERZOS.length].id) }
  return (
    <div role="radiogroup" aria-label="Esfuerzo" className="relative flex h-7 items-center rounded-full border border-linea p-0.5"
      onKeyDown={(e) => { if (e.key === 'ArrowRight') { e.preventDefault(); mover(1) } else if (e.key === 'ArrowLeft') { e.preventDefault(); mover(-1) } }}>
      {ESFUERZOS.map((e) => {
        const activo = e.id === valor
        return (
          <button key={e.id} type="button" role="radio" aria-checked={activo} tabIndex={activo ? 0 : -1} title={e.pista} onClick={() => onCambiar(e.id)}
            className={cn('relative h-6 rounded-full px-2.5 text-[12px] whitespace-nowrap transition-colors', activo ? 'text-texto' : 'text-texto-3 hover:text-texto-2')}>
            {activo && <motion.span layoutId="esfuerzo-activo" aria-hidden className="absolute inset-0 rounded-full bg-s3" transition={{ type: 'spring', stiffness: 520, damping: 42 }} />}
            <span className="relative">{e.nombre}</span>
          </button>
        )
      })}
    </div>
  )
}

/** El plan, en cuatro casillas: quién, tiempo, coste y cómo se comprueba. Mientras se recalcula, el anterior se queda. */
export function PlanEnVivo({ plan, calculando, aviso }: { plan: PlanMostrado | null; calculando: boolean; aviso?: string | null }) {
  return (
    <AnimatePresence initial={false}>
      {plan && (
        <motion.section key="plan" aria-label="El plan" aria-live="polite" initial={{ opacity: 0, y: -6 }} animate={{ opacity: calculando ? 0.6 : 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: 'easeOut' }} className="grid gap-1.5">
          <div className="grid grid-cols-4 overflow-hidden rounded-3 border border-linea bg-s1 max-sm:grid-cols-2">
            {plan.celdas.map((c, i) => (
              <div key={c.titulo} className={cn('grid min-w-0 content-start gap-1 px-3.5 py-2.5', i > 0 && 'border-l border-linea', i === 2 && 'max-sm:border-l-0 max-sm:border-t', i === 3 && 'max-sm:border-t')}>
                <span className="font-mono text-[10px] tracking-[0.14em] text-texto-3 uppercase">{c.titulo}</span>
                <span className="flex min-w-0 items-center gap-1.5 text-[13.5px] leading-tight text-texto">
                  {i === 0 && (
                    <span className="flex shrink-0 -space-x-1">
                      {plan.ias.map((ia) => <span key={ia.id} className="grid size-[18px] place-items-center rounded-full border border-linea bg-fondo"><IconoIA id={ia.id} nombre={ia.nombre} px={11} /></span>)}
                    </span>
                  )}
                  <span className="min-w-0 truncate"><TextMorph>{c.valor}</TextMorph></span>
                </span>
                {c.nota && <span className="text-[11.5px] leading-snug text-texto-3">{c.nota}</span>}
              </div>
            ))}
          </div>
          {aviso && <p className="m-0 px-1 text-[12px] text-atencion">{aviso}</p>}
        </motion.section>
      )}
    </AnimatePresence>
  )
}
