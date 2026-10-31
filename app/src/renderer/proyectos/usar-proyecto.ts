// Un proyecto abierto en la ventana: su vista, que se pone al día sola cuando algo cambia (un hilo acaba, la coordinadora
// escribe), si la coordinadora está pensando, y una forma de hacer cosas que se queda con la vista que devuelven.
import { useCallback, useEffect, useState } from 'react'
import type { Respuesta, ResumenProyecto, VistaProyecto } from '../../main/proyectos/canales'
import type { ApiProyectos } from './api'

export function useProyecto(api: ApiProyectos, id: string) {
  const [vista, setVista] = useState<VistaProyecto | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pensando, setPensando] = useState(false)
  // una vista más vieja que la que ya hay no la pisa (la respuesta de «ver» puede llegar después de un cambio)
  const poner = useCallback((v: VistaProyecto) => setVista((a) => (!a || a.estado.proyecto.id !== v.estado.proyecto.id || v.estado.ultimo >= a.estado.ultimo ? v : a)), [])
  useEffect(() => {
    let vivo = true
    setVista(null); setError(null); setPensando(false)
    void api.ver(id).then((r) => { if (!vivo) return; if (r.ok) poner(r.vista); else setError(r.error) })
    const sinCambio = api.onCambio((x) => { if (x.id === id) poner(x.vista) })
    const sinPensar = api.onPensando((x) => { if (x.id === id) setPensando(x.pensando) })
    return () => { vivo = false; sinCambio(); sinPensar() }
  }, [api, id, poner])
  /** Hace algo y se queda con la vista que devuelve; si no se pudo, lo dice. Devuelve si salió bien. */
  const hacer = useCallback(async <T extends { vista: VistaProyecto }>(p: Promise<Respuesta<T>>): Promise<boolean> => {
    const r = await p
    if (!r.ok) { setError(r.error); return false }
    poner(r.vista); setError(null)
    if ('aviso' in r && typeof r.aviso === 'string') setError(r.aviso)
    return true
  }, [poner])
  return { vista, error, pensando, hacer, quitarError: () => setError(null) }
}

/** La lista de proyectos, al día: se vuelve a pedir cuando cambia cualquiera (pocas veces: un cambio es un evento). */
export function useProyectos(api: ApiProyectos) {
  const [lista, setLista] = useState<ResumenProyecto[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const recargar = useCallback(() => {
    void api.lista().then((r) => { if (r.ok) { setLista(r.proyectos); setError(null) } else setError(r.error) })
  }, [api])
  useEffect(() => {
    recargar()
    let espera: ReturnType<typeof setTimeout> | undefined
    const sin = api.onCambio(() => { clearTimeout(espera); espera = setTimeout(recargar, 400) })
    return () => { clearTimeout(espera); sin() }
  }, [api, recargar])
  return { lista, error, recargar }
}
