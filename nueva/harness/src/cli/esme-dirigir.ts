// esme-dirigir: da un objetivo sobre una carpeta y Esme hace el resto: elige la IA, trabaja en una copia aislada, comprueba CON FUERZA,
// pide refuerzo si el verde es flojo, hace leer el cambio a otra IA y deja un recibo completo (JSON, página, .diff, SARIF, in-toto y A2UI). NO aplica nada.
//   esme-dirigir --carpeta <ruta> --objetivo "…" [--clase reforzar|cambiar] [--archivo <ruta>]… [--liston 80] [--intentos 3]
//                [--modelo auto|<id>] [--mente-url <url>] [--salida <carpeta>] [--datos <ruta>]
//   esme-dirigir aplicar|descartar|reforzar|otra|verificar <id> [--datos <ruta>]
//   esme-dirigir diagnosticar-nodo <usuario@host> [--puerto P] [--identidad ruta]
//   esme-dirigir ensayar <recibos-base-dir-o-json> <recibos-candidato-dir-o-json>
import "../adaptadores/pi/sin-telemetria.js";
import { chmod, mkdtemp, readFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { dirigir, ErrorDirigir, type OpcionesDirigir, type ResultadoDirigir } from "../dirigir/bucle.js";
import { cargarClaves } from "../dirigir/claves.js";
import { deducirClase } from "../dirigir/clase.js";
import { aplicarRecibo, descartarRecibo, localizarRecibo, otraIA, reforzarRecibo } from "../dirigir/decidir.js";
import { dinero, duracion, kDeN, porcentaje } from "../dirigir/formato.js";
import {
  cargarRecibosDesdeRuta, formatearDiagnosticoNodo, formatearVeredictoEnsayo, parsearDestinoSsh, validarUrlMente,
} from "../dirigir/herramientas-cli.js";
import { esSinDato } from "../dirigir/tipos.js";
import { verificarRecibo } from "../dirigir/recibo.js";
import { evaluarEnsayoRecibos, type CriterioExitoRecibo, type TipoCandidatoEnsayo } from "../ensayo/index.js";
import { diagnosticarNodo, ErrorSeguridadSsh, TransporteSsh, type PoliticaHostKey } from "../remoto/index.js";
import { fabricaPorDefecto } from "../servidor/index.js";

const TIPOS_CANDIDATO_ENSAYO: readonly TipoCandidatoEnsayo[] = [
  "regla-reparto", "prompt", "modelo", "skill", "extension-tienda", "politica", "otro",
];

const AYUDA = `Uso: esme-dirigir --carpeta <ruta> --objetivo "…" [opciones]
     esme-dirigir aplicar|descartar|reforzar|otra|verificar <id> [--datos <ruta>]
     esme-dirigir diagnosticar-nodo <usuario@host> [--puerto <P>] [--identidad <ruta>]
     esme-dirigir ensayar <base-dir-o-json> <candidato-dir-o-json> [--nombre <n>] [--tipo <t>] [--minimo-tareas <n>]

Da un objetivo sobre una carpeta. Esme elige la IA y deja escrito por qué, trabaja en una copia aislada, comprueba con fuerza (pruebas, fuerza del
verde, un lector independiente, nada fuera de la copia) y deja un recibo completo. No aplica nada: el cambio queda pendiente de que lo decidas.

  --carpeta <ruta>      la carpeta del proyecto (solo se lee; el trabajo se hace en una copia).
  --objetivo "…"        lo que quieres, en una frase.
  --clase               reforzar (subir la fuerza de las pruebas: la IA solo puede añadir pruebas) o cambiar (un cambio de código pedido en una frase).
                        Si no la pones, se deduce del objetivo y se dice.
  --archivo <ruta>      archivo fuente que nombra el objetivo (se puede repetir). En «reforzar» hace falta (o nombrarlo en la frase).
  --liston 80           el listón de la fuerza del verde, en tanto por ciento (80 por defecto).
  --intentos 3          rondas de refuerzo por IA (3 por defecto).
  --plazo-prueba <s>    segundos que se da a CADA ejecución de pruebas (por defecto 180 en la base y 120 al medir la fuerza; entre 10 y 3600). Súbelo si la base de la medición «pasa del plazo».
  --orden-fuerza "<orden>"  con qué orden de pruebas se mide la fuerza (por defecto, las pruebas relacionadas con cada archivo). Acota lo que se mide: puede quedarse corta, nunca pasarse.
  --medir-sin-aislar    mide sin el aislamiento del sistema (por defecto, el código que se mide corre en bwrap: sin red y con HOME vacío). Solo para proyectos cuyas pruebas prueban un aislamiento o lanzan procesos; siguen el HOME vacío y el entorno en lista blanca, y el recibo lo dice.
  --medir-con-hogar-real  mide con tu HOME real en vez de uno vacío. Solo para proyectos cuyas pruebas dependen de él: el código roto a propósito podría leer o escribir ahí. El recibo lo dice.
  --paralelo <n>        copias que miden a la vez (4 por defecto; 1 a 16). Baja si la máquina se satura y salen roturas «sin juzgar».
  --modelo auto|<id>    auto elige la IA con la regla de Esme (Haiku por tu suscripción; sube solo si no llega). Un id (p. ej. claude-code/sonnet) lo fuerza.
  --mente-url <url>     URL HTTP de Mente Viva (\`daimon serve\`; por defecto $ESME_MENTE_URL). Si no responde, degrada limpio sin fallar.
  --salida <carpeta>    dónde dejar recibo.json, recibo.html, cambio.diff y recibo.a2ui.json (por defecto, <datos>/dirigir/<id>).
  --datos <ruta>        carpeta de datos (copias, sesiones, recibos). Por defecto $ESME_DATOS o ~/.local/share/esme-harness.
  --falso               admite los modelos de ensayo (falso:*): sin red ni clave.
Subórdenes:
  aplicar <id>                   lleva el cambio a tu carpeta.
  descartar <id>                 borra la copia; tu carpeta no se toca.
  reforzar <id>                  otra vuelta de refuerzo sobre la misma copia (recibo nuevo).
  otra <id>                      que lo intente la siguiente IA, desde cero en otra copia (recibo nuevo).
  verificar <id>                 comprueba que el recibo es el que se selló (esquema y huella).
  diagnosticar-nodo <u@host>     audita seguridad SSH (solo llave), recursos y aislamiento de un nodo remoto.
  ensayar <base> <candidato>     evalúa recibos base frente a candidato («Nada cambia sin ensayo»).
Las claves de proveedores (para un lector gratis de OpenRouter) se leen de <datos>/claves.env si existe, o del entorno.`;

function cierre(r: ResultadoDirigir): { lineas: string[]; codigo: number } {
  const rec = r.recibo;
  const f = rec.comprobacion.fuerza;
  const verde = esSinDato(f) ? "sin dato" : (() => {
    const suma = (a: readonly { atrapadas: number; juzgadas: number }[]) => ({ k: a.reduce((n, x) => n + x.atrapadas, 0), n: a.reduce((n, x) => n + x.juzgadas, 0) });
    const d = suma(f.despues.bruta);
    const a = esSinDato(f.antes) ? undefined : suma(f.antes.archivos);
    const p = (x: { k: number; n: number }) => (x.n === 0 ? "sin dato" : porcentaje(x.k / x.n));
    return `${a ? `${p(a)} (${kDeN(a.k, a.n)}) → ` : ""}${p(d)} (${kDeN(d.k, d.n)})${f.despues.ajustada.some((x) => (x.equivalentes ?? 0) > 0) ? `; sin contar las equivalentes ${p(suma(f.despues.ajustada))}` : ""}`;
  })();
  const lineas = [
    "",
    `${rec.veredicto.titulo.toUpperCase()}${rec.veredicto.margen === "sin-margen" ? " (sin margen estadístico: pocas roturas)" : ""}`,
    ...rec.veredicto.razones.filter((x) => x.cumple !== true).map((x) => `  · ${x.texto}`),
    ...(esSinDato(f) ? [] : [`El verde: ${esSinDato(f.fueraDeMuestra) ? `no se midió fuera de muestra (${f.fueraDeMuestra.motivo}); dentro de muestra ${verde}` : `${(() => { const k = f.fueraDeMuestra.despues.archivos.reduce((n, x) => n + x.atrapadas, 0), n = f.fueraDeMuestra.despues.archivos.reduce((n, x) => n + x.juzgadas, 0); return n === 0 ? "sin dato" : `${porcentaje(k / n)} (${kDeN(k, n)})`; })()} FUERA de muestra, que es lo que decide; dentro de muestra ${verde}`}.`]),
    ...(esSinDato(f) ? [`El verde: ${verde}.`] : []),
    `Coste: ${dinero(rec.totales.costePagadoUSD)} pagado (${dinero(rec.totales.costeListaUSD)} a precio de lista) · Tiempo: ${duracion(rec.totales.duracionMs)} · IA: ${rec.reparto.elegida ?? "ninguna"}`,
    `Recibo: ${r.rutas.html}`,
    `        ${r.rutas.json}`,
    `No apliqué nada. Decide con: esme-dirigir aplicar ${rec.id} | descartar | reforzar | otra`,
  ];
  return { lineas, codigo: rec.veredicto.nivel === "comprobado-con-fuerza" ? 0 : rec.veredicto.nivel === "comprobado-verde-flojo" ? 1 : 3 };
}

async function main(): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        carpeta: { type: "string" }, objetivo: { type: "string" }, clase: { type: "string" }, archivo: { type: "string", multiple: true }, liston: { type: "string" }, intentos: { type: "string" },
        modelo: { type: "string" }, "plazo-prueba": { type: "string" }, "orden-fuerza": { type: "string" }, paralelo: { type: "string" }, "medir-sin-aislar": { type: "boolean", default: false }, "medir-con-hogar-real": { type: "boolean", default: false }, salida: { type: "string" }, datos: { type: "string" }, falso: { type: "boolean", default: false }, ayuda: { type: "boolean", default: false },
        "mente-url": { type: "string" },
        puerto: { type: "string" }, identidad: { type: "string" }, "known-hosts": { type: "string" }, "politica-host-key": { type: "string" },
        nombre: { type: "string" }, tipo: { type: "string" }, "minimo-tareas": { type: "string" }, criterio: { type: "string" },
        json: { type: "boolean", default: false },
      },
    });
    if (values.ayuda) { console.log(AYUDA); return 0; }
    const verbo = positionals[0];
    if (verbo === "diagnosticar-nodo") {
      if (positionals.length > 2) {
        console.error("Demasiados argumentos: esme-dirigir diagnosticar-nodo <usuario@host> [--puerto <P>] [--identidad <ruta>]");
        return 2;
      }
      const destino = positionals[1];
      if (!destino) { console.error("Falta el destino: esme-dirigir diagnosticar-nodo <usuario@host> [--puerto <P>] [--identidad <ruta>]"); return 2; }
      const { usuario, host } = parsearDestinoSsh(destino);
      let puerto: number | undefined;
      if (values.puerto !== undefined) {
        if (!/^\d+$/.test(values.puerto)) { console.error("--puerto debe ser un entero entre 1 y 65535."); return 2; }
        puerto = Number(values.puerto);
        if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) { console.error("--puerto debe ser un entero entre 1 y 65535."); return 2; }
      }
      if (values.identidad !== undefined && values.identidad.trim() === "") { console.error("--identidad no puede estar vacía."); return 2; }
      if (values["known-hosts"] !== undefined && values["known-hosts"].trim() === "") { console.error("--known-hosts no puede estar vacía."); return 2; }
      let politicaHostKey: PoliticaHostKey | undefined;
      if (values["politica-host-key"] !== undefined) {
        if (values["politica-host-key"] !== "yes" && values["politica-host-key"] !== "accept-new") {
          console.error("--politica-host-key solo admite «yes» o «accept-new».");
          return 2;
        }
        politicaHostKey = values["politica-host-key"];
      }
      const dirControl = await mkdtemp(path.join(tmpdir(), "esme-diag-"));
      await chmod(dirControl, 0o700);
      const ctrl = new AbortController();
      const abortar = () => ctrl.abort();
      process.once("SIGINT", abortar);
      process.once("SIGTERM", abortar);
      try {
        const transporte = new TransporteSsh({
          usuario,
          host,
          ...(puerto !== undefined ? { puerto } : {}),
          ...(values.identidad ? { llavePrivada: values.identidad } : {}),
          ...(values["known-hosts"] ? { knownHosts: values["known-hosts"] } : {}),
          ...(politicaHostKey ? { politicaHostKey } : {}),
          directorioControl: dirControl,
          persistenciaControlSeg: 0,
        });
        const diag = await diagnosticarNodo(transporte, { senal: ctrl.signal });
        if (values.json) {
          console.log(JSON.stringify(diag, null, 2));
        } else {
          for (const l of formatearDiagnosticoNodo(diag)) console.log(l);
        }
        return diag.ok ? 0 : 3;
      } finally {
        process.off("SIGINT", abortar);
        process.off("SIGTERM", abortar);
        await rm(dirControl, { recursive: true, force: true }).catch(() => undefined);
      }
    }

    if (verbo === "ensayar") {
      if (positionals.length > 3) {
        console.error("Demasiados argumentos: esme-dirigir ensayar <recibos-base-dir-o-json> <recibos-candidato-dir-o-json>");
        return 2;
      }
      const baseRef = positionals[1];
      const candRef = positionals[2];
      if (!baseRef || !candRef) {
        console.error("Faltan las rutas de recibos: esme-dirigir ensayar <recibos-base-dir-o-json> <recibos-candidato-dir-o-json>");
        return 2;
      }
      const tipo = (values.tipo ?? "otro") as TipoCandidatoEnsayo;
      if (!TIPOS_CANDIDATO_ENSAYO.includes(tipo)) {
        console.error(`--tipo inválido («${String(values.tipo)}»): usa ${TIPOS_CANDIDATO_ENSAYO.join(", ")}.`);
        return 2;
      }
      const criterio = (values.criterio ?? "comprobado-con-fuerza") as CriterioExitoRecibo;
      if (criterio !== "comprobado-con-fuerza" && criterio !== "pruebas-comprobadas") {
        console.error("--criterio debe ser «comprobado-con-fuerza» o «pruebas-comprobadas».");
        return 2;
      }
      let minimoTareas: number | undefined;
      if (values["minimo-tareas"] !== undefined) {
        if (!/^\d+$/.test(values["minimo-tareas"]) || Number(values["minimo-tareas"]) < 1) {
          console.error("--minimo-tareas debe ser un entero positivo.");
          return 2;
        }
        minimoTareas = Number(values["minimo-tareas"]);
      }
      const recibosBase = await cargarRecibosDesdeRuta(baseRef);
      const recibosCandidato = await cargarRecibosDesdeRuta(candRef);
      let veredicto;
      try {
        veredicto = evaluarEnsayoRecibos(
          { tipo, nombre: values.nombre?.trim() || path.basename(path.resolve(candRef)) },
          recibosBase,
          recibosCandidato,
          {
            criterioExito: criterio,
            ...(minimoTareas !== undefined ? { politica: { minimoTareas } } : {}),
          },
        );
      } catch (err) {
        throw new ErrorDirigir(`Entrada de ensayo no válida: ${(err as Error).message}`, "uso");
      }
      if (values.json) {
        console.log(JSON.stringify(veredicto, null, 2));
      } else {
        for (const l of formatearVeredictoEnsayo(veredicto)) console.log(l);
      }
      return veredicto.veredicto === "promover" ? 0 : veredicto.veredicto === "muestra-insuficiente" ? 1 : 3;
    }

    const datosExplicitos = values.datos !== undefined || process.env["ESME_DATOS"] !== undefined;
    const datos = path.resolve(values.datos ?? process.env["ESME_DATOS"] ?? path.join(homedir(), ".local", "share", "esme-harness"));
    const cargadas = await cargarClaves(datos);
    void cargadas;
    const fabrica = fabricaPorDefecto({ falso: values.falso, claudeCode: {}, opencode: values.falso ? false : {} });
    const decir = (l: string) => console.log(l);
    const hayClaveOpenRouter = Boolean(process.env["OPENROUTER_API_KEY"]);
    const menteUrl = values["mente-url"] !== undefined
      ? validarUrlMente(values["mente-url"])
      : process.env["ESME_MENTE_URL"] !== undefined && process.env["ESME_MENTE_URL"].trim() !== ""
        ? validarUrlMente(process.env["ESME_MENTE_URL"])
        : undefined;
    const menteOpt = menteUrl
      ? { url: menteUrl, ...(process.env["ESME_MENTE_TOKEN"] ? { token: process.env["ESME_MENTE_TOKEN"] } : {}) }
      : undefined;

    const SUBORDENES = ["aplicar", "descartar", "reforzar", "otra", "verificar"];
    if (verbo !== undefined && SUBORDENES.includes(verbo)) {
      const ref = positionals[1];
      if (!ref) { console.error(`Falta el identificador del recibo: esme-dirigir ${verbo} <id>`); return 2; }
      if (verbo === "verificar") {
        const { recibo, archivo } = await localizarRecibo(datos, ref).catch(async (e: unknown) => {
          if (e instanceof ErrorDirigir && /huella/.test(e.message)) { console.error(e.message); throw e; }
          throw e;
        });
        const v = verificarRecibo(JSON.parse(await readFile(archivo, "utf8")));
        console.log(`Recibo ${recibo.id}: forma válida, huella ${v.huellaCoincide ? "correcta" : "NO coincide"} (${recibo.huella.valor}).`);
        return v.valido ? 0 : 1;
      }
      if (verbo === "aplicar") {
        const r = await aplicarRecibo({ datos, ref, fabrica });
        console.log(`Aplicado a ${r.carpeta}: ${r.aplicados.length} archivo(s).`);
        for (const d of r.aplicados) console.log(`  ${d.tipo} ${d.ruta}`);
        return 0;
      }
      if (verbo === "descartar") { const r = await descartarRecibo({ datos, ref, fabrica }); console.log(`Copia descartada; ${r.carpeta} no se tocó.`); return 0; }
      const comun = { datos, datosExplicitos, fabrica, hayClaveOpenRouter, alProgreso: decir, ...(menteOpt ? { mente: menteOpt } : {}), ...(values["plazo-prueba"] ? { plazoPruebaMs: Number(values["plazo-prueba"]) * 1000 } : {}), ...(values.paralelo ? { paralelo: Number(values.paralelo) } : {}), ...(values["medir-sin-aislar"] ? { medirSinAislar: true } : {}), ...(values["medir-con-hogar-real"] ? { medirConHogarReal: true } : {}), ...(values["orden-fuerza"] ? { ordenFuerza: values["orden-fuerza"] } : {}), ...(values.intentos ? { intentos: Number(values.intentos) } : {}), ...(values.modelo ? { modelo: values.modelo } : {}), ...(values.salida ? { salida: values.salida } : {}) };
      const r = verbo === "reforzar" ? await reforzarRecibo({ ...comun, ref }) : await otraIA({ ...comun, ref });
      const c = cierre(r);
      for (const l of c.lineas) console.log(l);
      return c.codigo;
    }

    if (!values.carpeta || !values.objetivo) { console.log(AYUDA); return 2; }
    const clase = (values.clase ?? deducirClase(values.objetivo)) as "reforzar" | "cambiar";
    if (clase !== "reforzar" && clase !== "cambiar") { console.error("--clase debe ser «reforzar» o «cambiar»."); return 2; }
    const liston = values.liston !== undefined ? Number(values.liston) : undefined;
    if (liston !== undefined && (!Number.isFinite(liston) || liston <= 0 || liston > 100)) { console.error("--liston es un tanto por ciento entre 1 y 100."); return 2; }
    const intentos = values.intentos !== undefined ? Number(values.intentos) : undefined;
    if (intentos !== undefined && (!Number.isInteger(intentos) || intentos < 0 || intentos > 10)) { console.error("--intentos es un número entero entre 0 y 10."); return 2; }
    const plazoSeg = values["plazo-prueba"] !== undefined ? Number(values["plazo-prueba"]) : undefined;
    if (plazoSeg !== undefined && (!Number.isFinite(plazoSeg) || plazoSeg < 10 || plazoSeg > 3600)) { console.error("--plazo-prueba son segundos, entre 10 y 3600."); return 2; }
    const paralelo = values.paralelo !== undefined ? Number(values.paralelo) : undefined;
    if (paralelo !== undefined && (!Number.isInteger(paralelo) || paralelo < 1 || paralelo > 16)) { console.error("--paralelo es un número entero entre 1 y 16."); return 2; }
    if (values["orden-fuerza"] !== undefined && values["orden-fuerza"].trim() === "") { console.error("--orden-fuerza no puede estar vacía."); return 2; }
    const o: OpcionesDirigir = {
      carpeta: values.carpeta, objetivo: values.objetivo, clase, ...(values.archivo ? { archivos: values.archivo } : {}),
      ...(liston !== undefined ? { liston: liston > 1 ? liston / 100 : liston } : {}), ...(intentos !== undefined ? { intentos } : {}), ...(plazoSeg !== undefined ? { plazoPruebaMs: plazoSeg * 1000 } : {}), ...(paralelo !== undefined ? { paralelo } : {}), ...(values["orden-fuerza"] ? { ordenFuerza: values["orden-fuerza"] } : {}), ...(values["medir-sin-aislar"] ? { medirSinAislar: true } : {}), ...(values["medir-con-hogar-real"] ? { medirConHogarReal: true } : {}),
      ...(menteOpt ? { mente: menteOpt } : {}),
      modelo: values.modelo ?? "auto", ...(values.salida ? { salida: values.salida } : {}), datos, datosExplicitos, fabrica, hayClaveOpenRouter, alProgreso: decir,
    };
    if (values.clase === undefined) decir(`Lo entiendo como «${clase}» (${clase === "reforzar" ? "subir la fuerza de las pruebas" : "un cambio de código"}); usa --clase para fijarlo.`);
    const ctrl = new AbortController();
    const cortar = () => { console.error("\nCancelando: dejo la copia como está y tu carpeta no se toca…"); ctrl.abort(); };
    process.once("SIGINT", cortar);
    process.once("SIGTERM", cortar);
    const r = await dirigir({ ...o, senal: ctrl.signal });
    const c = cierre(r);
    for (const l of c.lineas) console.log(l);
    return c.codigo;
  } catch (e) {
    if (e instanceof ErrorDirigir) {
      console.error(e.message);
      return e.codigo === "ya-llega" ? 0 : 2;
    }
    if (e instanceof ErrorSeguridadSsh) {
      console.error(`Seguridad SSH (${e.codigo}): ${e.message}`);
      return 2;
    }
    if (typeof (e as { code?: unknown })?.code === "string" && (e as { code: string }).code.startsWith("ERR_PARSE_ARGS_")) {
      console.error(`Argumento no válido: ${(e as Error).message}`);
      return 2;
    }
    console.error(`Error: ${(e as Error).message}`);
    return 1;
  }
}

main().then((c) => process.exit(c), (e: unknown) => { console.error(`Error: ${(e as Error).message}`); process.exit(1); });

