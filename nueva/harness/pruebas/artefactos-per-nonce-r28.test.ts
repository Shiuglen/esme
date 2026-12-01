// Ronda 28 (v3.28.0) — Pruebas de Almacén de Artefactos Vivos Per-Nonce (192-bit ticket + timingSafeEqual +
// 256-bit CSP nonce por petición + LRU 64 / TTL 15 min) y las 4 plantillas interactivas incluida `explorador-evolucion-mcts`.

import { describe, expect, it } from "vitest";
import {
  auditarHtmlArtefactoPerNonce,
  construirCspHeaderPerNonce,
  crearAlmacenArtefactosVivos,
  inyectarNonceCspEnHtmlSeguro,
  MAX_ENTRADAS_ALMACEN_ARTEFACTOS,
  TTL_DEFECTO_ALMACEN_ARTEFACTOS_MS,
  VERSION_ALMACEN_ARTEFACTOS_V3,
} from "../src/organismo/almacen-artefactos-vivos.js";
import { compilarArtefactoInteractivoSeguro } from "../src/organismo/compilador-artefacto-vivo.js";

function extraerScriptConNonceUnico(html: string, nonceEsperado: string): string {
  const aperturas = html.match(/<script\b[^>]*>/gi) ?? [];
  const cierres = html.match(/<\/script>/gi) ?? [];
  expect(aperturas).toHaveLength(1);
  expect(cierres).toHaveLength(1);
  expect(aperturas[0]).toBe(`<script nonce="${nonceEsperado}">`);
  const match = /<script\b[^>]*>([\s\S]*?)<\/script>/i.exec(html);
  expect(match?.[1]).toBeTruthy();
  return match?.[1] ?? "";
}

describe("Ronda 28 (v3.28.0) — Artefactos Vivos CSP Per-Nonce, Tickets 192-bit, LRU/TTL y 4ª Plantilla MCTS", () => {
  it("valida tickets de 192 bits en tiempo constante (timingSafeEqual), rota nonce de 256 bits por petición y rechaza 403 ante tickets inválidos", () => {
    expect(VERSION_ALMACEN_ARTEFACTOS_V3).toBe("3.28.0");
    expect(MAX_ENTRADAS_ALMACEN_ARTEFACTOS).toBe(64);
    expect(TTL_DEFECTO_ALMACEN_ARTEFACTOS_MS).toBe(15 * 60 * 1_000);

    const almacen = crearAlmacenArtefactosVivos();
    const reg = almacen.compilarYRegistrar({
      tipo: "simulador-financiero",
      titulo: "Sensibilidad Q4",
      ingresos: 180_000,
      costos: 112_000,
      impuestoPct: 24,
    });

    expect(reg.ok).toBe(true);
    if (!reg.ok) return;

    // Ticket criptográfico de 192 bits (24 bytes = 48 hex minúsculas)
    expect(reg.ticket).toMatch(/^[a-f0-9]{48}$/);
    expect(Buffer.from(reg.ticket, "hex").byteLength).toBe(24);
    expect(reg.id).toMatch(/^av-simulador-financiero-[a-f0-9]{20}$/);

    // 3 renders consecutivos -> 3 nonces distintos de 256 bits (32 bytes base64)
    const nonces = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const render = almacen.renderizarArtefactoConNonce(reg.id, reg.ticket);
      expect(render.ok).toBe(true);
      if (!render.ok) continue;

      expect(render.estadoHttp).toBe(200);
      expect(Buffer.from(render.nonce, "base64").byteLength).toBe(32);
      nonces.add(render.nonce);

      const cspEsperado =
        `default-src 'none'; script-src 'nonce-${render.nonce}'; style-src 'unsafe-inline'; ` +
        `img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'`;
      expect(render.cspHeader).toBe(cspEsperado);
      expect(construirCspHeaderPerNonce(render.nonce)).toBe(cspEsperado);

      // Sin script-src 'unsafe-inline' residual en HTML ni cabecera
      expect(render.html).not.toContain("script-src 'unsafe-inline'");
      expect(render.html).toContain(`script-src 'nonce-${render.nonce}'`);
      const script = extraerScriptConNonceUnico(render.html, render.nonce);
      expect(() => new Function(script)).not.toThrow();
    }
    expect(nonces.size).toBe(3);

    // Tickets inválidos -> 403 fail-closed (1 bit alterado, longitud distinta, no-hex, vacío, ID inexistente)
    const ultimoChar = reg.ticket.endsWith("0") ? "1" : "0";
    const ticketMutado = `${reg.ticket.slice(0, 47)}${ultimoChar}`;
    const intentosMalos: readonly [string, string][] = [
      [reg.id, ticketMutado],
      [reg.id, reg.ticket.slice(0, 46)],
      [reg.id, `${reg.ticket}aa`],
      [reg.id, reg.ticket.toUpperCase()],
      [reg.id, ""],
      ["av-inexistente-0123456789abcdef0123", reg.ticket],
      ["../etc/passwd", reg.ticket],
    ];

    for (const [idPrueba, ticketPrueba] of intentosMalos) {
      const fallido = almacen.renderizarArtefactoConNonce(idPrueba, ticketPrueba);
      expect(fallido.ok).toBe(false);
      if (!fallido.ok) {
        expect(fallido.estadoHttp).toBe(403);
      }
    }

    // Revocación explícita invalida inmediatamente el ticket previo
    expect(almacen.revocar(reg.id)).toBe(true);
    const trasRevocar = almacen.renderizarArtefactoConNonce(reg.id, reg.ticket);
    expect(trasRevocar.ok).toBe(false);
    if (!trasRevocar.ok) {
      expect(trasRevocar.estadoHttp).toBe(403);
    }

    // Estadísticas nunca filtran tickets
    const statsJson = JSON.stringify(almacen.estadisticas());
    expect(statsJson).not.toContain(reg.ticket);
  });

  it("rechaza fail-closed HTML con on*= inline, URLs http(s)://, eval(, innerHTML, fetch, javascript:, iframe o script duplicado", () => {
    const almacen = crearAlmacenArtefactosVivos();

    const payloadsHostiles: readonly { readonly caso: string; readonly html: string }[] = [
      {
        caso: "onclick inline",
        html: '<!doctype html><html><head></head><body><button onclick="alert(1)">x</button><script>1;</script></body></html>',
      },
      {
        caso: "img onerror inline",
        html: "<!doctype html><html><head></head><body><img src=x onerror=alert(1)></body></html>",
      },
      {
        caso: "svg/onload inline",
        html: "<!doctype html><html><head></head><body><svg/onload=alert(1)></svg></body></html>",
      },
      {
        caso: "bypass atributo con > antes de onclick",
        html: '<!doctype html><html><head></head><body><div data-x=">" onclick="alert(1)">x</div></body></html>',
      },
      {
        caso: "data:text/html activo",
        html: '<!doctype html><html><head></head><body><a href="data:text/html,<b>x</b>">x</a></body></html>',
      },
      {
        caso: "setTimeout con cadena evaluable",
        html: '<!doctype html><html><head></head><body><script>setTimeout("alert(1)", 0);</script></body></html>',
      },
      {
        caso: "URL https externa",
        html: '<!doctype html><html><head></head><body><script>const u="https://evil.test/x";</script></body></html>',
      },
      {
        caso: "URL http externa",
        html: '<!doctype html><html><head></head><body><img src="http://evil.test/p.png"></body></html>',
      },
      {
        caso: "eval()",
        html: '<!doctype html><html><head></head><body><script>eval("1+1");</script></body></html>',
      },
      {
        caso: "Function()",
        html: '<!doctype html><html><head></head><body><script>new Function("return 1")();</script></body></html>',
      },
      {
        caso: "innerHTML",
        html: '<!doctype html><html><head></head><body><script>document.body.innerHTML="<b>x</b>";</script></body></html>',
      },
      {
        caso: "fetch()",
        html: '<!doctype html><html><head></head><body><script>fetch("/api/secret");</script></body></html>',
      },
      {
        caso: "javascript URI",
        html: '<!doctype html><html><head></head><body><a href="javascript:alert(1)">x</a></body></html>',
      },
      {
        caso: "iframe embebido",
        html: "<!doctype html><html><head></head><body><iframe></iframe></body></html>",
      },
      {
        caso: "script src externo",
        html: '<!doctype html><html><head></head><body><script src="/evil.js"></script></body></html>',
      },
      {
        caso: "doble script",
        html: "<!doctype html><html><head></head><body><script>1;</script><script>2;</script></body></html>",
      },
      {
        caso: "script con atributo previo",
        html: '<!doctype html><html><head></head><body><script nonce="fijo">1;</script></body></html>',
      },
      {
        caso: "comentario HTML",
        html: "<!doctype html><html><head></head><body><!-- ruptura --><script>1;</script></body></html>",
      },
    ];

    for (const p of payloadsHostiles) {
      const audit = auditarHtmlArtefactoPerNonce(p.html);
      expect(audit.seguro, `auditarHtmlArtefactoPerNonce debió rechazar: ${p.caso}`).toBe(false);
      expect(audit.motivos.length).toBeGreaterThanOrEqual(1);

      const iny = inyectarNonceCspEnHtmlSeguro(p.html);
      expect(iny.ok, `inyectarNonceCspEnHtmlSeguro debió rechazar: ${p.caso}`).toBe(false);
      if (!iny.ok) expect(iny.estadoHttp).toBe(422);

      const reg = almacen.registrarArtefacto({
        tipo: "simulador-financiero",
        titulo: p.caso,
        html: p.html,
      });
      expect(reg.ok, `registrarArtefacto debió rechazar: ${p.caso}`).toBe(false);
      if (!reg.ok) expect(reg.estadoHttp).toBe(422);
    }

    expect(almacen.estadisticas().totalActivos).toBe(0);
    expect(almacen.estadisticas().totalRechazados).toBe(payloadsHostiles.length);
  });

  it("aplica evicción LRU (máx 64 entradas respetando recencia) y expiración estricta por TTL de 15 minutos", () => {
    let relojMs = Date.parse("2026-12-01T12:00:00.000Z");
    const almacen = crearAlmacenArtefactosVivos({
      maxEntradas: 64,
      ttlMs: 15 * 60 * 1_000,
      ahora: () => relojMs,
    });

    const registros: { readonly id: string; readonly ticket: string }[] = [];
    for (let i = 0; i < 64; i++) {
      const reg = almacen.compilarYRegistrar({
        tipo: "tablero-comparativo",
        titulo: `Serie #${i}`,
        unidad: "ms",
        barras: [{ etiqueta: `M${i}`, valor: i + 1 }],
      });
      expect(reg.ok).toBe(true);
      if (reg.ok) registros.push({ id: reg.id, ticket: reg.ticket });
    }

    expect(almacen.estadisticas().totalActivos).toBe(64);
    expect(almacen.estadisticas().totalEvictadosLru).toBe(0);

    // Tocar la entrada 0 para refrescar su recencia LRU -> al insertar la #65 debe evictarse la #1 (NO la #0)
    const primero = registros[0]!;
    const segundo = registros[1]!;
    expect(almacen.renderizarArtefactoConNonce(primero.id, primero.ticket).ok).toBe(true);

    const reg65 = almacen.compilarYRegistrar({
      tipo: "tablero-comparativo",
      titulo: "Serie #65",
      unidad: "ms",
      barras: [{ etiqueta: "M65", valor: 65 }],
    });
    expect(reg65.ok).toBe(true);

    expect(almacen.estadisticas().totalActivos).toBe(64);
    expect(almacen.estadisticas().totalEvictadosLru).toBe(1);
    expect(almacen.renderizarArtefactoConNonce(primero.id, primero.ticket).ok).toBe(true);
    const evictado = almacen.renderizarArtefactoConNonce(segundo.id, segundo.ticket);
    expect(evictado.ok).toBe(false);
    if (!evictado.ok) expect(evictado.estadoHttp).toBe(403);

    // Avanza reloj 14 min 59 s -> sigue vigente
    relojMs += 14 * 60 * 1_000 + 59_000;
    expect(almacen.renderizarArtefactoConNonce(primero.id, primero.ticket).ok).toBe(true);

    // Avanza reloj 2 s más (total 15 min 01 s >= TTL) -> expira fail-closed con 403
    relojMs += 2_000;
    const expirado = almacen.renderizarArtefactoConNonce(primero.id, primero.ticket);
    expect(expirado.ok).toBe(false);
    if (!expirado.ok) expect(expirado.estadoHttp).toBe(403);
    expect(almacen.estadisticas().totalActivos).toBe(0);
    expect(almacen.estadisticas().totalExpirados).toBeGreaterThanOrEqual(64);
  });

  it("compila y sirve con CSP per-nonce las 4 plantillas incluida la 4ª `explorador-evolucion-mcts` con defensa XSS y 0 red externa", () => {
    const almacen = crearAlmacenArtefactosVivos();
    const xss = "</script><img src=x onerror=alert(1)>";
    const secretoSintetico = ["sk", "ant", "r28", "privado99887766"].join("-");

    const entradas = [
      compilarArtefactoInteractivoSeguro({
        tipo: "simulador-financiero",
        titulo: `Finanzas ${xss}`,
        ingresos: 220_000,
        costos: 130_000,
        impuestoPct: 20,
      }),
      compilarArtefactoInteractivoSeguro({
        tipo: "matriz-investigacion",
        titulo: `Co-STORM ${xss}`,
        tema: "Motores locales vs nube",
        estadoWeb: "web-vivo",
        perspectivas: [
          {
            id: "perspectiva-tecnica",
            rol: "Arquitectura e Ingeniería",
            enfoque: "tecnica",
            preguntasClave: ["¿Latencia real?"],
            hallazgos: ["Ejecución local en 12 ms [1]."],
            citasIndices: [1],
          },
        ],
        contradicciones: [
          {
            id: "contr-1",
            tema: "Latencia (12 ms vs 340 ms)",
            posturaA: "12 ms local",
            fuenteA: "[1] Fuente A",
            posturaB: "340 ms nube",
            fuenteB: "[2] Fuente B",
            severidad: "alta",
            criterioResolucion: "Medir benchmark en frío.",
          },
        ],
        citas: [
          {
            indice: 1,
            titulo: "WebAssembly",
            url: "https://es.wikipedia.org/wiki/WebAssembly",
            extracto: "Código binario portátil en caja aislada.",
            dominio: "es.wikipedia.org",
          },
        ],
      }),
      compilarArtefactoInteractivoSeguro({
        tipo: "tablero-comparativo",
        titulo: `Benchmark ${xss}`,
        unidad: "µs",
        barras: [
          { etiqueta: "Rust nativo", valor: 185 },
          { etiqueta: "Respaldo TS", valor: 1420 },
        ],
      }),
      compilarArtefactoInteractivoSeguro({
        tipo: "explorador-evolucion-mcts",
        titulo: `AlphaEvolve MCTS ${xss} ${secretoSintetico} /home/operador/privado`,
        objetivo: "Optimizar algoritmo verificado en Python 3",
        motorActivo: "rust-nativo",
        latenciaRustUs: 240,
        mejorId: "gen2-opt",
        nodos: [
          null as never,
          {
            id: "gen0-base",
            etiqueta: "Semilla base",
            padreId: null,
            generacion: 0,
            estrategia: "directa",
            lenguaje: "python",
            pruebasPasadas: 2,
            pruebasCorridas: 4,
            fitness: 54.0,
            ucb1: 68.5,
            robustez: 50,
            latenciaUs: 4800,
            visitas: 3,
            dominado: true,
            enFronteraPareto: false,
            seleccionarParaMutar: false,
          },
          {
            id: "gen1-def",
            etiqueta: "Defensiva bordes",
            padreId: "gen0-base",
            generacion: 1,
            estrategia: "casos-borde",
            lenguaje: "python",
            pruebasPasadas: 3,
            pruebasCorridas: 4,
            fitness: 78.5,
            ucb1: 91.2,
            robustez: 82,
            latenciaUs: 2950,
            visitas: 2,
            dominado: false,
            enFronteraPareto: true,
            seleccionarParaMutar: true,
            resumenMutacion: "Guarda contra división por cero y listas vacías",
          },
          {
            id: "gen2-opt",
            etiqueta: `Pareto ganador ${xss}`,
            padreId: "gen1-def",
            generacion: 2,
            estrategia: "algoritmica-pareto",
            lenguaje: "python",
            pruebasPasadas: 4,
            pruebasCorridas: 4,
            fitness: 96.4,
            ucb1: 102.8,
            robustez: 96,
            latenciaUs: 1320,
            visitas: 1,
            dominado: false,
            enFronteraPareto: true,
            seleccionarParaMutar: false,
            ganador: true,
            resumenMutacion: "Convergencia 4/4 pruebas con reducción de latencia a 1320 µs",
          },
        ],
      }),
    ];

    for (const art of entradas) {
      expect(art.cspEstricta).toBe(true);
      expect(art.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(art.html).not.toContain("http://");
      expect(art.html).not.toContain("https://");
      expect(art.html).not.toContain(xss);
      expect(art.html).not.toContain(secretoSintetico);
      expect(art.html).not.toContain("/home/operador");

      const reg = almacen.registrarArtefacto(art);
      expect(reg.ok, `falló registro para ${art.tipo}`).toBe(true);
      if (!reg.ok) continue;

      const render = almacen.renderizarArtefactoConNonce(reg.id, reg.ticket);
      expect(render.ok, `falló render per-nonce para ${art.tipo}`).toBe(true);
      if (!render.ok) continue;

      expect(render.estadoHttp).toBe(200);
      expect(render.cspHeader).toContain(`script-src 'nonce-${render.nonce}'`);
      expect(render.cspHeader).toContain("connect-src 'none'");
      expect(render.cspHeader).toContain("frame-ancestors 'self'");
      expect(render.html).not.toContain("script-src 'unsafe-inline'");

      const script = extraerScriptConNonceUnico(render.html, render.nonce);
      expect(() => new Function(script)).not.toThrow();

      if (art.tipo === "explorador-evolucion-mcts") {
        expect(render.html).toContain('id="svg-curva-mcts"');
        expect(render.html).toContain('id="svg-comparador-mcts"');
        expect(render.html).toContain('id="filtros-generacion"');
        expect(render.html).toContain('id="filtros-estado-mcts"');
        expect(render.html).toContain('id="slider-umbral-fitness"');
        expect(render.html).toContain('id="lista-nodos-mcts"');
        expect(render.html).toContain('data-estado="pareto"');
        expect(render.html).toContain('data-estado="mutar"');
        expect(render.html).toContain("rust-nativo");
        expect(render.html).toContain("240 µs");
      }
    }
  });

  it("Red-Team R28: bloquea fail-closed bypasses de cierre </script x>, window.open(''), location=, import(), srcdoc, meta refresh, data:;base64, url(//) y U+2028", async () => {
    const { auditarHtmlArtefactoPerNonce, inyectarNonceCspEnHtmlSeguro } = await import(
      "../src/organismo/almacen-artefactos-vivos.js"
    );

    const payloadsMaliciosos: readonly { readonly nombre: string; readonly html: string }[] = [
      {
        nombre: "cierre </script x> con sufijo",
        html: "<!doctype html><html><head></head><body><script>const x='</script x><img src=x>';</script></body></html>",
      },
      {
        nombre: "window.open con comillas (sin word boundary tras parentesis)",
        html: "<!doctype html><html><head></head><body><script>window.open('');</script></body></html>",
      },
      {
        nombre: "asignacion directa location =",
        html: "<!doctype html><html><head></head><body><script>location = '/otro';</script></body></html>",
      },
      {
        nombre: "top.location",
        html: "<!doctype html><html><head></head><body><script>top.location = '/otro';</script></body></html>",
      },
      {
        nombre: "import dinamico import()",
        html: "<!doctype html><html><head></head><body><script>import('/x.js');</script></body></html>",
      },
      {
        nombre: "atributo srcdoc embebido",
        html: '<!doctype html><html><head></head><body><div srcdoc="x"></div></body></html>',
      },
      {
        nombre: "meta http-equiv refresh",
        html: '<!doctype html><html><head><meta http-equiv="refresh" content="0;url=/x"></head><body></body></html>',
      },
      {
        nombre: "data:;base64 sin MIME explicito",
        html: '<!doctype html><html><head></head><body><a href="data:;base64,PHNjcmlwdD4=">x</a></body></html>',
      },
      {
        nombre: "data:image/svg+xml activo",
        html: '<!doctype html><html><head></head><body><img src="data:image/svg+xml,<svg/>"></body></html>',
      },
      {
        nombre: "CSS url(//evil.test)",
        html: "<!doctype html><html><head><style>body{background:url(//evil.test/a.png)}</style></head><body></body></html>",
      },
      {
        nombre: "atributo poster con protocolo relativo //",
        html: '<!doctype html><html><head></head><body><video poster="//evil.test/p.png"></video></body></html>',
      },
      {
        nombre: "separador de linea Unicode U+2028",
        html: "<!doctype html><html><head></head><body><script>const a = 1;\u2028</script></body></html>",
      },
    ];

    for (const caso of payloadsMaliciosos) {
      const aud = auditarHtmlArtefactoPerNonce(caso.html);
      expect(aud.seguro, `debió rechazar: ${caso.nombre}`).toBe(false);
      expect(aud.motivos.length, `debió emitir motivo: ${caso.nombre}`).toBeGreaterThan(0);

      const iny = inyectarNonceCspEnHtmlSeguro(caso.html);
      expect(iny.ok, `inyectarNonceCspEnHtmlSeguro debió rechazar: ${caso.nombre}`).toBe(false);
    }

    // Control positivo: img-src data:; en CSP y data:image/png;base64, siguen permitidos
    const htmlSeguro =
      '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:;"></head><body><img src="data:image/png;base64,iVBORw0KGgo=" /><script>const ok = 1 === 1;</script></body></html>';
    const resOk = inyectarNonceCspEnHtmlSeguro(htmlSeguro);
    expect(resOk.ok).toBe(true);
  });
});
