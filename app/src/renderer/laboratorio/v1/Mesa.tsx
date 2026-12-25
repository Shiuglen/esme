// Dirección «Mesa»: Esme es un espacio físico. Lo que pide de ti está en la bandeja de entrada (hojas apiladas), los
// agentes son aparatos encima de la mesa, cada proyecto es una carpeta, la memoria es un cajón y escribes en la hoja en
// blanco del centro. Delegar es dejar una hoja sobre un aparato. Sin fondo animado: la mesa es quieta y las cosas pesan.
import { Aparato } from '../../taller/Aparato'
import type { PlantillaDemo } from './datos'

const PAPEL = '#f6f1e6', TINTA = '#1f1c17', GRAFITO = '#6d665b', BERMELLON = '#c8412b'

function Hoja({ x, y, giro, ancho = 250, children, sello }: { x: number; y: number; giro: number; ancho?: number; children: React.ReactNode; sello?: string }) {
  return (
    <div className="absolute grid gap-2 p-5 transition-transform duration-300 hover:-translate-y-1.5" tabIndex={0}
      style={{ left: x, top: y, width: ancho, transform: `rotate(${giro}deg)`, background: PAPEL, color: TINTA, boxShadow: '0 1px 0 rgb(0 0 0 / .08), 0 18px 30px -18px rgb(0 0 0 / .55)' }}>
      {sello && <span className="absolute -top-3 right-4 rotate-[6deg] border-2 px-2 py-0.5 font-mono text-[10.5px] font-bold uppercase tracking-[0.14em]"
        style={{ borderColor: BERMELLON, color: BERMELLON, background: PAPEL }}>{sello}</span>}
      {children}
    </div>
  )
}

export function Mesa({ p }: { p: PlantillaDemo }) {
  const necesita = p.asuntos.filter((a) => a.estado === 'te-necesita'), enMarcha = p.asuntos.filter((a) => a.estado === 'en-marcha')
  const hecho = p.asuntos.filter((a) => a.estado === 'terminado')
  const vars = { '--fondo': PAPEL, '--superficie-1': '#efe8da', '--superficie-2': '#e7dfcf', '--superficie-3': '#d6ccb8', '--texto-2': '#3b362f',
    '--texto-3': GRAFITO, '--acento': '#2f6fd6', '--atencion': '#d08a18', '--peligro': BERMELLON, '--exito': '#2f8f5b' } as React.CSSProperties
  return (
    <div className="relative h-full min-h-[760px] overflow-hidden" style={{ ...vars, fontFamily: '"Newsreader Variable", Georgia, serif',
      background: 'radial-gradient(ellipse at 50% 40%, #3a5a4c 0%, #2c4639 55%, #213428 100%)' }}>
      {/* la veta de la mesa: líneas muy finas, quietas */}
      <div aria-hidden className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'repeating-linear-gradient(176deg, #fff 0 1px, transparent 1px 9px)' }} />
      <p className="absolute left-8 top-6 m-0 font-mono text-[12px] uppercase tracking-[0.16em] text-[#d9e6dd]">Mesa de {p.nombre}</p>

      {/* la bandeja de entrada: lo que te necesita, apilado */}
      <div className="absolute left-10 top-20 h-[300px] w-[300px] rounded-sm" style={{ background: '#1d2d23', boxShadow: 'inset 0 2px 12px rgb(0 0 0 / .5)' }}>
        <span className="absolute -bottom-7 left-0 font-mono text-[11px] uppercase tracking-[0.14em] text-[#c9dccf]">Te necesita · {necesita.length}</span>
      </div>
      {necesita.map((a, i) => (
        <Hoja key={a.id} x={36 + i * 10} y={92 + i * 26} giro={i ? 2.5 : -2} sello={i === 0 ? 'Firma' : undefined}>
          <span className="font-mono text-[10.5px] uppercase tracking-[0.12em]" style={{ color: GRAFITO }}>{a.quien} · {a.cuando}</span>
          <strong className="text-[19px] font-medium leading-tight">{a.titulo}</strong>
          <p className="m-0 text-[13.5px] leading-snug" style={{ color: '#4a443b' }}>{a.resumen}</p>
        </Hoja>
      ))}

      {/* la hoja en blanco: donde se escribe */}
      <Hoja x={420} y={150} giro={0.6} ancho={380}>
        <span className="font-mono text-[10.5px] uppercase tracking-[0.12em]" style={{ color: GRAFITO }}>Hoja nueva</span>
        <p className="m-0 min-h-[150px] text-[22px] leading-snug italic" style={{ color: '#9b9182' }}>Escribe aquí lo que quieres que se haga…<span className="ml-0.5 inline-block h-6 w-[2px] translate-y-1 animate-pulse not-italic" style={{ background: TINTA }} /></p>
        <span className="text-[13px]" style={{ color: GRAFITO }}>Déjala sobre un aparato para encargarla, o en una carpeta para guardarla.</span>
      </Hoja>

      {/* los aparatos: el equipo, encima de la mesa */}
      {p.agentes.map((g, i) => (
        <div key={g.id} className="absolute grid justify-items-center gap-1 text-center" style={{ left: 860 + (i % 2) * 170, top: 90 + i * 150 }}>
          <Aparato estado={g.estado} ancho={120} etiqueta={`${g.nombre}: ${g.estado}`} />
          <span className="rounded px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.12em]" style={{ background: PAPEL, color: TINTA }}>{g.nombre}</span>
          <span className="max-w-[170px] text-[12.5px] leading-tight text-[#d9e6dd]">{g.enQue}</span>
        </div>
      ))}

      {/* lo que está en marcha: hojas sueltas, a medio escribir */}
      {enMarcha.map((a, i) => (
        <Hoja key={a.id} x={440 + i * 30} y={500} giro={-3} ancho={300}>
          <span className="font-mono text-[10.5px] uppercase tracking-[0.12em]" style={{ color: '#2f6fd6' }}>En marcha · {a.quien}</span>
          <strong className="text-[16px] font-medium">{a.titulo}</strong>
          <span className="text-[13px]" style={{ color: '#4a443b' }}>{a.resumen}</span>
        </Hoja>
      ))}

      {/* las carpetas y el cajón */}
      <div className="absolute bottom-10 left-10 flex items-end gap-5">
        {p.secciones.slice(1, 4).map((x, i) => (
          <div key={x.id} className="relative grid h-[110px] w-[160px] content-end p-3 transition-transform hover:-translate-y-1"
            style={{ background: ['#c9a96e', '#b98e57', '#d4b98a'][i], clipPath: 'polygon(0 12%, 38% 12%, 46% 0, 100% 0, 100% 100%, 0 100%)', boxShadow: '0 14px 20px -14px rgb(0 0 0 / .6)' }}>
            <span className="text-[17px] font-medium" style={{ color: TINTA }}>{x.nombre}</span>
            {x.cuenta !== undefined && <span className="font-mono text-[11px]" style={{ color: '#4a3b22' }}>{x.cuenta} dentro</span>}
          </div>
        ))}
        <div className="grid h-[86px] w-[220px] content-center justify-items-center rounded-sm text-center" style={{ background: '#5b4632', boxShadow: 'inset 0 -6px 0 #3f3022, 0 14px 20px -14px rgb(0 0 0 / .6)' }}>
          <span className="h-2 w-12 rounded-full" style={{ background: '#c8b089' }} />
          <span className="mt-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#efe2c8]">Cajón · lo que sabe ({p.memoria.length})</span>
        </div>
      </div>
      {hecho.length > 0 && (
        <div className="absolute bottom-10 right-10 grid gap-1 text-right text-[#d9e6dd]">
          <span className="font-mono text-[11px] uppercase tracking-[0.14em]">Archivado hoy</span>
          {hecho.map((a) => <span key={a.id} className="text-[14px] line-through decoration-[#d9e6dd]/40">{a.titulo}</span>)}
        </div>
      )}
    </div>
  )
}
