// Noctiluca, el tema predeterminado propuesto (spec docs/superpowers/specs/2026-10-25-esme-diseno-predeterminado.md).
// Prototipo de laboratorio: no lo usa la app todavía. Una piel nace de unas pocas semillas en OKLCH (el espacio donde la
// luminosidad se percibe igual en todos los tonos) y de ellas sale todo: las rampas de referencia, los roles de sistema que
// ya usa la app (--fondo, --texto, --acento…), los roles del saber (tinta, grafito, sello, luz) y el carácter (letra,
// forma, movimiento). Cada color se corrige hasta leerse (WCAG AA) antes de salir: una piel de la Tienda no puede dejar
// nada ilegible. Puro: semillas dentro, variables CSS fuera.

export type Tema = 'noche' | 'dia'
export type Semilla = { tono: number; croma: number; papelTono: number; papelCroma: number }
export type Letra = 'fraunces' | 'newsreader' | 'instrument' | 'mono'
export type Piel = {
  id: string; nombre: string; lema: string; semilla: Semilla
  letra: { titulos: Letra; lectura: Letra; interfaz: Letra }
  radio: number             // multiplica los radios de la casa (0 = cantos vivos)
  ancho: number             // eje wdth de la letra de interfaz: la densidad también se lee en la letra
  suavidad: number          // eje SOFT de Fraunces (0–100): la tinta que siente
  secado: number            // ms que tarda en asentarse la tinta nueva
}

// —— OKLCH → sRGB (Björn Ottosson), con mapeo de gama: se baja el croma, nunca se recorta un canal ——
const lineal = ([l, a, b]: number[]) => {
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_]
}
const deOklch = (l: number, c: number, h: number) => { const r = (h * Math.PI) / 180; return lineal([l, c * Math.cos(r), c * Math.sin(r)]) }
const enGama = (v: number[]) => v.every((x) => x >= -1e-4 && x <= 1 + 1e-4)
const gamma = (x: number) => { const v = Math.min(1, Math.max(0, x)); return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055 }

/** El color sRGB (0–255) más fiel a oklch(l c h): si no cabe en la pantalla, conserva luz y tono y baja el croma. */
export function oklchARgb(l: number, c: number, h: number): [number, number, number] {
  let v = deOklch(l, c, h)
  if (!enGama(v)) {
    let lo = 0, hi = c
    for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (enGama(deOklch(l, m, h))) lo = m; else hi = m }
    v = deOklch(l, lo, h)
  }
  return v.map((x) => Math.round(gamma(x) * 255)) as [number, number, number]
}
export const hexDe = (c: number[]) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`
const oklch = (l: number, c: number, h: number) => hexDe(oklchARgb(l, c, h))

// —— contraste WCAG ——
const canal = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
const rgbDe = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const luminancia = (hex: string) => { const [r, g, b] = rgbDe(hex).map(canal); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export function contraste(a: string, b: string): number {
  const x = luminancia(a), y = luminancia(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** Mueve la luz (L) del color, en pasos de 0,005, hasta que se lea sobre todos los fondos; el tono y el croma se quedan. */
export function legible(l: number, c: number, h: number, sobre: string[], minimo: number, hacia: 1 | -1): string {
  for (let k = l; k >= 0 && k <= 1; k += 0.005 * hacia) {
    const x = oklch(k, c, h)
    if (sobre.every((s) => contraste(x, s) >= minimo)) return x
  }
  return hacia > 0 ? '#ffffff' : '#000000'
}

// —— rampas de referencia: 12 pasos de luz percibida, el croma en campana (lo más vivo, en el medio) ——
const LUZ: Record<Tema, number[]> = {
  noche: [0.155, 0.185, 0.215, 0.25, 0.29, 0.34, 0.42, 0.52, 0.63, 0.74, 0.86, 0.95],
  dia: [0.975, 0.955, 0.93, 0.9, 0.865, 0.82, 0.75, 0.64, 0.55, 0.47, 0.34, 0.2],
}
export function rampa(tono: number, croma: number, tema: Tema): string[] {
  return LUZ[tema].map((l, i) => oklch(l, croma * (0.35 + 0.65 * Math.sin((Math.PI * (i + 1)) / 13)), tono))
}

const SELLO = 32, ATENCION = 75, PELIGRO = 25, EXITO = 155   // tonos fijos: el significado no cambia de piel en piel

/** Todas las variables de una piel para un tema: los roles de la app de hoy (compatibles) y los del saber. */
export function vestir(p: Piel, tema: Tema): Record<string, string> {
  const noche = tema === 'noche', { tono, croma, papelTono, papelCroma } = p.semilla
  const n = rampa(papelTono, papelCroma, tema), a = rampa(tono, croma, tema)
  const fondo = n[0], hoja = n[1], s2 = n[2], s3 = n[3], superficies = [fondo, hoja, s2]
  const hacia = noche ? 1 : -1
  const texto = legible(noche ? 0.94 : 0.22, papelCroma * 0.6, papelTono, superficies, 7, hacia)
  const texto2 = legible(noche ? 0.8 : 0.4, papelCroma, papelTono, superficies, 4.6, hacia)
  // el grafito es lo que aún no se sabe: más gris (casi sin croma) y más tenue, pero se lee
  const grafito = legible(noche ? 0.66 : 0.52, 0.006, papelTono, superficies, 4.6, hacia)
  const acento = legible(noche ? 0.8 : 0.5, croma, tono, [fondo, hoja], 4.6, hacia)
  // la luz es emisiva: más croma que el acento y solo para lo vivo (gráfico: 3:1 basta)
  const luz = legible(noche ? 0.86 : 0.58, croma * 1.35, tono, [fondo, hoja], 3, hacia)
  const sobreAcento = contraste(acento, fondo) >= contraste(acento, '#ffffff') ? fondo : '#ffffff'
  const estado = (h: number, c: number) => legible(noche ? 0.78 : 0.5, c, h, [hoja, s2], 4.6, hacia)
  const atencion = estado(ATENCION, 0.15), peligro = estado(PELIGRO, 0.17), exito = estado(EXITO, 0.14)
  const sello = legible(noche ? 0.64 : 0.55, 0.19, SELLO, [hoja], 3, hacia)
  const velo = (c: string, t: number) => `color-mix(in oklab, ${c} ${Math.round(t * 100)}%, ${fondo})`
  const R = [6, 10, 14, 22].map((r) => `${Math.round(r * p.radio)}px`)
  return {
    // roles que la app ya entiende: una piel Noctiluca viste también las piezas de hoy
    '--fondo': fondo, '--papel': fondo, '--superficie-1': hoja, '--hoja': hoja, '--superficie-2': s2, '--superficie-3': s3,
    '--linea': n[4], '--linea-fuerte': n[6], '--texto': texto, '--tinta': texto, '--texto-2': texto2, '--texto-3': grafito,
    '--acento': acento, '--sobre-acento': sobreAcento, '--acento-velo': velo(acento, noche ? 0.16 : 0.12), '--foco': acento,
    '--luz': luz, '--luz-2': a[noche ? 9 : 7], '--memoria': acento, '--memoria-velo': velo(acento, 0.14),
    '--atencion': atencion, '--atencion-velo': velo(atencion, 0.14), '--peligro': peligro, '--peligro-velo': velo(peligro, 0.14),
    '--exito': exito, '--exito-velo': velo(exito, 0.14), '--sello': sello, '--grafito': grafito,
    '--forma-r1': R[0], '--forma-r2': R[1], '--forma-r3': R[2], '--forma-r4': R[3], '--forma-pildora': p.radio === 0 ? '0px' : '999px',
    // los roles del saber: lo que la letra dice de cuánto se sabe
    '--saber-tinta': texto, '--saber-grafito': grafito, '--saber-sello': sello, '--saber-luz': luz,
    // el carácter
    '--n-titulos': FAMILIA[p.letra.titulos], '--n-lectura': FAMILIA[p.letra.lectura], '--n-interfaz': FAMILIA[p.letra.interfaz],
    '--n-ancho': String(p.ancho), '--n-suavidad': String(p.suavidad), '--n-secado': `${p.secado}ms`,
    '--n-fibra': noche ? '0.035' : '0.05',
  }
}

export const FAMILIA: Record<Letra, string> = {
  // el nombre de fontsource (la app) y el de Google Fonts (las páginas publicadas): la misma letra en los dos sitios
  fraunces: '"Fraunces Variable", Fraunces, Georgia, serif', newsreader: '"Newsreader Variable", Newsreader, Georgia, serif',
  instrument: '"Instrument Sans Variable", "Instrument Sans", "Helvetica Neue", Arial, sans-serif', mono: '"JetBrains Mono Variable", "JetBrains Mono", Menlo, monospace',
}

/** Los pares que tienen que leerse (vacío: todo se lee). Texto 4,5:1; lo gráfico (acento suelto, luz, sello) 3:1. */
export function revisar(v: Record<string, string>): string[] {
  const pares: [string, string, number][] = [
    ['--texto', '--fondo', 7], ['--texto', '--hoja', 7], ['--texto-2', '--hoja', 4.5], ['--texto-2', '--superficie-2', 4.5],
    ['--saber-grafito', '--hoja', 4.5], ['--saber-grafito', '--fondo', 4.5], ['--acento', '--hoja', 4.5], ['--sobre-acento', '--acento', 4.5],
    ['--luz', '--fondo', 3], ['--sello', '--hoja', 3], ['--atencion', '--hoja', 4.5], ['--peligro', '--hoja', 4.5], ['--exito', '--hoja', 4.5],
  ]
  return pares.flatMap(([a, b, min]) => { const c = contraste(v[a], v[b]); return c + 1e-9 >= min ? [] : [`${a} sobre ${b}: ${c.toFixed(2)} (mínimo ${min})`] })
}

// —— la piel de casa y dos de muestra para la Tienda: mismas reglas, solo datos ——
export const NOCTILUCA: Piel = {
  id: 'noctiluca', nombre: 'Noctiluca', lema: 'Tinta y Luz, segunda tirada: la luz solo donde la mente vive',
  semilla: { tono: 178, croma: 0.13, papelTono: 255, papelCroma: 0.018 },
  letra: { titulos: 'fraunces', lectura: 'newsreader', interfaz: 'instrument' }, radio: 1, ancho: 92, suavidad: 60, secado: 700,
}
export const PIELES_MUESTRA: Piel[] = [
  NOCTILUCA,
  { id: 'arroz', nombre: 'Papel de arroz', lema: 'Cálida, editorial, con bermellón', semilla: { tono: 38, croma: 0.15, papelTono: 75, papelCroma: 0.022 },
    letra: { titulos: 'newsreader', lectura: 'newsreader', interfaz: 'instrument' }, radio: 0.5, ancho: 100, suavidad: 100, secado: 900 },
  { id: 'ambar', nombre: 'Ámbar', lema: 'Terminal de fósforo: todo en monoespaciada, cantos vivos', semilla: { tono: 72, croma: 0.15, papelTono: 60, papelCroma: 0.012 },
    letra: { titulos: 'mono', lectura: 'mono', interfaz: 'mono' }, radio: 0, ancho: 80, suavidad: 0, secado: 250 },
  { id: 'bruma', nombre: 'Bruma', lema: 'Lila de amanecer, letra blanda y cantos muy redondos', semilla: { tono: 295, croma: 0.12, papelTono: 290, papelCroma: 0.025 },
    letra: { titulos: 'fraunces', lectura: 'newsreader', interfaz: 'instrument' }, radio: 1.8, ancho: 100, suavidad: 100, secado: 1100 },
  { id: 'vino', nombre: 'Vino', lema: 'Tinta de vino sobre negro cálido: para escribir de noche', semilla: { tono: 355, croma: 0.14, papelTono: 20, papelCroma: 0.02 },
    letra: { titulos: 'newsreader', lectura: 'newsreader', interfaz: 'instrument' }, radio: 0.8, ancho: 88, suavidad: 30, secado: 800 },
  { id: 'bosque', nombre: 'Bosque', lema: 'Musgo y papel verde: la mente como un herbario', semilla: { tono: 145, croma: 0.11, papelTono: 130, papelCroma: 0.03 },
    letra: { titulos: 'fraunces', lectura: 'instrument', interfaz: 'instrument' }, radio: 1.2, ancho: 95, suavidad: 80, secado: 900 },
]
