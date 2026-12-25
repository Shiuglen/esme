// La puerta del registro local de la prueba (registro-prueba.ts) hacia la app: encenderlo, apagarlo y enseñar el fichero.
// Esme no lo envía a ningún sitio: «Mostrar el fichero» abre la carpeta y el probador lo comparte con el equipo si quiere.
import { app, ipcMain, shell } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { registroPrueba, type RegistroPrueba } from './registro-prueba'

let registro: RegistroPrueba | null = null
/** El registro de este ordenador, en <datos de Esme>/registro (junto a errores.log). */
export const registroDeLaPrueba = (): RegistroPrueba => (registro ??= registroPrueba(join(app.getPath('userData'), 'registro')))

export function registerPrueba(): void {
  ipcMain.handle('prueba:estado', () => registroDeLaPrueba().estado())
  ipcMain.handle('prueba:activar', () => registroDeLaPrueba().activar())
  ipcMain.handle('prueba:desactivar', () => registroDeLaPrueba().desactivar())
  ipcMain.handle('prueba:mostrar', () => {
    const { fichero } = registroDeLaPrueba().estado()
    if (!existsSync(fichero)) return { ok: false as const, error: 'Aún no hay nada apuntado.' }
    shell.showItemInFolder(fichero)
    return { ok: true as const }
  })
}
