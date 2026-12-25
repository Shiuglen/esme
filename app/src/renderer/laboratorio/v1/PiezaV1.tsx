// La pieza de la v1 (?pieza=v1&dir=oficio|mesa|bandeja&plantilla=hacker|abogada): tres interfaces nuevas, desde cero,
// con el mismo contenido. Cada una lleva sus colores en línea: no dependen de la piel de la app.
import { Bandeja } from './Bandeja'
import { PLANTILLAS_DEMO } from './datos'
import { Mesa } from './Mesa'
import { Oficio } from './Oficio'

export function PiezaV1() {
  const q = new URLSearchParams(location.search)
  const dir = q.get('dir') ?? 'oficio', p = PLANTILLAS_DEMO[(q.get('plantilla') ?? 'hacker') as keyof typeof PLANTILLAS_DEMO] ?? PLANTILLAS_DEMO.hacker
  return <div className="absolute inset-0 overflow-auto">{dir === 'mesa' ? <Mesa p={p} /> : dir === 'bandeja' ? <Bandeja p={p} /> : <Oficio p={p} />}</div>
}
