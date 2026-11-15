// Contrato Rumbo: lo que la persona dice a una tarea EN MARCHA. La cola es del servidor; el bucle la mira en el límite entre
// herramientas (nunca a mitad de una) y deja constancia: evento `rumbo.entregado` y línea en el recibo.
export type Rumbo = { readonly id: string; readonly texto: string };

export interface ColaRumbo {
  /** Saca (y borra de la cola) lo que la persona quiere decir ya. Síncrono: entre mirar y sacar no se cuela nada. */
  tomar(): readonly Rumbo[];
}

/** «La persona cambió el rumbo en el paso N» (paso = herramientas resueltas hasta entonces). */
export type CorreccionDeRecibo = { readonly id: string; readonly paso: number; readonly texto: string };
