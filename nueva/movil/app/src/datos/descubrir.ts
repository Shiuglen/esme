// Buscar el ordenador en la red local (Bonjour, `_esme-movil._tcp`). Si la pieza nativa falta o falla, devuelve «nada»: la app sigue
// con las direcciones que trae el código QR. Nada de esto es secreto: la clave del ordenador se comprueba al conectar.
export type Hallazgo = { readonly nombre: string; readonly direcciones: readonly string[] };

type Servicio = { name?: string; host?: string; port?: number; addresses?: string[] };
export async function buscarOrdenadores(plazoMs = 4000): Promise<Hallazgo[]> {
  let z: { scan(t: string, p: string, d: string): void; stop(): void; removeDeviceListeners?(): void; on(e: string, f: (x: never) => void): void } | undefined;
  try {
    const Zeroconf = (require("react-native-zeroconf") as { default: new () => NonNullable<typeof z> }).default;
    z = new Zeroconf();
  } catch { return []; }
  const zz = z;
  return new Promise<Hallazgo[]>((resolve) => {
    const vistos = new Map<string, Hallazgo>();
    const fin = () => { try { zz.stop(); zz.removeDeviceListeners?.(); } catch { /* ya parado */ } resolve([...vistos.values()]); };
    const reloj = setTimeout(fin, plazoMs);
    zz.on("resolved", ((s: Servicio) => {
      const v4 = (s.addresses ?? []).filter((a) => /^\d+\.\d+\.\d+\.\d+$/.test(a));
      if (!s.port || v4.length === 0) return;
      vistos.set(s.name ?? v4[0]!, { nombre: s.name ?? "Tu ordenador", direcciones: v4.map((a) => `${a}:${s.port}`) });
    }) as never);
    zz.on("error", (() => { clearTimeout(reloj); fin(); }) as never);
    try { zz.scan("esme-movil", "tcp", "local."); } catch { clearTimeout(reloj); fin(); }
  });
}
