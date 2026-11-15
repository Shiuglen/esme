// Tipos mínimos de pngjs (MIT, ya viene con qrcode) para leer el QR guardado en las pruebas.
declare module "pngjs" {
  export const PNG: { sync: { read(b: Buffer): { width: number; height: number; data: Buffer } } };
}
