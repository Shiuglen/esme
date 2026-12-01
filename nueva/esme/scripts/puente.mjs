// El puente: lo único que une la página con el harness.
//  - El navegador abre ws://127.0.0.1:<puerto>/esme. El puente lee la ficha de <datos>/servidor.json (0600) y la manda al harness en `Authorization`:
//    LA FICHA NUNCA LLEGA AL NAVEGADOR.
//  - Rechaza cualquier `Origin` o `Host` que no sea el de la propia app (127.0.0.1 o localhost, en su puerto).
//  - Unos pocos servicios locales que el navegador no puede dar solo: carpetas con autocompletado, una carpeta vacía para cada pregunta sin carpeta y el
//    «entorno» (qué es de prueba), que escribió `abrir.mjs`.
import { readFileSync, readdirSync, mkdirSync, statSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { WebSocketServer, WebSocket } from "ws";

export function puenteEsme({ datos, puerto }) {
  // La app es la misma se abra como 127.0.0.1 o como localhost; cualquier otro nombre (también uno que resuelva aquí) se rechaza.
  const hostsOk = new Set([`127.0.0.1:${puerto}`, `localhost:${puerto}`]);
  /** El Host es el de la app y, si hay Origin, es exactamente ese mismo sitio. `exigirOrigen`: el WebSocket siempre lo trae. */
  const deLaApp = (req, exigirOrigen) => hostsOk.has(req.headers.host ?? "") && (req.headers.origin === undefined ? !exigirOrigen : req.headers.origin === `http://${req.headers.host}`);
  const leerFicha = () => {
    const s = path.join(datos, "harness", "servidor.json");
    const st = statSync(s);
    if ((st.mode & 0o077) !== 0) throw new Error("servidor.json no es 0600");
    return JSON.parse(readFileSync(s, "utf8"));
  };
  const json = (res, codigo, obj) => { res.statusCode = codigo; res.setHeader("content-type", "application/json; charset=utf-8"); res.setHeader("cache-control", "no-store"); res.end(JSON.stringify(obj)); };
  const hogar = homedir();
  const dentroDeHogar = (p) => { const r = path.relative(hogar, p); return r === "" || (!r.startsWith("..") && !path.isAbsolute(r)); };

  return {
    name: "puente-esme",
    configureServer(server) {
      const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
      server.httpServer?.on("upgrade", (req, socket, head) => {
        if (!req.url?.startsWith("/esme")) return; // lo demás (el HMR de Vite) no es nuestro
        if (!deLaApp(req, true)) { socket.write("HTTP/1.1 403 Forbidden\r\n\r\n"); socket.destroy(); return; }
        let ficha;
        try { ficha = leerFicha(); } catch (e) { socket.write("HTTP/1.1 503 Service Unavailable\r\n\r\n"); socket.destroy(); return; }
        wss.handleUpgrade(req, socket, head, (cliente) => {
          const arriba = new WebSocket(ficha.url ?? `ws://${ficha.host ?? "127.0.0.1"}:${ficha.puerto}`, { headers: { Authorization: `Bearer ${ficha.ficha}` }, maxPayload: 16 * 1024 * 1024 });
          const pendientes = [];
          arriba.on("open", () => { for (const m of pendientes.splice(0)) arriba.send(m); });
          arriba.on("message", (d, binario) => { if (cliente.readyState === 1) cliente.send(binario ? d : d.toString()); });
          arriba.on("close", () => cliente.close(1001, "el harness se cerró"));
          arriba.on("error", () => cliente.close(1011, "no se pudo hablar con el harness"));
          cliente.on("message", (d) => { const t = d.toString(); if (arriba.readyState === 1) arriba.send(t); else pendientes.push(t); });
          cliente.on("close", () => { try { arriba.close(); } catch { /* ya cerrado */ } });
          cliente.on("error", () => { try { arriba.close(); } catch { /* ya cerrado */ } });
        });
      });

      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith("/api/")) return next();
        if (!deLaApp(req, false)) return json(res, 403, { error: "origen no permitido" });
        const url = new URL(req.url, `http://${req.headers.host}`);
        try {
          if (url.pathname === "/api/entorno") return json(res, 200, JSON.parse(readFileSync(path.join(datos, "entorno.json"), "utf8")));
          if (url.pathname === "/api/carpetas") {
            let q = url.searchParams.get("q") ?? "";
            if (q.startsWith("~")) q = path.join(hogar, q.slice(1));
            if (!q) q = hogar + path.sep;
            const base = q.endsWith(path.sep) ? q : path.dirname(q);
            const prefijo = q.endsWith(path.sep) ? "" : path.basename(q).toLowerCase();
            const abs = path.resolve(base);
            if (!dentroDeHogar(abs) && !abs.startsWith(datos)) return json(res, 200, { carpetas: [] });
            const nombres = readdirSync(abs, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name.toLowerCase().startsWith(prefijo)).map((e) => path.join(abs, e.name)).sort().slice(0, 12);
            return json(res, 200, { carpetas: nombres, hogar });
          }
          if (url.pathname === "/api/carpeta-vacia" && req.method === "POST") {
            const dir = path.join(datos, "sueltas", `pregunta-${new Date().toISOString().replace(/[:.]/g, "-")}`);
            mkdirSync(dir, { recursive: true, mode: 0o700 });
            return json(res, 200, { carpeta: dir });
          }
          if (url.pathname === "/api/existe") { const p = url.searchParams.get("ruta") ?? ""; return json(res, 200, { existe: path.isAbsolute(p) && existsSync(p) && statSync(p).isDirectory() }); }
        } catch (e) { return json(res, 500, { error: String(e.message ?? e) }); }
        return json(res, 404, { error: "no existe" });
      });
    },
  };
}
