// Laboratorio › ?pieza=cuenta (con &tema=dia para el día): Ajustes › Cuenta en todos sus estados a la vez, con datos de
// ejemplo (ninguno es de nadie), y arriba Esme Dev al lado de tu Esme: la hora azul quieta y su sello.
import type { Canal, EstadoActualizar, InfoEdicion, VistaCuenta } from '../lib/faro'
import { TarjetaCuenta, TarjetaVersiones } from '../paginas/TuCuenta'
import { MarcaEdicion } from '../shell/MarcaEdicion'
import { Paisaje } from '../shell/Paisaje'

const AHORA = Date.now()
const FARO = 'https://faro.ejemplo.com'
const CONECTAR = `${FARO}/conectar?codigo=BCDF-GHJK`
const AUTORIZAR = `${FARO}/autorizar?client_id=esme-escritorio&request_uri=urn%3Aietf%3Aparams%3Aoauth%3Arequest_uri%3A0123456789abcdefghijklmnopqrstuvwxyzABCDEFG`
const ANA = { id: 'u_1', correo: 'ana@ejemplo.com', nombre: 'Ana Ruiz', avatar: null, papel: 'probador', plan: 'gratis', canales: [], sesion: 's_1' } as const
const CUENTAS: { titulo: string; v: VistaCuenta; abierto?: boolean }[] = [
  { titulo: 'Sin Faro', v: { estado: 'sin-faro' } },
  { titulo: 'Fuera', v: { estado: 'fuera', faro: FARO } },
  { titulo: 'Fuera, sin llavero en el sistema', v: { estado: 'fuera', faro: FARO, sinLlavero: true } },
  { titulo: 'Con un clic: el navegador se abrió', v: { estado: 'esperando', via: 'navegador', faro: FARO, url: AUTORIZAR, caduca: AHORA + 9.5 * 60_000 } },
  { titulo: 'Con un clic: no se pudo abrir', v: { estado: 'esperando', via: 'navegador', faro: FARO, url: AUTORIZAR, caduca: AHORA + 9.5 * 60_000 }, abierto: false },
  { titulo: 'Con un código: el navegador se abrió', v: { estado: 'esperando', faro: FARO, codigo: 'BCDF-GHJK', url: CONECTAR, caduca: AHORA + 9.5 * 60_000 } },
  { titulo: 'Con un código: no se pudo abrir', v: { estado: 'esperando', faro: FARO, codigo: 'BCDF-GHJK', url: CONECTAR, caduca: AHORA + 50_000 }, abierto: false },
  { titulo: 'Dentro', v: { estado: 'dentro', faro: FARO, yo: { ...ANA, canales: [] } } },
  { titulo: 'Dentro, sin llavero en el sistema', v: { estado: 'dentro', faro: FARO, yo: { ...ANA, canales: [] }, sinLlavero: true } },
  { titulo: 'Dentro, sin llegar al Faro', v: { estado: 'dentro', faro: FARO, yo: { ...ANA, papel: 'equipo', plan: 'colaborador', canales: [] }, causa: 'sin-red', aviso: 'Ahora no se llega al Faro: lo tuyo sigue funcionando y la cuenta se pone al día cuando vuelva.' } },
  { titulo: 'Se acabó el tiempo', v: { estado: 'fuera', faro: FARO, causa: 'caducado', aviso: 'Pasaron diez minutos sin que lo confirmaras en el navegador: vuelve a pulsar «Entrar».' } },
  { titulo: 'Dijiste que no', v: { estado: 'fuera', faro: FARO, causa: 'denegado', aviso: 'Dijiste que no desde el navegador: este equipo no ha entrado.' } },
  { titulo: 'Saliste antes de que entrara', v: { estado: 'fuera', faro: FARO, causa: 'anulada', aviso: 'La sesión del navegador que lo aprobó se cerró antes de que Esme entrara: vuelve a conectarla.' } },
  { titulo: 'Sesión cerrada desde otro sitio', v: { estado: 'fuera', faro: FARO, causa: 'revocada', aviso: 'Tu sesión se cerró (desde otro sitio, o caducó). Vuelve a entrar.' } },
  { titulo: 'Sesión de otro Faro', v: { estado: 'fuera', faro: FARO, causa: 'otro-faro', aviso: 'Tu sesión es de otro Faro (https://faro.antiguo.com): vuelve a entrar en este.' } },
  { titulo: 'Saliste, pero el Faro no se enteró', v: { estado: 'fuera', faro: FARO, causa: 'no-revocada', aviso: 'Has salido en este equipo, pero el Faro no respondió.' } },
  { titulo: 'El Faro dijo que no', v: { estado: 'fuera', faro: FARO, causa: 'rechazado', aviso: 'Esta cuenta está en pausa: escribe al equipo de Esme.' } },
]
const base = { actual: '0.2.0', canal: 'estable' as Canal, canales: ['estable', 'beta'] as Canal[], comprobado: AHORA - 3 * 3_600_000, instalable: true, web: null as string | null, modo: 'preguntar' as const, forma: 'silenciosa' as const }
const NOTAS = '**Lo nuevo**\n\n- El Taller te avisa al terminar.\n- Entras con tu cuenta desde el navegador.\n- Arreglado: el aviso de cuota decía «temporal».\n\nGracias a quien lo contó con `Contar algo`.'
const v = (titulo: string, e: Partial<EstadoActualizar> & { estado: EstadoActualizar['estado'] }) => ({ titulo, e: { ...base, ...e } as EstadoActualizar })
const VERSIONES = [
  v('Al día', { estado: 'al-dia' }),
  v('Al día, sin versiones para tu sistema', { estado: 'al-dia', nota: 'Aún no hay versiones de Esme para tu sistema.' }),
  v('Buscando', { estado: 'buscando' }),
  v('Hay una nueva', { estado: 'disponible', version: '0.3.0', notas: NOTAS }),
  v('Hay una nueva, pero corre desde el código', { estado: 'disponible', version: '0.3.0', notas: NOTAS, instalable: false }),
  v('Hay una nueva, en un Mac sin firmar', { estado: 'disponible', version: '0.3.0', notas: NOTAS, web: 'Esta Esme de macOS aún no va firmada por Apple, y sin esa firma macOS no deja que se actualice sola. Descarga la nueva desde la web: tus datos se quedan donde están.' }),
  v('Descargando', { estado: 'descargando', version: '0.3.0', porcentaje: 42 }),
  v('Lista para reiniciar', { estado: 'lista', version: '0.3.0', notas: NOTAS, taller: 0 }),
  v('Lista, con el Taller trabajando', { estado: 'lista', version: '0.3.0', notas: NOTAS, taller: 2 }),
  v('Se instalan solas: al día', { estado: 'al-dia', modo: 'sola' }),
  v('Se instalan solas: lista, espera a que no la uses', { estado: 'lista', version: '0.3.0', notas: NOTAS, taller: 0, modo: 'sola' }),
  v('Se instalan solas, con un .deb: pide tu contraseña', { estado: 'lista', version: '0.3.0', notas: NOTAS, taller: 0, modo: 'sola', forma: 'con-permiso' }),
  v('Recién actualizada', { estado: 'al-dia', modo: 'sola', nota: 'Esme se actualizó sola: de la 0.1.1 a la 0.2.0.' }),
  v('Error', { canales: ['estable'], estado: 'error', motivo: 'Tu cuenta no ve el canal beta.' }),
  v('Sin llave de versiones', { canales: ['estable'], estado: 'sin-llave' }),
  v('Sin Faro', { canales: ['estable'], estado: 'sin-faro' }),
  v('Esme Dev', { actual: '0.3.0-dev.20261031.12', canal: 'dev', canales: ['dev'], estado: 'al-dia' }),
]
const DEV: InfoEdicion = { edicion: 'esme-dev', nombre: 'Esme Dev', version: '0.3.0-dev.20261031.12', empaquetada: true }
const NORMAL: InfoEdicion = { edicion: 'esme', nombre: 'Esme', version: '0.2.0', empaquetada: true }

/** Una ventanita de la app sobre su mundo: para ver Esme Dev junto a tu Esme. */
function Ventanita({ tema, dev }: { tema: 'noche' | 'dia'; dev: boolean }) {
  return (
    <figure className="m-0 grid gap-2">
      <figcaption className="text-xs text-texto-3">{dev ? 'Esme Dev: siempre la hora azul, con su sello' : 'Tu Esme: el cielo de tu hora'}</figcaption>
      <div className="relative aspect-[16/10] overflow-hidden rounded-4 border border-linea">
        <Paisaje tema={tema} horaAzul={dev} />
        <div className="absolute inset-x-0 top-0 flex h-10 items-center gap-2 px-3">
          <span className="inline-flex h-7 items-center gap-2 rounded-full border border-linea bg-s1/70 px-3 text-[13px] text-texto backdrop-blur-md">
            <span className="font-display italic">Esme.</span><MarcaEdicion dev={dev} />
          </span>
        </div>
        <div className="ventanal absolute inset-x-0 top-10 bottom-0 grid content-start gap-2 p-5">
          <p className="m-0 text-xs text-texto-3">{dev ? 'esme dev' : 'esme'} · Ajustes › Cuenta</p>
          <p className="m-0 font-display text-[19px] italic text-texto">{dev ? 'Mente de pruebas' : 'Tu mente'}</p>
          <p className="m-0 max-w-[40ch] text-[13px] text-texto-2">{dev ? 'Otra mente, otro puerto y el canal dev: nada de aquí toca tu Esme.' : 'Lo de siempre, con el cielo que hace fuera.'}</p>
        </div>
      </div>
    </figure>
  )
}

export function PiezaCuenta({ tema }: { tema: 'noche' | 'dia' }) {
  const nada = () => {}
  return (
    <div className="h-full overflow-y-auto p-10 max-sm:p-4">
      <div className="mx-auto grid max-w-[1100px] gap-10">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-6">
          <Ventanita tema={tema} dev={false} />
          <Ventanita tema={tema} dev />
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-4">
          {CUENTAS.map((c) => (
            <figure key={c.titulo} className="m-0 grid content-start gap-2">
              <figcaption className="text-xs text-texto-3">{c.titulo}</figcaption>
              <section className="hoja grid gap-3 rounded-4 border border-linea p-6 max-sm:p-5"><TarjetaCuenta cuenta={c.v} abierto={c.abierto ?? true} onEntrar={nada} onCodigo={nada} /></section>
            </figure>
          ))}
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-x-6 gap-y-8">
          {VERSIONES.map((x) => (
            <figure key={x.titulo} className="m-0 grid content-start gap-2">
              <figcaption className="text-xs text-texto-3">{x.titulo}</figcaption>
              <TarjetaVersiones e={x.e} edicion={x.titulo === 'Esme Dev' ? DEV : NORMAL} onAccion={nada} onCanal={nada} onModo={nada} />
            </figure>
          ))}
        </div>
      </div>
    </div>
  )
}
