// Dirección «Bandeja»: no hay chat ni panel. Hay asuntos, ordenados por lo que piden de ti (te necesita, en marcha,
// terminado, quieto), y cada asunto es un documento que crece: los agentes escriben en él y anotan en el margen, y lo
// que espera tu decisión es una tarjeta dentro del texto. Se lee como correspondencia, no como una conversación.
import { useState } from 'react'
import { NOMBRE_ESTADO, type Asunto, type PlantillaDemo } from './datos'

const ORDEN: Asunto['estado'][] = ['te-necesita', 'en-marcha', 'terminado', 'quieto']
const C = { fondo: '#fbfbf9', papel: '#ffffff', texto: '#16181d', texto2: '#5f6470', linea: '#e7e7e2', tinta: '#2a4bd7', atencion: '#b4690e', exito: '#22804d' }
const PUNTO: Record<Asunto['estado'], string> = { 'te-necesita': C.atencion, 'en-marcha': C.tinta, terminado: C.exito, quieto: '#b5b8bf' }

export function Bandeja({ p }: { p: PlantillaDemo }) {
  const [elegido, setElegido] = useState(p.asuntos[0].id)
  const a = p.asuntos.find((x) => x.id === elegido)!
  return (
    <div className="grid h-full min-h-[760px] grid-cols-[360px_1fr]" style={{ background: C.fondo, color: C.texto, fontFamily: '"Geist Variable", "Helvetica Neue", Arial, sans-serif' }}>
      <aside className="flex min-h-0 flex-col" style={{ borderRight: `1px solid ${C.linea}` }}>
        <div className="flex items-center gap-3 px-6 pt-6 pb-4">
          <span className="text-[15px] font-semibold tracking-[-0.01em]">Esme</span>
          <span className="text-[13px]" style={{ color: C.texto2 }}>{p.nombre}</span>
          <span className="ml-auto rounded-md px-2 py-1 font-mono text-[11px]" style={{ border: `1px solid ${C.linea}`, color: C.texto2 }}>⌘K</span>
        </div>
        <div className="grid gap-5 overflow-auto px-3 pb-6">
          {ORDEN.map((e) => {
            const lista = p.asuntos.filter((x) => x.estado === e)
            if (!lista.length) return null
            return (
              <section key={e} className="grid gap-0.5" aria-label={NOMBRE_ESTADO[e]}>
                <h2 className="m-0 flex items-center gap-2 px-3 pb-1 text-[12px] font-medium" style={{ color: C.texto2 }}>
                  <span className="size-1.5 rounded-full" style={{ background: PUNTO[e] }} />{NOMBRE_ESTADO[e]}<span className="tabular-nums">{lista.length}</span>
                </h2>
                {lista.map((x) => (
                  <button key={x.id} type="button" onClick={() => setElegido(x.id)} aria-current={x.id === elegido}
                    className="grid gap-0.5 rounded-lg px-3 py-2.5 text-left" style={{ background: x.id === elegido ? '#eef0fb' : 'transparent' }}>
                    <span className="truncate text-[14px] font-medium">{x.titulo}</span>
                    <span className="truncate text-[12.5px]" style={{ color: C.texto2 }}>{x.quien} · {x.cuando}</span>
                  </button>
                ))}
              </section>
            )
          })}
        </div>
      </aside>

      <main className="grid min-h-0 grid-cols-[minmax(0,680px)_220px] justify-center gap-10 overflow-auto px-10 py-12">
        <article className="grid content-start gap-6">
          <p className="m-0 flex items-center gap-2 text-[12.5px]" style={{ color: C.texto2 }}>
            <span className="size-1.5 rounded-full" style={{ background: PUNTO[a.estado] }} />{NOMBRE_ESTADO[a.estado]} · {a.quien} · {a.cuando}
          </p>
          <h1 className="m-0 text-[38px] font-normal leading-[1.1] tracking-[-0.015em]" style={{ fontFamily: '"Newsreader Variable", Georgia, serif' }}>{a.titulo}</h1>
          <p className="m-0 text-[17px] leading-[1.65]">{a.resumen}</p>
          {a.pide && (
            <div className="grid gap-3 rounded-xl p-5" style={{ background: C.papel, border: `1px solid ${C.linea}`, boxShadow: '0 1px 2px rgb(0 0 0 / .04)' }}>
              <span className="text-[12px] font-medium uppercase tracking-[0.1em]" style={{ color: C.atencion }}>Espera tu decisión</span>
              <code className="font-mono text-[13px]">{a.pide}</code>
              <div className="flex gap-2">
                <button type="button" className="rounded-lg px-4 py-2 text-[13.5px] font-medium text-white" style={{ background: C.tinta }}>Sí, adelante</button>
                <button type="button" className="rounded-lg px-4 py-2 text-[13.5px]" style={{ border: `1px solid ${C.linea}` }}>No</button>
                <button type="button" className="rounded-lg px-4 py-2 text-[13.5px]" style={{ color: C.texto2 }}>Responder con otra cosa</button>
              </div>
            </div>
          )}
          {a.ficheros?.map((f) => (
            <p key={f.ruta} className="m-0 font-mono text-[13px]" style={{ color: C.texto2 }}>
              {f.ruta} <span style={{ color: C.exito }}>+{f.mas}</span> <span style={{ color: '#c2410c' }}>−{f.menos}</span>
            </p>
          ))}
          <div className="mt-6 flex items-center gap-3 rounded-xl px-4 py-3" style={{ background: C.papel, border: `1px solid ${C.linea}` }}>
            <span className="text-[14.5px]" style={{ color: C.texto2 }}>Responde, o encárgale algo más a {a.quien}…</span>
            <span className="ml-auto font-mono text-[11.5px]" style={{ color: C.texto2 }}>↵</span>
          </div>
        </article>
        {/* el margen: quién hizo qué, como anotaciones a lápiz */}
        <aside className="grid content-start gap-5 pt-24" aria-label="Notas al margen">
          {p.agentes.map((g) => (
            <div key={g.id} className="grid gap-1 border-l-2 pl-3" style={{ borderColor: g.estado === 'trabajando' ? C.tinta : g.estado === 'esperando' ? C.atencion : C.linea }}>
              <span className="text-[12.5px] font-medium">{g.nombre}</span>
              <span className="text-[12.5px] leading-snug" style={{ color: C.texto2 }}>{g.enQue}</span>
            </div>
          ))}
          <div className="grid gap-1 border-l-2 pl-3" style={{ borderColor: C.linea }}>
            <span className="text-[12.5px] font-medium">Recordado</span>
            <span className="text-[12.5px] leading-snug" style={{ color: C.texto2 }}>{p.memoria[0]}</span>
          </div>
        </aside>
      </main>
    </div>
  )
}
