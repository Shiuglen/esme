// El consejo de modelos, visible (nota del coordinador, 1-nov): lo que dijo cada motor, lado a lado y con su nombre; en qué
// coinciden y en qué discrepan; y la síntesis de Esme. Si solo habló uno, lo dice con claridad. Presentación pura sobre el
// cerebro de consejo-modelos.ts (respondieron, resumenConsejo, la síntesis ya leída) y un botón para dejarlo en el Lienzo.
import { Markdown } from '../chat/Markdown'
import { Personaje } from './Personaje'
import { type Postura, resumenConsejo, type Sintesis } from './consejo-modelos'
import { nombreIA } from '../lib/nombre-ia'

const PUNTO: Record<Postura['estado'], string> = { respondio: 'var(--exito)', fallo: 'var(--atencion)', tarde: 'var(--acento)' }
const DICE: Record<Postura['estado'], string> = { respondio: 'respondió', fallo: 'no pudo', tarde: 'tardó' }

export function ConsejoModelos(p: { pregunta: string; posturas: Postura[]; sintesis?: Sintesis | null; cargando?: boolean; error?: string; errorSintesis?: string; onLienzo?: () => void; onCerrar?: () => void }) {
  const resumen = resumenConsejo(p.posturas)
  const { listas, soloUna } = resumen
  // si el consejo no pudo ni lanzarse, se dice por qué (el error del Taller); mientras pregunta, no se avisa de que no hay nadie
  const aviso = p.error ?? (p.cargando && !p.posturas.length ? null : resumen.aviso)
  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto p-6" aria-label="Comparar IAs">
      <header className="flex items-start gap-3">
        <div className="mt-1 size-6 shrink-0"><Personaje gesto={p.cargando ? 'respira' : 'quieta'} /></div>
        <div className="min-w-0 flex-1">
          <p className="m-0 text-[12px] uppercase tracking-wide text-texto-3">Comparar sobre</p>
          <h2 className="m-0 text-[18px] leading-snug text-texto">{p.pregunta}</h2>
        </div>
        {p.onCerrar && <button type="button" onClick={p.onCerrar} className="rounded-3 border border-linea px-2 py-1 text-[13px] text-texto-2 hover:text-texto">Cerrar</button>}
      </header>

      {aviso && <p className="m-0 rounded-3 border border-linea bg-superficie px-3 py-2 text-[13.5px] text-texto-2" role="note">{aviso}</p>}

      {p.cargando && !p.posturas.length
        ? <p className="m-0 text-[14px] text-texto-2">Preguntando a tus IAs…</p>
        : (
          <section aria-label="Las posturas" className={`grid gap-3 ${p.posturas.length > 1 ? 'sm:grid-cols-2 xl:grid-cols-3' : ''}`}>
            {p.posturas.map((v) => (
              <article key={v.motor} aria-label={nombreIA(v)} className="flex flex-col gap-2 rounded-4 border border-linea bg-superficie p-3">
                <div className="flex items-center gap-2">
                  <span className="size-2 shrink-0 rounded-full" style={{ background: PUNTO[v.estado] }} aria-hidden />
                  <span className="truncate text-[14px] font-medium text-texto">{nombreIA(v)}</span>
                  <span className="ml-auto text-[11.5px] uppercase tracking-wide text-texto-3">{DICE[v.estado]}</span>
                </div>
                {v.estado === 'respondio'
                  ? <div className="text-[13.5px] leading-relaxed text-texto"><Markdown texto={v.texto} /></div>
                  : <p className="m-0 whitespace-pre-wrap text-[13.5px] leading-relaxed italic text-texto-3">{v.texto}</p>}
              </article>
            ))}
          </section>
        )}

      {!soloUna && (p.cargando || p.sintesis) && (
        <section aria-label="El parte de Esme" className="rounded-4 border border-linea bg-superficie p-4">
          {!p.sintesis
            ? <p className="m-0 text-[14px] text-texto-2">Esme está leyendo las {listas.length} posturas…</p>
            : (
              <div className="flex flex-col gap-3">
                {p.sintesis.coincidencias.length > 0 && <Lista titulo="Coinciden" items={p.sintesis.coincidencias} />}
                {p.sintesis.discrepancias.length > 0 && <Lista titulo="Discrepan" items={p.sintesis.discrepancias} />}
                <div>
                  <p className="m-0 text-[12px] uppercase tracking-wide text-texto-3">Síntesis de Esme</p>
                  <div className="mt-1 text-[15px] leading-relaxed text-texto"><Markdown texto={p.sintesis.sintesis} /></div>
                </div>
              </div>
            )}
        </section>
      )}

      {!soloUna && !p.cargando && !p.sintesis && p.errorSintesis && (
        <p className="m-0 rounded-3 border border-linea bg-superficie px-3 py-2 text-[13.5px] text-texto-2" role="note">Sin síntesis de Esme: {p.errorSintesis}</p>
      )}

      {p.onLienzo && listas.length > 0 && (
        <div className="flex">
          <button type="button" onClick={p.onLienzo} className="rounded-3 border border-linea px-3 py-2 text-[13.5px] text-texto hover:border-acento">Dejar la comparación en la pizarra</button>
        </div>
      )}
    </div>
  )
}

function Lista(p: { titulo: string; items: string[] }) {
  return (
    <div>
      <p className="m-0 text-[12px] uppercase tracking-wide text-texto-3">{p.titulo}</p>
      <ul className="m-0 mt-1 list-disc pl-5 text-[13.5px] leading-relaxed text-texto-2">
        {p.items.map((x, i) => <li key={i}>{x}</li>)}
      </ul>
    </div>
  )
}
