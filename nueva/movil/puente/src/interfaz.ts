// Elegir la interfaz de la red local en la que escucha el puente. Nunca 0.0.0.0 ni :: salvo que se pida a propósito.
import { networkInterfaces } from "node:os";

export type InterfazLocal = { readonly nombre: string; readonly direccion: string };

export function interfacesLocales(incluirBucle = false): InterfazLocal[] {
  const salida: InterfazLocal[] = [];
  for (const [nombre, lista] of Object.entries(networkInterfaces())) {
    for (const d of lista ?? []) if (d.family === "IPv4" && (incluirBucle || !d.internal)) salida.push({ nombre, direccion: d.address });
  }
  return salida;
}

export class ErrorInterfaz extends Error { constructor(m: string) { super(m); this.name = "ErrorInterfaz"; } }

/** Acepta un nombre de interfaz («wlan0») o una dirección IPv4 que sea de este ordenador. Devuelve la dirección. */
export function resolverInterfaz(valor: string | undefined, o: { permitirTodas?: boolean } = {}): string {
  const todas = interfacesLocales(true);
  const ayuda = () => todas.length ? ` Las que hay: ${todas.map((i) => `${i.nombre} (${i.direccion})`).join(", ")}.` : "";
  if (!valor) throw new ErrorInterfaz(`Elige en qué red local escucha el puente con --interfaz (nombre o dirección).${ayuda()}`);
  if (valor === "0.0.0.0" || valor === "::") {
    if (!o.permitirTodas) throw new ErrorInterfaz("Escuchar en todas las redes no se hace por defecto: elige una interfaz concreta (o pide --permitir-todas-las-redes si de verdad lo quieres).");
    return valor;
  }
  if (valor === "localhost") return "127.0.0.1";
  const porNombre = todas.find((i) => i.nombre === valor);
  if (porNombre) return porNombre.direccion;
  const porIp = todas.find((i) => i.direccion === valor);
  if (porIp) return porIp.direccion;
  throw new ErrorInterfaz(`«${valor}» no es una red de este ordenador.${ayuda()}`);
}
