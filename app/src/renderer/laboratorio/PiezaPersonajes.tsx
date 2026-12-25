// La comparación de los cuatro candidatos a personaje de Esme (?pieza=personajes): cada forma (gota, luz, trazo,
// partículas) con los cuatro gestos del contrato (quieta, respira, asoma, celebra). Para ver en claro y en oscuro
// (&tema=dia) y con «menos movimiento» (se emula al capturar). La elección la hace el usuario; esto solo las pone al lado.
import { useEffect, useState } from 'react'
import { PIEL_BASE } from '../tinta/piel'
import { vestirApp } from '../tinta/vestir'
import { type Gesto } from '../v1/gestos-esme'
import { Personaje, FORMAS_PERSONAJE, type PersonajeForma } from '../v1/Personaje'

const GESTOS: [Gesto, string][] = [['quieta', 'Quieto'], ['respira', 'Trabajando'], ['asoma', 'Te necesita'], ['celebra', 'Terminado']]
const NOMBRE: Record<PersonajeForma, string> = { gota: 'a · La gota', luz: 'b · Luz pura', trazo: 'c · Trazo vivo', particulas: 'd · Partículas' }
const QUE: Record<PersonajeForma, string> = {
  gota: 'una gota de tinta con ojos', luz: 'sin figura: la muesca se ilumina, late y se abre',
  trazo: 'una línea que se dibuja y se reorganiza', particulas: 'puntos que se recolocan',
}

export function PiezaPersonajes({ tema }: { tema: 'noche' | 'dia' }) {
  useEffect(() => { vestirApp(PIEL_BASE, tema) }, [tema])
  const [vuelta, setVuelta] = useState(0)
  return (
    <div className="h-full overflow-auto bg-fondo p-6 text-texto">
      <div className="mx-auto grid max-w-[1100px] gap-5">
        <header className="grid gap-1">
          <h1 className="m-0 font-display text-[26px]">Cuatro Esme para la muesca</h1>
          <p className="m-0 text-[13.5px] text-texto-2">Los mismos cuatro gestos (el contrato), cada forma en su fila. Pulsa una tarjeta para repetir los gestos que se mueven.</p>
        </header>

        {/* A tamaño de muesca: 24 px en la píldora real, para leer el gesto de un vistazo (lo que de verdad verá la persona) */}
        <section className="grid gap-2 rounded-3 border border-linea bg-s1 p-4">
          <h2 className="m-0 text-[12px] font-medium tracking-[0.1em] text-texto-3 uppercase">A tamaño de muesca</h2>
          {FORMAS_PERSONAJE.map((forma) => (
            <div key={forma} className="flex flex-wrap items-center gap-2">
              <span className="w-24 shrink-0 text-[12.5px] text-texto-2">{NOMBRE[forma]}</span>
              {GESTOS.map(([g, que]) => (
                <span key={g} className="flex h-9 items-center gap-2 rounded-full border border-linea bg-fondo px-3">
                  <Personaje key={`m-${forma}-${g}-${vuelta}`} gesto={g} forma={forma} tam={22} />
                  <span className="text-[11px] text-texto-3">{que}</span>
                </span>))}
            </div>))}
        </section>
        {FORMAS_PERSONAJE.map((forma) => (
          <section key={forma} className="grid gap-2">
            <div className="flex items-baseline gap-3">
              <h2 className="m-0 font-display text-[17px]">{NOMBRE[forma]}</h2>
              <span className="text-[12.5px] text-texto-3">{QUE[forma]}</span>
            </div>
            <div className="grid grid-cols-4 gap-3 max-sm:grid-cols-2">
              {GESTOS.map(([g, que]) => (
                <button key={g} type="button" onClick={() => setVuelta((v) => v + 1)} className="flex flex-col items-center gap-3 rounded-3 border border-linea bg-s1 p-5 text-center">
                  <Personaje key={`${forma}-${g}-${vuelta}`} gesto={g} forma={forma} tam={72} />
                  <span className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-texto-3">{que}</span>
                </button>))}
            </div>
          </section>))}
      </div>
    </div>
  )
}
