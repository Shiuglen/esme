import json
import stat

import pytest
from starlette.testclient import TestClient

from daimon import miembros as mb
from daimon.home import Home
from daimon.server import create_app
from tests.fakes import fake_encoder

TOKEN = "dueno-t0k3n"
URL = "https://equipo.ejemplo"


def _h(token):
    return {"Authorization": f"Bearer {token}"}


# --- el registro, sin servidor ---------------------------------------------------------------

def test_invitar_y_alta_dan_un_token_que_identifica(tmp_path):
    inv = mb.invitar(tmp_path, "Ana", URL)
    assert inv["codigo"].startswith("ESMEQ-")
    assert mb.leer_codigo(inv["codigo"])["url"] == URL
    x = mb.alta(tmp_path, inv["codigo"])
    assert x["miembro"]["nombre"] == "Ana" and x["miembro"]["papel"] == "colaborador"
    assert mb.quien(tmp_path, x["token"])["id"] == x["miembro"]["id"]
    assert mb.quien(tmp_path, "otro") is None


def test_el_fichero_no_guarda_ni_el_token_ni_el_codigo(tmp_path):
    inv = mb.invitar(tmp_path, "Ana", URL)
    x = mb.alta(tmp_path, inv["codigo"])
    crudo = (tmp_path / "miembros.json").read_text()
    assert x["token"] not in crudo
    assert mb.leer_codigo(inv["codigo"])["secreto"] not in crudo
    assert stat.S_IMODE((tmp_path / "miembros.json").stat().st_mode) == 0o600
    assert "huella" not in json.dumps(mb.lista(tmp_path))


def test_la_invitacion_es_de_un_solo_uso(tmp_path):
    inv = mb.invitar(tmp_path, "Ana", URL)
    mb.alta(tmp_path, inv["codigo"])
    with pytest.raises(mb.ErrEquipo, match="ya se usó"):
        mb.alta(tmp_path, inv["codigo"])


def test_la_invitacion_caduca(tmp_path):
    inv = mb.invitar(tmp_path, "Ana", URL, horas=1, ahora=1000.0)
    with pytest.raises(mb.ErrEquipo, match="caducó"):
        mb.alta(tmp_path, inv["codigo"], ahora=1000.0 + 3601)


def test_un_secreto_cambiado_no_entra(tmp_path):
    inv = mb.invitar(tmp_path, "Ana", URL)
    c = mb.leer_codigo(inv["codigo"])
    falso = mb.PREFIJO + __import__("base64").urlsafe_b64encode(
        json.dumps({"u": c["url"], "i": c["id"], "s": "x" + c["secreto"]}).encode()).decode()
    with pytest.raises(mb.ErrEquipo, match="no es de este equipo"):
        mb.alta(tmp_path, falso)


def test_revocar_quita_la_llave_solo_a_esa_persona(tmp_path):
    a = mb.alta(tmp_path, mb.invitar(tmp_path, "Ana", URL)["codigo"])
    b = mb.alta(tmp_path, mb.invitar(tmp_path, "Beto", URL)["codigo"])
    mb.revocar(tmp_path, a["miembro"]["id"])
    assert mb.quien(tmp_path, a["token"]) is None
    assert mb.quien(tmp_path, b["token"])["nombre"] == "Beto"


def test_papel_y_url_se_validan(tmp_path):
    with pytest.raises(mb.ErrEquipo, match="papel"):
        mb.invitar(tmp_path, "Ana", URL, papel="admin")
    with pytest.raises(mb.ErrEquipo, match="dirección"):
        mb.invitar(tmp_path, "Ana", "equipo.ejemplo")
    with pytest.raises(mb.ErrEquipo, match="ESMEQ-"):
        mb.leer_codigo("ESME-loquesea")


# --- el servidor en modo equipo -------------------------------------------------------------

@pytest.fixture
def equipo(tmp_path):
    home = Home(tmp_path, encoder=fake_encoder(32))
    app, bus = create_app(home, TOKEN, allowed_hosts=["testserver"], equipo=True)
    with TestClient(app) as c:
        yield c, home


def _alta(c, para="Ana", papel="colaborador"):
    inv = c.post("/equipo/invitar", json={"para": para, "papel": papel, "url": URL}, headers=_h(TOKEN))
    assert inv.status_code == 201
    r = c.post("/equipo/alta", json={"codigo": inv.json()["codigo"]})
    assert r.status_code == 201
    return r.json()


def test_alta_sin_token_y_luego_entra_con_el_suyo(equipo):
    c, _ = equipo
    x = _alta(c)
    yo = c.get("/equipo/yo", headers=_h(x["token"])).json()
    assert yo["yo"]["nombre"] == "Ana"


def test_cada_recuerdo_dice_quien_lo_puso(equipo):
    c, home = equipo
    x = _alta(c)
    rid = c.post("/remember", json={"text": "El lanzamiento es el viernes"}, headers=_h(x["token"])).json()["id"]
    assert home.hippo.get(rid).source == f"equipo:{x['miembro']['id']}"


def test_el_lector_lee_pero_no_escribe(equipo):
    c, _ = equipo
    x = _alta(c, "Lía", "lector")
    assert c.post("/recall", json={"query": "lanzamiento"}, headers=_h(x["token"])).status_code == 200
    assert c.post("/remember", json={"text": "algo"}, headers=_h(x["token"])).status_code == 403


def test_un_colaborador_no_toca_lo_del_dueno(equipo):
    c, _ = equipo
    t = _h(_alta(c)["token"])
    assert c.post("/ingest", json={"paths": ["/etc"]}, headers=t).status_code == 403
    assert c.post("/forget", json={"id": "x"}, headers=t).status_code == 403
    assert c.post("/equipo/invitar", json={"para": "Otro"}, headers=t).status_code == 403
    assert c.post("/mcp", json={}, headers=t).status_code == 403


def test_el_encargo_lo_firma_la_puerta_no_quien_llama(equipo):
    c, _ = equipo
    t = _h(_alta(c)["token"])
    r = c.post("/taller/encargo", json={"texto": "Revisa el instalador de Windows y arregla el icono",
                                         "origen": "el dueño"}, headers=t)
    assert r.status_code == 201 and r.json()["origen"] == "equipo:Ana"


def test_revocado_no_entra(equipo):
    c, _ = equipo
    x = _alta(c)
    assert c.post("/equipo/revocar", json={"id": x["miembro"]["id"]}, headers=_h(TOKEN)).status_code == 200
    assert c.get("/equipo/yo", headers=_h(x["token"])).status_code == 401


def test_los_miembros_no_ven_las_invitaciones(equipo):
    c, _ = equipo
    x = _alta(c)
    vista = c.get("/equipo/miembros", headers=_h(x["token"])).json()
    assert "invitaciones" not in vista and vista["miembros"][0]["nombre"] == "Ana"
    assert "invitaciones" in c.get("/equipo/miembros", headers=_h(TOKEN)).json()


def test_sin_modo_equipo_no_hay_puerta_de_alta(tmp_path):
    home = Home(tmp_path, encoder=fake_encoder(32))
    app, _ = create_app(home, TOKEN, allowed_hosts=["testserver"])
    with TestClient(app) as c:
        assert c.post("/equipo/alta", json={"codigo": "x"}).status_code == 401


def test_la_alta_no_se_deja_aporrear(equipo):
    c, _ = equipo
    codigos = [c.post("/equipo/alta", json={"codigo": "ESMEQ-roto"}).status_code for _ in range(12)]
    assert codigos[:10] == [400] * 10 and codigos[-1] == 429


def test_el_cli_invita_y_el_servidor_lo_acepta(tmp_path, capsys):
    from daimon.cli import equipo_cmd, token_de_dueno
    from types import SimpleNamespace
    assert equipo_cmd(SimpleNamespace(home=str(tmp_path), accion="invitar", para="Ana", url=URL,
                                      papel="colaborador", horas=72)) == 0
    codigo = next(l for l in capsys.readouterr().out.splitlines() if l.startswith("ESMEQ-"))
    dueno = token_de_dueno(tmp_path)
    assert dueno == token_de_dueno(tmp_path)          # fijo entre arranques
    app, _ = create_app(Home(tmp_path, encoder=fake_encoder(32)), dueno, allowed_hosts=["testserver"], equipo=True)
    with TestClient(app) as c:
        assert c.post("/equipo/alta", json={"codigo": codigo}).status_code == 201
    assert equipo_cmd(SimpleNamespace(home=str(tmp_path), accion="invitar", para="Ana", url=None,
                                      papel="colaborador", horas=72)) == 2   # sin dirección no hay invitación


# --- C3: el tablero del equipo ---------------------------------------------------------------

ENCARGO = "Arregla el icono del instalador de Windows, que sale pixelado"


def test_tablero_dejar_recoger_y_terminar(equipo):
    c, home = equipo
    ana, beto = _h(_alta(c, "Ana")["token"]), _h(_alta(c, "Beto")["token"])
    eid = c.post("/taller/encargo", json={"texto": ENCARGO}, headers=ana).json()["id"]
    assert [x["id"] for x in c.get("/taller/tablero", headers=beto).json()["pendientes"]] == [eid]
    r = c.post(f"/taller/encargo/{eid}", json={"decision": "aceptado"}, headers=beto)
    assert r.status_code == 200 and r.json()["estado"] == "recogido" and r.json()["por"] == "Beto"
    # nadie más lo recoge, y sólo Beto cuenta cómo acabó
    assert c.post(f"/taller/encargo/{eid}", json={"decision": "aceptado"}, headers=ana).status_code == 400
    assert c.post(f"/taller/encargo/{eid}/hecho", json={"resumen": "hecho"}, headers=ana).status_code == 400
    r = c.post(f"/taller/encargo/{eid}/hecho", json={"resumen": "Nuevo icono de 256 px en build/icons"}, headers=beto)
    assert r.status_code == 200 and r.json()["estado"] == "hecho"
    t = c.get("/taller/tablero", headers=ana).json()
    assert t["pendientes"] == [] and t["hechos"][0]["por"] == "Beto"
    # lo hecho entra en la mente del equipo, firmado
    hits = c.get("/memories", params={"q": "icono instalador"}, headers=ana).json()
    assert any("Beto terminó" in h["text"] and h["source"].startswith("equipo:") for h in hits)


def test_un_colaborador_no_rechaza_y_un_lector_no_recoge(equipo):
    c, _ = equipo
    ana = _h(_alta(c, "Ana")["token"])
    lia = _h(_alta(c, "Lía", "lector")["token"])
    eid = c.post("/taller/encargo", json={"texto": ENCARGO}, headers=ana).json()["id"]
    assert c.post(f"/taller/encargo/{eid}", json={"decision": "rechazado"}, headers=ana).status_code == 403
    assert c.post(f"/taller/encargo/{eid}", json={"decision": "aceptado"}, headers=lia).status_code == 403
    assert c.get("/taller/tablero", headers=lia).status_code == 200


def test_sin_equipo_aceptar_sigue_siendo_aceptar(tmp_path):
    home = Home(tmp_path, encoder=fake_encoder(32))
    app, _ = create_app(home, TOKEN, allowed_hosts=["testserver"])
    with TestClient(app) as c:
        eid = c.post("/taller/encargo", json={"texto": ENCARGO}, headers=_h(TOKEN)).json()["id"]
        assert c.post(f"/taller/encargo/{eid}", json={"decision": "aceptado"}, headers=_h(TOKEN)).json()["estado"] == "aceptado"


def test_limpiar_no_suelta_lo_que_esta_en_marcha(tmp_path):
    from daimon import taller_cola as tc
    class H:  # noqa: D401
        path = tmp_path
    x = tc.entrar(H, ENCARGO, ahora=1000.0)
    tc.recoger(H, x["id"], "Beto", ahora=1001.0)
    tc.limpiar(H, ahora=1000.0 + 3 * 86400)
    assert tc.tablero(H, ahora=1000.0 + 3 * 86400)["en_marcha"][0]["por"] == "Beto"


def test_los_episodios_son_de_cada_uno_y_en_el_equipo_solo_los_toca_el_dueno(equipo):
    c, _ = equipo
    ana = _h(_alta(c, "Ana")["token"])
    ficha = {"tarea": "k3j9x2ab", "titulo": ENCARGO, "veredicto": "descartada", "correcciones": ["no toques los tests"]}
    assert c.post("/episodios", json=ficha, headers=ana).status_code == 403
    assert c.get("/episodios", headers=ana).status_code == 403
    assert c.post("/episodios/parecidos", json={"texto": ENCARGO}, headers=ana).status_code == 403
    assert c.get("/episodios", headers=_h(TOKEN)).json() == {"episodios": [], "por_motor": []}
