import { cargarAdn } from './cargar.js'
import { comprobacionesJson, fragmentoIa, paginaHtml, tokensCss } from './productos.js'

export const NOMBRES = ['tokens.css', 'fragmento-ia.md', 'por-que-esme-es-asi.html', 'comprobaciones.json'] as const

/** Los cuatro productos, calculados en memoria desde el adn.json vigente. */
export function productos(ruta?: string) {
  const { adn, huella } = cargarAdn(ruta)
  const archivos: Record<(typeof NOMBRES)[number], string> = {
    'tokens.css': tokensCss(adn, huella),
    'fragmento-ia.md': fragmentoIa(adn),
    'por-que-esme-es-asi.html': paginaHtml(adn, huella),
    'comprobaciones.json': comprobacionesJson(adn, huella),
  }
  return { adn, huella, archivos }
}
