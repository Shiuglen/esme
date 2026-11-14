// x11 (node-x11, MIT, JS puro) no trae tipos: solo lo que usa el escritorio aislado (pantalla.ts y su prueba real).
declare module 'x11' {
  type Cb<T> = (err: Error | null, r: T) => void
  export type XEvento = { name?: string; wid?: number; window?: number; x?: number; y?: number; [k: string]: unknown }
  export interface XTest {
    KeyPress: number; KeyRelease: number; ButtonPress: number; ButtonRelease: number; MotionNotify: number
    FakeInput(tipo: number, detalle: number, tiempo: number, ventana: number, x: number, y: number): void
  }
  export interface XClient {
    require(ext: 'xtest', cb: Cb<XTest>): void
    AllocID(): number
    GetImage(formato: number, dibujable: number, x: number, y: number, ancho: number, alto: number, mascara: number, cb: Cb<{ depth: number; visualId: number; data: Buffer }>): void
    GetKeyboardMapping(desde: number, cuantos: number, cb: Cb<number[][]>): void
    ChangeKeyboardMapping(primero: number, porKeycode: number, keysyms: number[]): void
    GetInputFocus(cb: Cb<unknown>): void
    QueryPointer(ventana: number, cb: Cb<{ rootX: number; rootY: number }>): void
    ChangeWindowAttributes(ventana: number, valores: Record<string, number>): void
    CreateWindow(id: number, padre: number, x: number, y: number, ancho: number, alto: number, borde: number, prof: number, clase: number, visual: number, valores: Record<string, number>): void
    MapWindow(id: number): void
    CreateGC(id: number, dibujable: number, valores: Record<string, number>): void
    PolyFillRectangle(dibujable: number, gc: number, rects: number[]): void
    on(evento: 'event', fn: (e: XEvento) => void): void
    on(evento: 'error' | 'end' | 'close', fn: (e?: unknown) => void): void
    removeListener(evento: string, fn: (...a: never[]) => void): void
    terminate(): void
  }
  export type XPantalla = { root: number; pixel_width: number; pixel_height: number; root_depth: number; white_pixel: number; black_pixel: number }
  export type XDisplay = { client: XClient; screen: XPantalla[]; min_keycode: number; max_keycode: number; image_byte_order: number }
  export function createClient(opciones: { display?: string; auth?: { name: string; data: string } }, cb: Cb<XDisplay>): void
  export const eventMask: Record<string, number>
}
