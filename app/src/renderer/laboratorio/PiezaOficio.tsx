// La pieza de la interfaz v1 en marcha (?pieza=oficio&plantilla=esme.casa.despacho): el mismo OficioApp de la app, con
// tareas de ejemplo con la forma real del Taller (el modo web no tiene Taller). Sirve para ver Hoy lleno y probar la muesca.
import { useEffect, useState } from 'react'
import type { MotorTaller, TareaTaller } from '../lib/bridge'
import type { ItemLinea } from '../taller/linea'
import { PIEL_BASE } from '../tinta/piel'
import { conCapa, pielDelOficio } from '../v1/caracter-oficio'
import { EVENTO_INTERFAZ, leerPlantilla } from '../v1/interfaz'
import { vestirApp } from '../tinta/vestir'
import { OficioApp } from '../v1/OficioApp'
import { LienzoDeOficio } from '../v1/lienzo/LienzoDeOficio'
import { PLANTILLAS_CASA } from '../v1/plantillas-casa'

const AHORA = Date.now(), MIN = 60_000
const t = (x: Partial<TareaTaller> & { id: string; titulo: string }): TareaTaller => ({
  texto: x.titulo, motor: 'qwen-code', motorNombre: 'Qwen Code', carpeta: null, estado: 'lista', copia: null, inicio: AHORA - 20 * MIN, turnos: 1,
  herramientas: 3, cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null, actividad: [], opciones: [], modelo: null, actividadMs: 0, ...x,
}) as TareaTaller

const TAREAS: TareaTaller[] = [
  t({ id: 'a', titulo: 'Contestación al expediente 214/26', estado: 'esperando', motor: 'esme', motorNombre: 'Esme', inicio: AHORA - 4 * MIN,
    etiquetas: ['escrito', 'expediente-214-26'], permiso: { titulo: 'Guardar el borrador en escritos/214-26-contestacion.docx', opciones: [{ id: 'si', nombre: 'Permitir', tipo: 'allow_once' }, { id: 'siempre', nombre: 'Siempre', tipo: 'allow_always' }, { id: 'no', nombre: 'No', tipo: 'reject_once' }] } }),
  t({ id: 'b', titulo: 'Burofax a la aseguradora de Martín', estado: 'lista', fin: AHORA - 9 * MIN, cambios: { ficheros: 1, mas: 48, menos: 0, lista: [] }, etiquetas: ['escrito', 'martin'] }),
  t({ id: 'c', titulo: 'Jurisprudencia sobre cláusulas suelo (2024–2026)', etiquetas: ['jurisprudencia'], estado: 'trabajando', motor: 'gemini', motorNombre: 'Gemini CLI', inicio: AHORA - 14 * MIN }),
  t({ id: 'd', titulo: 'Recurso de Ortega: revisión final', estado: 'lista', fin: AHORA - 3 * 60 * MIN, cambios: { ficheros: 2, mas: 214, menos: 30, lista: [] }, aplicada: { cuando: AHORA - 2 * 60 * MIN, modo: 'carpeta', ficheros: 2 } }),
  t({ id: 'e', titulo: 'Escritos del expediente Ruiz', estado: 'parada', motor: 'opencode', motorNombre: 'OpenCode', inicio: AHORA - 26 * 60 * MIN }),
]
const MOTORES = [{ id: 'esme', nombre: 'Esme', instalado: true }, { id: 'qwen-code', nombre: 'Qwen Code', instalado: true }, { id: 'gemini', nombre: 'Gemini CLI', instalado: true },
  { id: 'opencode', nombre: 'OpenCode', instalado: true }, { id: 'claude', nombre: 'Claude Code', instalado: true }] as MotorTaller[]

// la línea de la contestación, para ver el documento (?pieza=oficio&abrir=a)
const LINEAS: Record<string, ItemLinea[]> = { a: [
  { tipo: 'usuario', clave: 'u', texto: 'Prepara la contestación a la demanda del expediente 214/26 con nuestra plantilla de 2025.' },
  { tipo: 'herencia', clave: 'm', tokens: 420, recuerdos: 3 },
  { tipo: 'texto', clave: 't1', texto: 'He leído la demanda y el expediente. La contraparte reclama **12.400 €** por daños; los hechos tercero y quinto no cuadran con las facturas que tenemos.' },
  { tipo: 'herramienta', clave: 'h1', id: 'h1', titulo: 'Leer expedientes/214-26/demanda.pdf', estado: 'completed' },
  { tipo: 'herramienta', clave: 'h2', id: 'h2', titulo: 'Leer plantillas/contestacion-2025.docx', estado: 'completed' },
  { tipo: 'herramienta', clave: 'h3', id: 'h3', titulo: 'Buscar jurisprudencia sobre lucro cesante', estado: 'completed' },
  { tipo: 'texto', clave: 't2', texto: 'El borrador está listo: niega los hechos tercero y quinto con las facturas como prueba, y cita dos sentencias de la Audiencia de Valencia. Antes de guardarlo en la carpeta de escritos, necesito tu permiso.' },
] }

export function PiezaOficio({ tema }: { tema: 'noche' | 'dia' }) {
  const q = new URLSearchParams(location.search)
  const abierta = q.get('abrir') ? { id: q.get('abrir')!, n: 1 } : null
  const [plId, setPlId] = useState(q.get('plantilla') ?? 'esme.casa.esme')
  useEffect(() => { const f = () => setPlId(leerPlantilla()); addEventListener(EVENTO_INTERFAZ, f); return () => removeEventListener(EVENTO_INTERFAZ, f) }, [])
  const plantilla = PLANTILLAS_CASA.find((p) => p.id === plId) ?? PLANTILLAS_CASA[0]
  // &capa: una capa de usuario de ejemplo (más compacta, otra palabra, un miembro menos) para ver que las capas funcionan
  const capa = q.get('capa') !== null ? { densidad: 'compacta' as const, vocabulario: { hoy: 'Mi día' }, equipo: { agenda: null } } : {}
  const car = conCapa(plantilla.caracter, capa)
  useEffect(() => { vestirApp(pielDelOficio(PIEL_BASE, car), tema) }, [tema, car])
  return (
    <div className="absolute inset-0">
      <OficioApp plantilla={plantilla} plantillas={PLANTILLAS_CASA} caracter={car} tareas={q.get('vacio') !== null ? [] : TAREAS} motores={q.get('vacio') === 'sin-motores' ? [] : MOTORES} vivo
        onEncargar={() => {}} onResponder={() => {}} onAbrir={() => {}} abierta={abierta} lineas={LINEAS} cargar={() => {}}
        onSeguir={() => {}} onCorregir={() => {}} onTaller={() => {}} onEtiquetar={() => {}}
        {...(q.get('bienvenida') !== null ? { bienvenida: Number(q.get('bienvenida')) } : {})}
        vista={({ vista }) => vista === 'esme.lienzo'
          ? <LienzoDeOficio plantilla={plantilla.id} tareas={TAREAS} onLanzar={async () => 'c'} onAbrirTarea={() => {}} />
          : <p className="p-8 text-texto-2">Aquí va la vista «{vista}» de la app.</p>} />
    </div>
  )
}
