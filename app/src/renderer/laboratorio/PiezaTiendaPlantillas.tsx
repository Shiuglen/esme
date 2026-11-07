// La Tienda › Plantillas en el laboratorio (?pieza=tienda-plantillas): la pestaña de verdad, con un almacén EN MEMORIA
// (lo que en la app pone bridge.plantilla, aquí es un Map), para probar con clics reales la ficha, «Probar»/«Volver»/
// «Quedármela» y «Instalar desde un fichero». La barra «Probando» vive en el shell de la app; aquí se replica para verla.
import { useEffect, useMemo, useRef, useState } from 'react'
import { PIEL_BASE } from '../tinta/piel'
import { vestirApp } from '../tinta/vestir'
import { TiendaPlantillas, type AlmacenPlantillas } from '../paginas/TiendaPlantillas'
import { PLANTILLAS_CASA } from '../v1/plantillas-casa'
import { ensayarPlantilla, guardarPlantilla, leerPlantillaCruda, plantillaEnsayo } from '../v1/interfaz'

export function PiezaTiendaPlantillas({ tema }: { tema: 'noche' | 'dia' }) {
  useEffect(() => { vestirApp(PIEL_BASE, tema) }, [tema])
  const store = useRef(new Map<string, unknown>())
  const almacen = useMemo<AlmacenPlantillas>(() => ({
    lista: async () => ({ ok: true, lista: [...store.current].map(([id, plantilla]) => ({ id, plantilla })) }),
    guardar: async (id: string, pl: unknown) => { store.current.set(id, pl); dispatchEvent(new Event('esme:interfaz')); return { ok: true } },
    quitar: async (id: string) => { store.current.delete(id); dispatchEvent(new Event('esme:interfaz')); return { ok: true } },
  }), [])
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick((n) => n + 1); addEventListener('esme:interfaz', f); return () => removeEventListener('esme:interfaz', f) }, [])

  const ensayo = plantillaEnsayo()
  const nombre = ensayo ? (PLANTILLAS_CASA.find((p) => p.id === ensayo)?.name ?? ensayo) : ''
  return (
    <div className="h-full overflow-y-auto bg-fondo text-texto">
      {ensayo && (
        <div role="status" className="flex items-center justify-center gap-3 border-b border-acento/40 bg-acento/10 px-4 py-2 text-[13.5px] text-texto">
          <span>Probando <b>«{nombre}»</b> sobre tus datos reales. Nada se ha guardado.</span>
          <button type="button" onClick={() => { guardarPlantilla(ensayo); ensayarPlantilla(null) }} className="rounded-full bg-acento px-3.5 py-1 text-[13px] font-medium text-sobre-acento">Quedármela</button>
          <button type="button" onClick={() => ensayarPlantilla(null)} className="rounded-full border border-linea px-3.5 py-1 text-[13px] text-texto">Volver</button>
        </div>
      )}
      <div className="mx-auto max-w-[1100px] px-8 py-8">
        <div className="mb-3 text-[12px] text-texto-3">Activa ahora: <b>{leerPlantillaCruda()}</b></div>
        <TiendaPlantillas almacen={almacen} />
      </div>
    </div>
  )
}
