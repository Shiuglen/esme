"""La procedencia de una mente (V1: «el 100 % de los recuerdos dice de dónde viene y quién lo escribió»).

`scripts/procedencia.py` la cuenta en una mente de verdad. Lo que se fija aquí: cada etiqueta que escribe la mente cae en
su clase, solo «una IA sin nombre» y «sin procedencia» no cumplen, lo olvidado no cuenta y lo que dejó de valer sí, y
nunca se toca la mente ni se enseña un texto.
"""
from __future__ import annotations

import hashlib
import importlib.util
import sys
from pathlib import Path

import pytest

from daimon.home import Home
from daimon.immune import TRUST
from daimon.ingest import Event
from tests.fakes import fake_encoder

RAIZ = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("procedencia", RAIZ / "scripts" / "procedencia.py")
proc = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = proc
_spec.loader.exec_module(proc)


@pytest.mark.parametrize("fuente, confianza, esperada", [
    ("mcp", TRUST["user"], "tú"),                       # lo que escribes en Esme (REST /remember)
    ("tú", 0.9, "tú"),
    ("encargo", TRUST["user"], "tú"),
    ("mcp", TRUST["ai"], "una IA sin nombre"),          # lo de antes de #125, o una IA que no se presenta
    ("mcp:claude-code", TRUST["ai"], "una IA con nombre"),
    ("mcp:claude-code", TRUST["user"], "una IA con nombre"),   # la etiqueta no la vuelve tuya
    ("taller:k3j9x2ab:codex", TRUST["ai"], "una tarea"),
    ("taller:k3j9x2ab", TRUST["user"], "una tarea"),     # el desenlace de una tarea sin IA apuntada (episodios.py)
    ("equipo", TRUST["user"], "tu equipo"),
    ("equipo:lecciones", TRUST["user"], "tu equipo"),
    ("sueño", 0.6, "Esme"),
    ("repeticion", TRUST["user"], "Esme"),
    ("chatgpt:6a1f", TRUST["file"], "importado"),
    ("rea:comparacion:abc", TRUST["file"], "importado"),
    ("https://x.com/i/bookmarks", TRUST["web"], "importado"),
    ("/home/ana/notas/decisiones.md", TRUST["file"], "un fichero"),
    ("C:\\notas\\plan.md", TRUST["file"], "un fichero"),
    ("", TRUST["ai"], "sin procedencia"),
    (None, None, "sin procedencia"),
    ("mcp:", TRUST["ai"], "sin procedencia"),           # una etiqueta a medias no dice quién
    ("taller:../x", TRUST["ai"], "sin procedencia"),
    ("agente", TRUST["ai"], "sin procedencia"),
])
def test_cada_etiqueta_cae_en_su_clase(fuente, confianza, esperada):
    assert proc.clase(fuente, confianza) == esperada


def test_solo_no_cumplen_la_ia_sin_nombre_y_lo_que_no_dice_nada():
    r = proc.cuenta([("mcp", 1.0), ("mcp", 0.4), ("mcp", 0.4), ("mcp:claude", 0.4), ("", 0.4)])
    assert (r["recuerdos"], r["cumplen"], r["porcentaje"]) == (5, 2, 40.0)
    assert r["clases"] == {"tú": 1, "una IA con nombre": 1, "una IA sin nombre": 2, "sin procedencia": 1}
    assert r["sin_cumplir"] == {"mcp": 2, "(vacía)": 1}
    assert proc.cuenta([])["porcentaje"] is None


def _ev(texto: str, fuente: str, confianza: float) -> Event:
    return Event(hashlib.sha256(texto.encode()).hexdigest()[:16], texto, fuente, "note", "2026-11-14T08:00:00+00:00", confianza)


def test_de_punta_a_punta_en_una_mente(tmp_path):
    home = Home(tmp_path / "mente", encoder=fake_encoder(32))
    home.add([_ev("Uso pnpm en la tienda.", "mcp", TRUST["user"]),
              _ev("El despliegue va por Vercel.", "mcp:claude-code", TRUST["ai"]),
              _ev("La tienda tiene tests en Vitest.", "taller:k3j9x2ab:codex", TRUST["ai"]),
              _ev("Algo que guardó una IA sin presentarse.", "mcp", TRUST["ai"]),
              _ev("Mi hermana se llama Lucía.", "mcp", TRUST["ai"]),
              _ev("Esto dejó de valer.", "mcp:gemini", TRUST["ai"])])
    ids = {t: i for i, t in home.hippo.db.execute("SELECT id, text FROM events")}
    home.olvida(ids["Algo que guardó una IA sin presentarse."])          # lo olvidado no cuenta
    home.hippo.obsoleta([ids["Esto dejó de valer."]])                     # lo que dejó de valer, sí
    antes = (tmp_path / "mente" / "mem.db").read_bytes()
    home.hippo.db.close()

    r = proc.lee(tmp_path / "mente")
    assert r["recuerdos"] == 5 and r["cumplen"] == 4 and r["porcentaje"] == 80.0
    assert r["clases"] == {"tú": 1, "una tarea": 1, "una IA con nombre": 2, "una IA sin nombre": 1}
    assert proc.lee(tmp_path / "mente" / "mem.db") == r                  # la carpeta o el fichero
    assert (tmp_path / "mente" / "mem.db").read_bytes() == antes          # solo se lee
    texto = proc.tabla(r)
    assert "4 de 5 recuerdos" in texto and "80,0 %" in texto and "«mcp» (1)" in texto
    assert "Lucía" not in texto and "Vercel" not in texto                # nunca un texto, solo etiquetas


def test_sin_mente_lo_dice(tmp_path):
    with pytest.raises(SystemExit, match="falta mem.db"):
        proc.lee(tmp_path)
    assert proc.tabla(proc.cuenta([])) == "La mente no tiene recuerdos."


def test_la_mente_se_abre_solo_para_leer(tmp_path, monkeypatch):
    """Se lee la mente de operador mientras Esme la usa: la conexión del guion no puede escribir nada."""
    Home(tmp_path / "mente", encoder=fake_encoder(32)).hippo.db.close()
    conectar, puede_escribir = proc.sqlite3.connect, []

    def espia(*a, **k):
        con = conectar(*a, **k)
        try:
            con.execute("CREATE TABLE _prueba(x)")
            puede_escribir.append(True)
        except proc.sqlite3.OperationalError:
            puede_escribir.append(False)
        return con

    monkeypatch.setattr(proc.sqlite3, "connect", espia)
    assert proc.lee(tmp_path / "mente")["recuerdos"] == 0
    assert puede_escribir == [False]
