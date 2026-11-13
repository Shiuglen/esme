import '@fontsource-variable/bodoni-moda'
import '@fontsource-variable/funnel-display'
import '@fontsource-variable/funnel-sans'
import '@fontsource-variable/jetbrains-mono'
// las letras de la piel de casa van en el primer pintado: cargadas a demanda, la app arrancaba en la letra de respaldo
// (Times) y saltaba a la suya un instante después. Una prueba (letras-de-casa.test.ts) vigila que sigan aquí si la piel cambia.
import '@fontsource-variable/newsreader'
import '@fontsource-variable/geist'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { recogerFallosDeLaVentana } from './lib/fallos-ventana'
import './styles/esme.css'

// lo que falle en la ventana desde aquí se cuenta en el informe de fallos (solo se envía si tú quieres)
recogerFallosDeLaVentana()
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
