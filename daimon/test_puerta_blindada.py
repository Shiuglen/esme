"""Pruebas del blindaje de la puerta Mente Viva (`daimon/`):
1. `--home` inexistente falla con código != 0 a menos que se pase `--crear` / `--init`.
2. Protección de `.cerebro.lock` en `serve-mcp` y operaciones de escritura MCP.
3. Modo compacto quirúrgico (`compact=True`, `max_chars=6000`), priorizando hechos vigentes,
   decisiones del usuario y episodios de tareas sobre volcados de `rea:`, con procedencia clara.

Todas las pruebas usan mentes sintéticas temporales bajo `/tmp/esme-swarm-mente` y las borran al acabar.
"""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess
import sys
import uuid
from pathlib import Path

import pytest
from starlette.testclient import TestClient

from daimon import cli
from daimon.cerrojo import CerrojoOcupado, cerrojo_mente
from daimon.compacto import MAX_CHARS_COMPACTO, componer_compacto
from daimon.gate import build_server, recall_tool, recuerda
from daimon.home import Home
from daimon.immune import TRUST
from daimon.ingest import Event
from daimon.server import create_app

RAIZ_WORKTREE = Path(__file__).resolve().parents[1]
BASE_TMP = Path("/tmp/esme-swarm-mente")


@pytest.fixture
def mente_tmp():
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


def _env_worktree() -> dict[str, str]:
    env = dict(os.environ)
    anterior = env.get("PYTHONPATH", "")
    env["PYTHONPATH"] = f"{RAIZ_WORKTREE}{os.pathsep}{anterior}" if anterior else str(RAIZ_WORKTREE)
    return env


def test_home_inexistente_falla_sin_crear_salvo_flag_explicito(capsys):
    BASE_TMP.mkdir(parents=True, exist_ok=True)
    inexistente = BASE_TMP / f"no-existe-{uuid.uuid4().hex[:8]}"
    try:
        for argv in (
            ["serve-mcp", "--home", str(inexistente)],
            ["serve", "--home", str(inexistente)],
            ["recall", "--home", str(inexistente), "algo"],
            ["remember", "--home", str(inexistente), "dato"],
        ):
            with pytest.raises(SystemExit) as exc:
                cli.main(argv)
            assert exc.value.code == cli.SIN_MENTE
            err = capsys.readouterr().err
            assert "no existe la mente" in err
            assert "--crear" in err
            assert not inexistente.exists(), f"{argv[0]} no debe crear la carpeta en silencio"

        # Con --crear (o --init) sí se crea de forma explícita
        creada = cli.exige_home(inexistente, crear=True)
        assert creada.is_dir() and (creada / "config.json").exists()

        # También --init funciona en CLI (probado con remember sobre nueva carpeta)
        otra = BASE_TMP / f"con-init-{uuid.uuid4().hex[:8]}"
        try:
            otra_cfg = otra
            cli.exige_home(otra_cfg, crear=True)
            (otra_cfg / "config.json").write_text('{"encoder": "hash:32"}', encoding="utf-8")
            cli.main(["remember", "--home", str(otra_cfg), "recuerdo creado tras init"])
            assert "recuerdo creado tras init" in cli.recall_cmd(otra_cfg, "recuerdo creado")
        finally:
            shutil.rmtree(otra, ignore_errors=True)
    finally:
        shutil.rmtree(inexistente, ignore_errors=True)


def test_serve_mcp_toma_cerrojo_y_rechaza_segundo_proceso(mente_tmp):
    """Si `serve` (u otro proceso) ya tiene `.cerebro.lock`, `serve-mcp --sin-proxy` (apertura local)
    sale con código 3 sin corromper la mente."""
    p_serve = subprocess.Popen(
        [sys.executable, "-m", "daimon.cli", "serve", "--home", str(mente_tmp), "--port", "0"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env=_env_worktree(),
    )
    try:
        linea = p_serve.stdout.readline()
        assert linea, f"serve no anunció puerto: {p_serve.stderr.read()}"
        info = json.loads(linea)
        assert info["port"] > 0

        res = subprocess.run(
            [sys.executable, "-m", "daimon.cli", "serve-mcp", "--sin-proxy", "--home", str(mente_tmp)],
            capture_output=True,
            text=True,
            timeout=10,
            env=_env_worktree(),
        )
        assert res.returncode == cli.MENTE_OCUPADA
        assert "ya hay un cerebro usando esta mente" in res.stderr
    finally:
        p_serve.terminate()
        try:
            p_serve.wait(10)
        except subprocess.TimeoutExpired:
            p_serve.kill()
            p_serve.wait()


def test_escritura_mcp_bloquea_si_otro_proceso_tiene_cerrojo_y_es_reentrante(mente_tmp):
    """Las escrituras MCP (`remember`, `feedback`) respetan `.cerebro.lock` entre procesos y son reentrantes en el mismo."""
    home = Home(mente_tmp)
    srv = build_server(home)

    # Reentrancia dentro del mismo proceso (como ocurre bajo `serve` o `serve-mcp`)
    with cerrojo_mente(mente_tmp):
        with cerrojo_mente(mente_tmp):
            res = asyncio.run(srv.call_tool("remember", {"text": "Decisión reentrante válida", "kind": "decision"}))
            assert "rechazado: cerrojo ocupado" not in str(res)
    assert len(home.hippo) == 1

    # Otro proceso sostiene `.cerebro.lock`: la escritura MCP debe rechazarse sin tocar mem.db ni mem.vectors.npy
    script = (
        "import sys, time\n"
        "from pathlib import Path\n"
        "from daimon.cerrojo import cerrojo_mente\n"
        f"with cerrojo_mente(Path({str(mente_tmp)!r})):\n"
        "    print('LOCKED', flush=True)\n"
        "    sys.stdin.readline()\n"
    )
    holder = subprocess.Popen(
        [sys.executable, "-c", script],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env=_env_worktree(),
    )
    try:
        assert holder.stdout.readline().strip() == "LOCKED"
        with pytest.raises(CerrojoOcupado):
            with cerrojo_mente(mente_tmp, espera=0.05):
                pass
        res_bloqueado = asyncio.run(srv.call_tool("remember", {"text": "No debe escribirse bajo contención"}))
        assert "cerrojo ocupado" in str(res_bloqueado).lower()
        assert len(home.hippo) == 1
    finally:
        if holder.stdin:
            holder.stdin.write("bye\n")
            holder.stdin.flush()
        holder.wait(timeout=5)


def test_modo_compacto_quirurgico_prioriza_hechos_decisiones_y_episodios_sobre_rea(mente_tmp):
    """Replica el defecto del 15-nov (volcados masivos de REA > 90 KB) y comprueba que el modo
    compacto se mantiene <= 6.000 chars, pone hechos/decisiones/episodios delante y muestra procedencia."""
    home = Home(mente_tmp)

    # 30 volcados masivos de REA (~96 KB) nombrando "esme" y "main"
    volcados = []
    for i in range(30):
        cuerpo = (
            f"Informe REA de esme-main bloque {i}: canales IPC, lista de ficheros y símbolos "
            + ("modulo_esme_main_ipc_handler_extra " * 90)
        )
        volcados.append(
            Event(
                f"rea{i:04d}000000000",
                cuerpo,
                "rea:esme-main-5b62e6",
                "doc",
                "2026-11-10T12:00:00+00:00",
                TRUST["file"],
            )
        )
    home.add(volcados)

    # Un hecho vigente fijado, una decisión explícita del usuario y un episodio de tarea
    recuerda(
        home,
        "Esme usa un único cerebro compartido con recall compacto de 1500 fichas",
        kind="hecho",
        source="tú",
        trust=TRUST["user"],
        tema="diseño de Esme",
    )
    home.add([
        Event(
            "dec0000000000001",
            "operador decidió sobre el diseño de Esme priorizar decisiones del usuario y hechos vigentes",
            "tú",
            "decision",
            "2026-11-14T18:30:00+00:00",
            TRUST["user"],
        )
    ])
    home.episodios.apunta({
        "tarea": "t-esme-01",
        "titulo": "Conectar la mente de diseño de Esme al harness",
        "motor": "claude-code",
        "modelo": "claude-code/sonnet",
        "veredicto": "te-lo-quedaste",
        "recibo": "verificado",
        "correcciones": ["limitar recall a 6000 caracteres y ocultar volcados de REA al principio"],
    })

    consulta = "¿Qué decidió operador sobre el diseño de Esme?"
    res = componer_compacto(home, consulta, max_chars=MAX_CHARS_COMPACTO)
    texto = res["texto"]

    assert 0 < len(texto) <= MAX_CHARS_COMPACTO
    assert res["tokens"] <= MAX_CHARS_COMPACTO // 4 + 1
    assert "[hechos vigentes]" in texto
    assert "único cerebro compartido" in texto
    assert "priorizar decisiones del usuario" in texto
    # Procedencia explícita (quién + fecha AAAA-MM-DD)
    assert "usuario · 2026-" in texto
    # Los hechos y decisiones van ANTES que cualquier referencia REA
    pos_hecho = texto.index("único cerebro compartido")
    pos_decision = texto.index("priorizar decisiones del usuario")
    if "[referencias técnicas / REA]" in texto:
        pos_rea = texto.index("[referencias técnicas / REA]")
        assert pos_hecho < pos_rea and pos_decision < pos_rea

    def _texto_mcp(res) -> str:
        if hasattr(res, "content") and res.content:
            return getattr(res.content[0], "text", str(res.content[0]))
        if isinstance(res, tuple) and res and res[0]:
            return getattr(res[0][0], "text", str(res[0][0]))
        return str(res)

    # A través del servidor MCP, `recall` con budget=0 usa modo compacto por defecto (<= 6000 chars)
    srv = build_server(home)
    out_mcp = asyncio.run(srv.call_tool("recall", {"query": consulta, "budget": 0}))
    texto_mcp = _texto_mcp(out_mcp)
    assert len(texto_mcp) <= MAX_CHARS_COMPACTO
    assert "único cerebro compartido" in texto_mcp

    # También `recall_tool(..., compact=True)` y `sesion` respetan el tope
    out_tool = recall_tool(home, consulta, compact=True, max_chars=2000)
    assert len(out_tool) <= 2000
    out_sesion = asyncio.run(srv.call_tool("sesion", {"tarea": consulta, "max_chars": 2400}))
    texto_sesion = _texto_mcp(out_sesion)
    assert len(texto_sesion) <= 2400


def test_http_recall_compacto_devuelve_items_con_procedencia(mente_tmp):
    home = Home(mente_tmp)
    recuerda(
        home,
        "Preferimos pruebas con vitest sobre copias aisladas en /tmp",
        kind="preferencia",
        source="mcp:claude-code",
        trust=TRUST["ai"],
        tema="pruebas harness",
    )
    app, _ = create_app(home, "tok-test", allowed_hosts=["testserver"])
    with TestClient(app) as client:
        r = client.post(
            "/recall",
            json={"query": "pruebas vitest", "compact": True, "max_chars": 3000, "who": "esme-harness"},
            headers={"Authorization": "Bearer tok-test"},
        )
        assert r.status_code == 200
        data = r.json()
        assert data["compacto"] is True
        assert len(data["context"]) <= 3000
        assert data["items"]
        primero = data["items"][0]
        assert primero["autor"] == "mcp:claude-code"
        assert len(primero["fecha"]) == 10
        assert "vitest" in primero["texto"]


def test_cerrojo_sin_carrera_entre_hilos_con_barrera(mente_tmp):
    """Regresión #15: dos hilos entrando simultáneamente con Barrier(2) en el mismo proceso nunca deben fallar."""
    import threading

    for _ in range(30):
        barrera = threading.Barrier(2)
        errores: list[Exception] = []

        def trabajador():
            try:
                barrera.wait(timeout=5)
                with cerrojo_mente(mente_tmp):
                    pass
            except Exception as e:
                errores.append(e)

        hilos = [threading.Thread(target=trabajador), threading.Thread(target=trabajador)]
        for h in hilos:
            h.start()
        for h in hilos:
            h.join(timeout=5)
        assert not errores, f"fallos de carrera entre hilos: {errores}"


def test_cli_remember_rechazado_si_serve_tiene_cerrojo(mente_tmp):
    """Regresión #15: escrituras CLI (`remember`) respetan `.cerebro.lock` mientras `serve` está activo."""
    p_serve = subprocess.Popen(
        [sys.executable, "-m", "daimon.cli", "serve", "--home", str(mente_tmp), "--port", "0"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env=_env_worktree(),
    )
    try:
        linea = p_serve.stdout.readline()
        assert linea, f"serve no arrancó: {p_serve.stderr.read()}"
        res = subprocess.run(
            [sys.executable, "-m", "daimon.cli", "remember", "--home", str(mente_tmp), "escritura concurrente"],
            capture_output=True,
            text=True,
            timeout=10,
            env=_env_worktree(),
        )
        assert res.returncode == cli.MENTE_OCUPADA
        assert "ya hay un cerebro usando esta mente" in res.stderr
    finally:
        p_serve.terminate()
        try:
            p_serve.wait(10)
        except subprocess.TimeoutExpired:
            p_serve.kill()
            p_serve.wait()


def test_http_recall_null_y_compacto_256_sin_cortar_pie(mente_tmp):
    """Regresión #15: `max_chars: null` / `budget: null` no provoca HTTP 500, y `max_chars=256` devuelve texto
    válido sin partir nunca el cierre `]` de `[recuerdos: ...]`."""
    home = Home(mente_tmp)
    for i in range(15):
        home.add([
            Event(
                f"dec{i:04d}000000000",
                f"Decisión importante número {i} sobre Esme y su arquitectura compacta",
                "tú",
                "decision",
                "2026-11-15T10:00:00+00:00",
                TRUST["user"],
            )
        ])

    res256 = componer_compacto(home, "Esme arquitectura compacta", max_chars=256)
    texto256 = res256["texto"]
    assert 0 < len(texto256) <= 256
    if "[recuerdos:" in texto256:
        assert texto256.rstrip().endswith("]"), f"pie cortado a medias: {texto256!r}"

    app, _ = create_app(home, "tok-null", allowed_hosts=["testserver"])
    with TestClient(app) as client:
        r = client.post(
            "/recall",
            json={"query": "Esme", "compact": True, "max_chars": None, "budget": None},
            headers={"Authorization": "Bearer tok-null"},
        )
        assert r.status_code == 200
        body = r.json()
        assert body["compacto"] is True
        assert body["max_chars"] <= MAX_CHARS_COMPACTO
        assert 0 < len(body["context"]) <= MAX_CHARS_COMPACTO

        # También si piden max_chars enorme, el servidor en modo compacto acota a MAX_CHARS_COMPACTO
        r_grande = client.post(
            "/recall",
            json={"query": "Esme", "compact": True, "max_chars": 999_999},
            headers={"Authorization": "Bearer tok-null"},
        )
        assert r_grande.status_code == 200
        assert r_grande.json()["max_chars"] == MAX_CHARS_COMPACTO
