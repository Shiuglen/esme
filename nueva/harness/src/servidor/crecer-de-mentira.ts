// «Esme crece sola» con piezas de MENTIRA, para la cara y las pruebas del servidor: catálogo pequeño de mentira, paquetes locales, un modelo falso de
// roles (buscar, ordenar, escribir) y otro de tarea. Sin red y sin clave. Solo sabe las peticiones de la demostración (ventas, líneas por extensión);
// ante otra, busca, no encuentra nada que mejore y lo dice («nada»), sin dejar rastro. Lo que cuenta, los eventos, es el flujo real.
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { crecer, creadorConModelo, ordenadorConModelo, palabrasConModelo, type EventoCrecer, type ResultadoCrecer } from "../crece/index.js";
import { crearCatalogoFalso } from "../falsos/tienda-falsa.js";
import { crearPaqueteCsvFalso, filasCrece, proveedorRolesFalso, proveedorTareaFalso } from "../falsos/crece-falso.js";
import { Catalogo, InstaladorLocal, Tienda, obligatorios } from "../tienda/index.js";
import type { ConfigServidor } from "./servidor.js";

export function crecerDeMentira(datos: string): { crecerSola: NonNullable<ConfigServidor["crecerSola"]>; cerrar(): void } {
  const base = path.join(datos, "crecer-de-mentira");
  const raiz = path.join(base, "raiz");
  const home = path.join(base, "home");
  mkdirSync(raiz, { recursive: true }); mkdirSync(home, { recursive: true });
  // El catálogo de ensayo se rehace en cada arranque: si quedara el de la vez anterior, crear sus tablas fallaría y la app no volvería a abrir.
  for (const resto of ["catalogo.db", "catalogo.db-wal", "catalogo.db-shm", "catalogo.db-journal"]) rmSync(path.join(base, resto), { force: true });
  crearCatalogoFalso(path.join(base, "catalogo.db"), filasCrece());
  const catalogo = new Catalogo(path.join(base, "catalogo.db"));
  const paquetes = Object.fromEntries(["@falso/csv", "@falso/hora", "@falso/fechas"].map((n) => [n, crearPaqueteCsvFalso(path.join(base, `p-${n.split("/")[1]}`), n)]));
  const tienda = new Tienda({ raiz, catalogo, instalador: new InstaladorLocal(paquetes), home });
  const roles = proveedorRolesFalso();
  const crecerSola: NonNullable<ConfigServidor["crecerSola"]> = async function* ({ peticion, carpeta, licencia, senal }) {
    const g = crecer({
      peticion, carpeta, raiz, catalogo, tienda, home, senal,
      roles: { palabras: palabrasConModelo(roles, "falso-1"), ordenar: ordenadorConModelo(roles, "falso-1"), crear: creadorConModelo(roles, "falso-1") },
      tarea: { proveedor: proveedorTareaFalso(), modelo: "falso-1" },
      conceder: async (m) => obligatorios(m),
      ...(licencia ? { licencia } : {}),
    });
    let x = await g.next();
    while (!x.done) { yield x.value as EventoCrecer; x = await g.next(); }
    return x.value as ResultadoCrecer;
  };
  return { crecerSola, cerrar: () => catalogo.cerrar() };
}
