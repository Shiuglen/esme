// Dirección «Oficio»: la plantilla construye el puesto de trabajo. No hay secciones fijas de Esme: el rail, la paleta, los
// agentes, las órdenes y lo que se sabe vienen de la plantilla instalada (una hacker y una abogada ven dos puestos distintos).
// Esme vive arriba, en la muesca: su estado y la barra de órdenes en el mismo sitio.
import { useState } from 'react'
import { Aparato } from '../../taller/Aparato'
import { NOMBRE_ESTADO, type Asunto, type PlantillaDemo } from './datos'

const ORDEN: Asunto['estado'][] = ['te-necesita', 'en-marcha', 'terminado', 'quieto']

export function Oficio({ p }: { p: PlantillaDemo }) {
  const [seccion, setSeccion] = useState('hoy')
  const s = p.piel
  const necesita = p.asuntos.filter((a) => a.estado === 'te-necesita')
  const enMarcha = p.asuntos.filter((a) => a.estado === 'en-marcha')
  // los tokens que usa el aparato (taller/Aparato.tsx) salen de la piel de la plantilla
  const vars = { '--fondo': s.fondo, '--superficie-1': s.superficie, '--superficie-2': s.superficie, '--superficie-3': s.linea, '--texto-2': s.texto2,
    '--texto-3': s.texto2, '--acento': s.acento, '--atencion': '#e0a23a', '--peligro': '#e5484d', '--exito': '#3fb27f' } as React.CSSProperties
  return (
    <div className="grid h-full min-h-[760px] grid-rows-[56px_1fr] overflow-hidden" style={{ ...vars, background: s.fondo, color: s.texto, fontFamily: s.letra }}>
      {/* la muesca: la plantilla a la izquierda, Esme y su barra en el centro, el equipo humano a la derecha */}
      <header className="relative flex items-center gap-4 px-5" style={{ borderBottom: `1px solid ${s.linea}` }}>
        <button type="button" className="flex items-center gap-2 rounded-full px-3 py-1.5 text-[13px]" style={{ border: `1px solid ${s.linea}` }}>
          <span className="size-2 rounded-full" style={{ background: s.acento }} />{p.nombre}<span style={{ color: s.texto2 }}>▾</span>
        </button>
        <div className="absolute left-1/2 top-2 flex h-10 w-[min(560px,46vw)] -translate-x-1/2 items-center gap-3 rounded-full px-4 text-[13.5px]"
          style={{ background: s.superficie, border: `1px solid ${s.linea}`, boxShadow: '0 8px 30px -12px rgb(0 0 0 / .35)' }}>
          <span className="relative grid size-5 place-items-center">
            <span className="absolute size-5 rounded-full opacity-30 motion-safe:animate-[respirar_1.6s_ease-in-out_infinite]" style={{ background: s.acento }} />
            <span className="size-2.5 rounded-full" style={{ background: s.acento }} />
          </span>
          <span style={{ color: s.texto2 }}>Pide algo, o escribe <kbd className="rounded px-1 font-mono text-[11px]" style={{ border: `1px solid ${s.linea}` }}>/</kbd> para una orden</span>
          <span className="ml-auto whitespace-nowrap text-[12px]" style={{ color: s.acento }}>{necesita.length} te necesitan · {enMarcha.length} en marcha</span>
        </div>
        <div className="ml-auto flex -space-x-2">
          {['JS', 'AN', 'BT'].map((x, i) => (
            <span key={x} className="grid size-7 place-items-center rounded-full text-[10.5px] font-semibold"
              style={{ background: i === 0 ? s.acento : s.superficie, color: i === 0 ? s.fondo : s.texto2, border: `2px solid ${s.fondo}` }}>{x}</span>
          ))}
        </div>
      </header>

      <div className="grid min-h-0 grid-cols-[220px_1fr_300px]">
        {/* el rail: las secciones son de la plantilla */}
        <nav className="flex flex-col gap-1 p-4" style={{ borderRight: `1px solid ${s.linea}` }} aria-label={`Secciones de ${p.nombre}`}>
          {p.secciones.map((x) => (
            <button key={x.id} type="button" onClick={() => setSeccion(x.id)} aria-current={seccion === x.id}
              className="flex items-center justify-between rounded-lg px-3 py-2 text-left text-[14px]"
              style={{ background: seccion === x.id ? s.superficie : 'transparent', color: seccion === x.id ? s.texto : s.texto2 }}>
              {x.nombre}{x.cuenta !== undefined && <span className="font-mono text-[11.5px] tabular-nums" style={{ color: s.texto2 }}>{x.cuenta}</span>}
            </button>
          ))}
          <div className="mt-auto grid gap-1 rounded-xl p-3 text-[12px]" style={{ border: `1px dashed ${s.linea}`, color: s.texto2 }}>
            <span style={{ color: s.texto }}>Plantilla «{p.nombre}»</span>
            {p.agentes.length} agentes · {p.ordenes.length} órdenes · {p.memoria.length} cosas sabidas
            <span className="mt-1 underline underline-offset-4">Cambiar de oficio</span>
          </div>
        </nav>

        {/* el centro: hoy, ordenado por lo que pide de ti */}
        <main className="grid min-h-0 content-start gap-7 overflow-auto px-10 py-8">
          <h1 className="m-0 text-[40px] font-normal leading-none tracking-[-0.02em]" style={{ fontFamily: s.titulos }}>Hoy</h1>
          <section className="grid gap-3" aria-label="Te necesita">
            <h2 className="m-0 text-[12px] font-medium uppercase tracking-[0.12em]" style={{ color: s.acento }}>Te necesita · {necesita.length}</h2>
            {necesita.map((a) => (
              <article key={a.id} className="grid gap-3 rounded-2xl p-5" style={{ background: s.superficie, border: `1px solid ${s.linea}` }}>
                <div className="flex items-baseline justify-between gap-4">
                  <h3 className="m-0 text-[18px] font-medium" style={{ fontFamily: s.titulos }}>{a.titulo}</h3>
                  <span className="whitespace-nowrap text-[12px]" style={{ color: s.texto2 }}>{a.quien} · {a.cuando}</span>
                </div>
                <p className="m-0 text-[14.5px] leading-relaxed" style={{ color: s.texto2 }}>{a.resumen}</p>
                {a.pide && <code className="rounded-lg px-3 py-2 text-[12.5px]" style={{ fontFamily: s.mono, background: s.fondo, border: `1px solid ${s.linea}` }}>{a.pide}</code>}
                <div className="flex gap-2">
                  <button type="button" className="rounded-full px-4 py-1.5 text-[13px] font-medium" style={{ background: s.acento, color: s.fondo }}>Sí, adelante</button>
                  <button type="button" className="rounded-full px-4 py-1.5 text-[13px]" style={{ border: `1px solid ${s.linea}` }}>No</button>
                  <button type="button" className="rounded-full px-4 py-1.5 text-[13px]" style={{ color: s.texto2 }}>Abrir</button>
                </div>
              </article>
            ))}
          </section>
          <section className="grid gap-2" aria-label="El resto">
            {ORDEN.slice(1).map((e) => {
              const lista = p.asuntos.filter((a) => a.estado === e)
              return lista.length ? (
                <div key={e} className="grid gap-1">
                  <h2 className="m-0 mt-3 text-[12px] font-medium uppercase tracking-[0.12em]" style={{ color: s.texto2 }}>{NOMBRE_ESTADO[e]}</h2>
                  {lista.map((a) => (
                    <div key={a.id} className="grid grid-cols-[1fr_auto] items-baseline gap-4 py-2" style={{ borderBottom: `1px solid ${s.linea}` }}>
                      <span className="text-[15px]">{a.titulo}<span className="ml-3 text-[13px]" style={{ color: s.texto2 }}>{a.resumen}</span></span>
                      <span className="text-[12px]" style={{ color: s.texto2 }}>{a.quien} · {a.cuando}</span>
                    </div>
                  ))}
                </div>
              ) : null
            })}
          </section>
        </main>

        {/* la derecha: el equipo de la plantilla, cada uno con su aparato, y lo que la plantilla trae sabido */}
        <aside className="grid content-start gap-6 p-6" style={{ borderLeft: `1px solid ${s.linea}` }}>
          <h2 className="m-0 text-[12px] font-medium uppercase tracking-[0.12em]" style={{ color: s.texto2 }}>Tu equipo</h2>
          {p.agentes.map((g) => (
            <div key={g.id} className="grid grid-cols-[64px_1fr] items-center gap-3">
              <Aparato estado={g.estado} ancho={60} etiqueta={`${g.nombre}: ${g.estado}`} />
              <div className="grid gap-0.5">
                <span className="text-[14px] font-medium">{g.nombre} <span className="font-normal" style={{ color: s.texto2 }}>· {g.puesto}</span></span>
                <span className="text-[12.5px]" style={{ color: g.estado === 'esperando' ? '#e0a23a' : s.texto2 }}>{g.enQue}</span>
              </div>
            </div>
          ))}
          <h2 className="m-0 mt-2 text-[12px] font-medium uppercase tracking-[0.12em]" style={{ color: s.texto2 }}>Lo que ya sabe</h2>
          <ul className="m-0 grid list-none gap-2 p-0">
            {p.memoria.map((m) => <li key={m} className="rounded-lg px-3 py-2 text-[13px]" style={{ background: s.superficie, color: s.texto2 }}>{m}</li>)}
          </ul>
        </aside>
      </div>
    </div>
  )
}
