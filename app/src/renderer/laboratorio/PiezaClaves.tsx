// La pieza de las claves y las conexiones (?pieza=claves): los Ajustes de verdad con un puente de mentira, para ver
// «Tus conexiones» y «Tus claves» sin la app de escritorio. Las tarjetas las calcula el `componer` de verdad con hechos de
// mentira: Claude con sus dos ventanas, ChatGPT sin cuota, Gemini sin comprobar y varias claves. `&vacio` empieza sin nada.
// Una clave que contenga «mal» la rechaza el proveedor; una «sk-or-…» pegada en otra fila es de otro proveedor. Nada sale
// a la red y no se guarda nada.
import { useState } from 'react'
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

const vacio = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : vacio()), apply: () => Promise.resolve([]) })

function instalar(conClaves: boolean) {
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
      claves: BASE.filter((p) => p.needsKey).map((p) => ({ id: p.id, nombre: p.label, guardada: !!estado[p.id], estado: estado[p.id] ?? null })),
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
    conexiones: { lista: async () => conexiones(), refrescar: async () => {}, onCambio: () => () => {} },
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
  // &compacto: el panel como sale en la bienvenida, en su ancho, sin los Ajustes alrededor
  if (new URLSearchParams(location.search).has('compacto')) return <div className="h-full overflow-y-auto bg-fondo p-10"><div className="mx-auto grid max-w-[760px] gap-3 rounded-4 border border-dashed border-linea p-4"><TusConexiones compacto /></div></div>
  const pieles = vacio() as Parameters<typeof Ajustes>[0]['pieles']
  return <div className="h-full bg-fondo"><Ajustes tema={tema} onTema={() => {}} pieles={pieles} /></div>
}
