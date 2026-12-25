// Descargas: la última versión de cada canal que ves, con un botón por sistema (el tuyo, primero), cómo se instala en
// cada uno (con el aviso que pone el sistema mientras Esme no lleve su firma) y el SHA-256 de cada fichero para quien
// quiera comprobarlo a mano. Esme comprueba la firma sola cuando se actualiza.
import type { Config } from '../../config.ts'
import type { Usuario } from '../../cuentas/usuarios.ts'
import type { Manifiesto, Sistema } from '../../nucleo/manifiesto.ts'
import { compararSemver } from '../../nucleo/semver.ts'
import type { Fichero, Version } from '../../versiones/versiones.ts'
import { cabecera, fecha, html, NOMBRE_CANAL, NOMBRE_PRODUCTO, NOMBRE_SISTEMA, pagina, tamano, type H } from './plantilla.ts'

export type Canal = { producto: string; canal: string; version: Version | null; ficheros: Fichero[]; manifiesto: Manifiesto | null }

const ORDEN = ['linux-x64', 'win-x64', 'mac-arm64', 'mac-x64', 'linux-arm64']
const QUE_ES = (nombre: string) => /\.AppImage$/i.test(nombre) ? 'AppImage' : /\.deb$/i.test(nombre) ? 'Paquete .deb' : /\.rpm$/i.test(nombre) ? 'Paquete .rpm'
  : /\.exe$/i.test(nombre) ? 'Instalador' : /\.dmg$/i.test(nombre) ? 'Imagen .dmg' : /\.zip$/i.test(nombre) ? 'Archivo .zip' : 'Fichero'

type Familia = 'linux' | 'windows' | 'mac'
const FAMILIA = (s: string): Familia => (s.startsWith('win') ? 'windows' : s.startsWith('mac') ? 'mac' : 'linux')

export function descargas(d: { usuario: Usuario | null; canales: Canal[]; firmados: Config['firmados'] }): H {
  return pagina({
    titulo: 'Descargas', forma: 'ancha', usuario: d.usuario, aqui: 'descargas',
    cuerpo: html`
${cabecera('', 'Instala Esme', 'Cada versión va firmada por Esme: antes de instalar una actualización, Esme comprueba la firma, y si no cuadra, no la instala.')}
${d.canales.some((k) => k.version && k.manifiesto)
  ? html`<div class="secciones">${d.canales.map((k) => canal(k, d.firmados))}</div>`
  : html`<section class="tarjeta"><p class="vacio">Todavía no hay ninguna versión publicada. Cuando salga una, aparece aquí con su instalador para cada sistema.</p></section>`}`,
  })
}

/** Si ese fichero lleva la firma del sistema (Microsoft, Apple): el Faro lo sabe por FARO_FIRMADOS, desde qué versión. */
const firmadoPorElSistema = (firmados: Config['firmados'], sistema: string, version: string) => {
  const desde = firmados[sistema as Sistema]
  return !!desde && compararSemver(version, desde) >= 0
}

function canal(k: Canal, firmados: Config['firmados']): H {
  const titulo = `${NOMBRE_PRODUCTO[k.producto] ?? k.producto} · ${NOMBRE_CANAL[k.canal] ?? k.canal}`
  if (!k.version || !k.manifiesto) return html`<section class="tarjeta"><h2>${titulo}</h2><p class="vacio">Aún no hay ninguna versión publicada en este canal.</p></section>`
  const v = k.version
  const visibles = k.ficheros.filter((f) => !/\.blockmap$/i.test(f.nombre)).sort((a, b) => ORDEN.indexOf(a.sistema) - ORDEN.indexOf(b.sistema) || a.nombre.localeCompare(b.nombre))
  const familias = (['linux', 'windows', 'mac'] as const).map((fam) => ({ fam, ficheros: visibles.filter((f) => FAMILIA(f.sistema) === fam) })).filter((x) => x.ficheros.length)
  return html`<section class="tarjeta">
<div class="titulo-version"><h2>${titulo}</h2><p class="version">${v.version}</p></div>
<p class="letra-pequena">Publicada ${fecha(v.publicada_en ?? v.creada_en, true)}${k.producto === 'esme-dev' ? ' · se instala junto a Esme, con su propia mente y sus propios datos' : ''}</p>
<ul class="descargas">${visibles.map((f) => html`<li data-sistema="${f.sistema}">
  <a class="boton boton-descarga" href="/descargas/${v.producto}/${v.canal}/${encodeURIComponent(v.version)}/${encodeURIComponent(f.nombre)}" download>
    <span class="sistema">${NOMBRE_SISTEMA[f.sistema] ?? f.sistema}</span><span class="letra-pequena">${QUE_ES(f.nombre)} · ${tamano(f.tamano)}</span>
  </a>
</li>`)}</ul>
<p class="letra-pequena firma-esme">Esta versión va firmada por Esme con la llave <code>${k.manifiesto.llave}</code> (serie ${k.manifiesto.serie}).</p>
${v.notas.trim() ? html`<details class="notas" open><summary>Qué trae</summary><div class="notas-texto">${notas(v.notas)}</div></details>` : ''}
<details class="pasos-instalar"><summary>Cómo se instala</summary>
  ${familias.map(({ fam, ficheros }) => pasos(fam, ficheros, ficheros.every((f) => firmadoPorElSistema(firmados, f.sistema, v.version))))}
</details>
<details class="huellas"><summary>Comprobar a mano</summary>
  <p class="letra-pequena">Saca el SHA-256 del fichero que has bajado y compáralo con el de esta lista: tiene que ser igual, cifra a cifra.</p>
  ${familias.map(({ fam, ficheros }) => html`<p class="letra-pequena">${COMPROBAR[fam].donde}: <code>${COMPROBAR[fam].orden(ficheros[0].nombre)}</code></p>`)}
  <ul>${visibles.map((f) => html`<li><code class="nombre-fichero">${f.nombre}</code>${f.sha256
    ? html`<code class="huella">${f.sha256}</code>`
    : html`<span class="letra-pequena">El SHA-256 aún no está calculado.</span>`}</li>`)}</ul>
  <p class="letra-pequena">La firma de Esme va sobre el SHA-512 de cada fichero (en base64), que es lo que comprueba la app al actualizarse:</p>
  <ul>${visibles.map((f) => html`<li><code class="nombre-fichero">${f.nombre}</code><code class="huella">${f.sha512}</code></li>`)}</ul>
</details>
</section>`
}

const COMPROBAR: Record<Familia, { donde: string; orden: (nombre: string) => string }> = {
  linux: { donde: 'En Linux, en la terminal', orden: (n) => `sha256sum ${n}` },
  windows: { donde: 'En Windows, en PowerShell', orden: (n) => `Get-FileHash .\\${n}` },
  mac: { donde: 'En macOS, en la Terminal', orden: (n) => `shasum -a 256 ${n}` },
}

/** Los pasos de cada sistema. Mientras Esme no lleve la firma de Microsoft o de Apple, el sistema avisa al abrirla: se
 *  dice qué pulsar, sin esconder que es un aviso de verdad (lo que garantiza que es Esme es su SHA-256). */
function pasos(fam: Familia, ficheros: Fichero[], firmado: boolean): H {
  if (fam === 'linux') {
    const appimage = ficheros.find((f) => /\.AppImage$/i.test(f.nombre))
    const deb = ficheros.find((f) => /\.deb$/i.test(f.nombre))
    return html`<h3>Linux</h3><ol>
  ${appimage ? html`<li>Con la AppImage: dale permiso para ejecutarse (<code>chmod +x ${appimage.nombre}</code> en la terminal, o Propiedades → Permisos → «Permitir ejecutar el archivo como un programa») y ábrela con doble clic.</li>
  <li>Si no abre en Ubuntu 22.04 o más nuevo, le falta FUSE: <code>sudo apt install libfuse2</code> (en Ubuntu 24.04, <code>sudo apt install libfuse2t64</code>).</li>` : ''}
  ${deb ? html`<li>Con el paquete .deb, desde la carpeta donde lo bajaste: <code>sudo apt install ./${deb.nombre}</code>.</li>` : ''}
</ol>`
  }
  if (fam === 'windows') {
    return html`<h3>Windows</h3><ol>
  <li>Abre el instalador que has bajado.</li>
  ${firmado
    ? html`<li>Lleva la firma de Microsoft: Windows lo abre sin avisos.</li>`
    : html`<li>Mientras Esme no lleve la firma de Microsoft, Windows enseña «Windows protegió su PC» (SmartScreen): pulsa «Más información» y luego «Ejecutar de todas formas». Sale con cualquier programa nuevo sin esa firma.</li>`}
</ol>`
  }
  // Compilada en un Mac sale .dmg; desde Linux (app/scripts/compilar-todo.mjs), solo .zip: hdiutil solo existe en macOS.
  const dmg = ficheros.some((f) => /\.dmg$/i.test(f.nombre))
  return html`<h3>macOS</h3><ol>
  ${dmg
    ? html`<li>Abre la imagen .dmg y arrastra Esme a Aplicaciones.</li>`
    : html`<li>Abre el .zip (Safari lo descomprime solo al bajarlo) y arrastra Esme a Aplicaciones.</li>`}
  ${firmado
    ? html`<li>Lleva la firma de Apple: macOS la abre sin avisos.</li>`
    : html`<li>La primera vez, macOS no la deja abrir porque no lleva la firma de Apple. Ve a Ajustes del Sistema → Privacidad y seguridad, baja hasta el aviso de Esme y pulsa «Abrir igualmente». En macOS 14 o anterior basta con clic derecho sobre Esme → Abrir.</li>
  <li>Sin la firma de Apple, Esme te avisa cuando hay una versión nueva, pero en Mac no puede instalarla sola: la nueva se baja de aquí.</li>`}
</ol>`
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
