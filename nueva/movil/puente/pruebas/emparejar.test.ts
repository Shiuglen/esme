// Emparejar por QR: un solo uso, caducidad, código en claro nunca, lista y revocación, teléfonos sin emparejar.
import { statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { aBase64, aBase64Url, deBase64Url } from "../src/bytes.js";
import { ErrorCliente, conectar, emparejar, leerQr, type Emparejamiento } from "../src/cliente-movil.js";
import { construirQr } from "../src/contenido-qr.js";
import { Almacen } from "../src/almacen.js";
import { crearSocketWs, dormir, esperar, levantarEspia, levantarPuente, telefonoCrudo, temporal } from "./ayudas/ayudas.js";

const dir = (p: { host: string; puerto: number }) => `${p.host}:${p.puerto}`;

describe("emparejar por QR", () => {
  it("el teléfono escanea, demuestra el código sin enviarlo, queda registrado con su clave y puede volver a conectar", async () => {
    const puente = await levantarPuente({ nombre: "Esme en la mesa" });
    const espia = await levantarEspia(dir(puente));
    const qr = puente.nuevoCodigoQr();
    const q = leerQr(qr.texto);
    expect(q.k).toBe(aBase64Url(puente.clavePublica));
    expect(q.x - Date.now()).toBeGreaterThan(4 * 60_000);
    expect(q.x - Date.now()).toBeLessThanOrEqual(5 * 60_000);
    // el QR apunta al puente de verdad; el teléfono se lo hace pasar por el espía cambiando la dirección
    const texto = construirQr({ ...q, a: [espia.direccion] });

    const { emparejamiento, cliente } = await emparejar(texto, { nombre: "Móvil de Ana", crearSocket: crearSocketWs });
    expect(emparejamiento.puente.nombre).toBe("Esme en la mesa");
    expect(cliente.estado).toBe("conectado");
    const lista = puente.almacen.telefonos();
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ nombre: "Móvil de Ana", publica: emparejamiento.identidad.publica });
    expect(Date.parse(lista[0]!.emparejado)).toBeLessThan(Date.now() + 1000);
    expect(puente.almacen.pendiente()).toBeUndefined(); // el código se gastó

    // el código NUNCA viajó en claro: ni en base64url, ni en base64, ni en hex, ni nada que lo contenga
    const codigo = deBase64Url(q.c);
    const todo = espia.todo();
    for (const forma of [q.c, aBase64(codigo), Buffer.from(codigo).toString("hex"), Buffer.from(codigo).toString("latin1")]) expect(todo).not.toContain(forma);
    expect(todo).not.toContain("Móvil de Ana"); // ni el nombre del teléfono
    expect(todo).not.toContain(emparejamiento.identidad.publica); // ni su clave fija: va dentro del saludo cifrado
    await cliente.cerrar();

    // volver a conectar con lo guardado
    const otra = await conectar(emparejamiento, { crearSocket: crearSocketWs });
    expect(otra.estado).toBe("conectado");
    await esperar(() => puente.conectados().length === 1, 5000, "que el puente vea al teléfono");
    expect(puente.almacen.telefonos()[0]!.ultimaConexion).toBeDefined();
    await otra.cerrar();
  });

  it("un código caducado se rechaza (en el puente, aunque el teléfono no lo compruebe)", async () => {
    let ahora = 1_000_000;
    const puente = await levantarPuente({ ahora: () => ahora });
    const qr = puente.nuevoCodigoQr();
    const q = leerQr(qr.texto);
    expect(q.x).toBe(1_000_000 + 5 * 60_000);
    ahora += 5 * 60_000 + 1; // pasan 5 minutos
    // el teléfono ve la hora real: simulamos un teléfono cuyo reloj no ha avanzado
    const r = await emparejar(qr.texto, { nombre: "tarde", crearSocket: crearSocketWs, ahora: () => 1_000_000 }).catch((e: unknown) => e);
    expect(r).toBeInstanceOf(ErrorCliente);
    expect((r as ErrorCliente).codigo).toBe("codigo-caducado");
    expect(puente.almacen.telefonos()).toHaveLength(0);
    expect(puente.almacen.pendiente()).toBeUndefined(); // y el código caducado se limpia
    // y el propio teléfono, si ve la hora de verdad, ni lo intenta
    const q2 = construirQr({ ...q, x: Date.now() - 1 });
    await expect(emparejar(q2, { nombre: "x", crearSocket: crearSocketWs })).rejects.toMatchObject({ codigo: "codigo-caducado" });
  });

  it("un código usado dos veces: el segundo teléfono se rechaza", async () => {
    const puente = await levantarPuente();
    const qr = puente.nuevoCodigoQr();
    const { cliente } = await emparejar(qr.texto, { nombre: "primero", crearSocket: crearSocketWs });
    const r = await emparejar(qr.texto, { nombre: "segundo", crearSocket: crearSocketWs }).catch((e: unknown) => e);
    expect((r as ErrorCliente).codigo).toBe("codigo-usado");
    expect(puente.almacen.telefonos().map((t) => t.nombre)).toEqual(["primero"]);
    await cliente.cerrar();
  });

  it("dos teléfonos con el mismo código a la vez: gana solo uno", async () => {
    const puente = await levantarPuente();
    const qr = puente.nuevoCodigoQr();
    const res = await Promise.allSettled([
      emparejar(qr.texto, { nombre: "A", crearSocket: crearSocketWs }),
      emparejar(qr.texto, { nombre: "B", crearSocket: crearSocketWs }),
      emparejar(qr.texto, { nombre: "C", crearSocket: crearSocketWs }),
    ]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(puente.almacen.telefonos()).toHaveLength(1);
    for (const r of res) if (r.status === "fulfilled") await r.value.cliente.cerrar();
  });

  it("un código equivocado se rechaza y, a los cinco intentos, el código verdadero también deja de valer", async () => {
    const puente = await levantarPuente();
    const q = leerQr(puente.nuevoCodigoQr().texto);
    const mal = construirQr({ ...q, c: aBase64Url(new Uint8Array(16).fill(9)) });
    const motivos: string[] = [];
    for (let i = 0; i < 5; i++) motivos.push(((await emparejar(mal, { nombre: "x", crearSocket: crearSocketWs }).catch((e: unknown) => e)) as ErrorCliente).codigo);
    expect(motivos.slice(0, 4)).toEqual(Array(4).fill("codigo-invalido"));
    expect(motivos[4]).toBe("demasiados-intentos");
    const bueno = await emparejar(construirQr(q), { nombre: "ya tarde", crearSocket: crearSocketWs }).catch((e: unknown) => e);
    expect(bueno).toBeInstanceOf(ErrorCliente);
    expect(puente.almacen.telefonos()).toHaveLength(0);
  });

  it("un código nuevo anula el anterior", async () => {
    const puente = await levantarPuente();
    const viejo = puente.nuevoCodigoQr().texto;
    const nuevo = puente.nuevoCodigoQr().texto;
    const r = await emparejar(viejo, { nombre: "viejo", crearSocket: crearSocketWs }).catch((e: unknown) => e);
    expect((r as ErrorCliente).codigo).toBe("codigo-invalido");
    const ok = await emparejar(nuevo, { nombre: "nuevo", crearSocket: crearSocketWs });
    await ok.cliente.cerrar();
  });

  it("un puente con otra clave (QR de otro ordenador o intermediario) no se deja emparejar: el teléfono no cree su respuesta", async () => {
    const real = await levantarPuente();
    const otro = await levantarPuente();
    const qr = leerQr(real.nuevoCodigoQr().texto);
    // el atacante se pone en la dirección del QR pero es otro puente con otra clave
    const r = await emparejar(construirQr({ ...qr, a: [dir(otro)] }), { nombre: "x", crearSocket: crearSocketWs, plazoSaludoMs: 3000 }).catch((e: unknown) => e);
    expect(r).toBeInstanceOf(ErrorCliente);
    expect(["respuesta-invalida", "codigo-usado", "conexion-perdida"]).toContain((r as ErrorCliente).codigo);
    expect(otro.almacen.telefonos()).toHaveLength(0);
    expect(real.almacen.telefonos()).toHaveLength(0);
  });
});

describe("teléfonos sin emparejar y revocados", () => {
  it("un teléfono sin emparejar se rechaza (y el rechazo viene cifrado)", async () => {
    const puente = await levantarPuente();
    const espia = await levantarEspia(dir(puente));
    const { rechazo, crudo } = await telefonoCrudo(espia.direccion, undefined, { clavePuente: puente.clavePublica });
    expect(crudo).toBeUndefined();
    expect(rechazo).toBe("no-emparejado");
    expect(espia.todo()).not.toContain("no-emparejado"); // el motivo no viaja en claro
  });

  it("revocar lista, corta al instante la conexión viva y el teléfono ya no entra", async () => {
    const puente = await levantarPuente();
    const { emparejamiento, cliente } = await emparejar(puente.nuevoCodigoQr().texto, { nombre: "Revocable", crearSocket: crearSocketWs, reconectar: false });
    await emparejar(puente.nuevoCodigoQr().texto, { nombre: "Otro", crearSocket: crearSocketWs }).then((x) => x.cliente.cerrar());
    expect(puente.almacen.telefonos().map((t) => t.nombre).sort()).toEqual(["Otro", "Revocable"]);
    await esperar(() => puente.conectados().some((c) => c.nombre === "Revocable"), 5000, "la conexión");
    // revocar desde otro «proceso» (otro Almacen sobre la misma carpeta, como haría la orden esme-movil revocar)
    const desdeLaOrden = new Almacen(puente.almacen.datos);
    const t = desdeLaOrden.revocar("Revocable")!;
    expect(t.nombre).toBe("Revocable");
    await esperar(() => cliente.estado === "cerrado", 8000, "que se corte al revocarlo");
    expect(puente.almacen.telefonos().map((x) => x.nombre)).toEqual(["Otro"]);
    const otra = await conectar(emparejamiento, { crearSocket: crearSocketWs, reconectar: false }).catch((e: unknown) => e);
    expect((otra as ErrorCliente).codigo).toBe("no-emparejado");
  });

  it("un teléfono revocado que reconecta solo termina en «revocado»", async () => {
    const puente = await levantarPuente();
    const { cliente } = await emparejar(puente.nuevoCodigoQr().texto, { nombre: "R", crearSocket: crearSocketWs, esperaInicialMs: 20 });
    puente.almacen.revocar("R");
    await esperar(() => cliente.estado === "revocado", 10_000, "estado revocado");
    await expect(cliente.lista()).rejects.toMatchObject({ codigo: "no-emparejado" });
  });
});

describe("lo que guarda el puente", () => {
  it("clave y listas con permisos 0600 en una carpeta 0700; la clave fija es la misma al reiniciar", async () => {
    const datos = temporal("esme-perm-");
    const p1 = await levantarPuente({ datos });
    const clave = aBase64(p1.clavePublica);
    const { cliente } = await emparejar(p1.nuevoCodigoQr().texto, { nombre: "P", crearSocket: crearSocketWs });
    await cliente.cerrar();
    await p1.cerrar();
    expect(statSync(datos).mode & 0o777).toBe(0o700);
    for (const f of ["identidad.json", "telefonos.json"]) expect(statSync(path.join(datos, f)).mode & 0o777).toBe(0o600);
    const p2 = await levantarPuente({ datos });
    expect(aBase64(p2.clavePublica)).toBe(clave);
    expect(p2.almacen.telefonos()).toHaveLength(1);
    await dormir(10);
  });

  it("nada del emparejamiento del teléfono se pierde: la identidad guardada reconecta tras reiniciar el puente", async () => {
    const datos = temporal("esme-reinicio-");
    const p1 = await levantarPuente({ datos });
    const { emparejamiento, cliente } = await emparejar(p1.nuevoCodigoQr().texto, { nombre: "P", crearSocket: crearSocketWs });
    await cliente.cerrar();
    await p1.cerrar();
    const p2 = await levantarPuente({ datos, puerto: 0 });
    const guardado: Emparejamiento = JSON.parse(JSON.stringify(emparejamiento));
    const c = await conectar({ ...guardado, puente: { ...guardado.puente, direcciones: [dir(p2)] } }, { crearSocket: crearSocketWs });
    expect(c.estado).toBe("conectado");
    await c.cerrar();
  });
});
