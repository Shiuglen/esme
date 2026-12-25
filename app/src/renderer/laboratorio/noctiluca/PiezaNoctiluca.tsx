// Noctiluca en el laboratorio (?pieza=noctiluca): la propuesta de tema predeterminado, viva y sin tocar la app. Todo lo que
// se ve sale de vestir() (tokens.ts): cambiar de piel arriba a la derecha es cambiar datos, no componentes. Las leyes que
// enseña: la luz solo donde la mente vive (en reposo, nada se mueve); la letra dice cuánto se sabe (tinta, grafito, web,
// sello); lo que pasa se lee en frases, con su marea de tiempo; y lo nuevo llega húmedo y se seca.
import '@fontsource-variable/fraunces/full.css'
import '@fontsource-variable/fraunces/full-italic.css'
import '@fontsource-variable/newsreader/opsz.css'
import '@fontsource-variable/newsreader/opsz-italic.css'
import '@fontsource-variable/instrument-sans/wdth.css'
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import type { Atlas } from '../../lib/brain'
import { firmaDe } from '../../marca/sello'
import { FirmaMente, Sello } from '../../marca/SelloVista'
import { SerCasa } from '../../marca/SerVista'
import { membrete } from './membrete'
import { PIELES_MUESTRA, vestir, type Tema } from './tokens'

const CSS = `
@property --n-giro { syntax: '<angle>'; inherits: false; initial-value: 0deg; }
[data-noctiluca] { font-family: var(--n-interfaz); color: var(--texto); background: var(--fondo); font-variation-settings: 'wdth' var(--n-ancho); }
[data-noctiluca] .n-fibra { background-image: radial-gradient(color-mix(in oklab, var(--texto) 9%, transparent) 0.5px, transparent 0.6px); background-size: 3px 3px; opacity: var(--n-fibra); }
[data-noctiluca] .n-titulo { font-family: var(--n-titulos); font-variation-settings: 'SOFT' var(--n-suavidad), 'WONK' 0, 'opsz' 144; }
[data-noctiluca] .n-lectura { font-family: var(--n-lectura); font-variation-settings: 'opsz' 18; }
[data-noctiluca] .n-versal { font-variant-caps: all-small-caps; letter-spacing: 0.08em; font-variation-settings: 'wdth' calc(var(--n-ancho) - 8); }
[data-noctiluca] .n-cifra { font-family: var(--n-titulos); font-variant-numeric: tabular-nums lining-nums; font-variation-settings: 'SOFT' var(--n-suavidad), 'opsz' 72; }
/* el saber: la letra dice cuánto se sabe */
[data-noctiluca] .s-tinta { color: var(--saber-tinta); }
[data-noctiluca] .s-grafito { color: var(--saber-grafito); font-style: italic; text-decoration: underline dotted color-mix(in oklab, var(--saber-grafito) 70%, transparent); text-underline-offset: 3px; }
[data-noctiluca] .s-web { color: var(--saber-grafito); text-decoration: underline dashed color-mix(in oklab, var(--saber-grafito) 60%, transparent); text-underline-offset: 3px; }
[data-noctiluca] .s-tuyo { color: var(--saber-tinta); box-shadow: inset 0 -0.42em 0 color-mix(in oklab, var(--saber-sello) 22%, transparent); }
[data-noctiluca] .s-luz { color: var(--saber-tinta); text-shadow: 0 0 14px color-mix(in oklab, var(--saber-luz) 55%, transparent); }
/* lo vivo: un filo de luz que recorre el borde, solo mientras trabaja */
[data-noctiluca] .n-vivo { position: relative; }
[data-noctiluca] .n-vivo::before { content: ''; position: absolute; inset: -1px; border-radius: inherit; padding: 1px; pointer-events: none;
  background: conic-gradient(from var(--n-giro), transparent 0 70%, var(--luz) 85%, transparent 100%);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude;
  animation: n-giro 3.2s linear infinite; }
@keyframes n-giro { to { --n-giro: 360deg; } }
[data-noctiluca] .n-gota { animation: n-gota 1.8s ease-in-out infinite; }
@keyframes n-gota { 50% { opacity: 0.35; transform: scale(0.8); } }
/* la tinta llega húmeda y se seca (una vez) */
[data-noctiluca] .n-humeda { animation: n-secar var(--n-secado) cubic-bezier(0.16, 1, 0.3, 1) both; }
@keyframes n-secar { from { color: var(--luz); filter: blur(0.6px); opacity: 0; transform: translateY(3px); } 60% { color: var(--luz); } }
[data-noctiluca] { grid-template-columns: 148px minmax(0, 1fr) minmax(280px, 340px); }
@media (max-width: 1000px) {
  [data-noctiluca] { grid-template-columns: minmax(0, 1fr); }
  [data-noctiluca] .n-lomo { flex-direction: row !important; flex-wrap: wrap; align-items: center; border-right: 0 !important; border-bottom: 1px solid var(--linea); padding: 16px 20px !important; gap: 14px 22px !important; }
  [data-noctiluca] .n-lomo ul { display: flex !important; flex-wrap: wrap; gap: 6px 16px !important; }
  [data-noctiluca] .n-lomo li { border-left: 0 !important; margin: 0 !important; padding: 0 !important; }
  [data-noctiluca] .n-lomo .n-cuenta { display: none !important; }
  [data-noctiluca] .n-orilla { padding: 0 20px 32px !important; }
  [data-noctiluca] .n-carta { grid-template-columns: minmax(0, 1fr) !important; }
  [data-noctiluca] .n-sangria { margin-left: 0 !important; }
  [data-noctiluca] .n-membrete { right: 0 !important; }
}
@media (prefers-reduced-motion: reduce) { [data-noctiluca] .n-vivo::before, [data-noctiluca] .n-gota, [data-noctiluca] .n-humeda { animation: none; } }
`

const LOMO = [['Conversar', true, false], ['Taller', false, true], ['Mente', false, false], ['Uso', false, false], ['Tienda', false, false], ['Ajustes', false, false]] as const

/** Una frase del trabajo, con su marea: el ancho es el tiempo que tomó dentro del turno. */
function Frase({ hecho, cuanto, ms, total, nueva = false }: { hecho: string; cuanto: string; ms: number; total: number; nueva?: boolean }) {
  return (
    <li className={nueva ? 'n-humeda' : undefined} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '2px 12px', alignItems: 'baseline' }}>
      <span style={{ fontSize: 13.5, color: 'var(--texto)' }}>{hecho} <span style={{ color: 'var(--texto-2)' }}>{cuanto}</span></span>
      <span className="n-cifra" style={{ fontSize: 12, color: 'var(--texto-2)' }}>{(ms / 1000).toFixed(1)} s</span>
      <span aria-hidden style={{ gridColumn: '1 / -1', height: 2, borderRadius: 2, background: 'var(--linea)', overflow: 'hidden' }}>
        <span style={{ display: 'block', height: '100%', width: `${Math.max(3, (ms / total) * 100)}%`, background: nueva ? 'var(--luz)' : 'var(--texto-2)', opacity: nueva ? 1 : 0.55 }} />
      </span>
    </li>
  )
}

function Hoja({ children, vivo = false, style }: { children: ReactNode; vivo?: boolean; style?: CSSProperties }) {
  return <section className={vivo ? 'n-vivo' : undefined} style={{ background: 'var(--hoja)', border: '1px solid var(--linea)', borderRadius: 'var(--forma-r3)', padding: '16px 18px', ...style }}>{children}</section>
}

/** La cabecera es tu mente: tinta fresca lo de estos días, vieja lo de hace meses; el tema del que hablamos, en luz. */
function Membrete({ atlas, encendido }: { atlas: Atlas; encendido: number }) {
  const m = useMemo(() => membrete(atlas, 640, 280, Date.now()), [atlas])
  const tema = atlas.clusters.find((c) => c.id === encendido)
  const rotulo = tema && m.rotulos.find((r) => r.texto === tema.label)
  return (
    <svg aria-hidden className="n-membrete" viewBox="0 0 640 280" style={{ position: 'absolute', right: -24, top: -26, width: 'min(640px, 74%)', height: 'auto', pointerEvents: 'none',
      WebkitMaskImage: 'linear-gradient(to left, #000 55%, transparent)', maskImage: 'linear-gradient(to left, #000 55%, transparent)' }}>
      <defs><filter id="n-brillo" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2" /></filter></defs>
      {m.puntos.map((p, i) => p.tema === encendido ? null
        : <circle key={i} cx={p.x} cy={p.y} r={p.r} fill={`color-mix(in oklab, var(--texto) ${Math.round(70 - 45 * p.edad)}%, var(--grafito))`} opacity={0.5 - 0.25 * p.edad} />)}
      <g filter="url(#n-brillo)">{m.puntos.filter((p) => p.tema === encendido).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={p.r * 1.6} fill="var(--luz)" opacity={0.55} />)}</g>
      {m.puntos.filter((p) => p.tema === encendido).map((p, i) => <circle key={`l${i}`} cx={p.x} cy={p.y} r={p.r * 0.9} fill="var(--luz)" />)}
      {rotulo && <text x={rotulo.x} y={rotulo.y - 14} textAnchor="middle" className="n-titulo" style={{ fontStyle: 'italic', fontSize: 15, fill: 'var(--luz)' }}>{rotulo.texto}</text>}
    </svg>
  )
}

export function PiezaNoctiluca({ atlas }: { atlas: Atlas }) {
  const firma = useMemo(() => firmaDe(atlas), [atlas])
  const encendido = firma[0]?.id ?? 0
  const inicial = new URLSearchParams(location.search).get('tema') === 'dia' ? 'dia' : 'noche'
  const [tema, setTema] = useState<Tema>(inicial)
  const [pielId, setPielId] = useState(new URLSearchParams(location.search).get('piel') ?? 'noctiluca')
  const [aplicado, setAplicado] = useState(false)
  const reposo = new URLSearchParams(location.search).has('reposo')   // nadie trabaja: nada debe moverse
  const piel = PIELES_MUESTRA.find((p) => p.id === pielId) ?? PIELES_MUESTRA[0]
  const vars = useMemo(() => vestir(piel, tema), [piel, tema])
  // cambiar de piel es cambiar datos: la transición la hace el navegador (View Transitions) si la tiene
  const cambiar = (f: () => void) => { const d = document as Document & { startViewTransition?: (cb: () => void) => unknown }; if (d.startViewTransition) d.startViewTransition(f); else f() }

  return (
    <FirmaMente.Provider value={firma}>
      <style>{CSS}</style>
      <div data-noctiluca style={{ ...(vars as CSSProperties), position: 'absolute', inset: 0, zIndex: 20, overflow: 'auto', display: 'grid' }}>
        <div aria-hidden style={{ position: 'fixed', inset: 0, pointerEvents: 'none', background: tema === 'noche'
          ? 'radial-gradient(900px 520px at 72% -8%, color-mix(in oklab, var(--luz) 9%, transparent), transparent 70%), radial-gradient(700px 500px at 0% 110%, color-mix(in oklab, var(--luz-2) 6%, transparent), transparent 70%)'
          : 'radial-gradient(1000px 600px at 85% -15%, color-mix(in oklab, #fff3d6 70%, transparent), transparent 70%)' }} />
        <div className="n-fibra" aria-hidden style={{ position: 'fixed', inset: 0, pointerEvents: 'none' }} />

        {/* el lomo: la navegación es el índice de un libro, no un dock de iconos */}
        <nav aria-label="Secciones" className="n-lomo" style={{ padding: '28px 0 28px 26px', borderRight: '1px solid var(--linea)', display: 'flex', flexDirection: 'column', gap: 28 }}>
          <span className="n-titulo" style={{ fontSize: 26, fontWeight: 500, letterSpacing: '-0.01em' }}>Esme<span style={{ color: 'var(--luz)' }}>.</span></span>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 }}>
            {LOMO.map(([n, activo, vivo]) => (
              <li key={n} className="n-versal" style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 10, color: activo ? 'var(--texto)' : 'var(--texto-2)', borderLeft: `2px solid ${activo ? 'var(--texto)' : 'transparent'}`, marginLeft: -12, paddingLeft: 10 }}>
                {n}{vivo && !reposo && <span className="n-gota" title="Trabajando" style={{ width: 6, height: 6, borderRadius: 9, background: 'var(--luz)', boxShadow: '0 0 10px var(--luz)' }} />}
              </li>
            ))}
          </ul>
          <div className="n-cuenta" style={{ marginTop: 'auto', display: 'grid', gap: 2 }}>
            <span className="n-cifra" style={{ fontSize: 22 }}>6.591</span>
            <span className="n-versal" style={{ fontSize: 12, color: 'var(--texto-2)' }}>recuerdos</span>
            <span className="n-cifra" style={{ fontSize: 22, marginTop: 10 }}>0,00 €</span>
            <span className="n-versal" style={{ fontSize: 12, color: 'var(--texto-2)' }}>gastado hoy</span>
          </div>
        </nav>

        {/* la página: conversar es leer una carta */}
        <main style={{ padding: '28px clamp(20px, 4vw, 56px) 40px', display: 'grid', alignContent: 'start', gap: 26, minWidth: 0 }}>
          <header style={{ position: 'relative', minHeight: 220, paddingTop: 6 }}>
            <Membrete atlas={atlas} encendido={encendido} />
            <p className="n-versal" style={{ position: 'relative', margin: 0, fontSize: 13, color: 'var(--texto-2)' }}>{tema === 'noche' ? 'domingo 25 de octubre · tu sol se puso hace 2 h' : 'domingo 25 de octubre · el sol entra por tu ventana desde el oeste'}</p>
            <h1 className="n-titulo" style={{ position: 'relative', margin: '8px 0 0', fontSize: 'clamp(44px, 5.4vw, 72px)', fontWeight: 360, lineHeight: 0.98, letterSpacing: '-0.025em' }}>{tema === 'noche' ? 'Buenas noches.' : 'Buenas tardes.'}</h1>
            <p className="n-titulo" style={{ position: 'relative', margin: '12px 0 0', maxWidth: '34ch', fontSize: 20, fontStyle: 'italic', fontWeight: 340, lineHeight: 1.35, color: 'var(--texto-2)' }}>
              {tema === 'noche' ? 'Mientras no estabas, tu mente ordenó' : 'Esta mañana tu mente ordenó'} <span className="n-cifra" style={{ fontStyle: 'normal', color: 'var(--texto)' }}>14</span> recuerdos y ahora piensa en <span style={{ color: 'var(--luz)' }}>{firma[0]?.label ?? 'ti'}</span>.
            </p>
          </header>

          <article className="n-carta" style={{ display: 'grid', gridTemplateColumns: '64px minmax(0, 68ch)', gap: '18px 18px' }}>
            <span className="n-versal" style={{ fontSize: 12.5, color: 'var(--texto-2)', paddingTop: 3 }}>tú</span>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55 }}>¿Por qué se cerraba la app de noche? Ayer lo miraste.</p>

            <span style={{ display: 'grid', justifyItems: 'start', alignContent: 'start', gap: 4, paddingTop: 2 }}><SerCasa tamaño={26} /><span className="n-versal" style={{ fontSize: 12.5, color: 'var(--luz)' }}>esme</span></span>
            <div className="n-lectura" style={{ fontSize: 17.5, lineHeight: 1.62, display: 'grid', gap: 12 }}>
              <p style={{ margin: 0 }}>
                <span className="s-luz" title="Lo recordé ahora mismo: recuerdo del 21 de octubre">No era un fallo: era la memoria.</span>{' '}
                <span className="s-tinta" title="Medido: scripts/medir_reposo.py, 21-oct">El renderer guardaba 2,77 GB de montón de JavaScript</span> porque{' '}
                <span className="s-tinta" title="Verificado en el código y con su prueba">la línea de tiempo del Taller copiaba la línea entera por cada evento</span>.{' '}
                <span className="s-tuyo" title="Lo aprobaste tú el 21-oct">El arreglo en lote ya está aplicado</span><span style={{ display: 'inline-block', verticalAlign: '-2px', marginLeft: 4 }}><Sello lado={15} giro={-6} titulo="Lo aprobaste tú el 21-oct" /></span>.
              </p>
              <p style={{ margin: 0 }}>
                <span className="s-grafito" title="Lo supongo: no lo he medido">Sospecho que la versión abierta aún es la de antes del arreglo</span>; y según{' '}
                <span className="s-web" title="Leído en la web: electronjs.org, sin confirmar en tu equipo">las notas de Electron 44, una ventana oculta no da fotogramas</span>.
              </p>
              <p style={{ margin: 0 }}>¿La reinicio cuando acabe la tarea que está en marcha?</p>
            </div>
          </article>

          {/* la leyenda del saber: lo que la letra significa */}
          <ul aria-label="Cómo leer la letra" className="n-sangria" style={{ listStyle: 'none', margin: '0 0 0 82px', padding: 0, display: 'flex', flexWrap: 'wrap', gap: '6px 18px', fontSize: 12.5, color: 'var(--texto-2)' }}>
            <li><span className="s-tinta n-lectura" style={{ fontSize: 14 }}>tinta</span> verificado</li>
            <li><span className="s-luz n-lectura" style={{ fontSize: 14 }}>luz</span> lo recordé ahora</li>
            <li><span className="s-tuyo n-lectura" style={{ fontSize: 14 }}>sello</span> lo aprobaste tú</li>
            <li><span className="s-grafito n-lectura" style={{ fontSize: 14 }}>grafito</span> lo supongo</li>
            <li><span className="s-web n-lectura" style={{ fontSize: 14 }}>trazo</span> leído fuera</li>
          </ul>

          {/* el tintero: la caja donde se escribe; el cursor es una gota de luz */}
          <label className="n-sangria" style={{ marginLeft: 82, display: 'grid', gap: 10, background: 'var(--hoja)', border: '1px solid var(--linea-fuerte)', borderRadius: 'var(--forma-r4)', padding: '14px 16px 12px' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 2, fontSize: 15.5, color: 'var(--texto-2)' }}>
              <span className={reposo ? undefined : 'n-gota'} aria-hidden style={{ width: 2, height: 19, borderRadius: 2, background: 'var(--luz)', boxShadow: '0 0 8px var(--luz)' }} />
              &nbsp;Sí, cuando acabe. Y luego…
            </span>
            <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="s-grafito" style={{ fontSize: 12.5, fontStyle: 'normal' }}>recordaré: «reiniciar solo sin tareas en marcha» (tu regla del 12-oct)</span>
              <span className="n-versal" style={{ fontSize: 12.5, padding: '6px 14px', borderRadius: 'var(--forma-pildora)', background: 'var(--acento)', color: 'var(--sobre-acento)' }}>enviar</span>
            </span>
          </label>
        </main>

        {/* la orilla: lo que trabaja ahora, contado en frases */}
        <aside aria-label="Lo que trabaja ahora" className="n-orilla" style={{ padding: '28px 22px 28px 0', display: 'grid', alignContent: 'start', gap: 14 }}>
          <p className="n-versal" style={{ margin: '0 0 2px', fontSize: 13, color: 'var(--texto-2)' }}>lo que trabaja ahora</p>
          <Hoja vivo={!reposo}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
              <span style={{ fontSize: 14.5, fontWeight: 550 }}>Esme <span style={{ fontWeight: 400, color: 'var(--texto-2)' }}>· arregla el reloj</span></span>
              <span className="n-cifra" style={{ fontSize: 13, color: 'var(--luz)' }}>2:14</span>
            </div>
            <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 11 }}>
              <Frase hecho="Leyó" cuanto="3 ficheros del reloj" ms={2100} total={14000} />
              <Frase hecho="Recordó" cuanto="tu regla de los nombres en español" ms={300} total={14000} />
              <Frase hecho="Editó" cuanto="src/reloj.ts (+8 −1)" ms={1400} total={14000} />
              <Frase hecho={reposo ? 'Probó' : 'Está probando'} cuanto="pnpm test" ms={10200} total={14000} nueva={!reposo} />
            </ol>
          </Hoja>
          <Hoja>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
              <span style={{ fontSize: 14.5, fontWeight: 550 }}>Qwen Code <span style={{ fontWeight: 400, color: 'var(--texto-2)' }}>· la web de presentación</span></span>
              <span className="n-versal" style={{ fontSize: 12, color: 'var(--exito)' }}>lista</span>
            </div>
            <p style={{ margin: '0 0 12px', fontSize: 13.5, lineHeight: 1.5, color: 'var(--texto-2)' }}>Tocó 4 ficheros, pasó las 12 pruebas y el consejo la aprobó (2 de 2).</p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <button type="button" onClick={() => setAplicado(true)} disabled={aplicado}
                style={{ font: 'inherit', fontSize: 13, cursor: aplicado ? 'default' : 'pointer', padding: '7px 14px', borderRadius: 'var(--forma-r2)', border: '1px solid var(--texto)', background: aplicado ? 'transparent' : 'var(--texto)', color: aplicado ? 'var(--texto)' : 'var(--fondo)' }}>
                {aplicado ? 'Aplicado' : 'Aplicar a tu carpeta'}
              </button>
              {aplicado && <Sello lado={34} giro={-8} estampar titulo="Lo aprobaste tú" />}
            </div>
          </Hoja>
          <Hoja style={{ background: 'transparent', borderStyle: 'dashed' }}>
            <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}><span className="s-grafito" style={{ fontStyle: 'normal', textDecoration: 'none' }}>Gemini CLI</span> <span style={{ color: 'var(--texto-2)' }}>espera tu permiso para <b style={{ fontWeight: 550, color: 'var(--atencion)' }}>borrar dist/</b>.</span></p>
          </Hoja>
          <section aria-label="Pieles" style={{ marginTop: 8, borderTop: '1px solid var(--linea)', paddingTop: 14, display: 'grid', gap: 10 }}>
            <p className="n-versal" style={{ margin: 0, fontSize: 13, color: 'var(--texto-2)' }}>pruébate otra piel</p>
            <div role="group" aria-label="Piel" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {PIELES_MUESTRA.map((p) => (
                <button key={p.id} type="button" title={p.lema} aria-pressed={p.id === piel.id} onClick={() => cambiar(() => setPielId(p.id))}
                  style={{ font: 'inherit', fontSize: 12.5, cursor: 'pointer', padding: '5px 11px', borderRadius: 'var(--forma-pildora)', border: `1px solid ${p.id === piel.id ? 'var(--texto)' : 'var(--linea-fuerte)'}`, background: p.id === piel.id ? 'var(--texto)' : 'transparent', color: p.id === piel.id ? 'var(--fondo)' : 'var(--texto-2)' }}>{p.nombre}</button>
              ))}
              <button type="button" onClick={() => cambiar(() => setTema(tema === 'noche' ? 'dia' : 'noche'))}
                style={{ font: 'inherit', fontSize: 12.5, cursor: 'pointer', padding: '5px 11px', borderRadius: 'var(--forma-pildora)', border: '1px solid var(--linea-fuerte)', background: 'transparent', color: 'var(--texto-2)' }}>{tema === 'noche' ? 'De día' : 'De noche'}</button>
            </div>
            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--texto-2)' }}><b style={{ fontWeight: 550, color: 'var(--texto)' }}>{piel.nombre}</b>: {piel.lema}. Cambiarla cambia datos, no componentes: todas pasan el mismo examen de contraste.</p>
          </section>
        </aside>
      </div>
    </FirmaMente.Provider>
  )
}
