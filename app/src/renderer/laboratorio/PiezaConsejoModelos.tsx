// La pieza del consejo de modelos (?pieza=consejo-modelos; &solo para ver el caso de una sola voz, &parcial para uno que
// tardó). Motores SIMULADOS, nunca claves: las posturas son de ejemplo y la síntesis es un texto crudo que pasa por el
// lector de verdad (leerSintesis). «Dejar en el Lienzo» arma el grupo real de notas conectadas y lo enseña en la VistaLienzo.
import { useEffect, useMemo, useState } from 'react'
import { PIEL_BASE } from '../tinta/piel'
import { vestirApp } from '../tinta/vestir'
import { ConsejoModelos } from '../v1/ConsejoModelos'
import { intencionesLienzo, leerSintesis, type Postura } from '../v1/consejo-modelos'
import { aplicar, type Lienzo, LIENZO_VACIO } from '../v1/lienzo/modelo'
import { VistaLienzo } from '../v1/lienzo/VistaLienzo'

const PREGUNTA = '¿Qué base de datos uso para una app de escritorio con sincronización?'
const TRES: Postura[] = [
  { motor: 'claude', motorNombre: 'Claude Code', estado: 'respondio', texto: 'SQLite local con una capa de sincronización por CRDT. Es la que menos fricción da en escritorio y funciona sin red.' },
  { motor: 'gemini', motorNombre: 'Gemini CLI', estado: 'respondio', texto: 'Postgres embebido no existe de forma seria; yo iría a SQLite + Litestream para el respaldo continuo, y Turso si quieres la sync gestionada.' },
  { motor: 'qwen', motorNombre: 'Qwen Code', estado: 'respondio', texto: 'SQLite. Para la sincronización, un log de operaciones propio antes que atarte a un servicio.' },
]
const SINTESIS_CRUDA = [
  'COINCIDEN: las tres eligen SQLite como base local para escritorio',
  'DISCREPAN: en la sincronización (CRDT · Litestream/Turso · log de operaciones propio)',
  'SÍNTESIS: Usa SQLite: es la apuesta común. Para la sync, empieza por un log de operaciones propio (control y cero ataduras) y deja Turso/Litestream como el atajo gestionado si el log se queda corto.',
].join('\n')

export function PiezaConsejoModelos({ tema }: { tema: 'noche' | 'dia' }) {
  useEffect(() => { vestirApp(PIEL_BASE, tema) }, [tema])
  const q = new URLSearchParams(location.search)
  const posturas = useMemo<Postura[]>(() => {
    if (q.get('solo') !== null) return [TRES[0], { motor: 'gemini', motorNombre: 'Gemini CLI', estado: 'fallo', texto: 'sin cuota' }]
    if (q.get('parcial') !== null) return [TRES[0], TRES[1], { motor: 'qwen', motorNombre: 'Qwen Code', estado: 'tarde', texto: 'no respondió a tiempo' }]
    return TRES
  }, [])
  const [sintesis, setSintesis] = useState<ReturnType<typeof leerSintesis>>(null)
  const [lienzo, setLienzo] = useState<Lienzo | null>(null)

  const dejarEnLienzo = (s: ReturnType<typeof leerSintesis>) => {
    let n = 0
    const nuevoId = () => `c${n++}`
    let l = LIENZO_VACIO
    for (const i of intencionesLienzo({ pregunta: PREGUNTA, posturas, sintesis: s, nuevoId })) l = aplicar(l, i, nuevoId).lienzo
    setLienzo(l)
  }

  // la síntesis llega un momento después (como un turno de Esme), leída de verdad por leerSintesis; &lienzo lo deja ya caído
  useEffect(() => { const t = setTimeout(() => { const s = leerSintesis(SINTESIS_CRUDA); setSintesis(s); if (q.get('lienzo') !== null) dejarEnLienzo(s) }, 500); return () => clearTimeout(t) }, [])

  if (lienzo) return (
    <div className="absolute inset-0">
      <VistaLienzo resultadoDe={async () => ''} inicial={lienzo} onGuardar={() => {}} tareas={[]} onLanzar={async () => 'x'} onAbrirTarea={() => {}} />
    </div>
  )
  return (
    <div className="absolute inset-0 mx-auto max-w-[1100px]">
      <ConsejoModelos pregunta={PREGUNTA} posturas={posturas} sintesis={sintesis} cargando={!sintesis} onLienzo={() => dejarEnLienzo(sintesis)} />
    </div>
  )
}
