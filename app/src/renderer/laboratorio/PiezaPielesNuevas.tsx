// Tres propuestas de piel por defecto nuevas (?pieza=pieles-nuevas&piel=cianotipo|risograma|fosforo), ni de Ventanal ni
// de la Esme vieja. Inspiradas en los marcadores de X (docs/investigacion/2026-10-25-marcadores-diseno.md) SIN copiar:
//  · cianotipo — lámina técnica / impreso en azul de Prusia (familias b+d);
//  · risograma — semitono cálido con una tinta riso (familia b);
//  · fósforo   — terminal de caracteres, oscuro técnico (familias c+e).
// Se ve una maqueta honesta (muesca con Esme, portada, una tarjeta con permiso y chips). La elección la hace operador.
import { useEffect } from 'react'
import { vestirApp } from '../tinta/vestir'
import { PIEL_BASE, type Piel } from '../tinta/piel'
import { Personaje } from '../v1/Personaje'

const PIEZAS = PIEL_BASE.piezas

export const PIELES_NUEVAS: Record<string, { nombre: string; de: string; piel: Piel }> = {
  cianotipo: {
    nombre: 'Cianotipo', de: 'lámina técnica impresa en azul de Prusia (familias b·impreso + d·láminas)',
    piel: {
      version: 1, nombre: 'Cianotipo',
      color: { tipo: 'libre',
        noche: { fondo: '#0a1a30', superficie: '#0f2746', texto: '#e8f0fb', acento: '#74b9ff', atencion: '#ffc870', peligro: '#ff8a7a', exito: '#8ee0b2' },
        dia: { fondo: '#dde6f2', superficie: '#f1f5fc', texto: '#0f2238', acento: '#1456b4', atencion: '#8a5600', peligro: '#b42318', exito: '#1f7a3f' } },
      letra: { titulos: 'grotesk', texto: 'geist', escala: 1 }, forma: { radio: 0.55, sombra: 'plana' },
      densidad: 'comoda', movimiento: 'sutil', caracter: 'preciso', fondo: 'papel', navegacion: 'riel', portada: 'mente', escena: 'ninguna', presencia: 'ninguna',
      piezas: PIEZAS,
    },
  },
  risograma: {
    nombre: 'Risograma', de: 'semitono cálido con una sola tinta riso (familia b·impreso)',
    piel: {
      version: 1, nombre: 'Risograma',
      color: { tipo: 'libre',
        noche: { fondo: '#17110d', superficie: '#22190f', texto: '#f0e6d6', acento: '#ff7a5c', atencion: '#ffc14d', peligro: '#ff6b6b', exito: '#8fd9a0' },
        dia: { fondo: '#f2e9db', superficie: '#fbf6ec', texto: '#1c140d', acento: '#b02d18', atencion: '#9a5b00', peligro: '#b42318', exito: '#1f7a3f' } },
      letra: { titulos: 'fraunces', texto: 'instrument', escala: 1 }, forma: { radio: 1, sombra: 'suave' },
      densidad: 'comoda', movimiento: 'sutil', caracter: 'pesado', fondo: 'papel', navegacion: 'leyenda', portada: 'mente', escena: 'ninguna', presencia: 'ninguna',
      piezas: PIEZAS,
    },
  },
  fosforo: {
    nombre: 'Fósforo', de: 'terminal de caracteres, oscuro técnico (familias c·caracteres + e·oscuro pulido)',
    piel: {
      version: 1, nombre: 'Fósforo',
      color: { tipo: 'libre',
        noche: { fondo: '#080c09', superficie: '#0f160f', texto: '#cfe8d4', acento: '#6ef09a', atencion: '#ffcf5a', peligro: '#ff6f6f', exito: '#6ef09a' },
        dia: { fondo: '#eaeee6', superficie: '#f6f8f3', texto: '#101810', acento: '#1f7a43', atencion: '#8a5600', peligro: '#b42318', exito: '#1f7a43' } },
      letra: { titulos: 'grotesk', texto: 'mono', escala: 1 }, forma: { radio: 0.3, sombra: 'plana' },
      densidad: 'compacta', movimiento: 'sutil', caracter: 'preciso', fondo: 'liso', navegacion: 'riel', portada: 'mente', escena: 'ninguna', presencia: 'ninguna',
      piezas: PIEZAS,
    },
  },
}

export function PiezaPielesNuevas({ tema }: { tema: 'noche' | 'dia' }) {
  const cual = new URLSearchParams(location.search).get('piel') ?? 'cianotipo'
  const p = PIELES_NUEVAS[cual] ?? PIELES_NUEVAS.cianotipo
  useEffect(() => { vestirApp(p.piel, tema) }, [p, tema])
  const seeds = (p.piel.color as { noche: Record<string, string>; dia: Record<string, string> })[tema]
  return (
    <div className="h-full overflow-auto bg-fondo text-texto">
      <div className="mx-auto grid max-w-[760px] gap-5 p-6">
        {/* quién es esta piel + a qué otras cambiar */}
        <header className="grid gap-1">
          <div className="flex items-baseline gap-3">
            <h1 className="m-0 font-display text-[26px]">{p.nombre}</h1>
            <span className="text-[12.5px] text-texto-3">{p.de}</span>
          </div>
          <div className="flex gap-3 text-[13px]">{Object.entries(PIELES_NUEVAS).map(([id, x]) => (
            <a key={id} href={`?pieza=pieles-nuevas&piel=${id}${tema === 'dia' ? '&tema=dia' : ''}`} className={id === cual ? 'text-acento' : 'text-texto-3 underline'}>{x.nombre}</a>))}</div>
        </header>

        {/* la muesca, con Esme */}
        <div className="flex h-11 items-center gap-3 rounded-full border border-linea bg-s1 px-4">
          <Personaje gesto="respira" tam={24} />
          <span className="flex-1 text-[13.5px] text-texto-3">Pide algo a Esme…</span>
          <span className="text-[12px] text-acento">2 te necesita · 3 en marcha</span>
        </div>

        {/* la portada */}
        <h2 className="m-0 font-display text-[28px]">Hoy en tu mesa</h2>

        {/* una tarjeta con permiso, como en Hoy */}
        <div className="grid gap-3 rounded-3 border border-linea bg-s1 p-5">
          <div className="flex items-baseline justify-between">
            <span className="text-[15px] font-medium">Contestación al expediente 214/26</span>
            <span className="text-[12px] text-texto-3">Esme · hace 4 min</span>
          </div>
          <span className="text-[13.5px] text-texto-2">Pide permiso: guardar el borrador en escritos/214-26.docx</span>
          <div className="flex gap-2">{['escrito', 'expediente-214-26'].map((t) => <span key={t} className="rounded-full bg-s2 px-2.5 py-1 text-[11.5px] text-texto-3">#{t}</span>)}</div>
          <div className="flex items-center gap-2">
            <button type="button" className="rounded-full bg-acento px-4 py-1.5 text-[13px] text-sobre-acento">Permitir</button>
            <button type="button" className="rounded-full border border-linea px-4 py-1.5 text-[13px] text-texto">Siempre</button>
            <button type="button" className="rounded-full border border-linea px-4 py-1.5 text-[13px] text-texto-2">No</button>
          </div>
        </div>

        {/* las semillas de color, a la vista */}
        <div className="flex flex-wrap gap-2">{Object.entries(seeds).map(([k, v]) => (
          <span key={k} className="flex items-center gap-1.5 rounded-2 border border-linea px-2 py-1 text-[11px] text-texto-3">
            <span className="size-4 rounded-full" style={{ background: v, outline: '1px solid var(--linea)' }} />{k} {v}</span>))}</div>
      </div>
    </div>
  )
}
