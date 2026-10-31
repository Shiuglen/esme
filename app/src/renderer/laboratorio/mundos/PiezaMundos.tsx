// ?pieza=mundos — las cuatro direcciones visuales vivas (mundo, tema, hora y «Esme piensa»), con el mismo montador que la
// página publicada. Parámetros: &mundo=ventanal|ultramar|fosforo|lamina &tema=dia|noche &hora=0..24 &pensando=1
import { useEffect, useRef, useState } from 'react'
import { ESTILO_MUNDOS } from './estilo'
import { montarMundo, type Opciones } from './montar'
import { FUENTES_GOOGLE, MUNDOS, type Tema } from './mundos'

const q = new URLSearchParams(location.search)
const inicial: Opciones = {
  mundo: MUNDOS.some((m) => m.id === q.get('mundo')) ? q.get('mundo')! : 'ventanal',
  tema: q.get('tema') === 'dia' ? 'dia' : 'noche',
  hora: q.has('hora') ? Math.min(23.99, Math.max(0, Number(q.get('hora')))) : 21.5,
  pensando: q.get('pensando') === '1',
}

export function PiezaMundos() {
  const marco = useRef<HTMLDivElement>(null)
  const montado = useRef<ReturnType<typeof montarMundo> | null>(null)
  const [o, setO] = useState<Opciones>(inicial)
  useEffect(() => {
    if (!document.querySelector('link[data-mundos]')) {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = FUENTES_GOOGLE; l.dataset.mundos = '1'; document.head.append(l)
    }
    montado.current = montarMundo(marco.current!, inicial)
    document.fonts?.ready.then(() => montado.current?.actualizar({}))
    return () => montado.current?.destruir()
  }, [])
  const cambiar = (n: Partial<Opciones>) => { setO((v) => ({ ...v, ...n })); montado.current?.actualizar(n) }
  const boton = (activo: boolean) => ({ font: 'inherit', fontSize: 12.5, padding: '5px 11px', borderRadius: 99, cursor: 'pointer', border: '1px solid #8886', background: activo ? '#eee' : 'transparent', color: activo ? '#111' : '#ccc' })
  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 20, display: 'grid', gridTemplateRows: 'auto 1fr', background: '#0b0b0d' }}>
      <style>{ESTILO_MUNDOS}</style>
      <div role="toolbar" aria-label="Mundo" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', padding: '8px 12px', fontFamily: 'system-ui', color: '#ccc' }}>
        {MUNDOS.map((m) => <button key={m.id} type="button" title={m.lema} aria-pressed={o.mundo === m.id} style={boton(o.mundo === m.id)} onClick={() => cambiar({ mundo: m.id })}>{m.nombre}</button>)}
        <span style={{ width: 12 }} />
        {(['noche', 'dia'] as Tema[]).map((t) => <button key={t} type="button" aria-pressed={o.tema === t} style={boton(o.tema === t)} onClick={() => cambiar({ tema: t })}>{t === 'dia' ? 'Día' : 'Noche'}</button>)}
        <button type="button" aria-pressed={o.pensando} style={boton(o.pensando)} onClick={() => cambiar({ pensando: !o.pensando })}>Esme piensa</button>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5 }}>Hora <input type="range" min={0} max={23.75} step={0.25} value={o.hora} onChange={(e) => cambiar({ hora: Number(e.target.value) })} /></label>
      </div>
      <div ref={marco} style={{ position: 'relative', minHeight: 0 }} />
    </div>
  )
}
