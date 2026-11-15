import type { CSSProperties } from "react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

/* El aviso de Sonner, reteñido con las variables de la tienda (sin next-themes: el tema lo dan las variables).
   Nace abajo, justo encima de la barra de pestañas, que es donde está el dedo, y es opaco: lo de debajo no se lee a través. */
const ABAJO = "calc(env(safe-area-inset-bottom, 0px) + 84px)"

function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="light"
      position="bottom-center"
      visibleToasts={1}
      duration={2600}
      offset={{ bottom: ABAJO }}
      mobileOffset={{ bottom: ABAJO, left: "16px", right: "16px" }}
      toastOptions={{
        classNames: {
          toast: "!bg-superficie !border !border-linea !shadow-[var(--sombra-flota)] !rounded-[20px] !px-4 !py-3 !gap-3 !font-sans",
          title: "!text-[15px] !font-semibold !leading-5",
          description: "!text-[14px] !leading-5 !text-tinta-2",
        },
      }}
      style={
        {
          "--normal-bg": "var(--superficie)",
          "--normal-text": "var(--tinta)",
          "--normal-border": "var(--linea)",
          fontFamily: "var(--font-sans)",
        } as CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
