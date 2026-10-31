// Descargas: la última versión de cada canal que ves, con un botón por sistema (el tuyo, primero) y su huella para
// quien quiera comprobarla a mano. Esme comprueba la firma sola cuando se actualiza.
import type { Usuario } from '../../cuentas/usuarios.ts'
import type { Manifiesto } from '../../nucleo/manifiesto.ts'
import type { Fichero, Version } from '../../versiones/versiones.ts'
import { cabecera, fecha, html, NOMBRE_CANAL, NOMBRE_PRODUCTO, NOMBRE_SISTEMA, pagina, tamano, type H } from './plantilla.ts'

export type Canal = { producto: string; canal: string; version: Version | null; ficheros: Fichero[]; manifiesto: Manifiesto | null }

const ORDEN = ['linux-x64', 'win-x64', 'mac-arm64', 'mac-x64', 'linux-arm64']
const QUE_ES = (nombre: string) => /\.AppImage$/i.test(nombre) ? 'AppImage' : /\.deb$/i.test(nombre) ? 'Paquete .deb' : /\.rpm$/i.test(nombre) ? 'Paquete .rpm'
  : /\.exe$/i.test(nombre) ? 'Instalador' : /\.dmg$/i.test(nombre) ? 'Imagen .dmg' : /\.zip$/i.test(nombre) ? 'Archivo .zip' : 'Fichero'

export function descargas(d: { usuario: Usuario | null; canales: Canal[] }): H {
  return pagina({
    titulo: 'Descargas', forma: 'ancha', usuario: d.usuario, aqui: 'descargas',
    cuerpo: html`
${cabecera('', 'Instala Esme', 'Cada versión va firmada por el creador: Esme comprueba la firma antes de instalar una actualización, y si no cuadra, no la instala.')}
${d.canales.some((k) => k.version && k.manifiesto)
  ? html`<div class="secciones">${d.canales.map(canal)}</div>`
  : html`<section class="tarjeta"><p class="vacio">Todavía no hay ninguna versión publicada. Cuando salga una, aparece aquí con su instalador para cada sistema.</p></section>`}`,
  })
}

function canal(k: Canal): H {
  const titulo = `${NOMBRE_PRODUCTO[k.producto] ?? k.producto} · ${NOMBRE_CANAL[k.canal] ?? k.canal}`
  if (!k.version || !k.manifiesto) return html`<section class="tarjeta"><h2>${titulo}</h2><p class="vacio">Aún no hay ninguna versión publicada en este canal.</p></section>`
  const v = k.version
  const visibles = k.ficheros.filter((f) => !/\.blockmap$/i.test(f.nombre)).sort((a, b) => ORDEN.indexOf(a.sistema) - ORDEN.indexOf(b.sistema) || a.nombre.localeCompare(b.nombre))
  return html`<section class="tarjeta">
<div class="titulo-version"><h2>${titulo}</h2><p class="version">${v.version}</p></div>
<p class="letra-pequena">Publicada ${fecha(v.publicada_en ?? v.creada_en, true)}${k.producto === 'esme-dev' ? ' · se instala junto a Esme, con su propia mente y sus propios datos' : ''}</p>
<ul class="descargas">${visibles.map((f) => html`<li data-sistema="${f.sistema}">
  <a class="boton boton-descarga" href="/descargas/${v.producto}/${v.canal}/${encodeURIComponent(v.version)}/${encodeURIComponent(f.nombre)}" download>
    <span class="sistema">${NOMBRE_SISTEMA[f.sistema] ?? f.sistema}</span><span class="letra-pequena">${QUE_ES(f.nombre)} · ${tamano(f.tamano)}</span>
  </a>
</li>`)}</ul>
${v.notas.trim() ? html`<details class="notas" open><summary>Qué trae</summary><div class="notas-texto">${notas(v.notas)}</div></details>` : ''}
<details class="huellas"><summary>Comprobar a mano</summary>
  <p class="letra-pequena">Firmada con la llave <code>${k.manifiesto.llave}</code> (serie ${k.manifiesto.serie}). Huellas SHA-512 en base64:</p>
  <ul>${visibles.map((f) => html`<li><code class="nombre-fichero">${f.nombre}</code><code class="huella">${f.sha512}</code></li>`)}</ul>
</details>
</section>`
}

/** Las notas son Markdown del creador: aquí van como texto (párrafos y listas sencillas), nunca como HTML. */
function notas(md: string): H {
  const bloques = md.replace(/\r/g, '').trim().split(/\n{2,}/)
  return html`${bloques.map((b) => {
    const lineas = b.split('\n')
    if (lineas.every((l) => /^\s*[-*]\s+/.test(l))) return html`<ul>${lineas.map((l) => html`<li>${l.replace(/^\s*[-*]\s+/, '')}</li>`)}</ul>`
    if (/^#{1,6}\s/.test(b)) return html`<h3>${b.replace(/^#{1,6}\s+/, '')}</h3>`
    return html`<p>${b}</p>`
  })}`
}
