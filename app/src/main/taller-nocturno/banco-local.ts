// Dónde están tus tareas de examen en este ordenador: el repositorio de donde salen (con su historia), sus dependencias
// ya instaladas y un Python para las del cerebro. Sin eso no hay con qué medirse, y se dice qué falta en una frase.
//
// Hoy las 30 tareas salen de la historia del propio código de Esme (banco/tareas.json): solo las tiene quien tiene ese
// repositorio. Las tareas de cada persona (el «canario» sobre tus tareas con recibo) son el paso siguiente.
import { join } from 'node:path'
import type { TareaBanco } from '../banco/banco'
import type { BancoDeNoche } from './servicio'

export type DepsBancoLocal = {
  existe(ruta: string): boolean
  /** ¿Tiene ese repositorio el commit? (`git cat-file -e`) */
  tieneCommit(repo: string, commit: string): Promise<boolean>
  plataforma: NodeJS.Platform
}

const PYTHONS = [['.venv', 'bin', 'python'], ['.venv', 'Scripts', 'python.exe']]

export async function bancoLocal(o: { repo: string | null; candidatos: readonly string[]; tareas: readonly TareaBanco[] }, d: DepsBancoLocal): Promise<BancoDeNoche> {
  // las órdenes de la noche pasan por una valla hecha para la consola de Linux y macOS (valla.ts)
  if (d.plataforma === 'win32') return { ok: false, falta: 'Mejorarme de noche aún no funciona en Windows: de momento, solo en Linux y macOS.' }
  if (!o.tareas.length) return { ok: false, falta: 'No tengo tareas de examen con que medirme.' }
  const muestra = o.tareas[0].commit
  const vale = async (repo: string) => d.existe(join(repo, '.git')) && (await d.tieneCommit(repo, muestra).catch(() => false))
  let repo: string | null = null
  if (o.repo) {
    if (!(await vale(o.repo))) return { ok: false, falta: `En «${o.repo}» no encuentro la historia de donde salen mis tareas de examen.` }
    repo = o.repo
  } else {
    for (const c of o.candidatos) if (await vale(c)) { repo = c; break }
    if (!repo) return { ok: false, falta: 'Mis tareas de examen salen de la historia de mi propio código y no la encuentro en este ordenador. Si la tienes, dime en qué carpeta está.' }
  }
  const modulos = join(repo, 'app', 'node_modules')
  const conModulos = d.existe(join(modulos, 'vitest', 'package.json'))
  const python = PYTHONS.map((p) => join(repo!, ...p)).find((p) => d.existe(p))
  // una tarea que no se puede examinar aquí no se corre: fallaría cada noche y no mediría nada
  const tareas = o.tareas.filter((t) => (t.lenguaje === 'ts' ? conModulos : !!python))
  if (!tareas.some((t) => t.grupo === 'apartada') || !tareas.some((t) => t.grupo === 'vista')) {
    return { ok: false, falta: `Para examinarme necesito las dependencias de la app instaladas en «${join(repo, 'app')}» (npm install) o el Python de la memoria en «${join(repo, '.venv')}».` }
  }
  return { ok: true, tareas, entorno: { repo, ...(conModulos ? { modulos } : {}), ...(python ? { python } : {}) } }
}
