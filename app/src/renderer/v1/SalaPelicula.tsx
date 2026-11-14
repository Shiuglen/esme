// La película trae el resaltado de código (shiki) y su animación: va en su trozo y se pide al acercarse al botón que la
// abre, no al abrir la app (`arranque.test.ts` lo vigila). La abren la hoja (Documento.tsx) e Inicio
// (casa/MientrasNoEstabas.tsx): las dos por aquí, para que sea el mismo trozo.
import { lazy, Suspense, type ComponentProps } from 'react'

/** Pide el trozo de la película (una vez; las demás no cuestan). Al acercarse a su botón, para que abra sin espera. */
export const pedirPelicula = () => import('./LaPelicula').then((m) => ({ default: m.LaPelicula }))
const LaPelicula = lazy(pedirPelicula)

export function SalaPelicula(p: ComponentProps<typeof LaPelicula>) {
  return <Suspense fallback={null}><LaPelicula {...p} /></Suspense>
}
