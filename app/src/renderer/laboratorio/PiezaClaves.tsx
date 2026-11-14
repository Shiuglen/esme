// La pieza de las claves y las conexiones (?pieza=claves): los Ajustes de verdad con un puente de mentira, para ver
// «Tus IAs» sin la app de escritorio, con la piel de la casa. El enchufe de mentira usa el catálogo real de models.dev
// (13-nov) y el `conexionesDe` de verdad; en este ordenador hay un Ollama y un LM Studio encendidos, un llama.cpp apagado
// y un vLLM de la oficina. Tu dirección: «:8000» contesta como vLLM, «:4000» pide una clave y lo demás no contesta. Las tarjetas las calcula el `componer` de verdad con hechos de
// mentira: Claude con sus dos ventanas, ChatGPT sin cuota, Gemini sin comprobar y varias claves. `&vacio` empieza sin nada.
// Una clave que contenga «mal» la rechaza el proveedor; una «sk-or-…» pegada en otra fila es de otro proveedor. Nada sale
// a la red y no se guarda nada.
import { Uso } from '../paginas/Uso'
import { useEffect, useState } from 'react'
import catalogoCrudo from '../../main/enchufe/fixtures/modelsdev-proveedores-2026-11-13.json'
import type { ProveedorCatalogo } from '../../main/catalogo/modelsdev'
import { conexionesDe, type Detectada, type Propia } from '../../main/enchufe/conexiones'
import type { VistaConexion } from '../../main/enchufe/servicio'
import type { ProviderInfo } from '../../main/providers'
import { PIEL_BASE } from '../tinta/piel'
import { vestirApp } from '../tinta/vestir'
import { Ajustes } from '../paginas/Ajustes'
import { TusConexiones } from '../paginas/TusConexiones'
import type { EstadoClaveVista, ProviderView } from '../lib/bridge'
import { componer } from '../../main/conexiones/componer'

type Fila = Omit<ProviderView, 'hasKey'>
const BASE: Fila[] = [
  { id: 'ollama', label: 'Ollama (local)', local: true, needsKey: false, retainsData: false },
  { id: 'anthropic', label: 'Anthropic (Claude)', local: false, needsKey: true, retainsData: false, claveEn: 'https://console.anthropic.com/settings/keys' },
  { id: 'openai', label: 'OpenAI', local: false, needsKey: true, retainsData: false, claveEn: 'https://platform.openai.com/api-keys' },
  { id: 'google', label: 'Google (Gemini)', local: false, needsKey: true, retainsData: false, claveEn: 'https://aistudio.google.com/apikey' },
  { id: 'openrouter', label: 'OpenRouter', local: false, needsKey: true, retainsData: 'depends', claveEn: 'https://openrouter.ai/settings/keys' },
  { id: 'deepseek', label: 'DeepSeek', local: false, needsKey: true, retainsData: true, claveEn: 'https://platform.deepseek.com/api_keys' },
  { id: 'groq', label: 'Groq', local: false, needsKey: true, retainsData: false, claveEn: 'https://console.groq.com/keys' },
  { id: 'perplexity', label: 'Perplexity', local: false, needsKey: true, retainsData: 'depends', claveEn: 'https://www.perplexity.ai/settings/api' },
]

/** El catálogo de models.dev con la forma que usa Esme (lo justo para contar modelos y gratis). La muestra guardada trae
 *  un modelo por proveedor: aquí cada uno lleva una cuenta inventada pero estable, para que la lista parezca la de verdad. */
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
const inventados = (id: string) => { const h = hash(id), n = 3 + (h % 140), g = h % 4 === 0 ? 1 + (h % 5) : 0; return Array.from({ length: n }, (_, i) => ({ id: `${id}-m${i}`, name: undefined as string | undefined, cost: i < g ? { input: 0, output: 0 } : { input: 1, output: 2 } })) }
const CATALOGO: ProveedorCatalogo[] = Object.values(catalogoCrudo as Record<string, { id: string; name: string; env?: string[]; npm?: string; api?: string; doc?: string; models?: Record<string, { name?: string; cost?: { input?: number; output?: number } }> }>)
  .map((p) => ({ id: p.id, nombre: p.name, env: p.env ?? [], npm: p.npm, api: p.api, doc: p.doc,
    modelos: [...Object.entries(p.models ?? {}), ...inventados(p.id).map((m) => [m.id, m] as const)].map(([id, m]) => ({ id, nombre: m.name ?? id, proveedor: p.id, contexto: 0, salida: 0, coste: { entrada: m.cost?.input ?? 0, salida: m.cost?.output ?? 0 }, herramientas: true, razonamiento: false, modalidades: [], pesosAbiertos: false, gratis: !!m.cost && m.cost.input === 0 && m.cost.output === 0 })) }))
  .filter((p) => p.modelos.length > 0)

/** El enchufe de mentira: lo de verdad calcula la lista; aquí se guarda lo que conectas mientras la página vive. */
function enchufeFalso(alCambiar: () => void) {
  const espera = (ms = 450) => new Promise((r) => setTimeout(r, ms))
  const fijas = BASE.map((p) => ({ id: p.id, label: p.label, local: p.local, needsKey: p.needsKey, retainsData: p.retainsData, claveEn: p.claveEn, baseURL: p.id === 'ollama' ? 'http://127.0.0.1:11434' : `https://api.${p.id}.com/v1` })) as unknown as ProviderInfo[]
  fijas.push({ id: 'llamacpp', label: 'llama.cpp', local: true, needsKey: false, retainsData: false, baseURL: 'http://127.0.0.1:8080/v1' } as unknown as ProviderInfo)
  const propias: Propia[] = [{ id: 'propia:vllm-oficina', nombre: 'vLLM de la oficina', dialecto: 'openai-compatible', baseURL: 'http://llm.oficina.lan:8000/v1', local: false, conClave: false, servidor: 'vllm', creada: new Date().toISOString() }]
  const detectadas: Detectada[] = [
    { id: 'ollama', nombre: 'Ollama', servidor: 'ollama', dialecto: 'ollama', baseURL: 'http://127.0.0.1:11434', modelos: [{ id: 'qwen3:8b' }, { id: 'llama3.2:3b' }, { id: 'gemma3:12b' }] },
    { id: 'local:lmstudio', nombre: 'LM Studio', servidor: 'lmstudio', dialecto: 'openai-compatible', baseURL: 'http://127.0.0.1:1234/v1', modelos: [{ id: 'mistral-small-3.2' }, { id: 'phi-4' }] },
  ]
  const conClave = new Set<string>(), automatica: Record<string, boolean> = { ollama: true }
  const vista = (): VistaConexion[] => conexionesDe({ fijas, catalogo: CATALOGO, propias, detectadas }).map((c) => {
    const viva = detectadas.some((d) => d.id === c.id) || c.origen === 'propia'
    const guardada = conClave.has(c.id)
    const conectada = c.dialecto !== null && (c.local ? viva : c.origen === 'propia' || guardada || c.clave === 'no')
    return { ...c, conectada, automatica: conectada && (automatica[c.id] ?? false), claveGuardada: guardada, estadoClave: guardada ? 'comprobada' : null,
      faltan: conectada ? [] : c.dialecto === null ? [] : c.local ? ['encendido'] : ['clave'], tusCampos: {}, viva: c.local ? detectadas.some((d) => d.id === c.id) : viva }
  })
  const nombre = (id: string) => vista().find((v) => v.id === id)?.nombre ?? id
  return {
    conClave,
    api: {
      lista: async () => vista(),
      conectar: async (o: { id: string; clave?: string }) => {
        await espera()
        if ((o.clave ?? '').includes('mal')) return { ok: false, error: `${nombre(o.id)} rechazó la clave (401): revisa que esté entera y que siga activa en su página.` }
        conClave.add(o.id); alCambiar()
        return { ok: true, estado: 'valida', detalle: `${nombre(o.id)} aceptó la clave.` }
      },
      desconectar: async (id: string) => { conClave.delete(id); alCambiar(); return { ok: true } },
      automatica: async (id: string, si: boolean) => { await espera(200); automatica[id] = si; return { ok: true } },
      locales: async () => { await espera(900); return vista().filter((v) => v.local) },
      detectar: async (url: string, clave?: string) => {
        await espera(800)
        if (url.includes(':8000')) return { ok: true, dialecto: 'openai-compatible', baseURL: `${url.replace(/\/v1$/, '')}/v1`, servidor: 'vllm', clave: 'no-hace-falta', modelos: [{ id: 'Qwen/Qwen3-32B' }, { id: 'meta-llama/Llama-3.3-70B-Instruct' }, { id: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-14B' }] }
        if (url.includes(':4000')) return clave && !clave.includes('mal')
          ? { ok: true, dialecto: 'openai-compatible', baseURL: url, servidor: 'litellm', clave: 'aceptada', modelos: [{ id: 'gpt-4.1' }, { id: 'claude-sonnet-5-5' }] }
          : { ok: false, motivo: clave ? 'clave-rechazada' : 'pide-clave', detalle: clave ? 'Contesta, pero no acepta esa clave.' : 'Contesta, pero pide una clave para enseñar sus modelos.', dialecto: 'openai-compatible', baseURL: url }
        return { ok: false, motivo: 'sin-respuesta', detalle: `Nada contesta en ${url.replace(/^https?:\/\//, '')}. Comprueba que esté encendido y que la dirección sea la buena.` }
      },
      anadir: async (o: { url: string; nombre?: string; dialecto?: string }) => {
        await espera()
        const id = `propia:${(o.nombre ?? 'mia').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
        propias.push({ id, nombre: o.nombre ?? o.url, dialecto: (o.dialecto ?? 'openai-compatible') as Propia['dialecto'], baseURL: o.url, local: /localhost|127\./.test(o.url), conClave: false, creada: new Date().toISOString() })
        alCambiar()
        return { ok: true, conexion: { ...vista().find((v) => v.id === id)!, modelos: 3 } }
      },
      quitar: async (id: string) => { const i = propias.findIndex((p) => p.id === id); if (i >= 0) propias.splice(i, 1); alCambiar(); return { ok: true } },
      modelos: async () => ({ ok: true, modelos: [] }), dialectos: async () => ({}),
    },
  }
}

const vacio = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : vacio()), apply: () => Promise.resolve([]) })
/** Lo que se da, y lo demás vacío: el resto de `taller` sigue sin estar. */
const conVacio = (o: Record<string, unknown>): unknown => new Proxy(o, { get: (t, k) => (k in t ? t[k as string] : vacio()) })

function instalar(conClaves: boolean) {
  const avisos = new Set<() => void>()
  const enchufe = enchufeFalso(() => avisos.forEach((f) => f()))
  const estado: Record<string, EstadoClaveVista> = conClaves ? { openrouter: 'comprobada', openai: 'sin-comprobar', groq: 'rechazada', deepseek: 'ilegible' } : {}
  const ahora = new Date().toISOString()
  const nombre = (id: string) => BASE.find((p) => p.id === id)?.label ?? id
  const lista = () => BASE.map((p) => ({ ...p, clave: estado[p.id] ?? null, claveCuando: estado[p.id] ? ahora : undefined, hasKey: !p.needsKey || (!!estado[p.id] && estado[p.id] !== 'ilegible') }))
  const espera = () => new Promise((r) => setTimeout(r, 450))
  const H = 3_600_000
  const conexiones = () => {
    const ahora = Date.now()
    return componer({
      motores: conClaves ? [{ id: 'claude-code', instalado: true }, { id: 'codex', instalado: true }, { id: 'gemini', instalado: true }] : [],
      claves: [...BASE.filter((p) => p.needsKey).map((p) => ({ id: p.id, nombre: p.label, guardada: !!estado[p.id], estado: estado[p.id] ?? null })),
        ...[...enchufe.conClave].map((id) => ({ id, nombre: CATALOGO.find((c) => c.id === id)?.nombre ?? id, guardada: true, estado: 'comprobada' as const }))],
      sesion: { 'claude-code': conClaves ? true : null },
      lecturas: conClaves ? {
        // ?extra: Claude con su ventana de 5 h acabada y gastando uso extra de pago
        claude: new URLSearchParams(location.search).has('extra')
          ? { fuente: 'Claude Code', leido: ahora - 60_000, extra: 'gastando', ventanas: [{ clase: '5h', usado: 100, renueva: ahora + 1.6 * H, agotada: false }, { clase: 'semana', usado: 64, renueva: ahora + 4.2 * 24 * H, agotada: false }] }
          : { fuente: 'Claude Code', leido: ahora - 4 * 60_000, ventanas: [{ clase: '5h', usado: 62, renueva: ahora + 2.24 * H, agotada: false }, { clase: 'semana', usado: 38, renueva: ahora + 4.2 * 24 * H, agotada: false }] },
        chatgpt: { fuente: 'Codex', leido: ahora - 21 * 60_000, plan: 'plus', ventanas: [{ clase: '5h', usado: 100, renueva: ahora + 0.78 * H, agotada: true }, { clase: 'semana', usado: 71, renueva: ahora + 2.6 * 24 * H, agotada: false }] },
        // tu clave de OpenRouter: con un tope de 20 $ al mes y lo gastado; ?gratis, quien aún no ha pagado nunca
        'clave:openrouter': new URLSearchParams(location.search).has('gratis')
          ? { fuente: 'OpenRouter', leido: ahora - 2 * 60_000, ventanas: [{ clase: 'gratis', usado: 26, renueva: ahora + 9.5 * H, agotada: false, de: 50 }], gasto: { dia: 0, semana: 0, mes: 0 } }
          : { fuente: 'OpenRouter', leido: ahora - 2 * 60_000, ventanas: [{ clase: 'mes', usado: 36, renueva: ahora + 18.4 * 24 * H, agotada: false, de: 20, unidad: 'usd' }], gasto: { dia: 0.42, semana: 3.1, mes: 7.25 } },
      } : {},
      tropiezos: {}, buenas: conClaves ? { 'claude-code': ahora - 4 * 60_000 } : {}, ahora, sinSalidaMs: 6 * H,
    })
  }
  const falso = new Proxy({
    conexiones: { lista: async () => conexiones(), refrescar: async () => {}, onCambio: (f: () => void) => { avisos.add(f); return () => avisos.delete(f) } },
    enchufe: enchufe.api,
    // con quién aciertas (main/taller/por-proveedor.ts): Claude acierta casi siempre, ChatGPT a medias y la clave de
    // OpenRouter, barata pero floja; con &acierta=pocas, ninguna llega a las 5 tareas y no se compara arriba
    taller: conVacio({ porProveedor: async () => (!conClaves ? [] : new URLSearchParams(location.search).get('acierta') === 'pocas'
      ? [{ proveedor: 'claude', forma: 'suscripcion', tareas: 3, bien: 3, corregidas: 0, coste: 0.9, porBien: 0.3, peso: 120_000, pesoPorBien: 40_000, ultima: Date.now() - 3_600_000 }]
      : [
        { proveedor: 'claude', forma: 'suscripcion', tareas: 23, bien: 20, corregidas: 3, coste: 6.9, porBien: 0.345, peso: 820_000, pesoPorBien: 41_000, ultima: Date.now() - 3_600_000 },
        { proveedor: 'chatgpt', forma: 'suscripcion', tareas: 8, bien: 5, corregidas: 1, coste: null, porBien: null, peso: 310_000, pesoPorBien: 62_000, ultima: Date.now() - 26 * 3_600_000 },
        { proveedor: 'clave:openrouter', forma: 'clave', tareas: 11, bien: 4, corregidas: 2, coste: 0.13, porBien: 0.0325, peso: 990_000, pesoPorBien: 247_500, ultima: Date.now() - 2 * 86_400_000 },
      ]) }),
    // cuando cierras Esme: una tarea trabajando y el ordenador despierto por ella
    fondo: (() => {
      const oyentes = new Set<(e: unknown) => void>()
      const e = {
        preferencias: { alCerrar: 'auto', conElOrdenador: 'auto', retomar: 'si', despierto: 'trabajando', avisos: 'todo' } as Record<string, string>,
        arranque: { disponible: true, activo: false }, despierto: true,
        resumen: 'Claude trabaja en «Arreglar el login con Google»; si cierras la ventana, Esme sigue junto al reloj.',
        pendiente: { trabajando: 1, teNecesitan: 0, programados: 0, proxima: null }, teNecesitan: [], alVolver: null,
      }
      return {
        estado: async () => structuredClone(e),
        ajustar: async (c: Record<string, string>) => { Object.assign(e.preferencias, c); oyentes.forEach((f) => f(structuredClone(e))); return { ok: true } },
        onCambio: (f: (e: unknown) => void) => { oyentes.add(f); return () => oyentes.delete(f) },
      }
    })(),
    lanzador: { estado: async () => ({ atajo: 'Ctrl+Alt+Espacio', registrado: true }), alternar: () => {} },
    providers: { list: async () => lista(), models: async () => ({ ok: true, models: [] }) },
    keys: {
      status: async () => ({ secure: true, backend: 'gnome_libsecret' }),
      set: async (id: string, v: string) => {
        await espera()
        const c = v.trim().replace(/^["']|["']$/g, '')
        if (c.length < 8) return { ok: false, error: `La clave es demasiado corta (${c.length} caracteres): parece que no se copió entera.` }
        if (c.startsWith('sk-or-') && id !== 'openrouter') return { ok: false, error: `Esa clave parece de OpenRouter, no de ${nombre(id)}. Pégala en su fila.` }
        if (c.includes('mal')) return { ok: false, error: `${nombre(id)} rechazó la clave (401): revisa que esté entera y que siga activa en su página.` }
        const sin = id === 'perplexity'
        estado[id] = sin ? 'sin-comprobar' : 'comprobada'
        return { ok: true, estado: sin ? 'sin-comprobar' : 'valida', detalle: sin ? `${nombre(id)} no deja comprobar una clave sin gastar: la guardo y lo sabrás en el primer uso.` : `${nombre(id)} aceptó la clave.` }
      },
      remove: async (id: string) => { delete estado[id]; return { ok: true } },
      probar: async (id: string) => {
        await espera()
        if (estado[id] === 'rechazada') return { ok: true, estado: 'rechazada', detalle: `${nombre(id)} rechazó la clave (401): revisa que esté entera y que siga activa en su página.` }
        estado[id] = 'comprobada'
        return { ok: true, estado: 'valida', detalle: `${nombre(id)} aceptó la clave.` }
      },
    },
  } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : vacio()) })
  ;(window as unknown as { daimon: unknown }).daimon = falso
}

export function PiezaClaves({ tema }: { tema: 'noche' | 'dia' }) {
  useState(() => instalar(!new URLSearchParams(location.search).has('vacio')))
  useEffect(() => { vestirApp(PIEL_BASE, tema) }, [tema])
  // &compacto: el panel como sale en la bienvenida, en su ancho, sin los Ajustes alrededor
  if (new URLSearchParams(location.search).has('compacto')) return <div className="h-full overflow-y-auto bg-fondo p-10"><div className="mx-auto grid max-w-[760px] gap-3 rounded-4 border border-dashed border-linea p-4"><TusConexiones compacto /></div></div>
  const pieles = vacio() as Parameters<typeof Ajustes>[0]['pieles']
  return <div className="h-full bg-fondo"><Ajustes tema={tema} onTema={() => {}} pieles={pieles} /></div>
}

/** La página de Uso con la piel de la casa y sin app de escritorio (lo que ve el navegador): para mirar su cabecera. */
export function PiezaUsoPagina({ tema }: { tema: 'noche' | 'dia' }) {
  useEffect(() => { vestirApp(PIEL_BASE, tema) }, [tema])
  return <div className="h-full bg-fondo"><Uso onIr={() => {}} /></div>
}
