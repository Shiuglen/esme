// La orden, antes de darla (salto de estructura, 13-nov): el dial de esfuerzo junto a la caja y, debajo, el plan que se
// dibuja mientras escribes, en cuatro casillas como una ficha de vuelo. Cambiar el esfuerzo cambia el plan delante de ti
// (las cifras se transforman letra a letra). Las cuentas: plan-en-vivo.ts; los niveles: main/taller/esfuerzo.ts.
import { AnimatePresence, motion } from 'motion/react'
import { TextMorph } from 'torph/react'
import { ESFUERZOS, type Esfuerzo } from '../../main/taller/esfuerzo'
import type { EleccionEsfuerzo } from '../../main/esfuerzo/niveles'
import { IconoIA } from '../casa/TusIAs'
import { cn } from '../lib/cn'
import type { PlanMostrado, PreciosDeNiveles } from './plan-en-vivo'
import { DiezPuntos } from './DiezPuntos'

const AUTO = { id: 'auto' as const, nombre: 'Auto', pista: 'Esme elige el esfuerzo por lo que aprendió de tus recibos' }
const OPCIONES: readonly { id: EleccionEsfuerzo; nombre: string; pista: string }[] = [AUTO, ...ESFUERZOS]

/** Cuánto pones en el encargo: Auto (lo elige Esme), Rápido, Normal, A fondo o Máximo (varias IAs a la vez). Flechas para
 *  moverse. `auto`: con Auto, el nivel que eligió; lleva una marca para que se vea cuál. */
export function DialEsfuerzo({ valor, auto, onCambiar }: { valor: EleccionEsfuerzo; auto?: Esfuerzo | null; onCambiar(e: EleccionEsfuerzo): void }) {
  const mover = (d: number) => { const i = OPCIONES.findIndex((e) => e.id === valor); onCambiar(OPCIONES[(i + d + OPCIONES.length) % OPCIONES.length].id) }
  return (
    <div role="radiogroup" aria-label="Esfuerzo" className="relative flex h-7 items-center rounded-full border border-linea p-0.5"
      onKeyDown={(e) => { if (e.key === 'ArrowRight') { e.preventDefault(); mover(1) } else if (e.key === 'ArrowLeft') { e.preventDefault(); mover(-1) } }}>
      {OPCIONES.map((e) => {
        const activo = e.id === valor, elegidoPorAuto = !!auto && e.id === auto
        return (
          <button key={e.id} type="button" role="radio" aria-checked={activo} tabIndex={activo ? 0 : -1} onClick={() => onCambiar(e.id)}
            title={elegidoPorAuto ? `${e.pista}. Auto lo elige para esto.` : e.pista}
            className={cn('relative h-6 rounded-full px-2.5 text-[12px] whitespace-nowrap transition-colors', activo ? 'text-texto' : elegidoPorAuto ? 'text-texto-2' : 'text-texto-3 hover:text-texto-2')}>
            {activo && <motion.span layoutId="esfuerzo-activo" aria-hidden className="absolute inset-0 rounded-full bg-s3" transition={{ type: 'spring', stiffness: 520, damping: 42 }} />}
            {elegidoPorAuto && <span aria-hidden className="absolute top-[3px] left-1/2 size-[3px] -translate-x-1/2 rounded-full bg-acento" />}
            <span className="relative">{e.nombre}</span>
          </button>
        )
      })}
    </div>
  )
}

/** El plan, en cuatro casillas: quién, tiempo, coste y cómo se comprueba. Debajo, lo que costaría con cada esfuerzo (se
 *  elige ahí mismo) y, con Auto, cuál eligió y por qué. Mientras se recalcula, el anterior se queda. */
export function PlanEnVivo({ plan, calculando, aviso, precios, eleccion, nivel, onElegir }: {
  plan: PlanMostrado | null; calculando: boolean; aviso?: string | null
  precios?: PreciosDeNiveles; eleccion?: EleccionEsfuerzo; nivel?: Esfuerzo; onElegir?(e: EleccionEsfuerzo): void
}) {
  return (
    <AnimatePresence initial={false}>
      {plan && (
        <motion.section key="plan" aria-label="El plan" aria-live="polite" initial={{ opacity: 0, y: -6 }} animate={{ opacity: calculando ? 0.6 : 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: 'easeOut' }} className="grid gap-1.5">
          <div className="overflow-hidden rounded-3 border border-linea bg-s1">
            {/* quién va primero y más ancho: «OpenRouter · DeepSeek V3» tiene que leerse entero (la regla de abajo, igual) */}
            <div className="grid grid-cols-[1.4fr_1fr_1fr_1fr] max-sm:grid-cols-2">
              {plan.celdas.map((c, i) => (
                <div key={c.titulo} className={cn('grid min-w-0 content-start gap-1 px-3.5 py-2.5', i > 0 && 'border-l border-linea', i === 2 && 'max-sm:border-l-0 max-sm:border-t', i === 3 && 'max-sm:border-t')}>
                  <span className="text-[11.5px] text-texto-3">{c.titulo}</span>
                  <span className="flex min-w-0 items-center gap-1.5 text-[13.5px] leading-tight text-texto">
                    {i === 0 && (
                      <span className="flex shrink-0 -space-x-1">
                        {plan.ias.map((ia) => <span key={ia.id} className="grid size-[18px] place-items-center rounded-full border border-linea bg-fondo"><IconoIA id={ia.id} nombre={ia.nombre} px={11} /></span>)}
                      </span>
                    )}
                    <span className="min-w-0 truncate" title={c.valor}><TextMorph>{c.valor}</TextMorph></span>
                  </span>
                  {c.aciertos && (
                    <span className="flex items-center gap-1.5 text-[11.5px] leading-snug text-texto-3 tabular-nums"><DiezPuntos llenos={c.aciertos.deCada10} etiqueta={c.aciertos.etiqueta} />{c.aciertos.dicho}</span>
                  )}
                  {c.nota && <span className="text-[11.5px] leading-snug text-texto-3">{c.nota}</span>}
                </div>
              ))}
            </div>
            {precios && (
              // lo mismo con cada esfuerzo, en una regla: el precio manda y el tiempo acompaña; pulsar uno lo elige
              <div role="group" aria-label="Con cada esfuerzo" className="grid grid-cols-[1.4fr_1fr_1fr_1fr] border-t border-linea max-sm:grid-cols-2">
                {precios.niveles.map((n, i) => {
                  const este = n.nivel === nivel, delAuto = eleccion === 'auto' && n.nivel === precios.auto
                  return (
                    <button key={n.nivel} type="button" aria-pressed={este} onClick={() => onElegir?.(n.nivel)}
                      className={cn('grid min-w-0 justify-items-start gap-0.5 px-3.5 py-2 text-left transition-colors', i > 0 && 'border-l border-linea', i === 2 && 'max-sm:border-l-0 max-sm:border-t', i === 3 && 'max-sm:border-t',
                        este ? 'bg-s3' : 'hover:bg-s2')}>
                      <span className={cn('inline-flex items-center gap-1.5 text-[12px]', este ? 'text-texto' : 'text-texto-2')}>
                        {n.nombre}{delAuto && <span className="rounded-full bg-acento-velo px-1.5 text-[10.5px] leading-[16px] text-acento">Auto</span>}
                      </span>
                      <span className="flex items-baseline gap-1.5 tabular-nums">
                        <span className={cn('text-[13px]', este ? 'text-texto' : 'text-texto-2')}><TextMorph>{n.precio}</TextMorph></span>
                        <span className="text-[11.5px] text-texto-3">{n.futuros > 1 ? `${n.futuros} IAs, ${n.tiempo}` : n.tiempo}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
          {eleccion === 'auto' && precios && <p className="m-0 px-1 text-[12px] leading-[1.5] text-pretty text-texto-3">Auto elige {precios.niveles.find((n) => n.nivel === precios.auto)?.nombre ?? precios.auto}: {precios.porque.charAt(0).toLowerCase()}{precios.porque.slice(1)}</p>}
          {aviso && <p className="m-0 px-1 text-[12px] text-atencion">{aviso}</p>}
        </motion.section>
      )}
    </AnimatePresence>
  )
}
