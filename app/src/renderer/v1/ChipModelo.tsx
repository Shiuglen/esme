// El modelo de una conversación, junto a su caja (operador, 12-nov: «que la gente elija y que puedan cambiar los modelos de
// los hilos»). «Automático» es la escalera (main/taller/escalera.ts): donde el resultado se puede comprobar, empieza por
// el modelo ligero y sube si la comprobación falla. Elegir un modelo fija la conversación en él: lo que eliges tú, manda.
// Se cambia en cualquier turno y vale desde el siguiente. Los nombres son los que da tu proveedor, nunca un programa.
import { ChevronDown } from 'lucide-react'
import type { TareaTaller } from '../lib/bridge'
import { Button } from '../ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '../ui/dropdown-menu'

const AUTO = 'auto'

/** Lo que dice el botón y el valor marcado, sin pintar nada: aparte para probarlo. null si no hay modelos que elegir. */
export function modeloDe(opciones: TareaTaller['opciones'] | undefined): { etiqueta: string; valor: string; auto: boolean; modelos: { id: string; nombre: string }[] } | null {
  const modelo = opciones?.find((o) => o.id === 'model')
  if (!modelo || modelo.valores.length < 2) return null
  const escalera = opciones?.find((o) => o.id === 'escalera')
  const auto = !!escalera && escalera.actual === AUTO
  const actual = modelo.valores.find((v) => v.id === modelo.actual)?.nombre ?? modelo.actual
  // en automático con el modelo de tu plan no hay nada que decir; si la escalera eligió uno, se ve cuál
  const etiqueta = auto ? (modelo.actual === 'default' ? 'Automático' : `Automático · ${actual}`) : actual
  return { etiqueta, valor: auto ? AUTO : modelo.actual, auto: !!escalera, modelos: modelo.valores }
}

export function ChipModelo({ t, onConfigurar }: { t: TareaTaller; onConfigurar(id: string, opcion: string, valor: string): Promise<unknown> | void }) {
  const m = modeloDe(t.opciones)
  if (!m) return null
  const elegir = (v: string) => {
    if (v === m.valor) return
    void (v === AUTO ? onConfigurar(t.id, 'escalera', AUTO) : onConfigurar(t.id, 'model', v))
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 rounded-full px-2.5 text-[12.5px] font-normal text-texto-2 hover:text-texto"
          aria-label={`Modelo: ${m.etiqueta}. Cambiar`}>
          {m.etiqueta}<ChevronDown className="size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="text-[12px] font-normal text-texto-3">Con qué modelo sigue esta conversación</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={m.valor} onValueChange={elegir}>
          {m.auto && (
            <DropdownMenuRadioItem value={AUTO} className="items-start py-2">
              <span className="grid gap-0.5"><span>Automático</span>
                <span className="text-[12px] text-texto-3">Empieza por el ligero donde se puede comprobar, y sube si la comprobación falla</span></span>
            </DropdownMenuRadioItem>
          )}
          {m.auto && <DropdownMenuSeparator />}
          {m.modelos.map((v) => <DropdownMenuRadioItem key={v.id} value={v.id} className="py-1.5">{v.nombre}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
