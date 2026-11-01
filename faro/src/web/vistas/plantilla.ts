// La página del Faro: la ventana de Esme (Ventanal) sobre un cielo pintado que cambia con tu hora. Sin estilos ni
// scripts en línea (la CSP no los deja): todo viene de /estaticos. Los textos que entran aquí se escapan siempre.
import { html, raw } from 'hono/html'
import type { Usuario } from '../../cuentas/usuarios.ts'

export type H = ReturnType<typeof html>
export { html, raw }

export type Pagina = {
  titulo: string
  cuerpo: H
  /** estrecha: entrar, códigos, confirmar · ancha: la cuenta · panel: lo del creador */
  forma?: 'estrecha' | 'ancha' | 'panel'
  usuario?: Usuario | null
  /** El trozo del menú en el que estás. */
  aqui?: 'cuenta' | 'descargas' | 'conectar' | 'panel'
  /** Algo acaba de salir bien (una Esme conectada): la linterna del faro se enciende un momento, una sola vez. */
  destello?: boolean
}

export function pagina(p: Pagina): H {
  const forma = p.forma ?? 'estrecha'
  return html`<!doctype html>
<html lang="es" data-hora="dia"${p.destello ? raw(' data-destello') : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="referrer" content="no-referrer">
<title>${p.titulo} · Esme</title>
<link rel="icon" href="/estaticos/senal.svg" type="image/svg+xml">
<link rel="preload" href="/estaticos/fuentes/newsreader.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/estaticos/fuentes/instrument-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/estaticos/faro.css">
<script src="/estaticos/hora.js"></script>
<script src="/estaticos/webauthn.js" defer></script>
<script src="/estaticos/faro.js" defer></script>
</head>
<body>
${cielo()}
<div class="marco marco-${forma}">
${p.usuario ? barra(p.usuario, p.aqui) : html`<header class="barra barra-sola"><a class="marca" href="/">${senal()}<span>Esme</span></a></header>`}
<main class="ventana ventana-${forma}">
${p.cuerpo}
</main>
<footer class="pie"><span>Tu mente vive en tu equipo: aquí solo está tu cuenta.</span></footer>
</div>
</body>
</html>`
}

function barra(u: Usuario, aqui: Pagina['aqui']): H {
  const enlace = (ruta: string, id: NonNullable<Pagina['aqui']>, texto: string) =>
    html`<a href="${ruta}"${aqui === id ? raw(' aria-current="page"') : ''}>${texto}</a>`
  return html`<header class="barra">
<a class="marca" href="/">${senal()}<span>Esme</span></a>
<nav class="menu" aria-label="Tu cuenta">
${enlace('/cuenta', 'cuenta', 'Tu cuenta')}
${enlace('/descargas', 'descargas', 'Descargas')}
${enlace('/conectar', 'conectar', 'Conectar Esme')}
${u.papel === 'creador' ? enlace('/panel', 'panel', 'Panel') : ''}
</nav>
<form class="salir" method="post" action="/salir"><button class="enlace" type="submit">Salir</button></form>
</header>`
}

/** La Señal: el potencial de acción en isométrico (el símbolo provisional de Esme). */
export const senal = () => raw(`<svg class="senal" viewBox="0 0 32 32" aria-hidden="true"><path d="M3 20h7l3-11 5 18 4-13 2 6h5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`)

/** El faro que da nombre a todo esto: un cabo en primer plano, a la derecha, con su torre y su casa. De día está apagado;
 *  al caer la tarde se enciende y su haz cruza el cielo hasta tu ventana. Va en su propio SVG anclado abajo a la derecha
 *  (xMaxYMax slice), así que se ve entero desde el móvil hasta una pantalla ancha. El haz no gira en reposo: barre una
 *  vez al llegar (la primera página de la visita) y se queda quieto. */
const FARO = `<svg class="faro" viewBox="0 0 1600 900" preserveAspectRatio="xMaxYMax slice">
<defs>
<linearGradient id="haz-g" gradientUnits="userSpaceOnUse" x1="1480" y1="679" x2="131.8" y2="21.4"><stop class="haz-1" offset="0"/><stop class="haz-2" offset=".38"/><stop class="haz-3" offset="1"/></linearGradient>
<radialGradient id="brillo-g"><stop class="brillo-1" offset="0"/><stop class="brillo-2" offset=".35"/><stop class="brillo-3" offset="1"/></radialGradient>
</defs>
<g class="haces"><g class="haz">
<path class="haz-halo" d="M1480 679 L-179.6 123.7 L20.7 -286.9Z" fill="url(#haz-g)"/>
<path class="haz-nucleo" d="M1480 679 L-126.1 -16 L-56.5 -158.7Z" fill="url(#haz-g)"/>
</g></g>
<path class="cabo" d="M1150 900 C1188 862 1226 840 1278 827 L1330 813 L1372 806 L1410 797 L1452 790 L1520 788 L1562 792 L1600 799 V900Z"/>
<path class="cabo-luz" d="M1278 827 L1330 813 L1372 806 L1410 797 L1452 790 L1520 788 L1562 792 L1600 799 V803 L1562 796 L1520 792 L1452 794 L1410 801 L1372 810 L1330 817 L1278 831Z"/>
<path class="tejado" d="M1412 772 L1437 757 L1462 772Z"/>
<rect class="casa" x="1416" y="772" width="42" height="19"/>
<rect class="ventanuco" x="1426" y="777" width="6" height="7"/>
<path class="torre" d="M1465 791 L1470.5 692 H1489.5 L1495 791Z"/>
<path class="banda" d="M1467.1 753 L1468.1 734 H1491.9 L1492.9 753Z"/>
<rect class="galeria" x="1464" y="688" width="32" height="4" rx="1"/>
<rect class="linterna" x="1472" y="670" width="16" height="18"/>
<rect class="montante" x="1479.4" y="670" width="1.2" height="18"/>
<path class="cupula" d="M1470 670 Q1480 655 1490 670Z"/>
<rect class="veleta" x="1479.4" y="650" width="1.2" height="8"/>
<circle class="brillo" cx="1480" cy="679" r="54" fill="url(#brillo-g)"/>
</svg>`

/** El cielo pintado: degradado, astro, nubes y tres cordilleras con perspectiva aérea. Los colores, del CSS según la hora. */
function cielo(): H {
  return raw(`<div class="cielo" aria-hidden="true">
<div class="astro"></div>
<div class="nube nube-1"></div><div class="nube nube-2"></div><div class="nube nube-3"></div>
<svg class="sierras" viewBox="0 0 1600 600" preserveAspectRatio="xMidYMax slice">
<path class="sierra sierra-1" d="M0 226.1 L20 221.4 L40 224.9 L60 235.7 L80 249.1 L100 257.9 L120 257.1 L140 248.0 L160 237.4 L180 232.8 L200 239.0 L220 256.3 L240 281.9 L260 313.5 L280 324.5 L300 320.6 L320 305.5 L340 286.0 L360 280.3 L380 285.0 L400 297.6 L420 308.7 L440 303.3 L460 281.4 L480 260.6 L500 245.1 L520 240.5 L540 249.0 L560 269.0 L580 298.6 L600 323.5 L620 330.8 L640 328.5 L660 323.7 L680 324.6 L700 335.5 L720 352.6 L740 369.0 L760 378.6 L780 378.3 L800 369.6 L820 358.1 L840 351.6 L860 356.1 L880 370.7 L900 389.0 L920 403.6 L940 409.6 L960 406.4 L980 397.4 L1000 388.3 L1020 384.2 L1040 386.3 L1060 390.7 L1080 390.9 L1100 381.8 L1120 361.4 L1140 331.6 L1160 290.3 L1180 267.5 L1200 261.4 L1220 266.1 L1240 274.0 L1260 276.5 L1280 268.8 L1300 254.6 L1320 241.0 L1340 234.2 L1360 236.6 L1380 246.4 L1400 257.6 L1420 262.2 L1440 255.3 L1460 239.6 L1480 222.9 L1500 212.3 L1520 212.2 L1540 222.5 L1560 238.8 L1580 254.4 L1600 262.6 V600 H0Z"/>
<path class="sierra sierra-2" d="M0 411.3 L25 429.7 L50 441.6 L75 446.0 L100 445.7 L125 445.8 L150 449.7 L175 456.0 L200 459.9 L225 457.6 L250 449.5 L275 440.5 L300 436.4 L325 439.5 L350 445.7 L375 448.6 L400 444.5 L425 434.6 L450 423.4 L475 416.0 L500 412.7 L525 407.8 L550 391.4 L575 373.4 L600 357.7 L625 349.1 L650 349.4 L675 355.8 L700 362.6 L725 364.8 L750 362.5 L775 360.4 L800 362.9 L825 370.4 L850 378.4 L875 380.4 L900 374.1 L925 365.0 L950 360.0 L975 362.6 L1000 371.6 L1025 381.5 L1050 386.0 L1075 383.4 L1100 379.0 L1125 378.8 L1150 384.1 L1175 390.7 L1200 390.6 L1225 380.7 L1250 367.6 L1275 358.3 L1300 357.0 L1325 363.4 L1350 373.0 L1375 380.1 L1400 382.5 L1425 384.1 L1450 391.4 L1475 411.4 L1500 427.8 L1525 437.9 L1550 439.7 L1575 435.3 L1600 430.8 V600 H0Z"/>
<path class="sierra sierra-3" d="M0 488.1 L40 492.7 L80 494.2 L120 488.4 L160 482.4 L200 483.0 L240 486.8 L280 488.7 L320 492.1 L360 501.0 L400 509.7 L440 510.9 L480 508.3 L520 509.3 L560 512.7 L600 512.4 L640 510.3 L680 511.9 L720 514.3 L760 509.4 L800 498.2 L840 489.3 L880 484.5 L920 478.8 L960 472.3 L1000 471.9 L1040 477.3 L1080 479.7 L1120 476.3 L1160 473.9 L1200 475.9 L1240 477.1 L1280 475.4 L1320 476.9 L1360 484.2 L1400 489.3 L1440 486.9 L1480 482.0 L1520 480.4 L1560 478.8 L1600 473.8 V600 H0Z"/>
<defs><linearGradient id="agua-g" x1="0" y1="0" x2="0" y2="1"><stop class="agua-1" offset="0"/><stop class="agua-2" offset="1"/></linearGradient></defs>
<rect class="agua" x="0" y="548" width="1600" height="52" fill="url(#agua-g)"/>
<rect class="orilla" x="0" y="548" width="1600" height="1.5"/>
</svg>
${FARO}
</div>`)
}

// ——— Piezas pequeñas ———

export const aviso = (texto: string | H | null | undefined, tipo: 'bien' | 'mal' | 'info' = 'info'): H =>
  texto ? html`<p class="aviso aviso-${tipo}" role="${tipo === 'mal' ? 'alert' : 'status'}">${texto}</p>` : html``

const FECHA = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })
const DIA = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeZone: 'UTC' })

/** Una fecha que el navegador repinta en tu zona horaria (sin JavaScript, sale en UTC). */
export const fecha = (ms: number | null | undefined, soloDia = false): H =>
  ms ? html`<time datetime="${new Date(ms).toISOString()}" data-local="${soloDia ? 'dia' : 'completa'}">${(soloDia ? DIA : FECHA).format(ms)}${soloDia ? '' : ' UTC'}</time>` : html`—`

export const fechaTexto = (ms: number) => `${FECHA.format(ms)} UTC`

/** «hace 3 días», «hace un momento». */
export function hace(ms: number | null | undefined, ahora: number): string {
  if (!ms) return 'nunca'
  const s = Math.max(0, Math.round((ahora - ms) / 1000))
  if (s < 60) return 'hace un momento'
  const m = Math.round(s / 60)
  if (m < 60) return m === 1 ? 'hace un minuto' : `hace ${m} minutos`
  const h = Math.round(m / 60)
  if (h < 24) return h === 1 ? 'hace una hora' : `hace ${h} horas`
  const d = Math.round(h / 24)
  if (d < 30) return d === 1 ? 'ayer' : `hace ${d} días`
  const me = Math.round(d / 30)
  if (me < 12) return me === 1 ? 'hace un mes' : `hace ${me} meses`
  const a = Math.round(d / 365)
  return a <= 1 ? 'hace un año' : `hace ${a} años`
}

export function tamano(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const u = ['KB', 'MB', 'GB']
  let v = bytes / 1024, i = 0
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++ }
  return `${v.toLocaleString('es-ES', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${u[i]}`
}

export const NOMBRE_SISTEMA: Record<string, string> = {
  'linux-x64': 'Linux', 'linux-arm64': 'Linux (ARM)', 'win-x64': 'Windows', 'mac-arm64': 'macOS (Apple)', 'mac-x64': 'macOS (Intel)',
}
export const NOMBRE_PRODUCTO: Record<string, string> = { esme: 'Esme', 'esme-dev': 'Esme Dev' }
export const NOMBRE_CANAL: Record<string, string> = { estable: 'estable', beta: 'beta', dev: 'desarrollo' }
export const NOMBRE_METODO: Record<string, string> = {
  correo: 'código por correo', enlace: 'enlace del correo', passkey: 'passkey', google: 'Google', apple: 'Apple', github: 'GitHub',
  invitacion: 'invitación', dispositivo: 'la app',
}

/** El título de una página. `antes` solo cuando dice algo que el menú no dice ya («Modo seguro», «Invitación»). */
export const cabecera = (antes: string, titulo: string, despues?: string | H): H =>
  html`<header class="cabecera">${antes ? html`<p class="antetitulo">${antes}</p>` : ''}<h1>${titulo}</h1>${despues ? html`<p class="entradilla">${despues}</p>` : ''}</header>`

/** El campo oculto `siguiente` (solo si es una ruta de aquí). */
export const siguienteOculto = (s: string | null | undefined): H => (s ? html`<input type="hidden" name="siguiente" value="${s}">` : html``)
