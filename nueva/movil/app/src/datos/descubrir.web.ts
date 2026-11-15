// En el navegador no hay forma de buscar por Bonjour.
export type Hallazgo = { readonly nombre: string; readonly direcciones: readonly string[] };
export async function buscarOrdenadores(_plazoMs = 4000): Promise<Hallazgo[]> { return []; }
