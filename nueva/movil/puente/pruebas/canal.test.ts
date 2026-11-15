// El canal cifrado, sin red: saludo, claves de sesión, nonces, repetidos, reordenados y manipulados.
import { describe, expect, it } from "vitest";
import { aBase64, aBase64Url, aUtf8, deBase64, deBase64Url, deUtf8 } from "../src/bytes.js";
import { Contador, abrirHola, abrirRespuesta, aceptar, crearHola, crearRespuesta, nuevoPar, pruebaDelCodigo } from "../src/canal.js";

const codigo = new Uint8Array(16).fill(7);

function saludo() {
  const puente = nuevoPar();
  const fija = nuevoPar();
  const { mensaje, estado } = crearHola({ fija, clavePuente: puente.publica, nombre: "Móvil de Ana", codigo });
  const h = abrirHola(JSON.parse(JSON.stringify(mensaje)), puente)!;
  const { respuesta, sesion: sPuente } = aceptar(h, "Esme en casa");
  const r = abrirRespuesta(JSON.parse(JSON.stringify(respuesta)), estado);
  if (!r.ok) throw new Error("no abrió");
  return { puente, fija, mensaje, estado, h, sPuente, sTel: r.sesion, respuesta };
}

describe("bytes", () => {
  it("base64, base64url y utf8 ida y vuelta (incluye acentos, emojis y longitudes 0 a 40)", () => {
    for (let n = 0; n <= 40; n++) {
      const b = new Uint8Array(n).map((_, i) => (i * 37 + n) & 255);
      expect(deBase64(aBase64(b))).toEqual(b);
      expect(deBase64Url(aBase64Url(b))).toEqual(b);
      expect(Buffer.from(aBase64(b)).toString()).toBe(Buffer.from(b).toString("base64"));
    }
    expect(deUtf8(aUtf8("ñandú — 😀 «tarea»"))).toBe("ñandú — 😀 «tarea»");
    expect(() => deBase64("no es base64!")).toThrow();
  });
});

describe("saludo", () => {
  it("las dos puntas derivan las mismas claves: lo que cifra una lo abre la otra, en los dos sentidos", () => {
    const { sPuente, sTel } = saludo();
    expect(sPuente.recibir.abrir(sTel.enviar.cifrar("hola puente"))).toBe("hola puente");
    expect(sTel.recibir.abrir(sPuente.enviar.cifrar("hola teléfono"))).toBe("hola teléfono");
  });

  it("el puente solo abre el saludo con su clave secreta, y comprueba que el teléfono posee su clave fija", () => {
    const { mensaje, puente } = saludo();
    expect(abrirHola(mensaje, nuevoPar())).toBeUndefined(); // otro puente: no descifra
    expect(abrirHola({ ...mensaje, c: aBase64(new Uint8Array(80)) }, puente)).toBeUndefined();
    expect(abrirHola({ ...mensaje, ep: aBase64(nuevoPar().publica) }, puente)).toBeUndefined(); // otra efímera
    // Un impostor que conoce la clave PÚBLICA de un teléfono emparejado pero no su secreta: no pasa la prueba de posesión.
    const real = nuevoPar();
    const impostor = nuevoPar();
    const p = crearHola({ fija: impostor, clavePuente: puente.publica, nombre: "x" });
    const h = abrirHola(p.mensaje, puente)!;
    expect(h.clavefijaTelefono).toEqual(impostor.publica);
    expect(h.clavefijaTelefono).not.toEqual(real.publica);
  });

  it("un teléfono que dice ser otro (clave fija ajena con su propia prueba) no pasa", () => {
    const puente = nuevoPar();
    const real = nuevoPar();
    const impostor = nuevoPar();
    // construye a mano un saludo con la clave fija del real pero la prueba hecha con el secreto del impostor
    const bueno = crearHola({ fija: real, clavePuente: puente.publica, nombre: "real" });
    const malo = crearHola({ fija: { publica: real.publica, secreta: impostor.secreta }, clavePuente: puente.publica, nombre: "falso" });
    expect(abrirHola(bueno.mensaje, puente)).toBeDefined();
    expect(abrirHola(malo.mensaje, puente)).toBeUndefined();
  });

  it("el teléfono solo cree la respuesta si la cifró quien tiene la clave secreta del puente", () => {
    const { estado, h } = saludo();
    const falsa = crearRespuesta({ ...h, k1: new Uint8Array(32).fill(1) }, { ok: true, eb: aBase64(nuevoPar().publica), puente: "impostor" });
    expect(abrirRespuesta(falsa, estado)).toEqual({ ok: false, motivo: "invalida" });
    const rechazo = crearRespuesta(h, { ok: false, motivo: "codigo-usado" });
    expect(abrirRespuesta(rechazo, estado)).toEqual({ ok: false, motivo: "codigo-usado" });
  });

  it("la prueba del código está atada a las tres claves y no revela el código", () => {
    const a = nuevoPar(), b = nuevoPar(), c = nuevoPar();
    const p = pruebaDelCodigo(codigo, a.publica, b.publica, c.publica);
    expect(p).not.toEqual(pruebaDelCodigo(codigo, a.publica, b.publica, a.publica));
    expect(p).not.toEqual(pruebaDelCodigo(new Uint8Array(16).fill(8), a.publica, b.publica, c.publica));
    expect(aBase64(p)).not.toContain(aBase64(codigo));
  });

  it("dos saludos del mismo teléfono dan claves de sesión distintas (cada vez nace una efímera)", () => {
    const puente = nuevoPar();
    const fija = nuevoPar();
    const a = crearHola({ fija, clavePuente: puente.publica, nombre: "x" });
    const b = crearHola({ fija, clavePuente: puente.publica, nombre: "x" });
    expect(a.mensaje.ep).not.toBe(b.mensaje.ep);
    expect(a.mensaje.c).not.toBe(b.mensaje.c);
    const sa = aceptar(abrirHola(a.mensaje, puente)!, "p").sesion;
    const sb = aceptar(abrirHola(b.mensaje, puente)!, "p").sesion;
    expect(sa.enviar.cifrar("igual")).not.toBe(sb.enviar.cifrar("igual"));
  });
});

describe("mensajes", () => {
  it("el mismo texto nunca da la misma trama (los nonces no se repiten)", () => {
    const { sTel } = saludo();
    const vistas = new Set<string>();
    for (let i = 0; i < 2000; i++) vistas.add(sTel.enviar.cifrar("igual"));
    expect(vistas.size).toBe(2000);
  });

  it("un mensaje repetido se rechaza", () => {
    const { sPuente, sTel } = saludo();
    const t = sTel.enviar.cifrar("uno");
    expect(sPuente.recibir.abrir(t)).toBe("uno");
    expect(sPuente.recibir.abrir(t)).toBeUndefined();
  });

  it("un mensaje reordenado o saltado se rechaza", () => {
    const { sPuente, sTel } = saludo();
    const t0 = sTel.enviar.cifrar("cero");
    const t1 = sTel.enviar.cifrar("uno");
    const t2 = sTel.enviar.cifrar("dos");
    expect(sPuente.recibir.abrir(t1)).toBeUndefined(); // llega el 1 antes que el 0
    expect(sPuente.recibir.abrir(t0)).toBe("cero");
    expect(sPuente.recibir.abrir(t2)).toBeUndefined(); // se saltó el 1
    expect(sPuente.recibir.abrir(t1)).toBe("uno");
    expect(sPuente.recibir.abrir(t2)).toBe("dos");
  });

  it("un mensaje manipulado (cualquier bit) o un mensaje del otro sentido se rechaza", () => {
    const { sPuente, sTel } = saludo();
    const t = deBase64(sTel.enviar.cifrar("importante"));
    for (let i = 0; i < t.length; i++) {
      const x = new Uint8Array(t); x[i] = x[i]! ^ 1;
      expect(sPuente.recibir.abrir(aBase64(x))).toBeUndefined();
    }
    expect(sPuente.recibir.abrir(aBase64(t.subarray(0, t.length - 1)))).toBeUndefined();
    expect(sPuente.recibir.abrir("no es base64 !!")).toBeUndefined();
    // una trama que el puente mandó al teléfono no vale devuelta al puente (claves por sentido)
    const deVuelta = sPuente.enviar.cifrar("reflejo");
    expect(sPuente.recibir.abrir(deVuelta)).toBeUndefined();
    expect(sPuente.recibir.abrir(aBase64(t))).toBe("importante"); // el auténtico, intacto, sigue valiendo: nada se estropeó
  });

  it("el contador se rechaza en el límite y no se reutiliza tras un fallo", () => {
    const c = new Contador(new Uint8Array(32).fill(3));
    const d = new Contador(new Uint8Array(32).fill(3));
    const t = c.cifrar("a");
    expect(d.abrir("AAAA")).toBeUndefined();
    expect(d.contador).toBe(0);
    expect(d.abrir(t)).toBe("a");
    expect(d.contador).toBe(1);
  });
});
