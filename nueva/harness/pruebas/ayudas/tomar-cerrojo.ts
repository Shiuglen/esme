// Proceso hijo de prueba: intenta abrir una sesión para escribir. Imprime GANE o OCUPADO:<pid del dueño> y, si ganó, sostiene el
// cerrojo hasta que el padre cierra su entrada estándar (o lo mata).
import { CerrojoOcupado, SesionEnDisco } from "../../src/sesiones/index.js";

const [dir, id] = process.argv.slice(2) as [string, string];
try {
  SesionEnDisco.abrir(dir, id, { cerrojo: true });
  console.log("GANE");
} catch (e) {
  console.log(e instanceof CerrojoOcupado ? `OCUPADO:${e.dueno?.pid ?? "?"}` : `ERROR:${(e as Error).message}`);
  process.exit(0);
}
process.stdin.resume();
process.stdin.on("end", () => process.exit(0));
