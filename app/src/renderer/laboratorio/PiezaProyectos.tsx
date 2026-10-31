// La pieza de Proyectos (?pieza=proyectos, &abrir=orquesta para el proyecto lleno, &nuevo para crear uno, &hoy para lo
// que va a «Hoy» de Oficio): la misma página de la app, con proyectos de mentira que siguen las mismas reglas
// (laboratorio/proyectos-de-mentira.ts).
import { useEffect, useMemo } from 'react'
import { AvisosProyectos } from '../proyectos/AvisosProyectos'
import { Proyectos } from '../proyectos/Proyectos'
import { useAvisosProyectos } from '../proyectos/usar-proyecto'
import { PIEL_BASE } from '../tinta/piel'
import { vestirApp } from '../tinta/vestir'
import { apiDeMentira, SEMILLA } from './proyectos-de-mentira'

export function PiezaProyectos({ tema }: { tema: 'noche' | 'dia' }) {
  const q = new URLSearchParams(location.search)
  const api = useMemo(() => apiDeMentira(q.get('vacio') !== null ? [] : SEMILLA), [])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { vestirApp(PIEL_BASE, tema) }, [tema])
  const avisos = useAvisosProyectos(api)
  if (q.get('hoy') !== null) return (
    <div className="absolute inset-0 overflow-y-auto bg-fondo"><div className="mx-auto grid max-w-[860px] content-start gap-8 px-8 py-8 max-md:px-4">
      <h1 className="m-0 font-display text-[40px] leading-none font-normal tracking-[-0.02em]">Hoy</h1>
      <AvisosProyectos avisos={avisos} api={api} onAbrir={(id) => alert(`En la app se abre el proyecto ${id}.`)} onTaller={(t) => alert(`En la app se abre la tarea ${t}.`)} />
    </div></div>)
  const inicial = q.get('abrir') ? { que: 'abierto' as const, id: q.get('abrir')! } : q.get('nuevo') !== null ? { que: 'nuevo' as const } : undefined
  return (
    <div className="absolute inset-0 overflow-y-auto bg-fondo">
      <Proyectos api={api} inicial={inicial} onTaller={(t) => alert(`En la app se abre la tarea ${t} en el Taller.`)} elegirCarpeta={async () => '/home/tú/mi-proyecto'}
        motores={[{ id: 'claude', nombre: 'Claude Code' }, { id: 'qwen-code', nombre: 'Qwen Code' }, { id: 'esme', nombre: 'Esme' }, { id: 'gemini', nombre: 'Gemini CLI' }]} />
    </div>
  )
}
