import { X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Dialog } from "radix-ui";
import { Drawer } from "vaul";
import { useSyncExternalStore, type ReactNode } from "react";
import { muelleHoja } from "@/nucleo/movimiento";
import { Boton } from "./base";

const MOVIL = "(max-width: 767px)";
export function useMovil(): boolean {
  return useSyncExternalStore(
    (f) => { const m = window.matchMedia?.(MOVIL); m?.addEventListener("change", f); return () => m?.removeEventListener("change", f); },
    () => window.matchMedia?.(MOVIL).matches ?? false,
  );
}

/** Profundidad por hojas: una hoja lateral de 560 px (cajón en el móvil). La página de debajo no cambia y Esc la cierra. */
export function Hoja({ abierta, alCerrar, titulo, pie, children, ancho = 560 }: { abierta: boolean; alCerrar: () => void; titulo: ReactNode; pie?: ReactNode; children: ReactNode; ancho?: number }) {
  const movil = useMovil();
  if (movil) {
    return (
      <Drawer.Root open={abierta} onOpenChange={(o) => !o && alCerrar()}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/55" />
          <Drawer.Content data-testid="hoja" className="fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-hoja border border-raya bg-capa-1 outline-none">
            <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-raya-fuerte" />
            <Drawer.Title className="px-4 pt-3 pb-2 text-lg font-semibold">{titulo}</Drawer.Title>
            <Drawer.Description className="sr-only">Detalle</Drawer.Description>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">{children}</div>
            {pie && <div className="border-t border-raya p-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">{pie}</div>}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }
  return (
    <Dialog.Root open={abierta} onOpenChange={(o) => !o && alCerrar()}>
      <Dialog.Portal forceMount>
        <AnimatePresence>
          {abierta && (
            <>
              <Dialog.Overlay asChild forceMount><motion.div className="fixed inset-0 z-50 bg-black/45" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} /></Dialog.Overlay>
              <Dialog.Content asChild forceMount aria-describedby={undefined}>
                <motion.aside data-testid="hoja" style={{ width: ancho }} className="fixed top-0 right-0 z-50 flex h-dvh max-w-full flex-col rounded-l-hoja border-l border-raya bg-capa-1 shadow-hoja outline-none"
                  initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }} transition={muelleHoja}>
                  <header className="flex items-center gap-3 border-b border-raya px-5 py-3.5">
                    <Dialog.Title className="min-w-0 flex-1 truncate text-lg font-semibold">{titulo}</Dialog.Title>
                    <Dialog.Close asChild><Boton tono="fantasma" talla="i" aria-label="Cerrar"><X className="size-4" /></Boton></Dialog.Close>
                  </header>
                  <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
                  {pie && <footer className="border-t border-raya px-5 py-3">{pie}</footer>}
                </motion.aside>
              </Dialog.Content>
            </>
          )}
        </AnimatePresence>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
