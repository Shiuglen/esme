// Se carga antes de cada fichero de pruebas: al acabar el fichero, fuera las carpetas temporales de sus Faros.
import { afterAll } from 'vitest'
import { limpiarCarpetas } from './ayuda.ts'

afterAll(limpiarCarpetas)
