// El Taller de la plantilla (?pieza=taller-plantilla): la capa se guarda en el estado y se compone en vivo; «crear
// hablando» usa un modelo SIMULADO (nunca una clave real) que devuelve una propuesta de arquitecta.
import { useEffect, useState } from 'react'
import { PIEL_BASE } from '../tinta/piel'
import { conCapa, pielDelOficio } from '../v1/caracter-oficio'
import { PLANTILLAS_CASA } from '../v1/plantillas-casa'
import { PLANTILLAS_APARCADAS } from '../v1/plantillas-aparcadas'
import { componer, type CapaPlantilla } from '../v1/taller-plantilla'
import { TallerPlantilla } from '../v1/TallerPlantilla'
import { vestirApp } from '../tinta/vestir'

const PROPUESTA_SIMULADA = JSON.stringify({
  name: 'Estudio de arquitectura', description: 'Para arquitectas que llevan obras, planos y licencias con sus plazos.',
  caracter: { letra: 'editorial', densidad: 'comoda', vocabulario: { hoy: 'En la obra', tarea: 'obra', tareas: 'obras' },
    equipo: [{ id: 'delineante', nombre: 'Delineante', rol: 'prepara los planos', caracter: 'preciso, cota cada medida' },
      { id: 'tramites', nombre: 'Trámites', rol: 'lleva las licencias', caracter: 'constante, no deja caducar nada' }] },
  oficio: { secciones: [{ id: 'hoy', nombre: 'En la obra' }, { id: 'obras', nombre: 'Obras', vista: 'esme.tareas', filtro: 'etiqueta:obra' },
    { id: 'licencias', nombre: 'Licencias', vista: 'esme.tareas', filtro: 'etiqueta:licencia' }], ordenes: ['memoria-obra', 'licencia'] },
  tareas: [{ id: 'memoria-obra', title: 'Memoria de una obra', prompt: 'Redacta la memoria descriptiva de la obra {{obra}}.', inputs: [{ key: 'obra', description: 'qué obra', type: 'text' }] },
    { id: 'licencia', title: 'Revisar una licencia', prompt: 'Revisa el estado de la licencia de {{obra}} y sus plazos.', inputs: [{ key: 'obra', description: 'qué obra', type: 'text' }] }],
  comandos: [{ id: 'memoria-obra', title: 'Memoria de una obra', task: 'memoria-obra' }, { id: 'licencia', title: 'Revisar una licencia', task: 'licencia' }],
  etiquetas: { 'memoria-obra': ['obra'], licencia: ['licencia'] },
  success: { task: 'Prepara una tabla con las fases habituales de una obra (proyecto, licencia, ejecución, fin de obra) y la documentación que pide cada una.' },
})

export function PiezaTallerPlantilla({ tema }: { tema: 'noche' | 'dia' }) {
  const base = [...PLANTILLAS_CASA, ...PLANTILLAS_APARCADAS].find((p) => p.id === (new URLSearchParams(location.search).get('plantilla') ?? 'esme.casa.despacho')) ?? PLANTILLAS_CASA[0]
  const [capa, setCapa] = useState<CapaPlantilla>({})
  useEffect(() => { vestirApp(pielDelOficio(PIEL_BASE, componer(base, capa).caracter), tema) }, [tema, base, capa])
  void conCapa
  return (
    <div className="absolute inset-0 bg-fondo text-texto">
      <TallerPlantilla base={base} capa={capa} onCapa={setCapa} yo="ana"
        onHacerlaMia={(p) => console.log('hecha mía', p.id)}
        onProponer={async () => { await new Promise((r) => setTimeout(r, 400)); return '```json\n' + PROPUESTA_SIMULADA + '\n```' }} />
    </div>
  )
}
