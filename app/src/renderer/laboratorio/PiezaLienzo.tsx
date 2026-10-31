// La pieza del Lienzo (?pieza=lienzo, &vacio para empezar en blanco): la misma VistaLienzo de la app, con un caso de
// ejemplo y un Taller simulado (lanzar un flujo crea una tarea que trabaja unos segundos y termina).
import { useEffect, useState } from 'react'
import type { TareaTaller } from '../lib/bridge'
import { PIEL_BASE } from '../tinta/piel'
import { vestirApp } from '../tinta/vestir'
import { LIENZO_EJEMPLO } from '../v1/lienzo/ejemplo'
import { LIENZO_VACIO } from '../v1/lienzo/modelo'
import { VistaLienzo } from '../v1/lienzo/VistaLienzo'


export function PiezaLienzo({ tema }: { tema: 'noche' | 'dia' }) {
  useEffect(() => { vestirApp(PIEL_BASE, tema) }, [tema])
  const [tareas, setTareas] = useState<TareaTaller[]>([])
  const vacio = new URLSearchParams(location.search).get('vacio') !== null
  const lanzar = async (encargo: string) => {
    const id = `t${Date.now().toString(36)}`
    const base = { id, titulo: encargo.split('\n')[0].slice(0, 60), texto: encargo, motor: 'esme', motorNombre: 'Esme', estado: 'trabajando' } as TareaTaller
    setTareas((ts) => [...ts, base])
    setTimeout(() => setTareas((ts) => ts.map((t) => (t.id === id ? { ...t, estado: 'lista' } : t))), 6000)
    return id
  }
  return (
    <div className="absolute inset-0">
      <VistaLienzo inicial={vacio ? LIENZO_VACIO : LIENZO_EJEMPLO} onGuardar={() => {}} tareas={tareas} onLanzar={lanzar} onAbrirTarea={() => {}} />
    </div>
  )
}
