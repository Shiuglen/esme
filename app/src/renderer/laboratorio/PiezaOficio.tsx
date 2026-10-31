// La pieza de la interfaz v1 en marcha (?pieza=oficio&plantilla=esme.casa.despacho): el mismo OficioApp de la app, con
// tareas de ejemplo con la forma real del Taller (el modo web no tiene Taller). Sirve para ver Hoy lleno y probar la muesca.
import { useEffect } from 'react'
import type { MotorTaller, TareaTaller } from '../lib/bridge'
import { PIEL_BASE } from '../tinta/piel'
import { vestirApp } from '../tinta/vestir'
import { OficioApp } from '../v1/OficioApp'
import { PLANTILLAS_CASA } from '../v1/plantillas-casa'

const AHORA = Date.now(), MIN = 60_000
const t = (x: Partial<TareaTaller> & { id: string; titulo: string }): TareaTaller => ({
  texto: x.titulo, motor: 'qwen-code', motorNombre: 'Qwen Code', carpeta: null, estado: 'lista', copia: null, inicio: AHORA - 20 * MIN, turnos: 1,
  herramientas: 3, cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null, actividad: [], opciones: [], modelo: null, actividadMs: 0, ...x,
}) as TareaTaller

const TAREAS: TareaTaller[] = [
  t({ id: 'a', titulo: 'Contestación al expediente 214/26', estado: 'esperando', motor: 'esme', motorNombre: 'Esme', inicio: AHORA - 4 * MIN,
    permiso: { titulo: 'Guardar el borrador en escritos/214-26-contestacion.docx', opciones: [{ id: 'si', nombre: 'Permitir', tipo: 'allow_once' }, { id: 'siempre', nombre: 'Siempre', tipo: 'allow_always' }, { id: 'no', nombre: 'No', tipo: 'reject_once' }] } }),
  t({ id: 'b', titulo: 'Burofax a la aseguradora de Martín', estado: 'lista', fin: AHORA - 9 * MIN, cambios: { ficheros: 1, mas: 48, menos: 0, lista: [] } }),
  t({ id: 'c', titulo: 'Jurisprudencia sobre cláusulas suelo (2024–2026)', estado: 'trabajando', motor: 'gemini', motorNombre: 'Gemini CLI', inicio: AHORA - 14 * MIN }),
  t({ id: 'd', titulo: 'Recurso de Ortega: revisión final', estado: 'lista', fin: AHORA - 3 * 60 * MIN, cambios: { ficheros: 2, mas: 214, menos: 30, lista: [] }, aplicada: { cuando: AHORA - 2 * 60 * MIN, modo: 'carpeta', ficheros: 2 } }),
  t({ id: 'e', titulo: 'Escritos del expediente Ruiz', estado: 'parada', motor: 'opencode', motorNombre: 'OpenCode', inicio: AHORA - 26 * 60 * MIN }),
]
const MOTORES = [{ id: 'esme', nombre: 'Esme', instalado: true }, { id: 'qwen-code', nombre: 'Qwen Code', instalado: true }, { id: 'gemini', nombre: 'Gemini CLI', instalado: true },
  { id: 'opencode', nombre: 'OpenCode', instalado: true }, { id: 'claude', nombre: 'Claude Code', instalado: true }] as MotorTaller[]

export function PiezaOficio({ tema }: { tema: 'noche' | 'dia' }) {
  const q = new URLSearchParams(location.search)
  const plantilla = PLANTILLAS_CASA.find((p) => p.id === q.get('plantilla')) ?? PLANTILLAS_CASA[0]
  useEffect(() => { vestirApp(PIEL_BASE, tema) }, [tema])
  return (
    <div className="absolute inset-0">
      <OficioApp plantilla={plantilla} plantillas={PLANTILLAS_CASA} tareas={TAREAS} motores={MOTORES} vivo
        onEncargar={() => {}} onResponder={() => {}} onAbrir={() => {}} abierta={null}
        vista={({ vista }) => <p className="p-8 text-texto-2">Aquí va la vista «{vista}» de la app.</p>} />
    </div>
  )
}
