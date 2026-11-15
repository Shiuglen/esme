// Proceso hijo de prueba: crea una sesión en disco, escribe en ella y termina (para comprobar que sobrevive).
import { SesionEnDisco } from "../../src/sesiones/index.js";

const [dir, id] = process.argv.slice(2) as [string, string];
const s = SesionEnDisco.crear(dir, { id, origen: "/algun/sitio" });
s.anadir({ tipo: "mensaje", mensaje: { rol: "usuario", texto: "hola desde otro proceso" } });
const p = s.marcarPunto("p1");
s.anadir({ tipo: "mensaje", mensaje: { rol: "asistente", texto: "respuesta", llamadas: [] } });
s.volverA(p);
console.log(JSON.stringify({ hoja: s.hoja(), punto: p }));
