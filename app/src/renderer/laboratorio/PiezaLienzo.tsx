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
  const q = new URLSearchParams(location.search), vacio = q.get('vacio') !== null
  // &dudosos: dos enlaces que una plantilla no puede llevar (uno se arregla pasándolo a https, el otro es de tu red)
  const ejemplo = q.get('dudosos') === null ? LIENZO_EJEMPLO : { ...LIENZO_EJEMPLO, piezas: [...LIENZO_EJEMPLO.piezas,
    { id: 'http', tipo: 'enlace' as const, x: 480, y: 470, ancho: 260, alto: 96, url: 'http://www.poderjudicial.es/search' },
    { id: 'nas', tipo: 'enlace' as const, x: 780, y: 470, ancho: 260, alto: 96, url: 'http://192.168.1.20/expedientes' }] }
  const lanzar = async (encargo: string) => {
    const id = `t${Date.now().toString(36)}`
    const base = { id, titulo: encargo.split('\n')[0].slice(0, 60), texto: encargo, motor: 'esme', motorNombre: 'Esme', estado: 'trabajando' } as TareaTaller
    setTareas((ts) => [...ts, base])
    setTimeout(() => setTareas((ts) => ts.map((t) => (t.id === id ? { ...t, estado: 'lista' } : t))), 6000)
    return id
  }
  return (
    <div className="absolute inset-0">
      <VistaLienzo resultadoDe={async () => 'Encontré dos sentencias de la Audiencia de Valencia que respaldan la nulidad de la cláusula suelo: SAP 120/2025 y SAP 88/2026.'} inicial={vacio ? LIENZO_VACIO : ejemplo} onGuardar={() => {}} tareas={tareas} onLanzar={lanzar} onAbrirTarea={() => {}} />
    </div>
  )
}
