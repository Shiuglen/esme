// Las cuatro direcciones visuales (docs/superpowers/specs/2026-10-25-esme-cuatro-mundos.md), como pieles: solo datos.
// Cada una trae sus colores de día y de noche (roles, los mismos para las cuatro), sus tres letras, su forma, su carácter
// de movimiento y su escena (lo que hay detrás o alrededor de la ventana). Cambiar de mundo es cambiar este documento.
import { contraste } from '../noctiluca/tokens'

export type Tema = 'dia' | 'noche'
export type Roles = { fondo: string; superficie: string; texto: string; texto2: string; acento: string; sobreAcento: string; linea: string; vivo: string }
export type Escena = 'paisaje' | 'grabado' | 'estanque' | 'lamina'
export type Mundo = {
  id: string; nombre: string; lema: string; familia: string; escena: Escena
  temas: Record<Tema, Roles>
  letra: { titulos: string; texto: string; mono: string }
  forma: { radio: number; borde: number }
  movimiento: { caracter: 'preciso' | 'pesado' | 'magnetico' | 'elastico' | 'lanzado'; vive: string }
  marcadores: { id: string; url: string; que: string }[]
}

const G = (familia: string) => `"${familia}"`
export const MUNDOS: Mundo[] = [
  {
    id: 'ventanal', nombre: 'Ventanal', escena: 'paisaje', familia: 'La ventana en un mundo pintado',
    lema: 'Esme es una ventana sobria; detrás, un mundo pintado que sigue tu hora real',
    temas: {
      dia: { fondo: '#e9edf2', superficie: '#fbfcfd', texto: '#14171c', texto2: '#4a515c', acento: '#1f5fd1', sobreAcento: '#ffffff', linea: '#d5dbe3', vivo: '#1f5fd1' },
      noche: { fondo: '#0d0f13', superficie: '#16191f', texto: '#eef1f5', texto2: '#a6adb8', acento: '#8db4ff', sobreAcento: '#0d0f13', linea: '#272c34', vivo: '#ffcf7a' },
    },
    letra: { titulos: G('Bricolage Grotesque'), texto: G('Instrument Sans'), mono: G('JetBrains Mono') },
    forma: { radio: 18, borde: 1 }, movimiento: { caracter: 'lanzado', vive: 'la ventana se lanza y frena con peso; el mundo no se mueve en reposo' },
    marcadores: [
      { id: 'G75', url: 'https://x.com/aaraalto/status/2111183962085134712', que: 'la ventana sobre un valle, lanzada con estela' },
      { id: 'G170', url: 'https://x.com/winglee/status/2107886124085768228', que: 'la voz sobre un cielo de anime' },
      { id: 'F226', url: 'https://x.com/naaiyy_/status/2114371016692465965', que: 'el compositor sobre un campo impresionista' },
      { id: 'G177', url: 'https://x.com/can1357/status/2106617663778697480', que: 'ventanas sobre un lago' },
      { id: 'G15', url: 'https://x.com/imnotchalk/status/2113951496450768961', que: 'castillo entre niebla, el producto encima' },
    ],
  },
  {
    id: 'ultramar', nombre: 'Ultramar', escena: 'grabado', familia: 'Lo impreso: grabado y semitono',
    lema: 'Todo impreso en una sola tinta intensa: grabado de líneas, semitono y serif',
    temas: {
      dia: { fondo: '#f2eee4', superficie: '#f8f5ee', texto: '#1b2aa8', texto2: '#3f4bb0', acento: '#1b2aa8', sobreAcento: '#f8f5ee', linea: '#c9c8dd', vivo: '#d6402a' },
      noche: { fondo: '#101a6e', superficie: '#16237f', texto: '#f2eee4', texto2: '#c9cdee', acento: '#f2eee4', sobreAcento: '#101a6e', linea: '#3a46a0', vivo: '#ffb35c' },
    },
    letra: { titulos: G('Instrument Serif'), texto: G('Newsreader'), mono: G('IBM Plex Mono') },
    forma: { radio: 2, borde: 1.5 }, movimiento: { caracter: 'preciso', vive: 'la tinta entra como una prensa: un golpe, sin rebote' },
    marcadores: [
      { id: 'F204', url: 'https://x.com/Droppyformac/status/2114401603835023401', que: 'grabado ultramar de columnas y luna' },
      { id: 'G19', url: 'https://x.com/alimdesigner_/status/2113227411487936912', que: 'grabado violeta como pie de página' },
      { id: 'F53', url: 'https://x.com/shihaabbbb/status/2114250939242815616', que: 'grabados sepia de animales' },
      { id: 'F143', url: 'https://x.com/praveenisomer/status/2114016566149042580', que: 'semitono azul tipo cianotipia' },
      { id: 'F133', url: 'https://x.com/BySahilJada/status/2114300941784543733', que: 'tipografía sobre grabado' },
    ],
  },
  {
    id: 'fosforo', nombre: 'Fósforo', escena: 'estanque', familia: 'Hecho de caracteres',
    lema: 'La interfaz hecha de caracteres: koi de texto que nadan junto a donde escribes y cifras de matriz de puntos',
    temas: {
      dia: { fondo: '#f6f5f1', superficie: '#ffffff', texto: '#111111', texto2: '#55534e', acento: '#d92b1f', sobreAcento: '#ffffff', linea: '#dedcd6', vivo: '#d92b1f' },
      noche: { fondo: '#0a0a0a', superficie: '#121212', texto: '#ededed', texto2: '#9a9a9a', acento: '#ff4433', sobreAcento: '#0a0a0a', linea: '#262626', vivo: '#ff4433' },
    },
    letra: { titulos: G('Doto'), texto: G('JetBrains Mono'), mono: G('JetBrains Mono') },
    forma: { radio: 0, borde: 1 }, movimiento: { caracter: 'elastico', vive: 'los koi nadan solo mientras Esme piensa; al callar, se quedan quietos' },
    marcadores: [
      { id: 'G17', url: 'https://x.com/sucodeee/status/2113944922055410008', que: 'koi alrededor de «Ask the pond.»' },
      { id: 'G24', url: 'https://x.com/stackedlol/status/2113123074115830201', que: 'tiburones ASCII alrededor del input' },
      { id: 'F152', url: 'https://x.com/Kubai087/status/2114350354720780333', que: 'medusa ASCII en la bienvenida' },
      { id: 'F102', url: 'https://x.com/bot_unixporn/status/2114242088103764124', que: 'reloj de matriz de puntos, rojo único' },
      { id: 'G39', url: 'https://x.com/kail_designs/status/2112181119760376066', que: 'biblioteca de arte ASCII animado' },
    ],
  },
  {
    id: 'lamina', nombre: 'Lámina', escena: 'lamina', familia: 'Objetos y láminas técnicas',
    lema: 'Una mesa de ingeniería: cada agente es un aparato isométrico con su cota; de noche, plano azul',
    temas: {
      dia: { fondo: '#f1eee6', superficie: '#f7f5ef', texto: '#16150f', texto2: '#55524a', acento: '#c2410c', sobreAcento: '#ffffff', linea: '#cdc8bb', vivo: '#c2410c' },
      noche: { fondo: '#123a73', superficie: '#164382', texto: '#f3f7ff', texto2: '#c3d3ee', acento: '#ffd27a', sobreAcento: '#123a73', linea: '#3d64a3', vivo: '#ffd27a' },
    },
    letra: { titulos: G('IBM Plex Sans Condensed'), texto: G('IBM Plex Sans'), mono: G('IBM Plex Mono') },
    forma: { radio: 0, borde: 1 }, movimiento: { caracter: 'pesado', vive: 'las piezas se separan en vista explosionada y vuelven con masa' },
    marcadores: [
      { id: 'F30', url: 'https://x.com/enesozturkdev/status/2114035471953326126', que: 'componentes como planos con cotas' },
      { id: 'F206', url: 'https://x.com/jakubkrehel/status/2114379959263502712', que: 'vista explosionada con anotaciones' },
      { id: 'F112', url: 'https://x.com/kaolti/status/2114297579139633651', que: 'aparatos beige con pantalla' },
      { id: 'F243', url: 'https://x.com/ianneo_ai/status/2114198360408326320', que: 'casa isométrica que se despliega' },
      { id: 'G119', url: 'https://x.com/diip3sh/status/2110113937249505784', que: 'física presentada como láminas' },
    ],
  },
]

/** Las variables CSS de un mundo en un tema (los nombres de rol son los mismos para las cuatro: por eso son pieles). */
export function vestirMundo(m: Mundo, tema: Tema): Record<string, string> {
  const r = m.temas[tema]
  return {
    '--m-fondo': r.fondo, '--m-superficie': r.superficie, '--m-texto': r.texto, '--m-texto-2': r.texto2, '--m-acento': r.acento,
    '--m-sobre-acento': r.sobreAcento, '--m-linea': r.linea, '--m-vivo': r.vivo,
    '--m-titulos': `${m.letra.titulos}, Georgia, serif`, '--m-texto-f': `${m.letra.texto}, "Helvetica Neue", Arial, sans-serif`, '--m-mono': `${m.letra.mono}, Menlo, monospace`,
    '--m-radio': `${m.forma.radio}px`, '--m-borde': `${m.forma.borde}px`,
  }
}

/** Los pares que tienen que leerse en cada mundo y tema (vacío: todo se lee). */
export function revisarMundo(m: Mundo): string[] {
  const fallos: string[] = []
  for (const t of ['dia', 'noche'] as Tema[]) {
    const r = m.temas[t]
    const pares: [string, string, string, number][] = [['texto', r.texto, r.fondo, 7], ['texto en la superficie', r.texto, r.superficie, 7], ['secundario', r.texto2, r.superficie, 4.5],
      ['secundario en el fondo', r.texto2, r.fondo, 4.5], ['acento', r.acento, r.superficie, 4.5], ['texto de los botones', r.sobreAcento, r.acento, 4.5], ['lo vivo', r.vivo, r.fondo, 3]]
    for (const [n, a, b, min] of pares) { const c = contraste(a, b); if (c + 1e-9 < min) fallos.push(`${m.nombre} · ${t} · ${n}: ${c.toFixed(2)} (mínimo ${min})`) }
  }
  return fallos
}

/** La hoja de Google Fonts con las letras de los cuatro mundos (con sus ejes). */
export const FUENTES_GOOGLE = 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,300..800&family=Instrument+Sans:wght@400..700&family=Instrument+Serif:ital@0;1&family=Newsreader:ital,opsz,wght@0,6..72,300..700;1,6..72,300..700&family=Doto:wght@300..900&family=JetBrains+Mono:wght@400..700&family=IBM+Plex+Sans+Condensed:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap'
