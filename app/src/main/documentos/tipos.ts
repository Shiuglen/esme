// Los tipos de window.daimon.documentos (solo tipos: la ventana los importa con `import type`).

export type TipoDocumento = 'docx' | 'xlsx' | 'pptx'
export type ValorCelda = number | string | boolean | null

// ── Lo que la IA rellena (esquemas.ts lo valida) ──
export type Imagen = { ruta: string; ancho?: number; alto?: number; texto?: string }   // ruta dentro de la carpeta; ancho y alto en px
export type Tabla = { cabecera?: string[]; filas: (string | number)[][] }
export type Trozo = { texto: string; negrita?: boolean; cursiva?: boolean; subrayado?: boolean }
export type BloqueDocumento =
  | { tipo: 'titulo'; texto: string; nivel?: 1 | 2 | 3 }
  | { tipo: 'parrafo'; texto?: string; trozos?: Trozo[]; alineacion?: 'izquierda' | 'centro' | 'derecha' | 'justificado' }
  | { tipo: 'lista'; elementos: string[]; numerada?: boolean }
  | { tipo: 'tabla'; tabla: Tabla }
  | { tipo: 'imagen'; imagen: Imagen }
  | { tipo: 'salto' }
export type SpecDocumento = { titulo?: string; bloques: BloqueDocumento[] }

export type CeldaSpec = { celda: string; valor?: ValorCelda; formula?: string; formato?: string; negrita?: boolean; esperado?: number | string | boolean }
export type HojaSpec = {
  nombre: string
  filas?: ValorCelda[][]                   // desde A1; un texto que empieza por «=» es una fórmula
  celdas?: CeldaSpec[]                     // sueltas: pisan lo de `filas`
  anchos?: Record<string, number>          // columna → ancho en caracteres
  formatos?: Record<string, string>        // columna o rango («B», «B2:B9») → formato de número («#,##0.00», «0%»)
  fijarFilas?: number                      // filas de arriba que no se mueven
  fijarColumnas?: number
  negritaPrimeraFila?: boolean
}
export type SpecHoja = { hojas: HojaSpec[] }

export type Diapositiva = { titulo?: string; subtitulo?: string; vinetas?: string[]; imagen?: Imagen; tabla?: Tabla; notas?: string }
export type SpecPresentacion = { titulo?: string; formato?: '16:9' | '4:3'; diapositivas: Diapositiva[] }

export type Spec = SpecDocumento | SpecHoja | SpecPresentacion

// ── Lo que se espera (para el recibo) ──
export type Esperado = {
  /** valores de celdas: «A5» (primera hoja) o «Resumen!B3» */
  celdas?: Record<string, number | string | boolean>
  /** textos que tienen que aparecer (títulos de sección, cifras, nombres) */
  contiene?: string[]
  /** títulos de las secciones o diapositivas pedidas, en orden */
  secciones?: string[]
  diapositivas?: number
  paginas?: number
  imagenes?: number
}

// ── El recibo de una entrega ──
export type EstadoReciboDocumento = 'verificado' | 'falla' | 'sin-pruebas'
export type ReciboDocumento = {
  estado: EstadoReciboDocumento
  frase: string
  comprobado: string[]        // lo que pasó, una línea cada cosa
  fallos: string[]            // lo que no pasó
  sinComprobar: string[]      // lo que Esme no pudo comprobar, dicho
  libreoffice: 'cruzado' | 'no-instalado' | 'fallo' | 'no-hacia-falta'
}

// ── Lo que se lee ──
export type LecturaDocumento = {
  tipo: TipoDocumento | 'csv'
  texto: string                       // el texto en orden, para la IA (recortado si es enorme)
  tablas: string[][][]
  hojas?: { nombre: string; filas: string[][] }[]
  diapositivas?: { titulo: string; texto: string; notas: string }[]
  recortado?: true
}

export type ResultadoCrear = { ok: true; ruta: string; bytes: number; recibo: ReciboDocumento } | { ok: false; error: string }
export type ResultadoLeer = { ok: true; lectura: LecturaDocumento } | { ok: false; error: string }
export type ResultadoComprobar = { ok: true; recibo: ReciboDocumento } | { ok: false; error: string }

/** `enTareas`: las herramientas viajan en todas las tareas del motor propio, no solo en las que piden documentos. */
export type PreferenciasDocumentos = { enTareas: boolean }

export type DocumentosApi = {
  crear(p: { tipo: TipoDocumento; spec: Spec; ruta: string; esperado?: Esperado }): Promise<ResultadoCrear>
  leer(ruta: string): Promise<ResultadoLeer>
  comprobar(ruta: string, esperado?: Esperado): Promise<ResultadoComprobar>
  /** ¿Hay LibreOffice para cruzar hojas y contar páginas? (Esme no lo necesita; si está, lo usa.) */
  libreoffice(): Promise<{ instalado: boolean; ruta: string | null }>
  preferencias(): Promise<PreferenciasDocumentos>
  ajustar(c: Partial<PreferenciasDocumentos>): Promise<PreferenciasDocumentos>
}
