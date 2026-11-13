#!/usr/bin/env node
// Empaqueta una versión de Esme con la firma que haya (docs/FIRMA.md). El workflow de Versiones le pasa TODOS los
// secretos de firma como variables de entorno (vacías si no existen) y esto decide, por sistema:
//   Windows  Azure Artifact Signing (si están sus siete secretos) > un certificado .pfx (WIN_CSC_LINK) > sin firma
//   macOS    Developer ID (MAC_CSC_LINK) + notarización (las tres de APPLE_API_*) > firma ad hoc (sin Apple)
//   Linux    nada que firmar aquí: lo auténtico lo dice el manifiesto Ed25519 de `esme-versiones.mjs firmar`
// Con secretos, la firma es obligatoria (`forceCodeSigning`): electron-builder, si falla al firmar un fichero, solo avisa
// y sigue; así una versión que debía ir firmada nunca sale sin firma por un error que nadie lee. Un secreto a medias
// (p. ej. Azure sin su perfil) para todo con el nombre de lo que falta. Ningún secreto va en la línea de órdenes.
//
// Uso: node scripts/empaquetar.mjs <sistema: linux-x64|win-x64|mac-arm64|mac-x64> <config.yml> [opciones de electron-builder…]
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const AZURE = ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET', 'FIRMA_AZURE_ENDPOINT', 'FIRMA_AZURE_CUENTA', 'FIRMA_AZURE_PERFIL', 'FIRMA_WIN_EDITOR']
const PFX = ['WIN_CSC_LINK', 'WIN_CSC_KEY_PASSWORD']
const MAC = ['MAC_CSC_LINK', 'MAC_CSC_KEY_PASSWORD']
const APPLE = ['APPLE_API_KEY_P8', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER']
/** Todo lo de firmar que electron-builder lee del entorno por su cuenta: fuera, salvo lo que se decide poner. */
const DE_FIRMA = [...AZURE, ...PFX, ...MAC, ...APPLE, 'CSC_LINK', 'CSC_KEY_PASSWORD', 'CSC_NAME', 'APPLE_API_KEY', 'APPLE_ID',
  'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID', 'APPLE_KEYCHAIN', 'APPLE_KEYCHAIN_PROFILE', 'CSC_IDENTITY_AUTO_DISCOVERY']

const hay = (env, k) => typeof env[k] === 'string' && env[k].trim() !== ''
/** Los secretos de un grupo: todos (true), ninguno (false) o a medias (lanza, diciendo cuáles faltan). */
function grupo(env, nombres, que) {
  const faltan = nombres.filter((k) => !hay(env, k))
  if (faltan.length === 0) return true
  if (faltan.length === nombres.length) return false
  throw new Error(`${que}: hay secretos a medias, faltan ${faltan.join(', ')}.`)
}

/**
 * Qué firma lleva esta compilación. Devuelve las opciones para electron-builder, el entorno limpio con el que lanzarlo
 * (solo los secretos que tocan a ESTE sistema) y lo que hay que contar en el registro. `claveP8` es la ruta donde se
 * escribirá la clave de la API de Apple si hace falta (notarytool la quiere en un fichero).
 */
export function firmaDe(env, sistema, claveP8 = null) {
  const limpio = { ...env }
  for (const k of DE_FIRMA) delete limpio[k]
  const args = []
  const avisos = []
  let modo = 'sin firma'
  let notarizar = false

  if (sistema.startsWith('win')) {
    if (grupo(env, AZURE, 'Azure Artifact Signing')) {
      modo = 'Azure Artifact Signing'
      for (const k of ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET']) limpio[k] = env[k]
      args.push(`-c.win.azureSignOptions.endpoint=${env.FIRMA_AZURE_ENDPOINT.trim()}`,
        `-c.win.azureSignOptions.codeSigningAccountName=${env.FIRMA_AZURE_CUENTA.trim()}`,
        `-c.win.azureSignOptions.certificateProfileName=${env.FIRMA_AZURE_PERFIL.trim()}`,
        `-c.win.azureSignOptions.publisherName=${env.FIRMA_WIN_EDITOR.trim()}`,
        '-c.win.forceCodeSigning=true')
    } else if (grupo(env, PFX, 'Certificado de Windows')) {
      modo = 'certificado de Windows'
      for (const k of PFX) limpio[k] = env[k]
      args.push('-c.win.forceCodeSigning=true')
    } else {
      avisos.push('Windows sin firma: SmartScreen avisará de «editor desconocido» al instalar (docs/FIRMA.md).')
    }
  } else if (sistema.startsWith('mac')) {
    const conApple = grupo(env, APPLE, 'Notarización de Apple')
    if (grupo(env, MAC, 'Developer ID de Apple')) {
      modo = 'Developer ID'
      limpio.CSC_LINK = env.MAC_CSC_LINK
      limpio.CSC_KEY_PASSWORD = env.MAC_CSC_KEY_PASSWORD
      args.push('-c.mac.forceCodeSigning=true')
      if (conApple) {
        if (!claveP8) throw new Error('Notarización de Apple: falta dónde escribir la clave .p8.')
        notarizar = true
        limpio.APPLE_API_KEY = claveP8
        limpio.APPLE_API_KEY_ID = env.APPLE_API_KEY_ID.trim()
        limpio.APPLE_API_ISSUER = env.APPLE_API_ISSUER.trim()
      } else {
        avisos.push('macOS firmado pero SIN notarizar: Gatekeeper lo bloqueará igual. Faltan los secretos APPLE_API_*.')
      }
    } else {
      // Sin Developer ID, firma ad hoc: en Apple Silicon una app con el sello roto ni abre («está dañada»); ad hoc,
      // macOS deja abrirla desde Ajustes › Privacidad y seguridad. No se notariza: Apple no notariza lo ad hoc.
      modo = 'ad hoc'
      limpio.CSC_IDENTITY_AUTO_DISCOVERY = 'false'
      // sin sello de tiempo: lo ad hoc no lo lleva, y así firmar no depende de que responda el servidor de Apple
      args.push('-c.mac.identity=-', '-c.mac.timestamp=none')
      if (conApple) avisos.push('Hay secretos APPLE_API_* pero no MAC_CSC_LINK: sin Developer ID no se puede notarizar.')
      avisos.push('macOS con firma ad hoc: la primera vez hay que abrirla desde Ajustes › Privacidad y seguridad (docs/FIRMA.md).')
    }
  }
  return { modo, notarizar, args, env: limpio, avisos }
}

function principal() {
  const [sistema, config, ...resto] = process.argv.slice(2)
  if (!sistema || !config) { console.error('Uso: node scripts/empaquetar.mjs <sistema> <config.yml> [opciones de electron-builder…]'); process.exit(2) }
  const temporal = mkdtempSync(join(tmpdir(), 'esme-firma-'))
  try {
    const claveP8 = join(temporal, 'AuthKey.p8')
    const f = firmaDe(process.env, sistema, claveP8)
    if (f.notarizar) writeFileSync(claveP8, process.env.APPLE_API_KEY_P8, { mode: 0o600 })
    console.log(`[empaquetar] ${sistema}: ${f.modo === 'sin firma' ? 'sin firma del sistema' : `firma ${f.modo}`}${f.notarizar ? ' y notarización' : ''}.`)
    for (const a of f.avisos) console.log(`::warning::${a}`)
    // electron-builder con este mismo node y sin intérprete de órdenes por medio: el nombre del editor lleva comas y espacios
    const cli = createRequire(import.meta.url).resolve('electron-builder/cli.js')
    const r = spawnSync(process.execPath, [cli, ...resto, '-c', config, ...f.args, '--publish', 'never'], { stdio: 'inherit', env: f.env })
    process.exitCode = r.status ?? 1
  } catch (e) {
    console.error(`[empaquetar] ${e instanceof Error ? e.message : String(e)}`)
    process.exitCode = 1
  } finally {
    rmSync(temporal, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal()
