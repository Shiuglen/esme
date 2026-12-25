// Laboratorio (solo desarrollo; no entra en la build: electron.vite.config solo empaqueta index.html).
// Pinta piezas de Esme sueltas en un navegador que sí recibe fotogramas: la ventana de Electron, si está tapada en el
// escritorio, no los recibe (Wayland no manda frame callbacks a superficies ocultas) y el lienzo y las animaciones no avanzan.
// Datos: si existe ./datos/atlas.json (copia de data/mente_v2/atlas.json, ignorada por git) usa tu mente real;
// si no, una mente sintética. Uso: http://localhost:5173/laboratorio.html?tema=dia  ·  ?pieza=taller (planta y sellos)
import '@fontsource-variable/funnel-sans'
import '@fontsource-variable/jetbrains-mono'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Atlas } from '../lib/brain'
import type { ConsejoTarea, Curva, TareaTaller } from '../lib/bridge'
import { Chispa } from '../marca/ChispaVista'
import { FirmaMente, Sello } from '../marca/SelloVista'
import { Bicho, SerCasa } from '../marca/SerVista'
import { firmaDe, giroSello } from '../marca/sello'
import { Escena } from '../taller/Escena'
import { CurvaTaller } from '../paginas/CurvaTaller'
import { AdondeSeFue } from '../paginas/PesoUso'
import { GraficaDias } from '../uso/Graficas'
import { etiqueta, proveedorDe } from '../../main/motores/proveedor-persona'
import { Oficios } from '../taller/Oficios'
import { Bienvenida } from '../paginas/Bienvenida'
import { PiezaCuenta } from './PiezaCuenta'
import { PiezaFallos } from './PiezaFallos'
import { PiezaMemoria } from './PiezaMemoria'
import { PiezaPuerta } from './PiezaPuerta'
import { Arena } from '../taller/Arena'
import { PanelFlujo } from '../taller/PanelFlujo'
import { Huecos } from '../taller/Huecos'
import { AvisoRelevo } from '../taller/AvisoRelevo'
import { Item, Seguir, TarjetaError } from '../taller/Detalle'
import { PiezaNoctiluca } from './noctiluca/PiezaNoctiluca'
import { PiezaMundos } from './mundos/PiezaMundos'
import { PiezaAparatos } from './PiezaAparatos'
import { PiezaV1 } from './v1/PiezaV1'
import { PiezaOficio } from './PiezaOficio'
import { PiezaProyectos } from './PiezaProyectos'
import { PiezaLienzo } from './PiezaLienzo'
import { PiezaPersonaje } from './PiezaPersonaje'
import { PiezaPersonajes } from './PiezaPersonajes'
import { PiezaPielesNuevas } from './PiezaPielesNuevas'
import { PiezaTiendaPlantillas } from './PiezaTiendaPlantillas'
import { PiezaTallerPlantilla } from './PiezaTallerPlantilla'
import { PiezaConsejoModelos } from './PiezaConsejoModelos'
import { PiezaPelicula } from './PiezaPelicula'
import { PiezaClaves, PiezaUsoPagina } from './PiezaClaves'
import { PiezaHistorial } from './PiezaHistorial'
import { VistaDesglose } from '../taller/Desglose'
import type { TrazaTarea } from '../lib/bridge'
import type { BarraCascada, Cascada as DatosCascada } from '../../main/taller/traza'
import { salidaDe, type Eleccion } from '../taller/eleccion'
import { PanelConsejo } from '../taller/Consejo'
import { Decision } from '../taller/Revision'
import { LineaUso } from '../taller/UsoMotores'
import { usoPorMotor } from '../taller/uso-motores'
import { FilaCuenta } from '../paginas/CuentasIA'
import { TarjetaRepeticion } from '../taller/Repeticion'
import { FormaPlantilla } from '../taller/NuevaTarea'
import { plantillaDeRepeticion } from '../../main/taller/de-repeticion'
import type { Repeticion } from '../lib/bridge'
import { relevosDeFlujo } from '../../main/taller/flujo'
import { PLANTILLAS_CASA } from '../../main/taller/plantillas-casa'
import { RedNeuronal, type RedHandle } from '../memoria/RedNeuronal'
import { FondoVivo } from '../shell/FondoVivo'
import '../styles/esme.css'

const reales = import.meta.glob<{ atlas: Atlas }>('./datos/atlas.json', { eager: true, import: 'default' })
// La curva real del Taller (la escribe scripts/curva_taller.py): si está, se enseña la de verdad.
const curvas = import.meta.glob<Curva>('./datos/curva.json', { eager: true, import: 'default' })

/** Una mente inventada pero creíble: 6 temas, 360 recuerdos en 20 días, un tercio dichos por una IA. */
function sintetica(): Atlas {
  let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  const temas = ['diseño', 'memoria', 'motores', 'tienda', 'seguridad', 'voz']
  const clusters = temas.map((label, id) => ({ id, label, x: Math.cos(id) * 4, y: Math.sin(id * 1.7) * 3, size: 60 }))
  const hoy = Date.now()
  const points = Array.from({ length: 360 }, (_, i) => {
    const c = clusters[i % 6]
    return { id: `p${i}`, x: c.x + (r() - 0.5) * 2.4, y: c.y + (r() - 0.5) * 2.4, h: r(), cluster: c.id, kind: r() < 0.33 ? 'ai_msg' : 'note', source: 'sintetica',
      ts: new Date(hoy - r() * 20 * 864e5).toISOString(), trust: 0 }
  }).map((p) => ({ ...p, trust: p.kind === 'ai_msg' ? 0.4 : 0.8 }))
  return { points, clusters }
}

// Tareas de muestra para la planta: una de cada estado y dos aprobadas (una recién, para ver el sello estamparse).
function tareasDeMuestra(): TareaTaller[] {
  const ahora = Date.now(), base = { motor: 'opencode', motorNombre: 'OpenCode', titulo: 'muestra', turnos: 2, herramientas: 3, cambios: { ficheros: 2, mas: 8, menos: 1 },
    uso: { entrada: 0, salida: 0 }, copia: { repo: '/tmp/demo', rama: 'esme/x' } }
  const t = (id: string, estado: string, extra: object = {}) => ({ ...base, id, estado, inicio: ahora - 600_000 + id.length * 1000, ...extra }) as unknown as TareaTaller
  return [t('a1', 'trabajando'), t('b22', 'esperando', { permiso: { titulo: 'editar' } }), t('c333', 'lista', { aplicada: { cuando: ahora - 60_000, modo: 'carpeta', ficheros: 2 } }),
    t('d4444', 'lista', { aplicada: { cuando: ahora, modo: 'rama', ficheros: 2 } }), t('e55555', 'error'), t('f666666', 'preparando'), t('g7777777', 'parada')]
}

// La curva del Taller, con los números reales del 20-oct: para verla sin abrir la app.
function PiezaCurva() {
  const real = Object.values(curvas)[0]
  if (real) return <div className="h-full overflow-y-auto p-10"><div className="mx-auto grid max-w-[720px] gap-6"><CurvaTaller curva={real} /></div></div>
  const curva: Curva = {
    tareas: 46,
    estados: { error: 16, lista: 19, parada: 9, trabajando: 2 },
    veredictos: { total: 11, positivos: 7, negativos: 4 },
    porDia: [
      { dia: '2026-10-12', positivos: 1, negativos: 1, aciertos: 0.5 },
      { dia: '2026-10-16', positivos: 0, negativos: 2, aciertos: 0 },
      { dia: '2026-10-17', positivos: 2, negativos: 1, aciertos: 0.667 },
      { dia: '2026-10-18', positivos: 3, negativos: 1, aciertos: 0.75 },
      { dia: '2026-10-20', positivos: 1, negativos: 1, aciertos: 0.5 },
    ],
    porMotor: [
      { motor: 'opencode', tareas: 21, terminadas: 10, error: 3, parada: 8, trabajando: 0, herramientas: 1884, tokens: 2512986, coste: 0, ficheros: 210, veredictos: 8, aciertos: 5, fallos: 1, aciertosPorTarea: 0.238, herramientasPorTarea: 89.7, tokensPorTarea: 119666, costePorTarea: 0 },
      { motor: 'qwen-code', tareas: 22, terminadas: 11, error: 10, parada: 1, trabajando: 0, herramientas: 9, tokens: 0, coste: 0, ficheros: 3, veredictos: 3, aciertos: 2, fallos: 4, aciertosPorTarea: 0.091, herramientasPorTarea: 0.4, tokensPorTarea: 0, costePorTarea: 0 },
    ],
    porGrupo: [
      { grupo: 'arena', tareas: 11, veredictos: 0, aciertos: 0, aciertosPorVeredicto: 0, tokensPorTarea: 118000 },
      { grupo: 'solas', tareas: 35, veredictos: 11, aciertos: 7, aciertosPorVeredicto: 0.636, tokensPorTarea: 121000 },
    ],
    fallos: [
      { mensaje: 'Internal error', veces: 7 },
      { mensaje: 'Authentication required: provider authentication required', veces: 3 },
      { mensaje: 'Internal error: Rate limit exceeded. Please try again later.', veces: 2 },
      { mensaje: 'Internal error: getaddrinfo ETIMEOUT opencode.ai', veces: 2 },
    ],
    costeDelAcierto: { tareas: 7, tokens: 1820000, coste: 0 },
  }
  return (
    <div className="h-full overflow-y-auto p-10">
      <div className="mx-auto grid max-w-[720px] gap-6"><CurvaTaller curva={curva} /></div>
    </div>
  )
}


// Los oficios del equipo: los roles que se pueden repartir en una arena.
function PiezaOficios() {
  const roles = [
    { id: 'constructor', nombre: 'Constructor', instruccion: 'Eres quien construye. Haz el encargo entero y deja el código limpio.' },
    { id: 'revisor', nombre: 'Revisor', instruccion: 'Eres quien revisa. No rehaces el trabajo: lo miras con ojo crítico.' },
    { id: 'probador', nombre: 'Probador', instruccion: 'Eres quien prueba. Escribe o ejecuta las pruebas del encargo.' },
    { id: 'explorador', nombre: 'Explorador', instruccion: 'Eres quien explora. Antes de tocar nada, entérate de cómo está hecho.' },
  ]
  const [elegidos, setElegidos] = useState<string[]>(['constructor', 'revisor'])
  return (
    <div className="h-full overflow-y-auto p-10">
      <div className="mx-auto grid max-w-[720px] gap-6">
        <div className="vidrio aurora-foco rounded-4 border p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Oficios roles={roles} elegidos={elegidos} onCambiar={setElegidos} />
          </div>
        </div>
      </div>
    </div>
  )
}


// La arena con oficios: dos rivales, cada uno con su papel, y los ficheros que tocó cada uno.
/** Los flujos de casa tal como los verá «Nueva tarea»: un relevo por paso con su oficio (los datos y la
 *  lógica son los de verdad: plantillas-casa.ts + flujo.ts), y uno de seis pasos que no cabe. */
function PiezaFlujo() {
  const roles = [{ id: 'constructor', nombre: 'Constructor' }, { id: 'revisor', nombre: 'Revisor' }, { id: 'probador', nombre: 'Probador' },
    { id: 'explorador', nombre: 'Explorador' }, { id: 'espejo', nombre: 'Espejo' }]
  const ids = roles.map((r) => r.id)
  const flujos = PLANTILLAS_CASA.filter((p) => p.categoria === 'Flujo')
  const largo = ['Explorar el proyecto', 'Construir la base', 'Construir la interfaz', 'Probar en Android', 'Probar en la web', 'Revisar el conjunto']
  return (
    <div className="h-full overflow-y-auto p-10">
      <div className="mx-auto grid max-w-[720px] gap-6">
        {[...flujos.map((f) => ({ id: f.id, titulo: f.titulo, relevos: relevosDeFlujo({ pasos: f.pasos ?? [], oficios: f.oficios }, ['opencode'], ids) })),
          { id: 'largo', titulo: 'Un flujo de seis pasos (no cabe en un parlamento)', relevos: relevosDeFlujo({ pasos: largo }, ['opencode'], ids) }].map((f) => (
          <div key={f.id} className="vidrio aurora-foco rounded-4 border">
            <p className="m-0 px-4 pt-3.5 pb-2.5 text-[14.5px] text-texto">{f.titulo}</p>
            <PanelFlujo relevos={f.relevos} roles={roles} />
          </div>
        ))}
      </div>
    </div>
  )
}

/** Los huecos de verdad: el encargo de una plantilla de casa en el cuadro y sus campos para rellenarlo. */
function PiezaHuecos() {
  const inicial = (id: string) => PLANTILLAS_CASA.find((p) => p.id === id)?.encargo ?? ''
  const [textos, setTextos] = useState(() => ['analisis-datos', 'etl'].map(inicial))
  return (
    <div className="h-full overflow-y-auto p-10">
      <div className="mx-auto grid max-w-[720px] gap-6">
        {textos.map((t, i) => (
          <div key={i} className="vidrio aurora-foco rounded-4 border">
            <textarea value={t} rows={5} aria-label={`Encargo ${i + 1}`} onChange={(e) => setTextos((ts) => ts.map((x, j) => (j === i ? e.target.value : x)))}
              className="block w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[14.5px] leading-[22px] text-texto outline-none" />
            <Huecos texto={t} onTexto={(n) => setTextos((ts) => ts.map((x, j) => (j === i ? n : x)))} />
          </div>
        ))}
      </div>
    </div>
  )
}

/** Lo que repites hecho plantilla: una repetición de verdad (tres encargos que solo cambian en el número) y el
 *  formulario que abre «Guardar como plantilla», ya relleno con el hueco que sale de lo que cambia. */
function PiezaRepite() {
  const encargos = ['Revisa la PR 123 de esme y dime qué falla', 'Revisa la PR 456 de esme y dime qué falla', 'Revisa la PR 789 de esme y dime qué falla']
  const r: Repeticion = { titulo: 'Revisar la PR de esme', veces: 3, terminos: ['revisa', 'pr'], ejemplo: encargos[0], desde: '2026-10-01', hasta: '2026-10-20', motores: ['opencode'], encargos }
  const [abierta, setAbierta] = useState(false)
  return (
    <div className="h-full overflow-y-auto p-10">
      <div className="mx-auto grid max-w-[720px] gap-6">
        <div className="max-w-[340px]"><TarjetaRepeticion r={r} onElegir={() => {}} onPlantilla={() => setAbierta(true)} /></div>
        {abierta && <FormaPlantilla inicial={plantillaDeRepeticion(r)} cats={['Lo que repites']} onGuardada={() => setAbierta(false)} onCerrar={() => setAbierta(false)} />}
      </div>
    </div>
  )
}

/** El relevo automático a la vista: la tarea que se quedó sin cuota, la que siguió y una del medio de la cadena. */
function PiezaRelevo() {
  const [visto, setVisto] = useState('')
  return (
    <div className="h-full overflow-y-auto p-10">
      <div className="mx-auto grid max-w-[720px] gap-4">
        {[{ relevoA: 'qw1' }, { relevoDe: 'oc1' }, { relevoDe: 'oc1', relevoA: 'cl1' }].map((t, i) => (
          <div key={i} className="vidrio rounded-4 border pb-3"><AvisoRelevo t={t} onIrA={setVisto} /></div>
        ))}
        <p className="m-0 text-[12px] text-texto-3">Pulsado: {visto || 'nada'}</p>
      </div>
    </div>
  )
}

/** Steering en caliente: el compositor del detalle con el motor trabajando (corrige sin parar), sin steering y quieto. */
// La tarjeta del error con sus salidas (vuelta 22): tras la cuota sin relevo, a quién pasarle lo hecho; con relevo, nada que
// repetir; la sesión la abres tú; tras una negativa, los que sí pueden. comoSigue sale de salidaDe, la lógica de verdad.
// Las caras de los motores (vuelta 24): cada motor ajeno, su bichito; Esme, su motor propio, la cara de la casa.
function PiezaCaras() {
  const motores = [['esme', 'Esme'], ['opencode', 'OpenCode'], ['qwen-code', 'Qwen Code'], ['gemini', 'Gemini CLI'], ['claude-code', 'Claude Code']]
  return (
    <div className="grid h-full place-items-center p-10">
      <div className="vidrio grid gap-4 rounded-4 border p-6">
        <p className="m-0 flex items-center gap-2 text-[13px] text-texto-2"><SerCasa tamaño={22} vivo /> La casa</p>
        <div className="flex flex-wrap gap-2">
          {motores.map(([id, nombre]) => (
            <span key={id} data-motor={id} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-linea bg-s1/70 px-3 text-[12.5px] text-texto-2">
              <Bicho de={id} tamaño={15} vivo={id === 'esme'} />{nombre}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

// Una cascada creíble y siempre igual (semilla fija): herramientas de un turno real de arreglar un reloj.
function cascadaDeMuestra(total: number, n: number, semilla: number, extra: Partial<DatosCascada> & { fijas?: BarraCascada[] }): DatosCascada {
  let x = semilla
  const azar = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648 }
  const tipos = [['read', 'Leer src/App.tsx'], ['read', 'Leer src/reloj.ts'], ['search', 'Buscar «Date.now» en src'], ['edit', 'Editar src/reloj.ts'],
    ['execute', 'pnpm vitest run reloj'], ['read', 'Leer package.json'], ['edit', 'Editar src/App.test.tsx'], ['fetch', 'Consultar la doc de Intl']]
  const barras: BarraCascada[] = [...(extra.fijas ?? [])]
  let t = 1500
  while (barras.length < n) {
    const [clase, titulo] = tipos[Math.floor(azar() * tipos.length)]
    const ms = clase === 'execute' ? 4000 + azar() * 9000 : clase === 'search' ? 900 + azar() * 2500 : 200 + azar() * 1600
    barras.push({ titulo, clase, desde: Math.round(t), ms: Math.round(ms), estado: 'completed' })
    t += ms + 800 + azar() * (total / n)
    if (t > total - 4000) t = 1500 + azar() * total * 0.8
  }
  const { fijas: _, ...resto } = extra
  return { total, esperas: [], proveedor: [], silencios: [], omitidas: 0, ...resto, barras: barras.sort((a, b) => a.desde - b.desde) }
}

// El desglose de una tarea (vuelta 23): en qué se fue el tiempo, su cascada, sus herramientas y sus turnos.
function PiezaDesglose() {
  const conHora: TrazaTarea = {
    conHoras: true,
    tiempo: { modelo: 382_000, herramientas: 151_000, espera: 60_000, proveedor: 18_000 },
    silencio: { ms: 150_000, despues: '«Leer src/App.tsx»' },
    porClase: [{ clase: 'execute', veces: 23, fallidas: 2, ms: 98_000 }, { clase: 'edit', veces: 14, fallidas: 0, ms: 9_000 },
      { clase: 'read', veces: 31, fallidas: 0, ms: 12_000 }, { clase: 'search', veces: 6, fallidas: 0, ms: 32_000 }],
    lentas: [{ titulo: 'pnpm test', clase: 'execute', ms: 64_000 }, { titulo: 'Buscar «useEffect» en src', clase: 'search', ms: 21_000 }, { titulo: 'pnpm build', clase: 'execute', ms: 19_000 }],
    fallidas: [{ titulo: 'pnpm test', clase: 'execute', detalle: 'FAIL src/App.test.tsx > el reloj marca la hora\nAssertionError: expected "12:00" to be "12:01"' },
      { titulo: 'pnpm lint', clase: 'execute', detalle: 'src/App.tsx:14:3  error  React Hook useEffect has a missing dependency' }],
    turnos: [
      { n: 1, pedido: 'Arregla el reloj de la cabecera: va un minuto tarde', ms: 412_000, motivo: 'end_turn', error: null, herramientas: 52, fallidas: 2, tokens: { entrada: 184_000, salida: 9_200, pensamiento: 3_100 }, tiempo: null,
        cascada: cascadaDeMuestra(412_000, 52, 7, { esperas: [[120_000, 180_000]], proveedor: [[60_000, 78_000]], silencios: [[200_000, 350_000]], fijas: [
          { titulo: 'pnpm test', clase: 'execute', desde: 118_000, ms: 126_000, estado: 'failed', detalle: 'FAIL src/App.test.tsx > el reloj marca la hora\nAssertionError: expected "12:00" to be "12:01"' },
          { titulo: 'pnpm lint', clase: 'execute', desde: 382_000, ms: 9_000, estado: 'failed', detalle: 'src/App.tsx:14:3  error  React Hook useEffect has a missing dependency' }] }) },
      { n: 2, pedido: 'Ahora que el test pase también en CI', ms: 199_000, motivo: 'end_turn', error: null, herramientas: 22, fallidas: 0, tokens: { entrada: 61_000, salida: 2_400, pensamiento: 900 }, tiempo: null,
        cascada: cascadaDeMuestra(199_000, 22, 42, { esperas: [[24_000, 39_000]], fijas: [
          { titulo: 'pnpm test --run', clase: 'execute', desde: 24_000, ms: 64_000, estado: 'completed' }] }) },
    ],
  }
  const deAntes: TrazaTarea = {
    conHoras: false, tiempo: null, silencio: null, lentas: [],
    porClase: [{ clase: 'execute', veces: 214, fallidas: 3, ms: null }, { clase: 'edit', veces: 199, fallidas: 0, ms: null }, { clase: 'read', veces: 110, fallidas: 0, ms: null }],
    fallidas: [{ titulo: 'npm run build', clase: 'execute', detalle: 'exit 2' }, { titulo: 'npm test', clase: 'execute', detalle: '3 failed, 41 passed' },
      { titulo: 'npm run lint', clase: 'execute' }],
    turnos: Array.from({ length: 15 }, (_, i) => ({ n: i + 1, pedido: `Encargo número ${i + 1}`, ms: 60_000 * (i + 1), motivo: i === 9 ? null : 'end_turn',
      error: i === 9 ? 'Internal error' : null, herramientas: 40, fallidas: i === 3 ? 1 : 0, tokens: null, tiempo: null, cascada: null })),
  }
  return (
    <div className="h-full overflow-y-auto p-10">
      <div className="mx-auto grid max-w-[720px] gap-6">
        {[{ titulo: 'Con hora: en qué se fue el tiempo', traza: conHora }, { titulo: 'Una tarea de antes, sin hora', traza: deAntes }].map((c) => (
          <section key={c.titulo} aria-label={c.titulo} className="vidrio rounded-4 border">
            <p className="m-0 px-4 pt-3 text-[12px] text-texto-3">{c.titulo}</p>
            <VistaDesglose traza={c.traza} />
          </section>
        ))}
      </div>
    </div>
  )
}

function PiezaError() {
  const [ultimo, setUltimo] = useState('')
  const AGOTADO = 'Internal error: Free usage limit reached. Subscribe to OpenCode Go to keep going: https://opencode.ai/go'
  const tarea = (error: string, extra: Partial<TareaTaller> = {}) => ({ id: 'lab', titulo: 'Web de presentación', motor: 'opencode', modelo: 'opencode/ling-free',
    motorNombre: 'OpenCode', estado: 'error', error, ...extra }) as unknown as TareaTaller
  const eleccion = (motor: string, motorNombre: string, modelo: string, modeloNombre: string, aciertos: number, total: number): Eleccion =>
    ({ motor, motorNombre, modelo, modeloNombre, gratis: true, aciertos, total, fallos: 0, motivo: `Acertó ${aciertos} de ${total}` })
  const pueden = [eleccion('qwen', 'Qwen Code', 'qwen3-coder', 'Qwen3 Coder', 18, 20), eleccion('gemini', 'Gemini CLI', 'gemini-2.5-flash', 'Gemini 2.5 Flash', 4, 6)]
  return (
    <div className="h-full overflow-y-auto p-10">
      <div className="mx-auto grid max-w-[720px] gap-6">
        {[
          { titulo: 'Sin cuota y el relevo no pudo seguir: pásale lo hecho a otro', t: tarea(AGOTADO) },
          { titulo: 'Sin cuota, pero el relevo ya siguió: nada que repetir', t: tarea(AGOTADO, { relevoA: 'otra' }) },
          { titulo: 'Necesita que entres en tu cuenta', t: tarea('Please run /login', { motorNombre: 'Claude', motor: 'claude' }) },
          { titulo: 'Se negó: los que sí pueden, desde cero', t: tarea('OpenCode se negó a hacer el encargo') },
        ].map((c) => {
          const salida = salidaDe(c.t, new Map())
          return (
            <section key={c.titulo} aria-label={c.titulo} className="vidrio rounded-4 border pb-3">
              <p className="m-0 px-4 pt-3 text-[12px] text-texto-3">{c.titulo}</p>
              <AvisoRelevo t={c.t} onIrA={(id) => setUltimo(`ir a ${id}`)} />
              <TarjetaError t={c.t} login="claude /login" onTerminal={() => setUltimo('abrir una terminal')}
                pueden={salida ? pueden : []} comoSigue={salida?.como} onElegir={(e) => setUltimo(`${salida?.como}: ${e.motorNombre} · ${e.modeloNombre}`)} />
            </section>
          )
        })}
        <p className="m-0 text-[12px] text-texto-3">Último: {ultimo || 'nada'}</p>
      </div>
    </div>
  )
}

/** Cómo se leen los reintentos en la línea del Detalle: las esperas dicen qué esperan; los de 0 ms, el cambio que hicieron. */
function PiezaReintentos() {
  const casos: [number, string][] = [
    [20000, 'Rate limit exceeded'],
    [4000, 'La sesión del motor está cerrada · abro sesión nueva'],
    [8000, 'Internal error'],
    [0, 'Rate limit exceeded · paso a openrouter/moonshotai/kimi-k2:free'],
    [0, 'Free usage limit reached. Subscribe to OpenCode Go · sigo con otra cuenta: openrouter/qwen/qwen3-coder:free'],
    [0, 'Bucle: repites la misma llamada (leer) 5 veces seguidas · paso a cerebras/llama3.1-8b#gratis'],
    [0, 'Free usage limit reached · sigue Gemini CLI (automático)'],
  ]
  return (
    <div className="h-full overflow-y-auto p-10">
      <section aria-label="Reintentos" className="vidrio mx-auto grid max-w-[720px] gap-4 rounded-4 border p-5">
        {casos.map(([ms, motivo], n) => <Item key={n} i={{ tipo: 'reintento', clave: `r${n}`, ms, motivo }} />)}
      </section>
    </div>
  )
}

function PiezaCorregir() {
  const [ultimo, setUltimo] = useState('')
  const tarea = (estado: string) => ({ id: 'lab', titulo: 'Web de presentación', motorNombre: 'Gemini CLI', estado }) as unknown as TareaTaller
  const anota = (q: string) => { setUltimo(q); return Promise.resolve(true) }
  return (
    <div className="h-full overflow-y-auto p-10">
      <div className="mx-auto grid max-w-[720px] gap-6">
        {[
          { titulo: 'Trabajando, con steering: corrige sin parar', t: tarea('trabajando'), corrige: true },
          { titulo: 'Trabajando, sin steering (otros usos del detalle)', t: tarea('trabajando'), corrige: false },
          { titulo: 'Lista: pídele algo más', t: tarea('lista'), corrige: false },
        ].map((c) => (
          <section key={c.titulo} aria-label={c.titulo} className="vidrio rounded-4 border pt-3">
            <p className="m-0 px-4 pb-2 text-[12px] text-texto-3">{c.titulo}</p>
            <Seguir t={c.t} onSeguir={(q) => anota(`seguir: ${q}`)} {...(c.corrige ? { onCorregir: (q: string) => anota(`corregir: ${q}`) } : {})} />
          </section>
        ))}
        <p className="m-0 text-[12px] text-texto-3">Último envío: {ultimo || 'nada'}</p>
      </div>
    </div>
  )
}

/** El consejo antes de aplicar: el panel en cada estado y la barra de decisión real (bloqueado → «Aplicar de todos modos»). */
function PiezaConsejo() {
  const [ultimo, setUltimo] = useState('')
  const rv = (motorNombre: string, veredicto: 'aprueba' | 'bloquea' | 'duda', motivo = '') => ({ motor: motorNombre.toLowerCase(), motorNombre, veredicto, motivo })
  const estados: ConsejoTarea[] = [
    { estado: 'revisando', revisiones: [], frase: 'Revisan Qwen Code, Gemini CLI, OpenCode…', cuando: 0 },
    { estado: 'aprobado', revisiones: [rv('Qwen Code', 'aprueba'), rv('Gemini CLI', 'aprueba'), rv('OpenCode', 'duda', 'no respondió a tiempo')], frase: 'El consejo lo aprueba (2 de 3).', cuando: 0 },
    { estado: 'bloqueado', revisiones: [rv('Qwen Code', 'aprueba'), rv('Gemini CLI', 'bloquea', 'rompe el login'), rv('OpenCode', 'aprueba')], frase: 'El consejo lo bloquea: Gemini CLI («rompe el login»).', cuando: 0 },
    { estado: 'sin-consenso', revisiones: [rv('Qwen Code', 'aprueba'), rv('Gemini CLI', 'duda', 'no dio un veredicto claro')], frase: 'Sin consenso: aprueban 1 de 2; el resto duda o no respondió.', cuando: 0 },
  ]
  const tarea = (consejo?: ConsejoTarea) => ({ id: 'lab', titulo: 'Web de presentación', motorNombre: 'Claude', estado: 'lista', carpeta: '/home/tu/web',
    copia: { repo: '/home/tu/web', rama: 'esme/lab' }, ...(consejo ? { consejo } : {}) }) as unknown as TareaTaller
  const clic = (q: string) => async () => { setUltimo(q); return true }
  const acciones = { onAplicar: clic('aplicar'), onAplicarIgual: clic('aplicar de todos modos'), onConsejo: clic('pedir consejo'),
    onDeshacer: clic('deshacer'), onGuardarRama: clic('rama'), onExportar: clic('exportar'), onAbrir: () => {}, onVolverTurno: clic('volver') }
  return (
    <div className="h-full overflow-y-auto p-10">
      <div className="mx-auto grid max-w-[760px] gap-6">
        {[undefined, ...estados].map((c, i) => (
          <section key={i} aria-label={c?.estado ?? 'sin pedir'} className="vidrio rounded-4 border pt-3">
            {c && <PanelConsejo consejo={c} />}
            <Decision t={tarea(c)} ficheros={3} acciones={acciones} />
          </section>
        ))}
        <p className="m-0 text-[12px] text-texto-3">Último clic: {ultimo || 'nada'}</p>
      </div>
    </div>
  )
}

/** El uso por motor donde eliges motor: Automático (orden del relevo), un motor elegido, sin relevo posible y sin historia. */
// «Adónde se fue» en la página de Uso: una tarea larga que relee cada vez más, otra corta, un motor que no
// cuenta su caché y un proveedor de pago. `?caso=sin` enseña el caso sin ningún dato de relectura.
function PiezaPeso() {
  const sin = new URLSearchParams(location.search).get('caso') === 'sin'
  const suma = (ts: { releer: number; nuevo: number; cache: number; respuesta: number }[]) => ts.reduce((s, t) => ({ releer: s.releer + t.releer, nuevo: s.nuevo + t.nuevo, cache: s.cache + t.cache, respuesta: s.respuesta + t.respuesta }), { releer: 0, nuevo: 0, cache: 0, respuesta: 0 })
  const peso = (p: { releer: number; nuevo: number; cache: number; respuesta: number }) => p.releer + p.nuevo + p.cache + p.respuesta
  // la bola de nieve: cada turno relee todo lo anterior
  const larga = Array.from({ length: 14 }, (_, i) => ({ releer: sin ? 0 : 9_000 + i * i * 2_300 + (i % 3) * 4_000, nuevo: 6_000 + ((i * 7) % 5) * 2_500 + (sin ? i * i * 2_000 : 0), cache: sin ? 0 : 3_000 + (i % 4) * 1_800, respuesta: 5_000 + ((i * 3) % 4) * 2_200 }))
  const corta = [{ releer: sin ? 0 : 4_000, nuevo: 22_000, cache: sin ? 0 : 9_000, respuesta: 12_000 }, { releer: sin ? 0 : 31_000, nuevo: 5_000, cache: sin ? 0 : 2_500, respuesta: 9_000 }, { releer: sin ? 0 : 38_000, nuevo: 3_000, cache: sin ? 0 : 1_200, respuesta: 6_500 }]
  const muda = [{ releer: 0, nuevo: 61_000, cache: 0, respuesta: 14_000 }, { releer: 0, nuevo: 96_000, cache: 0, respuesta: 11_000 }]
  const una = [{ releer: sin ? 0 : 52_000, nuevo: 8_000, cache: sin ? 0 : 6_000, respuesta: 21_000 }]
  // la mochila: las llamadas al modelo y lo que leyó la primera antes de trabajar; lo releído, en fichas, es diez veces su peso
  // cada fila dice el proveedor como lo ve la persona: el motor que Esme lanzó se queda dentro
  const tarea = (tarea: string, titulo: string, motor: string, modelo: string, porTurno: typeof larga, conCache: boolean, costeUSD = 0, llamadas = 0) => { const p = suma(porTurno)
    return { tarea, titulo, motor, quien: proveedorDe(motor, modelo), proveedor: etiqueta(proveedorDe(motor, modelo)), corto: proveedorDe(motor, modelo).nombre, turnos: porTurno.length, porTurno, ...p, peso: peso(p), conCache: conCache && !sin, costeUSD, ...(llamadas && !sin ? { llamadas, base: 61_384, releidas: p.releer * 10 } : {}) } }
  const porTarea = [
    tarea('t1', 'Migra el panel de facturas a la tabla nueva y arregla los filtros', 'claude-code', 'default', larga, true, 0, 212),
    tarea('t2', 'Añade la exportación a CSV', 'claude-code', 'default', corta, true, 0, 9),
    tarea('t3', 'Traduce los textos de ajustes', 'qwen', 'coder-model', muda, false),
    tarea('t4', 'Explica por qué falla el arranque en Windows', 'esme', 'Claude Sonnet 5.5 · OpenRouter', una, true, 0.84),
  ]
  const prov = (ts: typeof porTarea, llamadas: number) => { const p = suma(ts), q = ts[0].quien
    return { proveedor: q.id, nombre: etiqueta(q), corto: q.nombre, llamadas, ...p, peso: peso(p), conCache: ts.some((t) => t.conCache), costeUSD: ts.reduce((s, t) => s + t.costeUSD, 0) } }
  const porProveedor = [prov([porTarea[0], porTarea[1]], 17), prov([porTarea[2]], 2), prov([porTarea[3]], 1)]
  const total = suma(porTarea)
  // los últimos 30 días, con huecos: la gráfica de días de Uso, en tokens y en dólares
  const dias = Array.from({ length: 30 }, (_, i) => { const quieto = i % 7 === 5 || i % 11 === 3, tokens = quieto ? 0 : 180_000 + ((i * 37) % 9) * 140_000 + (i === 22 ? 2_100_000 : 0)
    return { dia: new Date(Date.UTC(2026, 9, 14 + i)).toISOString().slice(0, 10), tokens, costeUSD: tokens * 0.0000031 } })
  return (
    <div className="h-full overflow-y-auto p-10"><div className="mx-auto grid max-w-[1080px] gap-6">
      <AdondeSeFue uso={{ ...total, peso: peso(total), porProveedor, porTarea }} />
      <div className="grid grid-cols-2 gap-4 max-[1000px]:grid-cols-1">
        {[false, true].map((conGasto) => (
          <section key={String(conGasto)} className="grid content-start gap-3 rounded-3 vidrio halo border p-4">
            <div className="flex items-center justify-between gap-3"><h2 className="m-0 text-[15px] font-semibold">{conGasto ? 'Tu día más caro: 5 de noviembre, $8,74' : 'Tu día de más trabajo: 5 de noviembre, 2,8 M tokens'}</h2><span className="text-xs text-texto-3">{conGasto ? 'USD por día' : 'tokens por día'} · 30 días</span></div>
            <GraficaDias dias={dias.map((d) => (conGasto ? d : { ...d, costeUSD: 0 }))} conGasto={conGasto} />
          </section>
        ))}
      </div>
    </div></div>
  )
}

function PiezaUso() {
  const ms = [{ id: 'qwen', nombre: 'Qwen Code', cumplimiento: 'permitido' }, { id: 'gemini', nombre: 'Gemini CLI', cumplimiento: 'permitido' },
    { id: 'opencode', nombre: 'OpenCode', cumplimiento: 'permitido' }, { id: 'claude', nombre: 'Claude', cumplimiento: 'requiere-aprobacion' }]
  const fila = (motor: string, veredictos: number, aciertos: number, tokens: number, coste: number, error = 0) => ({ motor, veredictos, aciertos, tareas: veredictos + error, error, fallos: error, tokens, coste })
  const historia = [fila('qwen', 20, 18, 412_000, 0.031, 2), fila('gemini', 6, 4, 88_500, 0), fila('opencode', 0, 0, 3_200, 0, 1)]
  const usos = usoPorMotor(ms, historia)
  const soloQwen = usoPorMotor(ms, historia, new Map([['gemini', 'Inicia sesión en Gemini CLI'], ['opencode', 'Se quedó mudo la última vez']]))
  const casos: { titulo: string; usos: ReturnType<typeof usoPorMotor>; elegido: string | null }[] = [
    { titulo: 'Automático: el orden del relevo', usos, elegido: null },
    { titulo: 'Qwen Code elegido', usos, elegido: 'qwen' },
    { titulo: 'Qwen Code elegido, sin otro motor listo', usos: soloQwen, elegido: 'qwen' },
    { titulo: 'Sin historia todavía (no se pinta nada)', usos: usoPorMotor(ms, []), elegido: null },
  ]
  return (
    <div className="h-full overflow-y-auto p-10">
      <div className="mx-auto grid max-w-[760px] gap-6">
        {casos.map((c) => (
          <section key={c.titulo} aria-label={c.titulo} className="vidrio rounded-4 border pt-3">
            <p className="m-0 px-3 pb-2 text-[12px] text-texto-3">{c.titulo}</p>
            <LineaUso usos={c.usos} elegido={c.elegido} />
          </section>
        ))}
      </div>
    </div>
  )
}

/** Tus cuentas de IA con los estados que dieron los motores reales el 24-oct (la prueba de cuenta, en entorno limpio). */
function PiezaCuentas() {
  const m = (id: string, terminal = false) => ({ id, nombre: id, descripcion: '', terminal })
  return (
    <div className="h-full overflow-y-auto p-10">
      <section className="mx-auto max-w-[720px] rounded-4 border border-linea bg-s1/40 p-5">
        <h3 className="m-0 text-[16px] font-medium text-texto">Tus cuentas</h3>
        <p className="m-0 mt-1.5 text-[13px] text-texto-3">Listos: 1 de 6. Qué motores pueden trabajar ahora mismo.</p>
        <ul className="m-0 mt-2 list-none p-0">
          <FilaCuenta id="opencode" nombre="OpenCode" fila={{ estado: 'sin-cuota', motivo: 'Internal error: Free usage limit reached. Subscribe to OpenCode Go to keep going' }} />
          <FilaCuenta id="cline" nombre="Cline" login="Pulsa «Entrar»: con tu cuenta de Cline o con tu suscripción de ChatGPT." fila={{ estado: 'entrar', motivo: 'Authentication required', metodos: [m('cline'), m('cline-pass'), m('openai-codex')] }} />
          <FilaCuenta id="claude" nombre="Claude (adaptador)" login="Inicia sesión con tu cuenta de Claude en el Claude Code oficial (`claude /login`)." fila={{ estado: 'entrar', motivo: 'Authentication required', metodos: [] }} />
          <FilaCuenta id="qwen-code" nombre="Qwen Code" login="Ejecuta `qwen` una vez en una terminal y entra con Qwen OAuth (gratis), o pon una clave compatible con OpenAI." fila={{ estado: 'entrar', motivo: 'Authentication required: Use Qwen Code CLI to authenticate first.', metodos: [m('openai')] }} />
          <FilaCuenta id="gemini" nombre="Gemini CLI" login="Pulsa «Entrar» y elige tu cuenta de Google (o ejecuta `gemini` una vez y entra con Google)." fila={{ estado: 'entrar', motivo: 'Gemini API key is missing or not configured.', metodos: [m('oauth-personal'), m('gemini-api-key')] }} />
          <FilaCuenta id="ejemplo" nombre="Un motor ya listo" fila={{ estado: 'lista', ms: 2400 }} />
        </ul>
      </section>
    </div>
  )
}

function PiezaArena() {
  const ahora = Date.now()
  const tarea = (id: string, rol: string, motor: string, modelo: string, mas: number, ficheros: string[], extra: object = {}): TareaTaller => ({
    id, titulo: 'Arregla el arranque', texto: '', motor, motorNombre: motor, carpeta: null, estado: 'lista', copia: { id, ruta: '/tmp/x', rama: null, base: 'b', repo: null },
    inicio: ahora - 400_000, fin: ahora - 100_000, turnos: 3, herramientas: 12,
    cambios: { ficheros: ficheros.length, mas, menos: 0, lista: ficheros.map((r) => ({ ruta: r, mas: 10, menos: 0, binario: false })) },
    uso: { entrada: 40_000, salida: 3_000, pensamiento: 0 }, permiso: null, actividad: [], opciones: [], modelo, actividadMs: 0, rol, ...extra,
  } as unknown as TareaTaller)
  const tareas = [
    tarea('a1', 'Constructor', 'opencode', 'opencode/glm-5.3-flash-free', 120, ['src/main/app.ts', 'src/main/lanzador.ts', 'docs/ESME.md', 'tests/app.test.ts', 'src/ui/panel.tsx']),
    tarea('b2', 'Revisor', 'qwen-code', 'qwen/qwen3-coder-free', 30, ['src/main/app.ts', 'docs/ESME.md']),
  ]
  return (
    <div className="h-full overflow-hidden p-6">
      <div className="mx-auto h-full max-w-[900px] rounded-4 border border-linea">
        <Arena tareas={tareas} actual="a1" lineas={{}} ahora={ahora} onVer={() => {}} onQuedarme={async () => {}} onCargar={() => {}} />
      </div>
    </div>
  )
}


// La bienvenida: lo primero que ve cualquiera al abrir Esme por primera vez.
function PiezaBienvenida() {
  return (
    <div className="h-full overflow-y-auto p-10">
      <div className="mx-auto grid max-w-[620px] gap-6">
        <p className="m-0 text-[13px] tracking-[0.02em] text-texto-3">Lunes, 20 de octubre</p>
        <h1 className="m-0 font-display text-[clamp(46px,5.6vw,76px)] leading-[0.95] font-medium italic tracking-[-0.01em] text-texto">Buenos días.</h1>
        <Bienvenida onProbar={() => {}} />
      </div>
    </div>
  )
}

function Taller({ atlas, tema }: { atlas: Atlas; tema: string }) {  const [tareas] = useState(tareasDeMuestra)
  return (
    <FirmaMente.Provider value={firmaDe(atlas)}>
      <div className="grid h-full grid-rows-[1fr_auto] gap-4 p-6">
        <Escena tema={tema} tareas={tareas} seleccion={null} resaltada={null} ahora={Date.now()} onElegir={() => {}} onResaltar={() => {}} onNueva={() => {}} />
        <div className="flex items-end gap-6">{[16, 26, 64, 140].map((l) => <Sello key={l} lado={l} giro={giroSello(`m${l}`)} estampar />)}</div>
      </div>
    </FirmaMente.Provider>
  )
}

// La chispa esmeralda nacida del atlas real: tamaños y estados (con dos temas encendidos al recordar).
function PiezaChispa({ atlas }: { atlas: Atlas }) {
  const firma = firmaDe(atlas), dos = new Set(firma.slice(0, 2).map((t) => t.id!))
  return (
    <FirmaMente.Provider value={firma}>
      <div className="grid h-full place-items-center">
        <div className="flex items-end gap-14">
          <Chispa tam={360} estado="reposo" onTema={() => {}} />
          <Chispa tam={200} estado="recordando" encendidas={dos} />
          <div className="grid gap-6"><Chispa tam={64} /><Chispa tam={28} /><Chispa tam={18} /></div>
        </div>
      </div>
    </FirmaMente.Provider>
  )
}

function Lab() {
  const tema = new URLSearchParams(location.search).get('tema') === 'dia' ? 'dia' : 'noche'
  document.documentElement.dataset.theme = tema
  const atlas = Object.values(reales)[0]?.atlas ?? sintetica()
  const red = useRef<RedHandle>(null)
  const pieza = new URLSearchParams(location.search).get('pieza')
  useEffect(() => {
    // para probar desde fuera: __lab.encender() enciende 25 recuerdos como si Esme los recordara
    Object.assign(window, { __lab: { encender: () => red.current?.encender(atlas.points.slice(0, 25).map((p) => p.id)), puntos: atlas.points.length } })
  }, [atlas])
  return (
    <div className="h-screen w-screen overflow-hidden bg-papel text-texto">
      <FondoVivo tema={tema} estado="reposo" />
      <div className="relative z-10 h-full">{pieza === 'chispa' ? <PiezaChispa atlas={atlas} /> : pieza === 'curva' ? <PiezaCurva /> : pieza === 'oficios' ? <PiezaOficios /> : pieza === 'bienvenida' ? <PiezaBienvenida /> : pieza === 'arena' ? <PiezaArena /> : pieza === 'flujo' ? <PiezaFlujo /> : pieza === 'huecos' ? <PiezaHuecos /> : pieza === 'repite' ? <PiezaRepite /> : pieza === 'relevo' ? <PiezaRelevo /> : pieza === 'peso' ? <PiezaPeso /> : pieza === 'uso' ? <PiezaUso /> : pieza === 'consejo' ? <PiezaConsejo /> : pieza === 'corregir' ? <PiezaCorregir /> : pieza === 'error' ? <PiezaError /> : pieza === 'reintentos' ? <PiezaReintentos /> : pieza === 'noctiluca' ? <PiezaNoctiluca atlas={atlas} /> : pieza === 'mundos' ? <PiezaMundos /> : pieza === 'aparatos' ? <PiezaAparatos tema={tema} /> : pieza === 'v1' ? <PiezaV1 /> : pieza === 'oficio' ? <PiezaOficio tema={tema} /> : pieza === 'lienzo' ? <PiezaLienzo tema={tema} /> : pieza === 'personaje' ? <PiezaPersonaje tema={tema} /> : pieza === 'personajes' ? <PiezaPersonajes tema={tema} /> : pieza === 'pieles-nuevas' ? <PiezaPielesNuevas tema={tema} /> : pieza === 'tienda-plantillas' ? <PiezaTiendaPlantillas tema={tema} /> : pieza === 'taller-plantilla' ? <PiezaTallerPlantilla tema={tema} /> : pieza === 'consejo-modelos' ? <PiezaConsejoModelos tema={tema} /> : pieza === 'claves' ? <PiezaClaves tema={tema} /> : pieza === 'uso-pagina' ? <PiezaUsoPagina tema={tema} /> : pieza === 'pelicula' ? <PiezaPelicula tema={tema} /> : pieza === 'historial' ? <PiezaHistorial /> : pieza === 'proyectos' ? <PiezaProyectos tema={tema} /> : pieza === 'desglose' ? <PiezaDesglose /> : pieza === 'caras' ? <PiezaCaras /> : pieza === 'cuentas' ? <PiezaCuentas /> : pieza === 'cuenta' ? <PiezaCuenta tema={tema} /> : pieza === 'fallos' ? <PiezaFallos /> : pieza === 'memoria' ? <PiezaMemoria /> : pieza === 'puerta' ? <PiezaPuerta tema={tema} /> : pieza === 'taller' ? <Taller atlas={atlas} tema={tema} /> : <RedNeuronal ref={red} atlas={atlas} tema={tema} recordados={[]} onPick={() => {}} />}</div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Lab />)
