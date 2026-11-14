"""Los avisos de choque que sobrarían en una mente de verdad (scripts/avisos_reales.py).

Lo que se fija: las cuentas hechas a mano, que solo se miran los recuerdos vivos de la clase pedida, que la mente se abre
solo para leer y que nunca sale un texto.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import sys
from pathlib import Path

import numpy as np
import pytest

from daimon.home import Home
from daimon.immune import TRUST
from daimon.ingest import Event
from tests.fakes import fake_encoder

RAIZ = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("avisos_reales", RAIZ / "scripts" / "avisos_reales.py")
av = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = av
_spec.loader.exec_module(av)


def test_el_fondo_es_el_vecino_mas_parecido_de_cada_nota_y_lo_casi_repetido_va_aparte():
    a, b, c = [1.0, 0.0], [0.8, 0.6], [0.0, 1.0]
    f = av.fondo(np.array([a, b, c]))
    assert f["n"] == 3 and f["casi_repetidas"] == 0.0
    assert f["vecino"] == pytest.approx([0.6, 0.8, 0.8])               # c→b 0,6; a→b y b→a 0,8
    f = av.fondo(np.array([a, b, c, a]))                               # la cuarta repite la primera
    assert f["casi_repetidas"] == 0.5 and f["vecino"] == pytest.approx([0.6, 0.8])
    assert av.fondo(np.array([a]))["vecino"] == [] == av.fondo(np.zeros((0, 2)))["vecino"]


def test_el_cruce_pone_el_umbral_por_tope_de_avisos_y_cuenta_lo_que_caza():
    vecino = [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.05]
    r = av.cruce(vecino, [0.95, 0.75, 0.65], topes=(0.2, 0.05), rejilla=(0.6, 0.76))
    # tope 20 %: dos notas de diez pueden llevar aviso → el umbral queda justo por encima de 0,7
    t = r["por_tope"]["0.20"]
    assert t == {"umbral": 0.7001, "sobran": 0.2, "caza": 0.6667}       # el umbral que se lee es el que se aplicó
    # tope 5 %: ninguna de diez → justo por encima de la más parecida (0,9); solo caza el choque de 0,95
    t = r["por_tope"]["0.05"]
    assert t == {"umbral": 0.9001, "sobran": 0.0, "caza": 0.3333}
    assert r["por_umbral"] == {"0.60": {"sobran": 0.4, "caza": 1.0}, "0.76": {"sobran": 0.2, "caza": 0.3333}}
    # sin notas o sin choques no revienta
    assert av.cruce([], [0.9], topes=(0.1,), rejilla=(0.5,))["por_umbral"]["0.50"] == {"sobran": None, "caza": 1.0}
    assert av.cruce([0.4], [], topes=(0.1,), rejilla=(0.5,))["por_tope"]["0.10"]["caza"] is None


def _ev(texto: str, fuente: str, confianza: float) -> Event:
    return Event(hashlib.sha256(texto.encode()).hexdigest()[:16], texto, fuente, "note", "2026-11-14T08:00:00+00:00", confianza)


SUYAS = ["Uso pnpm en la tienda y nunca npm.", "Mi hermana se llama Lucía y vive en Vigo.", "Prefiero las respuestas cortas.",
         "El despliegue de la tienda va por Vercel.", "Los viernes no hay reuniones."]


def _mente(tmp_path) -> Path:
    ruta = tmp_path / "mente"
    ruta.mkdir()
    (ruta / "config.json").write_text(json.dumps({"doc_prefix": "D: "}), encoding="utf-8")
    home = Home(ruta, encoder=fake_encoder(32))
    home.add([_ev(t, "mcp", TRUST["user"]) for t in SUYAS]
             + [_ev("Esto lo guardó una IA con nombre.", "mcp:claude-code", TRUST["ai"]),
                _ev("Un trozo de un fichero cualquiera.", "/home/ana/notas.md", TRUST["file"]),
                _ev("Esto se olvidó.", "mcp", TRUST["user"]), _ev("Esto dejó de valer.", "mcp", TRUST["user"])])
    ids = {t: i for i, t in home.hippo.db.execute("SELECT id, text FROM events")}
    home.olvida(ids["Esto se olvidó."])
    home.hippo.obsoleta([ids["Esto dejó de valer."]])
    home.hippo.db.close()
    return ruta


def test_solo_los_recuerdos_vivos_de_la_clase_pedida(tmp_path):
    ruta = _mente(tmp_path)
    textos, V, habia = av.notas(ruta)
    assert sorted(textos) == sorted(SUYAS) and habia == 5 and V.shape == (5, 32)
    assert np.allclose(np.linalg.norm(V, axis=1), 1.0, atol=1e-5)          # los vectores que la mente guardó
    assert av.notas(ruta, clase="un fichero")[0] == ["Un trozo de un fichero cualquiera."]
    assert av.notas(ruta / "mem.db")[2] == 5                                # la carpeta o el fichero
    muestra = av.notas(ruta, tope=3)
    assert len(muestra[0]) == 3 and muestra[2] == 5 and muestra[0] == av.notas(ruta, tope=3)[0]
    with pytest.raises(SystemExit, match="falta mem.db"):
        av.notas(tmp_path / "nada")


def test_de_punta_a_punta_sin_tocar_la_mente_ni_ensenar_un_texto(tmp_path, monkeypatch):
    ruta = _mente(tmp_path)
    antes = {p.name: p.read_bytes() for p in ruta.iterdir() if p.is_file()}
    conectar, puede_escribir = av.sqlite3.connect, []

    def espia(*a, **k):
        con = conectar(*a, **k)
        try:
            con.execute("CREATE TABLE _prueba(x)")
            puede_escribir.append(True)
        except av.sqlite3.OperationalError:
            puede_escribir.append(False)
        return con

    monkeypatch.setattr(av.sqlite3, "connect", espia)
    pedidos: list[str] = []
    enc, dim = fake_encoder(32)

    def codifica(textos):
        pedidos.extend(textos)
        return enc(textos)

    r = av.mide(ruta, encoder=(codifica, dim))
    assert puede_escribir == [False]                                                   # la conexión no puede escribir
    assert {p.name: p.read_bytes() for p in ruta.iterdir() if p.is_file()} == antes    # y nada cambió en la carpeta
    assert r["notas"] == r["habia"] == 5 and r["pares_que_chocan"] == 85 and list(r["formas"]) == list(av.DE_SERIE)
    rec, par = r["formas"]["como los recuerdos"], r["formas"]["parecido"]
    assert rec["instruccion"] is None and par["instruccion"] == "task: sentence similarity | query: "
    # como los recuerdos: las notas no se vuelven a codificar (se usan los vectores guardados); las frases del banco, con el prefijo de la mente
    assert not any(p in SUYAS or p == "D: " + SUYAS[0] for p in pedidos) and "D: Aquí el gestor de paquetes es npm" in pedidos
    # con la instrucción: notas y frases, las dos con ella delante
    assert par["instruccion"] + SUYAS[0] in pedidos and par["instruccion"] + "Aquí el gestor de paquetes es npm" in pedidos
    assert rec["con_vecino"] + round(rec["casi_repetidas"] * 5) == 5 and set(rec["por_tope"]) == {"0.01", "0.02", "0.05", "0.10", "0.20"}
    assert rec["por_tope"]["0.20"]["sobran"] <= 0.2 and 0.0 <= rec["por_umbral"]["0.50"]["caza"] <= 1.0
    texto = av.tabla(r) + json.dumps(r, ensure_ascii=False)
    assert "| como los recuerdos |" in av.tabla(r) and "| parecido |" in av.tabla(r) and "Tope 5 %" in av.tabla(r)
    for nota in SUYAS + ["Esto se olvidó.", "Esto dejó de valer."]:
        assert nota not in texto                                                       # nunca un texto, solo parecidos
    for palabra in ("pnpm", "Lucía", "Vigo", "Vercel", "viernes", "olvidó"):
        assert palabra not in texto


def test_sin_notas_lo_dice(tmp_path):
    ruta = tmp_path / "vacia"
    Home(ruta, encoder=fake_encoder(32)).hippo.db.close()
    r = av.mide(ruta, encoder=fake_encoder(32))
    assert r["notas"] == 0 and av.tabla(r) == "La mente no tiene bastantes recuerdos de «tú» para comparar."
