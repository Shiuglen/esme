// El Lienzo dentro de Oficio: cada plantilla tiene el suyo, en disco en la carpeta de datos de la app (main/lienzos.ts;
// en el navegador, en el almacén de la ventana). Si el fichero estaba roto, se aparta con otro nombre, se abre en blanco y
// se dice. Un lienzo de antes que vivía en el almacén de la ventana pasa solo a disco al guardarse la primera vez. Los
// flujos lanzan tareas reales del Taller con la etiqueta «lienzo», y la conexión recuerda su tarea.
import { useEffect, useState } from 'react'
import { bridge, type TareaTaller } from '../../lib/bridge'
import { plegar } from '../../taller/linea'
import { resultadoDe } from './resultado'
import { abrirLienzo, claveDe, claveRechazadas, textoDeLienzo, textoDeRechazadas } from './almacen'
import type { Lienzo } from './modelo'
import { VistaLienzo } from './VistaLienzo'

const deLaVentana = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }

export function LienzoDeOficio(p: { plantilla: string; tareas: TareaTaller[]; onLanzar(encargo: string, etiquetas: string[]): Promise<string | null>; onAbrirTarea(id: string): void }) {
  const [abierto, setAbierto] = useState<{ plantilla: string; lienzo: Lienzo; aviso?: string } | null>(null)
  useEffect(() => {
    let vivo = true
    void (async () => {
      const r = await bridge.lienzo.leer(p.plantilla)
      let canvas = r.ok ? r.canvas : null, rechazadas = r.ok ? r.rechazadas : null
      if (canvas === null) { canvas = deLaVentana(claveDe(p.plantilla)); rechazadas ??= deLaVentana(claveRechazadas(p.plantilla)) }
      const { lienzo, roto } = abrirLienzo(canvas, rechazadas)
      let aviso = r.ok ? undefined : `No se pudo leer tu pizarra: ${r.error}`
      if (roto) {
        const a = await bridge.lienzo.apartar(p.plantilla)
        aviso = `Tu pizarra estaba rota: se apartó${a.ok && a.ruta ? ` en ${a.ruta}` : ''} y se empieza en blanco.`
      }
      if (vivo) setAbierto({ plantilla: p.plantilla, lienzo, ...(aviso ? { aviso } : {}) })
    })()
    return () => { vivo = false }
  }, [p.plantilla])
  if (!abierto || abierto.plantilla !== p.plantilla) return <div className="h-full bg-fondo" aria-busy="true" />
  const guardar = async (l: Lienzo) => {
    const r = await bridge.lienzo.guardar(p.plantilla, textoDeLienzo(l), textoDeRechazadas(l))
    return r.ok ? null : `No se pudo guardar la pizarra: ${r.error}`
  }
  return <VistaLienzo key={p.plantilla} inicial={abierto.lienzo} avisoInicial={abierto.aviso} onGuardar={guardar} tareas={p.tareas} resultadoDe={async (id) => resultadoDe(plegar(await bridge.taller.eventos(id)))} onLanzar={p.onLanzar} onAbrirTarea={p.onAbrirTarea} />
}
