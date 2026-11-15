import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"

import DrapeBackground from "@/components/kokonutui/drape-background"
import HalftoneBackground from "@/components/kokonutui/halftone-background"
import TopoBackground from "@/components/kokonutui/topo-background"
import type { PlantillaId } from "./plantillas"

/**
 * El motivo de «Ocaso»: una puesta de sol sobre el agua, pintada aquí mismo en un lienzo pequeño (cielo que
 * clarea hacia el horizonte, el disco del sol, su reflejo a franjas y dos líneas de sierra). No es una imagen
 * de fuera: la trama de puntos la imprime a partir de su luz.
 */
const paisajes = new Map<string, string>()
/**
 * @param forma ancho entre alto del sitio donde va
 * @param horizonte altura del horizonte, de 0 a 1
 * @param sol posición horizontal del sol, de 0 a 1
 * @param negativo para tema claro
 */
function paisaje(forma: number, horizonte: number, sol: number, negativo: boolean): string {
  const clave = `${forma.toFixed(2)}|${horizonte.toFixed(3)}|${sol}|${negativo}`
  const hecho = paisajes.get(clave)
  if (hecho !== undefined) return hecho
  const ancho = forma < 1 ? 480 : Math.round(420 * forma)
  const alto = forma < 1 ? Math.round(480 / forma) : 420
  const lienzo = document.createElement("canvas")
  lienzo.width = ancho
  lienzo.height = alto
  const c = lienzo.getContext("2d")
  let dato = ""
  if (c) {
    const hy = alto * horizonte
    const cielo = c.createLinearGradient(0, 0, 0, hy)
    cielo.addColorStop(0, "#040404")
    cielo.addColorStop(0.5, "#151515")
    cielo.addColorStop(1, "#5c5c5c")
    c.fillStyle = cielo
    c.fillRect(0, 0, ancho, hy)
    // El resplandor y el disco, a medio ponerse.
    const r = Math.min(ancho, alto) * 0.11
    const sx = ancho * sol
    const sy = hy - r * 0.28
    const halo = c.createRadialGradient(sx, sy, r * 0.7, sx, sy, r * 3.6)
    halo.addColorStop(0, "rgba(255,255,255,0.5)")
    halo.addColorStop(1, "rgba(255,255,255,0)")
    c.fillStyle = halo
    c.fillRect(0, 0, ancho, hy)
    c.fillStyle = "#ffffff"
    c.beginPath()
    c.arc(sx, sy, r, 0, Math.PI * 2)
    c.fill()
    // Dos sierras, más altas lejos del sol: la lejana, gris; la cercana, casi negra.
    const sierra = (altura: number, tono: string, fase: number) => {
      c.fillStyle = tono
      c.beginPath()
      c.moveTo(0, hy)
      for (let x = 0; x <= ancho; x += 4) {
        const k = x / ancho
        const lejos = Math.min(1, Math.abs(k - sol) * 2.4)
        c.lineTo(x, hy - altura * (0.55 + 0.45 * Math.sin(k * 6.3 + fase)) * (0.65 + 0.35 * Math.sin(k * 17 + fase * 2.3)) * lejos)
      }
      c.lineTo(ancho, hy)
      c.closePath()
      c.fill()
    }
    sierra(r * 1.25, "#555555", 0.6)
    sierra(r * 0.7, "#161616", 2.4)
    // El agua: oscura, con el reflejo del sol a franjas que se ensanchan y se apagan hacia quien mira.
    const agua = c.createLinearGradient(0, hy, 0, alto)
    agua.addColorStop(0, "#242424")
    agua.addColorStop(0.35, "#0e0e0e")
    agua.addColorStop(1, "#000000")
    c.fillStyle = agua
    c.fillRect(0, hy, ancho, alto - hy)
    const fondo = Math.min(alto - hy, r * 9)
    for (let i = 0; i < 22; i++) {
      const t = i / 22
      const y = hy + 4 + t * t * fondo
      const medio = r * (0.55 + t * 1.9) * (0.7 + 0.3 * Math.sin(i * 2.1))
      c.fillStyle = `rgba(255,255,255,${0.62 * (1 - t) ** 1.5})`
      c.fillRect(sx - medio + Math.sin(i * 1.7) * r * 0.14, y, medio * 2, 1.5 + t * 5)
    }
    // Sobre papel claro la tinta imprime lo oscuro: se le da el negativo, y lo que queda impreso es el sol y su reflejo.
    if (negativo) {
      c.globalCompositeOperation = "difference"
      c.fillStyle = "#ffffff"
      c.fillRect(0, 0, ancho, alto)
      c.globalCompositeOperation = "source-over"
    }
    try {
      dato = lienzo.toDataURL("image/png")
    } catch {
      dato = ""
    }
  }
  paisajes.set(clave, dato)
  return dato
}

/**
 * El motivo de «Cielo», la de serie: un cielo de noche pintado aquí mismo (la vía láctea en diagonal, estrellas de
 * brillo desigual, una luna creciente con su halo y un banco de nubes que ella ilumina por arriba). La trama de puntos
 * lo imprime en gris; el único punto con acento es una estrella, y va aparte (ver ESTRELLA).
 */
const firmamentos = new Map<string, string>()
const ESTRELLA = { x: 0.17, y: 0.075 }
function firmamento(forma: number, negativo: boolean): string {
  const clave = `${forma.toFixed(2)}|${negativo}`
  const hecho = firmamentos.get(clave)
  if (hecho !== undefined) return hecho
  const ancho = forma < 1 ? 480 : Math.round(420 * forma)
  const alto = forma < 1 ? Math.round(480 / forma) : 420
  const lienzo = document.createElement("canvas")
  lienzo.width = ancho
  lienzo.height = alto
  const c = lienzo.getContext("2d")
  let dato = ""
  if (c) {
    // Un azar con semilla: el mismo cielo cada vez.
    let semilla = 20261115
    const azar = () => {
      semilla = (Math.imul(semilla, 1664525) + 1013904223) >>> 0
      return semilla / 4294967296
    }
    const lado = Math.min(ancho, alto)
    const fondo = c.createLinearGradient(0, 0, 0, alto)
    fondo.addColorStop(0, "#000000")
    fondo.addColorStop(0.5, "#0b0b0b")
    fondo.addColorStop(1, "#161616")
    c.fillStyle = fondo
    c.fillRect(0, 0, ancho, alto)
    // La vía láctea: una banda en diagonal hecha de muchas nubecillas de luz, más densa en su eje.
    const desde = { x: -0.1 * ancho, y: 0.62 * alto }
    const hasta = { x: 1.1 * ancho, y: 0.02 * alto }
    for (let i = 0; i < 520; i++) {
      const t = azar()
      const fuera = (azar() + azar() + azar() - 1.5) * lado * 0.16
      const x = desde.x + (hasta.x - desde.x) * t - fuera * 0.45
      const y = desde.y + (hasta.y - desde.y) * t + fuera
      const r = lado * (0.015 + azar() * 0.05)
      const g = c.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, `rgba(255,255,255,${0.05 + azar() * 0.07})`)
      g.addColorStop(1, "rgba(255,255,255,0)")
      c.fillStyle = g
      c.fillRect(x - r, y - r, r * 2, r * 2)
    }
    // Las estrellas: muchas tenues y unas pocas que se ven de lejos.
    for (let i = 0; i < 230; i++) {
      const x = azar() * ancho
      const y = azar() ** 1.35 * alto
      const fuerte = azar() > 0.9
      const r = fuerte ? 2.2 + azar() * 1.6 : 0.9 + azar() * 1.1
      c.fillStyle = `rgba(255,255,255,${fuerte ? 0.95 : 0.35 + azar() * 0.4})`
      c.beginPath()
      c.arc(x, y, r, 0, Math.PI * 2)
      c.fill()
    }
    // La luna creciente, arriba a la derecha, con su halo.
    const lx = ancho * 0.8
    const ly = alto * 0.12
    const lr = lado * 0.075
    const halo = c.createRadialGradient(lx, ly, lr * 0.9, lx, ly, lr * 3.4)
    halo.addColorStop(0, "rgba(255,255,255,0.2)")
    halo.addColorStop(1, "rgba(255,255,255,0)")
    c.fillStyle = halo
    c.fillRect(0, 0, ancho, alto)
    c.fillStyle = "#ffffff"
    c.beginPath()
    c.arc(lx, ly, lr, 0, Math.PI * 2)
    c.fill()
    // La sombra que hace el creciente, solo dentro del disco: el halo de fuera queda entero.
    c.save()
    c.beginPath()
    c.arc(lx, ly, lr, 0, Math.PI * 2)
    c.clip()
    c.fillStyle = "#2a2a2a"
    c.beginPath()
    c.arc(lx - lr * 0.42, ly - lr * 0.18, lr * 0.92, 0, Math.PI * 2)
    c.fill()
    c.restore()
    // El banco de nubes, bajo la luna: bolas que se solapan, con luz por arriba y sombra por abajo.
    const base = alto * 0.3
    for (let i = 0; i < 46; i++) {
      const k = i / 45
      const x = ancho * (0.2 + k * 0.95) + (azar() - 0.5) * lado * 0.05
      const r = lado * (0.05 + azar() * 0.07) * (0.6 + 0.4 * Math.sin(k * Math.PI))
      const y = base - Math.sin(k * Math.PI) * lado * 0.05 + (azar() - 0.5) * lado * 0.03
      const g = c.createLinearGradient(0, y - r, 0, y + r)
      g.addColorStop(0, "rgba(150,150,150,0.95)")
      g.addColorStop(0.45, "rgba(40,40,40,0.95)")
      g.addColorStop(1, "rgba(8,8,8,0.95)")
      c.fillStyle = g
      c.beginPath()
      c.arc(x, y, r, 0, Math.PI * 2)
      c.fill()
    }
    if (negativo) {
      c.globalCompositeOperation = "difference"
      c.fillStyle = "#ffffff"
      c.fillRect(0, 0, ancho, alto)
      c.globalCompositeOperation = "source-over"
    }
    try {
      dato = lienzo.toDataURL("image/png")
    } catch {
      dato = ""
    }
  }
  firmamentos.set(clave, dato)
  return dato
}

/** Si la página está en claro: lo dice el color-scheme de la raíz, que sigue al sistema o a data-theme. */
function leeClaro(): boolean {
  return !getComputedStyle(document.documentElement).colorScheme.includes("dark")
}
function useTemaClaro(): boolean {
  return useSyncExternalStore(
    (aviso) => {
      const medio = window.matchMedia("(prefers-color-scheme: dark)")
      medio.addEventListener("change", aviso)
      const ojo = new MutationObserver(aviso)
      ojo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })
      return () => {
        medio.removeEventListener("change", aviso)
        ojo.disconnect()
      }
    },
    leeClaro,
    () => false,
  )
}

interface Props {
  plantilla: PlantillaId
  /** Responde al dedo. En las tarjetas de muestra va quieto. */
  vivo?: boolean
  /** Trama más apretada para las tarjetas pequeñas. */
  fino?: boolean
}

/**
 * El arte de una plantilla. Cuatro piezas de KokonutUI, cada una pintada con la tinta de su plantilla
 * (--obra, --obra-luz, --obra-sombra). Ninguna se mueve sola: despiertan con el puntero y vuelven a dormirse.
 * Como van detrás del contenido, los toques se les hacen llegar desde la ventana.
 */
export const Fondo = memo(function Fondo({ plantilla, vivo = false, fino = false }: Props) {
  const caja = useRef<HTMLDivElement>(null)
  // «Ocaso» y «Cielo» se pintan a la medida del sitio: el horizonte de Ocaso queda por encima del rótulo de la fecha.
  const [sitio, setSitio] = useState<{ ancho: number; alto: number } | null>(null)
  useLayoutEffect(() => {
    const nodo = caja.current
    if (!nodo || (plantilla !== "ocaso" && plantilla !== "cielo")) return
    const mide = () => setSitio((s) => (s && Math.abs(s.ancho - nodo.clientWidth) < 24 ? s : { ancho: nodo.clientWidth, alto: nodo.clientHeight }))
    mide()
    const ojo = new ResizeObserver(mide)
    ojo.observe(nodo)
    return () => ojo.disconnect()
  }, [plantilla])
  const claro = useTemaClaro()
  const motivo =
    plantilla === "ocaso" && sitio && sitio.alto > 0
      ? fino
        ? paisaje(sitio.ancho / sitio.alto, 0.6, 0.87, claro)
        : paisaje(sitio.ancho / sitio.alto, (sitio.ancho < 768 ? 84 : 146) / sitio.alto, sitio.ancho < 768 ? 0.5 : 0.76, claro)
      : plantilla === "cielo" && sitio && sitio.alto > 0
        ? firmamento(sitio.ancho / sitio.alto, claro)
        : ""

  useEffect(() => {
    if (!vivo) return
    const raiz = caja.current?.firstElementChild
    if (!raiz) return
    let dentro = false
    const reenvia = (tipo: string, e: PointerEvent) =>
      raiz.dispatchEvent(
        new PointerEvent(tipo, {
          clientX: e.clientX,
          clientY: e.clientY,
          pointerId: e.pointerId,
          pointerType: e.pointerType,
          isPrimary: e.isPrimary,
          buttons: e.buttons,
          bubbles: false,
        }),
      )
    const alMover = (e: PointerEvent) => {
      const zona = caja.current?.getBoundingClientRect()
      const esta = !!zona && e.clientY >= zona.top && e.clientY <= zona.bottom
      if (esta) {
        dentro = true
        reenvia("pointermove", e)
      } else if (dentro) {
        dentro = false
        reenvia("pointerleave", e)
      }
    }
    const alTocar = (e: PointerEvent) => {
      const zona = caja.current?.getBoundingClientRect()
      if (!zona || e.clientY < zona.top || e.clientY > zona.bottom) return
      // La tela se empuja, no se agarra: agarrarla se llevaría el dedo de la página.
      if (plantilla !== "seda") reenvia("pointerdown", e)
      else reenvia("pointermove", e)
    }
    const alSoltar = (e: PointerEvent) => {
      if (plantilla !== "seda") reenvia("pointerup", e)
      if (e.pointerType !== "mouse" && dentro) {
        dentro = false
        reenvia("pointerleave", e)
      }
    }
    window.addEventListener("pointermove", alMover, { passive: true })
    window.addEventListener("pointerdown", alTocar, { passive: true })
    window.addEventListener("pointerup", alSoltar, { passive: true })
    window.addEventListener("pointercancel", alSoltar, { passive: true })
    return () => {
      window.removeEventListener("pointermove", alMover)
      window.removeEventListener("pointerdown", alTocar)
      window.removeEventListener("pointerup", alSoltar)
      window.removeEventListener("pointercancel", alSoltar)
    }
  }, [vivo, plantilla, motivo])

  const clase = "absolute inset-0 h-full w-full bg-transparent"
  return (
    <div ref={caja} aria-hidden="true" className="absolute inset-0">
      {plantilla === "cielo" && motivo && (
        <>
          <HalftoneBackground key={`cielo-${motivo.length}-${claro}`} className={clase} src={motivo} cell={fino ? 3.6 : 5.5} angle={0} loupe={vivo}>
            {null}
          </HalftoneBackground>
          {/* El único punto con acento: una estrella. */}
          <span className="estrella" style={{ left: `${ESTRELLA.x * 100}%`, top: `${ESTRELLA.y * 100}%` }} />
        </>
      )}
      {plantilla === "seda" && (
        <DrapeBackground key="seda" className={clase} wind={0} pleat={fino ? 16 : 34} interactive={vivo}>
          {null}
        </DrapeBackground>
      )}
      {plantilla === "ocaso" && motivo && (
        <HalftoneBackground key={`ocaso-${motivo.length}-${claro}`} className={clase} src={motivo} cell={fino ? 4.5 : 7} angle={45} loupe={vivo}>
          {null}
        </HalftoneBackground>
      )}
      {plantilla === "grabado" && (
        <TopoBackground key="grabado" className={clase} speed={0} interval={fino ? 0.09 : 0.06} interactive={vivo} labels={false} seed={26}>
          {null}
        </TopoBackground>
      )}
    </div>
  )
})
