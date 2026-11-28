// El resumen del recibo en frases llanas, para quien no programa: sin «listón», «roturas vivas», «equivalentes» ni «intervalo».
// Sale solo de los datos del recibo (nada escrito a mano): si un dato falta, la frase lo dice.
import { duracion, dinero, kDeN, porcentaje } from "./formato.js";
import type { ReciboSinHuella } from "./recibo.js";
import { esSinDato } from "./tipos.js";

const nombreDe = (m: string | null): string => (m === null ? "ninguna IA" : m.startsWith("claude-code/") ? `Claude ${m.slice("claude-code/".length).replace(/^./, (c) => c.toUpperCase())}` : m);

export function resumenEnLlano(r: Omit<ReciboSinHuella, "resumenEnLlano">): string[] {
  const l: string[] = [];
  const f = esSinDato(r.comprobacion.fuerza) ? undefined : r.comprobacion.fuerza;
  const intacta = r.comprobacion.integridad.carpetaIntacta;
  l.push(`Pediste: «${r.objetivo.texto}». ${nombreDe(r.reparto.elegida)} lo trabajó en una copia aparte; ${intacta === true ? "tu carpeta no cambió" : intacta === false ? "tu carpeta CAMBIÓ mientras tanto (mira el recibo)" : "no se pudo comprobar si tu carpeta cambió"}.`);

  const p = r.comprobacion.pruebas;
  l.push(p.veredicto === "comprobado"
    ? `Las pruebas del proyecto pasan${p.excluidas.length > 0 ? `, salvo ${p.excluidas.length} ${p.excluidas.length === 1 ? "archivo de prueba que no cabe" : "archivos de prueba que no caben"} en esa comprobación y que Esme no corrió` : ""}.`
    : p.veredicto === "no-paso" ? `Las pruebas del proyecto NO pasan: ${p.resumen}` : `No hubo con qué comprobar: ${p.resumen}`);

  if (f) {
    const fuera = esSinDato(f.fueraDeMuestra) ? undefined : f.fueraDeMuestra;
    const suma = (a: readonly { atrapadas: number; juzgadas: number }[]) => ({ k: a.reduce((n, x) => n + x.atrapadas, 0), n: a.reduce((n, x) => n + x.juzgadas, 0) });
    const dentro = suma(f.despues.bruta);
    l.push("¿Valen algo esas pruebas? Para saberlo, Esme estropeó el código a propósito, cambiando una línea cada vez, y miró si alguna prueba se quejaba. Si ninguna se queja, esa línea podría romperse sin que nadie se enterara.");
    l.push(`Con los estropicios que la IA conocía (se los enseñó Esme), las pruebas se quejaron en ${dentro.n > 0 ? kDeN(dentro.k, dentro.n) : "ninguno"}. Eso no basta: la IA pudo escribir pruebas hechas a la medida de esos estropicios.`);
    if (fuera) {
      const d = suma(fuera.despues.archivos);
      const a = esSinDato(fuera.antes) ? undefined : suma(fuera.antes.archivos);
      const llega = fuera.despues.veredicto.global === "llega" || fuera.despues.veredicto.global === "llega-sin-margen";
      l.push(`Con estropicios que la IA NO conocía, las pruebas se quejaron en ${d.n > 0 ? `${kDeN(d.k, d.n)} (${porcentaje(d.k / d.n)})` : "ninguno"}${a && a.n > 0 ? `; antes del trabajo, en ${kDeN(a.k, a.n)} (${porcentaje(a.k / a.n)})` : ""}. El mínimo que pide Esme es ${porcentaje(f.liston)}: ${llega ? "se llega" : "NO se llega"}${fuera.despues.veredicto.global === "llega-sin-margen" ? ", pero con pocas pruebas para estar seguros" : ""}.`);
    } else l.push(`No se pudo medir con estropicios que la IA no conocía (${f.fueraDeMuestra && esSinDato(f.fueraDeMuestra) ? f.fueraDeMuestra.motivo : "sin dato"}): sin eso no se puede decir que las pruebas valgan.`);
    const aislado = (f.mediciones.find((m) => m.conjunto === "reservada") ?? f.mediciones[0])?.aislamiento; // la de fuera de muestra es la que decide
    if (aislado) l.push(aislado.aislado ? "El código que se probó y se estropeó corrió dentro de un aislamiento: sin red, sin tu carpeta personal y con pocas variables de tu entorno." : `OJO: el código que se probó NO corrió aislado (${aislado.motivo ?? "sin motivo"}): corrió con tus permisos.`);
  } else l.push(`No hay medida de la fuerza de las pruebas: ${esSinDato(r.comprobacion.fuerza) ? r.comprobacion.fuerza.motivo : "sin dato"}`);

  const lec = r.lector;
  const sinContestar = lec.objeciones.filter((o) => o.estado === "sin-contestar").length;
  l.push(lec.ejecutado
    ? `Otra IA (${nombreDe(lec.modelo)}, ${lec.mismaCasa ? "de la misma casa que la autora: no es del todo independiente" : "de otra casa"}) leyó el cambio con el código delante: ${lec.objeciones.length === 0 ? "no puso objeciones" : `${lec.objeciones.length} ${lec.objeciones.length === 1 ? "objeción" : "objeciones"}, ${sinContestar === 0 ? "todas contestadas" : `${sinContestar} sin contestar`}`}.`
    : `Ninguna otra IA leyó el cambio: ${lec.nota}`);

  l.push(`Costó ${dinero(r.totales.costeListaUSD)} a precio de lista (una estimación que Esme todavía no ha contrastado con lo que cobra cada proveedor; con una suscripción no pagas por tarea) y tardó ${duracion(r.totales.duracionMs)}.`);
  l.push(`En resumen: «${r.veredicto.titulo}». ${r.veredicto.nivel === "comprobado-con-fuerza" ? "Puedes aplicarlo si te fías de este recibo; si no, descártalo y tu carpeta sigue igual." : r.veredicto.nivel === "comprobado-verde-flojo" ? "Pasa las pruebas, pero algo de lo anterior no llega: lee por qué antes de aplicarlo." : "No lo apliques tal cual: no pasó."}`);
  return l;
}
