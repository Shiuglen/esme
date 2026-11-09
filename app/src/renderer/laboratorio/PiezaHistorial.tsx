// La pieza «trae tu historial» (?pieza=historial): el panel de Memoria de verdad con un puente de mentira, para ver
// el recorrido entero sin la app de escritorio. Con la memoria vacía se abre solo; `&lleno` lo empieza plegado.
// `&roto` hace que la exportación elegida no valga; `&cancelar`, que cierres el diálogo sin elegir. Nada sale a la red.
import { useState } from 'react'
import type { BrainClient } from '../lib/brain'
import { MemoryPanel } from '../panels/MemoryPanel'

const vacio = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : vacio()), apply: () => Promise.resolve([]) })
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))

function instalar(q: URLSearchParams) {
  const oyentes = new Set<(e: unknown) => void>()
  const lleno = q.has('lleno')
  const falso = new Proxy({
    mente: new Proxy({
      salud: async () => ({ ok: true, dato: { ok: true, memories: lleno ? 5863 : 0 } }),
      historialElegir: async () => {
        await espera(300)
        return { ok: true, dato: q.has('cancelar') ? null : { nombre: q.has('roto') ? 'fotos-del-verano.zip' : 'chatgpt-export-2026-11-09.zip' } }
      },
      historialTraer: async (respuestas: boolean) => {
        if (q.has('roto')) { await espera(400); return { ok: false, error: 'Ese .zip no trae conversaciones: tiene que ser el que te llegó por correo de ChatGPT o de Claude.' } }
        for (let t = 1; t <= 6; t++) {
          await espera(700)
          oyentes.forEach((f) => f({ type: 'historial', origen: 'chatgpt', conversaciones: t * 214, añadidos: t * 2551 }))
        }
        return { ok: true, dato: { ok: true, origen: 'chatgpt', conversaciones: 1284, mensajes_tuyos: 9120, respuestas: respuestas ? 6190 : 0, perfil: 1, proyectos: 0, recortados: 37, cortos: 410, vacias: 3, añadidos: 15306, memories: 15306 } }
      },
      onEvento: (f: (e: unknown) => void) => { oyentes.add(f); return () => oyentes.delete(f) },
    } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : vacio()) }),
  } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : vacio()) })
  ;(window as unknown as { daimon: unknown }).daimon = falso
}

const cerebro = { search: async () => [], memory: async () => null, forget: async () => null, ingest: async () => ({ added: 0, memories: 0 }) } as unknown as BrainClient

export function PiezaHistorial() {
  useState(() => instalar(new URLSearchParams(location.search)))
  return (
    <div className="flex h-full justify-center bg-fondo">
      <div className="h-full w-full max-w-[420px] border-x border-linea">
        <MemoryPanel brain={cerebro} focusId={null} onFocus={() => {}} onChanged={() => {}} />
      </div>
    </div>
  )
}
