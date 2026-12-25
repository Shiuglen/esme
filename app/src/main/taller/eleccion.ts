// El Tálamo de los motores: cuando el relevo necesita OTRO motor, no coge el primero de la lista —
// coge el que MÁS acierta según su historial real (los veredictos del Taller, por motor).
//
// El puntaje es la MEDIA de la misma creencia de la que Automático saca su muestra (renderer/taller/eleccion.ts):
// Beta(aciertos+2, fallos+2), con los fallos de calidad de la curva (fallos.ts → cuentaComoFallo). Una sola verdad:
//  1) una racha corta con suerte (1 de 1) no aplasta a un motor bien probado (18 de 20);
//  2) un motor sin historial arranca en 0,5 —neutro— para que se pruebe, no se muera de hambre.
// Los filtros duros (instalado, sin cuota, pide aprobación, excluido) los pone quien llama; esto solo ORDENA.

export type SenalMotor = { motor: string; veredictos: number; aciertos: number; fallos?: number }

/** La media de Beta(aciertos+2, fallos+2) de un motor (los fallos: veredictos negativos + fallos de calidad); sin historial, 0,5. */
export function puntajeMotor(s: SenalMotor | undefined): number {
  const v = s?.veredictos ?? 0
  const a = s?.aciertos ?? 0
  const f = s?.fallos ?? 0
  return (a + 2) / (v + f + 4)
}

/** Ordena los candidatos de mejor a peor por su tasa suavizada. Empate → orden original (estable):
 *  no revuelve sin motivo. Solo toca los ids dados; los motores ajenos se ignoran. */
export function ordenarMotoresPorHistorial(ids: string[], porMotor: SenalMotor[]): string[] {
  const por = new Map(porMotor.map((m) => [m.motor, m]))
  return ids
    .map((id, i) => ({ id, i, p: puntajeMotor(por.get(id)) }))
    .sort((a, b) => b.p - a.p || a.i - b.i)
    .map((x) => x.id)
}
