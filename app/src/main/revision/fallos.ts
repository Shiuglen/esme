// Qué pruebas fallan, leído de la salida de la comprobación, y qué cambió entre la base y la cabeza. Con esto la revisión
// no opina sobre si la PR rompe algo: lo sabe. Lo que rompe es lo que falla en la cabeza y pasaba en la base; lo que ya
// fallaba en la base no es culpa de la PR. Puro.

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*m/g
// Una regla por corredor: devuelve el nombre de la prueba que falló.
const REGLAS: RegExp[] = [
  /^\s*FAIL\s+(\S.*?>.*?)\s*(?:\[.*\])?\s*$/,          // vitest: « FAIL  fichero > grupo > caso»
  /^\s*●\s+(.+›.+?)\s*$/,                                // jest: «● grupo › caso»
  /^(?:FAILED|ERROR)\s+(\S+::\S+)/,                      // pytest
  /^\s*(--- FAIL: \S+)/,                                 // go
  /^test\s+(\S+)\s+\.\.\.\s+FAILED\s*$/,                 // cargo
]

/** Los nombres de las pruebas que fallaron, sin repetir y en orden. */
export function fallosDeSalida(salida: string): string[] {
  const s = new Set<string>()
  for (const l of salida.replace(ANSI, '').split(/\r?\n/)) {
    for (const r of REGLAS) { const m = r.exec(l); if (m) { s.add(m[1].trim()); break } }
  }
  return [...s].sort()
}

export type Lado = { ok: boolean | null; fallos: string[] }
/** limpia: pasa en las dos · rompe: algo que pasaba deja de pasar · arregla: lo que fallaba pasa y nada nuevo falla ·
 *  ya-rota: falla igual que antes · sin-saber: en un lado no se pudo correr. */
export type Veredicto = 'limpia' | 'rompe' | 'arregla' | 'ya-rota' | 'sin-saber'
export type Clasificacion = { veredicto: Veredicto; rompe: string[]; arregla: string[]; yaRoto: string[] }

const ENTERA = 'la comprobación entera'

export function clasificar(base: Lado, cabeza: Lado): Clasificacion {
  if (base.ok === null || cabeza.ok === null) return { veredicto: 'sin-saber', rompe: [], arregla: [], yaRoto: [] }
  if (base.ok && cabeza.ok) return { veredicto: 'limpia', rompe: [], arregla: [], yaRoto: [] }
  if (base.ok) return { veredicto: 'rompe', rompe: cabeza.fallos.length ? [...cabeza.fallos] : [ENTERA], arregla: [], yaRoto: [] }
  if (cabeza.ok) return { veredicto: 'arregla', rompe: [], arregla: base.fallos.length ? [...base.fallos] : [ENTERA], yaRoto: [] }
  // falla en las dos: sin nombres no se puede culpar a la PR de nada
  if (!base.fallos.length || !cabeza.fallos.length) return { veredicto: 'ya-rota', rompe: [], arregla: [], yaRoto: [ENTERA] }
  const b = new Set(base.fallos), c = new Set(cabeza.fallos)
  const rompe = cabeza.fallos.filter((x) => !b.has(x))
  const arregla = base.fallos.filter((x) => !c.has(x))
  const yaRoto = base.fallos.filter((x) => c.has(x))
  return { veredicto: rompe.length ? 'rompe' : 'ya-rota', rompe, arregla, yaRoto }
}
