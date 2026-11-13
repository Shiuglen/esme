// Muestra para la prueba del escáner (src/renderer/lib/vocabulario.test.ts): qué cuenta como texto visible y qué no.
import { motor } from './no-existe'

export const etiqueta = (n: number) => `Hay ${n} tareas en el motor`
const tipo = 'motor'
export function Vista({ estado }: { estado: string }) {
  if (estado === 'Taller abierto') return null
  return (
    <div className="motor-x taller:hover" data-testid="taller">
      <h1>El Taller</h1>
      <button type="button" title="Abrir la Tienda" aria-label="Abrir la Tienda">{tipo}</button>
      <p>{motor}</p>
    </div>
  )
}
