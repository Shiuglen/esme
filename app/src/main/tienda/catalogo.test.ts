import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { alcanzablesDeRaiz, firmarCatalogo, libroSinRevocadas, verificaCatalogo, verificarCatalogo, type Producto } from './catalogo'
import { CLAVE_RAIZ_TIENDA } from '../claves'
import libroPublicado from './fixtures/rotaciones-publicado.json'
import { llevaDeRaiz } from 'esme-platform/tienda/rotacion'

const par = () => { const { publicKey, privateKey } = generateKeyPairSync('ed25519'); return { publica: publicKey.export({ type: 'spki', format: 'pem' }).toString(), privada: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() } }
const { publica, privada } = par()
const producto: Producto = { id: 'neon-tokio', tipo: 'piel', nombre: 'Neón Tokio', autor: 'Esme', descripcion: 'Neón y lluvia', etiquetas: ['neón'], version: 1, contenido: { nombre: 'Neón Tokio' } }

describe('el catálogo de la Tienda viene firmado: nadie cuela nada', () => {
  it('un catálogo firmado se lee con sus productos', () => {
    const r = verificarCatalogo(firmarCatalogo([producto], privada), publica)
    expect(r.ok && r.productos.map((p) => p.id)).toEqual(['neon-tokio'])
  })
  it('cambiar un producto rompe la firma', () => {
    const c = JSON.parse(firmarCatalogo([producto], privada)); c.productos[0].nombre = 'Otro'
    expect(verificarCatalogo(JSON.stringify(c), publica).ok).toBe(false)
  })
  it('un catálogo firmado con otra clave no vale', () => {
    expect(verificarCatalogo(firmarCatalogo([producto], par().privada), publica).ok).toBe(false)
  })
  it('lo que no es un catálogo, o trae productos sin forma, se rechaza sin romperse', () => {
    for (const x of ['', '{}', 'null', '{"productos":5,"firma":"x"}']) expect(verificarCatalogo(x, publica).ok).toBe(false)
    const raro = firmarCatalogo([{ ...producto, tipo: 'virus' } as never], privada)
    expect(verificarCatalogo(raro, publica).ok).toBe(false)
  })
})

// La Tienda se rota sola, PERO la raíz manda: un catálogo firmado por una llave nueva solo vale si la raíz CONGELADA
// llega a ella por una sucesión DOBLE-ATESTADA (la vieja firma «me sucede la nueva» y la nueva firma el mismo papel).
// El agujero que esto cierra: antes bastaba con que una llave apareciera en rotaciones.json y firmara el catálogo; quien
// pudiera escribir en esme-tienda metía la suya y la app se la tragaba. Ahora no: sin camino desde la raíz, es «no».
describe('la Tienda se rota sola, pero la raíz manda', () => {
  const sha16 = (pub: string) => createHash('sha256').update(createPublicKey(pub).export({ type: 'spki', format: 'pem' })).digest('hex').slice(0, 16)
  // un certificado de sucesión bien hecho: las DOS firmas sobre {vieja, nueva, motivo, fecha}
  const cert = (v: ReturnType<typeof par>, n: ReturnType<typeof par>, o: { firmaViejaDe?: ReturnType<typeof par> } = {}) => {
    const base = { vieja: { huella: sha16(v.publica), pub: v.publica }, nueva: { huella: sha16(n.publica), pub: n.publica }, motivo: 'rota', fecha: '2026-01-01T00:00:00Z' }
    const bytes = Buffer.from(JSON.stringify(base), 'utf8')
    // firmaViejaDe: quién firma la ranura «vieja». Si no es la propia vieja (un atacante sin su privada), el cert no vale.
    return { ...base, firmaVieja: sign(null, bytes, createPrivateKey((o.firmaViejaDe ?? v).privada)).toString('base64'), firmaNueva: sign(null, bytes, createPrivateKey(n.privada)).toString('base64') }
  }
  const raiz = par(), k1 = par(), k2 = par(), k3 = par(), k4 = par(), ajena = par()
  // dos ramas desde la raíz (raiz→k1 y raiz→k2), y un segundo salto en CADA rama (k1→k3, k2→k4)
  const ramas = [cert(raiz, k1), cert(raiz, k2), cert(k1, k3), cert(k2, k4)]
  const cat = (firmante: ReturnType<typeof par>) => firmarCatalogo([producto], firmante.privada)
  const V = (firmante: ReturnType<typeof par>, sucesiones: object[]) =>
    verificaCatalogo(cat(firmante), [par().publica], JSON.stringify({ sucesiones }), raiz.publica)

  it('una llave que la raíz alcanza por la cadena firma el catálogo y vale', () => {
    const r = V(k3, ramas)   // raiz→k1→k3
    expect(r.ok).toBe(true)
    expect(r.ok && r.productos.map((p) => p.id)).toEqual(['neon-tokio'])
  })

  it('NO depende del orden del libro: una llave de la SEGUNDA rama vale esté donde esté su certificado', () => {
    // k4 cuelga de k2 (la segunda rama). Con cualquier orden de los certificados, la raíz llega a k4.
    for (const orden of [ramas, [...ramas].reverse(), [ramas[3], ramas[1], ramas[0], ramas[2]]]) {
      expect(V(k4, orden).ok, JSON.stringify(orden.map((c: any) => c.nueva.huella.slice(0, 4)))).toBe(true)
    }
  })

  it('una llave AJENA que firma el catálogo pero a la que la raíz no llega: «no»', () => {
    // la ajena está en el libro pero su certificado cuelga de otra ajena, no de la raíz: la raíz nunca la alcanza
    const otra = par()
    expect(V(ajena, [...ramas, cert(otra, ajena)]).ok).toBe(false)
  })

  it('el ataque real: un certificado raiz→ajena cuya firma «vieja» NO es de la raíz no vale (nadie firma por la raíz)', () => {
    // el atacante declara que la raíz le sucede, pero no tiene la privada de la raíz: firma la ranura vieja con la suya
    const forjado = cert(raiz, ajena, { firmaViejaDe: ajena })
    expect(certValidoDesdeFuera(forjado)).toBe(false)   // control: el certificado es inválido
    expect(V(ajena, [forjado]).ok).toBe(false)           // y por tanto la ajena no entra
  })

  it('sin libro, una llave de la estirpe no vale (la confianza no se inventa)', () => {
    expect(verificaCatalogo(cat(k1), [par().publica], '', raiz.publica).ok).toBe(false)
  })

  it('un libro roto no rompe la app: se rechaza y se sigue', () => {
    for (const libro of ['', '{', 'null', '{"sucesiones":5}', '{"sucesiones":[{}]}']) {
      expect(verificaCatalogo(cat(k1), [par().publica], libro, raiz.publica).ok).toBe(false)
    }
  })

  it('la llave directa (la que está en el código) sigue valiendo aunque haya libro', () => {
    expect(verificaCatalogo(cat(k1), [k1.publica], JSON.stringify({ sucesiones: ramas }), raiz.publica).ok).toBe(true)
  })

  // control del test: un certificado con la firma «vieja» de otro no lo da por bueno nadie (replica de certValido)
  function certValidoDesdeFuera(s: ReturnType<typeof cert>): boolean {
    const b = Buffer.from(JSON.stringify({ vieja: s.vieja, nueva: s.nueva, motivo: s.motivo, fecha: s.fecha }), 'utf8')
    try {
      return verify(null, b, createPublicKey(s.vieja.pub), Buffer.from(s.firmaVieja, 'base64'))
        && verify(null, b, createPublicKey(s.nueva.pub), Buffer.from(s.firmaNueva, 'base64'))
    } catch { return false }
  }
})

// Contra el libro de rotaciones PUBLICADO (rotaciones.json de Shiuglen/esme-tienda, raw de main, 8-nov): cuatro
// sucesiones, solo campos públicos (pubs y firmas, ningún privado). La cuarta (adaaf799 → b85925e4, motivo «--ayuda»)
// salió por accidente al pedir la ayuda del comando de rotar, y nadie sabe dónde quedó su privada: la app la revoca.
describe('la cadena del libro PUBLICADO llega a la release desde la raíz congelada', () => {
  const alcanza = alcanzablesDeRaiz((libroPublicado as { sucesiones: never[] }).sucesiones, CLAVE_RAIZ_TIENDA)
  it('la raíz congelada alcanza 76b0d215 (la release) y a adaaf799 por el camino', () => {
    expect(alcanza.has('76b0d2152bf7c3d9')).toBe(true)
    expect(alcanza.has('adaaf79999a7296f')).toBe(true)
  })
  it('una huella ajena no se alcanza', () => {
    expect(alcanza.has('deadbeefdeadbeef')).toBe(false)
  })
  it('sin la revocación, la raíz SÍ llegaría a b85925e4: la sucesión accidental tiene su doble firma válida', () => {
    const sucesiones = (libroPublicado as { sucesiones: never[] }).sucesiones
    const accidental = (sucesiones as { nueva: { huella: string }; motivo: string }[]).find((s) => s.nueva.huella === 'b85925e489b76cfc')
    expect(accidental?.motivo).toBe('--ayuda')
    expect(alcanzablesDeRaiz(sucesiones, CLAVE_RAIZ_TIENDA, new Set()).has('b85925e489b76cfc')).toBe(true)
  })
  it('la llave accidental b85925e4 está revocada: la raíz no llega a ella ni a lo que venga detrás', () => {
    expect(alcanza.has('b85925e489b76cfc')).toBe(false)
    expect(alcanza.has('4b7c3266d4cbeab4')).toBe(false)
  })
})

// La Tienda de módulos verifica su índice con el kit (confiaIndexChain), que camina el libro por su cuenta. La app le
// pasa el libro ya sin las llaves revocadas: el kit no puede llegar a ellas aunque firmen un índice.
describe('el libro que la app pasa al kit va sin las llaves revocadas', () => {
  const texto = JSON.stringify(libroPublicado)
  const raiz = '62304bfd9e441c73'
  const certs = (t: string) => (JSON.parse(t) as { sucesiones: never[] }).sucesiones
  it('con el libro tal cual, el kit sí llega a b85925e4', () => {
    expect(llevaDeRaiz(raiz, 'b85925e489b76cfc', certs(texto), CLAVE_RAIZ_TIENDA).ok).toBe(true)
  })
  it('con el libro filtrado, el kit no llega a b85925e4 y sigue llegando a la release', () => {
    const filtrado = libroSinRevocadas(texto)
    expect(certs(filtrado)).toHaveLength(3)
    expect(llevaDeRaiz(raiz, 'b85925e489b76cfc', certs(filtrado), CLAVE_RAIZ_TIENDA).ok).toBe(false)
    expect(llevaDeRaiz(raiz, '76b0d2152bf7c3d9', certs(filtrado), CLAVE_RAIZ_TIENDA).ok).toBe(true)
  })
  it('la huella se calcula de la pub: cambiar el campo huella no salva a la revocada', () => {
    const disfrazado = JSON.parse(texto) as { sucesiones: { nueva: { huella: string } }[] }
    disfrazado.sucesiones[3].nueva.huella = 'deadbeefdeadbeef'
    expect(certs(libroSinRevocadas(JSON.stringify(disfrazado)))).toHaveLength(3)
  })
  it('también cae lo que cuelga de la revocada (la revocada como vieja)', () => {
    const libro = JSON.parse(texto) as { sucesiones: { vieja: unknown; nueva: unknown }[] }
    libro.sucesiones.push({ ...libro.sucesiones[3], vieja: libro.sucesiones[3].nueva, nueva: libro.sucesiones[2].nueva })
    expect(certs(libroSinRevocadas(JSON.stringify(libro)))).toHaveLength(3)
  })
  it('un libro roto o vacío se queda vacío: el kit solo se fía del firmante directo', () => {
    expect(libroSinRevocadas('')).toBe('')
    expect(libroSinRevocadas('{no es json')).toBe('')
  })
})
