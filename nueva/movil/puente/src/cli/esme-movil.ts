// esme-movil: la orden del puente móvil.
//   esme-movil servir --interfaz <red>      deja el puente en marcha
//   esme-movil emparejar                    enseña el QR para emparejar un teléfono
//   esme-movil telefonos | revocar <id>     ver y quitar teléfonos
//   esme-movil carpetas [permitir|quitar <ruta>]   carpetas donde el móvil puede lanzar tareas
import { existsSync, unlinkSync } from "node:fs";
import { homedir, hostname } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { Almacen, carpetaPorDefecto } from "../almacen.js";
import { ErrorInterfaz, interfacesLocales, resolverInterfaz } from "../interfaz.js";
import { Puente } from "../puente.js";
import { crearQr, dibujarQr, guardarQr } from "../qr.js";

const AYUDA = `Uso: esme-movil <orden> [opciones]
  servir --interfaz <red>   deja el puente en marcha. <red> es el nombre de tu red (wlan0, en0…) o su dirección. No escucha en todas las redes.
      --puerto N            puerto (47480 por defecto; 0 = el que elija el sistema)
      --esme-datos ruta     carpeta de datos de Esme (donde está su fichero de conexión). Por defecto $ESME_DATOS o ~/.local/share/esme-harness
      --nombre texto        nombre con el que te ve el teléfono
      --sin-anuncio         no anunciarse en la red local (el teléfono solo podrá usar la dirección del QR)
  redes                     lista las redes de este ordenador
  emparejar                 enseña un QR (y lo guarda como imagen) para emparejar un teléfono. Caduca en 5 minutos y sirve una sola vez.
      --sin-esperar         no espera a que el teléfono se empareje
      --texto               imprime también el texto del código (para un teléfono sin cámara o para pruebas; es tan secreto como el QR)
  telefonos                 lista los teléfonos emparejados
  revocar <id|nombre>       quita un teléfono: deja de poder conectarse al momento
  carpetas                  lista las carpetas donde el móvil puede lanzar tareas
  carpetas permitir <ruta>  permite una carpeta (y lo que haya dentro)
  carpetas quitar <ruta>    deja de permitirla
Opciones comunes: --datos ruta (carpeta del puente; por defecto $ESME_MOVIL_DATOS o ~/.local/share/esme-movil)`;

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fecha = (iso: string) => new Date(iso).toLocaleString("es-ES");

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      datos: { type: "string" }, "esme-datos": { type: "string" }, interfaz: { type: "string" }, puerto: { type: "string" }, nombre: { type: "string" },
      "sin-anuncio": { type: "boolean", default: false }, "sin-esperar": { type: "boolean", default: false }, texto: { type: "boolean", default: false }, "permitir-todas-las-redes": { type: "boolean", default: false }, ayuda: { type: "boolean", default: false },
    },
  });
  const [orden, sub, arg] = positionals;
  if (values.ayuda || !orden) { console.log(AYUDA); return values.ayuda ? 0 : 2; }
  const datos = path.resolve(values.datos ?? carpetaPorDefecto());
  const almacen = new Almacen(datos);

  switch (orden) {
    case "redes": {
      const l = interfacesLocales(true);
      for (const i of l) console.log(`${i.nombre}\t${i.direccion}`);
      if (!l.length) console.log("No hay redes.");
      return 0;
    }
    case "servir": {
      let host: string;
      try { host = resolverInterfaz(values.interfaz, { permitirTodas: values["permitir-todas-las-redes"] }); } catch (e) { if (e instanceof ErrorInterfaz) { console.error(e.message); return 2; } throw e; }
      const harnessDatos = path.resolve(values["esme-datos"] ?? process.env.ESME_DATOS ?? path.join(homedir(), ".local", "share", "esme-harness"));
      const puente = await Puente.crear({
        datos, harnessDatos, host, puerto: values.puerto !== undefined ? Number(values.puerto) : 47480, nombre: values.nombre ?? `Esme en ${hostname()}`,
        anunciar: !values["sin-anuncio"], registrar: (l) => process.stderr.write(`[esme-movil] ${l}\n`),
      });
      console.log(`El puente está en marcha en ${host}:${puente.puerto}. Para emparejar un teléfono, ejecuta: esme-movil emparejar`);
      await new Promise<void>((resolve) => { const f = () => resolve(); process.once("SIGINT", f); process.once("SIGTERM", f); });
      await puente.cerrar();
      return 0;
    }
    case "emparejar": {
      const estado = almacen.leerEstado();
      if (!estado) { console.error("El puente no está en marcha. Arráncalo con: esme-movil servir --interfaz <red>"); return 1; }
      const { texto, caduca } = crearQr(almacen, estado);
      const imagen = path.join(datos, "emparejar.png");
      await guardarQr(texto, imagen);
      console.log(await dibujarQr(texto));
      if (values.texto) console.log(texto);
      console.log(`Escanéalo con la aplicación de Esme en el teléfono (los dos en la misma red).`);
      console.log(`Caduca a las ${new Date(caduca).toLocaleTimeString("es-ES")} y sirve una sola vez. También está guardado como imagen en ${imagen} (se borra al terminar).`);
      if (values["sin-esperar"]) return 0;
      const antes = new Set(almacen.telefonos().map((t) => t.id));
      let codigo = 1;
      while (Date.now() < caduca) {
        await dormir(500);
        const nuevo = almacen.telefonos().find((t) => !antes.has(t.id));
        if (nuevo) { console.log(`Emparejado: ${nuevo.nombre}.`); codigo = 0; break; }
        if (!almacen.pendiente()) { await dormir(500); const n2 = almacen.telefonos().find((t) => !antes.has(t.id)); if (n2) { console.log(`Emparejado: ${n2.nombre}.`); codigo = 0; } else console.log("El código se anuló (demasiados intentos). Pide otro."); break; }
      }
      if (codigo === 1 && Date.now() >= caduca) console.log("El código caducó. Ejecuta de nuevo esme-movil emparejar.");
      almacen.quitarPendiente();
      if (existsSync(imagen)) unlinkSync(imagen);
      return codigo;
    }
    case "telefonos": {
      const l = almacen.telefonos();
      if (!l.length) console.log("No hay teléfonos emparejados.");
      for (const t of l) console.log([t.id, t.nombre, `emparejado: ${fecha(t.emparejado)}`, ...(t.ultimaConexion ? [`última vez: ${fecha(t.ultimaConexion)}`] : [])].join("\t"));
      return 0;
    }
    case "revocar": {
      if (!sub) { console.error("Di cuál: esme-movil revocar <id|nombre>"); return 2; }
      const t = almacen.revocar(sub);
      if (!t) { console.error(`No hay ningún teléfono «${sub}».`); return 1; }
      console.log(`Revocado: ${t.nombre}. Ya no puede conectarse.`);
      return 0;
    }
    case "carpetas": {
      if (!sub) { const l = almacen.carpetas(); if (!l.length) console.log("No hay carpetas permitidas para el móvil."); for (const c of l) console.log(c); return 0; }
      if (!arg) { console.error("Falta la ruta."); return 2; }
      if (sub === "permitir") { try { console.log(`Permitida: ${almacen.permitirCarpeta(arg)}`); return 0; } catch (e) { console.error((e as Error).message); return 1; } }
      if (sub === "quitar") { console.log(almacen.quitarCarpeta(arg) ? "Quitada." : "Esa carpeta no estaba permitida."); return 0; }
      console.error(AYUDA);
      return 2;
    }
    default: console.error(AYUDA); return 2;
  }
}

main().then((c) => process.exit(c), (e: unknown) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
