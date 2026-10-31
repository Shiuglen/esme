// El mismo contenido para las tres direcciones de la v1 (Mesa, Oficio y Bandeja): así se compara la interfaz y no lo que
// cuenta. Son datos de ejemplo de un día de trabajo, no los de nadie.
export type Estado = 'te-necesita' | 'en-marcha' | 'terminado' | 'quieto'
export type Asunto = {
  id: string; titulo: string; estado: Estado; quien: string; cuando: string
  resumen: string; pide?: string; ficheros?: { ruta: string; mas: number; menos: number }[]
}
export type Agente = { id: string; nombre: string; puesto: string; estado: 'trabajando' | 'esperando' | 'lista' | 'parada' | 'error'; enQue: string }

export type PlantillaDemo = {
  id: string; nombre: string; para: string
  secciones: { id: string; nombre: string; cuenta?: number }[]
  agentes: Agente[]
  asuntos: Asunto[]
  ordenes: string[]                        // lo que ofrece la barra de órdenes
  memoria: string[]                         // lo que la plantilla trae sabido
  piel: { fondo: string; superficie: string; texto: string; texto2: string; linea: string; acento: string; letra: string; titulos: string; mono: string }
}

const MONO = '"JetBrains Mono Variable", ui-monospace, monospace'

export const HACKER: PlantillaDemo = {
  id: 'hacker', nombre: 'Auditoría ofensiva', para: 'Pentesters y equipos rojos con permiso firmado',
  secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'objetivos', nombre: 'Objetivos', cuenta: 3 }, { id: 'hallazgos', nombre: 'Hallazgos', cuenta: 7 },
    { id: 'terminal', nombre: 'Terminal' }, { id: 'informes', nombre: 'Informes', cuenta: 1 }],
  agentes: [
    { id: 'recon', nombre: 'Reconocimiento', puesto: 'mapea la superficie', estado: 'trabajando', enQue: 'subdominios de staging.acme.test' },
    { id: 'revisor', nombre: 'Revisor', puesto: 'lee el código', estado: 'esperando', enQue: 'quiere ejecutar nuclei' },
    { id: 'redactor', nombre: 'Redactor', puesto: 'escribe el informe', estado: 'lista', enQue: 'borrador del hallazgo H-4' },
  ],
  asuntos: [
    { id: 'a1', titulo: 'Permiso para lanzar nuclei contra staging', estado: 'te-necesita', quien: 'Revisor', cuando: 'hace 3 min',
      resumen: 'Quiere ejecutar 412 plantillas sobre staging.acme.test. Está dentro del alcance firmado (anexo B).', pide: 'nuclei -l objetivos.txt -severity medium,high' },
    { id: 'a2', titulo: 'IDOR en /api/facturas/{id}', estado: 'te-necesita', quien: 'Redactor', cuando: 'hace 12 min',
      resumen: 'El hallazgo H-4 está redactado con su prueba. Falta tu visto bueno antes de pasarlo al informe.' },
    { id: 'a3', titulo: 'Mapa de subdominios de staging', estado: 'en-marcha', quien: 'Reconocimiento', cuando: 'desde hace 9 min', resumen: '38 de ~60 resueltos. 4 con certificados caducados.' },
    { id: 'a4', titulo: 'Cabeceras de seguridad del panel', estado: 'terminado', quien: 'Revisor', cuando: 'hoy, 10:42', resumen: 'Falta CSP en 3 rutas; HSTS bien.',
      ficheros: [{ ruta: 'hallazgos/H-3.md', mas: 41, menos: 0 }] },
    { id: 'a5', titulo: 'Repetir el escaneo de puertos el lunes', estado: 'quieto', quien: 'Rutina', cuando: 'lun 09:00', resumen: 'Rutina semanal.' },
  ],
  ordenes: ['Nuevo objetivo…', 'Resumir hallazgos para el cliente', 'Comparar con el escaneo anterior', 'Abrir terminal en la jaula'],
  memoria: ['Alcance firmado: *.acme.test, sin producción', 'Formato de informe: OWASP + CVSS 4.0', 'El cliente prefiere hallazgos con vídeo'],
  piel: { fondo: '#07090a', superficie: '#0d1211', texto: '#d6f5e3', texto2: '#7fa596', linea: '#1b2a25', acento: '#3ef0a0', letra: MONO, titulos: MONO, mono: MONO },
}

export const ABOGADA: PlantillaDemo = {
  id: 'abogada', nombre: 'Despacho', para: 'Abogadas y abogados que llevan expedientes',
  secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'expedientes', nombre: 'Expedientes', cuenta: 12 }, { id: 'plazos', nombre: 'Plazos', cuenta: 3 },
    { id: 'escritos', nombre: 'Escritos', cuenta: 5 }, { id: 'jurisprudencia', nombre: 'Jurisprudencia' }],
  agentes: [
    { id: 'pasante', nombre: 'Pasante', puesto: 'busca jurisprudencia', estado: 'trabajando', enQue: 'STS sobre cláusulas suelo, 2024–2026' },
    { id: 'redactora', nombre: 'Redactora', puesto: 'prepara escritos', estado: 'esperando', enQue: 'demanda de Martín: falta un dato' },
    { id: 'agenda', nombre: 'Agenda', puesto: 'vigila los plazos', estado: 'lista', enQue: '3 plazos esta semana' },
  ],
  asuntos: [
    { id: 'b1', titulo: '¿Fecha exacta de la firma del contrato de Martín?', estado: 'te-necesita', quien: 'Redactora', cuando: 'hace 5 min',
      resumen: 'La demanda está lista salvo un dato: el contrato dice «marzo de 2019» y la escritura, «12/04/2019». ¿Cuál vale?', pide: 'Elige una: 03/2019 · 12/04/2019' },
    { id: 'b2', titulo: 'Plazo de contestación: expediente 214/26', estado: 'te-necesita', quien: 'Agenda', cuando: 'vence el jueves', resumen: 'Quedan 2 días hábiles. El borrador está al 80 %.' },
    { id: 'b3', titulo: 'Jurisprudencia: cláusulas suelo', estado: 'en-marcha', quien: 'Pasante', cuando: 'desde hace 14 min', resumen: '11 sentencias leídas, 4 relevantes.' },
    { id: 'b4', titulo: 'Recurso de Ortega', estado: 'terminado', quien: 'Redactora', cuando: 'hoy, 9:30', resumen: 'Revisado y presentado por LexNET.',
      ficheros: [{ ruta: 'escritos/ortega-recurso.docx', mas: 214, menos: 30 }] },
    { id: 'b5', titulo: 'Revisar honorarios del trimestre', estado: 'quieto', quien: 'Rutina', cuando: 'vie 17:00', resumen: 'Rutina trimestral.' },
  ],
  ordenes: ['Nuevo expediente…', 'Redactar un burofax', 'Buscar jurisprudencia de…', 'Calcular un plazo'],
  memoria: ['Tus clientes prefieren el trato de usted', 'Plantilla de demanda: la tuya, de 2025', 'Juzgados de Valencia: sede en Ciudad de la Justicia'],
  piel: { fondo: '#f4efe6', superficie: '#fbf8f2', texto: '#1d1a16', texto2: '#5d564c', linea: '#e1d9cb', acento: '#8f2a1c',
    letra: '"Instrument Sans Variable", "Helvetica Neue", Arial, sans-serif', titulos: '"Newsreader Variable", Georgia, serif', mono: MONO },
}

export const PLANTILLAS_DEMO = { hacker: HACKER, abogada: ABOGADA }
export const NOMBRE_ESTADO: Record<Estado, string> = { 'te-necesita': 'Te necesita', 'en-marcha': 'En marcha', terminado: 'Terminado', quieto: 'Quieto' }
