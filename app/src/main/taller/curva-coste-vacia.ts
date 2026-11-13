// La curva del coste sin tareas, para la ventana fuera de Electron (el navegador, el laboratorio). Vive aparte y sin más
// imports que tipos: curva-coste.ts arrastra a resultados.ts y de ahí a módulos que leen ficheros (node:fs), y la
// ventana que los importa se queda en blanco en desarrollo (renderer/sin-node.test.ts). Es lo mismo que
// curvaCosteDe([], { ahora: 0 }); curva-coste-vacia.test.ts lo vigila.
import type { CurvaCoste } from './curva-coste'

export const CURVA_COSTE_VACIA: CurvaCoste = {
  paso: 'dia',
  todas: {
    tipo: 'todas', nombre: 'Todas', unidad: 'peso',
    total: { tareas: 0, comprobadas: 0, tasa: 0, coste: null, costePorTarea: null, porComprobado: null, peso: 0, pesoPorComprobado: null },
    puntos: [], antes: null, ahora: null, cambio: null, frase: 'Todas: aún no hay tareas.',
  },
  tipos: [],
  hasta: 0,
}
