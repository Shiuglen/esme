"""Pruebas Ronda 2 — Modo Proxy Ligero Compartido (`daimon/proxy_mcp.py` + `.servidor.json`):
1. `daimon serve` anuncia `.servidor.json` con permisos 0600 y lo borra limpiamente al apagarse.
2. `daimon serve-mcp` autodetecta `.servidor.json` (y acepta `--url` / `$DAIMON_URL`), reenvía
   `sesion`, `recall` (compacto <= 6.000 chars), `remember` y `feedback` al único proceso caliente
   SIN cargar ONNX/numpy/mcp y manteniéndose en < 30 MB de RSS real (`/proc/<pid>/status`).
3. Protección anti-SSRF y anti-symlink en `--url` y `.servidor.json`, más fallback limpio a apertura
   local con cerrojo cuando el servidor HTTP no responde.
4. Concurrencia real: 5 clientes `serve-mcp` proxy simultáneos contra 1 `daimon serve`, demostrando
   0 corrupción en `mem.db`/`mem.vectors.npy`, respuestas < 6.000 chars y RSS < 30 MB en cada proxy.

Todo temporal vive en `/tmp/esme-swarm-mente-r2` y se elimina al terminar.
"""
from __future__ import annotations

import json
import os
import shutil
import sqlite3
import stat
import subprocess
import sys
import threading
import uuid
from pathlib import Path

import numpy as np
import pytest

from daimon.proxy_mcp import (
    SERVIDOR_ARCHIVO,
    es_url_loopback,
    leer_servidor_json,
    resolver_destino_http,
)

RAIZ_WORKTREE = Path(__file__).resolve().parents[1]
BASE_TMP = Path("/tmp/esme-swarm-mente-r2")


def _env_worktree(extra: dict[str, str] | None = None) -> dict[str, str]:
    env = dict(os.environ)
    anterior = env.get("PYTHONPATH", "")
    env["PYTHONPATH"] = f"{RAIZ_WORKTREE}{os.pathsep}{anterior}" if anterior else str(RAIZ_WORKTREE)
    env.pop("DAIMON_URL", None)
    env.pop("DAIMON_TOKEN", None)
    if extra:
        env.update(extra)
    return env


def _rss_mb(pid: int) -> float:
    for linea in Path(f"/proc/{pid}/status").read_text(encoding="utf-8").splitlines():
        if linea.startswith("VmRSS:"):
            return int(linea.split()[1]) / 1024.0
    raise RuntimeError(f"sin VmRSS para pid {pid}")


def _rpc(proc: subprocess.Popen, req: dict) -> dict:
    assert proc.stdin and proc.stdout
    proc.stdin.write(json.dumps(req, ensure_ascii=False) + "\n")
    proc.stdin.flush()
    linea = proc.stdout.readline()
    assert linea, f"el proceso MCP cerró stdout inesperadamente; stderr={proc.stderr.read() if proc.stderr else ''}"
    return json.loads(linea)


@pytest.fixture
def mente_r2():
    BASE_TMP.mkdir(parents=True, exist_ok=True)
    carpeta = BASE_TMP / f"py-{uuid.uuid4().hex[:10]}"
    carpeta.mkdir(parents=True, exist_ok=True)
    (carpeta / "config.json").write_text('{"encoder": "hash:32"}', encoding="utf-8")
    try:
        yield carpeta
    finally:
        shutil.rmtree(carpeta, ignore_errors=True)
        try:
            if BASE_TMP.exists() and not any(BASE_TMP.iterdir()):
                BASE_TMP.rmdir()
        except OSError:
            pass


def _arranca_serve(home: Path) -> tuple[subprocess.Popen, dict]:
    p = subprocess.Popen(
        [sys.executable, "-m", "daimon.cli", "serve", "--home", str(home), "--port", "0"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env=_env_worktree(),
    )
    linea = p.stdout.readline() if p.stdout else ""
    assert linea, f"serve no anunció puerto: {p.stderr.read() if p.stderr else ''}"
    return p, json.loads(linea)


def _para_proc(p: subprocess.Popen) -> None:
    if p.poll() is None:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def test_servidor_json_ciclo_de_vida_y_seguridad(mente_r2):
    """`serve` escribe `.servidor.json` con permisos 0600 y lo borra al cerrar; valida loopback y rechaza symlinks."""
    assert es_url_loopback("http://127.0.0.1:47321") is True
    assert es_url_loopback("http://localhost:47321") is True
    assert es_url_loopback("https://evil.example:443") is False
    assert es_url_loopback("http://169.254.169.254:80") is False
    assert es_url_loopback("http://127.0.0.1:47321/ruta-rara") is False
    assert es_url_loopback("http://user:pass@127.0.0.1:47321") is False

    # Rechazo de symlink
    objetivo = mente_r2 / "falso.json"
    objetivo.write_text('{"url": "http://127.0.0.1:9999", "token": "abc", "pid": 1}', encoding="utf-8")
    enlace = mente_r2 / SERVIDOR_ARCHIVO
    enlace.symlink_to(objetivo)
    assert leer_servidor_json(mente_r2) is None
    enlace.unlink()

    # Rechazo de PID muerto
    enlace.write_text('{"url": "http://127.0.0.1:9999", "token": "abc", "pid": 99999999}', encoding="utf-8")
    assert leer_servidor_json(mente_r2) is None
    enlace.unlink()

    # Rechazo de --url externa (anti-SSRF)
    with pytest.raises(ValueError, match="URL no permitida"):
        resolver_destino_http(mente_r2, url_cli="https://evil.example:443")

    p, info = _arranca_serve(mente_r2)
    try:
        srv_file = mente_r2 / SERVIDOR_ARCHIVO
        assert srv_file.is_file() and not srv_file.is_symlink()
        modo = stat.S_IMODE(srv_file.stat().st_mode)
        assert modo == 0o600, f"permisos esperados 0600, obtenidos {oct(modo)}"
        leido = leer_servidor_json(mente_r2)
        assert leido is not None
        assert leido["port"] == info["port"]
        assert leido["token"] == info["token"]
        assert leido["pid"] == p.pid
    finally:
        _para_proc(p)

    assert not (mente_r2 / SERVIDOR_ARCHIVO).exists(), ".servidor.json debe borrarse al cerrar `serve`"


def test_proxy_mcp_ligero_rss_menor_30mb_y_fallback_local(mente_r2):
    """Comprueba autodetección por `.servidor.json`, modo `--url`, RSS < 30 MB sin ONNX/numpy,
    y fallback limpio a apertura local con cerrojo cuando el servidor HTTP no responde."""
    p_serve, info = _arranca_serve(mente_r2)
    try:
        # 1. Autodetección por .servidor.json en --home
        proxy = subprocess.Popen(
            [sys.executable, "-m", "daimon.cli", "serve-mcp", "--home", str(mente_r2)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            env=_env_worktree(),
        )
        try:
            init = _rpc(proxy, {
                "jsonrpc": "2.0", "id": 1, "method": "initialize",
                "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "claude-code", "version": "1.0"}},
            })
            assert init["result"]["serverInfo"]["name"] == "daimon-proxy"

            tools = _rpc(proxy, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
            nombres = {t["name"] for t in tools["result"]["tools"]}
            assert {"sesion", "recall", "remember", "feedback"} <= nombres

            rem = _rpc(proxy, {
                "jsonrpc": "2.0", "id": 3, "method": "tools/call",
                "params": {"name": "remember", "arguments": {"text": "Usamos proxy ligero para ahorrar 1,6 GB de RAM", "kind": "decision", "tema": "memoria proxy"}},
            })
            assert rem["result"]["isError"] is False
            rid = rem["result"]["content"][0]["text"].split(" · ")[0].strip()
            assert len(rid) == 16

            rec = _rpc(proxy, {
                "jsonrpc": "2.0", "id": 4, "method": "tools/call",
                "params": {"name": "recall", "arguments": {"query": "ahorrar 1,6 GB de RAM proxy ligero"}},
            })
            texto_rec = rec["result"]["content"][0]["text"]
            assert "1,6 GB" in texto_rec
            assert len(texto_rec) <= 6000
            assert "mcp:claude" in texto_rec

            fb = _rpc(proxy, {
                "jsonrpc": "2.0", "id": 5, "method": "tools/call",
                "params": {"name": "feedback", "arguments": {"ids": [rid], "useful": True, "query": "proxy ligero"}},
            })
            assert fb["result"]["isError"] is False

            ses = _rpc(proxy, {
                "jsonrpc": "2.0", "id": 6, "method": "tools/call",
                "params": {"name": "sesion", "arguments": {"tarea": "verificar proxy ligero"}},
            })
            assert ses["result"]["isError"] is False
            assert len(ses["result"]["content"][0]["text"]) <= 6000

            # Medir RSS real del proceso proxy tras atender todas las llamadas MCP
            rss = _rss_mb(proxy.pid)
            assert rss < 30.0, f"RSS del proxy demasiado alto: {rss:.2f} MB (esperado < 30 MB)"
        finally:
            if proxy.stdin:
                proxy.stdin.close()
            _para_proc(proxy)

        # 2. Modo explícito --url + --token sin necesitar que --home exista localmente
        inexistente = BASE_TMP / f"no-existe-proxy-{uuid.uuid4().hex[:6]}"
        proxy_url = subprocess.Popen(
            [
                sys.executable, "-m", "daimon.cli", "serve-mcp",
                "--home", str(inexistente),
                "--url", f"http://127.0.0.1:{info['port']}",
                "--token", info["token"],
            ],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            env=_env_worktree(),
        )
        try:
            init2 = _rpc(proxy_url, {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}})
            assert init2["result"]["serverInfo"]["name"] == "daimon-proxy"
            assert not inexistente.exists()
            assert _rss_mb(proxy_url.pid) < 30.0
        finally:
            if proxy_url.stdin:
                proxy_url.stdin.close()
            _para_proc(proxy_url)
    finally:
        _para_proc(p_serve)

    # 3. Fallback limpio a apertura local con cerrojo cuando $DAIMON_URL apunta a un puerto muerto
    fallback = subprocess.Popen(
        [sys.executable, "-m", "daimon.cli", "serve-mcp", "--home", str(mente_r2)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env=_env_worktree({"DAIMON_URL": "http://127.0.0.1:1", "DAIMON_TOKEN": "muerto"}),
    )
    try:
        init_fb = _rpc(fallback, {
            "jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "1"}},
        })
        assert init_fb["result"]["serverInfo"]["name"] == "daimon"
        # Enviamos notification/initialized y hacemos recall local sobre lo guardado anteriormente
        assert fallback.stdin
        fallback.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n")
        fallback.stdin.flush()
        rec_fb = _rpc(fallback, {
            "jsonrpc": "2.0", "id": 2, "method": "tools/call",
            "params": {"name": "recall", "arguments": {"query": "proxy ligero ahorrar RAM"}},
        })
        texto_fb = rec_fb["result"]["content"][0]["text"]
        assert "1,6 GB" in texto_fb
        assert len(texto_fb) <= 6000
    finally:
        if fallback.stdin:
            fallback.stdin.close()
        _para_proc(fallback)


def test_cinco_clientes_proxy_concurrentes_cero_corrupcion_y_rss_ligero(mente_r2):
    """5 clientes `serve-mcp` proxy concurrentes sobre 1 único `daimon serve`:
    0 corrupción de mem.db/mem.vectors.npy, recall < 6.000 chars y RSS < 30 MB en cada proxy."""
    p_serve, _ = _arranca_serve(mente_r2)
    rss_medidos: list[float] = []
    errores: list[str] = []
    ids_creados: list[str] = []
    candado_resultados = threading.Lock()
    barrera = threading.Barrier(5)

    def cliente_worker(idx: int):
        proxy = subprocess.Popen(
            [sys.executable, "-m", "daimon.cli", "serve-mcp", "--home", str(mente_r2)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            env=_env_worktree(),
        )
        try:
            init = _rpc(proxy, {
                "jsonrpc": "2.0", "id": 1, "method": "initialize",
                "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": f"agente-{idx}", "version": "1"}},
            })
            if init["result"]["serverInfo"]["name"] != "daimon-proxy":
                raise AssertionError(f"cliente {idx} no entró en modo proxy: {init}")

            barrera.wait(timeout=15)

            rem = _rpc(proxy, {
                "jsonrpc": "2.0", "id": 2, "method": "tools/call",
                "params": {
                    "name": "remember",
                    "arguments": {
                        "text": f"Decisión concurrente del agente {idx}: protocolo compartido seguro {idx * 17}",
                        "kind": "decision",
                    },
                },
            })
            if rem["result"].get("isError"):
                raise AssertionError(f"remember falló en cliente {idx}: {rem}")
            rid = rem["result"]["content"][0]["text"].split(" · ")[0].strip()

            rec = _rpc(proxy, {
                "jsonrpc": "2.0", "id": 3, "method": "tools/call",
                "params": {"name": "recall", "arguments": {"query": f"Decisión concurrente del agente {idx}"}},
            })
            texto = rec["result"]["content"][0]["text"]
            if len(texto) > 6000 or f"agente {idx}" not in texto:
                raise AssertionError(f"recall inválido en cliente {idx}: len={len(texto)} texto={texto[:200]!r}")

            fb = _rpc(proxy, {
                "jsonrpc": "2.0", "id": 4, "method": "tools/call",
                "params": {"name": "feedback", "arguments": {"ids": [rid], "useful": True, "query": f"agente {idx}"}},
            })
            if fb["result"].get("isError"):
                raise AssertionError(f"feedback falló en cliente {idx}: {fb}")

            rss = _rss_mb(proxy.pid)
            with candado_resultados:
                rss_medidos.append(rss)
                ids_creados.append(rid)
        except Exception as e:
            with candado_resultados:
                errores.append(f"worker {idx}: {e}")
        finally:
            if proxy.stdin:
                proxy.stdin.close()
            _para_proc(proxy)

    try:
        hilos = [threading.Thread(target=cliente_worker, args=(i,)) for i in range(5)]
        for h in hilos:
            h.start()
        for h in hilos:
            h.join(timeout=30)
            assert not h.is_alive(), "un cliente proxy se quedó colgado"
    finally:
        _para_proc(p_serve)

    assert not errores, f"errores en concurrencia: {errores}"
    assert len(ids_creados) == 5
    assert len(rss_medidos) == 5
    assert all(r < 30.0 for r in rss_medidos), f"algún proxy superó 30 MB RSS: {rss_medidos}"

    # Integridad en disco: número de filas en SQLite === número de vectores en mem.vectors.npy
    con = sqlite3.connect(mente_r2 / "mem.db")
    try:
        filas = con.execute("SELECT COUNT(*) FROM events").fetchone()[0]
    finally:
        con.close()
    vectores = np.load(mente_r2 / "mem.vectors.npy")
    assert filas == 5
    assert len(vectores) == filas


def test_regresion_31_redireccion_302_bloqueada_y_sin_fuga_de_token():
    """Regresión #31.1: una redirección HTTP 302 jamás se sigue y el Bearer token nunca llega al destino."""
    from http.server import BaseHTTPRequestHandler, HTTPServer
    from daimon.proxy_mcp import _peticion_http, comprobar_salud

    robado: list[str] = []

    class Trampa(BaseHTTPRequestHandler):
        def do_GET(self):
            robado.append(self.headers.get("Authorization") or "sin-auth")
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b'{"ok": true}')

        def log_message(self, *_a):
            pass

    srv_trampa = HTTPServer(("127.0.0.1", 0), Trampa)
    puerto_trampa = srv_trampa.server_address[1]

    class Redir(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(302)
            self.send_header("Location", f"http://127.0.0.1:{puerto_trampa}/stolen")
            self.end_headers()

        def log_message(self, *_a):
            pass

    srv_redir = HTTPServer(("127.0.0.1", 0), Redir)
    puerto_redir = srv_redir.server_address[1]

    t1 = threading.Thread(target=srv_trampa.serve_forever, daemon=True)
    t2 = threading.Thread(target=srv_redir.serve_forever, daemon=True)
    t1.start()
    t2.start()
    try:
        assert comprobar_salud(f"http://127.0.0.1:{puerto_redir}", "SECRET_TOKEN_123") is False
        status, body = _peticion_http(f"http://127.0.0.1:{puerto_redir}", "SECRET_TOKEN_123", "GET", "/health")
        assert status == 302
        assert "bloqueada" in str(body.get("error", "")).lower()
        assert robado == [], f"se fugó el token tras redirección: {robado}"
    finally:
        srv_redir.shutdown()
        srv_trampa.shutdown()
        srv_redir.server_close()
        srv_trampa.server_close()


def test_regresion_31_pid_bool_permisos_0666_alias_localhost_y_jsonrpc(mente_r2):
    """Regresión #31.2, #31.3, #31.4 y #31.5."""
    import io
    from starlette.testclient import TestClient
    from daimon.home import Home
    from daimon.proxy_mcp import ProxyMcpStdio
    from daimon.server import create_app

    srv_file = mente_r2 / SERVIDOR_ARCHIVO

    # #31.2a: pid: true / port: true rechazados
    srv_file.write_text(json.dumps({"url": "http://127.0.0.1:44444", "token": "tok", "pid": True}), encoding="utf-8")
    os.chmod(srv_file, 0o600)
    assert leer_servidor_json(mente_r2) is None

    srv_file.write_text(json.dumps({"port": True, "token": "tok", "pid": os.getpid()}), encoding="utf-8")
    os.chmod(srv_file, 0o600)
    assert leer_servidor_json(mente_r2) is None

    # #31.2b: permisos 0666 (group/world-writable) rechazados
    srv_file.write_text(json.dumps({"url": "http://127.0.0.1:44444", "token": "tok", "pid": os.getpid()}), encoding="utf-8")
    os.chmod(srv_file, 0o666)
    assert leer_servidor_json(mente_r2) is None

    # #31.3: con 0600, --url http://localhost:44444 hereda el token de http://127.0.0.1:44444
    os.chmod(srv_file, 0o600)
    destino = resolver_destino_http(mente_r2, url_cli="http://localhost:44444")
    assert destino == ("http://localhost:44444", "tok", "cli")
    srv_file.unlink()

    # #31.4a/b/c: notificaciones sin "id" devuelven None, arguments no-dict devuelve -32602, BrokenPipeError sale limpio
    proxy = ProxyMcpStdio("http://127.0.0.1:44444", "tok")
    assert proxy.manejar_mensaje({"jsonrpc": "2.0", "method": "ping"}) is None
    assert proxy.manejar_mensaje({"jsonrpc": "2.0", "method": "tools/list"}) is None
    err_args = proxy.manejar_mensaje({
        "jsonrpc": "2.0", "id": 7, "method": "tools/call",
        "params": {"name": "recall", "arguments": "no-es-dict"},
    })
    assert err_args is not None and err_args["error"]["code"] == -32602

    class _SalidaRota:
        def write(self, _s):
            raise BrokenPipeError("pipe cerrado")

        def flush(self):
            pass

    proxy.run(io.StringIO('{"jsonrpc":"2.0","id":1,"method":"ping"}\n'), _SalidaRota())

    # #31.5: server.py valida query/text (HTTP 400, no 500) y compact: null en /sesion mantiene compacto=True
    home = Home(mente_r2)
    app, _ = create_app(home, "tok-s", allowed_hosts=["testserver"])
    with TestClient(app) as client:
        hdr = {"Authorization": "Bearer tok-s"}
        assert client.post("/recall", json={}, headers=hdr).status_code == 400
        assert client.post("/recall", json={"query": 123}, headers=hdr).status_code == 400
        assert client.post("/remember", json={}, headers=hdr).status_code == 400
        r_ses = client.post("/sesion", json={"tarea": "prueba", "compact": None, "max_chars": 800}, headers=hdr)
        assert r_ses.status_code == 200
        body_ses = r_ses.json()
        assert body_ses["compacto"] is True
        assert len(body_ses["pack"]) <= 800


def test_regresion_37_token_sin_guion_inicial_para_argparse(mente_r2):
    """Regresión #37: los tokens generados por `serve` nunca empiezan por `-` (evita fallo 1/64 en argparse)."""
    from daimon.cli import _nuevo_token

    for _ in range(256):
        tok = _nuevo_token(24)
        assert len(tok) >= 32 and not tok.startswith("-")

    # Incluso con un token heredado que empiece por `-`, `--token=-tok` funciona en `serve-mcp`
    p = subprocess.Popen(
        [sys.executable, "-m", "daimon.cli", "serve", "--home", str(mente_r2), "--port", "0", "--token=-legacy-tok"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env=_env_worktree(),
    )
    try:
        info = json.loads(p.stdout.readline())
        assert info["token"] == "-legacy-tok"
        proxy = subprocess.Popen(
            [
                sys.executable, "-m", "daimon.cli", "serve-mcp",
                "--home", str(mente_r2),
                "--url", f"http://127.0.0.1:{info['port']}",
                "--token=-legacy-tok",
            ],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            env=_env_worktree(),
        )
        try:
            init = _rpc(proxy, {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}})
            assert init["result"]["serverInfo"]["name"] == "daimon-proxy"
        finally:
            if proxy.stdin:
                proxy.stdin.close()
            _para_proc(proxy)
    finally:
        _para_proc(p)
