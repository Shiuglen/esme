// La marca discreta de Esme Dev junto a la firma: así nunca se confunde con la Esme de todos los días (otra mente, otro
// canal de versiones). En la Esme normal no pinta nada.
import { useEffect, useState } from 'react'
import { faro } from '../lib/faro'

export function MarcaEdicion() {
  const [dev, setDev] = useState(false)
  useEffect(() => { void faro.edicion().then((e) => setDev(e.edicion === 'esme-dev')) }, [])
  if (!dev) return null
  return (
    <span title="Esme Dev: mente de pruebas y versiones del canal dev"
      className="shrink-0 rounded-full border border-atencion px-1.5 text-[10.5px] leading-[16px] font-medium tracking-[0.08em] text-atencion uppercase">
      Dev
    </span>
  )
}
