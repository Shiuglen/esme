// La cuenta al abrir Esme (spec 2026-10-31-esme-dev-y-faro): la primera vez, antes de la ventana, el mundo y una carta
// con tu cuenta. Entras con Google, Apple o GitHub (el navegador va derecho a esa entrada de tu Faro), o con tu correo o
// una passkey, y vuelves sola a Esme con un clic; si es la primera vez, la cuenta se crea al entrar. Se puede saltar, salvo que tu Faro la pida siempre. Las
// reglas de cuándo sale viven en lib/cuenta-al-abrir.ts; aquí, el estado y la carta. TarjetaPuerta no pide nada: así se
// ve en el laboratorio (?pieza=puerta) con datos de ejemplo.
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../lib/cn'
import { entradasDe, guardarPuertaVista, leerPuertaVista, modoPuerta } from '../lib/cuenta-al-abrir'
import { faro, type EntradaFaro, type InfoFaro, type ModoEntrada, type VistaCuenta } from '../lib/faro'
import { Esperando } from '../paginas/TuCuenta'
import { MarcaEdicion } from './MarcaEdicion'
import { Paisaje } from './Paisaje'

type Marca = 'google' | 'apple' | 'github'
const NOMBRE: Record<Marca, string> = { google: 'Google', apple: 'Apple', github: 'GitHub' }

/** Las marcas de cada proveedor, como las pide cada uno (las mismas que en la página de entrar del Faro). */
const ICONO: Record<Marca, React.ReactNode> = {
  google: (
    <svg viewBox="0 0 24 24" aria-hidden className="size-[18px] shrink-0">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7Z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8l4-3.1Z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z" />
    </svg>
  ),
  apple: (
    <svg viewBox="0 0 24 24" aria-hidden className="size-[18px] shrink-0">
      <path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  ),
  github: (
    <svg viewBox="0 0 24 24" aria-hidden className="size-[18px] shrink-0">
      <path fill="currentColor" d="M12 .5a11.5 11.5 0 0 0-3.6 22.4c.6.1.8-.3.8-.6v-2c-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.2 1.2a11 11 0 0 1 5.8 0c2.2-1.5 3.2-1.2 3.2-1.2.6 1.6.2 2.8.1 3.1.8.8 1.2 1.9 1.2 3.1 0 4.4-2.7 5.4-5.3 5.7.4.4.8 1.1.8 2.2v3.2c0 .3.2.7.8.6A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  ),
}
const LLAVE = (
  <svg viewBox="0 0 24 24" aria-hidden className="size-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
    <circle cx="9" cy="8" r="4" /><path d="M2.5 20c.6-3.6 3.3-6 6.5-6 1.4 0 2.6.4 3.7 1.1" /><circle cx="17.5" cy="13.5" r="2.6" /><path d="M17.5 16.1V22m0-2.4h1.9" />
  </svg>
)

/** Los botones de las marcas, todos iguales: lo que cambia es la marca, no el botón (tres botones de tres colores
 *  compiten entre sí y el de Apple, blanco sobre la noche, se lleva la mirada). Son los neutros que Google publica (blanco
 *  con su borde gris de día; su gris casi negro de noche), que caben también en lo que Apple pide a un botón propio: fondo
 *  blanco con borde, o negro, y su logo del color del texto. Según el tema de la app (data-theme), no el del sistema. */
const BOTON_MARCA: Record<'noche' | 'dia', string> = {
  dia: 'border-[#747775] bg-white text-[#1f1f1f] hover:bg-[#f2f2f2]',
  noche: 'border-[#8e918f] bg-[#131314] text-[#e3e3e3] hover:bg-[#1f1f20]',
}
const ancho = 'relative flex h-11 w-full items-center justify-center gap-2.5 rounded-3 border px-4 text-[15px] font-medium transition-colors disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento'

const queOtra = (correo: boolean, passkey: boolean) => (correo && passkey ? 'Con tu correo o una passkey' : passkey ? 'Con una passkey' : 'Con tu correo')

/** La carta, en el estado que toque. */
export function TarjetaPuerta({ modo, tema, info, cuenta, abierto, error, ocupado, saludo, titulo, onEntrar, onCodigo, onCerrar }: {
  modo: 'propone' | 'obliga'; tema: 'noche' | 'dia'; info: InfoFaro | null; cuenta: VistaCuenta; abierto: boolean; error: string | null; ocupado: EntradaFaro | null
  /** Con nombre: ya entró; se le saluda antes de cerrar. */
  saludo: string | null; titulo: string
  onEntrar(con: EntradaFaro): void; onCerrar(): void
  /** Entrar con un código en vez de con un clic (el navegador está en otro equipo). */
  onCodigo?(): void
}) {
  const e = entradasDe(info ?? { obligatoria: false, entradas: ['correo'] })
  const otra: EntradaFaro = e.correo ? 'correo' : 'passkey'
  return (
    <>
      <p className="m-0 flex items-center gap-2.5">
        <span className="font-display text-[40px] leading-none font-medium italic tracking-[-0.01em] text-texto">Esme.</span>
        <MarcaEdicion />
      </p>

      {saludo !== null ? (
        <div className="grid gap-2" role="status">
          <h1 id={titulo} className="m-0 font-display text-[28px] leading-tight font-medium italic text-texto">{saludo ? `Hola, ${saludo}.` : 'Ya estás dentro.'}</h1>
          <p className="m-0 text-[15px] text-texto-2">Esme te reconoce en este equipo y se pondrá al día sola.</p>
          <button type="button" onClick={onCerrar} className={cn(ancho, 'mt-3 border-transparent bg-acento text-sobre-acento hover:opacity-90')}>Empezar</button>
        </div>
      ) : cuenta.estado === 'esperando' ? (
        <div className="grid gap-3">
          <h1 id={titulo} className="m-0 font-display text-[26px] leading-tight font-medium italic text-texto">{cuenta.via === 'navegador' ? 'Termina en tu navegador' : 'Confírmalo en tu navegador'}</h1>
          <Esperando v={cuenta} abierto={abierto} rotulo={false} onCodigo={onCodigo} />
        </div>
      ) : (
        <div className="grid gap-5">
          <div className="grid gap-2">
            <h1 id={titulo} className="m-0 font-display text-[28px] leading-tight font-medium italic text-texto">Entra o crea tu cuenta</h1>
            <p className="m-0 max-w-[44ch] text-[15px] leading-relaxed text-texto-2">
              Usa lo que ya tienes: la primera vez, la cuenta se crea al entrar. Con ella, Esme se actualiza sola y puedes contarnos lo que falla.
            </p>
            <p className="m-0 max-w-[44ch] text-[13.5px] leading-relaxed text-texto">
              La cuenta solo sabe quién eres y qué equipos conectas. Tu memoria y tu trabajo se quedan aquí.
            </p>
          </div>
          <div className="grid gap-2.5">
            {e.marcas.map((p) => (
              <button key={p} type="button" disabled={ocupado !== null} onClick={() => onEntrar(p)} className={cn(ancho, BOTON_MARCA[tema])}>
                {ICONO[p]}<span>{ocupado === p ? 'Abriendo tu navegador…' : `Continuar con ${NOMBRE[p]}`}</span>
              </button>
            ))}
            {(e.correo || e.passkey) && (
              <>
                {e.marcas.length > 0 && <p aria-hidden className="m-0 flex items-center gap-3 text-xs text-texto-3 before:h-px before:flex-1 before:bg-linea after:h-px after:flex-1 after:bg-linea">o</p>}
                <button type="button" disabled={ocupado !== null} onClick={() => onEntrar(otra)}
                  className={cn(ancho, e.marcas.length ? 'border-linea bg-transparent text-texto hover:bg-s1' : 'border-transparent bg-acento text-sobre-acento hover:opacity-90')}>
                  {e.passkey && !e.correo ? LLAVE : null}<span>{ocupado === otra ? 'Abriendo tu navegador…' : queOtra(e.correo, e.passkey)}</span>
                </button>
              </>
            )}
            {error && <p role="alert" className="m-0 text-sm text-peligro">{error}</p>}
            <p className="m-0 text-xs leading-relaxed text-texto-3">Se abre tu navegador: entras allí y vuelves aquí sin escribir nada.</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-linea pt-4">
            {modo === 'obliga' ? (
              <p className="m-0 text-xs text-texto-3">Tu Faro pide una cuenta para usar esta Esme.</p>
            ) : (
              <>
                <p className="m-0 text-xs text-texto-3">Puedes entrar cuando quieras en Ajustes › Cuenta.</p>
                <button type="button" onClick={onCerrar} className="text-sm text-texto-2 underline decoration-linea-fuerte underline-offset-4 transition-colors hover:text-texto">Ahora no</button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  )
}

/** El marco: el mundo detrás (o la app, atenuada, si tu piel no es un paisaje) y la carta en medio. */
export function MarcoPuerta({ mundo, tema, titulo, children }: { mundo: boolean; tema: 'noche' | 'dia'; titulo: string; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto p-6 max-sm:place-items-end max-sm:p-4" role="dialog" aria-modal="true" aria-labelledby={titulo}>
      {mundo ? <div className="fixed inset-0"><Paisaje tema={tema} /></div> : <div className="fixed inset-0 bg-fondo/85" />}
      <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="hoja relative grid w-full max-w-[440px] gap-6 rounded-4 border border-linea p-8 max-sm:p-6">
        {children}
      </motion.section>
    </div>
  )
}

/** La puerta, viva: pregunta al Faro, decide si sale (lib/cuenta-al-abrir.ts) y sigue a la cuenta hasta que entras. */
export function PuertaCuenta({ mundo, tema }: { mundo: boolean; tema: 'noche' | 'dia' }) {
  const [cuenta, setCuenta] = useState<VistaCuenta | null>(null)
  const [info, setInfo] = useState<InfoFaro | null>(null)
  const [vista, setVista] = useState(leerPuertaVista)
  const [abierta, setAbierta] = useState(false)
  const [abierto, setAbierto] = useState(true)
  const [ocupado, setOcupado] = useState<EntradaFaro | null>(null)
  const [error, setError] = useState<string | null>(null)
  const titulo = useId()
  const primero = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void faro.cuenta.estado().then(setCuenta)
    return faro.cuenta.onCambio(setCuenta)
  }, [])
  // Se pregunta al Faro cuando se sabe cuál es (y otra vez si cambia); sin Faro, ni se pregunta.
  const dirFaro = cuenta && cuenta.estado !== 'sin-faro' ? cuenta.faro : null
  useEffect(() => { if (dirFaro) void faro.cuenta.infoFaro().then(setInfo); else setInfo(null) }, [dirFaro])

  // Quien entra alguna vez ya no necesita que se le proponga (si sale, lo hizo a propósito).
  useEffect(() => { if (cuenta?.estado === 'dentro' && !vista) { guardarPuertaVista(); setVista(true) } }, [cuenta, vista])
  // Si entra con la carta en pantalla, la carta le saluda antes de irse (se deriva en el mismo pintado: sin parpadeo).
  const saludo = abierta && cuenta?.estado === 'dentro' ? ((cuenta.yo.nombre || '').trim().split(/\s+/)[0] ?? '') : null

  const modo = modoPuerta({ cuenta, info, vista, abierta })
  useEffect(() => { if (modo !== 'nada' && !abierta) setAbierta(true) }, [modo, abierta])
  const enPantalla = abierta && (modo !== 'nada' || saludo !== null)

  // Mientras está la carta, lo de detrás no se puede tocar ni recibe el foco; el foco va a la carta.
  useEffect(() => {
    const raiz = document.getElementById('root')
    if (!enPantalla || !raiz) return
    raiz.inert = true
    primero.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus()
    return () => { raiz.inert = false }
  }, [enPantalla])

  const cerrar = () => { guardarPuertaVista(); setVista(true); setAbierta(false); setError(null) }
  // Ya dentro, el saludo se queda un momento y la carta se va sola (o al pulsar «Empezar»).
  const saluda = saludo !== null
  useEffect(() => { if (!saluda) return; const t = setTimeout(cerrar, 2600); return () => clearTimeout(t) }, [saluda])
  useEffect(() => {
    if (!enPantalla || modo === 'obliga' || saludo !== null) return
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (cuenta?.estado === 'esperando') void faro.cuenta.cancelar(); cerrar() } }
    addEventListener('keydown', tecla)
    return () => removeEventListener('keydown', tecla)
  }, [enPantalla, modo, saludo, cuenta?.estado])

  const entrar = async (con: EntradaFaro | undefined, modo?: ModoEntrada) => {
    setOcupado(con ?? null); setError(null)
    const r = await faro.cuenta.entrar(con, modo)
    setOcupado(null)
    if (!r.ok) { setError(r.motivo); return }
    setAbierto(r.abierto)
  }

  if (!cuenta) return null
  return createPortal(
    <AnimatePresence>
      {enPantalla && (
        <motion.div key="puerta" initial={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }}>
          <MarcoPuerta mundo={mundo} tema={tema} titulo={titulo}>
            <div ref={primero} className="contents">
              <TarjetaPuerta modo={modo === 'obliga' ? 'obliga' : 'propone'} tema={tema} info={info} cuenta={cuenta} abierto={abierto} error={error} ocupado={ocupado}
                saludo={saludo} titulo={titulo} onEntrar={(con) => void entrar(con)} onCodigo={() => void entrar(undefined, 'codigo')} onCerrar={cerrar} />
            </div>
          </MarcoPuerta>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
