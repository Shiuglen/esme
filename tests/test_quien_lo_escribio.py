"""Quién escribió cada recuerdo (V1: «el 100 % de los recuerdos dice de dónde viene y quién lo escribió»).

Antes, todo lo que una IA guardaba por MCP quedaba como «mcp»: una IA, sin saber cuál. Ahora dice cuál, y si lo guardó
un motor del Taller, de qué tarea. Es una etiqueta, no una identidad: nunca sube la confianza.
"""
from __future__ import annotations

from types import SimpleNamespace

import pytest
from starlette.testclient import TestClient

from daimon.gate import fuente_mcp
from daimon.home import Home
from daimon.immune import TRUST
from daimon.server import create_app
from tests.fakes import fake_encoder

TOKEN = "t0k3n"


def _ctx(cabeceras=None, cliente: str | None = None):
    sesion = SimpleNamespace(client_params=SimpleNamespace(client_info=SimpleNamespace(name=cliente)) if cliente else None)
    return SimpleNamespace(headers=cabeceras, session=sesion)


class _SinPeticion:
    @property
    def headers(self):
        raise ValueError("Context is not available outside of a request")     # lo que dice mcp fuera de una petición

    session = None


@pytest.mark.parametrize("cabeceras, cliente, fuente", [
    ({"X-Esme-Tarea": "k3j9x2ab", "X-Esme-Motor": "claude-code", "User-Agent": "claude-cli/2.1"}, None, "taller:k3j9x2ab:claude-code"),
    ({"x-esme-tarea": "k3j9x2ab", "x-esme-motor": "Qwen-Code"}, None, "taller:k3j9x2ab:qwen-code"),
    # una tarea que no tiene forma de tarea no se apunta: se queda con lo que diga el cliente
    ({"X-Esme-Tarea": "../../etc", "X-Esme-Motor": "claude-code", "User-Agent": "claude-cli/2.1"}, None, "mcp:claude"),
    ({"X-Esme-Tarea": "k3j9x2ab", "User-Agent": "codex_cli_rs/0.50"}, None, "mcp:codex"),
    # una IA conectada a tu mente desde Ajustes se presenta (compartir.ts): eso manda sobre su User-Agent
    ({"X-Esme-Cliente": "claude-code", "User-Agent": "node"}, None, "mcp:claude-code"),
    ({"x-esme-cliente": "OpenCode", "User-Agent": "claude-cli/2.1"}, None, "mcp:opencode"),
    ({"X-Esme-Cliente": "  ", "User-Agent": "claude-cli/2.1"}, None, "mcp:claude"),
    ({"X-Esme-Cliente": "../_x y/", "User-Agent": "node"}, None, "mcp:x-y"),     # se limpia: nada de rutas ni espacios
    ({"X-Esme-Cliente": "a" * 39 + "-b"}, None, "mcp:" + "a" * 39),              # cortada sin guion al final
    ({"X-Esme-Tarea": "k3j9x2ab", "X-Esme-Motor": "codex", "X-Esme-Cliente": "claude-code"}, None, "taller:k3j9x2ab:codex"),
    ({"user-agent": "Qwen Code/0.1"}, None, "mcp:qwen"),
    (None, "gemini-cli-mcp-client", "mcp:gemini"),
    (None, "Mi Cliente: Raro!", "mcp:mi-cliente-raro"),
    ({"user-agent": "python-httpx/0.28"}, "Mi Cliente", "mcp:mi-cliente"),
    (None, "python", "mcp"),
    (None, None, "mcp"),
])
def test_la_procedencia_dice_quien(cabeceras, cliente, fuente):
    assert fuente_mcp(_ctx(cabeceras, cliente)) == fuente


def test_sin_peticion_queda_como_antes():
    assert fuente_mcp(_SinPeticion()) == "mcp"
    assert fuente_mcp(None) == "mcp"


@pytest.fixture
def puerta(tmp_path):
    home = Home(tmp_path, encoder=fake_encoder(32))
    app, _bus = create_app(home, TOKEN, allowed_hosts=["testserver"])
    with TestClient(app) as c:
        yield c, home


def _remember(c: TestClient, texto: str, **cabeceras) -> dict:
    hdr = {"Authorization": f"Bearer {TOKEN}", "Accept": "application/json, text/event-stream",
           "Content-Type": "application/json", **cabeceras}
    init = {"jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "prueba", "version": "0"}}}
    assert c.post("/mcp", json=init, headers=hdr).status_code == 200
    r = c.post("/mcp", json={"jsonrpc": "2.0", "id": 2, "method": "tools/call",
                             "params": {"name": "remember", "arguments": {"text": texto, "tema": "gestor de paquetes"}}}, headers=hdr)
    assert r.status_code == 200 and "error" not in r.json()
    return r.json()


def _recuerdo(home: Home, texto: str):
    (e,) = [e for e in home.hippo.events() if e.text == texto]
    return e


def test_por_la_puerta_lo_que_guarda_un_motor_del_taller_es_de_su_tarea(puerta):
    c, home = puerta
    _remember(c, "Aquí se instala con pnpm", **{"X-Esme-Tarea": "k3j9x2ab", "X-Esme-Motor": "claude-code"})
    e = _recuerdo(home, "Aquí se instala con pnpm")
    assert e.source == "taller:k3j9x2ab:claude-code"
    assert e.trust == TRUST["ai"]                                  # la etiqueta no sube la confianza
    (h,) = [h for h in home.hechos.vigentes() if h.texto == "Aquí se instala con pnpm"]
    assert (h.tarea, h.motor, h.confianza) == ("k3j9x2ab", "claude-code", TRUST["ai"])


def test_por_la_puerta_una_ia_de_fuera_dice_cual_es(puerta):
    c, home = puerta
    _remember(c, "Aquí se instala con bun", **{"User-Agent": "claude-cli/2.1 (external, cli)"})
    assert _recuerdo(home, "Aquí se instala con bun").source == "mcp:claude"
