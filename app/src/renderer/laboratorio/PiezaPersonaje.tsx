// Esme en la muesca (?pieza=personaje): los cuatro gestos con su frase, grandes, para verlos de un vistazo. Pulsar uno lo
// vuelve a hacer (los gestos que se mueven lo hacen una vez, o mientras dura lo que los provoca).
import { useEffect, useState } from 'react'
import { PIEL_BASE } from '../tinta/piel'
import { vestirApp } from '../tinta/vestir'
import { fraseDe, type Gesto } from '../v1/gestos-esme'
import { Personaje } from '../v1/Personaje'

const GESTOS: [Gesto, string][] = [['quieta', 'No pasa nada: no se mueve nada'], ['respira', 'Trabaja: respira, solo entonces'], ['asoma', 'Algo te necesita: se asoma y mira'], ['celebra', 'Algo terminó bien: un salto, una vez']]

export function PiezaPersonaje({ tema }: { tema: 'noche' | 'dia' }) {
  useEffect(() => { vestirApp(PIEL_BASE, tema) }, [tema])
  const [vuelta, setVuelta] = useState(0)
  const c = { teNecesita: 2, enMarcha: 3, terminada: 'Burofax a la aseguradora' }
  return (
    <div className="grid h-full place-items-center bg-fondo p-6 text-texto">
      <div className="grid w-full max-w-[1100px] grid-cols-4 gap-4 max-md:grid-cols-2">
        {GESTOS.map(([g, que]) => (
          <button key={g} type="button" onClick={() => setVuelta((v) => v + 1)} className="flex flex-col items-center gap-5 rounded-4 border border-linea bg-s1 p-6 text-center">
            <Personaje key={`${g}-${vuelta}`} gesto={g} tam={96} />
            <span className="text-[12px] font-medium uppercase tracking-[0.08em] text-texto-3">{que}</span>
            <span className="font-display text-[18px] leading-snug">{fraseDe(g, c, 1)}</span>
          </button>))}
      </div>
    </div>
  )
}
