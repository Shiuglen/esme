// La pieza de la interfaz v1 en marcha (?pieza=oficio&plantilla=esme.casa.despacho): el mismo OficioApp de la app, con
// tareas de ejemplo con la forma real del Taller (el modo web no tiene Taller). Sirve para ver Hoy lleno y probar la muesca.
import { useEffect, useState } from 'react'
import type { Episodio, Esfuerzo, Hecho, Hechos, MotorTaller, PlanVuelo, ResultadoEncargo, TareaTaller } from '../lib/bridge'
import type { DeUnProveedor } from '../../main/taller/por-proveedor'
import type { PlanDeCaja } from '../v1/Conversar'
import { celdasDePlan, celdasDeFuturos, type PreciosDeNiveles } from '../v1/plan-en-vivo'
import { etiqueta, quienDicho } from '../../main/motores/proveedor-persona'
import type { FondoMuesca } from '../v1/muesca'
import { vueltaDe } from '../casa/mientras'
import { peliculaDeMuestra } from './PiezaPelicula'
import type { EleccionEsfuerzo } from '../../main/esfuerzo/niveles'
import type { Tarjeta } from '../../main/conexiones/componer'
import type { ItemLinea } from '../taller/linea'
import { PIEL_BASE } from '../tinta/piel'
import { pielDelOficio } from '../v1/caracter-oficio'
import { PiezaMemoria } from './PiezaMemoria'
import { Tienda } from '../paginas/TiendaVista'
import { componer, type CapaPlantilla } from '../v1/taller-plantilla'
import { EVENTO_INTERFAZ, leerPlantilla } from '../v1/interfaz'
import { vestirApp } from '../tinta/vestir'
import { ordenDeAgenda } from '../v1/programar-caja'
import { OficioApp } from '../v1/OficioApp'
import { LienzoDeOficio } from '../v1/lienzo/LienzoDeOficio'
import { PLANTILLAS_CASA } from '../v1/plantillas-casa'
import { PLANTILLAS_APARCADAS } from '../v1/plantillas-aparcadas'
import { SIN_MOTOR_TALLER } from '../../main/donde-claves'
import { avisoDeRelevo, OPCION_RELEVO } from '../../main/taller/relevo-contexto'
import { avisoDeCambio, OPCION_PROVEEDOR } from '../../main/taller/relevo-ventana'
import { avisoDeInicio, avisoDeSubida, OPCION_ESCALERA } from '../../main/taller/escalera'

const AHORA = Date.now(), MIN = 60_000

// &choca: lo que choca en tu memoria, en la bandeja de Inicio (casa/decision-memoria.ts); &choca=falla, la mente no responde
const hechoLab = (n: number, texto: string, haceMin: number, x: Partial<Hecho> = {}): Hecho => ({ n, id: `h${n}`, texto, ambito: 'tú', donde: 'ti', tema: null, tema_dicho: null,
  desde: new Date(AHORA - haceMin * MIN).toISOString(), hasta: null, apuntado: new Date(AHORA - haceMin * MIN).toISOString(), caducado: null, sustituido_por: null,
  fuente: 'tú', tarea: null, motor: null, confianza: 1, veredicto: null, confirmaciones: 0, ultima: null, fijado: false, choca_con: null, vigente: true, ...x })
// lo que enseñaron las tareas parecidas (v1/ultima-vez.ts): escribe en la caja algo de «login» o de «sesión»
const PARECIDA_LAB: Episodio = { tarea: 'z', id: 'ep-z', ambito: 'proyecto:/home/ana/web-del-despacho', donde: 'web-del-despacho', titulo: 'El login no guarda la sesión',
  motor: 'claude', motor_nombre: 'Claude Code', modelo: 'Sonnet', veredicto: 'te-lo-quedaste', recibo: 'verificado', prueba: 'npm test', ficheros: 2, turnos: 2,
  correcciones: ['la cookie de sesión, con SameSite=Lax y sin tocar el login de Google'], fin: new Date(AHORA - 2 * MIN).toISOString(), apuntado: new Date(AHORA - 2 * MIN).toISOString(),
  desenlace: 'te la quedaste', enseña: true, parecido: 0.82, aqui: true }
// con cuántas aciertas con cada una (v1/aciertos-caja.ts): elige Gemini en el menú y escribe algo; &acierta=no, sin datos
const deLab = (proveedor: string, forma: DeUnProveedor['forma'], tareas: number, bien: number, coste: number | null = null): DeUnProveedor => ({ proveedor, forma, tareas, bien,
  corregidas: 0, coste, porBien: coste !== null && bien ? coste / bien : null, peso: tareas * 52_000, pesoPorBien: bien ? (tareas * 52_000) / bien : null, ultima: AHORA })
const ACIERTOS_LAB = [deLab('claude', 'suscripcion', 23, 20), deLab('gemini', 'cuenta', 10, 3), deLab('qwen', 'suscripcion', 3, 2), deLab('clave:openrouter', 'clave', 12, 10, 0.84)]
const parecidasLab = async (texto: string): Promise<Episodio[]> => { await new Promise((r) => setTimeout(r, 200)); return /login|sesi[oó]n|contrase/i.test(texto) ? [PARECIDA_LAB] : [] }
const WEB_LAB = { ambito: 'proyecto:/home/ana/web-del-despacho', donde: 'web-del-despacho' }
const HECHOS_LAB: Hecho[] = [
  hechoLab(1, 'pnpm en todos los proyectos.', 20 * 24 * 60, { tema: 'gestor-de-paquetes', tema_dicho: 'gestor de paquetes' }),
  hechoLab(2, 'npm: el proyecto ya trae package-lock.json.', 95, { ...WEB_LAB, tema: 'gestor-de-paquetes', tema_dicho: 'gestor de paquetes', fuente: 'taller:c3:claude-code', tarea: 'c3', motor: 'claude-code', confianza: 0.7, choca_con: 1 }),
  hechoLab(3, 'Las pruebas, con Vitest; nada de Jest.', 9 * 24 * 60, { tema: 'pruebas', tema_dicho: 'pruebas' }),
  hechoLab(4, 'Este repositorio usa Jest: lo pide el CI del despacho.', 40, { ...WEB_LAB, tema: 'pruebas', tema_dicho: 'pruebas', fuente: 'mcp:gemini', confianza: 0.6, choca_con: 3 }),
  // lo que aprendió el burofax (?pieza=oficio&abrir=b&choca) choca con lo que dijiste: se decide en su hoja
  hechoLab(5, 'Los burofax los firma el titular del despacho.', 30 * 24 * 60, { tema: 'firma-burofax', tema_dicho: 'quién firma los burofax' }),
  hechoLab(6, 'Los burofax del despacho van firmados por Laura Pérez, no por el titular.', 9, { tema: 'firma-burofax', tema_dicho: 'quién firma los burofax', fuente: 'taller:b:claude-code', tarea: 'b', motor: 'claude-code', confianza: 0.7, choca_con: 5 }),
]
// el pulso del último minuto de lo que trabaja (40 cubos de 1,5 s): ráfagas de herramientas y silencios mientras piensa
const PULSO = Array.from({ length: 40 }, (_, i) => [0, 1, 3, 2, 0, 0, 4, 6, 2, 1, 0, 0, 0, 2][i % 14])
const t = (x: Partial<TareaTaller> & { id: string; titulo: string }): TareaTaller => ({
  texto: x.titulo, motor: 'qwen-code', motorNombre: 'Qwen Code', carpeta: null, estado: 'lista', copia: null, inicio: AHORA - 20 * MIN, turnos: 1,
  herramientas: 3, cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null, actividad: [], opciones: [], modelo: null, actividadMs: 0, ...x,
}) as TareaTaller

// las dos que solo salen con &vuelta: acabó con su prueba fallando, y se cortó al apagarse el equipo
const DE_LA_VUELTA: TareaTaller[] = [
  t({ id: 'v1', titulo: 'Pasar las facturas de 2025 al formato nuevo', motor: 'claude', motorNombre: 'Claude Code', modelo: 'Sonnet', inicio: AHORA - 96 * MIN, fin: AHORA - 71 * MIN, turnos: 2,
    recibo: { estado: 'falla', frase: 'Su última comprobación falló: «npm test».', prueba: 'npm test' } as TareaTaller['recibo'] }),
  t({ id: 'v2', titulo: 'Índice de los expedientes de 2024', estado: 'parada', motor: 'gemini', motorNombre: 'Gemini CLI', inicio: AHORA - 80 * MIN, cortada: { cuando: AHORA - 50 * MIN, por: 'apagado', caidas: 1 } }),
]

const WEB = { carpeta: '/home/ana/estudio-web', copia: { id: 'cw', ruta: '/copias/cw', rama: null, base: 'x', repo: null, destino: '/home/ana/estudio-web' } } as const
const TAREAS: TareaTaller[] = [
  t({ id: 'a', titulo: 'Contestación al expediente 214/26', estado: 'esperando', motor: 'esme', motorNombre: 'Esme', modelo: 'Qwen3 Coder · OpenRouter', inicio: AHORA - 4 * MIN,
    etiquetas: ['escrito', 'expediente-214-26'], permiso: { titulo: 'Guardar el borrador en escritos/214-26-contestacion.docx', opciones: [{ id: 'si', nombre: 'Permitir', tipo: 'allow_once' }, { id: 'siempre', nombre: 'Siempre', tipo: 'allow_always' }, { id: 'no', nombre: 'No', tipo: 'reject_once' }] } }),
  t({ id: 'b', titulo: 'Burofax a la aseguradora de Martín', estado: 'lista', inicio: AHORA - 17 * MIN, fin: AHORA - 9 * MIN, carpeta: '/home/ana/despacho', copia: { id: 'cb', ruta: '/copias/cb', rama: null, base: 'x', repo: null, destino: '/home/ana/despacho' },
    cambios: { ficheros: 1, mas: 48, menos: 0, lista: [{ ruta: 'escritos/burofax-martin.docx', mas: 48, menos: 0, binario: false }] }, etiquetas: ['escrito', 'martin'] }),
  // sin carpeta: lo que escribió está en su carpeta nueva (?pieza=oficio&abrir=n)
  t({ id: 'n', titulo: 'Plan de la mudanza del despacho', estado: 'lista', inicio: AHORA - 44 * MIN, fin: AHORA - 30 * MIN, copia: { id: 'cn', ruta: '/copias/cn', rama: null, base: 'x', repo: null, destino: null },
    cambios: { ficheros: 2, mas: 64, menos: 0, lista: [{ ruta: 'plan-mudanza.md', mas: 52, menos: 0, binario: false }, { ruta: 'cajas.csv', mas: 12, menos: 0, binario: false }] } }),
  t({ id: 'c', titulo: 'Jurisprudencia sobre cláusulas suelo (2024–2026)', etiquetas: ['jurisprudencia'], estado: 'trabajando', motor: 'gemini', motorNombre: 'Gemini CLI', inicio: AHORA - 14 * MIN, actividad: PULSO,
    plan: { frase: 'Gemini con tu cuenta · 10–25 min · dentro de tu plan · lo compruebas tú' } as TareaTaller['plan'] }),
  t({ id: 'd', titulo: 'Recurso de Ortega: revisión final', estado: 'lista', inicio: AHORA - 3.4 * 60 * MIN, fin: AHORA - 3 * 60 * MIN, opciones: [{ ...OPCION_RELEVO, actual: 'auto' }], cambios: { ficheros: 2, mas: 214, menos: 30, lista: [] }, aplicada: { cuando: AHORA - 2 * 60 * MIN, modo: 'carpeta', ficheros: 2 } }),
  // a Claude no le quedaba ventana para el turno y lo hizo otro proveedor, en la misma conversación (?pieza=oficio&abrir=p)
  t({ id: 'p', titulo: 'Contrato de arrendamiento del local de Vidal', estado: 'lista', motor: 'codex', motorNombre: 'Codex', inicio: AHORA - 27 * MIN, fin: AHORA - 12 * MIN, opciones: [{ ...OPCION_PROVEEDOR, actual: 'auto' }],
    cambios: { ficheros: 1, mas: 96, menos: 4, lista: [{ ruta: 'contratos/vidal-arrendamiento.md', mas: 96, menos: 4, binario: false }] } }),
  // la escalera de modelos: empezó con Haiku, la comprobación falló y siguió Sonnet, que la dejó en verde (?pieza=oficio&abrir=z)
  t({ id: 'z', titulo: 'El login no guarda la sesión', estado: 'lista', motor: 'claude', motorNombre: 'Claude Code', modelo: 'Sonnet', inicio: AHORA - 8 * MIN, fin: AHORA - 2 * MIN, turnos: 2, subidas: 1,
    carpeta: '/home/ana/portal', copia: { id: 'cz', ruta: '/copias/cz', rama: null, base: 'x', repo: null, destino: '/home/ana/portal' },
    opciones: [{ id: 'model', nombre: 'Modelo', actual: 'sonnet', valores: [{ id: 'default', nombre: 'El de tu plan' }, { id: 'opus', nombre: 'Opus' }, { id: 'sonnet', nombre: 'Sonnet' }, { id: 'haiku', nombre: 'Haiku' }] },
      { ...OPCION_ESCALERA, actual: 'auto' }],
    recibo: { estado: 'verificado', frase: 'Su última comprobación pasó: «npm test».', prueba: 'npm test' },
    plan: { frase: 'Haiku con tu suscripción de Claude · 1–3 min · dentro de tu plan · se comprueba con npm test' } as TareaTaller['plan'],
    contraste: { frase: 'Tardó 1:39, más de lo calculado (1–3 min). Empezó con Haiku y subió a Sonnet porque falló la comprobación, y pasó npm test.', comprobacion: { cumplio: true } } as TareaTaller['contraste'],
    cambios: { ficheros: 2, mas: 18, menos: 5, lista: [{ ruta: 'src/sesion.ts', mas: 12, menos: 5, binario: false }, { ruta: 'src/sesion.test.ts', mas: 6, menos: 0, binario: false }] } }),
  t({ id: 'e', titulo: 'Escritos del expediente Ruiz', estado: 'parada', motor: 'opencode', motorNombre: 'OpenCode', inicio: AHORA - 26 * 60 * MIN, fin: AHORA - 25.5 * 60 * MIN }),
  // el relevo en la partitura: a Claude se le acabó la cuota a mitad y Qwen siguió con su parche, en el mismo carril
  t({ id: 'r0', titulo: 'Informe trimestral para la gestoría', estado: 'error', motor: 'claude', motorNombre: 'Claude Code', inicio: AHORA - 52 * MIN, fin: AHORA - 34 * MIN,
    error: 'Se acabó tu cuota de Claude hasta las 06:40.', relevoA: 'r' }),
  t({ id: 'r', titulo: 'Informe trimestral para la gestoría', estado: 'trabajando', motor: 'qwen-code', motorNombre: 'Qwen Code', inicio: AHORA - 34 * MIN, relevoDe: 'r0', actividad: PULSO.map((x, i) => (i % 3 ? x : 0)) }),
  // «Máximo»: tres IAs con el mismo encargo; Claude pasó su comprobación y Esme apartó a las otras dos
  // (al pulsar uno de sus carriles se abre la comparación lado a lado, con «Quedarme con esta»)
  t({ id: 'f1', titulo: 'Página de precios con el plan anual', estado: 'lista', motor: 'claude', motorNombre: 'Claude Code', modelo: 'Sonnet', arena: 'precios', inicio: AHORA - 11 * MIN, fin: AHORA - 4 * MIN, ...WEB,
    recibo: { estado: 'verificado', frase: 'Su última comprobación pasó: «npm test».', prueba: 'npm test' },
    respuesta: 'Añadí el plan anual con un 20 % de descuento y el conmutador mensual/anual. La prueba nueva cubre el cálculo del precio y el redondeo.',
    cambios: { ficheros: 3, mas: 120, menos: 14, lista: [{ ruta: 'src/precios.tsx', mas: 64, menos: 10, binario: false }, { ruta: 'src/plan-anual.ts', mas: 38, menos: 0, binario: false }, { ruta: 'src/precios.test.ts', mas: 18, menos: 4, binario: false }] } }),
  t({ id: 'f2', titulo: 'Página de precios con el plan anual', estado: 'parada', motor: 'gemini', motorNombre: 'Gemini CLI', arena: 'precios', apartada: true, inicio: AHORA - 11 * MIN, fin: AHORA - 4 * MIN, ...WEB,
    respuesta: 'Iba por el conmutador y los estilos; me paré antes de escribir las pruebas.',
    cambios: { ficheros: 2, mas: 62, menos: 11, lista: [{ ruta: 'src/precios.tsx', mas: 40, menos: 8, binario: false }, { ruta: 'src/estilos/precios.css', mas: 22, menos: 3, binario: false }] } }),
  t({ id: 'f3', titulo: 'Página de precios con el plan anual', estado: 'parada', motor: 'esme', motorNombre: 'Esme', modelo: 'Qwen3 Coder · OpenRouter', arena: 'precios', apartada: true, inicio: AHORA - 11 * MIN, fin: AHORA - 4 * MIN, ...WEB,
    cambios: { ficheros: 1, mas: 12, menos: 2, lista: [{ ruta: 'src/precios.tsx', mas: 12, menos: 2, binario: false }] } }),
  // la bandeja de «te necesita»: un permiso peligroso (se permite con ⇧↵) y una IA sin cuota que otra puede seguir
  t({ id: 'k', titulo: 'Publicar la web del despacho', estado: 'esperando', motor: 'claude', motorNombre: 'Claude Code', modelo: 'Sonnet', inicio: AHORA - 9 * MIN, actividadMs: AHORA - 2 * MIN, ...WEB,
    permiso: { titulo: '`git push --force origin main`', clase: 'execute', opciones: [{ id: 'si', nombre: 'Yes', tipo: 'allow_once' }, { id: 'siempre', nombre: 'Yes, and don\'t ask again', tipo: 'allow_always' }, { id: 'no', nombre: 'No', tipo: 'reject_once' }] } }),
  t({ id: 'x', titulo: 'Resumen de la reunión con Vidal', estado: 'error', motor: 'codex', motorNombre: 'Codex', inicio: AHORA - 15 * MIN, fin: AHORA - 6 * MIN,
    error: 'You\'ve hit your usage limit. Upgrade to Pro or try again at 6:40 AM.', cambios: { ficheros: 1, mas: 31, menos: 0, lista: [{ ruta: 'reuniones/vidal-13-nov.md', mas: 31, menos: 0, binario: false }] } }),
]
// tus IAs con sus anillos (en el navegador no hay panel de conexiones): Claude holgada, Gemini justa, ChatGPT agotada y
// la clave de OpenRouter, que se paga por uso (?pieza=oficio&sin-conexiones para ver la caída a los proveedores elegibles)
const ventana = (usado: number, agotada = false) => ({ ventanas: [{ clase: '5h' as const, usado, renueva: AHORA + 96 * MIN, agotada }], leido: AHORA, fuente: 'lab' })
const TARJETAS: Tarjeta[] = [
  { id: 'claude', nombre: 'Claude', conectada: true, puertas: [], conexiones: [{ via: 'programa', forma: 'suscripcion', estado: 'lista', con: 'claude', lectura: ventana(38) }] },
  { id: 'chatgpt', nombre: 'ChatGPT', conectada: true, puertas: [], conexiones: [{ via: 'programa', forma: 'suscripcion', estado: 'sin-cuota', con: 'codex', hasta: AHORA + 96 * MIN, lectura: ventana(100, true) }] },
  { id: 'gemini', nombre: 'Gemini', conectada: true, puertas: [], conexiones: [{ via: 'programa', forma: 'cuenta', estado: 'lista', con: 'gemini', lectura: ventana(81) }] },
  { id: 'clave:openrouter', nombre: 'OpenRouter', conectada: true, puertas: [], conexiones: [{ via: 'clave', forma: 'clave', estado: 'lista', con: 'openrouter' }] },
]
const MOTORES = [{ id: 'esme', nombre: 'Esme', instalado: true }, { id: 'qwen-code', nombre: 'Qwen Code', instalado: true }, { id: 'gemini', nombre: 'Gemini CLI', instalado: true },
  { id: 'opencode', nombre: 'OpenCode', instalado: true }, { id: 'claude', nombre: 'Claude Code', instalado: true }] as MotorTaller[]

// la línea de la contestación, para ver el documento (?pieza=oficio&abrir=a)
const LINEAS: Record<string, ItemLinea[]> = { a: [
  { tipo: 'usuario', clave: 'u', texto: 'Prepara la contestación a la demanda del expediente 214/26 con nuestra plantilla de 2025.' },
  { tipo: 'herencia', clave: 'm', tokens: 420, recuerdos: 3, primero: { texto: 'Las contestaciones van con la plantilla de 2025 (plantillas/contestacion-2025.docx) y niegan hecho por hecho, con la prueba al lado.', cuando: new Date(AHORA - 6 * 24 * 60 * MIN).toISOString(), fuente: 'mcp' } },
  { tipo: 'texto', clave: 't1', texto: 'He leído la demanda y el expediente. La contraparte reclama **12.400 €** por daños; los hechos tercero y quinto no cuadran con las facturas que tenemos.' },
  { tipo: 'herramienta', clave: 'h1', id: 'h1', titulo: 'Leer expedientes/214-26/demanda.pdf', estado: 'completed' },
  { tipo: 'herramienta', clave: 'h2', id: 'h2', titulo: 'Leer plantillas/contestacion-2025.docx', estado: 'completed' },
  { tipo: 'herramienta', clave: 'h3', id: 'h3', titulo: 'Buscar jurisprudencia sobre lucro cesante', estado: 'completed' },
  { tipo: 'texto', clave: 't2', texto: 'El borrador está listo: niega los hechos tercero y quinto con las facturas como prueba, y cita dos sentencias de la Audiencia de Valencia. Antes de guardarlo en la carpeta de escritos, necesito tu permiso.' },
], b: [   // lista, con lo que aprendió (?pieza=oficio&abrir=b)
  { tipo: 'usuario', clave: 'u', texto: 'Redacta el burofax a la aseguradora de Martín reclamando los 3.200 € del siniestro.' },
  { tipo: 'herencia', clave: 'm', tokens: 160, recuerdos: 2, primero: { texto: 'El siniestro de Martín fue el 2 de octubre; la póliza de hogar cubre daños por agua hasta 6.000 €.', cuando: new Date(AHORA - 24 * 60 * MIN).toISOString(), fuente: 'taller:k3j9x2ab:claude-code' } ,
    // las tareas parecidas que recibió la IA: la que corregiste se abre (sigue en tu lista)
    parecidas: [{ tarea: 'a', titulo: 'Contestación al expediente 214/26', desenlace: 'la corregiste', quien: 'OpenRouter', correcciones: ['las contestaciones van con la plantilla de 2025'] },
      { tarea: 'viejo-1', titulo: 'Burofax a Mapfre por la inundación de Vidal', desenlace: 'te la quedaste', quien: 'Claude' },
      { tarea: 'viejo-2', titulo: 'Reclamación a Allianz del siniestro de Ortega', desenlace: 'la descartaste', quien: 'Gemini', donde: 'despacho-2025' }] },
  { tipo: 'texto', clave: 't1', texto: 'Listo: el burofax está en escritos/burofax-martin.docx, con la póliza, la fecha del siniestro y el plazo de 40 días para contestar.' },
  { tipo: 'fin', clave: 'f', motivo: 'end_turn', ms: 52_000 },
  { tipo: 'aprendido', clave: 'ap', id: 'a1b2c3d4e5f60718', texto: 'los burofax del despacho van firmados por Laura Pérez, no por el titular.', nuevo: true, deshecho: false,
    hecho: 6, choca: { hecho: 5, texto: 'Los burofax los firma el titular del despacho.' } },
], n: [   // sin carpeta: lo escrito queda en su carpeta nueva (?pieza=oficio&abrir=n)
  { tipo: 'usuario', clave: 'u', texto: 'Haz un plan para mudar el despacho en dos semanas, con una lista de cajas por sala.' },
  { tipo: 'texto', clave: 't1', texto: 'Hecho: el plan va en **plan-mudanza.md**, por días, y la lista de cajas por sala en **cajas.csv**. La semana 1 es archivo y biblioteca; la 2, despachos y servidores.' },
  { tipo: 'fin', clave: 'f', motivo: 'end_turn', ms: 41_000 },
], d: [   // retomada tres horas después: siguió en una conversación nueva, con una nota (?pieza=oficio&abrir=d)
  { tipo: 'usuario', clave: 'u', texto: 'Revisa el recurso de Ortega antes de presentarlo.' },
  { tipo: 'texto', clave: 't1', texto: 'Revisado: corregí las dos citas del fundamento tercero y unifiqué las fechas.' },
  { tipo: 'fin', clave: 'f', motivo: 'end_turn', ms: 318_000 },
  { tipo: 'usuario', clave: 'u2', texto: 'Añade al final la petición de costas.' },
  { tipo: 'relevo-contexto', clave: 'r', texto: avisoDeRelevo('fria', 182_340, 185) },
  { tipo: 'texto', clave: 't2', texto: 'Añadida: la petición de costas va como otrosí, con el artículo 394 de la LEC.' },
  { tipo: 'fin', clave: 'f2', motivo: 'end_turn', ms: 46_000 },
], p: [   // el turno lo hizo otro proveedor antes del corte, con una nota (?pieza=oficio&abrir=p)
  { tipo: 'usuario', clave: 'u', texto: 'Redacta el contrato de arrendamiento del local de Vidal con la plantilla del despacho.' },
  { tipo: 'texto', clave: 't1', texto: 'Redactado: cinco años con prórroga anual, fianza de dos mensualidades y las obras a cargo del arrendatario.' },
  { tipo: 'fin', clave: 'f', motivo: 'end_turn', ms: 264_000 },
  { tipo: 'usuario', clave: 'u2', texto: 'Añade la cláusula de actualización de la renta con el IPC.' },
  { tipo: 'relevo-proveedor', clave: 'r', texto: avisoDeCambio({ de: 'Claude · tu suscripción', a: 'ChatGPT · tu suscripción', ahora: AHORA - 14 * MIN,
    por: { clase: '5h', queda: 2.4, turno: 6, renueva: AHORA + 96 * MIN, agotada: false } }) },
  { tipo: 'texto', clave: 't2', texto: 'Añadida como cláusula cuarta: la renta se actualiza cada año con el IPC general, con un tope del 3 %.' },
  { tipo: 'fin', clave: 'f2', motivo: 'end_turn', ms: 52_000 },
], z: [   // ?pieza=oficio&abrir=z
  { tipo: 'usuario', clave: 'u', texto: 'El login no guarda la sesión: al recargar te vuelve a pedir la contraseña. Arréglalo.' },
  { tipo: 'escalera', clave: 'e1', accion: 'empezar', texto: avisoDeInicio({ peldano: { id: 'haiku', nombre: 'Haiku', nivel: 'bajo' }, siguiente: { id: 'sonnet', nombre: 'Sonnet', nivel: 'medio' }, saltados: [], reprueba: false }, {}, 'claude') },
  { tipo: 'herramienta', clave: 'h1', id: 'h1', titulo: 'Leer src/sesion.ts', estado: 'completed' },
  { tipo: 'herramienta', clave: 'h2', id: 'h2', titulo: 'Editar src/sesion.ts', estado: 'completed' },
  { tipo: 'herramienta', clave: 'h3', id: 'h3', titulo: 'npm test', estado: 'failed' },
  { tipo: 'texto', clave: 't1', texto: 'Guardo el token en la cookie al entrar. Una prueba sigue fallando: la sesión caduca al recargar.' },
  { tipo: 'fin', clave: 'f1', motivo: 'end_turn', ms: 38_000 },
  { tipo: 'recibo', clave: 'r1', estado: 'falla', texto: 'Su última comprobación falló: «npm test».' },
  { tipo: 'escalera', clave: 'e2', accion: 'subir', texto: avisoDeSubida({ accion: 'subir', de: { id: 'haiku', nombre: 'Haiku', nivel: 'bajo' }, a: { id: 'sonnet', nombre: 'Sonnet', nivel: 'medio' } }, 'npm test') },
  { tipo: 'herramienta', clave: 'h4', id: 'h4', titulo: 'Editar src/sesion.ts', estado: 'completed' },
  { tipo: 'herramienta', clave: 'h5', id: 'h5', titulo: 'npm test', estado: 'completed' },
  { tipo: 'texto', clave: 't2', texto: 'La cookie se escribía sin `Max-Age`, así que el navegador la tiraba al cerrar la pestaña. Ahora dura 30 días y la prueba nueva lo comprueba.' },
  { tipo: 'fin', clave: 'f2', motivo: 'end_turn', ms: 61_000 },
  { tipo: 'recibo', clave: 'r2', estado: 'verificado', texto: 'Su última comprobación pasó: «npm test».' },
] }

const PROPUESTA_SIMULADA = JSON.stringify({
  name: 'Estudio de arquitectura', description: 'Para arquitectas que llevan obras, planos y licencias con sus plazos.',
  caracter: { letra: 'editorial', densidad: 'comoda', vocabulario: { hoy: 'En la obra', tarea: 'obra', tareas: 'obras' },
    equipo: [{ id: 'delineante', nombre: 'Delineante', rol: 'prepara los planos', caracter: 'preciso, cota cada medida' }] },
  oficio: { secciones: [{ id: 'hoy', nombre: 'En la obra' }, { id: 'obras', nombre: 'Obras', vista: 'esme.tareas', filtro: 'etiqueta:obra' }], ordenes: ['memoria-obra'] },
  tareas: [{ id: 'memoria-obra', title: 'Memoria de una obra', prompt: 'Redacta la memoria descriptiva de la obra {{obra}}.', inputs: [{ key: 'obra', description: 'qué obra', type: 'text' }] }],
  comandos: [{ id: 'memoria-obra', title: 'Memoria de una obra', task: 'memoria-obra' }],
  etiquetas: { 'memoria-obra': ['obra'] },
  success: { task: 'Prepara una tabla con las fases habituales de una obra (proyecto, licencia, ejecución, fin de obra) y la documentación que pide cada una.' },
})

// el plan que se dibuja bajo la caja (en el navegador no hay Taller): planes con la forma real, pintados con las mismas
// cuentas de la app (plan-en-vivo.ts). Cada esfuerzo cambia a quién, cuánto tarda, cuánto cuesta y cómo se comprueba.
const est = (lo: number, p50: number, hi: number) => ({ lo, p50, hi })
// quien trabaja sale como en la app: el motor y el modelo que anuncia, dichos por quienDicho («Claude · Opus»)
const planLab = (motor: string, modelo: string | null, q: Partial<PlanVuelo['quien']>, min: [number, number], usd: [number, number], dentro = true): PlanVuelo => {
  const d = quienDicho(motor, modelo, motor)
  return {
  id: `lab-${motor}-${modelo}`, creado: AHORA, tipo: 'construir', tipoNombre: 'Construir',
  quien: { motor, motorNombre: motor, proveedor: d.proveedor.id, forma: d.proveedor.forma, etiqueta: etiqueta(d.proveedor), nombre: d.nombre, modelo, modeloId: null,
    escalera: null, porque: 'la que mejor te ha ido en tareas así', ...q },
  tiempo: { ...est(min[0] * MIN, (min[0] + min[1]) * MIN / 2, min[1] * MIN), confianza: 'parecida', base: '' },
  coste: { ...est(usd[0], (usd[0] + usd[1]) / 2, usd[1]), confianza: 'parecida', base: '', dentroDelPlan: dentro },
  peso: null, comprobacion: { como: 'pruebas', orden: 'npm test', carpeta: null, frase: '' }, precision: null, frase: '',
} as PlanVuelo }
// con cuántas de tus tareas acierta tu suscripción de Claude (las mismas cuentas que el menú del proveedor)
const ACIERTOS_PLAN_LAB = { tareas: 23, bien: 20 }
const PLANES_LAB: Record<Exclude<Esfuerzo, 'maximo'>, PlanVuelo> = {
  rapido: planLab('claude-code', 'Haiku', { porque: 'el modelo más ligero, sin subir', aciertos: ACIERTOS_PLAN_LAB }, [1, 3], [0.01, 0.03]),
  normal: planLab('claude-code', 'Haiku', { escalera: { siguiente: 'Sonnet', pSubir: 0.2 }, aciertos: ACIERTOS_PLAN_LAB }, [2, 5], [0.02, 0.08]),
  // a fondo, como lo anuncia el programa: un id crudo que la casilla dice «Claude · Opus 4.1»
  'a-fondo': planLab('claude-code', 'claude-opus-4-1-20250805', { porque: 'el más fuerte de tu IA desde el principio', aciertos: ACIERTOS_PLAN_LAB }, [4, 9], [0.4, 1.1]),
}
// con tu clave (escribe «openrouter» en la caja): el proveedor sale del modelo, «OpenRouter · DeepSeek V3»
const PLAN_CLAVE_LAB = planLab('esme', 'DeepSeek V3 · OpenRouter', { porque: 'Lo elegiste tú.' }, [2, 5], [0.01, 0.04], false)
const FUTUROS_LAB = [PLANES_LAB.normal, planLab('gemini', null, {}, [3, 6], [0.03, 0.09]), PLAN_CLAVE_LAB]
// lo que costaría cada esfuerzo (bridge.esfuerzo.planes): Auto elige A fondo para lo que parece código y Normal para lo demás
const PRECIOS_LAB = (codigo: boolean): PreciosDeNiveles => ({
  auto: codigo ? 'a-fondo' : 'normal', porque: codigo ? 'Tus tareas de código pasan su prueba a la primera más a menudo a fondo.' : 'Para esto, Normal te ha salido bien en tus recibos.',
  niveles: [
    { nivel: 'rapido', nombre: 'Rápido', precio: 'en tu plan', tiempo: '2 min', futuros: 1 }, { nivel: 'normal', nombre: 'Normal', precio: 'en tu plan', tiempo: '4 min', futuros: 1 },
    { nivel: 'a-fondo', nombre: 'A fondo', precio: 'en tu plan', tiempo: '7 min', futuros: 1 }, { nivel: 'maximo', nombre: 'Máximo', precio: '0,17 $', tiempo: '5 min', futuros: 3 },
  ],
})
// con Gemini elegido en el menú, el plan es suyo (y con cuántas de tus tareas acierta: pocas, en ámbar)
const PLAN_GEMINI_LAB = planLab('gemini', null, { porque: 'Lo elegiste tú.', aciertos: { tareas: 10, bien: 3 } }, [3, 6], [0.03, 0.09])
async function planearLab({ texto, motor, esfuerzo }: { texto: string; motor?: string; esfuerzo: EleccionEsfuerzo }): Promise<PlanDeCaja | null> {
  await new Promise((r) => setTimeout(r, 260))
  if (/^falla/i.test(texto)) return null
  const precios = PRECIOS_LAB(/c[oó]digo|test|bug|login|p[aá]gina|web|app/i.test(texto))
  const nivel = esfuerzo === 'auto' ? precios.auto : esfuerzo
  if (nivel === 'maximo') return { nivel, precios, mostrado: celdasDeFuturos({ tiempo: est(3 * MIN, 4.5 * MIN, 6 * MIN), coste: est(0.09, 0.17, 0.29), dentroDelPlan: false, alMenosUna: 0.94, confianza: 'medida', frase: '' }, FUTUROS_LAB) }
  const plan = /openrouter/i.test(texto) ? PLAN_CLAVE_LAB : motor === 'gemini' ? PLAN_GEMINI_LAB : PLANES_LAB[nivel]
  return { nivel, precios, mostrado: celdasDePlan(plan), plan: plan.id, aviso: null }
}

export function PiezaOficio({ tema }: { tema: 'noche' | 'dia' }) {
  const q = new URLSearchParams(location.search)
  const abierta = q.get('abrir') ? { id: q.get('abrir')!, n: 1 } : null
  const [plId, setPlId] = useState(q.get('plantilla') ?? 'esme.casa.esme')
  useEffect(() => { const f = () => setPlId(leerPlantilla()); addEventListener(EVENTO_INTERFAZ, f); return () => removeEventListener(EVENTO_INTERFAZ, f) }, [])
  // las aparcadas (9-nov) siguen aquí para mirarlas con ?plantilla=…; la app solo trae la base
  const plantilla = [...PLANTILLAS_CASA, ...PLANTILLAS_APARCADAS].find((p) => p.id === plId) ?? PLANTILLAS_CASA[0]
  // &capa: una capa de usuario de ejemplo (más compacta, otra palabra, un miembro menos) para ver que las capas funcionan
  const [capa, setCapa] = useState<CapaPlantilla>(q.get('capa') !== null ? { caracter: { densidad: 'compacta', vocabulario: { hoy: 'Mi día' }, equipo: { agenda: null } } } : {})
  const car = componer(plantilla, capa).caracter
  useEffect(() => { vestirApp(pielDelOficio(PIEL_BASE, car), tema) }, [tema, car])
  // la Tienda real dentro de Oficio (deja de ser un marcador): un `pieles` simulado que re-viste al probar un diseño
  // la carpeta de trabajo (&carpeta=/ruta, o vacía) y un encargo que acepta el Taller (o falla con &encargo=falla)
  const [carpeta, setCarpeta] = useState<string | null>(q.get('carpeta') || null)
  const carpetaLab = { ruta: carpeta, elegir: () => setCarpeta('/home/ana/proyectos/estudio-web'), nueva: () => setCarpeta(null) }
  const encargarLab = async (texto: string): Promise<ResultadoEncargo> => {
    await new Promise((r) => setTimeout(r, 400))
    return q.get('encargo') === 'falla' ? { ok: false, error: SIN_MOTOR_TALLER } : { ok: true, id: 'lab', titulo: texto.slice(0, 60), agente: 'Qwen Code' }
  }
  // aplicar y deshacer de mentira, para ver el final de la conversación cambiar (?pieza=oficio&abrir=b);
  // &quieto: nada trabaja, para medir el reposo (0 animaciones)
  const [tareas, setTareas] = useState(TAREAS)
  // lo que contaría el fondo en la app de escritorio (en el navegador no hay): dos programadas, la próxima mañana a las
  // 9:00. Con &fondo=nunca, lo que trabaja se para al cerrar; con &fondo=web, la cuenta de la ventana, como en la web.
  const vistas: TareaTaller[] = q.get('vacio') !== null ? [] : q.get('quieto') !== null ? tareas.map((x) => (x.estado === 'trabajando' ? { ...x, estado: 'lista', fin: AHORA - MIN } : x)) : tareas
  const manana = new Date(AHORA + 24 * 60 * MIN); manana.setHours(9, 0, 0, 0)
  const fondoLab: FondoMuesca | undefined = q.get('fondo') === 'web' ? undefined : {
    teNecesitan: vistas.filter((x) => !x.relevoA && (x.estado === 'esperando' || x.estado === 'error')).length + (q.get('corte') !== null || q.get('vuelta') !== null ? 1 : 0), trabajando: vistas.filter((x) => x.estado === 'trabajando' || x.estado === 'preparando').length,
    programados: 2, proxima: manana.getTime(), sigueSinVentana: q.get('fondo') !== 'nunca' }
  // &vuelta: vuelves tras dos horas largas. Lo que acabó, lo que se cortó y lo que el fondo retomó solo, contado con las
  // reglas de verdad (casa/mientras.ts) sobre estas tareas y dos más: una con su prueba fallando y una cortada a medias.
  const conVuelta = q.get('vuelta') !== null
  // &corte: una tarea que se cortó a medias y te espera (&corte=2: tras dos caídas seguidas, primero se mira). Retomarla o
  // dejarla parada, de mentira, para ver la bandeja y la hoja cambiar.
  const [cortes, setCortes] = useState<Record<string, 'retomada' | 'dejada'>>({})
  // &bienvenida=buscando: Esme mira qué IAs hay y no acaba; &bienvenida=llegan: las encuentra a los 1,8 s
  const [buscando, setBuscando] = useState(q.get('bienvenida') === 'buscando' || q.get('bienvenida') === 'llegan')
  useEffect(() => { if (q.get('bienvenida') !== 'llegan') return; const k = setTimeout(() => setBuscando(false), 1800); return () => clearTimeout(k) }, [])
  const conCorte = q.get('corte')
  const deMas = (conVuelta ? DE_LA_VUELTA : conCorte !== null ? DE_LA_VUELTA.filter((x) => x.cortada) : [])
    .map((x): TareaTaller => !x.cortada ? x : cortes[x.id] === 'retomada' ? { ...x, estado: 'trabajando', inicio: Date.now(), cortada: undefined, actividad: PULSO }
      : cortes[x.id] === 'dejada' ? { ...x, cortada: undefined, fin: AHORA - 50 * MIN }
      : conCorte === '2' ? { ...x, cortada: { cuando: AHORA - 50 * MIN, por: 'caida', caidas: 2 } } : x)
  const todas: TareaTaller[] = [...vistas, ...deMas]
  const vueltaLab = conVuelta ? vueltaDe(todas, [{ desde: AHORA - 130 * MIN, hasta: AHORA - MIN }], { cuando: AHORA - 45 * MIN, retomadas: [{ id: 'c' }] }) : undefined
  const marcar = (id: string, aplicada: TareaTaller['aplicada']) => setTareas((v) => v.map((x) => x.id === id ? { ...x, aplicada } : x))
  const espera = () => new Promise((r) => setTimeout(r, 350))
  const [pares, setPares] = useState<[number, number][]>(() => (q.get('choca') !== null ? [[2, 1], [4, 3], [6, 5]] : []))
  const [hechosLab, setHechosLab] = useState(HECHOS_LAB)
  const memoriaLab: Hechos | undefined = q.get('choca') !== null ? { hechos: hechosLab, por_aclarar: pares, nucleo: { texto: '', ids: [], tokens: 0, hechos: 0 } } : undefined
  const moverHechoLab = async (n: number, accion: 'elegir' | 'ambos') => {
    await espera()
    if (q.get('choca') === 'falla') return 'La memoria no responde: vuelve a intentarlo en un momento.'
    // quedarte con uno deja el otro en su historia; «valen los dos», los dos siguen
    const par = pares.find((x) => x.includes(n))
    if (par && accion === 'elegir') { const otro = par[0] === n ? par[1] : par[0]; setHechosLab((hs) => hs.map((h) => (h.n === otro ? { ...h, vigente: false } : h))) }
    setPares((ps) => ps.filter((x) => !x.includes(n)))
    return null
  }
  const accionesLab = {
    aplicar: async (id: string) => { await espera(); marcar(id, { cuando: Date.now(), modo: 'carpeta', ficheros: tareas.find((x) => x.id === id)?.cambios?.ficheros ?? 0 }); return true },
    deshacer: async (id: string) => { await espera(); marcar(id, undefined); return true },
    exportar: async (id: string) => { await espera(); marcar(id, { cuando: Date.now(), modo: 'exportada', ficheros: 2, destino: '/home/ana/Documentos/plan-de-la-mudanza' }); return true },
    abrir: () => {},
  }
  const pielesLab = { actual: PIEL_BASE, puedeDeshacer: false, puedeRehacer: false, ensayar: (p: typeof PIEL_BASE) => vestirApp(p, tema), vestir: (p: typeof PIEL_BASE) => vestirApp(p, tema), deshacer: () => {}, rehacer: () => {} }
  return (
    <div className="absolute inset-0">
      <OficioApp {...(q.get('sin-conexiones') !== null ? {} : { conexiones: TARJETAS })} {...(fondoLab ? { fondo: fondoLab } : {})} {...(vueltaLab !== undefined ? { vuelta: vueltaLab } : {})} pelicula={peliculaDeMuestra} plantilla={plantilla} plantillas={PLANTILLAS_CASA} caracter={car} tareas={todas} acciones={accionesLab} motores={q.get('vacio') === 'sin-motores' ? [] : MOTORES} motoresCargados={!buscando} vivo
        onProgramar={async (pedido) => { const o = ordenDeAgenda({ ...pedido, carpeta: null }, Date.now()); console.log('programar', o); await new Promise((r) => setTimeout(r, 350)); return o.ok ? { ok: true, cuando: o.cuando } : { ok: false, error: o.motivo } }}
        onEncargar={encargarLab} planear={planearLab} onEmpezar={async (texto, _motor, o) => { const r = await encargarLab(texto); console.log('empezar', o); return r.ok && o?.esfuerzo === 'maximo' ? { ...r, agente: '3 IAs' } : r }} carpeta={carpetaLab} onResponder={(id) => void espera().then(() => setTareas((v) => v.map((x) => x.id === id ? { ...x, estado: 'trabajando', permiso: null, actividad: PULSO } : x)))}
        onRetomar={async (id) => { await espera(); if (q.get('corte') === 'falla') return { ok: false, error: 'La IA «Gemini» ya no está en este ordenador: sigue con otra.' }; setCortes((c) => ({ ...c, [id]: 'retomada' })); return { ok: true } }}
        onDejarCorte={async (id) => { await espera(); setCortes((c) => ({ ...c, [id]: 'dejada' })); return { ok: true } }}
        {...(memoriaLab ? { memoria: memoriaLab, onMoverHecho: moverHechoLab } : {})} parecidas={parecidasLab} aciertos={async () => (q.get('acierta') === 'no' ? [] : ACIERTOS_LAB)}
        onSeguirCon={async (id, motor) => {
          await espera()
          const de = tareas.find((x) => x.id === id)!, nueva = `${id}-${motor}`, nombre = motor === 'gemini' ? 'Gemini CLI' : motor === 'claude' ? 'Claude Code' : motor
          setTareas((v) => [...v.map((x) => x.id === id ? { ...x, relevoA: nueva } : x), t({ ...de, id: nueva, motor, motorNombre: nombre, modelo: null, estado: 'trabajando', inicio: Date.now(), fin: undefined, relevoDe: id, error: undefined, actividad: PULSO, titulo: `${de.titulo} · sigue ${nombre}` })])
          return { ok: true, id: nueva }
        }}
        onQuedarseCon={async (arena, id) => { await espera(); setTareas((v) => v.filter((x) => x.arena !== arena || x.id === id).map((x) => x.id === id ? { ...x, aplicada: { cuando: Date.now(), modo: 'carpeta', ficheros: x.cambios?.ficheros ?? 0 } } : x)); return { ok: true } }} onAbrir={() => {}} abierta={abierta} lineas={LINEAS} cargar={() => {}}
        onSeguir={() => {}} onCorregir={() => {}} onTaller={() => {}} onEtiquetar={() => {}} onOlvidarAprendido={async () => {}}
        onConfigurar={async (id, opcion, valor) => { await espera(); setTareas((v) => v.map((x) => x.id === id ? { ...x, opciones: x.opciones.map((o) => o.id === opcion ? { ...o, actual: valor }
          // como el Taller: elegir un modelo a mano fija la conversación en él
          : opcion === 'model' && o.id === 'escalera' ? { ...o, actual: 'fija' } : o) } : x)) }}
        capaPlantilla={capa} onCapaPlantilla={setCapa} yo="ana"
        onProponer={async () => { await new Promise((r) => setTimeout(r, 300)); return '```json\n' + PROPUESTA_SIMULADA + '\n```' }}
        onPlantillaLocal={(l) => console.log('plantilla local', l.id)}
        {...(q.get('consejo') !== null ? { consejoInicial: q.get('consejo') || '¿Qué base de datos uso para una app de escritorio con sincronización?' } : {})}
        onConsejo={async () => { await new Promise((r) => setTimeout(r, 300)); return { ok: true, posturas: [
          { motor: 'claude', motorNombre: 'Claude Code', estado: 'respondio', texto: 'SQLite local con una capa de sincronización por CRDT: cero fricción en escritorio y funciona sin red.' },
          { motor: 'gemini', motorNombre: 'Gemini CLI', estado: 'respondio', texto: 'SQLite + Litestream para el respaldo continuo, y Turso si quieres la sync gestionada.' },
          { motor: 'qwen', motorNombre: 'Qwen Code', estado: 'respondio', texto: 'SQLite. Para la sincronización, un log de operaciones propio antes que atarte a un servicio.' },
        ] } }}
        onSintesis={async () => { await new Promise((r) => setTimeout(r, 400)); return 'COINCIDEN: las tres eligen SQLite como base local\nDISCREPAN: en la sincronización (CRDT · Litestream/Turso · log propio)\nSÍNTESIS: Usa SQLite, es la apuesta común. Para la sync, empieza por un log de operaciones propio y deja Turso/Litestream como el atajo gestionado si se queda corto.' }}
        onConsejoLienzo={async (ints) => console.log('consejo al lienzo:', ints.length, 'intenciones')}
        {...(q.get('bienvenida') !== null ? { bienvenida: Number(q.get('bienvenida')) } : {})}
        vista={({ vista }) => vista === 'esme.lienzo'
          ? <LienzoDeOficio plantilla={plantilla.id} tareas={TAREAS} onLanzar={async () => 'c'} onAbrirTarea={() => {}} />
          : vista === 'esme.tienda'
          ? <Tienda tema={tema} pieles={pielesLab} />
          : vista === 'esme.memoria'
          ? <PiezaMemoria />
          : <p className="p-8 text-texto-2">Aquí va la vista «{vista}» de la app.</p>} />
    </div>
  )
}
