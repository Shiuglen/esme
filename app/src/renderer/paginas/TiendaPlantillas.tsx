// La Tienda › Plantillas (fase 4): cada plantilla con su ficha —lo que trae (secciones, equipo, órdenes, personaje, piel,
// recuerdos) y lo que pide— y tres acciones: «Usar» (la monta en tu oficio), «Probar» (vístela en memoria sobre tus datos
// reales, sin escribir nada; la barra de «Quedármela/Volver» vive en el shell) e «Instalar desde un fichero». Fuentes: las
// plantillas de casa y tu almacén local; la parte remota espera al kit v0.2.0. La instalación va en capas (la capa del
// usuario encima, en el Taller de la plantilla). Nada se queda sin pasar por el validador (leerOficio/leerCaracter).
import { CheckCircle2, Eye, FileUp, Layers } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { bridge } from '../lib/bridge'
import { leerCaracter, PERSONAJE_POR_DEFECTO } from '../v1/caracter-oficio'
import { leerOficio } from '../v1/oficio'
import { leerPlantillaGuardada, PLANTILLAS_CASA, type PlantillaCasa } from '../v1/plantillas-casa'
import { ensayarPlantilla, guardarPlantilla, leerPlantillaCruda } from '../v1/interfaz'

const FORMA: Record<string, string> = { trazo: 'Trazo', gota: 'Gota', luz: 'Luz', particulas: 'Partículas' }
const valida = { oficio: leerOficio, caracter: leerCaracter }
/** El almacén local de plantillas: en la app es `bridge.plantilla`; el laboratorio le pasa uno en memoria. */
export type AlmacenPlantillas = Pick<typeof bridge.plantilla, 'lista' | 'guardar' | 'quitar'>

export function TiendaPlantillas({ almacen = bridge.plantilla }: { almacen?: AlmacenPlantillas } = {}) {
  const [locales, setLocales] = useState<PlantillaCasa[]>([])
  const [activa, setActiva] = useState(leerPlantillaCruda)
  const fichero = useRef<HTMLInputElement>(null)
  const recargar = () => void almacen.lista().then((r) => { if (r.ok) setLocales(r.lista.map((x) => leerPlantillaGuardada(x.plantilla, valida)).filter((p): p is PlantillaCasa => !!p)) })
  useEffect(() => { recargar(); const f = () => setActiva(leerPlantillaCruda()); addEventListener('esme:interfaz', f); return () => removeEventListener('esme:interfaz', f) }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  const todas = useMemo(() => { const ids = new Set(locales.map((p) => p.id)); return [...PLANTILLAS_CASA.filter((p) => !ids.has(p.id)), ...locales] }, [locales])
  const esLocal = (id: string) => locales.some((p) => p.id === id)

  const usar = (p: PlantillaCasa) => { guardarPlantilla(p.id); toast.success(`Montada «${p.name}» en tu oficio.`) }
  const probar = (p: PlantillaCasa) => { ensayarPlantilla(p.id); toast(`Probando «${p.name}». Mira la barra de arriba.`) }
  const instalar = async (f: File) => {
    let datos: unknown
    try { datos = JSON.parse(await f.text()) } catch { toast.error('Ese fichero no es un JSON.'); return }
    const p = leerPlantillaGuardada(datos, valida)
    if (!p) { toast.error('El fichero no es una plantilla válida (su oficio o su carácter no pasan).'); return }
    const r = await almacen.guardar(p.id, p)
    if (!r.ok) { toast.error(r.error); return }
    recargar(); toast.success(`Instalada «${p.name}». Pruébala o úsala.`)
  }

  return (
    <div id="panel-plantillas" role="tabpanel" aria-labelledby="tab-plantillas" className="grid gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <p className="m-0 max-w-[62ch] text-[14px] leading-6 text-texto-2">Una plantilla transforma tu oficio entero: sus secciones, su equipo, sus órdenes, el personaje de Esme, la piel y lo que ya sabe. Pruébala sobre tus datos antes de quedártela; nada se guarda hasta que digas.</p>
        <button type="button" onClick={() => fichero.current?.click()} className="ml-auto flex h-9 items-center gap-2 rounded-full border border-linea px-3.5 text-[13.5px] text-texto hover:border-linea-fuerte"><FileUp className="size-4" />Instalar desde un fichero</button>
        <input ref={fichero} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void instalar(f); e.target.value = '' }} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {todas.map((p) => {
          const equipo = p.caracter.equipo ?? []
          const forma = FORMA[p.caracter.personaje ?? PERSONAJE_POR_DEFECTO] ?? 'Trazo'
          return (
            <article key={p.id} className="grid content-start gap-3 rounded-3 border border-linea bg-s1 p-5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="m-0 font-display text-[19px] text-texto">{p.name}</h3>
                <span className="shrink-0 text-[11px] text-texto-3">{esLocal(p.id) ? 'tuya' : 'de casa'}{p.id === activa ? ' · en uso' : ''}</span>
              </div>
              <p className="m-0 text-[13px] leading-5 text-texto-2">{p.description}</p>
              <dl className="m-0 grid gap-1.5 text-[12.5px] text-texto-3">
                <Fila t="Secciones">{p.oficio.secciones.map((s) => s.nombre).join(' · ')}</Fila>
                {equipo.length > 0 && <Fila t="Equipo">{equipo.map((m) => m.nombre).join(', ')}</Fila>}
                <Fila t="Órdenes">{p.contributes.commands.length ? p.contributes.commands.map((c) => c.title).join(' · ') : 'ninguna'}</Fila>
                <Fila t="Esme">{forma}</Fila>
                <Fila t="Piel">{p.oficio.piel ?? 'la de casa'}</Fila>
                <Fila t="Sabe">{p.recuerdos.length ? `${p.recuerdos.length} ${p.recuerdos.length === 1 ? 'cosa' : 'cosas'}` : 'nada de partida'}</Fila>
              </dl>
              <div className="mt-1 flex flex-wrap gap-2">
                <button type="button" onClick={() => usar(p)} disabled={p.id === activa} className="flex items-center gap-1.5 rounded-full bg-acento px-3.5 py-1.5 text-[13px] font-medium text-sobre-acento disabled:opacity-50"><CheckCircle2 className="size-4" />{p.id === activa ? 'En uso' : 'Usar'}</button>
                <button type="button" onClick={() => probar(p)} className="flex items-center gap-1.5 rounded-full border border-linea px-3.5 py-1.5 text-[13px] text-texto hover:border-linea-fuerte"><Eye className="size-4" />Probar</button>
                {esLocal(p.id) && <button type="button" onClick={() => void almacen.quitar(p.id).then(() => recargar())} className="flex items-center gap-1.5 rounded-full border border-linea px-3 py-1.5 text-[13px] text-texto-2 hover:text-peligro">Quitar</button>}
              </div>
            </article>
          )
        })}
      </div>
      <p className="m-0 flex items-center gap-1.5 text-[12px] text-texto-3"><Layers className="size-3.5" />Lo que cambies encima (en el Taller de la plantilla) es una capa tuya: la original no se toca, y una versión nueva nunca la pisa.</p>
    </div>
  )
}

function Fila({ t, children }: { t: string; children: React.ReactNode }) {
  return <div className="flex gap-2"><dt className="w-16 shrink-0 text-texto-3">{t}</dt><dd className="m-0 min-w-0 flex-1 text-texto-2">{children}</dd></div>
}
