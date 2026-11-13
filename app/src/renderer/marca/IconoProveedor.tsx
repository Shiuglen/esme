// El icono de un proveedor. Los SVG vienen de @lobehub/icons-static-svg y entran en el paquete al compilar (solo los
// que Esme nombra). Un proveedor sin icono sale con su inicial: nunca un hueco.
import { cn } from '../lib/cn'
import { ICONO_DE_PROVEEDOR } from './iconos-de-proveedor'

const SVG = import.meta.glob<string>('../../../node_modules/@lobehub/icons-static-svg/icons/{claude-color,openai,gemini-color,grok,githubcopilot,qwen-color,cursor,kimi-color,mistral-color,zai,openrouter,deepseek-color,groq,together-color,fireworks-color,cerebras-color,perplexity-color,opencode}.svg', { eager: true, query: '?raw', import: 'default' })
const POR_NOMBRE = new Map(Object.entries(SVG).map(([ruta, svg]) => [ruta.slice(ruta.lastIndexOf('/') + 1, -4), svg]))

export function IconoProveedor({ de, nombre, px = 22, className }: { de: string; nombre: string; px?: number; className?: string }) {
  const svg = POR_NOMBRE.get(ICONO_DE_PROVEEDOR[de] ?? '')
  if (!svg) return <span aria-hidden className={cn('grid place-items-center font-medium text-texto-2', className)} style={{ fontSize: px * 0.62, width: px, height: px }}>{nombre.slice(0, 1).toUpperCase()}</span>
  return <span aria-hidden className={cn('grid place-items-center text-texto', className)} style={{ fontSize: px, width: px, height: px }} dangerouslySetInnerHTML={{ __html: svg }} />
}
