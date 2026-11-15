// El QR de emparejar: contenido (dirección, clave del puente, código de un solo uso) y su dibujo (terminal e imagen).
import { chmodSync } from "node:fs";
import QRCode from "qrcode";
import type { Almacen, EstadoPuente } from "./almacen.js";
import { aBase64Url } from "./bytes.js";
import { construirQr } from "./contenido-qr.js";

/** Un código nuevo (anula el anterior) y el texto del QR que lo lleva. */
export function crearQr(almacen: Almacen, estado: Pick<EstadoPuente, "direcciones" | "nombre">, ahora = Date.now()): { texto: string; caduca: number } {
  const { codigo, caduca } = almacen.nuevoCodigo(ahora);
  const texto = construirQr({ v: 1, a: estado.direcciones, k: aBase64Url(almacen.identidad().publica), c: aBase64Url(codigo), n: estado.nombre, x: caduca });
  return { texto, caduca };
}

export const dibujarQr = (texto: string): Promise<string> => QRCode.toString(texto, { type: "terminal", small: true, errorCorrectionLevel: "M" });

/** Guarda el QR como imagen (PNG) con permisos 0600: lleva el código de un solo uso. */
export async function guardarQr(texto: string, ruta: string): Promise<void> {
  await QRCode.toFile(ruta, texto, { type: "png", width: 520, margin: 2, errorCorrectionLevel: "M" });
  chmodSync(ruta, 0o600);
}
