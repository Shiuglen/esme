// La pieza de Proyectos (?pieza=proyectos, &abrir=orquesta para el proyecto lleno, &nuevo para crear uno): la misma
// página de la app, con proyectos de mentira que siguen las mismas reglas (laboratorio/proyectos-de-mentira.ts).
import { useEffect, useMemo } from 'react'
import { Proyectos } from '../proyectos/Proyectos'
import { PIEL_BASE } from '../tinta/piel'
import { vestirApp } from '../tinta/vestir'
import { apiDeMentira, SEMILLA } from './proyectos-de-mentira'

export function PiezaProyectos({ tema }: { tema: 'noche' | 'dia' }) {
  const q = new URLSearchParams(location.search)
  const api = useMemo(() => apiDeMentira(q.get('vacio') !== null ? [] : SEMILLA), [])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { vestirApp(PIEL_BASE, tema) }, [tema])
  const inicial = q.get('abrir') ? { que: 'abierto' as const, id: q.get('abrir')! } : q.get('nuevo') !== null ? { que: 'nuevo' as const } : undefined
  return (
    <div className="absolute inset-0 overflow-y-auto bg-fondo">
      <Proyectos api={api} inicial={inicial} onTaller={(t) => alert(`En la app se abre la tarea ${t} en el Taller.`)} elegirCarpeta={async () => '/home/tú/mi-proyecto'}
        motores={[{ id: 'claude', nombre: 'Claude Code' }, { id: 'qwen-code', nombre: 'Qwen Code' }, { id: 'esme', nombre: 'Esme' }, { id: 'gemini', nombre: 'Gemini CLI' }]} />
    </div>
  )
}
