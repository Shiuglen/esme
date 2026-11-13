// js-yaml no trae tipos y solo usamos `load` (en la v4 es seguro por defecto: no ejecuta etiquetas de JS).
declare module 'js-yaml' {
  export function load(texto: string, opciones?: { json?: boolean; filename?: string }): unknown
}
