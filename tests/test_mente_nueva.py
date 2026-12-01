"""Una mente nueva arranca con la configuración que se midió, la abra la app (`serve`), una IA (`serve-mcp`) o `init`.

Antes, la app arrancaba su mente con `serve` y sin config.json: sin los prefijos que pide EmbeddingGemma para buscar
y con otros ajustes del bloque que los que dieron el 0,929 del banco de la memoria. Solo `daimon init` la escribía.
Una mente que ya tiene recuerdos no se toca: cambiar los prefijos con los vectores ya hechos los descuadraría.
"""
from __future__ import annotations

import json

import daimon.cli as cli
from daimon.cli import CONFIG_INIT, main, prepara_mente
from daimon.home import Home
from tests.fakes import fake_encoder


def test_una_carpeta_vacia_recibe_la_configuracion_medida(tmp_path):
    home = tmp_path / "mente"
    assert prepara_mente(home) is True
    assert json.loads((home / "config.json").read_text(encoding="utf-8")) == CONFIG_INIT
    h = Home(home, encoder=fake_encoder(16))
    assert h.lens.query_prefix == "task: search result | query: " and h.lens.doc_prefix == "title: none | text: "
    assert h.thalamus.mmr_lambda == 1.0 and h.thalamus.min_dense == 0.32 and h.thalamus.max_drop == 2.0


def test_una_mente_con_recuerdos_y_sin_configuracion_se_deja_como_esta(tmp_path):
    home = tmp_path / "mente"
    Home(home, encoder=fake_encoder(16))                      # crea mem.db, como una mente de la app de antes
    assert (home / "mem.db").exists() and not (home / "config.json").exists()
    assert prepara_mente(home) is False
    assert not (home / "config.json").exists()


def test_una_configuracion_que_ya_existe_no_se_pisa(tmp_path):
    home = tmp_path / "mente"
    home.mkdir()
    (home / "config.json").write_text('{"encoder": "hash:32"}', encoding="utf-8")
    assert prepara_mente(home) is False
    assert (home / "config.json").read_text(encoding="utf-8") == '{"encoder": "hash:32"}'


def _registra(monkeypatch):
    vistos = []
    monkeypatch.setattr(cli, "asegura_lente", lambda h: vistos.append(("lente", (h / "config.json").exists())))
    monkeypatch.setattr(cli, "serve", lambda h, *a, **k: vistos.append(("serve", (h / "config.json").exists())))
    return vistos


def test_serve_prepara_la_mente_antes_de_mirar_la_lente(monkeypatch, tmp_path):
    vistos = _registra(monkeypatch)
    main(["serve", "--crear", "--home", str(tmp_path / "mente")])
    assert vistos == [("lente", True), ("serve", True)]        # la lente que se baja es la que dice la configuración


def test_serve_mcp_tambien(monkeypatch, tmp_path):
    vistos = _registra(monkeypatch)

    class Servidor:
        def run(self, modo):
            vistos.append(("mcp", modo))

    monkeypatch.setattr("daimon.gate.build_server", lambda home, **_kw: Servidor())
    monkeypatch.setattr("daimon.home.Home", lambda path: None)
    main(["serve-mcp", "--crear", "--home", str(tmp_path / "mente")])
    assert vistos == [("lente", True), ("mcp", "stdio")]
    assert json.loads((tmp_path / "mente" / "config.json").read_text(encoding="utf-8")) == CONFIG_INIT


def test_init_en_una_mente_con_recuerdos_tampoco_cambia_los_prefijos(tmp_path, capsys):
    home = tmp_path / "mente"
    Home(home, encoder=fake_encoder(16))
    cli.init_cmd(home, sin_modelo=True)
    assert not (home / "config.json").exists()
    assert "Ya hay una mente" in capsys.readouterr().out
