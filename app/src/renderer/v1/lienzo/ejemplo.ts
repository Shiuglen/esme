// Un lienzo de ejemplo (el caso Ortega): lo usan el laboratorio y el arnés que lo pasa por el validador del kit.
import { LIENZO_VACIO, type Lienzo } from './modelo'

export const LIENZO_EJEMPLO: Lienzo = { ...LIENZO_VACIO, piezas: [
  { id: 'g', tipo: 'grupo', x: -60, y: -80, ancho: 900, alto: 470, titulo: 'Caso Ortega', color: '5' },
  { id: 'demanda', tipo: 'nota', x: 0, y: 0, ancho: 260, alto: 132, texto: 'La contraparte reclama 12.400 € por daños.\nLos hechos tercero y quinto no cuadran con las facturas.' },
  { id: 'facturas', tipo: 'documento', x: 0, y: 220, ancho: 260, alto: 96, ruta: 'expedientes/214-26/facturas-2025.pdf' },
  { id: 'clausula', tipo: 'nota', x: 480, y: 0, ancho: 260, alto: 132, texto: 'Ortega firmó con cláusula suelo en 2019.\nRevisar si la demanda la menciona.', color: '3' },
  { id: 'boe', tipo: 'enlace', x: 480, y: 220, ancho: 260, alto: 96, url: 'https://www.boe.es/buscar/act.php?id=BOE-A-2000-323' },
  { id: 'juris', tipo: 'nota', x: 1080, y: 0, ancho: 260, alto: 132, texto: 'Sentencias de la Audiencia de Valencia sobre cláusula suelo (2024–2026).' },
  { id: 'escrito', tipo: 'tarea', x: 1080, y: 220, ancho: 280, alto: 104, texto: 'Contestación a la demanda' },
  { id: 'prueba', tipo: 'nota', x: 0, y: 470, ancho: 300, alto: 110, texto: 'Las facturas prueban que los hechos tercero y quinto son falsos.' },
], conexiones: [
  { id: 'c1', desde: 'facturas', hasta: 'demanda', tipo: 'enlace', etiqueta: 'contradice' },
  { id: 'c2', desde: 'boe', hasta: 'clausula', tipo: 'enlace', etiqueta: 'base legal' },
  { id: 'f1', desde: 'clausula', hasta: 'juris', tipo: 'flujo', orden: 'Busca jurisprudencia que la respalde' },
  { id: 'f2', desde: 'juris', hasta: 'escrito', tipo: 'flujo', orden: 'Redacta la contestación con estas sentencias' },
] }
