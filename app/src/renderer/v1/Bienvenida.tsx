// La primera vez en Oficio (spec 2026-10-31-esme-v1-colaboradores): tres pasos y ni uno más. Elegir tu oficio viendo qué
// secciones tendrá; tu primera tarea, la que trae la plantilla (`success.task` del kit), editable antes de encargarla; y
// cómo se trabaja aquí. Sale una vez (v1/interfaz.ts) y se puede volver a ver desde el rail.
import { ArrowRight, Check } from 'lucide-react'
import { useState } from 'react'
import { cn } from '../lib/cn'
import { guardarBienvenida, guardarPlantilla } from './interfaz'
import type { PlantillaCasa } from './plantillas-casa'

export function Bienvenida({ plantillas, plantilla, motores, onEncargar, onTienda, onTerminar, pasoInicial = 0 }: {
  plantillas: PlantillaCasa[]; plantilla: PlantillaCasa; motores: number
  onEncargar(texto: string): void; onTienda(): void; onTerminar(): void; pasoInicial?: number
}) {
  const [paso, setPaso] = useState(pasoInicial)
  const [texto, setTexto] = useState(plantilla.success.task)
  const [encargada, setEncargada] = useState(false)
  const terminar = () => { guardarBienvenida(); onTerminar() }
  const PASOS = ['Tu oficio', 'Tu primera tarea', 'Cómo se trabaja aquí']

  return (
    <div className="mx-auto grid max-w-[880px] content-start gap-8 px-8 py-10 max-md:px-4">
      <ol aria-label="Pasos" className="m-0 flex list-none gap-2 p-0">
        {PASOS.map((n, i) => (
          <li key={n} aria-current={i === paso ? 'step' : undefined} className={cn('flex items-center gap-2 text-[12.5px]', i === paso ? 'text-texto' : 'text-texto-3')}>
            <span className={cn('grid size-5 place-items-center rounded-full text-[11px]', i < paso ? 'bg-acento text-sobre-acento' : i === paso ? 'border border-acento text-acento' : 'border border-linea')}>
              {i < paso ? <Check className="size-3" /> : i + 1}
            </span>
            <span className="max-sm:hidden">{n}</span>
            {i < PASOS.length - 1 && <span className="mx-1 h-px w-6 bg-linea" />}
          </li>
        ))}
      </ol>

      {paso === 0 && (
        <section aria-label="Elige tu oficio" className="grid gap-6">
          <div className="grid gap-2">
            <h1 className="m-0 font-display text-[40px] leading-[1.05] font-normal tracking-[-0.02em]">¿En qué trabajas?</h1>
            <p className="m-0 max-w-[58ch] text-[15.5px] leading-relaxed text-texto-2">Esme monta tu puesto según tu oficio: las secciones, las órdenes y lo que ya sabe. Puedes cambiarlo cuando quieras desde arriba a la izquierda.</p>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3">
            {plantillas.map((p) => (
              <button key={p.id} type="button" aria-pressed={p.id === plantilla.id} onClick={() => { guardarPlantilla(p.id); setTexto(p.success.task) }}
                className={cn('grid content-start gap-3 rounded-4 border p-5 text-left transition-colors', p.id === plantilla.id ? 'border-acento bg-s1 ring-2 ring-acento/25' : 'border-linea hover:border-linea-fuerte')}>
                <span className="font-display text-[21px] text-texto">{p.name}</span>
                <span className="text-[13.5px] leading-snug text-texto-2">{p.description}</span>
                <span className="flex flex-wrap gap-1">
                  {p.oficio.secciones.map((s) => <span key={s.id} className="rounded-full border border-linea px-2 py-0.5 text-[11.5px] text-texto-3">{s.nombre}</span>)}
                </span>
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setPaso(1)} className="inline-flex items-center gap-2 justify-self-start rounded-full bg-acento px-5 py-2 text-[14px] font-medium text-sobre-acento">
            Seguir con «{plantilla.name}»<ArrowRight className="size-4" />
          </button>
        </section>
      )}

      {paso === 1 && (
        <section aria-label="Tu primera tarea" className="grid gap-5">
          <div className="grid gap-2">
            <h1 className="m-0 font-display text-[40px] leading-[1.05] font-normal tracking-[-0.02em]">Tu primera tarea</h1>
            <p className="m-0 max-w-[58ch] text-[15.5px] leading-relaxed text-texto-2">Una tarea pequeña y útil para ver cómo trabaja tu equipo. La hace un agente en una copia aparte: nada cambia en tus ficheros hasta que tú lo apliques.</p>
          </div>
          <textarea id="primera-tarea" value={texto} onChange={(e) => setTexto(e.target.value)} rows={4} aria-label="La primera tarea"
            className="rounded-4 border border-linea bg-s1 p-4 text-[15px] leading-relaxed text-texto outline-none focus:border-acento" />
          {motores === 0 ? (
            <div className="grid gap-3 rounded-4 border border-dashed border-linea p-5">
              <p className="m-0 text-[14.5px] text-texto">Aún no tienes ningún agente instalado.</p>
              <p className="m-0 text-[13.5px] text-texto-2">Instala uno gratis en la Tienda (Agentes) y vuelve aquí. Esme también puede trabajar ella misma si pones una clave de un proveedor en Ajustes.</p>
              <div className="flex gap-2">
                <button type="button" onClick={onTienda} className="rounded-full bg-acento px-4 py-1.5 text-[13px] font-medium text-sobre-acento">Ir a la Tienda</button>
              </div>
            </div>
          ) : encargada ? (
            <p className="m-0 flex items-center gap-2 text-[14.5px] text-texto"><Check className="size-4 text-exito" />Encargada. La verás en Hoy, en «En marcha».</p>
          ) : null}
          <div className="flex gap-2">
            {motores > 0 && !encargada && (
              <button type="button" disabled={texto.trim().length < 10} onClick={() => { onEncargar(texto.trim()); setEncargada(true) }}
                className="rounded-full bg-acento px-5 py-2 text-[14px] font-medium text-sobre-acento disabled:opacity-40">Encargar</button>
            )}
            <button type="button" onClick={() => setPaso(2)} className={cn('inline-flex items-center gap-2 rounded-full px-5 py-2 text-[14px]', encargada ? 'bg-acento font-medium text-sobre-acento' : 'text-texto-2 hover:text-texto')}>
              {encargada ? 'Seguir' : 'Saltar'}<ArrowRight className="size-4" />
            </button>
          </div>
        </section>
      )}

      {paso === 2 && (
        <section aria-label="Cómo se trabaja aquí" className="grid gap-6">
          <h1 className="m-0 font-display text-[40px] leading-[1.05] font-normal tracking-[-0.02em]">Cómo se trabaja aquí</h1>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-3">
            {[
              ['Hoy manda', 'Arriba está lo que te necesita: un permiso, algo que revisar o algo que no salió. Debajo, lo que está en marcha y lo que terminó.'],
              ['La barra de arriba', 'Escribe lo que quieres y tu equipo se pone a ello. Con / salen las órdenes de tu oficio, con sus campos.'],
              ['Cada asunto es un documento', 'Ábrelo para leer lo que hizo el agente, decidir, responder o corregirle mientras trabaja.'],
            ].map(([t, d]) => (
              <div key={t} className="grid content-start gap-2 rounded-4 border border-linea bg-s1 p-5">
                <span className="font-display text-[19px] text-texto">{t}</span>
                <span className="text-[13.5px] leading-relaxed text-texto-2">{d}</span>
              </div>
            ))}
          </div>
          <button type="button" onClick={terminar} className="inline-flex items-center gap-2 justify-self-start rounded-full bg-acento px-5 py-2 text-[14px] font-medium text-sobre-acento">
            Empezar<ArrowRight className="size-4" />
          </button>
        </section>
      )}
    </div>
  )
}
