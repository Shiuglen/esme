/* Las historias de la portada. Todas salen de datos reales: lo destacado, las colecciones y las llegadas del
   catálogo, y los paquetes instalados. Los titulares y relatos están en datos/voz.ts. */
import { type Fila, anthropic, coleccion, cosaPorId, descripcionDe, hoy, nombreDe } from "./catalogo"
import { type App, sinEstrenar } from "./datos"
import { APPS_DEL_DIA, COLECCIONES_PORTADA } from "./voz"
import { fechaCorta } from "@/lib/texto"
import { miles } from "@/nav"

export interface Historia {
  clave: string
  clase: "app" | "cifra"
  rotulo: string
  titulo: string
  relato: string[]
  /** La única cifra que rueda en la portada (la de la colección) y el titular partido a su alrededor. */
  cifra?: number
  partes?: [string, string]
  /** Cosas del catálogo que la historia enseña. */
  filas: Fila[]
  /** Paquetes instalados que la historia enseña. */
  apps?: App[]
  /** La hora de cada llegada, por identificador. */
  horas?: Record<string, string>
  /** Cuántas hay en total, si la lista es solo el principio. */
  total?: number
  boton: { texto: string; va: "obtener" | "coleccion" | "tipo" | "tuyo"; dato?: string }
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
function diaLargo(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return m ? `${Number(m[3])} de ${MESES[Number(m[2]) - 1]}` : iso
}

/** La app del día: una de la rueda, según el día del año. Si el catálogo ya no la trae, la siguiente. */
function appDelDia(fecha: Date): Historia | null {
  const inicio = Date.UTC(fecha.getFullYear(), 0, 0)
  const dia = Math.floor((Date.UTC(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()) - inicio) / 86400000)
  for (let k = 0; k < APPS_DEL_DIA.length; k++) {
    const elegida = APPS_DEL_DIA[(dia + k) % APPS_DEL_DIA.length]
    const fila = cosaPorId(elegida.id)
    if (!fila) continue
    return {
      clave: "app-del-dia",
      clase: "app",
      rotulo: "App del día",
      titulo: elegida.voz.titulo,
      relato: elegida.voz.relato,
      filas: [fila],
      boton: { texto: `Obtener ${nombreDe(fila)}`, va: "obtener" },
    }
  }
  return null
}

function llegadas(): Historia | null {
  const [dia, cuantas] = hoy.dias[0] ?? []
  if (!dia || !hoy.recientes.length) return null
  const anterior = hoy.dias[1]
  const horas: Record<string, string> = {}
  for (const r of hoy.recientes) horas[r.fila[0]] = r.fecha.slice(11, 16)
  return {
    clave: "llegadas",
    clase: "cifra",
    rotulo: "Llegó al catálogo",
    titulo: `${miles(cuantas)} conectores entraron al registro de MCP el ${diaLargo(dia)}`,
    relato: [
      `Es lo que el registro de MCP fecha el ${diaLargo(dia)}, leído a las ${hoy.generado.slice(11, 16)} UTC.` +
        (anterior ? ` El ${fechaCorta(anterior[0])} fueron ${miles(anterior[1])}.` : ""),
      "Estas son las doce más recientes, con su hora.",
    ],
    cifra: cuantas,
    filas: hoy.recientes.map((r) => r.fila),
    horas,
    boton: { texto: "Buscar entre los conectores", va: "tipo", dato: "servidor" },
  }
}

function colecciones(): Historia[] {
  const lista: Historia[] = []
  // Una sola colección en la portada, a todo el ancho; las demás están en Apps y en Buscar.
  for (const c of COLECCIONES_PORTADA.slice(0, 1)) {
    const col = coleccion(c.clave)
    if (!col) continue
    lista.push({
      clave: `col-${c.clave}`,
      clase: "cifra",
      rotulo: col.titulo,
      titulo: c.titulo(miles(col.total)),
      partes: c.titulo("\u0000").split("\u0000") as [string, string],
      relato: c.relato,
      cifra: col.total,
      filas: col.filas,
      total: col.total,
      boton: { texto: `Abrir ${col.titulo} en Buscar`, va: "coleccion", dato: c.clave },
    })
  }
  return lista
}

function tuyoSinEstrenar(): Historia | null {
  if (!sinEstrenar.length) return null
  const primero = [...sinEstrenar].sort((a, b) => Number(!!b.icono) - Number(!!a.icono) || b.skills.length - a.skills.length)
  return {
    clave: "sin-estrenar",
    clase: "cifra",
    rotulo: "Lo tuyo",
    titulo: sinEstrenar.length === 1 ? "Un paquete tuyo sin estrenar" : `${miles(sinEstrenar.length)} paquetes tuyos sin estrenar`,
    relato: ["Están instalados en tu ordenador y no consta ni un uso.", "Abre uno y mira cuándo entraría en acción."],
    cifra: sinEstrenar.length,
    filas: [],
    apps: primero.slice(0, 12),
    total: sinEstrenar.length,
    boton: { texto: "Ver todo lo tuyo", va: "tuyo" },
  }
}

function deAnthropic(): Historia | null {
  if (!anthropic.length) return null
  const lsp = anthropic.filter((f) => /-lsp$/.test(f[2])).length
  return {
    clave: "anthropic",
    clase: "cifra",
    // La lista sale de autor = «Anthropic» en el catálogo: se dice eso, no que estén firmados.
    rotulo: "De Anthropic",
    titulo: `${miles(anthropic.length)} plugins con Anthropic como autor`,
    relato: [
      (lsp ? `${lsp} son servidores de lenguaje, de C y C++ a TypeScript. ` : "") +
        "El resto va de revisar código y su seguridad a crear skills, plugins y servidores MCP.",
      "Cada uno se instala con una orden.",
    ],
    cifra: anthropic.length,
    filas: [...anthropic].sort((a, b) => Number(/-lsp$/.test(a[2])) - Number(/-lsp$/.test(b[2])) || descripcionDe(b).length - descripcionDe(a).length),
    boton: { texto: "Buscar entre los paquetes", va: "tipo", dato: "paquete" },
  }
}

export function historiasDe(fecha: Date): Historia[] {
  return [appDelDia(fecha), llegadas(), ...colecciones(), tuyoSinEstrenar(), deAnthropic()].filter((h): h is Historia => !!h)
}

let hechas: Historia[] | null = null
export function historias(): Historia[] {
  return (hechas ??= historiasDe(new Date()))
}
export const historiaPorClave = (clave: string | null | undefined) => (clave ? historias().find((h) => h.clave === clave) : undefined)
