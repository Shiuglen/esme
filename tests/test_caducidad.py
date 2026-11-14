"""Lo que se dice con fecha caduca solo: «tengo examen mañana» deja de valer pasado mañana (daimon/hechos.py)."""
from datetime import datetime, timedelta, timezone

import pytest

import daimon.hechos as hechos_mod
from daimon.gate import recuerda
from daimon.hechos import Hechos
from daimon.home import Home
from tests.fakes import fake_encoder

MIERCOLES = datetime(2026, 11, 11, 10, 0, tzinfo=timezone.utc)


class Reloj:
    def __init__(self, t: datetime):
        self.t = t

    def __call__(self) -> str:
        return self.t.isoformat()

    def pasa(self, **kw) -> None:
        self.t += timedelta(**kw)


@pytest.fixture
def reloj(monkeypatch):
    r = Reloj(MIERCOLES)
    monkeypatch.setattr(hechos_mod, "_ahora", r)
    return r


def _home(tmp_path) -> Home:
    h = Home(tmp_path / "mente", encoder=fake_encoder(64))
    h.config["zona"] = "UTC"
    return h


def _ids(h: Home, consulta: str) -> list[str]:
    return [x.event.id for x in h.hippo.recall(consulta, k=20, hops=0)]


def test_tengo_examen_manana_vale_hasta_manana_y_luego_queda_en_la_historia(tmp_path, reloj):
    h = _home(tmp_path)
    r = recuerda(h, "Tengo examen de estadística mañana", "note")
    assert r["hecho"]["estado"] == "nuevo"                      # dicho con fecha: es un hecho aunque fuera un apunte
    assert r["hecho"]["vence"].startswith("2026-11-12T23:59:59")
    nucleo = h.hechos.nucleo()["texto"]
    assert "Tengo examen de estadística mañana (hasta el 12-nov)" in nucleo
    assert r["id"] in _ids(h, "examen de estadística")

    reloj.pasa(days=1, hours=13)                                # jueves a las 23:00: aún vale
    assert [x.evento for x in h.hechos.vigentes()] == [r["id"]]
    reloj.pasa(hours=1)                                         # viernes 00:00: ya no
    assert h.hechos.vigentes() == []
    assert "examen" not in h.hechos.nucleo()["texto"]
    assert r["id"] not in _ids(h, "examen de estadística")      # tampoco sale al recordar
    viejo = h.hechos.historia(n=r["hecho"]["hecho"])[0]         # pero sigue en la historia, cerrado en su fecha
    assert viejo.hasta == viejo.caducado == r["hecho"]["vence"] and viejo.sustituido_por is None
    jueves = (MIERCOLES + timedelta(days=1)).isoformat()
    assert [x.evento for x in h.hechos.al_momento(jueves)] == [r["id"]]


def test_un_apunte_sin_fecha_o_con_una_fecha_suelta_sigue_siendo_un_apunte(tmp_path, reloj):
    h = _home(tmp_path)
    assert "hecho" not in recuerda(h, "Me gusta el café sin azúcar", "note")
    assert "hecho" not in recuerda(h, "El cumpleaños de Ana es el 20 de noviembre", "note")
    assert "hecho" not in recuerda(h, "La demo es el 20 de noviembre", "note")    # podría repetirse: no basta
    assert h.hechos.vigentes() == []
    # un hecho con una fecha suelta sí caduca: ya era un hecho
    r = recuerda(h, "La demo con el cliente es el 20 de noviembre", "decision")
    assert r["hecho"]["vence"].startswith("2026-11-20T23:59:59")


def test_lo_que_vale_para_siempre_no_caduca(tmp_path, reloj):
    h = _home(tmp_path)
    r = recuerda(h, "Hoy decidimos que siempre se despliega con pnpm", "decision")
    assert "vence" not in r["hecho"]
    reloj.pasa(days=400)
    assert [x.evento for x in h.hechos.vigentes()] == [r["id"]]


def test_quien_escribe_puede_decir_hasta_cuando(tmp_path, reloj):
    h = _home(tmp_path)
    r = recuerda(h, "El servidor de pruebas está en mantenimiento", "note", vence="2026-11-13")
    assert r["hecho"]["vence"].startswith("2026-11-13T23:59:59")
    r2 = recuerda(h, "La rama main está congelada", "note", vence="2026-11-12T08:00:00+00:00")
    assert r2["hecho"]["vence"].startswith("2026-11-12T08:00:00")
    reloj.pasa(days=1)                                          # jueves 10:00
    assert [x.evento for x in h.hechos.vigentes()] == [r["id"]]


def test_la_fecha_se_cuenta_en_tu_zona(tmp_path, reloj):
    h = _home(tmp_path)
    h.config["zona"] = "Europe/Madrid"
    reloj.t = datetime(2026, 11, 11, 23, 30, tzinfo=timezone.utc)    # en Madrid ya es jueves, 00:30
    r = recuerda(h, "Tengo examen mañana", "note")
    assert r["hecho"]["vence"] == datetime(2026, 11, 13, 22, 59, 59, tzinfo=timezone.utc).isoformat()


def test_dicho_otra_vez_vale_hasta_la_fecha_mas_lejana(tmp_path, reloj):
    h = _home(tmp_path)
    r = recuerda(h, "Estoy fuera hasta el viernes", "note")
    assert r["hecho"]["vence"].startswith("2026-11-13")
    reloj.pasa(days=2)                                          # viernes: lo repite, y ahora es el viernes que viene
    r2 = recuerda(h, "Estoy fuera hasta el viernes", "note")
    assert r2["hecho"]["estado"] == "confirmado" and r2["hecho"]["vence"].startswith("2026-11-20")
    reloj.pasa(days=3)
    assert [x.evento for x in h.hechos.vigentes()] == [r["id"]]


def test_una_fecha_mas_corta_no_acorta_lo_que_ya_valia(tmp_path, reloj):
    # en la duda, más tarde: para acortarlo, se dice otra cosa (que lo sustituye) o se olvida
    h = _home(tmp_path)
    recuerda(h, "La API va en beta", "note", vence="2026-11-30")
    r = recuerda(h, "La API va en beta", "note", vence="2026-11-20")
    assert r["hecho"]["estado"] == "confirmado" and r["hecho"]["vence"].startswith("2026-11-30")


def test_olvidar_lo_que_lo_sustituyo_no_resucita_lo_caducado(tmp_path, reloj):
    h = _home(tmp_path)
    hs = h.hechos
    a = recuerda(h, "Hasta el viernes despliega Marta", "note", tema="quién despliega")
    b = recuerda(h, "Despliega Luis", "note", tema="quién despliega")
    assert b["hecho"]["estado"] == "sustituye"
    reloj.pasa(days=5)                                          # el lunes: lo de Marta ya habría caducado
    h.olvida(b["id"])
    assert hs.vigentes() == []                                  # vuelve el de Marta, que caduca al instante
    assert a["id"] not in _ids(h, "despliega Marta")


def test_elegir_algo_caducado_lo_hace_valer_sin_fecha(tmp_path, reloj):
    h = _home(tmp_path)
    r = recuerda(h, "Esta semana los despliegues los aprueba Marta", "note")
    reloj.pasa(days=7)
    assert h.hechos.vigentes() == []
    assert h.hechos.elige(r["hecho"]["hecho"])["estado"] == "vale"   # la persona dice que sigue valiendo
    reloj.pasa(days=30)
    assert [x.evento for x in h.hechos.vigentes()] == [r["id"]] and h.hechos.vigentes()[0].vence is None


def test_al_recordar_la_ia_sabe_hasta_cuando_vale(tmp_path, reloj):
    h = _home(tmp_path)
    r = recuerda(h, "Hasta el viernes no se despliega nada en producción", "note")
    _n, texto, _u, ids = h.hechos.contexto("¿se puede desplegar en producción?", 600, con_nucleo=False)
    assert r["id"] in ids and "vale hasta el 13-nov" in texto


def test_una_mente_de_antes_gana_la_columna_sin_perder_nada(tmp_path):
    h = _home(tmp_path)
    eid = recuerda(h, "Usa pnpm", "decision")["id"]
    h.hechos.db.execute("DROP INDEX hechos_vence")                # como era antes de esta columna
    h.hechos.db.execute("ALTER TABLE hechos DROP COLUMN vence")
    h.hechos.db.commit()
    otra = Hechos(h)                                            # al abrirla, la columna vuelve
    assert [x.evento for x in otra.vigentes()] == [eid] and otra.vigentes()[0].vence is None


def test_remember_por_mcp_y_por_la_ruta_aceptan_vence(tmp_path, reloj):
    from daimon.gate import _en_palabras
    h = _home(tmp_path)
    r = recuerda(h, "El CI va sin minutos", "note", vence="2026-11-30")
    assert "vale hasta el 30-nov" in _en_palabras(r)
