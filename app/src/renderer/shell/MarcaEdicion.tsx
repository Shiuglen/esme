// El sello de Esme Dev junto a la firma: un sello pequeño, estampado y quieto, para que nadie la confunda con su Esme de
// todos los días (otra mente, otro canal de versiones, el cielo de la hora azul). En la Esme normal no pinta nada.
import { faro } from '../lib/faro'

export function MarcaEdicion({ dev = faro.edicionAhora() === 'esme-dev' }: { dev?: boolean }) {
  if (!dev) return null
  return (
    <span role="img" aria-label="Esme Dev" title="Esme Dev: memoria de pruebas y versiones del canal dev"
      className="grid size-[24px] shrink-0 -rotate-[8deg] place-items-center rounded-full border-[1.5px] border-atencion text-atencion shadow-[inset_0_0_0_2px_var(--color-s1),inset_0_0_0_3px_currentColor]">
      <span className="text-[7.5px] leading-none font-bold tracking-[0.06em] uppercase">Dev</span>
    </span>
  )
}
