import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hacerFoto, memoriaRefs } from './foto'
import { consecuenciaDe, esCampoPago, llevaSecreto, nombreConsecuente } from './permisos'
import type { AccionNavegador, ElementoFoto, Foto } from './tipos'

const foto = hacerFoto(JSON.parse(readFileSync(new URL('./muestras/arbol.json', import.meta.url), 'utf8')), memoriaRefs())
const el = (ref: string) => foto.elementos.find((e) => e.ref === ref)!
const decide = (a: AccionNavegador, f: Pick<Foto, 'formularios' | 'elementos'> = foto) => consecuenciaDe(a, f, a.ref ? f.elementos.find((e) => e.ref === a.ref) : undefined)
const conFoco = (ref: string): Foto => ({ ...foto, elementos: foto.elementos.map((e) => (e.ref === ref ? { ...e, estados: [...e.estados, 'con foco'] } : e)) })

describe('lo que tiene consecuencias necesita a la persona', () => {
  it('los botones que compran, pagan, envían, borran, publican o confirman', () => {
    for (const n of ['Comprar ahora', 'Pagar 20 €', 'Enviar', 'Borrar cuenta', 'Eliminar', 'Publicar', 'Confirmar pedido', 'Place order', 'Buy now', 'Delete', 'Submit', 'Realizar pedido'])
      expect(nombreConsecuente(n), n).toBe(true)
  })
  it('y no los que solo miran o navegan', () => {
    for (const n of ['Buscar', 'Siguiente', 'Ver mi pedido', 'Métodos de pago', 'Postal code', 'Inicio', 'Añadir al carrito', 'Entrar', 'Seguir comprando', 'Compost', 'Autopay info']) 
      expect(nombreConsecuente(n), n).toBe(false)
  })

  it('pulsar «Pagar 20 €» te necesita', () => {
    expect(decide({ op: 'clic', ref: 'e9' })).toMatchObject({ clase: 'boton', motivo: 'Pulsar «Pagar 20 €»' })
  })
  it('enviar un formulario con contraseña te necesita, aunque el botón diga «Entrar»', () => {
    expect(decide({ op: 'clic', ref: 'e6' })).toMatchObject({ clase: 'formulario-sensible' })
    expect(decide({ op: 'clic', ref: 'e6' })!.motivo).toContain('contraseña')
  })
  it('enviar uno de búsqueda, no', () => {
    expect(decide({ op: 'clic', ref: 'e11' })).toBeNull()
    expect(decide({ op: 'clic', ref: 'e12' })).toBeNull()
    expect(decide({ op: 'clic', ref: 'e1' })).toBeNull()
  })
  it('Intro en un campo de un formulario con contraseña también lo envía: te necesita', () => {
    expect(decide({ op: 'tecla', tecla: 'Enter' }, conFoco('e3'))).toMatchObject({ clase: 'tecla-envia' })
    expect(decide({ op: 'escribir', ref: 'e3', texto: 'ana@ejemplo.org', enviar: true })).toMatchObject({ clase: 'tecla-envia' })
    expect(decide({ op: 'tecla', tecla: 'Enter' }, conFoco('e10'))).toBeNull()
    expect(decide({ op: 'tecla', tecla: 'Tab' }, conFoco('e3'))).toBeNull()
  })
  it('escribir en una contraseña o en una tarjeta te necesita; en el correo, no', () => {
    expect(decide({ op: 'escribir', ref: 'e4', texto: 'x' })).toMatchObject({ clase: 'campo-sensible' })
    expect(decide({ op: 'escribir', ref: 'e7', texto: '4111' })).toMatchObject({ clase: 'campo-sensible' })
    expect(decide({ op: 'escribir', ref: 'e3', texto: 'ana@ejemplo.org' })).toBeNull()
  })
  it('un campo de pago se reconoce por su autocomplete o por su nombre', () => {
    const c = (o: Partial<ElementoFoto>) => esCampoPago({ nombre: '', ...o })
    expect(c({ auto: 'billing cc-number' })).toBe(true)
    expect(c({ nombre: 'CVV' })).toBe(true)
    expect(c({ clave: 'cardNumber' })).toBe(true)
    expect(c({ nombre: 'Correo' })).toBe(false)
  })
  it('descargar siempre te necesita', () => {
    expect(decide({ op: 'descargar', ref: 'e1' })).toMatchObject({ clase: 'descarga' })
  })
})

describe('los secretos del llavero no se escriben nunca en una página', () => {
  const del = 'clave-de-mentira-' + 'x'.repeat(12)
  it('una clave del llavero, entera, dentro de lo que se va a teclear', () => {
    expect(llevaSecreto(`mi clave es ${del}`, [del])).toBe('una clave de tu llavero')
    expect(llevaSecreto('hola', [del])).toBeNull()
  })
  it('algo con forma de clave, aunque no esté en el llavero', () => {
    expect(llevaSecreto('sk-ant-' + 'FALSA'.repeat(5), [])).toBe('algo con forma de clave')
    expect(llevaSecreto('AKIA' + 'FALSA0123456789X', [])).toBe('algo con forma de clave')
    expect(llevaSecreto('ana@ejemplo.org', [])).toBeNull()
  })
  it('un secreto corto (menos de 8) no se busca: daría falsos positivos con cualquier palabra', () => {
    expect(llevaSecreto('la casa', ['casa'])).toBeNull()
  })
})
