// Rellenar los huecos de un encargo («[describe la idea]», «[origen]»…) sin tocar el texto a mano. El texto del
// cuadro es la única verdad: los huecos se leen de él (huecos.ts), y al pulsar Enter —o al salir del campo— el valor
// entra en todos sus sitios y el hueco desaparece de la lista. Sirve igual para las plantillas de casa, las tuyas o
// los huecos que escribas tú. Lo usan «Nueva tarea» y el laboratorio (?pieza=huecos).
import { useState } from 'react'
import { huecosDe, rellenar } from '../../main/taller/huecos'

export function Huecos({ texto, onTexto }: { texto: string; onTexto(t: string): void }) {
  const [valores, setValores] = useState<Record<string, string>>({})
  const huecos = huecosDe(texto)
  if (!huecos.length) return null
  const poner = (etiqueta: string) => {
    if (!valores[etiqueta]?.trim()) return
    onTexto(rellenar(texto, { [etiqueta]: valores[etiqueta] }))
    setValores(({ [etiqueta]: _, ...resto }) => resto)
  }
  return (
    <div className="border-t border-linea px-4 py-3">
      <p className="m-0 mb-2 text-[12.5px] text-texto-2">
        {huecos.length === 1 ? 'Queda un hueco por rellenar' : `Quedan ${huecos.length} huecos por rellenar`}
        <span className="text-texto-3"> · Enter lo pone en su sitio; lo que dejes así lo leerá el agente tal cual</span>
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {huecos.map((h) => (
          <input key={h.etiqueta} aria-label={h.etiqueta} placeholder={h.etiqueta} value={valores[h.etiqueta] ?? ''}
            onChange={(e) => setValores((v) => ({ ...v, [h.etiqueta]: e.target.value }))}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); poner(h.etiqueta) } }}
            onBlur={() => poner(h.etiqueta)}
            className="h-9 min-w-0 rounded-2 border border-linea bg-s1/60 px-3 text-[13px] text-texto outline-none placeholder:text-texto-3 focus:border-foco" />
        ))}
      </div>
    </div>
  )
}
