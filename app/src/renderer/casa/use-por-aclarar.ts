// Lo que choca en tu memoria, al día para la bandeja de Inicio (las reglas, en casa/decision-memoria.ts). No mira nada en
// bucle: pide los hechos al conectar la mente, cuando la mente avisa de algo que puede cambiar lo que choca (`vuelta`:
// un choque nuevo, un hecho decidido u olvidado), al volver a la ventana (lo que guarda una IA conectada a tu mente por su
// cuenta no avisa) y después de decidir aquí.
import { useCallback, useEffect, useState } from 'react'
import { bridge, type Hechos } from '../lib/bridge'
import { explicarFallo } from '../panels/motor'

export function usePorAclarar(viva: boolean, vuelta: number): { hechos: Hechos | null; mover(n: number, accion: 'elegir' | 'ambos'): Promise<string | null> } {
  const [hechos, setHechos] = useState<Hechos | null>(null)
  const [propia, setPropia] = useState(0)
  useEffect(() => {
    if (!viva) return
    const f = () => setPropia((x) => x + 1)
    addEventListener('focus', f)
    return () => removeEventListener('focus', f)
  }, [viva])
  useEffect(() => {
    if (!viva) { setHechos(null); return }
    let vivo = true
    void bridge.mente.hechos({ todos: true }).then((d) => { if (vivo) setHechos(d) }, () => { if (vivo) setHechos(null) })
    return () => { vivo = false }
  }, [viva, vuelta, propia])
  const mover = useCallback(async (n: number, accion: 'elegir' | 'ambos') => {
    try { await bridge.mente.hechoMover(n, accion) } catch (e) { return explicarFallo(String((e as Error)?.message ?? e), 'tu memoria') }
    setPropia((x) => x + 1)
    return null
  }, [])
  return { hechos, mover }
}
