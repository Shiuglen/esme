// Anunciarse en la red local con Bonjour/mDNS (bonjour-service, MIT) para que el teléfono encuentre el puente.
// Solo se anuncian la huella de la clave y el nombre: nada secreto. El teléfono comprueba la clave de verdad al conectar.
import { Bonjour } from "bonjour-service";

export const TIPO_SERVICIO = "esme-movil"; // _esme-movil._tcp
export type DatosAnuncio = { readonly nombre: string; readonly puerto: number; readonly host: string; readonly txt: Readonly<Record<string, string>> };
export interface Anunciador {
  publicar(d: DatosAnuncio): void;
  detener(): Promise<void>;
}

export function anunciadorBonjour(): Anunciador {
  let b: Bonjour | undefined;
  return {
    publicar(d) {
      // `interface`: solo en la interfaz elegida (no se anuncia por las demás redes).
      b = new Bonjour((d.host === "0.0.0.0" || d.host === "::" ? {} : { interface: d.host }) as never); // las opciones son de multicast-dns
      b.publish({ name: d.nombre, type: TIPO_SERVICIO, protocol: "tcp", port: d.puerto, txt: { ...d.txt } });
    },
    detener() {
      return new Promise<void>((resolve) => {
        if (!b) return resolve();
        const x = b;
        b = undefined;
        x.unpublishAll(() => { x.destroy(() => resolve()); });
        setTimeout(resolve, 1500).unref();
      });
    },
  };
}
