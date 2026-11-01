// Genera los vectores que comparten el Faro y la app (spec §5.1). SOLO PRUEBAS: cada vez se crea una llave nueva que
// se tira al acabar; en el repo solo quedan su parte pública y las firmas. Se regeneran con `npm run vectores`; las
// pruebas de los dos lados (faro/test y app/src/main/actualizar) leen el mismo fichero.
import { generateKeyPairSync, sign } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { canonico } from '../../src/nucleo/canonico.ts'
import { firmarManifiesto, idLlave, type Manifiesto } from '../../src/nucleo/manifiesto.ts'

const aqui = import.meta.dirname
const par = () => { const k = generateKeyPairSync('ed25519'); return { privada: k.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string, publica: k.publicKey.export({ type: 'spki', format: 'pem' }) as string } }
const { privada, publica } = par()
const otra = par().publica
const sha = (c: string) => Buffer.from(c.repeat(64).slice(0, 64), 'latin1').toString('base64')

const base: Manifiesto = {
  formato: 'esme-version/1', producto: 'esme', canal: 'beta', version: '0.3.0-beta.2', serie: 7,
  emitido: '2026-10-31T12:00:00.000Z', llave: idLlave(publica),
  notas_sha256: 'a'.repeat(64),
  ficheros: [
    { nombre: 'Esme-0.3.0-beta.2-x86_64.AppImage', sha512: sha('l'), sistema: 'linux-x64', tamano: 182_000_123 },
    { nombre: 'Esme Setup 0.3.0-beta.2.exe', sha512: sha('w'), sistema: 'win-x64', tamano: 151_000_456 },
  ],
}
const dev: Manifiesto = { ...base, producto: 'esme-dev', canal: 'dev', version: '0.3.0-dev.20261031', serie: 31,
  ficheros: [{ nombre: 'Esme-Dev-0.3.0-dev.20261031-x86_64.AppImage', sha512: sha('d'), sistema: 'linux-x64', tamano: 182_500_000 }] }

const a = firmarManifiesto(base, privada)
const d = firmarManifiesto(dev, privada)
// Firmados con la llave buena pero mezclando ediciones (lo que hacía «firmar» con las dos en la misma carpeta):
// firmarManifiesto ya no los firma, así que se firman a mano. Los dos lados tienen que rechazarlos igual.
const tal = (m: Manifiesto) => { const texto = canonico(m); return { texto, firma: sign(null, Buffer.from(texto, 'utf8'), privada).toString('base64') } }
const devEnEsme = tal({ ...base, ficheros: [...base.ficheros, { nombre: 'Esme-Dev-0.3.0-beta.2-x64.exe', sha512: sha('x'), sistema: 'win-x64', tamano: 151_000_789 }] })
const esmeEnDev = tal({ ...dev, ficheros: [...dev.ficheros, { nombre: 'Esme-0.3.0-dev.20261031-x86_64.AppImage', sha512: sha('n'), sistema: 'linux-x64', tamano: 182_000_999 }] })
const vectores = [
  { nombre: 'valido', texto: a.texto, firma: a.firma, llaves: [publica], ok: true },
  { nombre: 'valido-dev', texto: d.texto, firma: d.firma, llaves: [otra, publica], ok: true },
  { nombre: 'firma-de-otro-texto', texto: a.texto.replace('0.3.0-beta.2"', '0.3.1"'), firma: a.firma, llaves: [publica], ok: false },
  { nombre: 'canal-cambiado', texto: a.texto.replace('"canal":"beta"', '"canal":"estable"'), firma: a.firma, llaves: [publica], ok: false },
  { nombre: 'llave-desconocida', texto: a.texto, firma: a.firma, llaves: [otra], ok: false },
  { nombre: 'no-canonico', texto: JSON.stringify(JSON.parse(a.texto), null, 1), firma: a.firma, llaves: [publica], ok: false },
  { nombre: 'firma-vacia', texto: a.texto, firma: '', llaves: [publica], ok: false },
  { nombre: 'esme-con-instalador-de-dev', texto: devEnEsme.texto, firma: devEnEsme.firma, llaves: [publica], ok: false },
  { nombre: 'dev-con-instalador-de-esme', texto: esmeEnDev.texto, firma: esmeEnDev.firma, llaves: [publica], ok: false },
]
writeFileSync(join(aqui, 'manifiestos.json'), JSON.stringify({ aviso: 'SOLO PRUEBAS', llave_publica: publica, vectores }, null, 2) + '\n')
console.log(`${vectores.length} vectores escritos`)
