// «Tus conexiones» lista para usarse en cualquier sitio (Ajustes, la bienvenida): el panel con los datos de verdad y, en
// cada tarjeta, la manera de conectar. La clave se pega ahí mismo; la suscripción entra por el programa oficial de su
// proveedor. `compacto` es para empezar: solo lo que falta por conectar, lo más pagado primero.
import { useCallback, useEffect, useState } from 'react'
import { bridge, type ProviderView } from '../lib/bridge'
import { Clave, NOTA_CLAVE } from './ClaveProveedor'
import { ConectarPrograma } from './ConectarPrograma'
import { Conexiones, type Conectar } from './Conexiones'

export function TusConexiones({ alCambiar, compacto = false }: { alCambiar?(): void; compacto?: boolean }) {
  const [claves, setClaves] = useState<ProviderView[]>([])
  const cargar = useCallback(() => { void bridge.providers().then((p) => setClaves(p.filter((x) => !x.local))).catch(() => {}) }, [])
  useEffect(cargar, [cargar])
  const conectar: Conectar = (d, alTerminar) => {
    if (d.via === 'programa') return <ConectarPrograma motores={d.motores} proveedor={d.proveedor} nombre={d.nombre} alTerminar={alTerminar} />
    const p = claves.find((x) => x.id === d.clave)
    if (!p) return <p className="m-0 text-[13px] text-texto-3">Esta clave se pega en Ajustes, en «Tus claves».</p>
    return (
      <div className="grid gap-2">
        {NOTA_CLAVE[p.id] && <p className="m-0 text-[12.5px] text-texto-3">{NOTA_CLAVE[p.id]}</p>}
        <Clave p={p} sangria={false} onCambio={() => { cargar(); alTerminar() }} />
        {p.claveEn && <a href={p.claveEn} target="_blank" rel="noreferrer" className="justify-self-start text-[12.5px] text-acento underline underline-offset-4">Conseguir una clave</a>}
      </div>
    )
  }
  return <Conexiones conectar={conectar} compacto={compacto} {...(alCambiar ? { alCambiar } : {})} />
}
