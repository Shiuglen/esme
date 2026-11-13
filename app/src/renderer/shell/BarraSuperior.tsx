// Barra superior: la firma «Esme.», dónde estás, la búsqueda (Ctrl K) y el estado de la mente.
import { Moon, Search, Sun } from 'lucide-react'
import { motion } from 'motion/react'
import { cn } from '../lib/cn'
import { Vidrio } from './Vidrio'
import { Firma } from '../marca/PuntoVista'
import { MarcaEdicion } from './MarcaEdicion'
import { cifra } from '../lib/cifras'
import { MENTE } from '../lib/estado-mente'
import type { EstadoMente } from '../lib/bridge'
import { Bicho, SerCasa } from '../marca/SerVista'
import { useMuelle, MUELLE } from '../tinta/movimiento'

export type Estado = { conectado: boolean; mente?: EstadoMente; recuerdos: number | null; pensando: boolean }

export function BarraSuperior({ seccion, estado, tema, onTema, onBuscar, paletaAbierta, taller, onTaller }: { seccion: string; estado: Estado; tema: 'noche' | 'dia'; onTema(): void; onBuscar(): void; paletaAbierta: boolean
  taller: { trabajando: number; esperando: number }; onTaller(): void }) {
  const muelle = useMuelle(MUELLE)
  return (
    <header className="barra-ventana flex h-12 shrink-0 items-center gap-2.5 px-3 pt-1">
      {/* piezas de vidrio líquido flotando sobre la escena, no una franja: la barra es parte de la capa de navegación */}
      <Vidrio radio={18} className="flex h-9 shrink-0 items-center gap-2.5 pr-4 pl-2.5">
      <Firma px={22} estado={estado.pensando ? 'pensando' : 'reposo'} />
      <MarcaEdicion />
      <span className="hidden text-texto-3 sm:inline">/</span>
      <span className="hidden truncate font-medium text-texto-2 sm:inline">{seccion}</span>
      </Vidrio>
      {/* el buscador y la paleta son el mismo objeto: al abrirla, este botón se estira hasta convertirse en ella.
          En una ventana estrecha no cabe el botón entero: se queda con el icono y el atajo se va. */}
      {paletaAbierta ? <span className="ml-auto h-9 w-[320px] max-w-[42vw] max-sm:w-9" aria-hidden /> : (
        <motion.button layoutId="buscador" transition={muelle} type="button" onClick={onBuscar} style={{ borderRadius: 18 }}
          className="ml-auto flex h-9 w-[320px] max-w-[42vw] items-center gap-2 border border-linea bg-s1/50 px-3 max-sm:w-9 max-sm:justify-center max-sm:px-0 text-[13px] text-texto-3 shadow-flotante backdrop-blur-xl transition-colors hover:text-texto-2">
          <Search className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
          <span className="hidden truncate min-w-0 sm:inline">Busca o pregunta</span>
          <kbd className="ml-auto hidden shrink-0 rounded-[5px] border border-linea bg-s1 px-1.5 py-0.5 font-sans text-[11px] text-texto-3 sm:inline">Ctrl K</kbd>
        </motion.button>
      )}
      <Vidrio radio={18} className="flex h-9 items-center gap-1.5 px-1.5">
      {(taller.esperando > 0 || taller.trabajando > 0) && (
        <button type="button" onClick={onTaller} title="Ir al Taller"
          className={cn('inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors',
            taller.esperando ? 'bg-atencion-velo text-atencion hover:brightness-110' : 'border border-linea bg-s2 text-texto-2 hover:text-texto')}>
          <span className={cn('size-1.5 rounded-full', taller.esperando ? 'animate-[baliza_1.3s_ease-in-out_infinite] bg-atencion' : 'animate-[respirar_1.4s_ease-in-out_infinite] [background:var(--aurora)]')} />
          <SerCasa tamaño={13} vivo className="shrink-0" />
          {taller.esperando ? `${taller.esperando} te ${taller.esperando === 1 ? 'necesita' : 'necesitan'}` : `${taller.trabajando} trabajando`}
        </button>
      )}
      <span className={cn('inline-flex h-6 items-center whitespace-nowrap gap-1.5 rounded-full px-2.5 text-xs font-medium',
        estado.conectado ? 'bg-acento-velo text-acento' : 'border border-linea bg-s2 text-texto-3')}
        title={estado.conectado ? 'Tu mente está en marcha' : estado.mente === 'conectando' ? MENTE.conectando.titulo : `${MENTE.apagado.titulo}. ${MENTE.apagado.texto}`}>
        {estado.conectado && <SerCasa tamaño={13} vivo={estado.pensando} className="shrink-0 -ml-0.5" />}
        {estado.conectado ? (estado.pensando ? 'pensando' : `${cifra(estado.recuerdos ?? 0)} recuerdos`) : estado.mente === 'conectando' ? MENTE.conectando.corto : MENTE.apagado.corto}
      </span>
      <button type="button" onClick={onTema} aria-label={tema === 'noche' ? 'Pasar al tema de día' : 'Pasar al tema de noche'}
        className="grid size-8 place-items-center rounded-2 text-texto-2 transition-colors hover:bg-s2 hover:text-texto">
        {tema === 'noche' ? <Sun className="size-4" strokeWidth={1.5} /> : <Moon className="size-4" strokeWidth={1.5} />}
      </button>
      </Vidrio>
    </header>
  )
}
