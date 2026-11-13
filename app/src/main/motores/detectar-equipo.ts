// Una sola manera de saber qué programas hay en este equipo: el PATH de tu terminal (aunque Esme se abra desde el
// menú, que hereda otro) con la carpeta de motores de Esme delante. La usan el Taller, Ajustes › Proveedores y la Tienda:
// antes Ajustes miraba solo el PATH del proceso y decía «instálalo» de un motor que el Taller sí encontraba.
import { access, constants } from 'node:fs/promises'
import { homedir } from 'node:os'
import { conNativa } from './claude-cuenta'
import { detectarMotores } from './acp-motores'
import { prepararPath } from './path-login'
import { pathConPrefijo, prefijoMotores } from './prefijo'
import { crearWhich, extsPlataforma } from './which'

const existe = (r: string) => access(r, constants.X_OK).then(() => true, () => false)

/** El «which» de este equipo. `datos` es la carpeta de datos de Esme (la de sus motores cuelga de ahí). */
export async function whichDelEquipo(datos: string) {
  await prepararPath()
  return crearWhich(pathConPrefijo(conNativa(process.env.PATH, homedir()), prefijoMotores(datos)), existe, { exts: extsPlataforma(process.platform, process.env.PATHEXT) })
}

export const detectarDelEquipo = async (datos: string) => detectarMotores(await whichDelEquipo(datos))

/** Un nombre de programa, sin rutas ni nada que el shell interprete. */
const PROGRAMA = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,31}$/
export const MAX_PROGRAMAS = 12

/** Los programas de la lista que NO están en este equipo, en su orden. null si la lista no es válida. */
export async function faltanProgramas(nombres: unknown, which: (bin: string) => Promise<string | null>): Promise<string[] | null> {
  if (!Array.isArray(nombres) || nombres.length > MAX_PROGRAMAS || !nombres.every((n) => typeof n === 'string' && PROGRAMA.test(n))) return null
  const hay = await Promise.all(nombres.map((n: string) => which(n)))
  return nombres.filter((_, i) => !hay[i])
}
