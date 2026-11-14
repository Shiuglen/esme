"""El ensayo de una mente de antes con el cerebro de hoy (scripts/ensayo_mente.py): sobre una copia, sin textos."""
from __future__ import annotations

import hashlib
import importlib.util
import json
import sqlite3
import sys
from pathlib import Path

import numpy as np
import pytest

from daimon.home import Home
from daimon.immune import TRUST
from daimon.ingest import Event
from tests.fakes import fake_encoder

RAIZ = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("ensayo_mente", RAIZ / "scripts" / "ensayo_mente.py")
ens = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = ens
_spec.loader.exec_module(ens)

NOTAS = [f"Nota {i}: el proyecto {p} usa {h} para {q} desde hace tiempo y funciona bien." for i, (p, h, q) in enumerate(
    [("tienda", "pnpm", "instalar"), ("blog", "hugo", "publicar"), ("panel", "vite", "compilar"), ("api", "fastify", "servir"),
     ("tienda", "vitest", "probar"), ("blog", "rsync", "desplegar"), ("panel", "zustand", "guardar estado"), ("api", "postgres", "guardar datos")])]


def _ev(texto: str) -> Event:
    return Event(hashlib.sha256(texto.encode()).hexdigest()[:16], texto, "mcp", "note", "2026-10-20T08:00:00+00:00", TRUST["user"])


def _mente_de_antes(tmp_path) -> Path:
    """Una mente como las de antes de los hechos: recuerdos y vectores, sin las tablas nuevas."""
    ruta = tmp_path / "mente"
    home = Home(ruta, encoder=fake_encoder(64))
    home.add([_ev(t) for t in NOTAS] + [_ev("Esto se olvidó hace tiempo, no debe volver nunca."), _ev("Esto dejó de valer y quedó en la historia.")])
    ids = {t: i for i, t in home.hippo.db.execute("SELECT id, text FROM events")}
    home.olvida(ids["Esto se olvidó hace tiempo, no debe volver nunca."])
    home.hippo.obsoleta([ids["Esto dejó de valer y quedó en la historia."]])
    for tabla in ("hechos", "temas", "alias_tema", "episodios"):
        home.hippo.db.execute(f"DROP TABLE IF EXISTS {tabla}")
    home.hippo.db.commit()
    home.hippo.db.close()
    return ruta


def test_una_mente_de_antes_se_abre_con_el_cerebro_de_hoy_y_la_original_no_cambia(tmp_path):
    ruta = _mente_de_antes(tmp_path)
    antes = ens.huellas(ruta)
    r = ens.ensaya(ruta, muestra=6, encoder=fake_encoder(64))
    assert r["bien"] and all(r["pasos"].values()), r["pasos"]
    assert r["antes"] == {"vivos": 8, "historia": 1, "olvidados": 1}
    assert {"hechos", "episodios"} <= set(r["tablas_nuevas"])
    assert r["hecho_de_prueba"] == ["nuevo", "sustituye"]
    assert r["vuelto_a_codificar"]["p50"] > 0.999 and r["se_encuentra"]["entre_cinco"] == r["se_encuentra"]["preguntas"] == 6
    assert ens.huellas(ruta) == antes                                    # ni un byte de la mente de verdad
    con = sqlite3.connect(ruta / "mem.db")
    assert "hechos" not in {x[0] for x in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    con.close()
    texto = ens.tabla(r) + json.dumps(r, ensure_ascii=False)
    assert "abre esta mente sin perder nada" in ens.tabla(r)
    for palabra in ("pnpm", "fastify", "zustand", "olvidó", "postgres"):
        assert palabra not in texto                                      # nunca un texto de la mente


def test_si_algo_toca_la_mente_original_el_ensayo_lo_dice(tmp_path, monkeypatch):
    ruta = _mente_de_antes(tmp_path)
    de_verdad = ens.Home

    def torpe(path, encoder=None):               # un cerebro que escribiera donde no debe
        (ruta / "config.json").write_text('{"tocado": true}', encoding="utf-8")
        return de_verdad(path, encoder=encoder)

    monkeypatch.setattr(ens, "Home", torpe)
    r = ens.ensaya(ruta, muestra=6, encoder=fake_encoder(64))
    assert r["pasos"]["la mente original no cambió"] is False and not r["bien"]
    assert "- NO: la mente original no cambió" in ens.tabla(r)


def test_si_el_cerebro_pierde_un_recuerdo_al_abrir_el_ensayo_lo_dice(tmp_path, monkeypatch):
    ruta = _mente_de_antes(tmp_path)
    de_verdad = ens.Home

    def desmemoriado(path, encoder=None):        # una migración que se dejara un recuerdo por el camino
        con = sqlite3.connect(Path(path) / "mem.db")
        con.execute("UPDATE events SET deleted=1 WHERE row=(SELECT MIN(row) FROM events WHERE deleted=0)")
        con.commit()
        con.close()
        return de_verdad(path, encoder=encoder)

    monkeypatch.setattr(ens, "Home", desmemoriado)
    r = ens.ensaya(ruta, muestra=6, encoder=fake_encoder(64))
    assert r["pasos"]["los mismos recuerdos"] is False and not r["bien"]
    assert r["pasos"]["la mente original no cambió"] is True               # lo perdió la copia, no la mente


def test_si_la_lente_no_es_la_que_hizo_los_vectores_lo_dice(tmp_path):
    ruta = _mente_de_antes(tmp_path)
    enc, dim = fake_encoder(64)
    otra = (lambda textos: np.asarray(enc([t[::-1] for t in textos])), dim)      # otra lente: mismos tamaños, otro espacio
    r = ens.ensaya(ruta, muestra=6, encoder=otra)
    assert not r["bien"] and r["pasos"]["la lente es la misma"] is False and r["pasos"]["buscando sale lo guardado"] is False
    assert r["pasos"]["los mismos recuerdos"] and r["pasos"]["la mente original no cambió"]
    assert "NO está lista" in ens.tabla(r) and "- NO: la lente es la misma" in ens.tabla(r)


def test_sin_mente_lo_dice_y_las_huellas_ven_cualquier_cambio(tmp_path):
    with pytest.raises(SystemExit, match="falta mem.db"):
        ens.ensaya(tmp_path)
    ruta = _mente_de_antes(tmp_path)
    antes = ens.huellas(ruta)
    assert set(antes) >= {"mem.db", "mem.vectors.npy"}
    (ruta / "config.json").write_text("{}", encoding="utf-8")
    assert ens.huellas(ruta) != antes
