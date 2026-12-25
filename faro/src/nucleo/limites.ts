// Límites de ritmo en memoria (ventana deslizante): cuántas veces se puede hacer algo por clave en un rato. Un solo
// proceso del Faro, así que la memoria basta; si algún día hay varios, esto pasa a la base sin cambiar quien lo usa.

export type Limite = { max: number; ventanaMs: number }

export class Limitador {
  private marcas = new Map<string, number[]>()
  private ultimaLimpieza = 0

  /** Apunta un intento y dice si cabía. Si no cabía, no lo apunta (no castiga más por insistir). */
  permitir(clave: string, l: Limite, ahora: number): boolean {
    this.limpiar(ahora)
    const desde = ahora - l.ventanaMs
    const lista = (this.marcas.get(clave) ?? []).filter((t) => t > desde)
    if (lista.length >= l.max) { this.marcas.set(clave, lista); return false }
    lista.push(ahora)
    this.marcas.set(clave, lista)
    return true
  }

  /** Cuánto falta para que vuelva a caber uno (0 si ya cabe): lo que se dice en Retry-After. */
  esperaMs(clave: string, l: Limite, ahora: number): number {
    const lista = (this.marcas.get(clave) ?? []).filter((t) => t > ahora - l.ventanaMs)
    return lista.length < l.max ? 0 : lista[lista.length - l.max] + l.ventanaMs - ahora
  }

  /** Olvida lo que ya no puede contar (cada minuto como mucho): la memoria no crece sin fin. */
  private limpiar(ahora: number) {
    if (ahora - this.ultimaLimpieza < 60_000) return
    this.ultimaLimpieza = ahora
    const hora = ahora - 24 * 3_600_000
    for (const [k, v] of this.marcas) if (!v.length || v[v.length - 1] < hora) this.marcas.delete(k)
  }
}

export const LIMITES = {
  correoPorDireccion: { max: 5, ventanaMs: 3_600_000 },
  correoPorIp: { max: 20, ventanaMs: 3_600_000 },
  codigoPorIp: { max: 30, ventanaMs: 600_000 },
  dispositivoPorIp: { max: 10, ventanaMs: 600_000 },
  conectarPorUsuario: { max: 10, ventanaMs: 600_000 },
  opinionesPorUsuario: { max: 20, ventanaMs: 3_600_000 },
  // Pedir opciones de passkey (el autorrelleno de /entrar lo hace en cada carga) y entrar con ella cuentan aparte: lo
  // primero no gasta el cupo de lo segundo detrás de un NAT compartido.
  passkeyPorIp: { max: 30, ventanaMs: 600_000 },
  passkeyEntrarPorIp: { max: 30, ventanaMs: 600_000 },
  passkeyAltaPorIp: { max: 20, ventanaMs: 600_000 },
  oauthPorIp: { max: 30, ventanaMs: 600_000 },
  refrescoPorIp: { max: 120, ventanaMs: 600_000 },
  actualizacionesPorIp: { max: 120, ventanaMs: 600_000 },
  // El informe de fallos no pide cuenta: el tope va por instalación y, por si alguien se inventa instalaciones, por IP.
  fallosPorInstalacion: { max: 30, ventanaMs: 3_600_000 },
  fallosPorIp: { max: 120, ventanaMs: 3_600_000 },
} satisfies Record<string, Limite>
