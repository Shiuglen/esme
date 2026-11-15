export type Donde = 'harness' | 'app' | 'tienda' | 'adn'
export type TipoComprobacion = 'prueba' | 'lint' | 'auditoria' | 'tipo'
export type Tema = 'claro' | 'oscuro'

export interface Comprobacion {
  id: string
  texto: string
  donde: Donde
  tipo: TipoComprobacion
  tecnico: string
}

export interface Rasgo {
  id: string
  numero: number
  nombre: string
  frase: string
  que_es: string[]
  entra_si: string[]
  ia: string
  detalle: string
  comprobaciones: Comprobacion[]
}

export interface Ancla {
  id: string
  nombre: string
  frase: string
}

export interface Par {
  texto: string
  sobre: string
}

export interface Adn {
  version: string
  fecha: string
  titulo: string
  entradilla: string
  limite_fichas: number
  vocabulario_prohibido: string[]
  anclas: Ancla[]
  escena: {
    descripcion: string
    contraste_minimo: number
    tokens: Record<Tema, Record<string, string>>
    pares: Par[]
  }
  rasgos: Rasgo[]
}
