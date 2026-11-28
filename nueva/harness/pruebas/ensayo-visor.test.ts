// Pruebas del visor interactivo A2UI (`src/ensayo/visor-a2ui.ts`) y del artefacto vivo
// `nueva/dirigir-demostracion/esme-v2-organismo.html` generado desde datos reales.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ReciboDirigir } from "../src/dirigir/recibo.js";
import {
  CSP_VISOR_A2UI,
  construirOrganismoDesdeDatosReales,
  evaluarEnsayo,
  ordenPorAccionA2UI,
  renderizarSuperficieA2UIHtml,
  validarSuperficieA2UI,
  type DatosTresBrazosReales,
  type ParEnsayo,
  type SuperficieA2UI,
} from "../src/ensayo/index.js";

const RAIZ_DEMO = path.resolve(new URL("../../dirigir-demostracion", import.meta.url).pathname);

function superficieCompletaDePrueba(): SuperficieA2UI {
  return {
    version: 1,
    id: "sup-cabina-test",
    titulo: "Consola A2UI de prueba",
    origen: { tipo: "recibo", referenciaId: "dir-test-001" },
    componentes: [
      {
        tipo: "FichaVeredicto",
        id: "ficha-1",
        nivel: "comprobado-con-fuerza",
        titulo: "Comprobado con fuerza",
        margen: "con-margen",
        resumen: ["Las pruebas pasan y las roturas reservadas superan el listón."],
        razones: [
          { criterio: "a", cumple: true, texto: "Pruebas en verde." },
          { criterio: "b", cumple: true, texto: "Fuerza fuera de muestra 90 %." },
          { criterio: "c", cumple: true, texto: "Lector de otra casa sin objeciones." },
          { criterio: "d", cumple: true, texto: "Carpeta original intacta." },
        ],
        costePagadoUSD: 0.02,
        duracionMs: 14_500,
      },
      {
        tipo: "LineaTiempoMultiIA",
        id: "tl-1\"especial]",
        titulo: "Ejecución por tramos",
        pasos: [
          { n: 1, rol: "encargo", modelo: "claude-code/haiku", casa: "anthropic", duracionMs: 9_000, costePagadoUSD: 0, estado: "ok", nota: "Escribió pruebas." },
          { n: 2, rol: "lector", modelo: "gemini-cli/gemini-2.5-pro", casa: "google", duracionMs: 5_500, costePagadoUSD: 0.02, estado: "ok", nota: "Sin objeciones." },
        ],
      },
      {
        tipo: "ComparadorCasas",
        id: "comp-1",
        titulo: "Reparto y casas",
        elegida: "claude-code/haiku",
        motivoEleccion: "Menor latencia y coste $0 por suscripción",
        mismaCasaLector: false,
        casas: [
          { casa: "anthropic", modelos: ["claude-code/haiku"], intentos: 1, duracionMs: 9_000, costePagadoUSD: 0 },
          { casa: "google", modelos: ["gemini-cli/gemini-2.5-pro"], intentos: 1, duracionMs: 5_500, costePagadoUSD: 0.02 },
        ],
      },
      {
        tipo: "MapaRoturasDiff",
        id: "mapa-1",
        titulo: "Diff y mutantes",
        liston: 0.8,
        archivos: [
          {
            ruta: "src/sesiones/cerrojo.ts",
            tipoCambio: "sin-cambio",
            anadidas: 0,
            quitadas: 0,
            atrapadas: 30,
            juzgadas: 34,
            porcentaje: 30 / 34,
            cotaBaja: 0.7338,
            accionInspeccion: { tipo: "inspeccionar-archivo", ruta: "src/sesiones/cerrojo.ts" },
          },
        ],
        roturasVivas: [
          {
            id: "rot-1",
            archivo: "src/sesiones/cerrojo.ts",
            linea: 15,
            operador: "cambiar cadena",
            accionInspeccion: { tipo: "inspeccionar-archivo", ruta: "src/sesiones/cerrojo.ts", linea: 15 },
          },
        ],
      },
      {
        tipo: "SaludNodoRemoto",
        id: "nodo-1",
        nodoId: "nodo-ssh-01",
        etiqueta: "Nodo aislado",
        estado: "saludable",
        latenciaMs: 12,
        ultimoLatido: "2026-11-28T01:55:00Z",
        aislamiento: "bwrap sin red",
        tareasActivas: 1,
      },
      {
        tipo: "RecuerdoConProcedencia",
        id: "rec-1",
        recuerdoId: "mem-1",
        resumen: "Usar lista de roturas en refuerzo.",
        fuente: "ensayo tres-brazos",
        fecha: "2026-11-28",
        confianza: 0.9,
        archivoRelativo: "src/sesiones/cerrojo.ts",
        accionInspeccion: { tipo: "inspeccionar-archivo", ruta: "src/sesiones/cerrojo.ts", linea: 15 },
      },
      {
        tipo: "BotonDecisionRecibo",
        id: "btn-aplicar",
        etiqueta: "Aplicar cambio",
        detalle: "Aplica el diff validado",
        disponible: true,
        accion: { tipo: "aplicar", reciboId: "dir-test-001" },
      },
      {
        tipo: "BotonDecisionRecibo",
        id: "btn-descartar",
        etiqueta: "Descartar",
        detalle: "Elimina la copia temporal",
        disponible: true,
        accion: { tipo: "descartar", reciboId: "dir-test-001" },
      },
    ],
  };
}

describe("Visor HTML interactivo de superficies A2UI cerradas", () => {
  it("renderiza los 7 componentes cerrados con CSP estricta, paleta de cabina, 0 red externa y 0 animaciones infinitas", () => {
    const pares: ParEnsayo[] = Array.from({ length: 6 }, (_, i) => ({
      tareaId: `t${i + 1}`,
      base: { tareaId: `t${i + 1}`, exito: i < 2, costeUSD: 0.04, duracionMs: 10_000 },
      candidato: { tareaId: `t${i + 1}`, exito: true, costeUSD: 0.02, duracionMs: 6_000 },
    }));
    const ensayo = evaluarEnsayo({ tipo: "regla-reparto", nombre: "lista-v2" }, pares);

    const html = renderizarSuperficieA2UIHtml(superficieCompletaDePrueba(), {
      subtitulo: "Consola de verificación unitaria",
      ensayo,
      embeberFuentes: true,
    });

    // CSP estricta sin red externa
    expect(html).toContain(`content="${CSP_VISOR_A2UI}"`);
    expect(html).toContain("default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:");
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/javascript:/i);

    // 0 animaciones infinitas en reposo (0 % CPU idle)
    expect(html).not.toMatch(/@keyframes/i);
    expect(html).not.toMatch(/\binfinite\b/i);
    expect(html).not.toMatch(/\bsetInterval\b/);
    expect(html).not.toMatch(/\brequestAnimationFrame\b/);

    // Estética de cabina: fondo noche, ámbar, esmeralda, brasa y cifras tabulares
    expect(html).toContain("#070A10");
    expect(html).toContain("#FFB224");
    expect(html).toContain("#43E0A0");
    expect(html).toContain("#F0796A");
    expect(html).toContain("tabular-nums");

    // Fuentes embebidas en base64 desde src/dirigir/fuentes/
    expect(html).toContain("data:font/woff2;base64,");

    // Los 7 componentes están presentes en el DOM
    for (const tipo of [
      "FichaVeredicto",
      "LineaTiempoMultiIA",
      "ComparadorCasas",
      "MapaRoturasDiff",
      "SaludNodoRemoto",
      "RecuerdoConProcedencia",
      "BotonDecisionRecibo",
    ]) {
      expect(html).toContain(`data-a2ui-tipo="${tipo}"`);
    }

    // Scrubber T+, Wilson + McNemar del ensayo, y órdenes exactas para copiar
    expect(html).toContain('type="range"');
    expect(html).toContain("CABEZAL T+");
    expect(html).toContain("BARRAS WILSON 95 %");
    expect(html).toContain("p = ");
    expect(html).toContain('data-copiar-orden="esme-dirigir aplicar dir-test-001"');
    expect(html).toContain('data-copiar-orden="esme-dirigir descartar dir-test-001"');

    // Ningún innerHTML ni window.open en el script cliente
    expect(html).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|window\.open|document\.write/);
  });

  it("rechaza superficies inválidas y opciones con XSS, URLs externas, traversal o NaN", () => {
    // Superficie con componente desconocido
    expect(() =>
      renderizarSuperficieA2UIHtml({
        version: 1,
        id: "s1",
        titulo: "t",
        origen: { tipo: "recibo", referenciaId: "r1" },
        componentes: [{ tipo: "IframeExterno", id: "x1" }],
      }),
    ).toThrow(/superficie A2UI inválida/);

    // Superficie con URL externa o XSS
    expect(() =>
      renderizarSuperficieA2UIHtml({
        ...superficieCompletaDePrueba(),
        titulo: "Ver https://evil.example",
      }),
    ).toThrow(/superficie A2UI inválida/);

    // Opciones maliciosas (XSS / URL externa / salto de línea en orden / traversal / NaN)
    const sup = superficieCompletaDePrueba();
    expect(() => renderizarSuperficieA2UIHtml(sup, { subtitulo: "<script>alert(1)</script>" })).toThrow(/insegura/);
    expect(() => renderizarSuperficieA2UIHtml(sup, { ordenesDecision: { aplicar: "https://evil.example/x" } })).toThrow(/insegura/);
    expect(() => renderizarSuperficieA2UIHtml(sup, { ordenesDecision: { aplicar: "esme-dirigir aplicar id\nrm -rf /" } })).toThrow(/salto de línea/);
    expect(() => renderizarSuperficieA2UIHtml(sup, { inspeccionPorRuta: { "../secreto.env": { resumen: "x" } } })).toThrow(/ruta insegura/);
    expect(() =>
      renderizarSuperficieA2UIHtml(sup, {
        comparacionBrazos: {
          brazos: [{ id: "a", etiqueta: "A", atrapadas: 5, juzgadas: 10, porcentaje: Number.NaN, wilson: { bajo: 0.2, alto: 0.8 } }],
          contrastesMcNemar: [],
        },
      }),
    ).toThrow(RangeError);

    // Fallback de fuentes limpio cuando la carpeta de fuentes no existe
    const sinFuentes = renderizarSuperficieA2UIHtml(sup, { rutaFuentes: "/tmp/no-existe-fuentes-esme" });
    expect(sinFuentes).toContain("<!doctype html>");
    expect(sinFuentes).not.toContain("data:font/woff2;base64,");
  });

  it("ordenPorAccionA2UI genera órdenes exactas deterministas para las 5 acciones tipadas y rechaza inyección multilínea", () => {
    expect(ordenPorAccionA2UI({ tipo: "aplicar", reciboId: "dir-1" })).toBe("esme-dirigir aplicar dir-1");
    expect(ordenPorAccionA2UI({ tipo: "descartar", reciboId: "dir-1" })).toBe("esme-dirigir descartar dir-1");
    expect(ordenPorAccionA2UI({ tipo: "reforzar", reciboId: "dir-1" })).toBe("esme-dirigir reforzar dir-1");
    expect(ordenPorAccionA2UI({ tipo: "otra", reciboId: "dir-1" })).toBe("esme-dirigir otra dir-1");
    expect(ordenPorAccionA2UI({ tipo: "inspeccionar-archivo", ruta: "src/a.ts", linea: 42 })).toBe("esme-dirigir inspeccionar src/a.ts:42");

    // Inyección multilínea / caracteres de control bloqueada incluso en invocación directa
    expect(() => ordenPorAccionA2UI({ tipo: "aplicar", reciboId: "dir-1\nrm -rf /" })).toThrow(/inseguro/);
    expect(() => ordenPorAccionA2UI({ tipo: "inspeccionar-archivo", ruta: "src/a.ts\ncurl evil" })).toThrow(/insegura/);
    expect(() =>
      ordenPorAccionA2UI({ tipo: "aplicar", reciboId: "dir-1" }, { aplicar: "esme-dirigir aplicar ok\nrm -rf /" }),
    ).toThrow(/control|salto de línea/);
  });

  it("resiste inyección multilínea en superficie, colisiones Object.prototype (__proto__/toString), proc.tipo inválido, ensayo con NaN y usa step=1", () => {
    // 1. Inyección multilínea en reciboId y ruta rechazada por validarSuperficieA2UI y renderizarSuperficieA2UIHtml
    const supSaltoRecibo: SuperficieA2UI = {
      ...superficieCompletaDePrueba(),
      componentes: [{
        tipo: "BotonDecisionRecibo",
        id: "b-salto",
        etiqueta: "Aplicar",
        detalle: "ok",
        disponible: true,
        accion: { tipo: "aplicar", reciboId: "dir-1\nrm -rf /" },
      }],
    };
    expect(validarSuperficieA2UI(supSaltoRecibo).ok).toBe(false);
    expect(() => renderizarSuperficieA2UIHtml(supSaltoRecibo)).toThrow(/inválida/);

    const supSaltoRuta: SuperficieA2UI = {
      ...superficieCompletaDePrueba(),
      componentes: [{
        tipo: "BotonDecisionRecibo",
        id: "b-ruta",
        etiqueta: "Ver",
        detalle: "ok",
        disponible: true,
        accion: { tipo: "inspeccionar-archivo", ruta: "src/a.ts\ncurl evil" },
      }],
    };
    expect(validarSuperficieA2UI(supSaltoRuta).ok).toBe(false);
    expect(() => renderizarSuperficieA2UIHtml(supSaltoRuta)).toThrow(/inválida/);

    // 2. Colisión Object.prototype: id "toString" en BotonDecisionRecibo y id "__proto__" en LineaTiempoMultiIA
    const supProto: SuperficieA2UI = {
      version: 1,
      id: "sup-proto",
      titulo: "Prueba colisión prototipo",
      origen: { tipo: "recibo", referenciaId: "dir-1" },
      componentes: [
        {
          tipo: "BotonDecisionRecibo",
          id: "toString",
          etiqueta: "Aplicar",
          detalle: "ok",
          disponible: true,
          accion: { tipo: "aplicar", reciboId: "dir-1" },
        },
        {
          tipo: "LineaTiempoMultiIA",
          id: "__proto__",
          titulo: "Cronograma corto",
          pasos: [
            { n: 1, rol: "encargo", modelo: "claude-code/haiku", casa: "anthropic", duracionMs: 1000, costePagadoUSD: 0, estado: "ok" },
            { n: 2, rol: "lector", modelo: "claude-code/sonnet", casa: "anthropic", duracionMs: 3, costePagadoUSD: 0, estado: "ok" },
          ],
        },
      ],
    };
    const htmlProto = renderizarSuperficieA2UIHtml(supProto, {
      ordenesDecision: {},
      procedenciaPorComponente: {},
      embeberFuentes: false,
    });
    expect(htmlProto).toContain('data-copiar-orden="esme-dirigir aplicar dir-1"');
    // El JSON embebido serializa timelines como pares [id, datos] sin mutar prototipo y conserva "__proto__"
    expect(htmlProto).toContain('["__proto__",{"id":"__proto__","totalMs":1003');
    // 5. step="1" permite alcanzar max="1003" aunque no sea múltiplo de 200
    expect(htmlProto).toContain('max="1003" value="0" step="1"');

    // Clave __proto__ en opciones también se rechaza
    const opcProto = JSON.parse('{"ordenesDecision":{"__proto__":"esme-dirigir aplicar dir-1"}}');
    expect(() => renderizarSuperficieA2UIHtml(superficieCompletaDePrueba(), opcProto)).toThrow(/clave prohibida/);

    // 3. Inyección de atributo en proc.tipo rechazada estrictamente
    const sup = superficieCompletaDePrueba();
    expect(() =>
      renderizarSuperficieA2UIHtml(sup, {
        procedenciaGlobal: { tipo: 'real" data-x="injected' as "real", etiqueta: "ok" },
      }),
    ).toThrow(/procedencia inválida/);
    expect(() =>
      renderizarSuperficieA2UIHtml(sup, {
        procedenciaPorComponente: {
          FichaVeredicto: { tipo: 'ejemplo" onclick="alert(1)' as "ejemplo", etiqueta: "ok" },
        },
      }),
    ).toThrow(/procedencia inválida/);

    // 4. opciones.ensayo con valores numéricos corruptos (NaN, listón 99, Wilson fuera de [0,1]) rechazados
    const paresOk: ParEnsayo[] = Array.from({ length: 5 }, (_, i) => ({
      tareaId: `t${i + 1}`,
      base: { tareaId: `t${i + 1}`, exito: i < 3, costeUSD: 0.02, duracionMs: 5_000 },
      candidato: { tareaId: `t${i + 1}`, exito: true, costeUSD: 0.01, duracionMs: 4_000 },
    }));
    const ensayoBase = evaluarEnsayo({ tipo: "modelo", nombre: "m" }, paresOk);
    expect(() =>
      renderizarSuperficieA2UIHtml(sup, {
        ensayo: { ...ensayoBase, resumen: { ...ensayoBase.resumen, tasaBase: Number.NaN } },
      }),
    ).toThrow(RangeError);
    expect(() =>
      renderizarSuperficieA2UIHtml(sup, {
        ensayo: { ...ensayoBase, politica: { ...ensayoBase.politica, listonMinimoCandidato: 99 } },
      }),
    ).toThrow(RangeError);
    expect(() =>
      renderizarSuperficieA2UIHtml(sup, {
        ensayo: { ...ensayoBase, resumen: { ...ensayoBase.resumen, wilsonBase: { bajo: -1, alto: 2 } } },
      }),
    ).toThrow(RangeError);
  });

  it("el escaparate vivo esme-v2-organismo.html contiene los datos reales de tres-brazos/datos.json y recibos/cerrojo/recibo.json", async () => {
    const recibo = JSON.parse(await readFile(path.join(RAIZ_DEMO, "recibos/cerrojo/recibo.json"), "utf8")) as ReciboDirigir;
    const datos = JSON.parse(await readFile(path.join(RAIZ_DEMO, "tres-brazos/datos.json"), "utf8")) as DatosTresBrazosReales;

    const { superficie, opciones } = construirOrganismoDesdeDatosReales(recibo, datos);
    expect(validarSuperficieA2UI(superficie).ok).toBe(true);

    const htmlGenerado = renderizarSuperficieA2UIHtml(superficie, opciones);
    const htmlDisco = await readFile(path.join(RAIZ_DEMO, "esme-v2-organismo.html"), "utf8");

    // El artefacto en disco coincide exactamente con la generación determinista desde datos reales.
    expect(htmlDisco).toBe(htmlGenerado);

    // Cifras reales medidas en tres-brazos/datos.json (90,8 % lista vs 84,0 % dir con p=0,0078 y 88,2 % solo)
    expect(htmlDisco).toContain("90,8 %");
    expect(htmlDisco).toContain("84,0 %");
    expect(htmlDisco).toContain("88,2 %");
    expect(htmlDisco).toContain("0,0078");
    expect(htmlDisco).toContain("108/119");
    expect(htmlDisco).toContain("100/119");
    expect(htmlDisco).toContain("105/119");

    // Datos reales del recibo de cerrojo
    expect(htmlDisco).toContain("dir-20261127-fad746-m");
    expect(htmlDisco).toContain("src/sesiones/cerrojo.ts");
    expect(htmlDisco).toContain("claude-code/haiku");
    expect(htmlDisco).toContain("claude-code/sonnet");

    // Separación explícita entre medición real y tarjetas ilustrativas
    expect(htmlDisco).toContain("MEDICIÓN REAL");
    expect(htmlDisco).toContain("EJEMPLO ILUSTRATIVO");

    // Seguridad e inactividad
    expect(htmlDisco).toContain(`content="${CSP_VISOR_A2UI}"`);
    expect(htmlDisco).not.toMatch(/https?:\/\//i);
    expect(htmlDisco).not.toMatch(/@keyframes|\binfinite\b|\bsetInterval\b|\brequestAnimationFrame\b/i);
  });
});
