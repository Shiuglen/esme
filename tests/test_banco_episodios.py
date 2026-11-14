"""El banco de las tareas parecidas (scripts/banco_episodios.py) mide la mente que se pide: la de la app de antes o una
nueva, con los prefijos de la lente. El umbral del bloque depende de ellos, así que se calibra con las dos."""
from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("banco_episodios", RAIZ / "scripts" / "banco_episodios.py")
banco = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = banco
assert spec.loader is not None
spec.loader.exec_module(banco)


def test_la_configuracion_de_cada_mente():
    from daimon.cli import CONFIG_INIT
    assert banco.config_de("app") == {}
    c = banco.config_de("init")
    assert "encoder" not in c and c["doc_prefix"] == CONFIG_INIT["doc_prefix"] and c["query_prefix"] == CONFIG_INIT["query_prefix"]


def test_el_banco_le_pone_a_la_mente_la_configuracion_pedida(monkeypatch):
    vistas = []
    Home = banco.Home

    def espia(ruta, encoder=None):
        vistas.append(json.loads((Path(ruta) / "config.json").read_text(encoding="utf-8")))
        return Home(ruta, encoder=encoder)

    monkeypatch.setattr(banco, "Home", espia)
    r = banco.corre("hash", ruido=30, config="init")
    assert r["config"] == "init" and len(vistas) == 3
    assert all(v == banco.config_de("init") for v in vistas)
    assert [x["umbral"] for x in r["mentes"]["con bloque"]["barrido"]] == banco.UMBRALES
    assert "mente de init" in banco.tabla(r)
