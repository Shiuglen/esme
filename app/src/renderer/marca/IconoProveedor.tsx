// El icono de un proveedor. Los SVG vienen de @lobehub/icons-static-svg y entran en el paquete al compilar (solo los
// que Esme nombra). Los de siempre van dentro; los del catálogo (108 proveedores) se cargan al verse por primera vez y
// se quedan en memoria. Un proveedor sin icono sale con su inicial: nunca un hueco.
import { useEffect, useState } from 'react'
import { cn } from '../lib/cn'
import { ICONO_DE_PROVEEDOR, ICONO_DEL_CATALOGO } from './iconos-de-proveedor'

const SVG = import.meta.glob<string>('../../../node_modules/@lobehub/icons-static-svg/icons/{claude-color,openai,gemini-color,grok,githubcopilot,qwen-color,cursor,kimi-color,mistral-color,zai,openrouter,deepseek-color,groq,together-color,fireworks-color,cerebras-color,perplexity-color,opencode}.svg', { eager: true, query: '?raw', import: 'default' })
const POR_NOMBRE = new Map(Object.entries(SVG).map(([ruta, svg]) => [ruta.slice(ruta.lastIndexOf('/') + 1, -4), svg]))
const PEREZOSOS = import.meta.glob<string>('../../../node_modules/@lobehub/icons-static-svg/icons/{ai21,aihubmix-color,aimlapi,alibaba-color,anthropic,arcee-color,azure-color,baseten,bedrock-color,bytedance-color,cerebras-color,chutes,cline,cloudflare-color,cohere-color,commandcode,crusoe-color,deepinfra-color,deepseek-color,digitalocean,elevenlabs,empiriolabs-color,fireworks-color,friendli,github,gmicloud,google-color,greenpt-color,groq,huggingface-color,ibm,inception,inceptron-color,inference,kimi-color,kling-color,liquid,llmgateway,lmstudio,longcat-color,meta-color,minimax-color,mistral-color,modelscope-color,moonshot,morph-color,nebius,nova-color,novita-color,nvidia-color,ollama,openai,opencode,openrouter-color,perplexity-color,poe-color,poolside-color,qiniu-color,reflection-color,sakana-color,sambanova-color,sensenova-color,siliconcloud-color,snowflake-color,stepfun-color,submodel-color,tencent-color,together-color,upstage-color,venice-color,vercel,vllm-color,volcengine-color,wandb-color,xai,xiaomimimo,zai,zenmux,zhipu-color}.svg', { query: '?raw', import: 'default' })
const CARGAR = new Map(Object.entries(PEREZOSOS).map(([ruta, f]) => [ruta.slice(ruta.lastIndexOf('/') + 1, -4), f]))

/** El nombre del fichero de su marca, de los de siempre o del catálogo. */
const marcaDe = (de: string): string | undefined => ICONO_DE_PROVEEDOR[de] ?? ICONO_DEL_CATALOGO[de]

/** El SVG de una marca: al momento si ya está, y si no, cuando llegue (una vez por marca). */
function useSvg(marca: string | undefined): string | undefined {
  const [, setListo] = useState(0)
  const svg = marca ? POR_NOMBRE.get(marca) : undefined
  useEffect(() => {
    if (!marca || svg) return
    const cargar = CARGAR.get(marca)
    if (!cargar) return
    let vivo = true
    void cargar().then((x) => { POR_NOMBRE.set(marca, x); if (vivo) setListo((n) => n + 1) }).catch(() => {})
    return () => { vivo = false }
  }, [marca, svg])
  return svg
}

export function IconoProveedor({ de, nombre, px = 22, className }: { de: string; nombre: string; px?: number; className?: string }) {
  const svg = useSvg(marcaDe(de))
  if (!svg) return <span aria-hidden className={cn('grid place-items-center font-medium text-texto-2', className)} style={{ fontSize: px * 0.62, width: px, height: px }}>{nombre.slice(0, 1).toUpperCase()}</span>
  return <span aria-hidden className={cn('grid place-items-center text-texto', className)} style={{ fontSize: px, width: px, height: px }} dangerouslySetInnerHTML={{ __html: svg }} />
}
