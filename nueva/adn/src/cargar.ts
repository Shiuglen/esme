import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { contrastesQueFallan } from './contraste.js'
import type { Adn } from './tipos.js'

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
export const RUTA_ADN = join(RAIZ, 'adn.json')
export const CARPETA_GENERADO = join(RAIZ, 'generado')

export interface AdnCargado {
  adn: Adn
  huella: string
}

export function cargarAdn(ruta = RUTA_ADN): AdnCargado {
  const bytes = readFileSync(ruta)
  const huella = createHash('sha256').update(bytes).digest('hex').slice(0, 12)
  return { adn: JSON.parse(bytes.toString('utf8')) as Adn, huella }
}

/** Reglas del propio adn.json. Devuelve la lista de problemas; vacía si todo está bien. */
export function validarAdn(adn: Adn): string[] {
  const p: string[] = []
  if (adn.rasgos.length !== 7) p.push(`Tiene que haber 7 rasgos y hay ${adn.rasgos.length}`)
  const ids = new Set<string>()
  for (const r of adn.rasgos) {
    if (!r.frase.trim()) p.push(`El rasgo ${r.id} no tiene frase`)
    if (r.que_es.length === 0) p.push(`El rasgo ${r.id} no dice qué es`)
    if (r.entra_si.length === 0) p.push(`El rasgo ${r.id} no tiene prueba de entrada`)
    if (r.comprobaciones.length === 0) p.push(`El rasgo ${r.id} no tiene ninguna comprobación`)
    for (const c of r.comprobaciones) {
      if (!c.id.trim()) p.push(`Una comprobación de ${r.id} no tiene id`)
      if (ids.has(c.id)) p.push(`Id de comprobación repetido: ${c.id}`)
      ids.add(c.id)
    }
  }
  for (const m of contrastesQueFallan(adn)) {
    p.push(`Contraste bajo en ${m.tema}: ${m.texto} sobre ${m.sobre} = ${m.razon}`)
  }
  return p
}
