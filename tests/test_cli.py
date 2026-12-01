from pathlib import Path

import pytest

from daimon.cli import ingest_cmd, main
from daimon.ingest import Event
from tests.fakes import fake_encoder

FIX = Path(__file__).parent / "fixtures"


def test_sueño_cli(tmp_path):
    import json
    home = tmp_path / "mente"
    home.mkdir()
    (home / "config.json").write_text('{"encoder": "hash:32"}', encoding="utf-8")
    from daimon.home import Home
    h = Home(home)
    h.add([Event("id1", "Usuario revisa la Prueba 0 con Laya", "t", "note", "2026-10-01T10:00:00Z", 0.8),
           Event("id2", "Usuario revisa la Prueba 0 con Laya otra vez", "t", "user_msg", "2026-10-02T10:00:00Z", 0.8),
           Event("id3", "Usuario revisa la Prueba 0 con Laya bien", "t", "note", "2026-10-03T10:00:00Z", 0.8)])
    import io, contextlib
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        main(["sueño", "--home", str(home)])
    salida = json.loads(buf.getvalue().split("sueño: ", 1)[1])
    assert salida["personas"] >= 1 and salida["energia"] > 0


def test_rea_cli_absorbe_un_programa(tmp_path, monkeypatch):
    """El espejo a mano, para un script o un cron: igual que la herramienta del agente."""
    import json, io, contextlib
    from daimon import rea as rea_mod
    monkeypatch.setattr(rea_mod, "analizar", lambda ruta, **k: {
        "evidence_id": "ev1", "subject": {"name": "app", "local_path": "/tmp/app"},
        "normalized_result": {"summary": {"ipc": {"literal_channels": 1}}, "graph": {"nodes": []},
                              "semantic_graph": {"nodes": [], "unknowns": []}}})
    home = tmp_path / "mente"
    home.mkdir()
    (home / "config.json").write_text('{"encoder": "hash:32"}', encoding="utf-8")   # el codificador de verdad tarda 20 s
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        main(["rea", "--home", str(home), "--motivo", "curiosidad", "/tmp/app"])
    r = json.loads(buf.getvalue())
    assert r["added"] > 0 and r["fuente"].startswith("rea:")


def test_rea_compara_cli(tmp_path, monkeypatch):
    """La comparación a mano: dos absorciones y la pregunta «qué cambió»."""
    import json, io, contextlib
    from daimon import rea as rea_mod
    base = {"evidence_id": "ev1", "subject": {"name": "app", "local_path": "/tmp/app"},
            "normalized_result": {"summary": {"ipc": {"literal_channels": 1}}, "graph": {"nodes": [
                {"kind": "ipc-channel", "observations": [
                    {"label": "hilos:buscar", "properties": {"channel": "hilos:buscar", "mode": "handle"}, "evidence": {}}]}]},
                "semantic_graph": {"nodes": [], "unknowns": []}}}
    otro = json.loads(json.dumps(base))
    otro["normalized_result"]["graph"]["nodes"].append({"kind": "ipc-channel", "observations": [
        {"label": "canal:nuevo", "properties": {"channel": "canal:nuevo", "mode": "handle"}, "evidence": {}}]})
    Absorption = []
    monkeypatch.setattr(rea_mod, "analizar", lambda ruta, **k: Absorption.pop(0))
    home = tmp_path / "mente"
    home.mkdir()
    (home / "config.json").write_text('{"encoder": "hash:32"}', encoding="utf-8")
    Absorption.extend([base, otro])
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        main(["rea", "--home", str(home), "/tmp/app"])
    Absorption.extend([base, otro])
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        main(["rea-compara", "--home", str(home), "/tmp/app"])
    r = json.loads(buf.getvalue())
    assert r["added"] > 0 and "`canal:nuevo`" in r["texto"]


def test_ingest_x_cli(tmp_path):
    import json, io, contextlib
    homepage = tmp_path / "mente"
    cosecha = tmp_path / "x.json"
    cosecha.write_text(json.dumps({"tabs": [{"url": "https://x.com/i/bookmarks", "posts": [
        {"author": "Ana", "text": "memoria de agentes", "url": "https://x.com/a/status/1", "date": "2026-10-19T10:00:00Z"},
    ]}]}), encoding="utf-8")
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        main(["ingest-x", "--crear", "--home", str(homepage), str(cosecha)])
    assert "recuerdos nuevos de X: 1" in buf.getvalue()


def test_ingest_cmd(tmp_path):
    n = ingest_cmd(tmp_path / "home", [FIX], encoder=fake_encoder(32))
    assert n >= 3
    assert ingest_cmd(tmp_path / "home", [FIX], encoder=fake_encoder(32)) == 0   # idempotente


def test_help():
    with pytest.raises(SystemExit) as e:
        main(["--help"])
    assert e.value.code == 0


def test_serve_arranca_y_responde(tmp_path):
    import json, subprocess, sys, urllib.request, os
    home = tmp_path / "home"; home.mkdir()
    (home / "config.json").write_text('{"encoder": "hash:32"}')
    env = dict(os.environ)
    p = subprocess.Popen([sys.executable, "-m", "daimon.cli", "serve", "--home", str(home), "--port", "0"],
                         stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, env=env)
    try:
        info = json.loads(p.stdout.readline())
        req = urllib.request.Request(f"http://127.0.0.1:{info['port']}/health",
                                     headers={"Authorization": f"Bearer {info['token']}"})
        assert json.loads(urllib.request.urlopen(req, timeout=10).read())["ok"] is True
    finally:
        p.terminate(); p.wait(10)


def _arranca_serve(home, extra_env=None):
    import subprocess, sys, os
    env = dict(os.environ, **(extra_env or {}))
    return subprocess.Popen([sys.executable, "-m", "daimon.cli", "serve", "--home", str(home), "--port", "0"],
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env)


def _home_tmp(tmp_path):
    home = tmp_path / "home"; home.mkdir(exist_ok=True)
    (home / "config.json").write_text('{"encoder": "hash:32"}')
    return home


def test_serve_se_apaga_con_sigterm(tmp_path):
    import json, signal, socket
    p = _arranca_serve(_home_tmp(tmp_path))
    s = None
    try:
        info = json.loads(p.stdout.readline())
        s = socket.create_connection(("127.0.0.1", info["port"]), timeout=10)
        s.sendall(f"GET /events HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {info['token']}\r\n\r\n".encode())
        assert b"200" in s.recv(4096)      # el flujo SSE queda abierto
        p.send_signal(signal.SIGTERM)
        p.wait(5)                          # TimeoutExpired si se cuelga
    finally:
        if s: s.close()
        if p.poll() is None: p.kill(); p.wait()


def test_serve_muere_si_muere_su_padre(tmp_path):
    import os, signal, subprocess, sys, time
    home = _home_tmp(tmp_path)
    codigo = (
        "import subprocess, sys, os, time\n"
        "env = dict(os.environ, DAIMON_PARENT_PID=str(os.getpid()))\n"
        f"p = subprocess.Popen([sys.executable, '-m', 'daimon.cli', 'serve', '--home', {str(home)!r}, '--port', '0'],"
        " stdout=subprocess.PIPE, env=env, text=True)\n"
        "p.stdout.readline()\n"
        "print(p.pid, flush=True)\n"
        "time.sleep(60)\n")
    padre = subprocess.Popen([sys.executable, "-c", codigo], stdout=subprocess.PIPE, text=True)
    hijo = None
    try:
        hijo = int(padre.stdout.readline().split()[0])
        padre.kill(); padre.wait()
        fin = time.time() + 5
        while time.time() < fin:
            try:
                os.kill(hijo, 0)
                if open(f"/proc/{hijo}/stat").read().rsplit(")", 1)[1].split()[0] == "Z":
                    break
            except (ProcessLookupError, FileNotFoundError):
                break
            time.sleep(0.2)
        else:
            raise AssertionError("serve sigue vivo tras morir su padre")
    finally:
        if hijo:
            try: os.kill(hijo, signal.SIGKILL)
            except ProcessLookupError: pass


def test_dos_cerebros_no_comparten_mente(tmp_path):
    import json
    home = _home_tmp(tmp_path)
    p1 = _arranca_serve(home)
    try:
        json.loads(p1.stdout.readline())
        snap = lambda: {f.name: (f.stat().st_mtime_ns, f.stat().st_size) for f in home.iterdir() if f.name != ".cerebro.lock"}
        antes = snap()
        p2 = _arranca_serve(home)
        _, err = p2.communicate(timeout=5)
        assert p2.returncode == 3
        assert "ya hay un cerebro usando esta mente" in err
        assert antes == snap()
    finally:
        p1.terminate()
        try: p1.wait(10)
        except Exception: p1.kill()


# ---- La primera vez de una mente nueva ----

def test_init_crea_la_mente_y_no_toca_nada_que_existiera(tmp_path, capsys):
    """`daimon init` deja una mente usable y, si ya había una, no la pisa."""
    import json

    from daimon.cli import init_cmd
    home = tmp_path / "mente"
    init_cmd(home, sin_modelo=True)
    cfg = json.loads((home / "config.json").read_text(encoding="utf-8"))
    # la Lente buena (la ONNX local), que es la que mide mejor y no depende de Ollama
    assert cfg["encoder"] == "onnx:embeddinggemma-300m"
    salida = capsys.readouterr().out
    assert "Mente creada" in salida
    assert "daimon serve-mcp" in salida      # dice cómo se usa
    # y si ya existe, no la toca
    antes = (home / "config.json").read_text(encoding="utf-8")
    init_cmd(home, sin_modelo=True)
    assert (home / "config.json").read_text(encoding="utf-8") == antes
    assert "Ya hay una mente" in capsys.readouterr().out


def test_rea_shell_pasa_las_opciones_de_rea_sin_que_argparse_se_meta(monkeypatch):
    """Lo que sigue son las opciones **de REA** (`--format json`): argparse no las debe tocar."""
    from daimon import cli
    from daimon import rea as rea_mod
    llamado = {}

    def falso(command, **kwargs):
        llamado["command"] = command
        return (0, "salida", "")

    monkeypatch.setattr(rea_mod, "correr", falso)
    assert cli.rea_shell_cmd(["--format", "json", "analyze", "algo.asar"]) == 0
    # el comando de REA va tal cual, con sus opciones y sin que argparse se entrometa
    assert llamado["command"][-4:] == ["--format", "json", "analyze", "algo.asar"]


def test_rea_shell_acepta_el_separador_y_el_fin_de_tiempo(monkeypatch):
    from daimon import cli
    from daimon import rea as rea_mod
    llamado = {}

    def falso(command, **kwargs):
        llamado["command"] = command
        llamado["timeout"] = kwargs.get("timeout")
        return (0, "", "")

    monkeypatch.setattr(rea_mod, "correr", falso)
    cli.rea_shell_cmd(["--timeout=30", "--", "analyze", "algo.asar"])
    assert llamado["timeout"] == 30
    assert llamado["command"][-2:] == ["analyze", "algo.asar"]


# ---- El primer arranque de alguien nuevo: la Lente no está (7-nov-2026) ----
# `daimon serve` escribía «La Lente … se baja ahora» por la salida estándar, antes de la línea JSON {port, token}.
# La app lee la salida estándar como su canal de anuncio: tomaba el aviso por el anuncio, fallaba al leerlo y ya
# no volvía a escuchar. Todo probador nuevo se quedaba sin mente en su primera sesión. Y `serve-mcp` habla MCP
# por la salida estándar: el mismo aviso le rompía el protocolo a Claude Code.

def test_lente_que_necesita_sale_de_la_configuracion(tmp_path):
    from daimon.cli import lente_que_necesita
    def con(cfg):
        h = tmp_path / str(len(list(tmp_path.iterdir()))); h.mkdir()
        if cfg is not None:
            (h / "config.json").write_text(cfg)
        return lente_que_necesita(h)
    assert con(None) == "embeddinggemma-300m"                           # la de por defecto
    assert con('{}') == "embeddinggemma-300m"
    assert con('{"encoder": "onnx:embeddinggemma-300m"}') == "embeddinggemma-300m"
    assert con('{"encoder": "ollama:embeddinggemma"}') == "embeddinggemma-300m"   # la propia, sin Ollama
    assert con('{"encoder": "hash:32"}') is None                        # no usa ninguna: no se baja nada
    assert con('{"encoder": "minishlab/potion-multilingual-128M"}') is None
    assert con('{"encoder": "ollama:nomic-embed-text"}') is None        # esa la sirve Ollama, no una Lente propia


def test_sin_lente_que_bajar_no_se_baja_nada(monkeypatch, tmp_path):
    import daimon.cli as cli
    (tmp_path / "config.json").write_text('{"encoder": "hash:32"}')
    monkeypatch.setattr("daimon.modelos.esta_instalado", lambda nombre: False)
    monkeypatch.setattr("daimon.modelos.bajar_modelo", lambda *a, **k: (_ for _ in ()).throw(AssertionError("no debía bajar")))
    cli.asegura_lente(tmp_path)


def test_el_aviso_de_la_lente_va_por_la_salida_de_errores(monkeypatch, tmp_path, capsys):
    """La salida estándar es el canal del anuncio (serve) y del protocolo (serve-mcp): nada más puede ir por ahí."""
    import daimon.cli as cli
    monkeypatch.setattr("daimon.modelos.esta_instalado", lambda nombre: False)
    def bajar(nombre, destino=None, progreso=None):
        progreso("Bajando la lente…")
    monkeypatch.setattr("daimon.modelos.bajar_modelo", bajar)
    cli.asegura_lente(tmp_path)
    salida = capsys.readouterr()
    assert salida.out == ""
    assert "[estado] La Lente «embeddinggemma-300m» no está todavía" in salida.err
    assert "[estado] Bajando la lente…" in salida.err


def test_si_no_se_puede_bajar_la_lente_lo_dice_y_sale_con_su_codigo(monkeypatch, tmp_path, capsys):
    import daimon.cli as cli
    monkeypatch.setattr("daimon.modelos.esta_instalado", lambda nombre: False)
    def bajar(nombre, destino=None, progreso=None):
        raise OSError("403 Forbidden")
    monkeypatch.setattr("daimon.modelos.bajar_modelo", bajar)
    with pytest.raises(SystemExit) as e:
        cli.asegura_lente(tmp_path)
    assert e.value.code == cli.SIN_LENTE
    err = capsys.readouterr().err
    assert "[estado] No pude bajar la Lente «embeddinggemma-300m»" in err
    assert "403 Forbidden" in err


def test_serve_sin_lente_anuncia_en_la_primera_linea(tmp_path):
    """El caso real, de punta a punta: una mente que no necesita la Lente, en un equipo que no la tiene."""
    import json, subprocess, sys, os
    home = _home_tmp(tmp_path)
    env = dict(os.environ, ESME_MODELOS=str(tmp_path / "sin-modelos"))
    p = subprocess.Popen([sys.executable, "-m", "daimon.cli", "serve", "--home", str(home), "--port", "0"],
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env)
    try:
        info = json.loads(p.stdout.readline())
        assert set(info) == {"port", "token"}
    finally:
        p.terminate(); p.wait(10)


def test_por_tuberia_la_salida_va_en_utf8_aunque_el_sistema_use_cp1252(monkeypatch):
    # En Windows, Python 3.13 escribe en cp1252 por una tubería: «✔» tumbaba un print y la app leía «» rotos.
    import io
    import sys
    import daimon.cli as cli
    out = io.TextIOWrapper(io.BytesIO(), encoding="cp1252")
    err = io.TextIOWrapper(io.BytesIO(), encoding="cp1252")
    monkeypatch.setattr(sys, "stdout", out)
    monkeypatch.setattr(sys, "stderr", err)
    cli.salida_que_no_revienta()
    print("fin ✔ → 中文")
    cli.estado("La Lente «x» baja")
    out.flush(); err.flush()
    assert out.buffer.getvalue() == "fin ✔ → 中文\n".encode("utf-8")
    assert err.buffer.getvalue() == "[estado] La Lente «x» baja\n".encode("utf-8")


def test_una_consola_de_verdad_no_se_toca(monkeypatch):
    import io
    import sys
    import daimon.cli as cli

    class Consola(io.TextIOWrapper):
        def isatty(self):
            return True
    con = Consola(io.BytesIO(), encoding="cp1252")
    monkeypatch.setattr(sys, "stdout", con)
    cli.salida_que_no_revienta()
    assert con.encoding == "cp1252"


def test_main_prepara_la_salida_antes_de_nada(monkeypatch):
    import daimon.cli as cli
    llamadas = []
    monkeypatch.setattr(cli, "salida_que_no_revienta", lambda: llamadas.append(1))
    with pytest.raises(SystemExit):
        cli.main(["--help"])
    assert llamadas == [1]
