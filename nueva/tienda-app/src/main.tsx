import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import "./plantillas/plantillas.css"
import App, { aplicaTinte, estadoInicial, tinteDelEstado } from "./App"
import { ProveedorPlantilla, plantillaInicial } from "./plantillas/plantillas"

document.documentElement.lang = "es"

// La plantilla y el color de la ficha abierta se ponen antes del primer fotograma: la página nace ya vestida.
const plantilla = plantillaInicial()
const inicial = estadoInicial()
aplicaTinte(tinteDelEstado(inicial))

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ProveedorPlantilla inicial={plantilla}>
      <App inicial={inicial} />
    </ProveedorPlantilla>
  </StrictMode>,
)

// Pasado el primer fotograma, los cambios de color entre fichas ya son una transición.
requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.add("lista-para-cambiar")))
