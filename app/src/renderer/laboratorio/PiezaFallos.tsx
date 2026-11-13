// Laboratorio › ?pieza=fallos (con &tema=dia para el día): Ajustes › Sistema › Informe de fallos en sus estados, con
// datos de ejemplo (ninguno es de nadie), y la pregunta que sale la primera vez que algo falla.
import { useState } from 'react'
import type { VistaFallos } from '../../main/fallos/servicio'
import { InformeFallosVista, PreguntaFallos } from '../paginas/InformeFallos'

const AHORA = Date.parse('2026-11-13T08:00:00.000Z')
const hace = (min: number) => new Date(AHORA - min * 60_000).toISOString()
const FALLOS: VistaFallos['fallos'] = [
  { huella: '3f9a1c0b7e2d4a61', proceso: 'cerebro', tipo: 'salida', mensaje: "la memoria se cerró (código 1): ModuleNotFoundError: No module named 'lancedb'", veces: 3, ultima: hace(4), version: '0.2.0', enviado: false },
  { huella: 'a81b22c9d07f5e13', proceso: 'ventana', tipo: 'excepcion', mensaje: "TypeError: Cannot read properties of undefined (reading 'tareas')", veces: 12, ultima: hace(38), version: '0.2.0', enviado: false },
  { huella: '0c5d7e9f1a2b3c4d', proceso: 'principal', tipo: 'promesa', mensaje: 'Error: ENOENT: no such file or directory, open ~/proyectos/web/package.json', veces: 1, ultima: hace(60 * 26), version: '0.1.1', enviado: true },
]
const CUERPO = JSON.stringify({
  formato: 'esme-fallos/1', producto: 'esme', version: '0.2.0', sistema: 'linux-x64',
  fallos: [
    { huella: '3f9a1c0b7e2d4a61', proceso: 'cerebro', tipo: 'salida', mensaje: FALLOS[0].mensaje, pila: 'Traceback (most recent call last):\n  File "daimon/cli.py", line 88, in main\n  File "daimon/serve.py", line 12, in serve\nModuleNotFoundError: No module named \'lancedb\'', veces: 3, primera: hace(90), ultima: hace(4), tras_actualizar: true },
    { huella: 'a81b22c9d07f5e13', proceso: 'ventana', tipo: 'excepcion', mensaje: FALLOS[1].mensaje, pila: "TypeError: Cannot read properties of undefined (reading 'tareas')\n    at Inicio (out/renderer/assets/index-#.js:412)\n    at renderWithHooks (out/renderer/assets/index-#.js:88)", veces: 12, primera: hace(120), ultima: hace(38), tras_actualizar: true },
  ],
}, null, 2)

const CON_FALLOS: VistaFallos = { modo: 'preguntar', fallos: FALLOS, pendientes: 2, cuerpo: CUERPO, avisar: false, faro: true, ultimoEnvio: null }
const CASOS: { titulo: string; v: VistaFallos }[] = [
  { titulo: 'Con fallos sin enviar', v: CON_FALLOS },
  { titulo: 'El envío no llegó', v: { ...CON_FALLOS, modo: 'siempre', ultimoEnvio: { cuando: hace(1), ok: false, motivo: 'No se llega al Faro: los fallos siguen aquí y se envían más tarde.' } } },
  { titulo: 'Nada ha fallado', v: { modo: 'preguntar', fallos: [], pendientes: 0, cuerpo: '', avisar: false, faro: true, ultimoEnvio: null } },
]

export function PiezaFallos() {
  const [modos, setModos] = useState<Record<number, VistaFallos['modo']>>({})
  return (
    <div className="h-full overflow-y-auto bg-fondo">
      <div className="mx-auto grid max-w-[896px] gap-10 px-8 py-10">
        {CASOS.map((c, i) => (
          <div key={c.titulo} className="grid gap-2">
            <span className="px-1 text-[11.5px] text-texto-3">{c.titulo}</span>
            <InformeFallosVista v={{ ...c.v, modo: modos[i] ?? c.v.modo }} ahora={AHORA} onEnviar={() => {}} onModo={(m) => setModos((x) => ({ ...x, [i]: m }))} onBorrar={() => {}} onCarpeta={() => {}} />
          </div>
        ))}
        <div className="grid gap-2">
          <span className="px-1 text-[11.5px] text-texto-3">La pregunta, la primera vez que algo falla</span>
          <PreguntaFallos onVer={() => {}} onSiempre={() => {}} onNo={() => {}} />
        </div>
      </div>
    </div>
  )
}
