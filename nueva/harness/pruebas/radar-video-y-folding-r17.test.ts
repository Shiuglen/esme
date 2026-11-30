import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditarFoldingAgentesYSkills } from "../src/flota/auditor-folding-agentes.js";
import {
  absorberVideoYoutubeProfundo,
  destilarPuntosClaveVideo,
  extraerVideoIdYoutubeSeguro,
  parsearSubtitulosXmlYoutube,
} from "../src/navegador-ia/absorbedor-video-profundo.js";
import { crearOrganismoEsme } from "../src/organismo/organismo-unificado.js";
import { crearApiEstudioVivo } from "../src/servidor/api-estudio-vivo.js";

describe("Ronda 17 — Absorbedor YouTube Innertube, Auditor Folding y API v3.17.0", () => {
  it("valida IDs/URLs de YouTube y bloquea SSRF u orígenes hostiles", () => {
    expect(extraerVideoIdYoutubeSeguro("c23zV72oegc")).toBe("c23zV72oegc");
    expect(extraerVideoIdYoutubeSeguro("https://youtu.be/c23zV72oegc?si=abc")).toBe("c23zV72oegc");
    expect(extraerVideoIdYoutubeSeguro("https://www.youtube.com/watch?v=Xyb1Bn_L2U4&t=12")).toBe("Xyb1Bn_L2U4");
    expect(extraerVideoIdYoutubeSeguro("https://www.youtube.com/shorts/5hhlNHRVxB4")).toBe("5hhlNHRVxB4");
    expect(extraerVideoIdYoutubeSeguro("http://127.0.0.1:8080/watch?v=c23zV72oegc")).toBeNull();
    expect(extraerVideoIdYoutubeSeguro("https://evil.example.com/watch?v=c23zV72oegc")).toBeNull();
    expect(extraerVideoIdYoutubeSeguro("javascript:alert(1)")).toBeNull();
  });

  it("parsea XML YouTube (<text> y <p>) y redacta secretos en absorberVideoYoutubeProfundo", async () => {
    const xml = `<transcript>
      <text start="12.5" dur="4">We should never put sk-ant-api03-SECRETTOKEN123456789012345 in prompts.</text>
      <text start="65.0" dur="5">Instead fold subagents into the main loop when tasks share file context.</text>
      <text start="130.2" dur="4">Use hard deny rules and hooks for irreversible actions.</text>
    </transcript>`;
    const segs = parsearSubtitulosXmlYoutube(xml);
    expect(segs.length).toBe(3);
    expect(segs[1]?.marcaTiempo).toBe("01:05");
    expect(destilarPuntosClaveVideo(segs, 2).length).toBe(2);

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("youtubei/v1/player")) {
        return new Response(
          JSON.stringify({
            videoDetails: {
              title: "Anthropic Folding Talk",
              author: "AI LABS",
              lengthSeconds: "889",
              shortDescription: "Testing folding architecture with key sk-proj-999999999999999999999999",
            },
            captions: {
              playerCaptionsTracklistRenderer: {
                captionTracks: [
                  { languageCode: "en", baseUrl: "https://www.youtube.com/api/timedtext?v=c23zV72oegc&lang=en" },
                ],
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(xml, { status: 200, headers: { "Content-Type": "text/xml" } });
    };

    const res = await absorberVideoYoutubeProfundo({
      urlOId: "https://youtu.be/c23zV72oegc",
      fetchFn: mockFetch,
    });
    expect(res.ok).toBe(true);
    expect(res.origenNoConfiable).toBe(true);
    expect(res.titulo).toBe("Anthropic Folding Talk");
    expect(res.segmentos.length).toBe(3);
    expect(res.transcripcionCompacta).not.toContain("SECRETTOKEN");
    expect(res.descripcion).not.toContain("999999999999999999999999");
    expect(res.sha256.length).toBe(64);
  });

  it("aplica las reglas empíricas de folding de subagentes y poda skills muertas", () => {
    const inf = auditarFoldingAgentesYSkills({
      subagentes: [
        { id: "plan", rol: "Planificador", ambitoArchivos: ["src/app"], cantidadHerramientas: 3, tokensPromedioPorLlamada: 9000 },
        { id: "build", rol: "Constructor", ambitoArchivos: ["src/app"], dependeDe: ["plan"], cantidadHerramientas: 4, tokensPromedioPorLlamada: 14000 },
        { id: "hereda", rol: "Auditor Contexto", ambitoArchivos: ["docs/arch"], requiereContextoPrincipal: true, cantidadHerramientas: 2, tokensPromedioPorLlamada: 10000 },
        { id: "verif", rol: "Verificador Ciego", esVerificadorIndependiente: true, ambitoArchivos: ["src/app"], cantidadHerramientas: 3, tokensPromedioPorLlamada: 7000 },
      ],
      skills: [
        { id: "skill-muerta", tokensDescripcion: 2400, usosUltimos30Dias: 0 },
        { id: "skill-activa", tokensDescripcion: 900, usosUltimos30Dias: 14 },
      ],
    });

    expect(inf.ok).toBe(true);
    const byId = new Map(inf.veredictosAgentes.map((v) => [v.id, v]));
    expect(byId.get("build")?.accion).toBe("fusionar-par-acoplado");
    expect(byId.get("hereda")?.accion).toBe("convertir-en-fork");
    expect(byId.get("verif")?.accion).toBe("mantener-subagente");
    expect(inf.skillsParaPodar.map((s) => s.id)).toEqual(["skill-muerta"]);
    expect(inf.ahorroTokensTotalPorTurno).toBeGreaterThan(15_000);
    expect(inf.reduccionLatenciaGlobalPct).toBeGreaterThan(0);
  });

  describe("Endpoints HTTP v3.17.0 (/api/v3/flota/auditar-folding y /api/v3/radar/absorber-video)", () => {
    const token = "esme-r17-token-prueba-0123456789abcdef";
    let srv: Server;
    let baseUrl: string;
    let dirTmp: string;
    let manejador: ReturnType<typeof crearApiEstudioVivo>;

    beforeAll(async () => {
      dirTmp = await mkdtemp(path.join(os.tmpdir(), "esme-r17-api-"));
      const organismo = crearOrganismoEsme({ raizDatos: path.join(dirTmp, "org") });
      manejador = crearApiEstudioVivo({
        organismo,
        tokenBearer: token,
        dirDatos: dirTmp,
        intervaloLatidoMs: 30_000,
      });
      srv = createServer((req: IncomingMessage, res: ServerResponse) => {
        void manejador.manejarPeticion(req, res);
      });
      await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
      baseUrl = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
      await manejador.cerrar();
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await rm(dirTmp, { recursive: true, force: true });
    });

    it("expone versión 3.17.0, audita folding y rechaza URLs inválidas en radar video", async () => {
      const est = await fetch(`${baseUrl}/api/v3/estado`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(est.status).toBe(200);
      const estJson = (await est.json()) as { version: string };
      expect(estJson.version).toBe("3.20.0");

      const foldRes = await fetch(`${baseUrl}/api/v3/flota/auditar-folding`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          subagentes: [
            { id: "a", rol: "A", ambitoArchivos: ["src"], cantidadHerramientas: 2, tokensPromedioPorLlamada: 8000 },
            { id: "b", rol: "B", ambitoArchivos: ["src"], dependeDe: ["a"], cantidadHerramientas: 2, tokensPromedioPorLlamada: 10000 },
          ],
          skills: [{ id: "vieja", tokensDescripcion: 1800, usosUltimos30Dias: 0 }],
        }),
      });
      expect(foldRes.status).toBe(200);
      const foldJson = (await foldRes.json()) as { ok: boolean; ahorroTokensTotalPorTurno: number };
      expect(foldJson.ok).toBe(true);
      expect(foldJson.ahorroTokensTotalPorTurno).toBeGreaterThan(5000);

      const badVid = await fetch(`${baseUrl}/api/v3/radar/absorber-video`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ urlOId: "http://127.0.0.1/interno" }),
      });
      expect(badVid.status).toBe(400);
    });
  });
});
