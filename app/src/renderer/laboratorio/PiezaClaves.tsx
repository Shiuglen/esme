// La pieza de las claves (?pieza=claves): los Ajustes de verdad con un puente de mentira, para ver «Tus claves» y el
// «Conectados» vacío sin la app de escritorio. `&vacio` empieza sin ninguna clave. Una clave que contenga «mal» la rechaza
// el proveedor; una «sk-or-…» pegada en otra fila es de otro proveedor. Nada sale a la red y no se guarda nada.
import { useState } from 'react'
import { Ajustes } from '../paginas/Ajustes'
import type { EstadoClaveVista, ProviderView } from '../lib/bridge'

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
  const falso = new Proxy({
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
  const pieles = vacio() as Parameters<typeof Ajustes>[0]['pieles']
  return <div className="h-full bg-fondo"><Ajustes tema={tema} onTema={() => {}} pieles={pieles} /></div>
}
