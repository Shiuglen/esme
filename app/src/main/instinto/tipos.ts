// Los tipos del instinto que cruzan a la ventana (window.daimon.instinto). Sin nada de Node: la interfaz los importa.

/** Lo que se sabe de «cuando dice esta opción con `umbral` o más»: cuántas veces, cuántas acertó, la cota y si las
 *  últimas van peor que su historia. */
export type Tramo = { umbral: number; n: number; aciertos: number; cota: number; estropeandose: boolean }
export type Cuenta = {
  clase: string; decisor: string
  /** Las preguntas de la clase que ya tienen verdad, y cuántas de cada opción (lo que tú sueles decir). */
  preguntas: number; reparto: number[]
  /** Las que este decisor contestó, cuántas acertó y la cota de ese acierto. */
  n: number; aciertos: number; cota: number
  /** La calibración (ECE: cuánto se aleja lo que dice estar de seguro de lo que acierta) y el error de Brier. De información. */
  ece: number; brier: number
  ms: number
  ultimas: { n: number; aciertos: number }
  estropeandose: boolean
  /** Por cada opción, sus tramos en el orden de la REJILLA. */
  opciones: Tramo[][]
}

/** Un servidor local de modelos de decisión (`POST /v1/systemone`) y el modelo al que se le pregunta. */
export type Servidor = { url: string; modelo: string }
export type AjustesInstinto = { servidores: Servidor[] }

export type ApiInstinto = {
  /** Lo que cada decisor lleva demostrado, por clase de decisión (`permiso:execute`…), de la clase con más preguntas a la que menos. */
  cuentas(): Promise<Cuenta[]>
  ajustes(): Promise<AjustesInstinto>
  /** Guarda a qué servidores locales se les pregunta: solo direcciones de tu ordenador. */
  ajustar(a: AjustesInstinto): Promise<{ ok: true; ajustes: AjustesInstinto } | { ok: false; error: string }>
  /** Los modelos que sirve un servidor local (ollaya en 127.0.0.1:11435, Ollama en 127.0.0.1:11434). null si no contesta. */
  modelos(url: string): Promise<string[] | null>
}
