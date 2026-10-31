// Laboratorio › ?pieza=cuenta: Ajustes › Cuenta en todos sus estados a la vez, con datos de ejemplo (ninguno es de
// nadie): fuera, el código que hay que comprobar, dentro, y las versiones (nueva, descargando, lista con el Taller
// trabajando y error), y la marca Dev de Esme Dev.
import type { Canal, EstadoActualizar, InfoEdicion, VistaCuenta } from '../lib/faro'
import { TarjetaCuenta, TarjetaVersiones } from '../paginas/TuCuenta'

const AHORA = Date.now()
const FARO = 'https://faro.ejemplo.com'
const CUENTAS: { titulo: string; v: VistaCuenta; abierto?: boolean }[] = [
  { titulo: 'Sin Faro', v: { estado: 'sin-faro' } },
  { titulo: 'Fuera', v: { estado: 'fuera', faro: FARO } },
  { titulo: 'Esperando (el navegador se abrió)', v: { estado: 'esperando', faro: FARO, codigo: 'BCDF-GHJK', url: `${FARO}/conectar?codigo=BCDF-GHJK`, caduca: AHORA + 9.5 * 60_000 } },
  { titulo: 'Esperando (no se pudo abrir)', v: { estado: 'esperando', faro: FARO, codigo: 'BCDF-GHJK', url: `${FARO}/conectar?codigo=BCDF-GHJK`, caduca: AHORA + 60_000 }, abierto: false },
  { titulo: 'Dentro', v: { estado: 'dentro', faro: FARO, yo: { id: 'u_1', correo: 'ana@ejemplo.com', nombre: 'Ana', avatar: null, papel: 'probador', plan: 'gratis', canales: [], sesion: 's_1' } } },
  { titulo: 'Sesión perdida', v: { estado: 'fuera', faro: FARO, aviso: 'Tu sesión se cerró (desde otro sitio, o caducó). Vuelve a entrar.' } },
]
const base = { actual: '0.2.0', canal: 'estable' as Canal, canales: ['estable', 'beta'] as Canal[], comprobado: AHORA - 3 * 3_600_000, instalable: true }
const NOTAS = '- El Taller avisa al terminar.\n- La cuenta entra por el navegador.\n- Arreglado: el aviso de cuota.'
const VERSIONES: { titulo: string; e: EstadoActualizar }[] = [
  { titulo: 'Al día', e: { ...base, estado: 'al-dia' } as EstadoActualizar },
  { titulo: 'Hay una nueva', e: { ...base, estado: 'disponible', version: '0.3.0', notas: NOTAS } as EstadoActualizar },
  { titulo: 'Descargando', e: { ...base, estado: 'descargando', version: '0.3.0', porcentaje: 42 } as EstadoActualizar },
  { titulo: 'Lista, con el Taller trabajando', e: { ...base, estado: 'lista', version: '0.3.0', notas: NOTAS, taller: 2 } as EstadoActualizar },
  { titulo: 'Error', e: { ...base, canales: ['estable'] as Canal[], estado: 'error', motivo: 'Tu cuenta no ve el canal beta.' } as EstadoActualizar },
  { titulo: 'Esme Dev', e: { ...base, actual: '0.3.0-dev.20261031.12', canal: 'dev' as Canal, canales: ['dev'] as Canal[], estado: 'al-dia' } as EstadoActualizar },
]
const DEV: InfoEdicion = { edicion: 'esme-dev', nombre: 'Esme Dev', version: '0.3.0-dev.20261031.12', empaquetada: true }
const NORMAL: InfoEdicion = { edicion: 'esme', nombre: 'Esme', version: '0.2.0', empaquetada: true }

export function PiezaCuenta() {
  const nada = () => {}
  return (
    <div className="h-full overflow-y-auto p-10 max-sm:p-4">
      <div className="mx-auto grid max-w-[980px] gap-8">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-4">
          {CUENTAS.map((c) => (
            <figure key={c.titulo} className="m-0 grid content-start gap-2">
              <figcaption className="text-xs text-texto-3">{c.titulo}</figcaption>
              <section className="hoja grid gap-3 rounded-4 border border-linea p-6"><TarjetaCuenta cuenta={c.v} abierto={c.abierto ?? true} onEntrar={nada} /></section>
            </figure>
          ))}
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-6">
          {VERSIONES.map((v) => (
            <figure key={v.titulo} className="m-0 grid content-start gap-2">
              <figcaption className="text-xs text-texto-3">{v.titulo}</figcaption>
              <TarjetaVersiones e={v.e} edicion={v.titulo === 'Esme Dev' ? DEV : NORMAL} onAccion={nada} onCanal={nada} />
            </figure>
          ))}
        </div>
      </div>
    </div>
  )
}
