"""Trae lo que ya saben de ti: las exportaciones de ChatGPT y de Claude.ai, absorbidas en la mente."""
import io
import json
import threading
import zipfile

import pytest

from daimon import historial as h
from daimon.historial import HistorialInvalido, Lector, absorbe_historial, objetos_json
from daimon.home import Home
from tests.fakes import fake_encoder

CLAVE = "AIza" + "B" * 30   # con forma de llave de Google: el sistema inmune la redacta


def _nodo(id_, padre, hijos, papel=None, partes=None, tipo="text", **extra):
    msg = None
    if papel:
        msg = {"id": id_, "author": {"role": papel}, "create_time": 1700000000 + len(id_),
               "content": {"content_type": tipo, "parts": partes or []}, "recipient": "all", **extra}
    return {"id": id_, "message": msg, "parent": padre, "children": hijos}


def conv_chatgpt():
    """Una conversación con un mensaje editado: la rama abandonada no debe entrar."""
    m = {
        "raiz": _nodo("raiz", None, ["sis"]),
        "sis": _nodo("sis", "raiz", ["perf"], "system", [""], metadata={"is_visually_hidden_from_conversation": True}),
        "perf": {"id": "perf", "parent": "sis", "children": ["u1"], "message": {
            "id": "perf", "author": {"role": "user"}, "create_time": 1700000001, "recipient": "all",
            "metadata": {"is_visually_hidden_from_conversation": True},
            "content": {"content_type": "user_editable_context",
                        "user_profile": "The user provided the following information about themselves.\nUser profile:\n```Soy diseñadora de interiores en Valencia y trabajo con clientes pequeños```",
                        "user_instructions": "The user provided the additional info about how they would like you to respond:\n```Contéstame en español y sin rodeos```"}}},
        "u1": _nodo("u1", "perf", ["a1"], "user", ["Necesito un presupuesto para reformar una cocina de doce metros"]),
        "a1": _nodo("a1", "u1", ["u2", "u2b"], "assistant", ["Para una cocina de doce metros calcula entre ocho y quince mil euros según los acabados."]),
        "u2b": _nodo("u2b", "a1", [], "user", ["Rama abandonada: esto lo borré al editar"]),
        "u2": _nodo("u2", "a1", ["t1"], "user", ["Mi clienta prefiere encimera de cuarzo blanco", {"content_type": "image_asset_pointer"}], "multimodal_text"),
        "t1": _nodo("t1", "u2", ["c1"], "assistant", ["buscar precios"], recipient="browser"),
        "c1": _nodo("c1", "t1", ["ok"], "assistant", [], "code"),
        "ok": _nodo("ok", "c1", ["s1"], "user", ["ok"]),
        "s1": _nodo("s1", "ok", [], "user", [f"Mi llave es {CLAVE} y no debe guardarse"]),
    }
    return {"title": "Reforma de cocina", "create_time": 1700000000.5, "mapping": m, "current_node": "s1",
            "conversation_id": "c-cocina", "id": "c-cocina"}


def conv_claude():
    return {"uuid": "k-viaje", "name": "Viaje a Lisboa", "created_at": "2025-03-02T10:00:00Z", "chat_messages": [
        {"uuid": "1", "sender": "human", "created_at": "2025-03-02T10:00:00Z", "text": "",
         "content": [{"type": "text", "text": "Viajo a Lisboa en mayo con mi pareja y odiamos los sitios turísticos"}]},
        {"uuid": "2", "sender": "assistant", "created_at": "2025-03-02T10:00:05Z", "text": "",
         "content": [{"type": "thinking", "thinking": "pensamiento interno que no entra"},
                     {"type": "tool_use", "name": "web_search"},
                     {"type": "text", "text": "Prueba Marvila y Campo de Ourique, lejos de la Baixa."}]},
        {"uuid": "3", "sender": "human", "created_at": "2025-03-02T10:01:00Z", "content": [],
         "text": "Un formato antiguo: el texto solo viene en el campo text"},
    ]}


def proyectos_claude():
    return [{"uuid": "p-tesis", "name": "Tesis", "description": "", "created_at": "2025-01-01T00:00:00Z",
             "prompt_template": "Soy doctoranda en sociología urbana y escribo sobre gentrificación en Madrid",
             "docs": [{"filename": "indice.md", "content": "Capítulo uno: el barrio de Lavapiés entre 2010 y 2024"}]}]


def memorias_claude():
    return [{"conversations_memory": "La usuaria es doctoranda, vive en Madrid y prefiere respuestas con fuentes citadas.",
             "project_memories": {"p-tesis": "En la tesis compara Lavapiés con el Raval de Barcelona."},
             "account_uuid": "abc"}]


def _zip(tmp_path, nombre, ficheros: dict) -> str:
    ruta = tmp_path / nombre
    with zipfile.ZipFile(ruta, "w") as z:
        for n, datos in ficheros.items():
            z.writestr(n, json.dumps(datos, ensure_ascii=False))
    return str(ruta)


def _textos(lector):
    return [e for grupo in lector for e in grupo]


# --- el lector de JSON por partes ------------------------------------------------------------------------

@pytest.mark.parametrize("trozo", [1, 3, 7, 64, 1 << 20])
def test_objetos_json_da_lo_mismo_que_json_loads(trozo):
    datos = [{"a": "ñandú «x»", "b": [1, 2, {"c": "}]"}]}, {"d": "x" * 500}, [], "texto", 3]
    crudo = (" \n﻿" + json.dumps(datos, ensure_ascii=False, indent=1)).encode()
    assert list(objetos_json(io.BytesIO(crudo), trozo=trozo)) == datos


def test_objetos_json_acepta_un_objeto_con_su_lista():
    crudo = json.dumps({"conversations": [{"x": 1}]}).encode()
    assert list(objetos_json(io.BytesIO(crudo))) == [{"x": 1}]


@pytest.mark.parametrize("crudo", [b'[{"a": 1}, {"b": ', b"hola", b'{"otra": 1}'])
def test_objetos_json_roto_lo_dice(crudo):
    with pytest.raises(HistorialInvalido):
        list(objetos_json(io.BytesIO(crudo), trozo=4))


# --- ChatGPT ---------------------------------------------------------------------------------------------

def test_chatgpt_entra_tu_rama_tu_perfil_y_el_principio_de_las_respuestas(tmp_path):
    ruta = _zip(tmp_path, "chatgpt.zip", {"conversations.json": [conv_chatgpt()], "user.json": {"id": "u"}})
    lector = Lector(ruta)
    evs = _textos(lector)
    todo = "\n".join(e.text for e in evs)
    assert "[ChatGPT · Reforma de cocina] Tú: Necesito un presupuesto" in todo
    assert "Tú: Mi clienta prefiere encimera de cuarzo blanco" in todo
    assert "[ChatGPT · Reforma de cocina] ChatGPT: Para una cocina de doce metros" in todo
    assert "Rama abandonada" not in todo                     # la rama que dejaste al editar
    assert "buscar precios" not in todo                      # una llamada a una herramienta
    assert "The user provided" not in todo                   # el preámbulo de ChatGPT, fuera
    assert "Soy diseñadora de interiores en Valencia" in todo and "Contéstame en español" in todo
    assert CLAVE not in todo                                  # redactada antes de trocear
    perfil = [e for e in evs if e.source == "chatgpt:perfil"]
    assert perfil and all(e.kind == "note" and e.trust == 1.0 for e in perfil)
    assert {e.source for e in evs} == {"chatgpt:c-cocina", "chatgpt:perfil"}
    assert {e.kind for e in evs if e.source == "chatgpt:c-cocina"} == {"user_msg", "ai_msg"}
    r = lector.resumen.como_dict()
    assert r["origen"] == "chatgpt" and r["conversaciones"] == 1 and r["cortos"] == 1 and r["perfil"] == 1
    assert r["mensajes_tuyos"] == 3 and r["respuestas"] == 1


def test_sin_respuestas_solo_entra_lo_tuyo(tmp_path):
    ruta = _zip(tmp_path, "chatgpt.zip", {"conversations.json": [conv_chatgpt()]})
    evs = _textos(Lector(ruta, respuestas=False))
    assert evs and not any(e.kind == "ai_msg" for e in evs)


def test_una_respuesta_larga_entra_recortada_y_un_mensaje_largo_tuyo_tambien(tmp_path):
    c = conv_chatgpt()
    c["mapping"]["a1"]["message"]["content"]["parts"] = ["palabra " * 2000]
    c["mapping"]["u1"]["message"]["content"]["parts"] = ["mío " * 3000]
    lector = Lector(_zip(tmp_path, "c.zip", {"conversations.json": [c]}))
    evs = _textos(lector)
    respuesta = [e for e in evs if e.kind == "ai_msg"]
    assert len(respuesta) == 1 and len(respuesta[0].text) < h.MAX_RESPUESTA + 80
    assert sum(len(e.text) for e in evs if "mío" in e.text) < h.MAX_MENSAJE + 200
    assert lector.resumen.recortados == 1


def test_el_json_suelto_tambien_vale(tmp_path):
    ruta = tmp_path / "conversations.json"
    ruta.write_text(json.dumps([conv_chatgpt(), conv_claude()]), encoding="utf-8")
    lector = Lector(ruta)
    fuentes = {e.source for e in _textos(lector)}
    assert {"chatgpt:c-cocina", "claude:k-viaje"} <= fuentes and lector.resumen.como_dict()["origen"] == "mixto"


# --- Claude.ai -------------------------------------------------------------------------------------------

def test_claude_entran_conversaciones_proyectos_y_memorias(tmp_path):
    ruta = _zip(tmp_path, "data-2025.zip", {
        "conversations.json": [conv_claude()], "projects.json": proyectos_claude(),
        "memories.json": memorias_claude(), "users.json": [{"uuid": "u"}]})
    lector = Lector(ruta)
    evs = _textos(lector)
    todo = "\n".join(e.text for e in evs)
    assert "[Claude · Viaje a Lisboa] Tú: Viajo a Lisboa en mayo" in todo
    assert "Claude: Prueba Marvila" in todo and "pensamiento interno" not in todo
    assert "Un formato antiguo" in todo
    assert "[Claude · proyecto Tesis] Soy doctoranda en sociología urbana" in todo
    assert "indice.md: Capítulo uno" in todo
    assert "prefiere respuestas con fuentes citadas" in todo and "Raval de Barcelona" in todo
    assert "abc" not in todo
    memorias = [e for e in evs if e.source == "claude:memoria"]
    assert memorias and all(e.trust == 0.4 for e in memorias)   # lo escribió la IA, no tú
    r = lector.resumen.como_dict()
    assert r["origen"] == "claude" and r["proyectos"] == 1 and r["perfil"] == 1


@pytest.mark.parametrize("nombre,contenido,mensaje", [
    ("no-existe.zip", None, "No encuentro"),
    ("notas.txt", b"hola", "Tiene que ser"),
    ("roto.zip", b"no soy un zip", "dañado"),
])
def test_lo_que_no_es_una_exportacion_lo_dice(tmp_path, nombre, contenido, mensaje):
    ruta = tmp_path / nombre
    if contenido is not None:
        ruta.write_bytes(contenido)
    with pytest.raises(HistorialInvalido, match=mensaje):
        _textos(Lector(ruta))


def test_un_zip_sin_conversaciones_lo_dice(tmp_path):
    with pytest.raises(HistorialInvalido, match="no trae conversaciones"):
        _textos(Lector(_zip(tmp_path, "otra.zip", {"user.json": {}})))


# --- en la mente ---------------------------------------------------------------------------------------

class _CerrojoQueCuenta:
    def __init__(self):
        self.veces, self._l = 0, threading.Lock()

    def __enter__(self):
        self._l.acquire()
        self.veces += 1

    def __exit__(self, *a):
        self._l.release()


def _muchas(n):
    convs = []
    for i in range(n):
        c = conv_claude()
        c["uuid"], c["name"] = f"k-{i}", f"Conversación número {i}"
        c["chat_messages"][0]["content"][0]["text"] = f"Mensaje propio de la conversación {i} con detalle suficiente"
        convs.append(c)
    return convs


def test_absorbe_por_tandas_sin_partir_una_conversacion(tmp_path):
    home = Home(tmp_path / "mente", encoder=fake_encoder(32))
    ruta = _zip(tmp_path, "c.zip", {"conversations.json": _muchas(12)})
    tandas, cerrojo, avances = [], _CerrojoQueCuenta(), []
    ingest = home.ingest
    home.ingest = lambda evs: (tandas.append(list(evs)), ingest(evs))[1]
    r = absorbe_historial(home, ruta, lote=5, lock=cerrojo, al_avanzar=avances.append)
    assert len(tandas) > 1 and cerrojo.veces == len(tandas) == len(avances)
    fuentes_por_tanda = [{e.source for e in t} for t in tandas]
    for a, b in zip(fuentes_por_tanda, fuentes_por_tanda[1:]):
        assert not a & b                                         # ninguna fuente partida entre dos tandas
    assert r["conversaciones"] == 12 and r["añadidos"] == len(home.hippo) == r["memories"]
    assert avances[-1]["añadidos"] == r["añadidos"]


def test_traerla_otra_vez_no_duplica_y_una_mas_nueva_actualiza(tmp_path):
    home = Home(tmp_path / "mente", encoder=fake_encoder(32))
    ruta = _zip(tmp_path, "c.zip", {"conversations.json": [conv_chatgpt(), conv_claude()]})
    primera = absorbe_historial(home, ruta)
    assert primera["añadidos"] > 0
    assert absorbe_historial(home, ruta)["añadidos"] == 0
    nueva = conv_claude()
    nueva["chat_messages"][0]["content"][0]["text"] = "Al final vamos a Oporto en junio, no a Lisboa"
    absorbe_historial(home, _zip(tmp_path, "nueva.zip", {"conversations.json": [nueva]}))
    vivos = "\n".join(e.text for e in home.hippo.events())
    assert "Oporto en junio" in vivos and "Viajo a Lisboa en mayo" not in vivos
    assert "Necesito un presupuesto" in vivos                    # lo de ChatGPT no se toca


def test_la_mente_lo_encuentra_despues(tmp_path):
    home = Home(tmp_path / "mente", encoder=fake_encoder(32))
    absorbe_historial(home, _zip(tmp_path, "c.zip", {"conversations.json": [conv_chatgpt()]}))
    hits = home.hippo.recall("diseñadora de interiores en Valencia", k=3, hops=0)
    assert any("Valencia" in x.event.text for x in hits)


# --- la puerta del servidor y la terminal -----------------------------------------------------------------

def test_la_puerta_del_servidor_absorbe_y_avisa(tmp_path):
    from starlette.testclient import TestClient

    from daimon.server import _permitido, create_app
    home = Home(tmp_path / "mente", encoder=fake_encoder(32))
    app, bus = create_app(home, "t0k3n", allowed_hosts=["testserver"])
    H = {"Authorization": "Bearer t0k3n"}
    ruta = _zip(tmp_path, "c.zip", {"conversations.json": [conv_chatgpt(), conv_claude()]})
    with TestClient(app) as c:
        r = c.post("/ingest-historial", json={"ruta": ruta}, headers=H)
        assert r.status_code == 200 and r.json()["ok"] and r.json()["origen"] == "mixto" and r.json()["añadidos"] == len(home.hippo)
        assert any(ev["type"] == "historial" for ev in bus.history) and bus.history[-1]["type"] == "ingest"
        sin = c.post("/ingest-historial", json={"ruta": str(tmp_path / "no.zip")}, headers=H)
        assert sin.status_code == 200 and sin.json()["ok"] is False and "No encuentro" in sin.json()["error"]
        assert c.post("/ingest-historial", json={}, headers=H).status_code == 400
    assert not _permitido("colaborador", "POST", "/ingest-historial")   # leer ficheros del servidor: solo el dueño


def test_la_terminal_tambien(tmp_path, capsys, monkeypatch):
    from daimon import cli
    import daimon.home as home_mod
    original = home_mod.Home
    monkeypatch.setattr(home_mod, "Home", lambda p: original(p, encoder=fake_encoder(32)))
    ruta = _zip(tmp_path, "c.zip", {"conversations.json": [conv_claude()]})
    monkeypatch.setattr("sys.argv", ["daimon", "historial", "--crear", "--home", str(tmp_path / "m"), "--sin-respuestas", ruta])
    cli.main()
    salida = capsys.readouterr().out
    assert '"origen": "claude"' in salida and '"respuestas": 0' in salida


# --- el índice léxico no recuenta la mente entera en cada tanda --------------------------------------------

def test_rehacer_el_indice_solo_cuenta_lo_nuevo_y_busca_igual(tmp_path, monkeypatch):
    from daimon import lexical
    home = Home(tmp_path / "mente", encoder=fake_encoder(32))
    absorbe_historial(home, _zip(tmp_path, "c.zip", {"conversations.json": _muchas(30)}), lote=10)
    contadas = []
    original = lexical.tokenize
    monkeypatch.setattr(lexical, "tokenize", lambda t: (contadas.append(t), original(t))[1])
    home.add([h.Event(h._id("Una nota nueva sobre cerámica de Talavera"), "Una nota nueva sobre cerámica de Talavera",
                      "nota", "note", "2026-01-01T00:00:00+00:00", 1.0)])
    assert contadas == ["Una nota nueva sobre cerámica de Talavera"]     # antes: toda la mente otra vez
    nuevo = lexical.BM25(home.hippo.events())
    for q in ("conversación 7 detalle", "cerámica Talavera", "Lisboa Marvila"):
        assert [(e.id, round(s, 9)) for e, s in home.thalamus.bm25.search(q, 20)] == \
               [(e.id, round(s, 9)) for e, s in nuevo.search(q, 20)]
    otra = _muchas(1)[0]
    otra["chat_messages"][0]["content"][0]["text"] = "La conversación cero cambió: ahora habla de Oporto"
    absorbe_historial(home, _zip(tmp_path, "nueva.zip", {"conversations.json": [otra]}))
    vivos = {e.id for e in home.hippo.events()}
    assert not any("conversación 0 con detalle" in e.text for e in home.hippo.events())   # quedó obsoleto
    assert set(home.thalamus.bm25.fichas) == vivos                         # lo que ya no vive, fuera de las fichas
