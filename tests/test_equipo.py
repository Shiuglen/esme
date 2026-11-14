"""Lo que la mente aprende del equipo: cada veredicto del creador es una lección que no se olvida."""
from daimon.equipo import aprender, lecciones


def test_sin_veredictos_no_se_inventa_nada():
    assert lecciones({"veredictos": [], "tareas": []}) == []
    assert lecciones({}) == []


def test_cuenta_los_aciertos_de_cada_motor():
    datos = {"veredictos": [
        {"ts": 1, "motor": "opencode", "modelo": "opencode/glm", "exito": True},
        {"ts": 2, "motor": "opencode", "modelo": "opencode/glm", "exito": True},
        {"ts": 3, "motor": "opencode", "modelo": "opencode/glm", "exito": False},
        {"ts": 4, "motor": "qwen-code", "modelo": "qwen/coder", "exito": False},
    ]}
    textos = lecciones(datos)
    assert any("opencode te quedaste 2 de 3" in t for t in textos)
    assert any("qwen-code no te quedaste ninguna de las 1" in t for t in textos)


def test_cuenta_lo_que_se_rompe_una_y_otra_vez():
    datos = {"veredictos": [{"ts": 1, "motor": "qwen-code", "modelo": None, "exito": False}],
             "tareas": [
                 {"id": "a", "motor": "qwen-code", "estado": "error", "error": "Authentication required"},
                 {"id": "b", "motor": "qwen-code", "estado": "error", "error": "Authentication required"},
                 {"id": "c", "motor": "qwen-code", "estado": "error", "error": "Internal error"},
             ]}
    textos = lecciones(datos)
    assert any("se rompió 2 veces con «Authentication required»" in t for t in textos)
    # lo que pasó una vez sola no se cuenta: es ruido
    assert not any("Internal error" in t for t in textos)


def test_lo_que_se_guarda_es_un_recuerdo_por_contenido():
    """La misma lección no se guarda dos veces: el id es por contenido."""
    from daimon.equipo import _id
    a = _id("Del equipo: con opencode te quedaste 2 de 3 tareas que te dio por buenas.")
    b = _id("del equipo: con opencode te quedaste 2 de 3 tareas que te dio por buenas.")
    assert a == b
    assert a != _id("otra cosa")


def test_aprender_devuelve_el_informe(tmp_path):
    from daimon.home import Home
    home = Home(tmp_path / "mente")
    informe = aprender(home, {"veredictos": [{"ts": 1, "motor": "opencode", "modelo": "m", "exito": True}]})
    assert informe["lecciones"] == 1
    assert informe["ids"] and informe["texto"]
    # la lección quedó en la mente (es un recuerdo de verdad)
    textos = [e.text for e in home.hippo.events()]
    assert any("te quedaste 1 de 1" in t for t in textos)


def test_la_leccion_de_cada_ia_se_pone_al_dia_y_no_deja_gemelos(tmp_path):
    """Antes cada cuenta nueva («2 de 3», luego «3 de 4») era otro recuerdo y los viejos seguían vivos: la IA recibía
    las dos cifras a la vez. Ahora vale la última cuenta; la vieja sale del recall (obsoleta, no olvidada)."""
    from daimon.home import Home
    from tests.fakes import fake_encoder
    home = Home(tmp_path / "mente", encoder=fake_encoder(32))
    v = lambda *exitos: [{"ts": i, "motor": "opencode", "modelo": "m", "exito": e} for i, e in enumerate(exitos)]
    roto = [{"id": x, "motor": "opencode", "estado": "error", "error": "Authentication required"} for x in ("a", "b")]
    uno = aprender(home, {"veredictos": v(True, True, False), "tareas": roto})
    dos = aprender(home, {"veredictos": v(True, True, False, True), "tareas": roto})
    vivos = [e.text for e in home.hippo.events() if e.text.startswith("Del equipo:")]
    assert sorted(vivos) == sorted(dos["texto"]) and len(vivos) == 2
    assert any("3 de 4" in t for t in vivos) and not any("2 de 3" in t for t in vivos)
    viejo = next(i for i, t in zip(uno["ids"], uno["texto"]) if "2 de 3" in t)
    assert home.hippo.estado(viejo) == 2                       # historia, no olvido
    # lo que deja de pasar también deja de contarse; y una lección que vuelve, revive
    tres = aprender(home, {"veredictos": v(True, True, False, True), "tareas": []})
    assert [e.text for e in home.hippo.events() if e.text.startswith("Del equipo:")] == tres["texto"]
    aprender(home, {"veredictos": v(True, True, False, True), "tareas": roto})
    assert len([e for e in home.hippo.events() if e.text.startswith("Del equipo:")]) == 2
    # sin veredictos (la app aún no los leyó) no se borra lo sabido
    aprender(home, {"veredictos": [], "tareas": []})
    assert len([e for e in home.hippo.events() if e.text.startswith("Del equipo:")]) == 2


def test_las_lecciones_de_antes_con_la_fuente_vieja_tambien_se_ponen_al_dia(tmp_path):
    from daimon.home import Home
    from daimon.ingest import Event
    from tests.fakes import fake_encoder
    home = Home(tmp_path / "mente", encoder=fake_encoder(32))
    viejo = "Del equipo: con opencode te quedaste 1 de 2 tareas que te dio por buenas."
    fallo = "fallo: opencode | Authentication required"
    home.add([Event(_id_de(viejo), viejo, "equipo", "decision", "2026-11-01T00:00:00+00:00", 1.0),
              Event(_id_de(fallo), fallo, "equipo", "decision", "2026-11-01T00:00:00+00:00", 1.0)])
    aprender(home, {"veredictos": [], "tareas": []})          # sin veredictos (aún no leídos) no se tira lo sabido
    assert viejo in [e.text for e in home.hippo.events()]
    aprender(home, {"veredictos": [{"ts": 1, "motor": "opencode", "modelo": "m", "exito": True}]})
    textos = [e.text for e in home.hippo.events()]
    assert viejo not in textos and any("1 de 1" in t for t in textos)
    assert fallo in textos                                     # el fallo crudo no es una lección: se queda


def _id_de(texto):
    from daimon.equipo import _id
    return _id(texto)
