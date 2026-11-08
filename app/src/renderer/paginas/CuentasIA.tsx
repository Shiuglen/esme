// Tus cuentas de IA: qué motores pueden trabajar ahora mismo y, si no, qué hacer: usar lo que ya pagas con el login
// oficial de cada uno. Vive en Ajustes › Motores › Conectados, donde se gestionan los motores. La prueba (sesion-acp.ts → probarCuenta) abre el motor, una sesión vacía y una
// pregunta de una palabra; por eso se lanza a mano. Lo que diga, el relevo automático lo tiene en cuenta.
import { CircleCheck, CircleDashed, CircleSlash, KeyRound, LoaderCircle, Plug } from 'lucide-react'
import { useEffect, useState } from 'react'
import { bridge, type EstadoCuenta, type MotorTaller } from '../lib/bridge'
import { cn } from '../lib/cn'
import { EntrarAgente } from './EntrarAgente'

type Fila = { estado: 'sin-probar' } | { estado: 'probando' } | EstadoCuenta | { estado: 'error'; motivo: string }

const CHIP: Record<Fila['estado'], { texto: string; Icono: typeof CircleCheck; cls: string }> = {
  'sin-probar': { texto: 'sin comprobar', Icono: CircleDashed, cls: 'text-texto-3 border-linea' },
  probando: { texto: 'comprobando…', Icono: LoaderCircle, cls: 'text-texto-2 border-linea' },
  lista: { texto: 'lista', Icono: CircleCheck, cls: 'text-acento border-acento/40' },
  entrar: { texto: 'pide entrar', Icono: KeyRound, cls: 'text-atencion border-atencion/40' },
  'sin-cuota': { texto: 'sin cuota', Icono: CircleSlash, cls: 'text-atencion border-atencion/40' },
  'no-arranca': { texto: 'no arranca', Icono: CircleSlash, cls: 'text-peligro border-peligro/40' },
  error: { texto: 'no se pudo comprobar', Icono: CircleSlash, cls: 'text-peligro border-peligro/40' },
}

/** Una fila: el motor, su estado y lo que puedes hacer. Pura (la usa también el laboratorio). */
export function FilaCuenta({ id, nombre, login, fila, entrar = true }: { id: string; nombre: string; login?: string; fila: Fila; entrar?: boolean }) {
  const chip = CHIP[fila.estado]
  return (
    <li className="grid gap-1.5 border-t border-linea py-3 first:border-t-0">
      <div className="flex items-center gap-2.5">
        <span className="min-w-0 flex-1 truncate text-[14px] text-texto">{nombre}</span>
        <span className={cn('inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11.5px]', chip.cls)}>
          <chip.Icono className={cn('size-3.5', fila.estado === 'probando' && 'animate-spin')} strokeWidth={1.75} aria-hidden />{chip.texto}
        </span>
      </div>
      {fila.estado === 'lista' && <p className="m-0 text-[12.5px] text-texto-3">Respondió en {(fila.ms / 1000).toFixed(1)} s{fila.modelo ? <> con <code className="rounded-1 bg-s2 px-1 font-mono text-[11.5px]">{fila.modelo}</code>: su cuenta gratis estaba agotada y sigue con la tuya de otro proveedor</> : ''}. Puede trabajar.</p>}
      {fila.estado === 'sin-cuota' && <p className="m-0 text-[12.5px] text-texto-2">Su parte gratis o su saldo se agotó. Vuelve a probar más tarde, o entra en otro motor: el relevo salta solo al que esté listo.</p>}
      {(fila.estado === 'no-arranca' || fila.estado === 'error') && <p className="m-0 text-[12.5px] text-texto-3">{fila.motivo.slice(0, 160)}</p>}
      {fila.estado === 'entrar' && (
        <div className="grid gap-1.5">
          {login && <p className="m-0 text-[12.5px] text-texto-2">{login.split('`').map((p, k) => (k % 2 ? <code key={k} className="rounded-1 bg-s2 px-1.5 py-0.5 font-mono text-[12px] text-texto">{p}</code> : p))}</p>}
          {entrar && fila.metodos.some((m) => !m.terminal) && <EntrarAgente motor={id} nombre={nombre} />}
        </div>
      )}
    </li>
  )
}

export function CuentasIA() {
  const [motores, setMotores] = useState<MotorTaller[]>([])
  const [filas, setFilas] = useState<Record<string, Fila>>({})
  const [probando, setProbando] = useState(false)
  useEffect(() => { void bridge.taller.motores().then((ms) => setMotores(ms.filter((m) => m.instalado))).catch(() => {}) }, [])
  const comprobar = async () => {
    setProbando(true)
    for (const m of motores) {
      setFilas((f) => ({ ...f, [m.id]: { estado: 'probando' } }))
      const r = await bridge.taller.probarCuenta(m.id).catch((e: unknown) => ({ ok: false as const, error: String(e) }))
      setFilas((f) => ({ ...f, [m.id]: r.ok ? r.cuenta : { estado: 'error', motivo: r.error } }))
    }
    setProbando(false)
  }
  if (!motores.length) return null
  const listos = motores.filter((m) => filas[m.id]?.estado === 'lista').length
  const probados = motores.filter((m) => filas[m.id] && filas[m.id].estado !== 'probando').length
  return (
    <section aria-label="Tus cuentas de IA" className="rounded-4 border border-linea bg-s1/40 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <Plug className="size-4 text-acento" strokeWidth={1.75} aria-hidden />
        <h3 className="m-0 flex-1 text-[16px] font-medium text-texto">Tus cuentas</h3>
        <button type="button" onClick={() => void comprobar()} disabled={probando}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-acento px-3.5 text-[13px] font-medium text-sobre-acento disabled:opacity-50">
          {probando ? 'Comprobando…' : 'Comprobar'}
        </button>
      </div>
      <p className="m-0 mt-1.5 text-[13px] text-texto-3">
        {probados ? `Listos: ${listos} de ${motores.length}. ` : ''}Qué motores pueden trabajar ahora mismo. Con uno basta; con varios, si uno se agota, el siguiente sigue solo con tu trabajo. Cada prueba gasta una palabra de su cuota.
      </p>
      <ul className="m-0 mt-2 list-none p-0">
        {motores.map((m) => <FilaCuenta key={m.id} id={m.id} nombre={m.nombre} login={m.login} fila={filas[m.id] ?? { estado: 'sin-probar' }} />)}
      </ul>
    </section>
  )
}
