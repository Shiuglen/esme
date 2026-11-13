// Cuándo estás y cuándo vuelves, para «Mientras no estabas» (las reglas, en casa/mientras.ts). No mira nada en bucle:
// escucha el foco y la visibilidad de la ventana y, mientras estás, lo que tocas (como mucho se apunta una vez por
// minuto). Diez minutos sin tocar nada también es no estar: irse a comer con Esme delante no quita el foco a la ventana.
// Lo guardado vive en este ordenador.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { TareaTaller } from '../lib/bridge'
import { irse, leida, presenciaDe, volver, vueltaDe, type Arranque, type Presencia, type Tramo, type Vuelta } from './mientras'

const CLAVE = 'esme.presencia'
const TOQUE_MS = 60_000
const leer = (): Presencia | null => { try { return presenciaDe(localStorage.getItem(CLAVE)) } catch { return null } }
const guardar = (p: Presencia) => { try { localStorage.setItem(CLAVE, JSON.stringify(p)) } catch { /* sin almacenamiento no hay vuelta que contar */ } }
const atendida = () => !document.hidden && document.hasFocus()
const SIN_TRAMOS: readonly Tramo[] = []
const TOQUES = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const

/** Lo que pasó sin ti desde la última vez que lo leíste (null si nada), y cómo darlo por leído. */
export function useVuelta(tareas: readonly TareaTaller[], arranque?: Arranque | null): { vuelta: Vuelta | null; entendido(): void } {
  const p = useRef<Presencia | null>(null)
  const [tramos, setTramos] = useState<readonly Tramo[]>(() => leer()?.tramos ?? SIN_TRAMOS)
  useEffect(() => {
    p.current = leer()
    const poner = (n: Presencia) => {
      p.current = n; guardar(n)
      // solo se repinta si cambian los ratos que contar: irse y tocar no repintan nada
      setTramos((antes) => (antes.length === (n.tramos?.length ?? 0) && antes.at(-1)?.hasta === n.tramos?.at(-1)?.hasta ? antes : n.tramos ?? SIN_TRAMOS))
    }
    const llegar = () => poner(volver(p.current, Date.now()))
    const marchar = () => poner(irse(p.current, Date.now()))
    const mirar = () => (atendida() ? llegar() : marchar())
    // el reloj del evento (sin pedir la hora) decide si toca apuntar: mover el ratón no cuesta nada
    let ultimoToque = -TOQUE_MS
    const tocar = (e: Event) => { if (e.timeStamp - ultimoToque < TOQUE_MS) return; ultimoToque = e.timeStamp; llegar() }
    if (atendida()) llegar()
    addEventListener('focus', mirar); addEventListener('blur', marchar); addEventListener('pagehide', marchar)
    document.addEventListener('visibilitychange', mirar)
    for (const t of TOQUES) addEventListener(t, tocar, { passive: true })
    return () => {
      removeEventListener('focus', mirar); removeEventListener('blur', marchar); removeEventListener('pagehide', marchar)
      document.removeEventListener('visibilitychange', mirar)
      for (const t of TOQUES) removeEventListener(t, tocar)
    }
  }, [])
  const vuelta = useMemo(() => vueltaDe(tareas, tramos, arranque), [tareas, tramos, arranque])
  const entendido = useCallback(() => {
    const n = leida(p.current ?? { ultima: Date.now() })
    p.current = n; guardar(n); setTramos(SIN_TRAMOS)
  }, [])
  return { vuelta, entendido }
}
