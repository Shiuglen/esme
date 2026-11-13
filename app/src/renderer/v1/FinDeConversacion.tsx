// El final de una conversación (P0-1, esquema «Te lo da»): lo que espera tu decisión, con sus botones de verdad, y lo
// que ya decidiste, con su Deshacer. Qué toca lo dice v1/cierre.ts; aquí solo se pinta. Aplicar no pide confirmación
// aparte: la tarjeta ya dice qué ficheros van y adónde, tu carpeta no cambia hasta ese clic, y justo después sale
// Deshacer. El diff línea a línea, el consejo y la rama siguen en el Taller («Ver los cambios»).
import { denegadoPorTi } from '../../main/taller/fallos'
import { CircleCheck, FolderInput, FolderOpen, GitBranch, Undo2 } from 'lucide-react'
import { useState } from 'react'
import type { TareaTaller } from '../lib/bridge'
import { cn } from '../lib/cn'
import { opcionesDePermiso } from '../taller/permiso'
import { Button } from '../ui/button'
import type { Cierre } from './cierre'

const ficheros = (n: number) => `${n} ${n === 1 ? 'fichero' : 'ficheros'}`

/** Lo que se hace desde la conversación. Sin ellas (el laboratorio), todo se decide en el Taller. */
export type AccionesCierre = {
  aplicar(id: string): Promise<boolean>; deshacer(id: string): Promise<boolean>; exportar(id: string): Promise<boolean>; abrir(id: string): void
}

function Tarjeta({ aviso, peligro, children, botones }: { aviso: string; peligro?: boolean; children: React.ReactNode; botones: React.ReactNode }) {
  return (
    <div className="grid gap-3 rounded-4 border border-linea bg-s1 p-5">
      <span className={cn('text-[12px] font-medium tracking-[0.1em] uppercase', peligro ? 'text-peligro' : 'text-atencion')}>{aviso}</span>
      <div className="m-0 text-[15px] text-texto">{children}</div>
      <div className="flex flex-wrap gap-2">{botones}</div>
    </div>
  )
}

/** Lo ya decidido: una fila tranquila, como «Aprendí: …», con su botón si lo tiene. */
function Hecho({ icono: Icono, children, boton }: { icono: typeof CircleCheck; children: React.ReactNode; boton?: React.ReactNode }) {
  return (
    <p className="m-0 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px] text-texto-2">
      <Icono className={cn('size-3.5 shrink-0 translate-y-0.5', Icono === CircleCheck && 'text-exito')} strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1">{children}</span>{boton}
    </p>
  )
}

function Pildora({ icono: Icono, children, onClick, ocupado, etiqueta }: { icono: typeof Undo2; children: React.ReactNode; onClick(): void; ocupado?: boolean; etiqueta?: string }) {
  return (
    <button type="button" disabled={ocupado} onClick={onClick} aria-label={etiqueta}
      className="inline-flex items-center gap-1 rounded-full border border-linea px-2.5 py-0.5 text-[12px] text-texto-2 hover:border-linea-fuerte hover:text-texto disabled:opacity-50">
      <Icono className="size-3" strokeWidth={1.75} />{children}
    </button>
  )
}

export function FinDeConversacion({ t, cierre, acciones, onResponder, onTaller }: {
  t: TareaTaller; cierre: Cierre; acciones?: AccionesCierre; onResponder(id: string, opcion: string): void; onTaller(id: string): void
}) {
  const [ocupado, setOcupado] = useState<string | null>(null)
  const hacer = (que: string, fn: () => Promise<unknown>) => async () => { setOcupado(que); try { await fn() } finally { setOcupado(null) } }

  switch (cierre.tipo) {
    case 'permiso': return (
      <Tarjeta aviso="Espera tu decisión" botones={t.permiso && opcionesDePermiso(t.permiso.opciones).map((o) => (
        <Button key={o.id} type="button" size="sm" variant={o.principal ? 'default' : 'outline'} className="rounded-full" title={o.pista} onClick={() => onResponder(t.id, o.id)}>{o.etiqueta}</Button>
      ))}>{t.permiso?.titulo}</Tarjeta>)
    case 'fallo': return (
      <Tarjeta aviso="No pudo terminar" peligro botones={
        <Button type="button" size="sm" className="rounded-full" onClick={() => onTaller(t.id)}>{t.error && denegadoPorTi(t.error) ? 'Revisar lo que hizo' : 'Ver quién puede seguir'}</Button>
      }>{t.error}</Tarjeta>)
    case 'aplicar': {
      const bloqueado = cierre.consejo === 'bloqueado'
      return (
        <Tarjeta aviso="Para revisar" botones={<>
          {acciones && !bloqueado && (
            <Button type="button" size="sm" className="rounded-full" disabled={!!ocupado || cierre.consejo === 'revisando'} onClick={hacer('aplicar', () => acciones.aplicar(t.id))}>
              <FolderInput className="size-4" strokeWidth={1.75} />{ocupado === 'aplicar' ? 'Aplicando…' : `Aplicar a ${cierre.carpeta}`}
            </Button>
          )}
          <Button type="button" size="sm" variant={acciones && !bloqueado ? 'outline' : 'default'} className="rounded-full" onClick={() => onTaller(t.id)}>
            {acciones && !bloqueado ? 'Ver los cambios' : 'Revisar y aplicar'}
          </Button>
        </>}>
          {ficheros(cierre.ficheros)} {cierre.ficheros === 1 ? 'listo' : 'listos'} para llevar a {cierre.carpeta} (+{cierre.mas} −{cierre.menos}).
          <span className="mt-1 block text-[13px] text-texto-3">
            {cierre.consejo === 'revisando' ? 'La revisión aún está mirando los cambios.' : bloqueado ? 'La revisión lo bloqueó: lee sus motivos antes de llevarlo.' : 'Tu carpeta no cambia hasta que apliques, y se puede deshacer.'}
          </span>
        </Tarjeta>)
    }
    case 'aplicada': return (
      <Hecho icono={CircleCheck} boton={acciones && (
        <Pildora icono={Undo2} ocupado={!!ocupado} onClick={() => void hacer('deshacer', () => acciones.deshacer(t.id))()} etiqueta={`Deshacer: quitar de ${cierre.carpeta} lo que aplicaste`}>
          {ocupado === 'deshacer' ? 'Deshaciendo…' : 'Deshacer'}
        </Pildora>
      )}><span className="font-medium text-texto">Aplicado</span> a {cierre.carpeta}: {ficheros(cierre.ficheros)}.</Hecho>)
    case 'rama': return (
      <Hecho icono={GitBranch}><span className="font-medium text-texto">Guardado</span> en su rama <span className="font-mono">{cierre.rama}</span>{cierre.commit && <span className="font-mono text-texto-3"> @{cierre.commit}</span>}.</Hecho>)
    case 'exportada': return (
      <Hecho icono={CircleCheck} boton={acciones && <Pildora icono={FolderOpen} onClick={() => acciones.abrir(t.id)}>Abrir</Pildora>}>
        <span className="font-medium text-texto">Guardado</span> en <span className="font-mono">{cierre.destino}</span>.
      </Hecho>)
    case 'nueva': return (
      <Hecho icono={FolderOpen} boton={acciones && <>
        <Pildora icono={FolderOpen} onClick={() => acciones.abrir(t.id)}>Abrir la carpeta</Pildora>
        <Pildora icono={FolderInput} ocupado={!!ocupado} onClick={() => void hacer('exportar', () => acciones.exportar(t.id))()}>{ocupado === 'exportar' ? 'Guardando…' : 'Guardar como proyecto…'}</Pildora>
      </>}><span className="font-medium text-texto">Lo dejé</span> en una carpeta nueva: {ficheros(cierre.ficheros)}.</Hecho>)
  }
}
