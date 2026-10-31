// La pieza del Lienzo (?pieza=lienzo, &vacio para empezar en blanco): la misma VistaLienzo de la app, con un caso de
// ejemplo y un Taller simulado (lanzar un flujo crea una tarea que trabaja unos segundos y termina).
import { useEffect, useState } from 'react'
import type { TareaTaller } from '../lib/bridge'
import { PIEL_BASE } from '../tinta/piel'
import { vestirApp } from '../tinta/vestir'
import { LIENZO_VACIO, type Lienzo } from '../v1/lienzo/modelo'
import { VistaLienzo } from '../v1/lienzo/VistaLienzo'

export const LIENZO_EJEMPLO: Lienzo = { ...LIENZO_VACIO, piezas: [
  { id: 'g', tipo: 'grupo', x: -60, y: -80, ancho: 900, alto: 470, titulo: 'Caso Ortega', color: '5' },
  { id: 'demanda', tipo: 'nota', x: 0, y: 0, ancho: 260, alto: 132, texto: 'La contraparte reclama 12.400 € por daños.\nLos hechos tercero y quinto no cuadran con las facturas.' },
  { id: 'facturas', tipo: 'documento', x: 0, y: 220, ancho: 260, alto: 96, ruta: 'expedientes/214-26/facturas-2025.pdf' },
  { id: 'clausula', tipo: 'nota', x: 480, y: 0, ancho: 260, alto: 132, texto: 'Ortega firmó con cláusula suelo en 2019.\nRevisar si la demanda la menciona.', color: '3' },
  { id: 'boe', tipo: 'enlace', x: 480, y: 220, ancho: 260, alto: 96, url: 'https://www.boe.es/buscar/act.php?id=BOE-A-2000-323' },
  { id: 'juris', tipo: 'nota', x: 1080, y: 0, ancho: 260, alto: 132, texto: 'Sentencias de la Audiencia de Valencia sobre cláusula suelo (2024–2026).' },
  { id: 'escrito', tipo: 'tarea', x: 1080, y: 220, ancho: 280, alto: 104, texto: 'Contestación a la demanda' },
  { id: 'prueba', tipo: 'nota', x: 0, y: 470, ancho: 300, alto: 110, texto: 'Las facturas prueban que los hechos tercero y quinto son falsos.' },
], conexiones: [
  { id: 'c1', desde: 'facturas', hasta: 'demanda', tipo: 'enlace', etiqueta: 'contradice' },
  { id: 'c2', desde: 'boe', hasta: 'clausula', tipo: 'enlace', etiqueta: 'base legal' },
  { id: 'f1', desde: 'clausula', hasta: 'juris', tipo: 'flujo', orden: 'Busca jurisprudencia que la respalde' },
  { id: 'f2', desde: 'juris', hasta: 'escrito', tipo: 'flujo', orden: 'Redacta la contestación con estas sentencias' },
] }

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
