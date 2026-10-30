// La pieza de «Lámina» en el Taller (?pieza=aparatos): la sala de agentes con cada motor como su aparato, en todos sus
// estados, vestida con la piel de casa (Ventanal) y su paisaje detrás. Para ver de verdad la tapa abierta y los pilotos.
import { useEffect, useState } from 'react'
import { Aparato } from '../taller/Aparato'
import { Paisaje } from '../shell/Paisaje'
import { PIEL_BASE } from '../tinta/piel'
import { vestirApp } from '../tinta/vestir'

const SALA = [
  { nombre: 'Esme', estado: 'trabajando', texto: 'Trabajando' }, { nombre: 'Qwen Code', estado: 'esperando', texto: 'Te espera' },
  { nombre: 'Gemini CLI', estado: 'error', texto: 'No pudo' }, { nombre: 'OpenCode', estado: 'lista', texto: 'Terminó' },
  { nombre: 'Cline', estado: 'parada', texto: 'Libre' },
]

export function PiezaAparatos({ tema }: { tema: 'noche' | 'dia' }) {
  const [abrir, setAbrir] = useState(true)
  useEffect(() => { vestirApp(PIEL_BASE, tema) }, [tema])
  return (
    <div className="relative grid h-full place-items-center">
      <Paisaje tema={tema} />
      <div className="ventanal relative grid w-[min(860px,92vw)] gap-6 p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h1 className="m-0 font-display text-[34px] leading-none font-light text-texto">Taller</h1>
          <button type="button" onClick={() => setAbrir((v) => !v)} className="rounded-full border border-linea px-3 py-1 text-[13px] text-texto-2">
            {abrir ? 'Que Esme pare' : 'Que Esme trabaje'}
          </button>
        </div>
        <ol className="m-0 flex list-none flex-wrap items-end gap-2 p-0" aria-label="Tu equipo de agentes">
          {SALA.map((m, i) => {
            const estado = i === 0 && !abrir ? 'lista' : m.estado
            return (
              <li key={m.nombre} className="grid w-[96px] justify-items-center gap-1 rounded-4 px-1.5 pt-2 pb-1.5">
                <Aparato estado={estado} ancho={64} etiqueta={`${m.nombre}: ${m.texto}`} />
                <span className="w-full truncate text-center text-[11.5px] font-medium text-texto">{m.nombre}</span>
                <span className="w-full truncate text-center text-[10.5px] text-texto-3">{i === 0 && !abrir ? 'Terminó' : m.texto}</span>
              </li>
            )
          })}
        </ol>
        <div className="flex items-end gap-6 border-t border-linea pt-5">
          <Aparato estado="trabajando" ancho={180} etiqueta="Esme trabajando, en grande" />
          <p className="m-0 max-w-[40ch] text-[14px] leading-relaxed text-texto-2">Mientras trabaja, la tapa se levanta y se le ven las placas; el piloto dice el estado (luz: trabaja, ámbar: te espera, rojo: no pudo, verde: terminó). En reposo no hay ni un fotograma.</p>
        </div>
      </div>
    </div>
  )
}
