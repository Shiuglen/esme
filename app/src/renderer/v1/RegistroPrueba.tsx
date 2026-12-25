// El interruptor del registro local de la prueba de la v1 (main/registro-prueba.ts). Apagado hasta que el probador lo
// enciende: en su primera tarea, mientras llega el resultado (PreguntaRegistro), o en Ajustes › Sistema (RegistroPrueba).
// No enseña cuántos días lleva ni si pasa la puerta: verlo cambiaría lo que se mide. Eso lo lee el equipo con scripts/puerta_v1.py.
import { FolderOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { bridge, type EstadoRegistro } from '../lib/bridge'
import { ADONDE_VA, QUE_APUNTA, QUE_NO_APUNTA, frasePrueba, preguntarRegistro } from './registro-prueba'
import { guardarRegistroRespondido, leerRegistroRespondido } from './interfaz'

function useRegistro() {
  const [e, setE] = useState<EstadoRegistro | null>(null)
  useEffect(() => { void bridge.prueba.estado().then(setE) }, [])
  const poner = async (si: boolean) => setE(await (si ? bridge.prueba.activar() : bridge.prueba.desactivar()))
  return { e, poner }
}

/**
 * La pregunta, en la tarea: se ve mientras el motor trabaja (ese rato se espera de todos modos) y una sola vez. Al
 * encenderlo o al decir «Ahora no» queda contestada; lo demás está en Ajustes › Sistema. Solo en la app de escritorio.
 */
export function PreguntaRegistro() {
  const { e, poner } = useRegistro()
  const [respondida, setRespondida] = useState(leerRegistroRespondido)
  if (bridge.mode() !== 'electron' || !preguntarRegistro(e, respondida)) return null
  const contestar = async (si: boolean) => { guardarRegistroRespondido(); setRespondida(true); if (si) await poner(true) }
  return (
    <section aria-label="Ayudar a medir la prueba" className="grid gap-3 rounded-4 border border-linea p-4">
      <p className="m-0 text-[14px] text-texto">¿Nos ayudas a medir la prueba? Esme apuntaría en este ordenador lo que haces con ella.</p>
      <p className="m-0 max-w-[62ch] text-[12.5px] leading-snug text-texto-3">{QUE_APUNTA} {QUE_NO_APUNTA} {ADONDE_VA}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void contestar(true)} className="rounded-full bg-acento px-4 py-1.5 text-[13px] font-medium text-sobre-acento">Sí, apuntarlo</button>
        <button type="button" onClick={() => void contestar(false)} className="rounded-full border border-linea px-4 py-1.5 text-[13px] text-texto hover:bg-s2">Ahora no</button>
      </div>
    </section>
  )
}

/** La tarjeta de Ajustes › Sistema: encender, apagar y enseñar el fichero. */
export function RegistroPrueba() {
  const { e, poner } = useRegistro()
  if (bridge.mode() !== 'electron') return null
  const mostrar = async () => { const r = await bridge.prueba.mostrar(); if (!r.ok) toast.error(r.error) }
  return (
    <section className="vidrio grid gap-3 rounded-4 border p-5" aria-label="Registro de la prueba">
      <h3 className="m-0 text-sm font-semibold">Registro de la prueba</h3>
      <p className="m-0 max-w-[620px] text-[13px] leading-5 text-texto-2">{QUE_APUNTA} {QUE_NO_APUNTA} {ADONDE_VA}</p>
      {e === null ? <span className="h-9 w-72 animate-pulse rounded-3 bg-s2/70" /> : (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" aria-pressed={e.activo} onClick={() => void poner(!e.activo)}
            className={e.activo ? 'rounded-full bg-acento px-4 py-1.5 text-[13px] font-medium text-sobre-acento' : 'rounded-full border border-linea px-4 py-1.5 text-[13px] text-texto'}>
            {e.activo ? 'Apagar el registro' : 'Encender el registro'}
          </button>
          <span className="text-[13px] text-texto-2">{frasePrueba(e)}</span>
          {e.hechos > 0 && (
            <button type="button" onClick={() => void mostrar()} className="inline-flex items-center gap-1.5 rounded-full border border-linea px-3 py-1.5 text-[13px] text-texto-2 hover:text-texto">
              <FolderOpen className="size-3.5" />Mostrar el fichero
            </button>
          )}
        </div>
      )}
    </section>
  )
}
